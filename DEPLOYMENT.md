# Production Deployment

Study Hub is a static SPA (Vite + vanilla TypeScript). It deploys to any static host — Vercel, Netlify, Cloudflare Pages, GitHub Pages, etc.

## Quick Deploy (Vercel)

```bash
# Build
npm run build

# Deploy
vercel --prod
```

## Build Output

- `npm run build` → TypeScript check + Vite production build in `dist/`
- Output is ~107 KB gzipped (single JS bundle + HTML)
- No server required — pure static hosting

## Environment Variables

None required by default. The app runs fully client-side with `localStorage` persistence.

If you later add Supabase sync (see `supabase-setup.md`), add these to your hosting provider:

```bash
VITE_SUPABASE_URL=your-supabase-project-url
VITE_SUPABASE_ANON_KEY=your-supabase-anon-key
```

## PWA

The app includes a `manifest.webmanifest` and `favicon.svg` for installability. Add a service worker if you want offline-first behavior beyond `localStorage`.

## Data Privacy

All user data stays in the browser (`localStorage`). No telemetry, no analytics, no external API calls are made by the default build.