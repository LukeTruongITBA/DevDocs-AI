# Demo runbook: Epic 1, Task 1 of Stories 1–4

Target length: about 10–12 minutes. Every step goes through the API gateway (`http://localhost:8080`) and is repeatable: the data is already ingested, so re-running is idempotent and never changes the database.

Evidence for every acceptance criterion: [epic1-task1-status.md](epic1-task1-status.md).

## 0. Before the demo (about 10 minutes, do not skip)

1. Start **Docker Desktop** and **Ollama**. The embedding model `nomic-embed-text:137m-v1.5-fp16` must be pulled (`ollama list`).
2. Start or confirm the stack, and wait until every container is `Up`:

   ```powershell
   docker compose up -d
   ```

   ```powershell
   docker compose ps
   ```

3. In Postman, import `postman/DevDocs-Epic1-Task1-Demo.postman_collection.json`. Then set the collection variables `tablePdfPath` and `twoColumnPdfPath` to the two sample PDFs on this machine.
4. Do a full dry run once. This also warms the reranker, whose first call is slow:

   ```powershell
   node postman/run-collection.mjs postman/DevDocs-Epic1-Task1-Demo.postman_collection.json --var tablePdfPath=<path> --var twoColumnPdfPath=<path>
   ```

   Expected: `… passed, 0 failed`. If anything fails, see *Troubleshooting* below before starting.
5. Keep the backup recording ready (see *Backup plan*).

Do **not** demo `POST /api/query/answer` live. It calls the cloud LLM and took about 87 s on 2026-11-27. Use `/api/query/retrieve`, which shows every Task 1 feature.

## 1. Opening (1 min)

> "DevDocs AI is a version-aware RAG assistant for Java/Spring documentation. It runs as Spring Boot microservices behind one gateway, on PostgreSQL + pgvector, with a local Ollama embedding model and a pinned cross-encoder reranker. I'll show Task 1 of each of the four stories, each with its acceptance criteria."

Optionally show the architecture with `docker compose ps`.

## 2. Story 1 Task 1: PDF ingestion (2 min)

| Step | Request | What to point at |
|---|---|---|
| 1.1 | Table PDF upload | `alreadyIngested: true`, `chunkCount: 5`: re-running the same file creates **no duplicates** |
| 1.2 | Two-column PDF upload | `chunkCount: 39`, also idempotent |
| 1.3 | Retrieve, filtered to the paper | Every chunk's `metadata` has **doc_id, version, source, page, chunk_index, checksum** |

> "Chunk size, overlap and embedding model are configuration (`CHUNK_SIZE`, `CHUNK_OVERLAP`, `OLLAMA_EMBEDDING_MODEL`), documented in the README. The 20-random-chunk manual review is in `docs/story1-task1-manual-review.md`: 20/20 pass, including the table page and the two-column reading order."

## 3. Story 2 Task 1: Internet ingestion (2–3 min)

| Step | Request | What to point at |
|---|---|---|
| 2.1 | Batch of 4 sources | The **first** source (`.invalid`) fails, yet the web page, remote PDF and GitHub repo docs all succeed: `succeeded: 3, failed: 1` |
| 2.2 | Retrieve, Oracle PDF | `source_url`, `fetch_date` (UTC) and `pdf_page_number` in the metadata |
| 2.3 | Retrieve, MkDocs repo docs | Clean content: no navigation, cookie banners or "edit on GitHub" text |

Optionally show the failure log line:

```powershell
docker logs devdocs-ingest-dynamic 2>&1 | Select-String "batch source failed" | Select-Object -Last 1
```

> "Each source is isolated: one failure is logged and the batch continues. Re-running is safe, because unchanged sources are skipped by checksum."

## 4. Story 3 Task 1: Safe metadata filtering (2–3 min)

| Step | Request | What to point at |
|---|---|---|
| 3.1 | No filter | `appliedFilter: null`: the standard flow is unchanged |
| 3.2 | `filter=source_type:eq:WEB&filter=document_id:in:12,13` | AND of two conditions; every result matches |
| 3.3 | `…&filterMode=OR` | OR across two documents |
| 3.4 | `filter=content:eq:password&filter=page:eq:abc` | **HTTP 400** listing both errors and every valid field and operator |
| 3.5 | `filter=version:eq:1' OR '1'='1` | Zero rows: the value is a bound parameter, never SQL |

> "Filters arrive as URL parameters, are parsed into a typed filter object against a whitelist of 8 fields, and only enum constants ever become SQL text. The full Story 3 Postman collection has 27 checks."

## 5. Story 4 Task 1: Reranker (2 min)

| Step | Request | What to point at |
|---|---|---|
| 4.1 | Retrieve top-5 | `reranking.strategy: cross-encoder`, `candidates: 20`, `returned: 5`, model pinned `…@1427fd65…`, `latencyMs`; `rerankedResults` order differs from `results` |
| 4.2 | *(manual)* `docker stop devdocs-reranker`, re-send 4.1, then `docker start devdocs-reranker` | `strategy: vector-order` with a `fallbackReason`; still HTTP 200 and the original order |

> "On the 30-question golden set, the cross-encoder raises MRR from 0.58 to 0.98 and recall@1 from 0.28 to 0.88 (`docs/story4-task1-reranker.md`). Added latency is about 1.8 s p50 on CPU, documented."

After 4.2, wait until `docker logs devdocs-reranker` shows `Ready` before any further query.

## 6. Baseline (1 min)

> "For every task: tests for success and failure paths (all modules green), no secrets in the repo, documented configuration, logged errors and events, and updated docs. The code is merged to main. As a solo project, review was self-review plus an independent automated review; its findings were fixed and recorded in `docs/epic1-task1-status.md`."

## Troubleshooting

| Symptom | Fix |
|---|---|
| Connection refused on 8080 | `docker compose ps`; restart the gateway with `docker compose up -d api-gateway` |
| 4.1 shows `vector-order` | Reranker still loading: wait for `Ready` in `docker logs devdocs-reranker`, then retry |
| Retrieve returns 500 / embedding error | Ollama is not running, or the model is missing: `ollama list` |
| 1.1/1.2 return 409 checksum mismatch | Wrong PDF file selected: point the variable at the original sample file |
| 2.1 is slow (about 15 s) or a non-`.invalid` source fails | Internet is slow or blocked: show the backup recording for this step |

## Backup plan

Record the dry run once (screen recording of Postman plus `docker compose ps`). If any live step misbehaves, say so plainly and switch to the recording for that step only.
