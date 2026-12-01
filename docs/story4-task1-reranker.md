# Story 4 – Task 1: Cross-encoder reranker

> **Status:** all 4 acceptance criteria are met and verified on the live system. Baseline: met, except the Product Owner demonstration (pending).
> **Services:** `pre-retrieval-service` (port 8084) plus `reranker` (TEI, port 8086). **Last verified:** 2026-12-02.

## 1. Summary

The query pipeline retrieves a wider set of vector candidates (top-N, default 20) and scores each one together with the query using a pinned multilingual cross-encoder. It returns the best top-k. If the reranker is unavailable or misbehaves, the pipeline keeps the original vector order and reports that it did.

## 2. Acceptance criteria and evidence

| # | Criterion (professor) | How it is met | Evidence |
|---|---|---|---|
| 1 | The pipeline retrieves a wider top-N (e.g. 20) and reranks down to top-k (e.g. 5) | `candidateCount(topK)` = max(topK, `RERANKER_CANDIDATE_COUNT`=20). The vector search uses that count; the reranked list is then cut to `topK` | `retrieveShouldExecuteCompletePipelineAndReturnResults` (asserts the search asks for 20); response `reranking.candidates=20, returned=5`; demo step 4.1 |
| 2 | The golden set shows a measured improvement in MRR or recall@k over no reranking | Benchmark over the 30-question golden set through the live pipeline | MRR **0.577 → 0.978**, recall@1 **0.283 → 0.883** (§7) |
| 3 | The model version is pinned, and the added latency is documented | Model `cross-encoder/mmarco-mMiniLMv2-L12-H384-v1` at revision `1427fd65…`; TEI image pinned by digest. TEI `/info` reports the pinned `model_sha` | §3, §7 (latency table) |
| 4 | If the reranker fails, the pipeline keeps the original order | Every client failure (connection, timeout, 5xx, malformed JSON, wrong score count) falls back to vector order, with `strategy=vector-order` and a WARN log | `keepsOriginalOrderWhenRerankerFails`, `CrossEncoderClientTest`; live run with the reranker stopped (§7); demo step 4.2 |

## 3. Design

- **Model choice.** The golden questions are in Vietnamese and the documentation is in English, so the reranker must be multilingual.

  | Candidate | Size | License | Languages | Decision |
  |---|---|---|---|---|
  | `cross-encoder/mmarco-mMiniLMv2-L12-H384-v1` | 0.1B params, 471 MB | Apache-2.0 | mMARCO: 14 languages including Vietnamese | **Chosen**: the smallest multilingual option |
  | `BAAI/bge-reranker-v2-m3` | 0.6B params, 2.27 GB | Apache-2.0 | Multilingual | Rejected: about 5× larger and slower on CPU |
  | `cross-encoder/ms-marco-MiniLM-L6-v2` | 22.7M params | Apache-2.0 | English only | Rejected: does not cover Vietnamese queries |

- **Serving.** The model runs in Hugging Face Text Embeddings Inference:
  - Image: `ghcr.io/huggingface/text-embeddings-inference:cpu-1.10@sha256:f0a4bb20…2d86`.
  - Command flags: `--revision=1427fd652930e4ba29e8149678df786c240d8825`, `--max-client-batch-size=32`.
  - Weights: the revision's ONNX model (float32).
- **Flow** (`QueryPipelineService`):
  1. Normalize the query and embed it.
  2. Vector search for N candidates, with any metadata filters applied.
  3. `RerankingService` calls TEI `POST /rerank` with the user's **original** query and the candidate texts.
  4. Sort by score; ties keep vector order.
  5. Take the top-k and pass it to context stitching.
- **Batch limit.** TEI accepts at most 32 texts per call. When `topK` exceeds 32, only the first 32 candidates are reranked and the rest keep vector order behind them.
- **Response transparency.** Each response includes `reranking: { strategy, model, candidates, returned, latencyMs, fallbackReason }`. `results` holds the vector top-N and `rerankedResults` the final top-k.

## 4. Configuration

| Variable | Default | Effect |
|---|---|---|
| `RERANKER_ENABLED` | `true` | `false` keeps vector order and makes no model call |
| `RERANKER_URL` | `http://localhost:8086` (compose: `http://reranker:80`) | TEI base URL |
| `RERANKER_CANDIDATE_COUNT` | `20` (1–32) | The wider top-N retrieved before reranking |
| `RERANKER_CONNECT_TIMEOUT_MILLIS` / `RERANKER_READ_TIMEOUT_MILLIS` | `2000` / `10000` | When either expires, the pipeline falls back to vector order |
| `RERANKER_MODEL` | `…mmarco-mMiniLMv2-L12-H384-v1@1427fd65…` | The label reported in responses |

## 5. API and usage

```powershell
curl.exe -s -X POST http://localhost:8080/api/query/retrieve -H "Content-Type: application/json" -d '{\"query\":\"How do I deploy my docs to GitHub Pages?\",\"versionId\":12,\"topK\":5}'
```

