import { getDb } from '../db/database.mjs';
import { normalizeInvestorKey, slugCode } from '../db/normalize.mjs';

/**
 * Compute disbursement metrics for a single record against user-provided thresholds.
 */
export function computeMetrics(row, nationalAvg, provinceAvg, calcMode = 'adjusted') {
  let denominator = row.adjusted_plan_total;
  if (calcMode === 'original') {
    denominator = row.plan_total;
  } else if (calcMode === 'ex_objective') {
    denominator = Math.max(0, row.adjusted_plan_total - (row.objective_excluded_amount || 0));
  }

  const rate = denominator > 0 ? (row.disbursed_total / denominator) * 100 : null;
  const nstwRate = row.adjusted_plan_nstw > 0 ? (row.disbursed_nstw / row.adjusted_plan_nstw) * 100 : null;
  const nsdpRate = row.adjusted_plan_nsdp > 0 ? (row.disbursed_nsdp / row.adjusted_plan_nsdp) * 100 : null;

  const deltaNational = rate !== null ? rate - nationalAvg : null;
  const deltaProvince = rate !== null ? rate - provinceAvg : null;
  const isBelowNational = rate !== null && rate < nationalAvg;
  const isBelowProvince = rate !== null && rate < provinceAvg;

  const targetAmountNational = denominator > 0 ? (denominator * nationalAvg) / 100 : 0;
  const gapAmountNational = isBelowNational ? Math.max(0, targetAmountNational - row.disbursed_total) : 0;
  const remainingUnspent = Math.max(0, denominator - row.disbursed_total);

  let tier = 'ABOVE_NATIONAL';
  if (isBelowNational && isBelowProvince) {
    tier = 'BELOW_BOTH';
  } else if (isBelowNational) {
    tier = 'BELOW_NATIONAL_ONLY';
  }

  // Objective-adjusted rate (if objective_excluded_amount > 0)
  const exObjDenom = Math.max(0, row.adjusted_plan_total - (row.objective_excluded_amount || 0));
  const rateExObjective =
    row.objective_excluded_amount > 0 && exObjDenom > 0
      ? (row.disbursed_total / exObjDenom) * 100
      : null;

  return {
    ...row,
    denominator,
    rate: rate !== null ? Number(rate.toFixed(2)) : null,
    nstw_rate: nstwRate !== null ? Number(nstwRate.toFixed(2)) : null,
    nsdp_rate: nsdpRate !== null ? Number(nsdpRate.toFixed(2)) : null,
    rate_ex_objective: rateExObjective !== null ? Number(rateExObjective.toFixed(2)) : null,
    delta_national: deltaNational !== null ? Number(deltaNational.toFixed(2)) : null,
    delta_province: deltaProvince !== null ? Number(deltaProvince.toFixed(2)) : null,
    is_below_national: isBelowNational,
    is_below_province: isBelowProvince,
    tier,
    gap_amount_national: Number(gapAmountNational.toFixed(2)),
    remaining_unspent: Number(remainingUnspent.toFixed(2)),
  };
}

export function listPeriods() {
  const db = getDb();
  return db
    .prepare(`
      SELECT
        p.*,
        b.national_avg_rate AS official_national_avg,
        b.province_avg_rate AS official_province_avg,
        b.source_note AS benchmark_note,
        b.updated_at AS benchmark_updated_at,
        (SELECT COUNT(*) FROM disbursement_records d WHERE d.period_id = p.id) AS investor_count,
        (SELECT COUNT(*) FROM carryover_records c WHERE c.period_id = p.id) AS carryover_count,
        (SELECT COUNT(*) FROM fund_summaries f WHERE f.period_id = p.id) AS fund_summary_count
      FROM reporting_periods p
      LEFT JOIN benchmark_configs b ON b.id = (
        SELECT id FROM benchmark_configs
        WHERE period_id = p.id AND is_official = 1
        ORDER BY updated_at DESC, id DESC
        LIMIT 1
      )
      ORDER BY p.report_date DESC
    `)
    .all();
}

