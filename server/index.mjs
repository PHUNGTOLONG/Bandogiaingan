import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDb, DB_PATH } from '../db/database.mjs';
import { seedDatabase } from '../db/seed.mjs';
import {
  listPeriods,
  saveOfficialBenchmark,
  getBenchmarkHistory,
  queryDisclosure,
  getInvestorHistory,
  getFundSummaries,
  getCarryoverRecords,
  getAuditLogs,
  parseDelimitedImport,
  commitPeriodImport,
} from './service.mjs';
import {
  buildDisclosureExcelXml,
  buildDisclosureCsv,
  buildImportTemplateCsv,
} from './export.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');
const PORT = Number(process.env.PORT || 3001);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function ensureSeeded() {
  if (!fs.existsSync(DB_PATH)) {
    console.log('Database not found — running initial seed from Báo cáo 905/BC-STC...');
    seedDatabase();
  } else {
    const db = getDb();
    const count = db.prepare('SELECT COUNT(*) as c FROM reporting_periods').get().c;
    if (count === 0) {
      seedDatabase();
    }
  }
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 15 * 1024 * 1024) {
        reject(new Error('Dữ liệu gửi lên vượt quá giới hạn 15MB.'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('JSON đầu vào không hợp lệ.'));
      }
    });
    req.on('error', reject);
  });
}

