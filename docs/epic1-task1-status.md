# Epic 1: Task 1 of each story, acceptance and baseline status

Last checked on **2026-12-02** against the professor's *tasks for first epic* (per-task criteria and the baseline) and the DevDocs AI proposal. Scope is Task 1 of Stories 1–4. Each task is done only when its own criteria and the baseline are both met.

Each task has one main record using the same structure (criteria and evidence, design, configuration, API, tests, live verification, logging, limitations, baseline):

| Task | Main record | Demo steps |
|---|---|---|
| Story 1 Task 1 | [story1-task1-pdf-ingestion.md](story1-task1-pdf-ingestion.md) (+ [20-chunk review annex](story1-task1-manual-review.md)) | 1.1–1.3 |
| Story 2 Task 1 | [story2-task1-implementation.md](story2-task1-implementation.md) | 2.1–2.3 |
| Story 3 Task 1 | [story3-task1-metadata-filtering.md](story3-task1-metadata-filtering.md) | 3.1–3.5 |
| Story 4 Task 1 | [story4-task1-reranker.md](story4-task1-reranker.md) | 4.1–4.2 |

The demo steps refer to [demo-runbook.md](demo-runbook.md) and the [demo Postman collection](../postman/DevDocs-Epic1-Task1-Demo.postman_collection.json). That collection has 29 checks, and all pass through the gateway (2026-12-02).

## Story 1 Task 1: PDF ingestion