export function getPeriodById(periodId) {
  const db = getDb();
  return db
    .prepare(`
      SELECT
        p.*,
        b.national_avg_rate AS official_national_avg,
        b.province_avg_rate AS official_province_avg,
        b.source_note AS benchmark_note,
        b.updated_at AS benchmark_updated_at
      FROM reporting_periods p
      LEFT JOIN benchmark_configs b ON b.id = (
        SELECT id FROM benchmark_configs
        WHERE period_id = p.id AND is_official = 1
        ORDER BY updated_at DESC, id DESC
        LIMIT 1
      )
      WHERE p.id = ?
    `)
    .get(periodId);
}

export function saveOfficialBenchmark(periodId, { nationalAvgRate, provinceAvgRate, sourceNote, updatedBy }) {
  const db = getDb();
  const period = getPeriodById(periodId);
  if (!period) throw new Error('Không tìm thấy kỳ báo cáo.');

  const nat = Number(nationalAvgRate);
  const prov = Number(provinceAvgRate);
  if (!Number.isFinite(nat) || nat < 0 || nat > 100) {
    throw new Error('Tỷ lệ bình quân cả nước phải nằm trong khoảng 0 - 100%.');
  }
  if (!Number.isFinite(prov) || prov < 0 || prov > 100) {
    throw new Error('Tỷ lệ bình quân tỉnh phải nằm trong khoảng 0 - 100%.');
  }

  db.exec('BEGIN TRANSACTION');
  try {
    db.prepare('UPDATE benchmark_configs SET is_official = 0 WHERE period_id = ?').run(periodId);
    db.prepare(`
      INSERT INTO benchmark_configs (period_id, national_avg_rate, province_avg_rate, source_note, is_official, updated_by)
      VALUES (?, ?, ?, ?, 1, ?)
    `).run(
      periodId,
      nat,
      prov,
      sourceNote || `Cập nhật mốc công khai kỳ ${period.report_date}`,
      updatedBy || 'Người dùng hệ thống'
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return getPeriodById(periodId);
}

export function getBenchmarkHistory(periodId) {
  const db = getDb();
  return db
    .prepare(`
      SELECT * FROM benchmark_configs
      WHERE period_id = ?
      ORDER BY updated_at DESC, id DESC
    `)
    .all(periodId);
}

export function queryDisclosure({
  periodId,
  nationalAvg,
  provinceAvg,
  calcMode = 'adjusted',
  group = 'ALL',
  onlyBelow = true,
  search = '',
  sortBy = 'rate',
  sortDir = 'asc',
}) {
  const db = getDb();
  const period = getPeriodById(periodId);
  if (!period) throw new Error('Không tìm thấy kỳ báo cáo.');

  const natAvg = Number.isFinite(Number(nationalAvg)) ? Number(nationalAvg) : Number(period.official_national_avg ?? 83.5);
  const provAvg = Number.isFinite(Number(provinceAvg)) ? Number(provinceAvg) : Number(period.official_province_avg ?? 70.2);

  const rawRows = db
    .prepare(`
      SELECT
        d.*,
        i.code AS investor_code,
        i.canonical_name,
        i.short_name,
        i.investor_group,
        i.admin_level,
        i.gis_code
      FROM disbursement_records d
      JOIN investors i ON i.id = d.investor_id
      WHERE d.period_id = ?
    `)
    .all(periodId);

  // Also fetch previous period rates for multi-period comparison if available
  const prevPeriod = period.prev_report_date
    ? db.prepare('SELECT id FROM reporting_periods WHERE report_date = ?').get(period.prev_report_date)
    : null;
  const prevMap = new Map();
  if (prevPeriod) {
    const prevRows = db
      .prepare('SELECT investor_id, disbursed_total, adjusted_plan_total FROM disbursement_records WHERE period_id = ?')
      .all(prevPeriod.id);
    for (const pr of prevRows) {
      const prevRate = pr.adjusted_plan_total > 0 ? (pr.disbursed_total / pr.adjusted_plan_total) * 100 : null;
      prevMap.set(pr.investor_id, {
        prev_rate: prevRate !== null ? Number(prevRate.toFixed(2)) : null,
        prev_disbursed: pr.disbursed_total,
      });
    }
  }

  const allComputed = rawRows.map((r) => {
    const m = computeMetrics(r, natAvg, provAvg, calcMode);
    const prev = prevMap.get(r.investor_id);
    return {
      ...m,
      prev_period_rate: prev ? prev.prev_rate : null,
      rate_change_vs_prev:
        prev && prev.prev_rate !== null && m.rate !== null
          ? Number((m.rate - prev.prev_rate).toFixed(2))
          : null,
    };
  });

  // Compute aggregate KPIs across ALL units (before search/onlyBelow filter, optionally scoped by group)
  const groupScoped = group === 'ALL' ? allComputed : allComputed.filter((r) => r.investor_group === group);
  const belowAll = groupScoped.filter((r) => r.is_below_national);
  const belowBoth = groupScoped.filter((r) => r.tier === 'BELOW_BOTH');
  const belowNatOnly = groupScoped.filter((r) => r.tier === 'BELOW_NATIONAL_ONLY');
  const aboveAll = groupScoped.filter((r) => !r.is_below_national);

  const sumDenomAll = groupScoped.reduce((acc, r) => acc + r.denominator, 0);
  const sumDisbAll = groupScoped.reduce((acc, r) => acc + r.disbursed_total, 0);
  const sumPlanOriginalAll = groupScoped.reduce((acc, r) => acc + r.plan_total, 0);
  const sumBelowDenom = belowAll.reduce((acc, r) => acc + r.denominator, 0);
  const sumBelowDisb = belowAll.reduce((acc, r) => acc + r.disbursed_total, 0);
  const sumBelowGap = belowAll.reduce((acc, r) => acc + r.gap_amount_national, 0);
  const sumBelowRemaining = belowAll.reduce((acc, r) => acc + r.remaining_unspent, 0);

  const kpis = {
    total_investors: groupScoped.length,
    below_national_count: belowAll.length,
    below_national_pct: groupScoped.length > 0 ? Number(((belowAll.length / groupScoped.length) * 100).toFixed(1)) : 0,
    below_both_count: belowBoth.length,
    below_national_only_count: belowNatOnly.length,
    above_national_count: aboveAll.length,
    below_provincial_count: belowAll.filter((r) => r.investor_group === 'PROVINCIAL').length,
    below_commune_count: belowAll.filter((r) => r.investor_group === 'COMMUNE').length,
    total_plan_original: Number(sumPlanOriginalAll.toFixed(2)),
    total_denominator: Number(sumDenomAll.toFixed(2)),
    total_disbursed: Number(sumDisbAll.toFixed(2)),
    overall_rate: sumDenomAll > 0 ? Number(((sumDisbAll / sumDenomAll) * 100).toFixed(2)) : 0,
    below_group_plan: Number(sumBelowDenom.toFixed(2)),
    below_group_disbursed: Number(sumBelowDisb.toFixed(2)),
    below_group_remaining: Number(sumBelowRemaining.toFixed(2)),
    below_group_gap_to_national: Number(sumBelowGap.toFixed(2)),
  };

  // Apply onlyBelow & search filters
  let filtered = onlyBelow ? belowAll : groupScoped;
  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    const qNorm = normalizeInvestorKey(q);
    filtered = filtered.filter(
      (r) =>
        r.canonical_name.toLowerCase().includes(q) ||
        r.short_name.toLowerCase().includes(q) ||
        normalizeInvestorKey(r.canonical_name).includes(qNorm) ||
        (r.note && r.note.toLowerCase().includes(q))
    );
  }

  // Sort
  const dir = sortDir === 'desc' ? -1 : 1;
  const sortableFields = {
    rate: (r) => r.rate ?? -1,
    delta_national: (r) => r.delta_national ?? -999,
    gap_amount_national: (r) => r.gap_amount_national ?? 0,
    denominator: (r) => r.denominator ?? 0,
    disbursed_total: (r) => r.disbursed_total ?? 0,
    remaining_unspent: (r) => r.remaining_unspent ?? 0,
    monthly_increase_amount: (r) => r.monthly_increase_amount ?? 0,
    score_total: (r) => r.score_total ?? -1,
    canonical_name: (r) => r.canonical_name,
  };
  const getter = sortableFields[sortBy] || sortableFields.rate;
  filtered.sort((a, b) => {
    const va = getter(a);
    const vb = getter(b);
    if (typeof va === 'string') return va.localeCompare(vb, 'vi') * dir;
    return (va - vb) * dir;
  });

  return {
    period,
    params: {
      nationalAvg: natAvg,
      provinceAvg: provAvg,
      calcMode,
      group,
      onlyBelow,
      search,
      sortBy,
      sortDir,
    },
    kpis,
    rows: filtered,
  };
}

export function getInvestorHistory(investorId) {
  const db = getDb();
  const investor = db.prepare('SELECT * FROM investors WHERE id = ?').get(investorId);
  if (!investor) throw new Error('Không tìm thấy chủ đầu tư.');

  const records = db
    .prepare(`
      SELECT
        p.id AS period_id,
        p.report_date,
        p.label AS period_label,
        p.report_number,
        b.national_avg_rate,
        b.province_avg_rate,
        d.*
      FROM disbursement_records d
      JOIN reporting_periods p ON p.id = d.period_id
      LEFT JOIN benchmark_configs b ON b.id = (
        SELECT id FROM benchmark_configs
        WHERE period_id = p.id AND is_official = 1
        ORDER BY updated_at DESC, id DESC
        LIMIT 1
      )
      WHERE d.investor_id = ?
      ORDER BY p.report_date ASC
    `)
    .all(investorId)
    .map((r) => computeMetrics(r, r.national_avg_rate ?? 83.5, r.province_avg_rate ?? 70.2, 'adjusted'));

  const carryover = db
    .prepare(`
      SELECT c.*, p.report_date, p.label AS period_label
      FROM carryover_records c
      JOIN reporting_periods p ON p.id = c.period_id
      WHERE c.investor_id = ?
      ORDER BY p.report_date DESC
    `)
    .all(investorId);

  return { investor, records, carryover };
}

export function getFundSummaries(periodId) {
  const db = getDb();
  return db
    .prepare('SELECT * FROM fund_summaries WHERE period_id = ? ORDER BY sort_order ASC')
    .all(periodId);
}

export function getCarryoverRecords(periodId, { group = 'ALL', search = '' } = {}) {
  const db = getDb();
  let rows = db
    .prepare(`
      SELECT
        c.*,
        i.code AS investor_code,
        i.canonical_name,
        i.short_name,
        i.investor_group,
        i.admin_level
      FROM carryover_records c
      JOIN investors i ON i.id = c.investor_id
      WHERE c.period_id = ?
      ORDER BY i.investor_group DESC, c.id ASC
    `)
    .all(periodId)
    .map((r) => {
      const rateRaw = r.carryover_total > 0 ? (r.disbursed_total / r.carryover_total) * 100 : null;
      const denomAfterExp = r.carryover_total - r.expired_total;
      const rateAfterExp =
        r.carryover_total <= 0
          ? null
          : denomAfterExp <= 0
          ? 100
          : (r.disbursed_total / denomAfterExp) * 100;
      return {
        ...r,
        rate_raw: rateRaw !== null ? Number(rateRaw.toFixed(1)) : null,
        rate_after_expired: rateAfterExp !== null ? Number(rateAfterExp.toFixed(1)) : null,
      };
    });

  if (group !== 'ALL') {
    rows = rows.filter((r) => r.investor_group === group);
  }
  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    rows = rows.filter(
      (r) => r.canonical_name.toLowerCase().includes(q) || (r.note && r.note.toLowerCase().includes(q))
    );
  }

  return rows;
}

