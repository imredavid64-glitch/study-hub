/**
 * Tiny local stand-in for Vercel's serverless runtime so `/api/*` works under
 * `npm run dev` (vite proxies /api -> :3210). Loads .env.local / .env itself.
 */
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

for (const f of ['.env.local', '.env']) {
  const p = path.join(__dirname, '..', f);
  if (!fs.existsSync(p)) continue;
  for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && m[2] && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const PORT = +process.env.DEV_API_PORT || 3210;
http
  .createServer(async (req, res) => {
    const name = (req.url || '').split('?')[0].replace(/^\/api\//, '').replace(/[^a-z0-9-]/gi, '');
    const file = path.join(__dirname, '..', 'api', name + '.js');
    if (!name || !fs.existsSync(file)) {
      res.statusCode = 404;
      res.end('Not found');
      return;
    }
    res.status = code => ((res.statusCode = code), res);
    res.json = obj => (res.setHeader('Content-Type', 'application/json'), res.end(JSON.stringify(obj)));
    try {
      delete require.cache[require.resolve(file)];
      await require(file)(req, res);
    } catch (e) {
      console.error(e);
      if (!res.headersSent) res.status(500).json({ error: String(e && e.message) });
    }
  })
  .listen(PORT, () => console.log('dev api on http://localhost:' + PORT));
