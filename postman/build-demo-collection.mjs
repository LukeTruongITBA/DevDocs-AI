// Generates postman/DevDocs-Epic1-Task1-Demo.postman_collection.json:
// one end-to-end demo of Task 1 of Stories 1-4, all through the API gateway.
// Regenerate with: node postman/build-demo-collection.mjs
//
// The checks are written for the database state after the Story 1/2
// ingestion of 2026-11-27 (documents 9, 10, 12, 13 present), so every step is
// repeatable: re-ingestion is expected to be idempotent.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const helpers = `
const fail = (m) => { throw new Error(m); };
const json = () => pm.response.json();
const status = (code) => pm.test('HTTP ' + code, () => { if (pm.response.code !== code) fail('got ' + pm.response.code + ': ' + pm.response.text().slice(0, 200)); });
const all = (label, pred) => pm.test(label, () => {
  const r = json().results; if (!Array.isArray(r) || r.length === 0) fail('expected at least one result');
  r.forEach((x, i) => { if (!pred(x)) fail('result #' + i + ' (chunk ' + x.id + ') does not match'); });
});
const pageOf = (x) => x.pageNumber ?? (x.metadata && x.metadata.page && x.metadata.page.pdf_page_number);
`;

const script = (tests) => [{ listen: 'test', script: { type: 'text/javascript', exec: (helpers + tests).split('\n') } }];

const jsonRequest = (name, description, path, query, bodyObject, tests) => ({
  name,
  request: {
    description,
    method: 'POST',
    header: [{ key: 'Content-Type', value: 'application/json' }],
    body: { mode: 'raw', raw: JSON.stringify(bodyObject, null, 2), options: { raw: { language: 'json' } } },
    url: {
      raw: `{{baseUrl}}${path}${query.length ? '?' + query.map(([k, v]) => `${k}=${v}`).join('&') : ''}`,
      host: ['{{baseUrl}}'],
      path: path.split('/').filter(Boolean),
      query: query.map(([key, value]) => ({ key, value })),
    },
  },
  event: script(tests),
});

const pdfUpload = (name, description, fileVar, docVar, verVar, tests) => ({
  name,
  request: {
    description,
    method: 'POST',
    header: [],
    body: {
      mode: 'formdata',
      formdata: [
        { key: 'file', type: 'file', src: `{{${fileVar}}}` },
        { key: 'documentId', type: 'text', value: `{{${docVar}}}` },
        { key: 'versionId', type: 'text', value: `{{${verVar}}}` },
      ],
    },
    url: {
      raw: '{{baseUrl}}/api/ingestion/static/pdf',
      host: ['{{baseUrl}}'],
      path: ['api', 'ingestion', 'static', 'pdf'],
    },
  },
  event: script(tests),
});

const retrieve = (name, description, query, bodyObject, tests) =>
  jsonRequest(name, description, '/api/query/retrieve', query, bodyObject, tests);

const SIX_FIELDS = "['doc_id','version','source','page','chunk_index','checksum']";

const story1 = {
  name: 'Story 1 Task 1 - PDF ingestion',
  item: [
    pdfUpload('1.1 Table PDF re-ingest is idempotent',
      'compliance_responsibilities.pdf (table sample). Already ingested, so the service matches every chunk by checksum and creates no duplicates.',
      'tablePdfPath', 'tableDocId', 'tableVersionId', `
status(200);
pm.test('no duplicates: alreadyIngested=true, 5 chunks', () => { const p = json().persistence || {}; if (p.alreadyIngested !== true || p.chunkCount !== 5) fail(JSON.stringify(p)); });`),
    pdfUpload('1.2 Two-column PDF re-ingest is idempotent',
      'ACL L16-1570 (two-column sample).',
      'twoColumnPdfPath', 'twoColumnDocId', 'twoColumnVersionId', `
status(200);
pm.test('no duplicates: alreadyIngested=true, 39 chunks', () => { const p = json().persistence || {}; if (p.alreadyIngested !== true || p.chunkCount !== 39) fail(JSON.stringify(p)); });`),
    retrieve('1.3 Every chunk carries the full metadata schema',
      'Query the two-column paper; each chunk shows doc_id, version, source, page, chunk_index, checksum.',
      [['filter', 'document_id:eq:{{twoColumnDocId}}']], { query: 'How is the text segmented into columns?', topK: 5 }, `
