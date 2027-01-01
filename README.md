# Shadow Harvest — PWA gateway-ready deployment

This repository currently contains a deployable, single-page PWA shell and a server-side AI gateway adapter. The uploaded source archive was inspected, but the original 100-file React/TypeScript application has **not yet been imported into this empty repository**. This initial commit establishes a working deployment baseline; it does not claim to reproduce all original application modules.

## Deploy

- Render: create a Blueprint from this repository; `render.yaml` defines the web service.
- Node host: Node 20+, run `npm install` then `npm start`.
- Health: `/api/health`.

## Fixing “AI gateway is not provisioned yet”

The message means the running server has no usable provider credentials. A code change cannot manufacture or provision those credentials. In the hosting dashboard, add either:

**Kimi gateway**
- `KIMI_AGENTGW_API_KEY`
- `KIMI_AGENTGW_BASE_URL` (the platform-provided OpenAI-compatible base URL; include the required API path)
- Optional: `APP_ID`, `KIMI_MODEL`

**Gemini fallback**
- `GEMINI_API_KEY`
- Optional: `GEMINI_MODEL` (defaults to `gemini-2.5-flash`)

Save the secrets and redeploy/restart the service. Never put keys in browser code, commit them, or expose them in client-visible configuration. Kimi is preferred when both providers are configured; Gemini is used when Kimi is not configured.

The health endpoint reports configuration presence only; it does not prove that credentials are valid or that the upstream provider is reachable. Send a test request from the UI after deployment.

## Local development

```sh
npm install
npm run check
npm start
```

Open http://localhost:3000. Without server-side AI credentials, the PWA and offline shell remain usable, and the AI endpoint returns an actionable `AI_NOT_PROVISIONED` response.

## PWA behavior

- Standalone installable web app with a web manifest.
- Service worker caches the application shell and static GET requests.
- API calls are never cached.
- Network failure falls back to the cached app shell.

## Security and operational notes

- API keys remain on the server.
- AI endpoint validates prompt length and applies a per-IP rate limit.
- AI calls have upstream timeouts; do not automatically retry potentially billable calls.
- Offline availability applies to the shell, not AI inference.
- Verify outputs and respect provider quotas and terms.
