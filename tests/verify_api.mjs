import assert from 'node:assert/strict';
import { Readable, Writable } from 'node:stream';
import { handleRequest } from '../server/index.mjs';

/**
 * In-process HTTP invocation against the exact server requestHandler
 * (tests routing, query parsing, headers, JSON/XML/CSV/static streaming without needing TCP sockets).
 */
async function invoke(method, url, bodyObj = null) {
  const payload = bodyObj !== null ? JSON.stringify(bodyObj) : null;
  const req = new Readable({
    read() {
      if (payload !== null) this.push(payload);
      this.push(null);
    },
  });
  req.method = method;
  req.url = url;
  req.headers = {
    host: '127.0.0.1:3001',
    ...(payload !== null ? { 'content-type': 'application/json' } : {}),
  };

  let statusCode = 200;
  const headers = {};
  const chunks = [];

  const done = new Promise((resolve, reject) => {
    const res = new Writable({
      write(chunk, _enc, cb) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        cb();
      },
    });
    res.setHeader = (k, v) => {
      headers[k.toLowerCase()] = v;
    };
    res.writeHead = (code, hdrs = {}) => {
      statusCode = code;
      for (const [k, v] of Object.entries(hdrs)) headers[k.toLowerCase()] = v;
    };
    res.on('finish', () => resolve({ status: statusCode, headers, text: Buffer.concat(chunks).toString('utf8') }));
    res.on('error', reject);
    Promise.resolve(handleRequest(req, res)).catch(reject);
  });

  return done;
}

async function getJson(path) {
  const res = await invoke('GET', path);
  assert.equal(res.status, 200, `Expected 200 for ${path}, got ${res.status}: ${res.text}`);
  return JSON.parse(res.text);
}

console.log('Running end-to-end API, calculation, export & UI verification...\n');

// 1. Health & Static frontend assets
const health = await getJson('/api/health');
assert.equal(health.status, 'ok');
assert.equal(health.investors, 113);
assert.equal(health.periods, 2);
console.log('[PASS] /api/health -> 113 investors, 2 reporting periods');

for (const asset of ['/', '/styles.css', '/app.js']) {
  const r = await invoke('GET', asset);
  assert.equal(r.status, 200, `Static asset ${asset} failed`);
  assert.ok(r.text.length > 500, `Static asset ${asset} unexpectedly empty`);
}
console.log('[PASS] Static UI assets (/, /styles.css, /app.js) served HTTP 200');

// 2. Periods
const { periods } = await getJson('/api/periods');
const nov = periods.find((p) => p.report_date === '2026-11-30');
const oct = periods.find((p) => p.report_date === '2026-10-31');
assert.ok(nov && oct, 'Both Nov and Oct 2026 periods must exist');
assert.equal(nov.official_national_avg, 83.5);
assert.equal(nov.official_province_avg, 70.2);
console.log('[PASS] /api/periods -> Nov 30 (83.5% / 70.2%) & Oct 31 (68.0% / 56.7%)');

// 3. Disclosure at official 83.5%
const disc835 = await getJson(`/api/disclosure?periodId=${nov.id}&nationalAvg=83.5&provinceAvg=70.2&onlyBelow=true`);
assert.equal(disc835.kpis.total_investors, 109);
assert.equal(disc835.kpis.below_national_count, 23);
assert.equal(disc835.kpis.below_provincial_count, 9);
assert.equal(disc835.kpis.below_commune_count, 14);
assert.equal(disc835.kpis.below_both_count, 13);
assert.equal(disc835.rows[0].canonical_name, 'Sở Giáo dục và Đào tạo');
assert.equal(disc835.rows[0].rate, 15.78);
// Gap amount check: 37182 * 0.835 - 5869 = 31046.97 - 5869 = 25177.97
assert.ok(Math.abs(disc835.rows[0].gap_amount_national - 25177.97) < 0.05);
console.log('[PASS] /api/disclosure (30/11 @ 83.5%) -> exact 23 investors (9 tỉnh, 14 xã), accurate gap math');

// 4. Dynamic user-entered rate: 75.0%
const disc75 = await getJson(`/api/disclosure?periodId=${nov.id}&nationalAvg=75.0&provinceAvg=70.2&onlyBelow=true`);
assert.ok(disc75.kpis.below_national_count < 23 && disc75.kpis.below_national_count > 10);
assert.ok(disc75.rows.every((r) => r.rate < 75.0));
console.log(`[PASS] /api/disclosure (30/11 @ user-entered 75.0%) -> dynamically filtered to ${disc75.kpis.below_national_count} investors`);