export function getAuditLogs(periodId) {
  const db = getDb();
  const logs = db
    .prepare('SELECT * FROM import_logs WHERE period_id = ? ORDER BY imported_at DESC, id DESC')
    .all(periodId);
  return logs.map((l) => ({
    ...l,
    validation_report: l.validation_report ? JSON.parse(l.validation_report) : [],
  }));
}

/**
 * Parse Vietnamese / international formatted numbers safely (e.g., "1.562.008", "83,5", "-", "#DIV/0!").
 */
export function parseNumberSafe(val) {
  if (val === null || val === undefined) return { value: 0, error: null };
  if (typeof val === 'number') {
    return Number.isFinite(val) ? { value: val, error: null } : { value: 0, error: 'Giá trị số không hợp lệ' };
  }
  const s = String(val).trim();
  if (!s || s === '-' || s === '—' || s === ',0' || s === '- ,0') return { value: 0, error: null };
  if (s.startsWith('#')) return { value: 0, error: `Lỗi công thức Excel (${s})` };

  // Handle Vietnamese number formatting: "1.234.567,89" or "1,234,567.89" or "1234.5"
  let cleaned = s.replace(/\s+/g, '').replace(/%$/, '');
  const hasDot = cleaned.includes('.');
  const hasComma = cleaned.includes(',');
  if (hasDot && hasComma) {
    // Whichever appears last is decimal separator
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (hasComma && !hasDot) {
    // If comma followed by 3 digits and multiple commas, thousands; else decimal
    const parts = cleaned.split(',');
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3 && parts[0].length <= 3 && Number(parts[0]) >= 1)) {
      // Ambiguous: treat as decimal if looks like Vietnamese rate/small number, thousands otherwise
      cleaned = parts.length > 2 ? cleaned.replace(/,/g, '') : cleaned.replace(',', '.');
    } else {
      cleaned = cleaned.replace(',', '.');
    }
  } else if (hasDot && !hasComma) {
    const parts = cleaned.split('.');
    // "1.562.008" or "89.220" -> Vietnamese thousands separator (3 digits after dot)
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3 && /^\d+$/.test(parts[0]))) {
      cleaned = cleaned.replace(/\./g, '');
    }
  }

  const num = Number(cleaned);
  if (!Number.isFinite(num)) {
    return { value: 0, error: `Không thể chuyển đổi số "${s}"` };
  }
  return { value: num, error: null };
}

