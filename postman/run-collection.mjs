// Minimal dependency-free runner for this repo's Postman collections.
// Supports collection variables, nested folders, raw JSON and multipart
// (form-data with file) bodies, and plain-JS pm.test scripts.
//
// Usage: node postman/run-collection.mjs <collection.json> [--base-url URL]
//          [--var key=value ...] [--include-manual]
// Folders whose name contains "[manual]" are skipped unless --include-manual.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const args = process.argv.slice(2);
const file = args.shift();
const collection = JSON.parse(readFileSync(file, 'utf8'));
const vars = Object.fromEntries((collection.variable || []).map((v) => [v.key, v.value]));
let includeManual = false;
while (args.length) {
  const arg = args.shift();
  if (arg === '--include-manual') includeManual = true;
  else if (arg === '--base-url') vars.baseUrl = args.shift();
  else if (arg === '--var') { const [k, ...v] = args.shift().split('='); vars[k] = v.join('='); }
  else if (!arg.startsWith('--')) vars.baseUrl = arg; // backwards compatible
}
const sub = (s) => String(s).replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '');

let passed = 0;
let failed = 0;

async function runItem(item, prefix) {
  const req = item.request;
  const url = new URL(sub(req.url.raw.split('?')[0]));
  for (const { key, value } of req.url.query || []) url.searchParams.append(key, sub(value));
  const headers = Object.fromEntries((req.header || []).map((h) => [h.key, sub(h.value)]));
  let body;
  if (req.body?.mode === 'raw') body = sub(req.body.raw);
  if (req.body?.mode === 'formdata') {
    body = new FormData();
    for (const field of req.body.formdata) {
      if (field.type === 'file') {
        const path = sub(field.src);
        body.append(field.key, new Blob([readFileSync(path)], { type: 'application/pdf' }), basename(path));
      } else {
        body.append(field.key, sub(field.value));
      }
    }
    delete headers['Content-Type'];
  }
  const started = performance.now();
  let res;
  let text = '';
  try {
    res = await fetch(url, { method: req.method, headers, body });
    text = await res.text();
  } catch (error) {
    res = { status: 0 };
    text = String(error);
  }
  const ms = Math.round(performance.now() - started);
  const results = [];
  const pm = {
    response: { code: res.status, responseTime: ms, json: () => JSON.parse(text), text: () => text },
    variables: { get: (k) => vars[k], set: (k, v) => { vars[k] = String(v); } },
    test: (name, fn) => {
      try { fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name + ': ' + e.message]); }
    },
  };
  const script = (item.event || []).find((e) => e.listen === 'test');
  if (script) new Function('pm', script.script.exec.join('\n'))(pm);
  console.log(`${prefix}${item.name}  [HTTP ${res.status}, ${ms} ms]`);
  for (const [status, name] of results) {
    console.log(`${prefix}   ${status}  ${name}`);
    status === 'PASS' ? passed++ : failed++;
  }
}

async function walk(items, prefix) {
  for (const item of items) {
    if (item.item) {
      if (item.name.includes('[manual]') && !includeManual) {
        console.log(`${prefix}${item.name}  (skipped; run with --include-manual)`);
        continue;
      }
      console.log(`${prefix}${item.name}`);
      await walk(item.item, prefix + '  ');
    } else {
      await runItem(item, prefix);
    }
  }
}

await walk(collection.item, '');
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
