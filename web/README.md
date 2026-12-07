# FitTwin Food Journal (`web/`)

This directory contains the React PWA frontend, shared nutrition logic, local Node/SQLite server, Cloudflare Worker entrypoint, and test suite.

For the full overview, live demo link, phone installation guide, walkthrough, and roadmap, see [../README.md](../README.md).

## Quick commands (Node.js >= 24.10.0)

```sh
npm install
cp .env.example .env   # add DEEPSEEK_API_KEY for AI features
npm run build
npm test
npm start              # http://localhost:8787
```

Deploy the Cloudflare Worker (`fittwin-journal`):

```sh
npx wrangler deploy
```
