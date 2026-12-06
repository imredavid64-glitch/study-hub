const { checkRequest } = require('../lib/guard');

// Optional text-to-speech for the notebook audio overview. Speaks to any OpenAI-compatible
// `/v1/audio/speech` endpoint (OpenAI itself, or a self-hosted server such as Kokoro-FastAPI), so the
// audio does not depend on the voices installed on the viewer's device. Off unless configured:
//   TTS_API_URL    default https://api.openai.com/v1/audio/speech
//   TTS_API_KEY    required for OpenAI; optional for a self-hosted server that has no auth
//   TTS_MODEL      default tts-1
//   TTS_VOICE_A / TTS_VOICE_B   the two hosts, default alloy / onyx
// The client only calls this after the user opts in, because the line of script is sent to that server.

const DEFAULT_URL = 'https://api.openai.com/v1/audio/speech';
const MAX_TEXT_CHARS = 600;
const MAX_BODY_BYTES = 8000;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function isConfigured(env = process.env) {
  return !!(env.TTS_API_KEY || env.TTS_API_URL);
}

/** Validate the app's request and build the upstream one. Pure (no I/O) so it can be unit tested. */
function buildRequest(body, env = process.env) {
  if (!body || typeof body !== 'object') throw new HttpError(400, 'Invalid request body');
  const text = String(body.text || '').replace(/\s+/g, ' ').trim();
  if (!text) throw new HttpError(400, 'No text to speak');
  if (text.length > MAX_TEXT_CHARS) throw new HttpError(413, 'Text is too long');
  const voice = body.voice === 'B' ? env.TTS_VOICE_B || 'onyx' : env.TTS_VOICE_A || 'alloy';
  const headers = { 'Content-Type': 'application/json' };
  if (env.TTS_API_KEY) headers.Authorization = 'Bearer ' + env.TTS_API_KEY;
  return {
    url: env.TTS_API_URL || DEFAULT_URL,
    headers,
    payload: { model: env.TTS_MODEL || 'tts-1', input: text, voice, response_format: 'mp3' },
  };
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
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw new HttpError(400, 'Request body is not valid JSON');
  }
}

async function ttsProxy(req, res) {
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  // A script is up to ~24 lines, one request each.
  const denied = await checkRequest(req, { maxPerMinute: 40, dailyMax: 600, dailyKey: 'tts' });
  if (denied) {
    res.status(403).json({ error: denied });
    return;
  }

  if (req.method === 'GET') {
    res.status(200).json({ configured: isConfigured() });
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  if (!isConfigured()) {
    res.status(501).json({ error: 'Text-to-speech is not configured on this server' });
    return;
  }

  try {
    const { url, headers, payload } = buildRequest(await readBody(req));
    const upstream = await fetch(url, { method: 'POST', headers, body: JSON.stringify(payload) });
    if (!upstream.ok) {
      let message = 'Speech service error ' + upstream.status;
      try {
        const data = await upstream.json();
        const detail = data && (data.error && data.error.message ? data.error.message : data.detail);
        if (typeof detail === 'string' && detail) message = detail;
      } catch {
        /* keep the generic message */
      }
      throw new HttpError(upstream.status === 401 || upstream.status === 403 ? 502 : upstream.status, message);
    }
    const audio = Buffer.from(await upstream.arrayBuffer());
    if (!audio.length) throw new HttpError(502, 'The speech service returned no audio');
    res.statusCode = 200;
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'audio/mpeg');
    res.setHeader('Cache-Control', 'no-store');
    res.end(audio);
  } catch (e) {
    if (res.headersSent) return;
    const status = e instanceof HttpError ? e.status : 500;
    res.status(status).json({ error: e instanceof HttpError ? e.message : 'Proxy error: ' + (e && e.message ? e.message : e) });
  }
}

module.exports = ttsProxy;
module.exports.buildRequest = buildRequest;
module.exports.isConfigured = isConfigured;
module.exports.HttpError = HttpError;