/**
 * Parse TSV (pasted directly from Excel) or CSV text into validated disbursement rows.
 */
export function parseDelimitedImport(rawText) {
  const lines = String(rawText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);

  if (lines.length < 2) {
    throw new Error('Dữ liệu nhập cần có ít nhất 1 dòng tiêu đề và 1 dòng số liệu.');
  }

  // Detect delimiter: tab (from Excel copy-paste) or semicolon or comma
  const firstLine = lines[0];
  const delimiter = firstLine.includes('\t') ? '\t' : firstLine.includes(';') ? ';' : ',';

  function splitLine(line) {
    if (delimiter === '\t') return line.split('\t').map((c) => c.trim());
    const result = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        result.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    result.push(cur.trim());
    return result;
  }

  const headers = splitLine(lines[0]).map((h) => h.replace(/^\uFEFF/, '').trim().toLowerCase());

  // Map column index by flexible Vietnamese / English header names
  function findCol(patterns) {
    return headers.findIndex((h) => patterns.some((p) => h.includes(p)));
  }

  const colName = findCol(['chủ đầu tư', 'đầu mối', 'đơn vị', 'ten_don_vi', 'canonical_name', 'investor']);
  const colGroup = findCol(['khối', 'nhóm', 'group']);
  const colPlanTotal = findCol(['kh vốn giao', 'kế hoạch giao', 'plan_total', 'tổng kh']);
  const colLandUncollected = findCol(['không thu được', 'trừ tiền đất', 'land_uncollected']);
  const colAdjPlan = findCol(['kh điều chỉnh', 'sau khi trừ', 'adjusted_plan', 'kế hoạch vốn']);
  const colDisbTotal = findCol(['lũy kế giải ngân', 'giải ngân', 'disbursed_total', 'thực hiện']);
  const colDisbNstw = findCol(['giải ngân nstw', 'disbursed_nstw']);
  const colDisbNsdp = findCol(['giải ngân nsđp', 'disbursed_nsdp']);
  const colRegMonth = findCol(['đăng ký', 'registered']);
  const colIncMonth = findCol(['tăng thêm', 'increase']);
  const colObjExcl = findCol(['khách quan', 'oda', 'objective_excluded']);
  const colScore = findCol(['tổng điểm', 'score_total']);
  const colRating = findCol(['xếp loại', 'đánh giá', 'rating']);
  const colNote = findCol(['ghi chú', 'note']);

  if (colName === -1 || colDisbTotal === -1 || (colAdjPlan === -1 && colPlanTotal === -1)) {
    throw new Error(
      'Không nhận diện được các cột bắt buộc. Cần có ít nhất các cột: "Chủ đầu tư", "KH điều chỉnh" (hoặc "KH vốn giao"), và "Lũy kế giải ngân". Hãy tải file mẫu chuẩn để đối chiếu.'
    );
  }

  const db = getDb();
  const aliasRows = db.prepare('SELECT investor_id, normalized_key FROM investor_aliases').all();
  const normMap = new Map(aliasRows.map((a) => [a.normalized_key, a.investor_id]));
  const invById = new Map(
    db.prepare('SELECT id, canonical_name, investor_group FROM investors').all().map((i) => [i.id, i])
  );

  const parsedRows = [];
  const warnings = [];

  for (let i = 1; i < lines.length; i++) {
    const cells = splitLine(lines[i]);
    const rawName = (cells[colName] || '').trim();
    if (!rawName || /^tổng\s*số$/i.test(rawName) || /^khối\s+tỉnh$/i.test(rawName) || /^các\s+địa\s+phương$/i.test(rawName)) {
      continue;
    }

    const norm = normalizeInvestorKey(rawName);
    const matchedId = normMap.get(norm) || null;
    const matchedInv = matchedId ? invById.get(matchedId) : null;

    const pPlan = colPlanTotal >= 0 ? parseNumberSafe(cells[colPlanTotal]) : { value: 0, error: null };
    const pLand = colLandUncollected >= 0 ? parseNumberSafe(cells[colLandUncollected]) : { value: 0, error: null };
    const pAdj = colAdjPlan >= 0 ? parseNumberSafe(cells[colAdjPlan]) : { value: Math.max(0, pPlan.value - pLand.value), error: null };
    const pDisb = parseNumberSafe(cells[colDisbTotal]);
    const pNstw = colDisbNstw >= 0 ? parseNumberSafe(cells[colDisbNstw]) : { value: 0, error: null };
    const pNsdp = colDisbNsdp >= 0 ? parseNumberSafe(cells[colDisbNsdp]) : { value: 0, error: null };
    const pReg = colRegMonth >= 0 ? parseNumberSafe(cells[colRegMonth]) : { value: 0, error: null };
    const pInc = colIncMonth >= 0 ? parseNumberSafe(cells[colIncMonth]) : { value: 0, error: null };
    const pObj = colObjExcl >= 0 ? parseNumberSafe(cells[colObjExcl]) : { value: 0, error: null };
    const pScore = colScore >= 0 && cells[colScore] ? parseNumberSafe(cells[colScore]) : { value: null, error: null };

    const planTotal = colPlanTotal >= 0 ? pPlan.value : pAdj.value + pLand.value;
    const adjPlan = colAdjPlan >= 0 && pAdj.value > 0 ? pAdj.value : Math.max(0, planTotal - pLand.value);

    const rowErrors = [pPlan.error, pLand.error, pAdj.error, pDisb.error].filter(Boolean);
    if (rowErrors.length > 0) {
      warnings.push({
        severity: 'error',
        target: `Dòng ${i + 1} (${rawName})`,
        message: rowErrors.join('; '),
      });
    }
    if (!matchedId) {
      warnings.push({
        severity: 'info',
        target: `Dòng ${i + 1} (${rawName})`,
        message: 'Chủ đầu tư mới chưa có trong danh mục chuẩn — sẽ tự động tạo mã khi lưu.',
      });
    }
    if (adjPlan > 0 && pDisb.value / adjPlan > 1.005) {
      warnings.push({
        severity: 'warning',
        target: `Dòng ${i + 1} (${rawName})`,
        message: `Tỷ lệ giải ngân vượt 100% (${((pDisb.value / adjPlan) * 100).toFixed(1)}%). Cần rà soát lại kế hoạch vốn.`,
      });
    }

    const rawGroup = colGroup >= 0 ? (cells[colGroup] || '').toLowerCase() : '';
    const inferredGroup = matchedInv
      ? matchedInv.investor_group
      : rawGroup.includes('tỉnh') || rawGroup.includes('provincial') || /^(sở|ban|bql|bộ chỉ huy|công an|trung tâm)/i.test(rawName)
      ? 'PROVINCIAL'
      : 'COMMUNE';

    parsedRows.push({
      line_number: i + 1,
      raw_name: rawName,
      matched_investor_id: matchedId,
      canonical_name: matchedInv ? matchedInv.canonical_name : rawName,
      investor_group: inferredGroup,
      plan_total: planTotal,
      land_uncollected_deduction: pLand.value,
      adjusted_plan_total: adjPlan,
      disbursed_total: pDisb.value,
      disbursed_nstw: pNstw.value,
      disbursed_nsdp: pNsdp.value,
      monthly_registered_amount: pReg.value,
      monthly_increase_amount: pInc.value,
      objective_excluded_amount: pObj.value,
      score_total: pScore.value,
      score_rating: colRating >= 0 ? (cells[colRating] || '').trim() : '',
      note: colNote >= 0 ? (cells[colNote] || '').trim() : '',
      rate: adjPlan > 0 ? Number(((pDisb.value / adjPlan) * 100).toFixed(2)) : null,
    });
  }

  return { parsedRows, warnings };
}