status(200);
all('all six metadata fields present', (x) => ${SIX_FIELDS}.every((k) => x.metadata[k] !== undefined && x.metadata[k] !== null));
all('page is a positive PDF page', (x) => Number.isInteger(x.metadata.page) && x.metadata.page > 0);`),
  ],
};

const story2 = {
  name: 'Story 2 Task 1 - Internet ingestion',
  item: [
    jsonRequest('2.1 Batch: failing source is isolated, the rest continue',
      'Web page, remote PDF and pinned MkDocs repo docs, with a deliberately failing .invalid source first. Already ingested sources are skipped (idempotent).',
      '/api/ingestion/dynamic/batch', [], {
        sources: [
          { websiteUrl: 'https://story2-task1-source-failure.invalid/docs/', explicitVersion: '1' },
          { websiteUrl: 'https://docs.spring.io/spring-framework/reference/core.html', explicitVersion: '7.1.0' },
          { websiteUrl: 'https://docs.oracle.com/javaee/6/firstcup/doc/firstcup.pdf', explicitVersion: '1' },
          { websiteUrl: 'https://github.com/mkdocs/mkdocs/tree/2862536793b3c67d9d83c33e0dd6d50a791928f8/docs/user-guide', explicitVersion: '2862536793b3c67d9d83c33e0dd6d50a791928f8' },
        ],
      }, `
status(200);
pm.test('4 sources: 1 failed, 3 succeeded', () => { const b = json(); if (b.sourceCount !== 4 || b.failed !== 1 || b.succeeded !== 3) fail(JSON.stringify({ s: b.sourceCount, ok: b.succeeded, ko: b.failed })); });
pm.test('the failure is the .invalid source and later sources still ran', () => { const r = json().results; if (r[0].succeeded || !r.slice(1).every((x) => x.succeeded)) fail(JSON.stringify(r.map((x) => x.succeeded))); });`),
    retrieve('2.2 Remote PDF chunks keep source URL, fetch date and page',
      'Oracle firstcup.pdf: source_url, UTC fetch_date and the original PDF page number are in the metadata.',
      [['filter', 'document_id:eq:{{oracleDocId}}']], { query: 'What will I build in this tutorial?', topK: 3 }, `
status(200);
all('source_url + fetch_date + pdf_page_number', (x) => x.metadata.source_url && /Z$/.test(x.metadata.fetch_date) && Number.isInteger(x.metadata.page.pdf_page_number));`),
    retrieve('2.3 Repository docs chunks are clean of boilerplate',
      'MkDocs user guide from GitHub: no navigation, cookie or "edit on GitHub" text in the retrieved chunks.',
      [['filter', 'document_id:eq:{{mkdocsDocId}}']], { query: 'How do I deploy my docs to GitHub Pages?', topK: 5 }, `
status(200);
all('no boilerplate markers', (x) => !/accept (all )?cookies|skip to (main )?content|edit (this page )?on github/i.test(x.content));`),
  ],
};

const story3 = {
  name: 'Story 3 Task 1 - Safe metadata filtering',
  item: [
    retrieve('3.1 Null filter keeps the standard flow',
      'No filter parameters: version-scoped search, appliedFilter is null.',
      [], { query: 'How do I configure the theme?', versionId: '{{mkdocsVersionId}}', topK: 5 }, `
status(200);
pm.test('appliedFilter is null', () => { if (json().appliedFilter !== null) fail(); });`),
    retrieve('3.2 AND: source_type=WEB AND document_id in (Oracle, MkDocs)',
      'Default filterMode=AND.',
      [['filter', 'source_type:eq:WEB'], ['filter', 'document_id:in:{{oracleDocId}},{{mkdocsDocId}}']],
      { query: 'How do I configure the theme?', topK: 5 }, `
status(200);
const ids = [pm.variables.get('oracleDocId'), pm.variables.get('mkdocsDocId')];
all('WEB and in the list', (x) => x.metadata.source_type === 'WEB' && ids.includes(String(x.documentId)));`),
    retrieve('3.3 OR: two-column paper OR MkDocs',
      'filterMode=OR.',
      [['filter', 'document_id:eq:{{twoColumnDocId}}'], ['filter', 'document_id:eq:{{mkdocsDocId}}'], ['filterMode', 'OR']],
      { query: 'How is the document text segmented?', topK: 5 }, `
