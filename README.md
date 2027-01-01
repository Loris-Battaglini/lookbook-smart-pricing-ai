# LookBook Smart Pricing AI

React/Vite frontend and Express backend for garment pricing evaluations.

## Live Demo & Deploy

- **Frontend (Vercel):** [https://lookbook-smart-pricing-ai.vercel.app/](https://lookbook-smart-pricing-ai.vercel.app/)
- **Backend (Render):** [https://lookbook-smart-pricing-ai-kmj9.onrender.com](https://lookbook-smart-pricing-ai-kmj9.onrender.com)

The application uses a separated deployment architecture: the React/Vite frontend is hosted on Vercel, while the Node.js/Express backend runs on Render. The rewrite in `frontend/vercel.json` forwards `/api/*` requests from the frontend to the Render backend, so the application can continue making relative `/api/evaluate` requests.

## Demo mode (`MOCK_LLM=true`)

The online live demo currently runs with `MOCK_LLM=true` to avoid consuming OpenAI API credits. The mock still returns the validated evaluation JSON structure, including `conversationId`, suggested price, minimum/maximum range, motivation, selling tips, and image-upload detection in the conversation turn.

The code is ready for live OpenAI evaluations. Set `MOCK_LLM=false` and provide an active `OPENAI_API_KEY` in the backend environment, either in Render's Environment settings or locally in `backend/.env`.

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

- `MOCK_LLM`: `true` enables the demo/mock evaluation; use `false` for OpenAI evaluations.
- `OPENAI_API_KEY`: active OpenAI key required when `MOCK_LLM=false`.
- `OPENAI_MODEL`: OpenAI model name; defaults to `gpt-4o-mini`.
- `MAX_BODY_SIZE`: maximum JSON request body size; defaults to `15mb`.
- `CORS_ORIGIN`: allowed browser origin(s), comma-separated; defaults to `http://localhost:5173`.
- `PORT`: backend listening port; defaults to `3001` locally and is supplied by Render in production.
- `RATE_LIMIT_PER_MINUTE`: maximum live evaluation requests per quota identity per minute; defaults to `5`.
- `DAILY_QUOTA_PER_IP`: maximum live evaluation requests per quota identity per day; defaults to `50`. The authenticated user ID is the identity when available; otherwise the backend falls back to the request IP.

In production, configure these values directly in the Render service's **Environment** panel. The local `.env` file is ignored by Git and must not be committed.

- `OPENAI_TIMEOUT_MS`: optional live request timeout, default `15000`.
- `CONVERSATIONS_FILE`: conversation JSON path, default `data/conversations.json`.

Never commit real API keys or local `.env` files.

### OpenAI request limits

When `MOCK_LLM=false`, `/api/evaluate` applies the per-minute and daily limits to the authenticated user's ID when the authentication middleware provides one. If no user ID is available, it uses the request IP, falling back to the socket address. `MOCK_LLM=true` bypasses these limits.

Quota counters are held in memory by each backend process. They reset when that process restarts and are not shared between multiple backend instances.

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
