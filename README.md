# DevDocs AI

A version-aware retrieval-augmented generation (RAG) assistant for Java and Spring developers. It is an individual project for **Epic 1 (RAG)**, with a deadline of 7 December 2026.

## At a glance

| | |
|---|---|
| **Delivered scope** | Task 1 of Stories 1–4: PDF ingestion, internet ingestion, safe metadata filtering, cross-encoder reranking |
| **Status** | All acceptance criteria of the four tasks are met and verified on the live system. Baseline is met except the Product Owner demonstration, which is pending. See [docs/epic1-task1-status.md](docs/epic1-task1-status.md) |
| **Demo** | [docs/demo-runbook.md](docs/demo-runbook.md) and [postman/DevDocs-Epic1-Task1-Demo.postman_collection.json](postman/DevDocs-Epic1-Task1-Demo.postman_collection.json) (29 checks, all passing) |
| **Stack** | Java 21, Spring Boot 4, Spring Cloud Gateway + Eureka, PostgreSQL 17 + pgvector 0.8, Ollama `nomic-embed-text` (768-dim embeddings), Hugging Face TEI cross-encoder, Cloudflare Workers AI (answer generation), Docker Compose |

## Epic 1 – Task 1 deliverables

Each story's Task 1 has one main record. Every record uses the same structure:

0. Status line
1. Summary
2. Acceptance criteria and evidence
3. Design
4. Configuration
5. API and usage
6. Automated tests
7. Live verification
8. Logging
9. Limitations
10. Baseline

| Story – Task 1 | What it delivers | Main record | Demo steps |
|---|---|---|---|
| **Story 1** – PDF ingestion | Upload a registered PDF; layout-aware parsing (tables, two columns); overlapping chunks; embeddings; the full metadata schema with a stable `doc_id`; idempotent re-ingestion | [docs/story1-task1-pdf-ingestion.md](docs/story1-task1-pdf-ingestion.md) (+ [20-chunk review annex](docs/story1-task1-manual-review.md)) | 1.1–1.3 |
| **Story 2** – Internet ingestion | A batch of web pages, remote PDFs and GitHub repository docs; boilerplate removed; source URL and fetch date in metadata; a failing source is isolated | [docs/story2-task1-implementation.md](docs/story2-task1-implementation.md) | 2.1–2.3 |
| **Story 3** – Safe metadata filtering | URL `filter=field:op:value` parameters checked against a whitelist; AND/OR; 400 listing the valid fields; a null filter keeps the standard flow; values are always bound, never concatenated into SQL | [docs/story3-task1-metadata-filtering.md](docs/story3-task1-metadata-filtering.md) (+ [Postman collection](postman/DevDocs-Story3-Metadata-Filters.postman_collection.json)) | 3.1–3.5 |
| **Story 4** – Cross-encoder reranker | Retrieve top-20, rerank to top-5 with a pinned multilingual cross-encoder; MRR 0.58 → 0.98 on the golden set; falls back to vector order on failure | [docs/story4-task1-reranker.md](docs/story4-task1-reranker.md) (+ [benchmark](data/evaluation/rerank_benchmark_2026-11-27.json)) | 4.1–4.2 |

### Baseline (applies to every task)

