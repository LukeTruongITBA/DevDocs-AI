# Story 2 – Task 1: Internet ingestion

> **Status:** all 4 acceptance criteria are met and verified on the live system. Baseline: met, except the Product Owner demonstration (pending).
> **Services:** `ingest-dynamic` (port 8083, via the gateway at `/api/ingestion/dynamic/**`) and `document-service` (8081). **Last verified:** 2026-12-02.

## 1. Summary

One batch request can ingest web pages, remote PDF files and third-party repository documentation (public GitHub). The service strips boilerplate, records the source URL and fetch date in every chunk's metadata, embeds the chunks with the local Ollama model, and stores them in pgvector. Each source in a batch is isolated: a failing source is logged, reported in the response, and does not stop the others.

## 2. Acceptance criteria and evidence

| # | Criterion (professor) | How it is met | Evidence |
|---|---|---|---|
| 1 | A web page, a remote PDF and one third-party repository's docs are ingested successfully | One crawler path handles all three: HTML crawling, a direct `.pdf` URL (parsed with PDFBox page by page), and a GitHub `tree`/`blob` URL | Spring `core.html` (1 chunk), Oracle `firstcup.pdf` (115 chunks), MkDocs `docs/user-guide` at a pinned commit (123 chunks); §7; demo step 2.1 |
| 2 | Boilerplate (navigation, footers, cookie banners) is removed | `HtmlContentExtractor` drops `nav/header/footer/aside/form`, scripts and styles, and cookie or consent elements. It then keeps `main`, `article` or the body. In PDFs, standalone printed page numbers are skipped | `shouldExtractContentFromMainAndRemoveUnwantedElements` (cookie and consent fixtures); marker search over the 239 stored chunks (§7); demo step 2.3 |
| 3 | Source URL and fetch date are stored in the metadata | `source_url` and a UTC `fetch_date` are written at the metadata root and inside `page`. Remote PDFs also keep `pdf_page_number` | `shouldRejectMissingFetchDate`, `shouldPersistPdfPageProvenanceWithAllRequiredMetadataFields`; all 239 chunks (§7); demo step 2.2 |
| 4 | One failed source is logged and does not stop the rest of the batch | `ingestBatch` wraps each source on its own, logs a WARN for the failure, and records the outcome per source | `shouldContinueBatchAfterOneSourceFails`; live batch result `succeeded=3, failed=1` (§7); demo step 2.1 |

## 3. Design

- **Sources.**
  - **HTML pages** are crawled within the starting host and path, up to `INGESTION_MAX_PAGES`.
  - **A direct `.pdf` URL** must return a PDF content type or start with the `%PDF-` signature. It is extracted one physical page at a time, so each chunk maps to exactly one PDF page.
  - **GitHub `…/tree/<ref>/<path>`** lists Markdown, MDX, reStructuredText, text and HTML files under that path through the GitHub tree API, then reads each raw file. If GitHub reports the listing as truncated, the source fails instead of being stored half-complete.
- **A source succeeds only when it is complete.** An incomplete crawl, any size or character limit being exceeded, or a PDF that reaches the 5 MiB cap fails the source **before** anything is written.
- **Persistence is create-only**, so existing content is never overwritten:
  - A new source: the document and version are created after the embeddings succeed, then the chunks are inserted in one transaction.
  - The same version with an identical snapshot checksum and identical chunk checksums is **skipped**. If only the vectors for the current embedding provider are missing, just those NULL vectors are filled; content and metadata are not touched.
  - Every other case involving an existing source is an explicit **409 conflict**, and nothing is changed.
