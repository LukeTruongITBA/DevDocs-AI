# DevDocs AI – web UI

A small React + TypeScript + Vite chat UI for DevDocs AI. Its purpose is convenience; the Epic 1 Task 1 deliverables are demonstrated through the REST API and Postman (see the [root README](../README.md) and the [demo runbook](../docs/demo-runbook.md)).

What it does:

- Lists the documents and their versions (`GET /api/documents`, `GET /api/documents/{id}/versions`).
- Lets you pick a documentation source and a version, then ask a question.
- Calls `POST /api/query/answer` and shows the grounded answer with its source citations.

## Run

The backend stack must be running (`docker compose up -d` in the repository root). Then:

```powershell
cd frontend
npm install
npm run dev
```

The Vite dev server proxies `/api` to the API gateway at `http://localhost:8080` (see `vite.config.ts`).

| Script | Purpose |
|---|---|
| `npm run dev` | Development server with hot reload |
| `npm run build` | Type-check, then a production build into `dist/` |
| `npm run lint` | ESLint |
| `npm run preview` | Serve the production build |

`POST /api/query/answer` calls the cloud LLM and can take tens of seconds.