| Baseline item | S1 | S2 | S3 | S4 | Where |
|---|:-:|:-:|:-:|:-:|---|
| Code is peer-reviewed and merged to `main` | ✅ | ✅ | ✅ | ✅ | [Review record](docs/epic1-task1-status.md#review-record) |
| Automated tests pass, with success- and failure-path tests | ✅ | ✅ | ✅ | ✅ | [Running tests](#running-tests) and §6 of each record |
| No secrets in the repository; configuration documented | ✅ | ✅ | ✅ | ✅ | [Configuration](#configuration); `.env` is git-ignored |
| Errors and key events are logged | ✅ | ✅ | ✅ | ✅ | §8 of each record |
| README/docs updated | ✅ | ✅ | ✅ | ✅ | This file and [Documentation index](#documentation-index) |
| Demonstrated to the Product Owner | ⏳ | ⏳ | ⏳ | ⏳ | [Demo runbook](docs/demo-runbook.md) |

This is a solo project, so review was done as self-review plus an independent automated code review whose findings were all fixed (see the review record). Whether this counts as a substitute for peer review is a question for the Product Owner, as raised in the proposal (§11, question 6).

## Architecture

```mermaid
flowchart LR
    client["Client: Postman / web UI"] --> gw["api-gateway :8080"]
    gw --> st["ingest-static :8082<br/>Story 1: PDF"]
    gw --> dy["ingest-dynamic :8083<br/>Story 2: web, PDF, repo"]
    gw --> pre["pre-retrieval-service :8084<br/>Story 3: filters · Story 4: rerank"]
    gw --> doc["document-service :8081<br/>documents and versions"]
    dy --> doc
    pre --> post["post-retrieval-service :8085<br/>grounded answer (LLM)"]
    st --> db[("PostgreSQL + pgvector :5433")]
    dy --> db
    pre --> db
    doc --> db
    st -.-> ol["Ollama (host :11434)<br/>embeddings"]
    dy -.-> ol
    pre -.-> ol
    pre -.-> rr["reranker (TEI) :8086<br/>pinned cross-encoder"]
    gw --- eu["eureka-server :8761"]
```

| Service (folder) | Port | Responsibility |
|---|---:|---|
| `api-gateway` | 8080 | Single entry point. Routes `/api/documents/**`, `/api/ingestion/static/**`, `/api/ingestion/dynamic/**`, `/api/query/**`, `/api/retrieval/**` |
| `eureka-server` | 8761 | Service registry |
| `document-service` | 8081 | Documents and versions (registration, lookup by source URI) |
| `ingest-static` | 8082 | Story 1: PDF parsing, chunking, embedding, persistence |
| `ingest-dynamic` | 8083 | Story 2: web pages, remote PDFs, GitHub repository docs |
| `pre-retrieval-service` | 8084 | Query normalization, embedding, vector search with Story 3 filters, Story 4 reranking, context stitching |
| `post-retrieval-service` | 8085 | Grounded answer generation (Cloudflare Workers AI) |
| `reranker` | 8086 | Hugging Face Text Embeddings Inference serving the pinned cross-encoder |
| `db` | 5433 | PostgreSQL 17 + pgvector 0.8.7 |

Embeddings come from Ollama running on the host. Containers reach it through `host.docker.internal`.

## Repository layout

| Path | Contents |
|---|---|
| `api-gateway/`, `eureka-server/`, `document-service/`, `ingest-static/`, `ingest-dynamic/`, `pre-retrieval-service/`, `post-retrieval-service/` | One Spring Boot service per folder, each with its own `pom.xml`, `Dockerfile` and tests |
| `database/migrations/` | SQL migrations V1–V4, applied manually (see [Database](#database-and-migrations)) |
| `docs/` | Task records, demo runbook, status page, embedding notes; `docs/archive/` holds superseded records |
| `postman/` | Postman collections, the generator scripts for them, and a dependency-free runner |
| `data/golden_qa/` | 30-question golden set (Spring Boot 4.2) |
| `data/evaluation/` | Reranker benchmark script and results; an earlier superseded report |
| `frontend/` | Optional React chat UI (see [frontend/README.md](frontend/README.md)) |
| `compose.yaml`, `.env.example` | Local stack definition and documented configuration |
| `src/`, `pom.xml`, `HELP.md` (repository root) | The original single-module prototype from project setup. It is **not** part of the running system: Docker Compose builds only the service folders above |

## Quickstart

1. Install **Docker Desktop** and **Ollama**, then pull the embedding model:

   ```powershell
   ollama pull nomic-embed-text:137m-v1.5-fp16
   ```

2. Copy `.env.example` to `.env` and set `POSTGRES_PASSWORD`. The Cloudflare values are needed only for `/api/query/answer`. Never commit `.env`.
3. Start the stack:

   ```powershell
   docker compose up -d --build
   ```

   On first start, the `reranker` downloads its pinned model (about 0.5 GB) and then logs `Ready`.
4. Apply the migrations in order (see [Database](#database-and-migrations)).
5. Check the system end to end:

   ```powershell
   node postman/run-collection.mjs postman/DevDocs-Epic1-Task1-Demo.postman_collection.json --var tablePdfPath=<table-pdf> --var twoColumnPdfPath=<two-column-pdf>
   ```

## Configuration

`compose.yaml` reads `.env` from the repository root. All variables are listed in `.env.example`. Secrets go only in the git-ignored `.env`.

| Variable | Default | Purpose |
|---|---|---|
| `POSTGRES_DB` / `POSTGRES_USER` | `devdocs` / `devdocs` | Database name and user |
| `POSTGRES_PASSWORD` | – (secret) | Database password |
| `CHUNK_SIZE` | `1000` | Maximum chunk length in characters (Stories 1 and 2) |
| `CHUNK_OVERLAP` | `200` | Overlap between chunks; must be smaller than `CHUNK_SIZE` |
| `OLLAMA_EMBEDDING_URL` | `http://host.docker.internal:11434/api/embed` | Ollama endpoint (outside compose: `http://localhost:11434/api/embed`) |
| `OLLAMA_EMBEDDING_MODEL` | `nomic-embed-text:137m-v1.5-fp16` | Embedding model (768-dim), stored per chunk |
| `OLLAMA_EMBEDDING_BATCH_SIZE` | `16` | Chunks per embedding request |
| `INGESTION_MAX_PAGES` | `100` | Maximum pages or repository files per dynamic source |
| `INGESTION_REQUEST_TIMEOUT_SECONDS` | `20` | Timeout for each outbound fetch |
| `INGESTION_MAX_BATCH_SOURCES` | `4` | Maximum sources per batch request |
| `INGESTION_MAX_EXTRACTED_CHARACTERS` | `100000` | Maximum extracted characters per dynamic source |
| `INGESTION_MAX_CHUNKS_PER_SOURCE` | `200` | Maximum chunks per dynamic source |
| `RERANKER_CANDIDATE_COUNT` | `20` (1–32) | Wider top-N retrieved before reranking. Also `RERANKER_ENABLED` (`true`) and `RERANKER_URL` (compose: `http://reranker:80`) |
| `CLOUDFLARE_ACCOUNT_ID` / `CLOUDFLARE_API_TOKEN` | – (secrets) | Answer generation only |
| `CLOUDFLARE_LLM_MODEL` | `@cf/zai-org/glm-4.7-flash` | Answer generation model |
| `GEMINI_API_KEY`, `GEMINI_LLM_MODEL`, `EMBEDDING_MAX_ATTEMPTS`, `EMBEDDING_*_BACKOFF_MILLIS`, `EMBEDDING_JITTER_RATIO` | see `.env.example` | Legacy Gemini path (1536-dim column), used only when a service runs with `EMBEDDING_PROVIDER=gemini` outside compose. Retries are off by default |

Two embedding columns exist side by side:
- `chunks.embedding_ollama VECTOR(768)` is the default, used by compose.
- `chunks.embedding VECTOR(1536)` is the legacy Gemini column.

Each provider validates its own dimension count, and the retrieval side routes each query to the column that matches its dimension. See [docs/ollama-embedding.md](docs/ollama-embedding.md).

## Database and migrations

| Migration | Purpose |
|---|---|
| `V1__create_core_tables.sql` | `documents`, `document_versions`, `chunks` (with an HNSW index), one current version per document |
| `V2__add_unique_web_document_source_uri.sql` | Unique source URI for WEB documents |
| `V3__enforce_chunk_metadata_contract.sql` | Backfills and enforces the chunk metadata contract (CHECK constraint) |
| `V4__add_ollama_embedding_column.sql` | Additive `embedding_ollama VECTOR(768)` column with model provenance and an HNSW cosine index |

Migrations are applied manually, in order, inside one transaction each. Take a backup first:

```powershell
docker exec devdocs-postgres pg_dump -U devdocs -d devdocs -Fc > backup.dump
```

```powershell
Get-Content database\migrations\V4__add_ollama_embedding_column.sql | docker exec -i devdocs-postgres psql -U devdocs -d devdocs --single-transaction -v ON_ERROR_STOP=1
```

## Metadata contract

Every chunk stores the six shared fields `doc_id`, `version`, `source`, `page`, `chunk_index` and `checksum`. It also stores `source_type`. The database enforces the contract through constraint `chk_chunks_metadata_contract` (V3).

| Field | Meaning |
|---|---|
| `doc_id` | Stable document ID (`documents.id`) |
| `version` | Version label of the document version |
| `source` | File name or URI for static PDFs; the fetched URL for web content |
| `page` | Static PDF: the one-based page number (equal to SQL `page_number`). Web: an object `{type: "web", url, title, fetch_date}`; a remote PDF adds `content_type` and `pdf_page_number` |
| `chunk_index` | Zero-based index within the document version |
| `checksum` | Lower-case SHA-256 of the exact chunk text |

Web chunks also carry `source_url`, `page_title` and a UTC `fetch_date` (Story 2).

## Running tests

Run each module's tests from the repository root:

```powershell
.\mvnw.cmd -f <module>\pom.xml test
```

| Module | Tests (2026-12-02) | Covers |
|---|---:|---|
| `ingest-static` | 44 | Story 1 |
| `ingest-dynamic` | 139 | Story 2 |
| `document-service` | 17 | Stories 1–2 (registration, source lookup) |
| `pre-retrieval-service` | 76 | Stories 3–4 (filters, reranker, pipeline) |
| `post-retrieval-service` | 14 | Answer generation |
| **Total** | **290, 0 failures** | |

`api-gateway` and `eureka-server` contain no tests. The live end-to-end checks are the Postman collections:

```powershell
node postman/run-collection.mjs <collection>
```

## Documentation index

| Document | Purpose |
|---|---|
| [docs/epic1-task1-status.md](docs/epic1-task1-status.md) | Status of every acceptance criterion and baseline item, the review record, and known deviations |
| [docs/demo-runbook.md](docs/demo-runbook.md) | Step-by-step script for the Product Owner demonstration |
| [docs/story1-task1-pdf-ingestion.md](docs/story1-task1-pdf-ingestion.md) | Story 1 Task 1 main record |
| [docs/story1-task1-manual-review.md](docs/story1-task1-manual-review.md) | Story 1 annex: 20-chunk manual review and Ollama re-verification |
| [docs/story2-task1-implementation.md](docs/story2-task1-implementation.md) | Story 2 Task 1 main record |
| [docs/story3-task1-metadata-filtering.md](docs/story3-task1-metadata-filtering.md) | Story 3 Task 1 main record |
| [docs/story4-task1-reranker.md](docs/story4-task1-reranker.md) | Story 4 Task 1 main record |
| [docs/ollama-embedding.md](docs/ollama-embedding.md) | Embedding providers, dual vector columns, migration V4 |
| [data/golden_qa/README.md](data/golden_qa/README.md) | Golden question set |
| [data/evaluation/retrieval_evaluation_report.md](data/evaluation/retrieval_evaluation_report.md) | *Superseded* 24 Nov report (previous pipeline) |
| [docs/archive/](docs/archive/) | *Superseded* records kept for history |
| [frontend/README.md](frontend/README.md) | Optional web UI |

## Deviations from the reference setup

The professor's reference configuration was guidance, not acceptance criteria. This project differs from it in a few deliberate ways, all listed in [docs/epic1-task1-status.md](docs/epic1-task1-status.md#deviations-from-the-proposal-to-mention-in-the-demo):
- The retrieval services are named `pre-retrieval-service` and `post-retrieval-service`.
- The reranker is hosted in `pre-retrieval-service`.
- Embedding, LLM and reranker calls use Spring `RestClient` instead of Spring AI.
- Embeddings are 768-dim from local Ollama.
- The service ports are also published directly, in addition to the gateway.
