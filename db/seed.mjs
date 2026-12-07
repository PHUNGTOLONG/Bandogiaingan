import { resetDb, DB_PATH } from './database.mjs';
import { normalizeInvestorKey, slugCode } from './normalize.mjs';
import { APPENDIX_1_ROWS } from './seed-data/appendix1.mjs';
import { APPENDIX_2_3_ROWS } from './seed-data/appendix2_3.mjs';
import { APPENDIX_4_ROWS } from './seed-data/appendix4.mjs';

export function seedDatabase() {
  const db = resetDb();

  const insertInvestor = db.prepare(`
    INSERT INTO investors (code, canonical_name, short_name, investor_group, admin_level, gis_code)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const insertAlias = db.prepare(`
    INSERT OR IGNORE INTO investor_aliases (investor_id, alias_name, normalized_key)
    VALUES (?, ?, ?)
  `);

  const normToId = new Map();
  let provCount = 0;
  let commCount = 0;

  function ensureInvestor(name, group, adminLevel) {
    const norm = normalizeInvestorKey(name);
    if (normToId.has(norm)) {
      const existingId = normToId.get(norm);
      insertAlias.run(existingId, name, norm);
      return existingId;
    }

    const idx = group === 'PROVINCIAL' ? ++provCount : ++commCount;
    const prefix = group === 'PROVINCIAL' ? 'TINH' : 'XA';
    const code = slugCode(prefix, name, idx);
    const shortName = name
      .replace(/^UBND\s+/i, '')
      .replace(/^Ban Quản lý Khu kinh tế Dung Quất và các Khu công nghiệp Quảng Ngãi$/i, 'BQL KKT Dung Quất & các KCN')
      .replace(/^BQLDA ĐTXD các công trình Dân dụng và Công nghiệp tỉnh$/i, 'BQLDA Dân dụng & CN tỉnh')
      .replace(/^BQLDA ĐTXD các công trình Giao thông tỉnh$/i, 'BQLDA Giao thông tỉnh');
    const gisCode = group === 'COMMUNE' ? `QN_${String(idx).padStart(3, '0')}` : null;

    const res = insertInvestor.run(code, name, shortName, group, adminLevel, gisCode);
    const id = Number(res.lastInsertRowid);
    normToId.set(norm, id);

    // register canonical name + stripped variants as aliases
    insertAlias.run(id, name, norm);
    if (shortName !== name) {
      insertAlias.run(id, shortName, normalizeInvestorKey(shortName));
    }
    return id;
  }

  // Register special alias equivalences between Phụ lục 2/3 and Phụ lục 4
  db.exec('BEGIN TRANSACTION');
  try {
    // 1. Create reporting periods
    const insertPeriod = db.prepare(`
      INSERT INTO reporting_periods (fiscal_year, report_date, prev_report_date, label, report_number, issued_date, issuing_agency, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'PUBLISHED')
    `);

    const pOct = Number(
      insertPeriod.run(
        2026,
        '2026-10-31',
        null,
        'Kỳ lũy kế đến 31/10/2026',
        '905/BC-STC (cột đối chiếu 31/10)',
        '2026-12-04',
        'Sở Tài chính tỉnh Quảng Ngãi'
      ).lastInsertRowid
    );

    const pNov = Number(
      insertPeriod.run(
        2026,
        '2026-11-30',
        '2026-10-31',
        'Kỳ lũy kế đến 30/11/2026',
        '905/BC-STC',
        '2026-12-04',
        'Sở Tài chính tỉnh Quảng Ngãi'
      ).lastInsertRowid
    );

    // 2. Official benchmark configs per period
    const insertBenchmark = db.prepare(`
      INSERT INTO benchmark_configs (period_id, national_avg_rate, province_avg_rate, source_note, is_official, updated_by)
      VALUES (?, ?, ?, ?, 1, ?)
    `);

    insertBenchmark.run(
      pOct,
      68.0,
      56.7,
      'Mốc tham chiếu kỳ 31/10/2026 (bình quân tỉnh 4.423.241 / 7.799.870 = 56,7%; người dùng có thể cập nhật lại mốc cả nước kỳ 31/10)',
      'Hệ thống khởi tạo'
    );

    insertBenchmark.run(
      pNov,
      83.5,
      70.2,
      'Mốc chính thức theo Phụ lục 2 & 3 Báo cáo số 905/BC-STC ngày 04/12/2026 của Sở Tài chính tỉnh Quảng Ngãi',
      'Sở Tài chính (BC 905)'
    );

    // 3. Seed Investors & Disbursement Records (Phụ lục 2 & 3)
    const insertDisb = db.prepare(`
      INSERT INTO disbursement_records (
        period_id, investor_id, rank_in_report,
        plan_total, plan_nstw, plan_nsdp, plan_nsdp_xdcb, plan_nsdp_land, plan_nsdp_lottery,
        land_actual_collected, land_uncollected_deduction,
        adjusted_plan_total, adjusted_plan_nstw, adjusted_plan_nsdp,
        prev_disbursed_total, disbursed_total, disbursed_nstw, disbursed_nsdp,
        monthly_registered_amount, monthly_increase_amount, objective_excluded_amount,
        score_2_1, score_2_2, score_2_3, score_total, score_rating, note
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const row of APPENDIX_2_3_ROWS) {
      const [
        rank, name, group, adminLevel,
        planTotal, planNstw, planNsdp, xdcb, land, lottery,
        landCollected, landUncollected, adjTotal, adjNstw, adjNsdp,
        prev3110, disb3011, disbNstw, disbNsdp, regNov, incNov,
        scoreTotal, score21, score22, score23, rating, objectiveExcluded, note
      ] = row;

      const investorId = ensureInvestor(name, group, adminLevel);

      // Register known spelling/abbreviation aliases
      if (name === 'BQLDA đầu tư Tây Quảng Ngãi') {
        insertAlias.run(investorId, 'Ban QLDA ĐT Tây Quảng Ngãi', normalizeInvestorKey('Ban QLDA ĐT Tây Quảng Ngãi'));
      }
      if (name === 'UBND xã Đăk Tờ Kan') {
        insertAlias.run(investorId, 'Xã Đắk Tờ Kan', normalizeInvestorKey('Xã Đắk Tờ Kan'));
      }

      // Period Nov 30, 2026 (full official data)
      insertDisb.run(
        pNov, investorId, rank,
        planTotal, planNstw, planNsdp, xdcb, land, lottery,
        landCollected, landUncollected,
        adjTotal, adjNstw, adjNsdp,
        prev3110, disb3011, disbNstw, disbNsdp,
        regNov, incNov, objectiveExcluded,
        score21, score22, score23, scoreTotal, rating, note
      );

      // Period Oct 31, 2026 (derived from official 31/10 column for multi-period tracking)
      insertDisb.run(
        pOct, investorId, null,
        planTotal, planNstw, planNsdp, xdcb, land, lottery,
        landCollected, landUncollected,
        adjTotal, adjNstw, adjNsdp,
        0, prev3110, 0, 0,
        0, 0, objectiveExcluded,
        null, null, null, null, null,
        note ? `[Đối chiếu kỳ 31/10] ${note}` : ''
      );
    }

    // 4. Seed Phụ lục 1 (Fund Summaries) for 30/11/2026
    const insertFund = db.prepare(`
      INSERT INTO fund_summaries (
        period_id, sort_order, item_code, parent_code, level, item_name,
        plan_pm, plan_hdnd, plan_after_5pct_saving, plan_actual_after_5pct,
        prev_disbursed, disbursed_total, rate_vs_pm, rate_vs_saving, rate_vs_actual,
        remaining_total, remaining_saving_land_shortfall, remaining_detailed
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    APPENDIX_1_ROWS.forEach((r, i) => {
      insertFund.run(
        pNov, i + 1, r.item_code, r.parent_code, r.level, r.item_name,
        r.plan_pm, r.plan_hdnd, r.plan_after_5pct_saving, r.plan_actual_after_5pct,
        r.prev_disbursed, r.disbursed_total, r.rate_vs_pm, r.rate_vs_saving, r.rate_vs_actual,
        r.remaining_total, r.remaining_saving_land_shortfall, r.remaining_detailed
      );
    });

    // 5. Seed Phụ lục 4 (Carryover 2025 -> 2026) for 30/11/2026
    const insertCarry = db.prepare(`
      INSERT INTO carryover_records (
        period_id, investor_id, carryover_total,
        sector_total, sector_nstw, sector_nsdp,
        mtqg_total, mtqg_nstw, mtqg_nsdp,
        disbursed_total, disbursed_nstw, disbursed_nsdp,
        expired_total, expired_returned, expired_unreturned,
        score_1_1, score_1_2, score_1_3, score_total, score_rating,
        note, has_source_error, source_error_detail
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const row of APPENDIX_4_ROWS) {
      const [
        name, group, adminLevel, total, secTotal, secNstw, secNsdp,
        mtqgTotal, mtqgNstw, mtqgNsdp, disbTotal, disbNstw, disbNsdp,
        expTotal, expReturned, expUnreturned,
        score11, score12, score13, scoreTotal, rating, note, hasErr, errDetail
      ] = row;

      // Map "Ban QLDA ĐT Tây Quảng Ngãi" to canonical investor
      let investorId = normToId.get(normalizeInvestorKey(name));
      if (!investorId && name === 'Ban QLDA ĐT Tây Quảng Ngãi') {
        investorId = normToId.get(normalizeInvestorKey('BQLDA đầu tư Tây Quảng Ngãi'));
      }
      if (!investorId) {
        investorId = ensureInvestor(name, group, adminLevel);
      } else {
        insertAlias.run(investorId, name, normalizeInvestorKey(name));
      }

      insertCarry.run(
        pNov, investorId, total,
        secTotal, secNstw, secNsdp,
        mtqgTotal, mtqgNstw, mtqgNsdp,
        disbTotal, disbNstw, disbNsdp,
        expTotal, expReturned, expUnreturned,
        score11, score12, score13, scoreTotal, rating,
        note, hasErr, errDetail
      );
    }

    // 6. Seed Audit / Validation Report for Báo cáo 905/BC-STC
    const validationIssues = [
      {
        severity: 'error',
        appendix: 'Phụ lục 4 (Trang 11)',
        target: 'Xã Sơn Tịnh (TT 37)',
        message: 'File gốc hiển thị lỗi công thức Excel #DIV/0! do tổng vốn kéo dài bằng 0. CSDL đã chuẩn hóa tỷ lệ thành N/A (null) để không làm lỗi tính toán.',
      },
      {
        severity: 'warning',
        appendix: 'Phụ lục 2 & 3 (Trang 4, 7)',
        target: 'Dòng TỔNG SỐ — Cột Lũy kế giải ngân đến 31/10/2026',
        message: 'Báo cáo gốc ghi 948.617 triệu đồng (bị thiếu cộng phần Khối tỉnh 3.446.902 triệu đồng). CSDL tự động tính lại tổng thực là 4.395.515 triệu đồng.',
      },
      {
        severity: 'warning',
        appendix: 'Phụ lục 2 (Trang 4)',
        target: 'Dòng TỔNG SỐ — Tỷ lệ giải ngân 74,6%',
        message: 'Dòng TỔNG SỐ gốc chia trên KH ban đầu (4.724.427 / 6.331.639 = 74,6%), trong khi từng đơn vị chia trên KH sau trừ tiền đất không thu được (tổng 6.115.878 → 77,25%). Hệ thống cho phép người dùng chọn cả 2 chế độ tính.',
      },
      {
        severity: 'warning',
        appendix: 'Phụ lục 4 (Trang 12)',
        target: 'Xã Dục Nông (TT 78)',
        message: 'Cột Tỷ lệ (%) gốc bị định dạng nhầm thành "1" thay vì 51%. CSDL tính lại tự động: 1.069 / 2.097 = 51,0%.',
      },
      {
        severity: 'warning',
        appendix: 'Phụ lục 2 & 4',
        target: 'UBND xã Đăk Tô, UBND xã Ia Tơi, Xã Sơn Thủy',
        message: 'Phát hiện tỷ lệ giải ngân thành phần vượt 100% (Đăk Tô 103,0% NSĐP; Ia Tơi 145,8% NSĐP; Sơn Thủy 110% sau trừ hết nhiệm vụ chi). Đã giữ nguyên số tiền gốc và gắn cờ cảnh báo kiểm tra.',
      },
      {
        severity: 'info',
        appendix: 'Phụ lục 2, 3, 4',
        target: 'Chuẩn hóa tên chủ đầu tư',
        message: 'Đã tự động hợp nhất các biến thể tên gọi (UBND xã vs Xã, BQLDA vs BQL dự án, Đăk Tờ Kan vs Đắk Tờ Kan) vào 113 mã chủ đầu tư chuẩn.',
      },
      {
        severity: 'info',
        appendix: 'Phụ lục 3 & 4 (Trang 7–12)',
        target: 'Tiêu đề cột chấm điểm',
        message: 'File gốc ghi "Chấm điểm giải ngân tháng 10" dù kỳ báo cáo là 30/11/2026 và đăng ký tháng 11. Hệ thống lưu gắn đúng kỳ 30/11/2026.',
      },
    ];

    db.prepare(`
      INSERT INTO import_logs (period_id, source_filename, rows_imported, warnings_count, validation_report)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      pNov,
      '905-BC-STC_04-12-2026_PhuLuc1-4.pdf',
      APPENDIX_1_ROWS.length + APPENDIX_2_3_ROWS.length + APPENDIX_4_ROWS.length,
      validationIssues.length,
      JSON.stringify(validationIssues)
    );

    db.exec('COMMIT');
    console.log(`Seeded SQLite database successfully at: ${DB_PATH}`);
    console.log(`- Investors: ${provCount} provincial + ${commCount} commune = ${provCount + commCount}`);
    console.log(`- Periods: 2 (2026-10-31, 2026-11-30)`);
    console.log(`- Phụ lục 1 rows: ${APPENDIX_1_ROWS.length}`);
    console.log(`- Phụ lục 2+3 rows: ${APPENDIX_2_3_ROWS.length} (x2 periods)`);
    console.log(`- Phụ lục 4 rows: ${APPENDIX_4_ROWS.length}`);
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

if (process.argv[1] && process.argv[1].endsWith('seed.mjs')) {
  seedDatabase();
}
