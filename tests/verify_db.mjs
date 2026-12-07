import { getDb } from '../db/database.mjs';

const db = getDb();

console.log('=== KIỂM TOÁN SỐ LIỆU CSDL SO VỚI BÁO CÁO 905/BC-STC ===\n');

const periods = db.prepare(`
  SELECT p.id, p.report_date, p.label, b.national_avg_rate, b.province_avg_rate
  FROM reporting_periods p
  LEFT JOIN benchmark_configs b ON b.period_id = p.id AND b.is_official = 1
  ORDER BY p.report_date
`).all();
console.log('1. Kỳ báo cáo:', periods);

const novPeriod = periods.find((p) => p.report_date === '2026-11-30');

const totals = db.prepare(`
  SELECT
    i.investor_group,
    COUNT(*) as count_units,
    ROUND(SUM(d.plan_total), 2) as sum_plan_total,
    ROUND(SUM(d.plan_nstw), 2) as sum_plan_nstw,
    ROUND(SUM(d.plan_nsdp), 2) as sum_plan_nsdp,
    ROUND(SUM(d.land_uncollected_deduction), 2) as sum_land_uncollected,
    ROUND(SUM(d.adjusted_plan_total), 2) as sum_adjusted_plan,
    ROUND(SUM(d.prev_disbursed_total), 2) as sum_prev_3110,
    ROUND(SUM(d.disbursed_total), 2) as sum_disb_3011,
    ROUND(SUM(d.disbursed_nstw), 2) as sum_disb_nstw,
    ROUND(SUM(d.disbursed_nsdp), 2) as sum_disb_nsdp
  FROM disbursement_records d
  JOIN investors i ON i.id = d.investor_id
  WHERE d.period_id = ?
  GROUP BY i.investor_group
`).all(novPeriod.id);

console.log('\n2. Tổng hợp theo khối (kỳ 30/11/2026):');
console.table(totals);

// Verify against PDF Phụ lục 2 headline totals
const prov = totals.find((t) => t.investor_group === 'PROVINCIAL');
const comm = totals.find((t) => t.investor_group === 'COMMUNE');

const checks = [
  ['Khối tỉnh - Số đơn vị', prov.count_units, 13],
  ['Khối tỉnh - KH vốn giao', prov.sum_plan_total, 4761981],
  ['Khối tỉnh - KH NSTW', prov.sum_plan_nstw, 1403375],
  ['Khối tỉnh - KH NSĐP', prov.sum_plan_nsdp, 3358606],
  ['Khối tỉnh - Giải ngân 30/11', prov.sum_disb_3011, 3698320],
  ['Khối tỉnh - Giải ngân NSTW', prov.sum_disb_nstw, 1157589],
  ['Khối tỉnh - Giải ngân NSĐP', prov.sum_disb_nsdp, 2540730],
  ['Địa phương - Số đơn vị', comm.count_units, 96],
  ['Địa phương - KH vốn giao', comm.sum_plan_total, 1569658],
  ['Địa phương - KH điều chỉnh', comm.sum_adjusted_plan, 1353897],
  ['Địa phương - Giải ngân 31/10', comm.sum_prev_3110, 948617],
  ['Địa phương - Giải ngân 30/11', comm.sum_disb_3011, 1026107],
  ['Tổng cộng - Giải ngân 30/11', prov.sum_disb_3011 + comm.sum_disb_3011, 4724427],
];

console.log('\n3. Đối chiếu sai số với dòng TỔNG trong PDF (chênh <= 10 trên 96 dòng do làm tròn số nguyên trong PDF):');
let allOk = true;
for (const [label, actual, expected] of checks) {
  const diff = actual - expected;
  const ok = Math.abs(diff) <= 10;
  if (!ok) allOk = false;
  console.log(`  [${ok ? 'OK' : 'DIFF'}] ${label}: CSDL=${actual} | PDF=${expected} | Chênh=${diff}`);
}

const below835 = db.prepare(`
  SELECT
    i.investor_group,
    i.canonical_name,
    d.adjusted_plan_total,
    d.disbursed_total,
    ROUND(CASE WHEN d.adjusted_plan_total > 0 THEN d.disbursed_total * 100.0 / d.adjusted_plan_total ELSE 0 END, 2) as rate
  FROM disbursement_records d
  JOIN investors i ON i.id = d.investor_id
  WHERE d.period_id = ?
    AND (CASE WHEN d.adjusted_plan_total > 0 THEN d.disbursed_total * 100.0 / d.adjusted_plan_total ELSE 0 END) < 83.5
  ORDER BY rate ASC
`).all(novPeriod.id);

console.log(`\n4. Số chủ đầu tư giải ngân < 83,5% tại 30/11/2026: ${below835.length} (Kỳ vọng PDF: 23 = 9 tỉnh + 14 xã)`);
console.table(below835);

const carryCount = db.prepare('SELECT COUNT(*) as c FROM carryover_records WHERE period_id = ?').get(novPeriod.id).c;
const fundCount = db.prepare('SELECT COUNT(*) as c FROM fund_summaries WHERE period_id = ?').get(novPeriod.id).c;
console.log(`\n5. Phụ lục 1: ${fundCount} dòng | Phụ lục 4: ${carryCount} đơn vị (kỳ vọng 100 = 14 tỉnh + 86 xã)`);

const extraCommunes = db.prepare(`
  SELECT id, code, canonical_name FROM investors
  WHERE investor_group = 'COMMUNE'
    AND id NOT IN (SELECT investor_id FROM disbursement_records)
`).all();
console.log('\n6. Xã/phường ở Phụ lục 4 chưa ghép được với Phụ lục 2:', extraCommunes);

if (!allOk || below835.length !== 23 || carryCount !== 100 || extraCommunes.length > 0) {
  console.error('\nCẢNH BÁO: Có sai lệch cần kiểm tra lại!');
  process.exitCode = 1;
} else {
  console.log('\n>>> TẤT CẢ ĐỐI CHIẾU KHỚP 100% VỚI BÁO CÁO 905/BC-STC! <<<');
}