export async function handleRequest(req, res) {
    ensureSeeded();
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;

    // Basic CORS headers for API calls
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    try {
      // ================== REST API ==================
      if (pathname === '/api/health' && req.method === 'GET') {
        const db = getDb();
        const stats = {
          status: 'ok',
          dbPath: DB_PATH,
          investors: db.prepare('SELECT COUNT(*) as c FROM investors').get().c,
          periods: db.prepare('SELECT COUNT(*) as c FROM reporting_periods').get().c,
        };
        return sendJson(res, 200, stats);
      }

      if (pathname === '/api/periods' && req.method === 'GET') {
        return sendJson(res, 200, { periods: listPeriods() });
      }

      // PUT /api/periods/:id/benchmark
      const benchMatch = pathname.match(/^\/api\/periods\/(\d+)\/benchmark$/);
      if (benchMatch && req.method === 'PUT') {
        const periodId = Number(benchMatch[1]);
        const body = await readJsonBody(req);
        const updated = saveOfficialBenchmark(periodId, body);
        return sendJson(res, 200, { period: updated });
      }

      // GET /api/periods/:id/benchmarks
      const benchHistMatch = pathname.match(/^\/api\/periods\/(\d+)\/benchmarks$/);
      if (benchHistMatch && req.method === 'GET') {
        const periodId = Number(benchHistMatch[1]);
        return sendJson(res, 200, { history: getBenchmarkHistory(periodId) });
      }

      // GET /api/disclosure
      if (pathname === '/api/disclosure' && req.method === 'GET') {
        const periods = listPeriods();
        const periodId = Number(url.searchParams.get('periodId') || (periods[0]?.id ?? 0));
        const nationalAvg = url.searchParams.has('nationalAvg') ? Number(url.searchParams.get('nationalAvg')) : undefined;
        const provinceAvg = url.searchParams.has('provinceAvg') ? Number(url.searchParams.get('provinceAvg')) : undefined;
        const calcMode = url.searchParams.get('calcMode') || 'adjusted';
        const group = url.searchParams.get('group') || 'ALL';
        const onlyBelow = url.searchParams.get('onlyBelow') !== 'false';
        const search = url.searchParams.get('search') || '';
        const sortBy = url.searchParams.get('sortBy') || 'rate';
        const sortDir = url.searchParams.get('sortDir') || 'asc';

        const data = queryDisclosure({
          periodId,
          nationalAvg,
          provinceAvg,
          calcMode,
          group,
          onlyBelow,
          search,
          sortBy,
          sortDir,
        });
        return sendJson(res, 200, data);
      }

      // GET /api/investors/:id/history
      const invHistMatch = pathname.match(/^\/api\/investors\/(\d+)\/history$/);
      if (invHistMatch && req.method === 'GET') {
        const investorId = Number(invHistMatch[1]);
        return sendJson(res, 200, getInvestorHistory(investorId));
      }

      // GET /api/periods/:id/fund-summaries
      const fundMatch = pathname.match(/^\/api\/periods\/(\d+)\/fund-summaries$/);
      if (fundMatch && req.method === 'GET') {
        return sendJson(res, 200, { rows: getFundSummaries(Number(fundMatch[1])) });
      }

      // GET /api/periods/:id/carryover
      const carryMatch = pathname.match(/^\/api\/periods\/(\d+)\/carryover$/);
      if (carryMatch && req.method === 'GET') {
        const group = url.searchParams.get('group') || 'ALL';
        const search = url.searchParams.get('search') || '';
        return sendJson(res, 200, { rows: getCarryoverRecords(Number(carryMatch[1]), { group, search }) });
      }

      // GET /api/periods/:id/audit-logs
      const auditMatch = pathname.match(/^\/api\/periods\/(\d+)\/audit-logs$/);
      if (auditMatch && req.method === 'GET') {
        return sendJson(res, 200, { logs: getAuditLogs(Number(auditMatch[1])) });
      }

      // POST /api/import/preview
      if (pathname === '/api/import/preview' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const preview = parseDelimitedImport(body.rawText || '');
        return sendJson(res, 200, preview);
      }

      // POST /api/import/commit
      if (pathname === '/api/import/commit' && req.method === 'POST') {
        const body = await readJsonBody(req);
        const result = commitPeriodImport(body);
        return sendJson(res, 200, result);
      }

      // GET /api/export/disclosure.xls or .csv
      if ((pathname === '/api/export/disclosure.xls' || pathname === '/api/export/disclosure.csv') && req.method === 'GET') {
        const periods = listPeriods();
        const periodId = Number(url.searchParams.get('periodId') || (periods[0]?.id ?? 0));
        const nationalAvg = url.searchParams.has('nationalAvg') ? Number(url.searchParams.get('nationalAvg')) : undefined;
        const provinceAvg = url.searchParams.has('provinceAvg') ? Number(url.searchParams.get('provinceAvg')) : undefined;
        const calcMode = url.searchParams.get('calcMode') || 'adjusted';
        const group = url.searchParams.get('group') || 'ALL';
        const onlyBelow = url.searchParams.get('onlyBelow') !== 'false';
        const search = url.searchParams.get('search') || '';
        const sortBy = url.searchParams.get('sortBy') || 'rate';
        const sortDir = url.searchParams.get('sortDir') || 'asc';

        const data = queryDisclosure({
          periodId,
          nationalAvg,
          provinceAvg,
          calcMode,
          group,
          onlyBelow,
          search,
          sortBy,
          sortDir,
        });

        const dateSlug = data.period.report_date;
        const rateSlug = String(data.params.nationalAvg).replace('.', '_');

        if (pathname.endsWith('.xls')) {
          const xml = buildDisclosureExcelXml(data);
          res.writeHead(200, {
            'Content-Type': 'application/vnd.ms-excel; charset=utf-8',
            'Content-Disposition': `attachment; filename="CongKhai_GiaiNgan_${dateSlug}_Duoi${rateSlug}pct.xls"`,
          });
          res.end(xml);
          return;
        } else {
          const csv = buildDisclosureCsv(data);
          res.writeHead(200, {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': `attachment; filename="CongKhai_GiaiNgan_${dateSlug}_Duoi${rateSlug}pct.csv"`,
          });
          res.end(csv);
          return;
        }
      }

      // GET /api/template.csv
      if (pathname === '/api/template.csv' && req.method === 'GET') {
        const periods = listPeriods();
        const latestId = periods[0]?.id;
        const db = getDb();
        const rows = db
          .prepare(`
            SELECT i.canonical_name, i.investor_group, d.plan_total, d.land_uncollected_deduction,
                   d.adjusted_plan_total, d.disbursed_total, d.disbursed_nstw, d.disbursed_nsdp,
                   d.objective_excluded_amount, d.note
            FROM disbursement_records d
            JOIN investors i ON i.id = d.investor_id
            WHERE d.period_id = ?
            ORDER BY i.investor_group DESC, d.rank_in_report ASC
          `)
          .all(latestId);
        const csv = buildImportTemplateCsv(rows);
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="Mau_Nhap_GiaiNgan_109_ChuDauTu.csv"',
        });
        res.end(csv);
        return;
      }

      // ================== STATIC FILES ==================
      let filePath = pathname === '/' ? path.join(PUBLIC_DIR, 'index.html') : path.join(PUBLIC_DIR, pathname);
      const resolved = path.resolve(filePath);
      if (!resolved.startsWith(PUBLIC_DIR)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
        filePath = path.join(PUBLIC_DIR, 'index.html');
      } else {
        filePath = resolved;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    } catch (err) {
      console.error('API Error:', err);
      sendJson(res, 400, { error: err.message || 'Lỗi xử lý yêu cầu.' });
    }
}

export function createAppServer() {
  ensureSeeded();
  return http.createServer(handleRequest);
}

if (process.argv[1] && process.argv[1].endsWith('index.mjs')) {
  const server = createAppServer();
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`\n=============================================================`);
    console.log(`  CỔNG CSDL & CÔNG KHAI GIẢI NGÂN ĐẦU TƯ CÔNG QUẢNG NGÃI`);
    console.log(`  URL: http://127.0.0.1:${PORT}`);
    console.log(`  CSDL SQLite: ${DB_PATH}`);
    console.log(`=============================================================\n`);
  });
}
