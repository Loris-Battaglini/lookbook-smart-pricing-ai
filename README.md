# LookBook Smart Pricing AI

React/Vite frontend and Express backend for garment pricing evaluations.

## Requirements

- Node.js 20 or newer
- npm
- Optional OpenAI API key for live evaluations

## Local setup

1. Install dependencies:
   ```bash
   npm --prefix backend install
   npm --prefix frontend install
   ```
2. Copy the backend environment template:
   ```bash
   cp backend/.env.example backend/.env
   ```
   On Windows PowerShell, use `Copy-Item backend/.env.example backend/.env`.
3. For deterministic local development, keep `MOCK_LLM=true`. For live OpenAI evaluations, set `MOCK_LLM=false` and provide `OPENAI_API_KEY`.
4. Start the backend:
   ```bash
   npm run backend
   ```
5. In another terminal, start the frontend:
   ```bash
   npm run dev
   ```
6. Open `http://localhost:5173`. The Vite proxy sends `/api` requests to `http://localhost:3001`.

## Environment

The backend reads `backend/.env`. Safe placeholders and descriptions are in `backend/.env.example`.

- `PORT`: backend port, default `3001`.
- `CORS_ORIGIN`: comma-separated browser origins; default `http://localhost:5173`.
- `MAX_BODY_SIZE`: Express JSON body limit, default `15mb`.
- `MOCK_LLM`: `true` uses deterministic mock evaluations without OpenAI.
- `OPENAI_API_KEY`: required when `MOCK_LLM` is not `true`.
- `OPENAI_MODEL`: optional live model, default `gpt-4o-mini`.
- `OPENAI_TIMEOUT_MS`: optional live request timeout, default `15000`.
- `CONVERSATIONS_FILE`: conversation JSON path, default `data/conversations.json`.

Never commit real API keys or local `.env` files.

## Commands

```bash
npm run test:backend
npm run lint
npm run build
```

- `test:backend` runs Node tests with isolated temporary stores.
- `lint` runs frontend ESLint.
- `build` creates the production frontend bundle in `frontend/dist`.

## Staging and production

1. Install dependencies with `npm --prefix backend install --omit=dev` and `npm --prefix frontend install`.
2. Build the frontend with `npm run build`.
3. Configure backend environment variables in the hosting platform rather than committing `.env`.
4. Set `MOCK_LLM=false`, provide `OPENAI_API_KEY`, and set `CORS_ORIGIN` to the exact deployed frontend origin(s), comma-separated.
5. Set `CONVERSATIONS_FILE` to a persistent writable path or replace the JSON store with a database for multi-instance deployments.
6. Serve `frontend/dist` from a static host/CDN and proxy `/api` to the Express backend, or host both behind the same reverse proxy.
7. Set `PORT` from the hosting platform when required and use HTTPS.
8. Verify `/api/evaluate` from the deployed frontend, including allowed CORS, text/image submissions, follow-up conversation ID, and error responses.

## Deployment security and storage notes

- Rotate any local `OPENAI_API_KEY` that has ever been stored in `backend/.env` before staging or production deployment. `backend/.env` is ignored by Git, but local keys should not be reused.
- Render free-tier filesystem storage is ephemeral. The current JSON conversation store may lose conversations after restart/redeploy or when the instance is replaced. Use Render persistent disk or a database for production conversation persistence.