- **Existing-source lookup** uses `GET /api/documents/web?sourceUri=…` on document-service, backed by the V2 unique index.
- **Metadata.** Each chunk has the six shared fields (see [README](../README.md#metadata-contract)), plus `source_url`, `page_title` and `fetch_date`. For web content, `page` is an object `{type, url, title, fetch_date}`. A remote PDF adds `content_type: application/pdf` and `pdf_page_number`. SQL `page_number` stays NULL, as V3 requires for WEB rows.

## 4. Configuration

| Variable | Default | Effect |
|---|---|---|
| `INGESTION_MAX_PAGES` | `100` | Maximum HTML pages or repository files per source |
| `INGESTION_REQUEST_TIMEOUT_SECONDS` | `20` | Timeout for each outbound request |
| `INGESTION_MAX_BATCH_SOURCES` | `4` | Maximum sources per batch request |
| `INGESTION_MAX_EXTRACTED_CHARACTERS` | `100000` | Maximum extracted characters per source; exceeding it fails the source |
| `INGESTION_MAX_CHUNKS_PER_SOURCE` | `200` | Maximum chunks per source |
| *(fixed)* | 5 MiB | Maximum size of each HTML response, repository file or PDF |
| `CHUNK_SIZE` / `CHUNK_OVERLAP` | `1000` / `200` | Chunking, shared with Story 1 |
| `EMBEDDING_PROVIDER`, `OLLAMA_EMBEDDING_*` | Ollama, 768-dim | Embedding, shared with Story 1 |

## 5. API and usage

`POST /api/ingestion/dynamic/batch` (also available as the single-source form `POST /api/ingestion/dynamic`):

```json
{
  "sources": [
    { "websiteUrl": "https://story2-task1-source-failure.invalid/docs/", "explicitVersion": "1" },
    { "websiteUrl": "https://docs.spring.io/spring-framework/reference/core.html", "explicitVersion": "7.1.0" },
    { "websiteUrl": "https://docs.oracle.com/javaee/6/firstcup/doc/firstcup.pdf", "explicitVersion": "1" },
    { "websiteUrl": "https://github.com/mkdocs/mkdocs/tree/2862536793b3c67d9d83c33e0dd6d50a791928f8/docs/user-guide", "explicitVersion": "2862536793b3c67d9d83c33e0dd6d50a791928f8" }
  ]
}
```

The response is `{ sourceCount, succeeded, failed, results: [{ sourceUrl, succeeded, ingestion: { documentId, versionId, versionLabel, checksum, pagesCrawled, chunksStored, skipped, failures }, error }] }`.

The MkDocs source uses the `docs/user-guide` subtree at an immutable commit. The full `/docs` tree is larger than the 100,000-character limit, and is correctly rejected as incomplete.

## 6. Automated tests

| Module | Command | Result (2026-12-02) |
|---|---|---|
| ingest-dynamic | `.\mvnw.cmd -f ingest-dynamic\pom.xml test` | **139 tests, 0 failures** |
| document-service | `.\mvnw.cmd -f document-service\pom.xml test` | **17 tests, 0 failures** |

| Path | Tests |
|---|---|
| Success | `shouldExtractContentFromMainAndRemoveUnwantedElements`, `shouldExtractRemotePdfAsAnInternetSource`, `shouldPreservePdfPageNumberOnEveryChunk`, `fetchesRepositoryMarkdownDocumentsAndUsesBranchAsVersion`, `shouldCreateEmbeddingsAndStoreChunksWhenContentChanges`, `shouldFillOnlyMissingProviderEmbeddingsForUnchangedContent`, `shouldContinueBatchAfterOneSourceFails`, `shouldPersistPdfPageProvenanceWithAllRequiredMetadataFields` |
| Failure | `shouldRejectPartialCrawlWithoutPersistingTruncatedSource`, `shouldRejectConflictingExistingVersionWithoutReplacingChunks`, `shouldNotCreateVersionOrStoreChunksWhenEmbeddingFails`, `shouldRejectChunkCountAboveConfiguredLimitBeforeDocumentWrites`, `shouldRejectBatchAboveConfiguredSourceLimitBeforeCrawling`, `shouldRejectPdfThatReachesTheSizeLimitInsteadOfTruncating`, `rejectsTruncatedRepositoryTreeWithoutFetchingFiles`, `rejectsRepositorySourceWhenAggregateTextLimitIsExceeded`, `shouldRejectMissingFetchDate`, `shouldRejectLocalhost` |

## 7. Verification on the live system

The batch in §5 was run on 2026-11-27, after a verified database backup, and has been re-run repeatedly since, most recently on 2026-12-02 through the gateway.

| Source | First run | Document / version | Chunks | Re-runs |
|---|---|---|---:|---|
| `.invalid` (deliberate failure, placed first) | failed: "Website hostname could not be resolved." (WARN logged) | – | 0 | fails again, the batch continues |
| Spring Framework `core.html` 7.1.0 (web page) | succeeded | 11 / 10 | 1 | skipped (unchanged) |
| Oracle `firstcup.pdf` (remote PDF) | succeeded | 12 / 11 | 115 | skipped |
| MkDocs `docs/user-guide` @ `2862536` (repository docs) | succeeded | 13 / 12 | 123 | skipped |

- **Response:** `sourceCount=4, succeeded=3, failed=1`. A re-run leaves the whole chunks table byte-identical, verified with a fingerprint over content, metadata, vectors and timestamps.
- **Metadata:**
  - All 239 Story 2 chunks have `source_url` and a UTC `fetch_date`, at the metadata root and inside `page`.
  - The 115 Oracle chunks have `pdf_page_number` values covering 47 distinct pages between 1 and 50. The three missing pages (10, 24 and 48) contain only a printed page number.
  - MkDocs `source_url` points to the exact raw file at the pinned commit (9 files).
- **Boilerplate:** across the 239 chunks there are no cookie-consent, "skip to content" or "edit on GitHub" strings. The only "All rights reserved" match is the Oracle PDF's own legal-notice page, which is genuine document content.
- **Demo collection:** steps 2.1–2.3 pass through the gateway.

## 8. Logging

| Level | Events |
|---|---|
| INFO | `Starting dynamic ingestion batch: sourceCount`; `Dynamic ingestion batch completed: sourceCount, succeeded, failed`; `Persisted web ingestion`; `Skipped unchanged web ingestion`; `Filled missing embeddings for unchanged web source` |
| WARN | `Dynamic ingestion batch source failed: url, reason`; `Rejecting incomplete dynamic source`; `Rejecting conflicting web ingestion without modifying existing data`; `Repository documentation fetch failed`; `Web ingestion request failed` |

URLs are sanitized before logging: user-info, query string and fragment are removed (`removesCredentialsQueryAndFragmentBeforeLogging`). Document text is never logged.

## 9. Limitations

- **Recovery from a half-finished ingest.** Document creation, version creation and chunk insertion are separate calls. If chunk insertion fails after the version exists, that version has zero chunks, and every later run for the source reports a conflict. This is deliberate, because the service never deletes data on its own. To recover:
  1. Confirm the version is empty: `SELECT count(*) FROM chunks WHERE version_id = <id>` returns 0.
  2. Delete that version, and the document too if it has no other versions.
  3. Re-run the source.
- Eleven web chunks ingested before this task have no `fetch_date`, because the old ingestion path did not record one. No dates were invented for them.
- Ingesting a new version of an existing source is Story 2 Task 2 (versioning), which is outside this scope. Today it returns a 409 conflict.

## 10. Baseline

| Item | Status |
|---|---|
| Reviewed and merged to `main` | ✅ Self-review plus an independent review; see [status page](epic1-task1-status.md#review-record) |
| Tests for success and failure paths | ✅ §6 |
| No secrets; configuration documented | ✅ §4; `.env` is git-ignored |
| Errors and key events logged | ✅ §8 |
| Docs updated | ✅ This file and the README |
| Demonstrated to the Product Owner | ⏳ Pending: [demo runbook](demo-runbook.md) steps 2.1–2.3 |

## Appendix: history

- **2026-11-26, Gemini path.** The first approved production run used Gemini embeddings (`models/gemini-embedding-001`, 1536-dim). Spring succeeded. Oracle and MkDocs were fetched correctly but failed at the Gemini embedding call with HTTP 429 (quota), so nothing was written for them. A targeted retry hit the same 429.
  - From this episode the Gemini client gained sanitized 429 diagnostics and a bounded retry policy, which is off by default (`EMBEDDING_MAX_ATTEMPTS=1`).
  - Read-only preflight at that time had already confirmed that the sources fit the limits:
    - Spring: 909 characters after cleanup, down from 14,157.
    - Oracle: 50 pages (47 kept), 82,365 characters, 115 chunks.
    - MkDocs: 9 files, 95,435 characters, 123 chunks.
- **2026-11-27, Ollama path.** After migration V4 added `chunks.embedding_ollama VECTOR(768)`, the same batch ran with local Ollama embeddings and succeeded (§7). The earlier Spring chunk was reused: its content matched, so only its missing Ollama vector was filled.
- **2026-11-27, review fixes.** An independent review led to four fixes:
  - A PDF that reaches the 5 MiB cap is now rejected instead of being silently truncated.
  - A truncated GitHub tree listing now fails the source.
  - Existing-source lookup now uses the indexed endpoint.
  - The recovery procedure (§9) was documented.
