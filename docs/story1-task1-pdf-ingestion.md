# Story 1 – Task 1: PDF ingestion

> **Status:** all 5 acceptance criteria are met and verified on the live system. Baseline: met, except the Product Owner demonstration (pending).
> **Service:** `ingest-static` (port 8082, via the gateway at `/api/ingestion/static/**`). **Last verified:** 2026-12-02.
> **Evidence annex:** [story1-task1-manual-review.md](story1-task1-manual-review.md) holds the 20-chunk review and the Ollama re-verification.

## 1. Summary

A registered PDF is uploaded, parsed page by page with PDFBox, and split into overlapping chunks that prefer paragraph and line boundaries. Each chunk is embedded with the local Ollama model and stored in PostgreSQL + pgvector. Every chunk carries the shared metadata schema and the stable `doc_id` of its document. Re-uploading the same file is idempotent.

## 2. Acceptance criteria and evidence

| # | Criterion (professor) | How it is met | Evidence |
|---|---|---|---|
| 1 | A sample set of PDFs, including one with tables and one with multiple columns, is ingested end to end | `compliance_responsibilities.pdf` (table, document 9, 5 chunks) and the ACL L16-1570 paper (two-column, document 10, 39 chunks) went through the production endpoint | §7; demo steps 1.1–1.2 |
| 2 | Every chunk carries `doc_id, version, source, page, chunk_index, checksum` | The metadata factory builds all six fields. Migration V3 adds the CHECK constraint `chk_chunks_metadata_contract`, so the database rejects any chunk without them | All 313 chunks in the DB pass; `StaticChunkMetadataFactoryTest`; demo step 1.3 |
| 3 | Chunk size, overlap and embedding model are configurable and documented | `CHUNK_SIZE`, `CHUNK_OVERLAP`, `EMBEDDING_PROVIDER`, `OLLAMA_EMBEDDING_MODEL` | §4; [README configuration](../README.md#configuration) |
| 4 | Re-running the same file creates no duplicates | The checksum must match the registered version; stored chunk indexes and checksums are compared; the unique key is `(version_id, chunk_index)` | Two re-runs left chunk IDs and fingerprints unchanged (§7); `shouldNotGenerateEmbeddingsAgainWhenChunksAlreadyExist`; demo 1.1–1.2 |
| 5 | A manual check of 20 random chunks shows no broken or garbled text | A seeded random selection of 20 chunks was compared with the source pages | [Annex](story1-task1-manual-review.md): 20/20 PASS |

## 3. Design

1. **Registration** (document-service). A STATIC document is created, then a version whose `checksum` is the SHA-256 of the PDF bytes. The document ID is the stable `doc_id`.
2. **Validation.** The upload must be a readable PDF whose SHA-256 equals the registered version checksum, and the version must belong to a STATIC document.
3. **Extraction** (`PdfExtractionService`). PDFBox reads the PDF page by page, using text positions to rebuild the layout:
   - Repeated wide gutters are read as two columns: the left column first, then the right.
   - Aligned cell gaps are kept row by row and joined with ` | `, which preserves table rows.
   - Line-end hyphenation is joined, and repeated running headers and standalone page numbers are removed.
4. **Chunking** (`TextChunker`). Chunks are built per page, up to `CHUNK_SIZE` characters with `CHUNK_OVERLAP` overlap. A chunk prefers to end at a paragraph break (`\n\n`), then at a line break, then at a word boundary. Chunks never cross pages, so each chunk maps to exactly one PDF page.
5. **Embedding** (`EmbeddingService`). Ollama `nomic-embed-text` produces 768 dimensions; inputs are prefixed with `search_document:`. Every vector is checked for count, dimension and finite values.
6. **Persistence** (`ChunkWriteService`). Chunks and vectors are inserted in one transaction into `chunks.embedding_ollama` with model provenance (migration V4), and the stored count is verified afterwards.
7. **Re-ingestion.** If chunks already exist, each stored checksum is compared with the new extraction:
   - Any mismatch is rejected with **409**.
   - Chunks that are missing are added, and vectors that are missing are filled.
   - When everything is already present, the response is `alreadyIngested: true`.

The shared metadata contract is described in the [README](../README.md#metadata-contract). For a static PDF, `page` is the positive one-based page number and also equals SQL `page_number`.

## 4. Configuration

| Variable | Default | Effect |
|---|---|---|
| `CHUNK_SIZE` | `1000` | Maximum chunk length in characters |
| `CHUNK_OVERLAP` | `200` | Overlap between consecutive chunks; must be smaller than `CHUNK_SIZE` |
| `EMBEDDING_PROVIDER` | `ollama` | `ollama` writes to `embedding_ollama` (768); `gemini` writes to the legacy `embedding` (1536) |
| `OLLAMA_EMBEDDING_MODEL` | `nomic-embed-text:137m-v1.5-fp16` | Embedding model, recorded per chunk in `embedding_ollama_model` |
| `OLLAMA_EMBEDDING_URL` | `http://host.docker.internal:11434/api/embed` | Ollama endpoint |
| `OLLAMA_EMBEDDING_BATCH_SIZE` | `16` | Chunks per embedding request |

## 5. API and usage

```powershell
# 1. Register the document and version (checksum = SHA-256 of the PDF file)
curl.exe -X POST http://localhost:8080/api/documents -H "Content-Type: application/json" -d '{\"title\":\"My guide\",\"sourceType\":\"STATIC\",\"sourceUri\":\"my-guide.pdf\"}'
curl.exe -X POST http://localhost:8080/api/documents/<documentId>/versions -H "Content-Type: application/json" -d '{\"versionLabel\":\"v1\",\"checksum\":\"<sha256>\"}'

# 2. Upload the exact same file
curl.exe -X POST http://localhost:8080/api/ingestion/static/pdf -F "file=@C:\path\to\my-guide.pdf" -F "documentId=<documentId>" -F "versionId=<versionId>"
```

The response contains `pageCount`, `characterCount`, the per-page text and chunks, and `persistence: { versionId, chunkCount, alreadyIngested }`.

Possible errors:
- `400`: empty, non-PDF or corrupted file, or invalid IDs.
- `404`: unknown document/version pair.
- `409`: checksum mismatch, a non-STATIC document, or stored chunks that differ from the new extraction.

## 6. Automated tests

`.\mvnw.cmd -f ingest-static\pom.xml test` runs **44 tests, 0 failures** (2026-12-02).

| Path | Tests |
|---|---|
| Success | `shouldExtractTextAndCreateChunksFromValidPdf`, `…ForMultiplePages`, `shouldKeepTableCellsTogetherInVisualRowOrder`, `shouldReadSeparateTextColumnsDownTheLeftThenRightColumn`, `shouldPreserveOverlapBetweenChunks`, `shouldCreateAllRequiredPdfMetadataFields`, `shouldGenerateAndPersistEmbeddingsForNewChunks`, `shouldNotGenerateEmbeddingsAgainWhenChunksAlreadyExist`, `ollamaInsertTargetsEmbeddingOllamaWithModelProvenance` |
| Failure | `shouldRejectEmptyFile`, `shouldRejectNonPdfFile`, `shouldRejectCorruptedPdf`, `shouldRejectInvalidChunkConfiguration`, `shouldRejectInvalidPdfMetadata`, `shouldRejectPdfWhenChecksumDoesNotMatchVersion`, `shouldRejectNonStaticDocument`, `shouldRejectWhenExistingChunkChecksumDoesNotMatch`, `ollamaRejectsGeminiSizedVectors` |

`PdfSampleExtractionReportTest` is an optional diagnostic. It only runs when its external sample files exist on the machine.

## 7. Verification on the live system

| Check | Result |
|---|---|
| Ingest end to end | Table PDF: 4 pages, 5 chunks. Two-column PDF: 8 pages, 39 chunks. Both have 768-dim Ollama vectors with model provenance |
| Re-ingest twice (2026-11-27) | `alreadyIngested: true`. Chunk IDs, content, metadata and vector fingerprints were unchanged after both runs |
| Metadata schema | All 313 chunks in the database carry all six fields, enforced by the V3 constraint |
| 20-chunk text review | 20/20 PASS: text matches the source pages, checksums match, there are no garbled characters, and the two-column reading order and table rows are preserved |
| Retrieval sanity | 16/20 of the reviewed chunks rank first when queried with their own first sentence (see annex) |
| Demo collection | Steps 1.1–1.3 pass through the gateway (2026-12-02) |

## 8. Logging

| Level | Events |
|---|---|
| INFO | `PDF extraction completed` (pages, characters, chunks); `Persisted static PDF chunks`; `Static PDF ingestion is already complete`; `Completed partial static PDF ingestion`; `Concurrent duplicate ingestion resolved` |
| WARN | `Rejected PDF upload`; `PDF extraction failed …`; `Rejected static ingestion because the source checksum did not match`; `PDF ingestion request rejected: status, errorType` |

Logs contain IDs and counts only. Document text is never logged.

## 9. Limitations

- Layout handling is deterministic and heuristic; there is no OCR. Image-only PDFs, nested tables and rotated text may need review.
- The registered version is immutable. Updating a document to a new version is Story 1 Task 2, which is outside this scope.

## 10. Baseline

| Item | Status |
|---|---|
| Reviewed and merged to `main` | ✅ Self-review plus an independent review; see [status page](epic1-task1-status.md#review-record) |
| Tests for success and failure paths | ✅ §6 |
| No secrets; configuration documented | ✅ §4; `.env` is git-ignored |
| Errors and key events logged | ✅ §8 |
| Docs updated | ✅ This file, the annex and the README |
| Demonstrated to the Product Owner | ⏳ Pending: [demo runbook](demo-runbook.md) steps 1.1–1.3 |
