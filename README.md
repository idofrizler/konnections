<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/drive/1nTQ49FXEuUKMzi0H9yC-rgdz2DpeU36W

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Run the app:
   `npm run dev`

## Puzzle API

The Azure Function fetches puzzles directly from
`https://www.nytimes.com/svc/connections/v2/YYYY-MM-DD.json` and caches them in
Azure Blob Storage. No LLM, Google API key, or Search grounding is required.
This is the endpoint used by the NYT site, not a documented public API with an
availability guarantee. If it is unavailable or returns invalid data, the API
serves the existing fallback puzzle without caching it.

For the backend, copy `api/local.settings.json.template` to
`api/local.settings.json`, configure `AZURE_STORAGE_CONNECTION_STRING` and
`RESET_SECRET`, then run `npm ci`, `npm run build`, and `npm start` in `api/` with
Azure Functions Core Tools installed. The frontend calls `/api/puzzle`; use an Azure Static Web
Apps local proxy to connect the Vite frontend to the Functions backend.

Run backend tests with `npm test --prefix api`.
