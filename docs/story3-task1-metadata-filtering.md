# Story 3 – Task 1: Safe metadata filtering

> **Status:** all 5 acceptance criteria are met and verified on the live system. Baseline: met, except the Product Owner demonstration (pending).
> **Service:** `pre-retrieval-service` (port 8084, via the gateway at `/api/query/**` and `/api/retrieval/**`). **Last verified:** 2026-12-02.

## 1. Summary

Retrieval requests accept metadata filters as URL parameters. The parameters are parsed into a typed, validated filter object. Only whitelisted fields and operators are allowed, and an invalid filter is rejected with HTTP 400 that explains what is valid. Conditions combine with AND or OR. Without filters, retrieval behaves exactly as before.

## 2. Acceptance criteria and evidence

| # | Criterion (professor) | How it is met | Evidence |
|---|---|---|---|
| 1 | URL parameters are parsed into a validated filter object, and raw strings never reach the vector database | `MetadataFilterParser` turns `filter=` and `filterMode=` into an immutable `MetadataFilter` with typed values. SQL text comes only from enum constants (`FilterField`, `FilterOperator`, `EmbeddingColumn`), and every value is a JDBC bind parameter. A `filter` object in the JSON body is ignored (`@JsonIgnore`) and overwritten | `sqlInjectionAttemptsAreRejectedOrStayBoundValues`, `VectorSearchRepositorySqlTest`, `vectorSearchIgnoresFilterSuppliedInJsonBody`; demo step 3.5 |
| 2 | Only whitelisted metadata fields and operators are accepted | 8 fields, each with its own allowed operators and value type (§3); there are limits on condition count, list size and length | `collectsAllErrorsForUnknownFieldsOperatorsAndValues`, `enforcesConditionAndInListLimits` |
| 3 | An invalid filter returns a 400 error listing the valid fields | `FilterExceptionHandler` returns every problem at once, together with the full whitelist | `invalidFilterReturns400WithValidFields`; demo step 3.4 |
| 4 | Multi-variable filters (AND/OR) work, and a committed Postman collection demonstrates them | `filterMode=AND` (default) or `OR` joins the conditions into one parenthesised group | [Story 3 collection](../postman/DevDocs-Story3-Metadata-Filters.postman_collection.json): 11 requests, 27 checks; demo steps 3.2–3.3 |
| 5 | A null filter falls through to the standard flow | With no filter parameters the parser returns `null`, and the unchanged version-scoped search runs (`versionId` still required) | `nullFilterUsesStandardFlow`, `nullOrBlankFiltersFallThroughToStandardFlow`; demo step 3.1 |

## 3. Design

**Syntax.** The `filter` parameter can be repeated; `filterMode` is optional:

```
?filter=<field>:<operator>:<value>[&filter=...][&filterMode=AND|OR]
```

- The value is everything after the second colon, so URLs and timestamps work as they are.
- `in` takes a comma-separated list.
- With a filter present, `versionId` in the body is optional. If it is given, it is ANDed with the filter.

| Field | Source | Operators | Value |
|---|---|---|---|
| `source_type` | `documents.source_type` | eq, ne, in | `STATIC` or `WEB` |
| `document_id` | `documents.id` | eq, ne, in | positive integer |
| `version_id` | `chunks.version_id` | eq, ne, in | positive integer |
| `version` | `document_versions.version_label` | eq, ne, in | string, up to 2048 characters |
| `is_current` | `document_versions.is_current` | eq | `true` / `false` |
| `source` | `documents.source_uri` | eq, ne, in, prefix | string, up to 2048 characters (`prefix` is LIKE-escaped) |
| `page` | `chunks.page_number`, otherwise `metadata.page.pdf_page_number` | eq, ne, gt, gte, lt, lte, in | positive integer |
| `fetch_date` | `chunks.metadata->>'fetch_date'` | gt, gte, lt, lte | ISO-8601 instant |

**Rules and limits:**
- At most 10 conditions, at most 20 values in an `in` list, and at most 4096 characters per parameter.
- `ne` is NULL-safe (`IS DISTINCT FROM`), so a row that has no value counts as "not equal".
- Filtered searches use pgvector's iterative HNSW scan (`hnsw.iterative_scan = strict_order`). A selective filter therefore still fills `topK` instead of returning a short page.
- Controllers read raw values with `getParameterValues`. Spring's default binding would split a single `in` list on its commas.