| Criterion | Status | Evidence |
|---|---|---|
| Sample PDFs incl. one with tables and one with multiple columns ingested end to end | ✅ | `compliance_responsibilities.pdf` (table) and ACL L16-1570 (two-column), re-ingested under Ollama. See [story1-task1-pdf-ingestion.md](story1-task1-pdf-ingestion.md). |
| Every chunk carries doc_id, version, source, page, chunk_index, checksum | ✅ | All 313 chunks in the DB have all six keys; `chk_chunks_metadata_contract` (V3) enforces this in PostgreSQL. |
| Chunk size, overlap and embedding model configurable and documented | ✅ | `CHUNK_SIZE`, `CHUNK_OVERLAP`, `EMBEDDING_PROVIDER`, `OLLAMA_EMBEDDING_MODEL` in `.env.example` and the [README](../README.md#configuration). |
| Re-running the same file creates no duplicates | ✅ | Two re-runs: chunk IDs unchanged and the second run made no change at all (fingerprints in the [annex](story1-task1-manual-review.md)). |
| Manual check of 20 random chunks shows no broken text | ✅ | Seeded 20-chunk review, 20/20 PASS ([annex](story1-task1-manual-review.md)). Content is byte-identical after the Ollama re-ingestion. |

## Story 2 Task 1: Internet ingestion

| Criterion | Status | Evidence |
|---|---|---|
| A web page, a remote PDF and one third-party repo's docs ingested | ✅ | Spring `core.html`, Oracle `firstcup.pdf` (115 chunks), pinned MkDocs `docs/user-guide` (123 chunks). See [story2-task1-implementation.md](story2-task1-implementation.md). |
| Boilerplate (navigation, footers, cookie banners) removed | ✅ | Extractor fixtures, plus marker search over the 239 persisted chunks. |
| Source URL and fetch date stored in metadata | ✅ | `source_url` and UTC `fetch_date` on every Story 2 chunk (root and `page`). |
| One failed source logged, rest of batch continues | ✅ | Live batch: `.invalid` failed (WARN), the other 3 succeeded. |

## Story 3 Task 1: Safe metadata filtering

| Criterion | Status | Evidence |
|---|---|---|
| URL params parsed into a validated filter object; raw strings never reach the DB | ✅ | `MetadataFilterParser` builds the typed `MetadataFilter`; SQL comes only from enum constants and every value is bound. A JSON-body filter is ignored. See [story3-task1-metadata-filtering.md](story3-task1-metadata-filtering.md). |
| Only whitelisted fields and operators accepted | ✅ | 8 fields with an operator matrix per field; parser tests. |
| Invalid filter → 400 listing the valid fields | ✅ | `FilterExceptionHandler`; endpoint tests and Postman items 07–09. |
| AND/OR works, with a committed Postman collection | ✅ | [`postman/DevDocs-Story3-Metadata-Filters.postman_collection.json`](../postman/DevDocs-Story3-Metadata-Filters.postman_collection.json): 11 requests, 27/27 checks passing live. |
| Null filter falls through to the standard flow | ✅ | Endpoint test and Postman item 01 (`appliedFilter: null`, versionId-scoped). |

## Story 4 Task 1: Reranker

| Criterion | Status | Evidence |
|---|---|---|
| Retrieve wider top-N (20), rerank to top-k (5) | ✅ | `candidateCount` = max(topK, 20); the response reports `candidates: 20, returned: 5`. |
| Golden set shows improvement in MRR or recall@k | ✅ | MRR 0.577 → 0.978, recall@1 0.283 → 0.883, recall@5 0.85 → 0.967 on 30 questions. See [story4-task1-reranker.md](story4-task1-reranker.md). |
| Model version pinned; added latency documented | ✅ | `mmarco-mMiniLMv2-L12-H384-v1@1427fd65`, TEI image pinned by digest. Latency p50 1.8 s / p95 2.2 s. |
| Reranker failure keeps original order | ✅ | Unit tests, plus a live run with the reranker stopped: HTTP 200, vector order, WARN log. |

## Baseline, per task

| Baseline item | S1T1 | S2T1 | S3T1 | S4T1 |
|---|:-:|:-:|:-:|:-:|
| Peer-reviewed and merged to `main` | ✅¹ | ✅¹ | ✅¹ | ✅¹ |
| Tests pass, incl. success and failure paths | ✅ | ✅ | ✅ | ✅ |
| No secrets; configuration documented | ✅ | ✅ | ✅ | ✅ |
| Errors and key events logged | ✅ | ✅ | ✅ | ✅ |
| README/docs updated | ✅ | ✅ | ✅ | ✅ |
| **Demonstrated to the Product Owner** | ⏳ | ⏳ | ⏳ | ⏳ |

⏳ The Product Owner demonstration is the one open item for all four tasks. The project owner must do it.

**Tests (fresh run on 2026-12-02, all passing; 290 tests in total):**

| Module | Tests | Covers |
|---|---:|---|
| ingest-static | 44 | S1T1 |
| ingest-dynamic | 139 | S2T1 |
| document-service | 17 | S1T1, S2T1 |
| pre-retrieval-service | 76 | S3T1, S4T1 |
| post-retrieval-service | 14 | answer generation (outside Task 1 scope) |

Success-path and failure-path examples:

| Task | Success path | Failure path |
|---|---|---|
| S1T1 | `ChunkPersistenceServiceTest` (persist, idempotent re-ingest) | `shouldRejectPdfWhenChecksumDoesNotMatchVersion`, `shouldRejectNonStaticDocument` |
| S2T1 | `DynamicIngestionServiceTest` (batch) | `.invalid` source isolated, oversize PDF, truncated GitHub tree |
| S3T1 | `FilterEndpointsTest` (AND/OR, null filter) | Invalid field / operator / mode returns 400 |
| S4T1 | `RerankingServiceTest` (reorder) | Reranker down, 5xx or bad JSON keeps vector order |

**Secret scan:** the diff `dbe9c23..HEAD` and all tracked files were scanned for API-key, token and private-key patterns. Nothing was found. `.env` is git-ignored.

## Review record

¹ This is an individual project. The proposal (§11 Q6) asks the Product Owner what alternative to peer review is acceptable, and the review used here should be confirmed with the Product Owner. Review steps used:

1. Self-review of each change before commit.
2. An independent automated code review of `dbe9c23..HEAD` (all four tasks plus the V4 migration). It had a read-only brief and no context from the implementation session. Result: **no blockers**, and four should-fix findings, all fixed and pushed:

   | Finding | Fix |
   |---|---|
   | A lone `filter` with commas (e.g. `document_id:in:12,13`) was split by Spring and rejected | Read values via `getParameterValues`; regression test and Postman item 11 |
   | Over 32 reranker candidates exceeded the TEI batch limit and silently fell back | Candidates capped at 32, any tail keeps vector order, TEI flag made explicit |
   | A remote PDF over 5 MiB could be truncated and parsed as complete | PDFs that reach the cap are rejected |
   | A half-finished ingest leaves an empty version, so later runs conflict | Manual recovery procedure documented |

   Nits fixed: truncated GitHub tree listings now fail the source, and existing-source lookup uses an indexed endpoint instead of listing every document.

## Deviations from the proposal to mention in the demo

The professor's reference setup (module names, ports, Spring AI, embedding size) was given as guidance, not as acceptance criteria. Deviations from it and from the proposal:

- **Reranker location:** the cross-encoder runs in `pre-retrieval-service`, where retrieval and the existing ranking step already lived. The professor's diagram puts reranking in the retrieval-post service. The behaviour required by the criteria does not depend on which service hosts it.
- **Module names:** the services are `pre-retrieval-service` / `post-retrieval-service` rather than `retrieval-pre` / `retrieval-post`.
- **No Spring AI:** embeddings and LLM calls use Spring `RestClient` directly (Ollama for embeddings, Cloudflare Workers AI for generation, a TEI cross-encoder) rather than Spring AI. The proposal lists Spring AI in its stack.
- **Ports:** the gateway (8080) is the documented entry point and routes every API used in the demo. The individual services are still also published on their own ports (8081–8086) for diagnostics; the reference setup exposes only the gateway.
- **Embedding size:** the embeddings are 768-dim from local Ollama `nomic-embed-text`. The reference example used 1536 for an OpenAI model and itself says the size must match the chosen model.
- **Golden set:** the 30 questions (Vietnamese) cover one Spring Boot 4.2 document version (11 chunks). Unanswerable questions belong to Story 4 Task 4, which is outside this Task 1 scope.