status(200);
const ids = [pm.variables.get('twoColumnDocId'), pm.variables.get('mkdocsDocId')];
all('matches one OR branch', (x) => ids.includes(String(x.documentId)));`),
    retrieve('3.4 Invalid filter returns 400 listing the valid fields',
      'content is not whitelisted; page needs a positive integer.',
      [['filter', 'content:eq:password'], ['filter', 'page:eq:abc']], { query: 'anything', topK: 5 }, `
status(400);
pm.test('both errors reported', () => { if (json().details.length !== 2) fail(JSON.stringify(json().details)); });
pm.test('valid fields listed', () => { const f = json().validFields; if (!f.source_type || !f.page || !f.fetch_date) fail(); });`),
    retrieve('3.5 SQL injection text stays a bound value',
      'The value is bound, never concatenated: it matches nothing.',
      [['filter', "version:eq:1' OR '1'='1"]], { query: 'anything', topK: 5 }, `
status(200);
pm.test('no rows', () => { if (json().results.length !== 0) fail(); });`),
  ],
};

const story4 = {
  name: 'Story 4 Task 1 - Cross-encoder reranker',
  item: [
    retrieve('4.1 Retrieve top-20, rerank to top-5 with the pinned cross-encoder',
      'The response reports the strategy, the pinned model, candidates and latency.',
      [], { query: 'How do I deploy my docs to GitHub Pages?', versionId: '{{mkdocsVersionId}}', topK: 5 }, `
status(200);
pm.test('cross-encoder ran on 20 candidates, 5 returned', () => { const r = json().reranking; if (r.strategy !== 'cross-encoder' || r.candidates !== 20 || r.returned !== 5) fail(JSON.stringify(r)); });
pm.test('model pinned to a revision', () => { if (!/@1427fd652930e4ba29e8149678df786c240d8825$/.test(json().reranking.model)) fail(json().reranking.model); });
pm.test('order changed vs vector order', () => { const b = json(); if (b.rerankedResults.every((x, i) => x.chunk.id === b.results[i].id)) fail('identical order'); });`),
  ],
};

const story4Manual = {
  name: 'Story 4 Task 1 - fallback [manual]',
  description: 'Run "docker stop devdocs-reranker" first, then this request, then "docker start devdocs-reranker".',
  item: [
    retrieve('4.2 Reranker down: original vector order is kept',
      'Requires the reranker container to be stopped.',
      [], { query: 'How do I deploy my docs to GitHub Pages?', versionId: '{{mkdocsVersionId}}', topK: 5 }, `
status(200);
pm.test('fallback strategy', () => { if (json().reranking.strategy !== 'vector-order') fail(JSON.stringify(json().reranking)); });
pm.test('top-5 equals vector order', () => { const b = json(); if (!b.rerankedResults.every((x, i) => x.chunk.id === b.results[i].id)) fail(); });`),
  ],
};

const collection = {
  info: {
    name: 'DevDocs AI - Epic 1 Task 1 demo (Stories 1-4)',
    description: 'End-to-end demo of Task 1 of Stories 1-4 through the API gateway (port 8080). '
      + 'Follow docs/demo-runbook.md. Set tablePdfPath and twoColumnPdfPath to the local sample PDFs before running.',
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  },
  variable: [
    { key: 'baseUrl', value: 'http://localhost:8080' },
    { key: 'tablePdfPath', value: 'C:/path/to/compliance_responsibilities.pdf' },
    { key: 'tableDocId', value: '9' },
    { key: 'tableVersionId', value: '8' },
    { key: 'twoColumnPdfPath', value: 'C:/path/to/acl-L16-1570.pdf' },
    { key: 'twoColumnDocId', value: '10' },
    { key: 'twoColumnVersionId', value: '9' },
    { key: 'oracleDocId', value: '12' },
    { key: 'mkdocsDocId', value: '13' },
    { key: 'mkdocsVersionId', value: '12' },
  ],
  item: [story1, story2, story3, story4, story4Manual],
};

const out = fileURLToPath(new URL('./DevDocs-Epic1-Task1-Demo.postman_collection.json', import.meta.url));
writeFileSync(out, JSON.stringify(collection, null, 2) + '\n');
console.log('wrote', out);