export function commitPeriodImport({
  reportDate,
  label,
  reportNumber,
  issuedDate,
  nationalAvgRate,
  provinceAvgRate,
  sourceFilename,
  rawText,
}) {
  if (!reportDate || !/^\d{4}-\d{2}-\d{2}$/.test(reportDate)) {
    throw new Error('Ngày chốt số liệu phải có định dạng YYYY-MM-DD (VD: 2026-12-31).');
  }
  const nat = Number(nationalAvgRate);
  const prov = Number(provinceAvgRate);
  if (!Number.isFinite(nat) || nat < 0 || nat > 100) {
    throw new Error('Tỷ lệ bình quân cả nước không hợp lệ (0 - 100%).');
  }
  if (!Number.isFinite(prov) || prov < 0 || prov > 100) {
    throw new Error('Tỷ lệ bình quân tỉnh không hợp lệ (0 - 100%).');
  }

  const { parsedRows, warnings } = parseDelimitedImport(rawText);
  if (parsedRows.length === 0) {
    throw new Error('Không tìm thấy dòng chủ đầu tư hợp lệ nào trong dữ liệu tải lên.');
  }

  const db = getDb();
  const fiscalYear = Number(reportDate.slice(0, 4));
  const prevPeriod = db
    .prepare('SELECT report_date FROM reporting_periods WHERE report_date < ? ORDER BY report_date DESC LIMIT 1')
    .get(reportDate);

  db.exec('BEGIN TRANSACTION');
  try {
    let period = db.prepare('SELECT * FROM reporting_periods WHERE report_date = ?').get(reportDate);
    let periodId;
    if (period) {
      periodId = period.id;
      db.prepare(`
        UPDATE reporting_periods
        SET label = ?, report_number = ?, issued_date = ?, prev_report_date = ?
        WHERE id = ?
      `).run(
        label || period.label,
        reportNumber || period.report_number,
        issuedDate || period.issued_date,
        prevPeriod ? prevPeriod.report_date : period.prev_report_date,
        periodId
      );
      db.prepare('DELETE FROM disbursement_records WHERE period_id = ?').run(periodId);
    } else {
      const res = db
        .prepare(`
          INSERT INTO reporting_periods (fiscal_year, report_date, prev_report_date, label, report_number, issued_date, status)
          VALUES (?, ?, ?, ?, ?, ?, 'PUBLISHED')
        `)
        .run(
          fiscalYear,
          reportDate,
          prevPeriod ? prevPeriod.report_date : null,
          label || `Kỳ lũy kế đến ${reportDate.split('-').reverse().join('/')}`,
          reportNumber || 'Nhập dữ liệu mới',
          issuedDate || reportDate
        );
      periodId = Number(res.lastInsertRowid);
    }

    // Update official benchmark
    db.prepare('UPDATE benchmark_configs SET is_official = 0 WHERE period_id = ?').run(periodId);
    db.prepare(`
      INSERT INTO benchmark_configs (period_id, national_avg_rate, province_avg_rate, source_note, is_official, updated_by)
      VALUES (?, ?, ?, ?, 1, 'Nhập liệu định kỳ')
    `).run(periodId, nat, prov, `Thiết lập khi nhập kỳ ${reportDate}`);

    const insertInv = db.prepare(`
      INSERT INTO investors (code, canonical_name, short_name, investor_group, admin_level)
      VALUES (?, ?, ?, ?, ?)
    `);
    const insertAlias = db.prepare(`
      INSERT OR IGNORE INTO investor_aliases (investor_id, alias_name, normalized_key)
      VALUES (?, ?, ?)
    `);
    const upsertDisb = db.prepare(`
      INSERT INTO disbursement_records (
        period_id, investor_id, rank_in_report,
        plan_total, land_uncollected_deduction, adjusted_plan_total,
        disbursed_total, disbursed_nstw, disbursed_nsdp,
        monthly_registered_amount, monthly_increase_amount, objective_excluded_amount,
        score_total, score_rating, note
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(period_id, investor_id) DO UPDATE SET
        plan_total = excluded.plan_total,
        land_uncollected_deduction = excluded.land_uncollected_deduction,
        adjusted_plan_total = excluded.adjusted_plan_total,
        disbursed_total = excluded.disbursed_total,
        disbursed_nstw = excluded.disbursed_nstw,
        disbursed_nsdp = excluded.disbursed_nsdp,
        monthly_registered_amount = excluded.monthly_registered_amount,
        monthly_increase_amount = excluded.monthly_increase_amount,
        objective_excluded_amount = excluded.objective_excluded_amount,
        score_total = excluded.score_total,
        score_rating = excluded.score_rating,
        note = excluded.note
    `);

    let nextIdx = db.prepare('SELECT COUNT(*) as c FROM investors').get().c + 1;

    parsedRows.forEach((row, idx) => {
      let invId = row.matched_investor_id;
      if (!invId) {
        const norm = normalizeInvestorKey(row.raw_name);
        const existing = db.prepare('SELECT investor_id FROM investor_aliases WHERE normalized_key = ?').get(norm);
        if (existing) {
          invId = existing.investor_id;
        } else {
          const prefix = row.investor_group === 'PROVINCIAL' ? 'TINH' : 'XA';
          const adminLevel = row.investor_group === 'PROVINCIAL' ? 'SO_BAN_NGANH' : 'XA';
          const shortName = row.raw_name.replace(/^UBND\s+/i, '');
          const code = slugCode(prefix, row.raw_name, nextIdx++);
          invId = Number(insertInv.run(code, row.raw_name, shortName, row.investor_group, adminLevel).lastInsertRowid);
          insertAlias.run(invId, row.raw_name, norm);
        }
      }

      upsertDisb.run(
        periodId,
        invId,
        idx + 1,
        row.plan_total,
        row.land_uncollected_deduction,
        row.adjusted_plan_total,
        row.disbursed_total,
        row.disbursed_nstw,
        row.disbursed_nsdp,
        row.monthly_registered_amount,
        row.monthly_increase_amount,
        row.objective_excluded_amount,
        row.score_total,
        row.score_rating,
        row.note
      );
    });

    db.prepare(`
      INSERT INTO import_logs (period_id, source_filename, rows_imported, warnings_count, validation_report)
      VALUES (?, ?, ?, ?, ?)
    `).run(periodId, sourceFilename || 'paste-from-excel.tsv', parsedRows.length, warnings.length, JSON.stringify(warnings));

    db.exec('COMMIT');
    return {
      period: getPeriodById(periodId),
      rowsImported: parsedRows.length,
      warnings,
    };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