## 4. Configuration

No new settings. The whitelist is defined in code (`FilterField`, `FilterOperator`), so it cannot be widened through configuration.

## 5. API and usage

The same parameters work on `POST /api/query/retrieve`, `POST /api/query/answer` and `POST /api/retrieval/search`:

```powershell
curl.exe -s -X POST "http://localhost:8080/api/query/retrieve?filter=source_type:eq:WEB&filter=document_id:in:12,13" -H "Content-Type: application/json" -d '{\"query\":\"How do I configure the theme?\",\"topK\":5}'
```

The response includes `appliedFilter: { mode, conditions[] }`, which is `null` when no filter was given.

A 400 response looks like this:

```json
{ "error": "Invalid metadata filter",
  "details": ["filter #1: unknown field 'content'", "filter #2: invalid value for page, expected positive integer"],
  "syntax": "filter=<field>:<operator>:<value> (repeatable); filterMode=AND|OR (default AND); 'in' takes comma-separated values",
  "validFields": { "source_type": { "operators": ["eq","ne","in"], "value": "STATIC or WEB" }, "...": {} },
  "filterModes": ["AND", "OR"] }
```

## 6. Automated tests

`.\mvnw.cmd -f pre-retrieval-service\pom.xml test` runs **76 tests, 0 failures** (2026-12-02), shared with Story 4.

| Path | Tests |
|---|---|
| Success | `parsesTypedAndCombinedConditions`, `defaultsToAndAndIsCaseInsensitive`, `valueMayContainColons`, `rendersAndOrGroupsWithPlaceholdersOnly`, `validOrFilterIsPassedToPipeline`, `singleFilterWithCommasIsNotSplit`, `vectorSearchTakesFilterFromUrl`, `nullFilterUsesStandardFlow`, `filterIsAppendedAsBoundGroupWithOptionalVersion` |
| Failure | `collectsAllErrorsForUnknownFieldsOperatorsAndValues`, `sqlInjectionAttemptsAreRejectedOrStayBoundValues`, `enforcesConditionAndInListLimits`, `filterModeWithoutFiltersIsRejected`, `invalidFilterReturns400WithValidFields`, `vectorSearchIgnoresFilterSuppliedInJsonBody`, `describeNeutralisesControlCharactersForLogs` |

## 7. Verification on the live system

Both Postman collections were run against the live service:
- [Story 3 collection](../postman/DevDocs-Story3-Metadata-Filters.postman_collection.json): **27/27 checks pass**.
- [Demo collection](../postman/DevDocs-Epic1-Task1-Demo.postman_collection.json), steps 3.1–3.5: all pass through the gateway (2026-12-02).

To re-run the Story 3 collection:

```powershell
node postman/run-collection.mjs postman/DevDocs-Story3-Metadata-Filters.postman_collection.json
```

Results:
- AND and OR results always satisfy their conditions.
- `page` filters work for both static PDFs and remote PDFs.
- An injected `' OR '1'='1` returns zero rows.
- Invalid filters return 400 with every error listed.

## 8. Logging

| Level | Events |
|---|---|
| INFO | `Filtered vector search: mode, conditions, versionId, topK, results` |
| WARN | `Rejected invalid metadata filter: errorCount, errors` |

Logged values have control characters replaced, so a filter value cannot forge log lines.

## 9. Limitations

- Conditions form one flat AND or OR group. Nested groups such as `(A AND B) OR C` are not supported.
- Filters cannot use free-form metadata keys; only the 8 whitelisted fields are available, by design.

## 10. Baseline

| Item | Status |
|---|---|
| Reviewed and merged to `main` | ✅ Self-review plus an independent review; see [status page](epic1-task1-status.md#review-record) |
| Tests for success and failure paths | ✅ §6 |
| No secrets; configuration documented | ✅ §4 (no settings needed) |
| Errors and key events logged | ✅ §8 |
| Docs updated | ✅ This file and the README |
| Demonstrated to the Product Owner | ⏳ Pending: [demo runbook](demo-runbook.md) steps 3.1–3.5 |
