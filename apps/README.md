# Mole in the Mine online

| Folder | What it is |
|---|---|
| `packages/engine` | The rules, shared by server and page |
| `packages/protocol` | Messages between them, and move timings |
| `apps/server` | Rooms, on Cloudflare Workers and Durable Objects |
| `apps/client` | The page: React, with the 3D table in `src/table3d` |

Run these from the top folder:

- `npm install` once, then `npm run dev` to play at http://127.0.0.1:8787
- `npm run dev:phone` to also reach it from phones on the same Wi-Fi
- `node tools/recorder/server.mjs` to record sound effects, then `python tools/recorder/clean.py` to clean them and put them in the game
- `npm test` for the unit tests
- `npm run e2e` to play a round on three phone sizes in Chrome and check for leaked information
- `SAFARI=1 npm run e2e` (in Git Bash) to do the same with an iPhone 14 in WebKit, after `npx playwright-core install webkit`
- `SITE=https://mole-in-the-mine.tpoborne.workers.dev npm run e2e` to play that round on the live site
- `npm run deploy` to check everything and put it online (needs `npx wrangler login` first)
