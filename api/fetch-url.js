/**
 * Fetches a web page server-side (browsers can't, because of CORS) and returns
 * readable text for Notebooks. This is an SSRF surface, so: http(s) only,
 * public IPs only (checked on the address we actually connect to, and again on
 * every redirect), capped size, capped time, text content types only.
 */
const dns = require('node:dns').promises;
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const { checkRequest } = require('../lib/guard');

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 4;
const TIMEOUT_MS = 10000;
const MAX_TEXT_CHARS = 400000;

class FetchError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function isPrivateIPv4(ip) {
  const [a, b] = ip.split('.').map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function isPrivateIP(ip) {
  if (net.isIPv4(ip)) return isPrivateIPv4(ip);
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIPv4(mapped[1]);
    return v === '::' || v === '::1' || /^f[cd]/.test(v) || /^fe[89ab]/.test(v) || v.startsWith('ff') || v.startsWith('::ffff:');
  }
  return true;
}

/** Validate a URL string; returns a URL object or throws FetchError. */
function parseTarget(raw) {
  let url;
  try {
    url = new URL(String(raw));
  } catch {
    throw new FetchError(400, 'That is not a valid URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new FetchError(400, 'Only http(s) URLs are supported');
  if (url.username || url.password) throw new FetchError(400, 'URLs with credentials are not supported');
  if (url.port && !['80', '443', '8080', '8443'].includes(url.port)) throw new FetchError(400, 'That port is not allowed');
  return url;
}

/** Resolve the host once and refuse anything non-public. The result is pinned for the connection. */
async function resolvePublic(hostname) {
  const host = hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) {
    if (isPrivateIP(host)) throw new FetchError(400, 'That address is not allowed');
    return { address: host, family: net.isIPv6(host) ? 6 : 4 };
  }
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new FetchError(400, 'That address is not allowed');
  }
  let records;
  try {
    records = await dns.lookup(host, { all: true });
  } catch {
    throw new FetchError(502, 'Could not resolve that host');
  }
  if (!records.length || records.some(r => isPrivateIP(r.address))) throw new FetchError(400, 'That address is not allowed');
  return records[0];
}

function requestOnce(url, pinned) {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === 'https:' ? https : http;
    const req = lib.request(
      url,
      {
        method: 'GET',
        timeout: TIMEOUT_MS,
        headers: {
          'User-Agent': 'StudyHubNotebooks/1.0 (+reader)',
          Accept: 'text/html,text/plain,text/markdown,application/xhtml+xml;q=0.9,*/*;q=0.1',
          'Accept-Encoding': 'identity',
        },
        // Connect to the address we validated, not whatever DNS says next.
        lookup: (_host, _opts, cb) => cb(null, pinned.address, pinned.family),
      },
      resolve,
    );
    req.on('timeout', () => req.destroy(new FetchError(504, 'The page took too long to respond')));
    req.on('error', e => reject(e instanceof FetchError ? e : new FetchError(502, 'Could not fetch that page')));
    req.end();
  });
}

async function readCapped(res) {
  const chunks = [];
  let size = 0;
  for await (const chunk of res) {
    size += chunk.length;
    if (size > MAX_BYTES) {
      res.destroy();
      throw new FetchError(413, 'That page is too large');
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function fetchPublic(rawUrl) {
  let url = parseTarget(rawUrl);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const pinned = await resolvePublic(url.hostname);
    const res = await requestOnce(url, pinned);
    const status = res.statusCode || 0;
    if (status >= 300 && status < 400 && res.headers.location) {
      res.resume();
      url = parseTarget(new URL(res.headers.location, url).toString());
      continue;
    }
    if (status < 200 || status >= 300) {
      res.resume();
      throw new FetchError(502, 'The site responded with ' + status);
    }
    const type = String(res.headers['content-type'] || '').toLowerCase();
    if (type && !/^(text\/|application\/(xhtml\+xml|xml|json))/.test(type)) {
      res.resume();
      throw new FetchError(415, 'That link is not a text page (' + type.split(';')[0] + ')');
    }
    const buf = await readCapped(res);
    const charset = (type.match(/charset=([\w-]+)/) || [])[1];
    let body;
    try {
      body = new TextDecoder(charset || 'utf-8').decode(buf);
    } catch {
      body = buf.toString('utf8');
    }
    return { url: url.toString(), type, body };
  }
  throw new FetchError(502, 'Too many redirects');
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };

function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try {
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
      } catch {
        return m;
      }
    }
    return Object.prototype.hasOwnProperty.call(ENTITIES, e.toLowerCase()) ? ENTITIES[e.toLowerCase()] : m;
  });
}

/** Strip an HTML document to readable paragraphs. Regex-based on purpose: output is plain text only. */
function htmlToText(html) {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeEntities(titleMatch[1]).replace(/\s+/g, ' ').trim() : '';

  let body = html;
  const main = body.match(/<(article|main)\b[^>]*>([\s\S]*?)<\/\1>/i);
  if (main && main[2].length > 500) body = main[2];

  body = body
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|template|svg|iframe|nav|header|footer|aside|form|button)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(br|hr)\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|article|li|tr|h[1-6]|blockquote|pre|table|ul|ol)>/gi, '\n\n')
    .replace(/<h([1-6])\b[^>]*>/gi, (_m, n) => '\n\n' + '#'.repeat(+n) + ' ')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<[^>]+>/g, ' ');

  const text = decodeEntities(body)
    .replace(/[ \t\f\v ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_TEXT_CHARS);
  return { title, text };
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 10000) throw new FetchError(413, 'Request is too large');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw new FetchError(400, 'Request body is not valid JSON');
  }
}

async function fetchUrlHandler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Content-Type', 'application/json');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const denied = await checkRequest(req, { maxPerMinute: 20, dailyMax: 300, dailyKey: 'fetch-url' });
  if (denied) {
    res.status(403).json({ error: denied });
    return;
  }
  try {
    const body = await readJsonBody(req);
    const page = await fetchPublic(body.url);
    const isHtml = /html/.test(page.type) || /^\s*<(!doctype|html)/i.test(page.body);
    const { title, text } = isHtml ? htmlToText(page.body) : { title: '', text: page.body.slice(0, MAX_TEXT_CHARS).trim() };
    if (text.length < 50) throw new FetchError(422, 'No readable text found on that page');
    res.status(200).json({ url: page.url, title: title || new URL(page.url).hostname, text });
  } catch (e) {
    const status = e instanceof FetchError ? e.status : 500;
    res.status(status).json({ error: e instanceof FetchError ? e.message : 'Could not fetch that page' });
  }
}

module.exports = fetchUrlHandler;
module.exports.htmlToText = htmlToText;
module.exports.isPrivateIP = isPrivateIP;
module.exports.parseTarget = parseTarget;
module.exports.decodeEntities = decodeEntities;