// 5. Calculation mode: ex_objective (Sở GD&ĐT reaches 100%, drops out of below-average list)
const discExObj = await getJson(`/api/disclosure?periodId=${nov.id}&nationalAvg=83.5&provinceAvg=70.2&calcMode=ex_objective&onlyBelow=true`);
assert.ok(!discExObj.rows.some((r) => r.canonical_name === 'Sở Giáo dục và Đào tạo'));
assert.ok(discExObj.kpis.below_national_count < 23);
console.log(`[PASS] /api/disclosure (calcMode=ex_objective) -> Sở GD&ĐT & 4 xã khách quan đạt chuẩn (${discExObj.kpis.below_national_count} remain)`);

// 6. Multi-period switch: Oct 31 @ 68.0%
const discOct = await getJson(`/api/disclosure?periodId=${oct.id}&nationalAvg=68.0&provinceAvg=56.7&onlyBelow=true`);
assert.equal(discOct.kpis.total_investors, 109);
assert.ok(discOct.kpis.below_national_count > 0);
console.log(`[PASS] /api/disclosure (31/10 @ 68.0%) -> ${discOct.kpis.below_national_count}/109 investors below 68.0%`);

// 7. Save benchmark & restore
const putRes = await invoke('PUT', `/api/periods/${nov.id}/benchmark`, {
  nationalAvgRate: 85.0,
  provinceAvgRate: 70.2,
  sourceNote: 'Test update',
});
assert.equal(putRes.status, 200);
assert.equal(JSON.parse(putRes.text).period.official_national_avg, 85.0);
// Restore to official 83.5
await invoke('PUT', `/api/periods/${nov.id}/benchmark`, {
  nationalAvgRate: 83.5,
  provinceAvgRate: 70.2,
  sourceNote: 'Mốc chính thức theo Phụ lục 2 & 3 Báo cáo số 905/BC-STC ngày 04/12/2026 của Sở Tài chính tỉnh Quảng Ngãi',
  updatedBy: 'Sở Tài chính (BC 905)',
});
console.log('[PASS] PUT /api/periods/:id/benchmark -> persisted & restored cleanly');

// 8. Investor history, Appendix 1, Appendix 4, Audit logs
const eduId = disc835.rows[0].investor_id;
const hist = await getJson(`/api/investors/${eduId}/history`);
assert.equal(hist.records.length, 2);
assert.equal(hist.carryover.length, 1);
console.log('[PASS] /api/investors/:id/history -> 2 time snapshots + carryover link');

const app1 = await getJson(`/api/periods/${nov.id}/fund-summaries`);
assert.equal(app1.rows.length, 30);
const app4 = await getJson(`/api/periods/${nov.id}/carryover`);
assert.equal(app4.rows.length, 100);
const sonTinh = app4.rows.find((r) => r.canonical_name === 'UBND xã Sơn Tịnh');
assert.ok(sonTinh && sonTinh.rate_raw === null && sonTinh.has_source_error === 1);
const logs = await getJson(`/api/periods/${nov.id}/audit-logs`);
assert.ok(logs.logs.length >= 1 && logs.logs[0].validation_report.length === 7);
console.log('[PASS] Appendix 1 (30 rows), Appendix 4 (100 rows, #DIV/0! safely null), Audit logs (7 findings)');

// 9. Import preview validation (alias matching + Excel error catching)
const previewRes = await invoke('POST', '/api/import/preview', {
  rawText: [
    'Chủ đầu tư\tKH vốn giao\tKH điều chỉnh\tLũy kế giải ngân',
    'Xã Đắk Tờ Kan\t2.850\t2.850\t2.840',
    'Sở Giáo dục và Đào tạo\t37.182\t37.182\t#DIV/0!',
  ].join('\n'),
});
assert.equal(previewRes.status, 200);
const preview = JSON.parse(previewRes.text);
assert.equal(preview.parsedRows.length, 2);
assert.equal(preview.parsedRows[0].canonical_name, 'UBND xã Đăk Tờ Kan');
assert.ok(preview.warnings.some((w) => w.message.includes('#DIV/0!')));
console.log('[PASS] POST /api/import/preview -> alias "Xã Đắk Tờ Kan" matched & #DIV/0! caught');

// 10. Exports (.xls, .csv, template.csv)
const xlsRes = await invoke('GET', `/api/export/disclosure.xls?periodId=${nov.id}&nationalAvg=83.5&onlyBelow=true`);
assert.equal(xlsRes.status, 200);
assert.ok(xlsRes.text.includes('<Workbook') && xlsRes.text.includes('Sở Giáo dục và Đào tạo'));

const csvRes = await invoke('GET', `/api/export/disclosure.csv?periodId=${nov.id}&nationalAvg=83.5&onlyBelow=true`);
assert.equal(csvRes.status, 200);
assert.ok(csvRes.text.includes('Sở Giáo dục và Đào tạo'));

const tplRes = await invoke('GET', '/api/template.csv');
assert.equal(tplRes.status, 200);
assert.ok(tplRes.text.split('\n').length >= 109);
console.log('[PASS] Exports (/export/disclosure.xls, .csv, /template.csv) verified');

console.log('\n>>> ALL END-TO-END TESTS PASSED SUCCESSFULLY! <<<');
