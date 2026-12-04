# loosedraw

A hand-drawn whiteboard for diagrams, notes and sketches. It runs in the browser, works offline after the first visit, and keeps your scenes on your own device.

## What it does

- Shapes, sticky notes, text, pen and highlighter, in a hand-drawn style
- Arrows that stay attached to shapes, with any number of points, curves or right-angled elbows
- Tables, LaTeX formulas, frames, and a library of about 100 ready-made shapes
- Mermaid flowcharts turned into editable diagrams
- Tabs, folders, version history and a trash for deleted scenes
- Export to PNG and SVG, and import of `.excalidraw` files
- An SDK and an MCP server, so code and AI tools can create diagrams (see `sdk/` and `mcp/`)

## Run it locally

```bash
npm install
```

```bash
npm run dev
```

Then open http://localhost:5173.

## Build

```bash
npm run build
```

The site is written to `dist/`.

## Deploy

```bash
npm run deploy
```

This builds the site and publishes it to GitHub Pages.

## Accounts and cloud sync (Supabase)

loosedraw works without an account; scenes are saved in the browser. With a
Supabase project connected, a **Sign in** button appears and scenes sync to
the user's account across devices.

- Schema and access rules: `supabase/migrations/`
- Client and sync: `src/cloud/` (`decide.ts` is the per-scene rule; `npm test` checks it)
- Settings: copy `.env.example` to `.env.local` and fill in the project URL and
  publishable key. Never put the secret key in the app.

Local development with Docker:

```bash
npx supabase start          # local Postgres, auth, and a test mailbox at http://127.0.0.1:54324
npx supabase status -o env  # shows API_URL and PUBLISHABLE_KEY for .env.local
```