The response shows `reranking.strategy = "cross-encoder"`, `candidates = 20`, `returned = 5`, the pinned `model` and `latencyMs`. `rerankedResults[i]` carries `rerankScore` and the candidate's `originalRank`.

## 6. Automated tests

`.\mvnw.cmd -f pre-retrieval-service\pom.xml test` runs **76 tests, 0 failures** (2026-12-02), shared with Story 3.

| Path | Tests |
|---|---|
| Success | `reordersCandidatesByCrossEncoderScore`, `tiesKeepVectorOrder`, `candidateCountWidensToConfiguredTopNAndCaps`, `scoresAtMostOneTeiBatchAndKeepsTailInVectorOrder`, `mapsTeiScoresBackToInputOrder`, `retrieveShouldExecuteCompletePipelineAndReturnResults` |
| Failure | `keepsOriginalOrderWhenRerankerFails`, `disabledRerankerKeepsOrderWithoutCallingModel`, `serverErrorBecomesUnavailable`, `wrongScoreCountBecomesUnavailable`, `duplicateIndexBecomesUnavailable`, `nonJsonBecomesUnavailable`, `rejectsBlankQueryAndNullChunks` |

## 7. Verification on the live system

**Quality benchmark (2026-11-27).** Reproduce with `node data/evaluation/rerank_benchmark.mjs`; raw output is in [rerank_benchmark_2026-11-27.json](../data/evaluation/rerank_benchmark_2026-11-27.json).
- **Data:** the 30 golden questions ([data/golden_qa](../data/golden_qa/README.md), document 5, version 6), sent through the live `/api/query/retrieve`.
- **Setup:** Ollama query embeddings over `chunks.embedding_ollama`. Both rankings cover the same 11-chunk candidate set, which is the whole version.

| Metric (strict) | Vector order | Cross-encoder | Δ |
|---|---:|---:|---:|
| MRR | 0.5767 | **0.9778** | +0.401 |
| Recall@1 | 0.2833 | **0.8833** | +0.600 |
| Recall@3 | 0.7000 | **0.9667** | +0.267 |
| Recall@5 | 0.8500 | **0.9667** | +0.117 |

The golden README marks chunk 18 as a duplicate of chunk 17. When the two count as the same chunk, vector MRR is 0.593 and vector recall@5 is 0.883; the reranked figures do not change. The version holds only 11 chunks, so these numbers measure ordering quality within a small corpus, not recall from a large index.

**Added latency.** Measured on this machine (12 logical CPUs, Docker Desktop) with topK=5, 20 candidates of about 1,000 characters each, and 30 samples after one warm-up call:

| | p50 | p95 | max |
|---|---:|---:|---:|
| Reranker call (`reranking.latencyMs`) | 1,785 ms | 2,177 ms | 2,253 ms |
| Whole `/api/query/retrieve` | 1,940 ms | 2,310 ms | |

- The TEI container uses about 3.6 GB RAM. Latency grows roughly with candidate count × chunk length.
- When the reranker is down, detecting it costs up to the connect timeout (about 4 s observed) before the fallback happens.

**Fallback.** With `docker stop devdocs-reranker` (last run 2026-12-02 through the gateway), the response is HTTP 200 with `strategy: vector-order` and `fallbackReason: "Reranker request failed: ResourceAccessException"`. The top-5 is identical to the vector top-5. After `docker start` and the `Ready` log line, `cross-encoder` is used again.

> An earlier report, [retrieval_evaluation_report.md](../data/evaluation/retrieval_evaluation_report.md) (2026-11-24), measured the **previous** heuristic reranker on Gemini embeddings. It is superseded by the numbers above.

## 8. Logging

| Level | Events |
|---|---|
| INFO | `Cross-encoder rerank: model, candidates, latencyMs` |
| WARN | `Reranker unavailable; keeping vector order: reason, candidates, latencyMs` |

## 9. Limitations

- **Location of the reranker.** It runs in `pre-retrieval-service`, where retrieval and the earlier ranking step already lived. The professor's reference diagram puts reranking in the retrieval-post service. The required behaviour does not depend on which service hosts it.
- **CPU latency** is about 1.8 s at 20 candidates. Lowering `RERANKER_CANDIDATE_COUNT` trades quality for speed.

## 10. Baseline

| Item | Status |
|---|---|
| Reviewed and merged to `main` | ✅ Self-review plus an independent review; see [status page](epic1-task1-status.md#review-record) |
| Tests for success and failure paths | ✅ §6 |
| No secrets; configuration documented | ✅ §4; the model is public and needs no token |
| Errors and key events logged | ✅ §8 |
| Docs updated | ✅ This file and the README |
| Demonstrated to the Product Owner | ⏳ Pending: [demo runbook](demo-runbook.md) steps 4.1–4.2 |
