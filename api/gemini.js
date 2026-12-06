const { checkRequest } = require('../lib/guard');

const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';
// Models retire; keep the defaults overridable from the Vercel env so a retirement
// is a config change, not a code change.
const FALLBACK_MODEL = 'gemini-2.5-flash';
const FALLBACK_ALLOWED = 'gemini-2.5-flash,gemini-2.5-flash-lite,gemini-2.5-pro';
const MAX_TOKENS = 8192;
const MAX_MESSAGES = 40;
// Notebook chats send retrieved source passages in the prompt, so this has to
// hold well over a screenful of text.
const MAX_MESSAGE_CHARS = 60000;
const MAX_TOTAL_CHARS = 150000;
const MAX_BODY_BYTES = 600000;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function defaultModel(env = process.env) {
  return env.GEMINI_MODEL || FALLBACK_MODEL;
}

function allowedModels(env = process.env) {
  return new Set(
    (env.GEMINI_ALLOWED_MODELS || FALLBACK_ALLOWED)
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
      .concat(defaultModel(env)),
  );
}

/** Gemini wants alternating user/model turns that start with the user. */
function toContents(messages) {
  const contents = [];
  for (const m of messages) {
    const role = m.role === 'assistant' ? 'model' : 'user';
    const last = contents[contents.length - 1];
    if (last && last.role === role) last.parts[0].text += '\n\n' + m.content;
    else contents.push({ role, parts: [{ text: m.content }] });
  }
  while (contents.length && contents[0].role !== 'user') contents.shift();
  return contents;
}

/**
 * Validate + translate the app's OpenAI-ish request body into a Gemini request.
 * Pure (no I/O) so it can be unit tested. Throws HttpError for bad input.
 */
function buildRequest(body, env = process.env) {
  if (!body || typeof body !== 'object') throw new HttpError(400, 'Invalid request body');
  const model = allowedModels(env).has(body.model) ? body.model : defaultModel(env);

  const raw = Array.isArray(body.messages) ? body.messages.slice(-MAX_MESSAGES) : [];
  const messages = raw
    .map(m => ({
      role: m && (m.role === 'assistant' || m.role === 'system') ? m.role : 'user',
      content: String((m && m.content) || '').slice(0, MAX_MESSAGE_CHARS),
    }))
    .filter(m => m.content.trim());

  const total = messages.reduce((n, m) => n + m.content.length, 0);
  if (total > MAX_TOTAL_CHARS) throw new HttpError(413, 'Request is too large');

  const system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
  const contents = toContents(messages.filter(m => m.role !== 'system'));
  if (!contents.length) throw new HttpError(400, 'No messages provided');

  const maxTokens = Math.min(MAX_TOKENS, Math.max(64, +body.max_tokens || 2048));
  const temperature =
    typeof body.temperature === 'number' && body.temperature >= 0 && body.temperature <= 2 ? body.temperature : 0.7;

  const generationConfig = { maxOutputTokens: maxTokens, temperature };
  // 2.5 Flash "thinks" by default and thinking tokens count against
  // maxOutputTokens, which silently truncates short answers.
  if (/gemini-2\.5-flash/.test(model)) generationConfig.thinkingConfig = { thinkingBudget: 0 };

  const payload = { contents, generationConfig };
  if (system) payload.systemInstruction = { parts: [{ text: system }] };
  return { model, payload, stream: body.stream === true };
}

/** Concatenate all text parts of a response / stream event. */
function extractText(data) {
  const parts = data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
  return Array.isArray(parts) ? parts.map(p => (p && typeof p.text === 'string' ? p.text : '')).join('') : '';
}

function emptyReason(data) {
  const block = data && data.promptFeedback && data.promptFeedback.blockReason;
  if (block) return 'The request was blocked by the safety filter (' + block + ')';
  const finish = data && data.candidates && data.candidates[0] && data.candidates[0].finishReason;
  if (finish && finish !== 'STOP') return 'The model returned no text (' + finish + ')';
  return 'The model returned an empty response';
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'Request is too large');
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  try {
    return JSON.parse(text || '{}');
  } catch {
    throw new HttpError(400, 'Request body is not valid JSON');
  }
}

async function upstreamError(upstream) {
  let message = 'Gemini API error ' + upstream.status;
  try {
    const data = await upstream.json();
    if (data && data.error && data.error.message) message = data.error.message;
  } catch {
    /* keep the generic message */
  }
  return new HttpError(upstream.status, message);
}

async function streamResponse(upstream, res) {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  const send = obj => res.write('data: ' + JSON.stringify(obj) + '\n\n');

  const decoder = new TextDecoder();
  let buffer = '';
  let sawText = false;
  let lastEvent = null;
  const handleEvent = block => {
    const line = block.split('\n').find(l => l.startsWith('data:'));
    if (!line) return;
    let data;
    try {
      data = JSON.parse(line.slice(5).trim());
    } catch {
      return;
    }
    lastEvent = data;
    const t = extractText(data);
    if (t) {
      sawText = true;
      send({ t });
    }
  };

  try {
    for await (const chunk of upstream.body) {
      buffer += decoder.decode(chunk, { stream: true });
      let idx;
      while ((idx = buffer.indexOf('\n\n')) >= 0) {
        handleEvent(buffer.slice(0, idx));
        buffer = buffer.slice(idx + 2);
      }
    }
    if (buffer.trim()) handleEvent(buffer);
    if (!sawText) send({ error: emptyReason(lastEvent) });
  } catch (e) {
    send({ error: 'Stream interrupted: ' + (e && e.message ? e.message : e) });
  }
  res.write('data: [DONE]\n\n');
  res.end();
}

async function geminiProxy(req, res) {
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Content-Type', 'application/json');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  const denied = await checkRequest(req, { maxPerMinute: 30, dailyMax: 400, dailyKey: 'gemini' });
  if (denied) {
    res.status(403).json({ error: denied });
    return;
  }

  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    res.status(500).json({ error: 'GEMINI_API_KEY not configured on server' });
    return;
  }
  if (req.method === 'GET') {
    res.status(200).json({ ok: true, provider: 'gemini', configured: true, model: defaultModel() });
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    const { model, payload, stream } = buildRequest(await readBody(req));
    const method = stream ? 'streamGenerateContent?alt=sse' : 'generateContent';
    const upstream = await fetch(GEMINI_ENDPOINT + '/' + model + ':' + method, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(payload),
    });
    if (!upstream.ok) throw await upstreamError(upstream);

    if (stream) {
      await streamResponse(upstream, res);
      return;
    }
    const data = await upstream.json();
    const content = extractText(data);
    if (!content) throw new HttpError(502, emptyReason(data));
    res.status(200).json({ choices: [{ message: { content } }], usage: data.usageMetadata });
  } catch (e) {
    if (res.headersSent) return;
    const status = e instanceof HttpError ? e.status : 500;
    res.status(status).json({ error: e instanceof HttpError ? e.message : 'Proxy error: ' + (e && e.message ? e.message : e) });
  }
}

module.exports = geminiProxy;
module.exports.buildRequest = buildRequest;
module.exports.extractText = extractText;
module.exports.HttpError = HttpError;
