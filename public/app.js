// =========================================================================
// CSDL & Cổng Công Khai Giải Ngân Vốn Đầu Tư Công — Quảng Ngãi
// =========================================================================

const state = {
  periods: [],
  periodId: null,
  nationalAvg: 83.5,
  provinceAvg: 70.2,
  calcMode: 'adjusted',
  activeTab: 'disclosure',
  discGroup: 'ALL',
  discSearch: '',
  discSort: 'rate:asc',
  allGroup: 'ALL',
  allSearch: '',
  allSort: 'rate:desc',
  carryGroup: 'ALL',
  carrySearch: '',
  lastDisclosureData: null,
};

// Format helpers
const fmtInt = (n) => (n === null || n === undefined ? '-' : Math.round(Number(n)).toLocaleString('vi-VN'));
const fmtDec = (n, d = 1) =>
  n === null || n === undefined
    ? '-'
    : Number(n).toLocaleString('vi-VN', { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtDate = (iso) => (iso ? iso.split('-').reverse().join('/') : '-');
const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 3200);
}

async function apiGet(path) {
  const res = await fetch(path);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Lỗi tải dữ liệu');
  return data;
}

async function apiSend(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Lỗi gửi dữ liệu');
  return data;
}

// =========================================================================
// INITIALIZATION
// =========================================================================
async function init() {
  bindEvents();
  await loadPeriods();
  await refreshActiveViews();
}

async function loadPeriods(selectPeriodId = null) {
  const { periods } = await apiGet('/api/periods');
  state.periods = periods;

  const sel = document.getElementById('periodSelect');
  sel.innerHTML = periods
    .map(
      (p) =>
        `<option value="${p.id}">${esc(p.label)} (${fmtDate(p.report_date)} — ${esc(p.report_number || 'CSDL')})</option>`
    )
    .join('');

  const target =
    (selectPeriodId && periods.find((p) => p.id === Number(selectPeriodId))) || periods[0];

  if (target) {
    state.periodId = target.id;
    sel.value = String(target.id);
    applyPeriodBenchmarks(target);
  }
}

function applyPeriodBenchmarks(period) {
  state.nationalAvg = Number(period.official_national_avg ?? 83.5);
  state.provinceAvg = Number(period.official_province_avg ?? 70.2);

  document.getElementById('nationalAvgInput').value = state.nationalAvg;
  document.getElementById('nationalAvgSlider').value = state.nationalAvg;
  document.getElementById('provinceAvgInput').value = state.provinceAvg;
  document.getElementById('metaReportBadge').textContent = `BC ${period.report_number || 'CSDL'} • Chốt ${fmtDate(period.report_date)}`;
  document.getElementById('periodSubHint').textContent = period.benchmark_note || `Mốc lưu: BQ cả nước ${fmtDec(state.nationalAvg)}% | BQ tỉnh ${fmtDec(state.provinceAvg)}%`;
}

// =========================================================================
// DATA LOADING & RENDERING
// =========================================================================
async function refreshActiveViews() {
  await loadDisclosure();
  if (state.activeTab === 'all') await loadAllInvestors();
  if (state.activeTab === 'appendix1') await loadAppendix1();
  if (state.activeTab === 'appendix4') await loadAppendix4();
  if (state.activeTab === 'manage') await loadManageTab();
}

function buildDisclosureQuery(overrides = {}) {
  const [sortBy, sortDir] = (overrides.sort || state.discSort).split(':');
  const qs = new URLSearchParams({
    periodId: String(state.periodId),
    nationalAvg: String(state.nationalAvg),
    provinceAvg: String(state.provinceAvg),
    calcMode: state.calcMode,
    group: overrides.group ?? state.discGroup,
    onlyBelow: String(overrides.onlyBelow ?? true),
    search: overrides.search ?? state.discSearch,
    sortBy,
    sortDir,
  });
  return qs.toString();
}

async function loadDisclosure() {
  const data = await apiGet(`/api/disclosure?${buildDisclosureQuery({ onlyBelow: true })}`);
  state.lastDisclosureData = data;
  renderNoticeBanner(data);
  renderKpis(data);
  renderDisclosureChart(data);
  renderDisclosureTable(data);

  document.getElementById('tabDisclosureCount').textContent = String(data.kpis.below_national_count);
  document.getElementById('tabAllCount').textContent = String(data.kpis.total_investors);
}

function renderNoticeBanner(data) {
  const { period, params, kpis } = data;
  const modeNames = {
    adjusted: 'KH sau trừ tiền đất không thu được cấp xã',
    original: 'KH vốn giao ban đầu năm 2026',
    ex_objective: 'KH sau loại trừ yếu tố khách quan (ODA / dự án chuyển giao)',
  };

  document.getElementById('noticeHeadline').textContent =
    `Công khai ${kpis.below_national_count}/${kpis.total_investors} chủ đầu tư giải ngân thấp hơn bình quân cả nước (${fmtDec(params.nationalAvg)}%) tại ngày ${fmtDate(period.report_date)}`;

  document.getElementById('noticeSubline').textContent =
    `Gồm ${kpis.below_provincial_count} đơn vị Khối tỉnh và ${kpis.below_commune_count} đơn vị Địa phương (${kpis.below_both_count} đơn vị thấp hơn cả bình quân tỉnh ${fmtDec(params.provinceAvg)}%). Cơ sở tính: ${modeNames[params.calcMode]}.`;
}

function renderKpis(data) {
  const { kpis, params } = data;
  document.getElementById('kpiGrid').innerHTML = `
    <div class="kpi-card kpi-card-red">
      <div class="kpi-label">Chủ đầu tư dưới BQ cả nước (&lt; ${fmtDec(params.nationalAvg)}%)</div>
      <div class="kpi-value kpi-value-red">${kpis.below_national_count} <span style="font-size:15px;font-weight:600;color:#64748b">/ ${kpis.total_investors}</span></div>
      <div class="kpi-sub">Chiếm <strong>${fmtDec(kpis.below_national_pct)}%</strong> • ${kpis.below_provincial_count} Khối tỉnh, ${kpis.below_commune_count} Địa phương</div>
    </div>

    <div class="kpi-card kpi-card-amber">
      <div class="kpi-label">Phân tầng cảnh báo so với BQ tỉnh (${fmtDec(params.provinceAvg)}%)</div>
      <div class="kpi-value kpi-value-amber">${kpis.below_both_count} Đỏ <span style="font-size:15px;font-weight:600;color:#64748b">/ ${kpis.below_national_only_count} Cam</span></div>
      <div class="kpi-sub">${kpis.below_both_count} đơn vị dưới cả tỉnh &amp; cả nước • ${kpis.above_national_count} đơn vị đạt chuẩn</div>
    </div>

    <div class="kpi-card kpi-card-blue">
      <div class="kpi-label">Vốn cần giải ngân thêm để đạt BQ cả nước</div>
      <div class="kpi-value">${fmtInt(kpis.below_group_gap_to_national)} <span style="font-size:13px;font-weight:600;color:#64748b">tr.đ</span></div>
      <div class="kpi-sub">Tổng vốn chưa giải ngân của nhóm này: <strong>${fmtInt(kpis.below_group_remaining)}</strong> tr.đ</div>
    </div>

    <div class="kpi-card kpi-card-navy">
      <div class="kpi-label">Tiến độ giải ngân chung nhóm đang xem</div>
      <div class="kpi-value">${fmtDec(kpis.overall_rate)}%</div>
      <div class="kpi-sub">Giải ngân <strong>${fmtInt(kpis.total_disbursed)}</strong> / ${fmtInt(kpis.total_denominator)} tr.đ</div>
    </div>
  `;
}

function renderDisclosureChart(data) {
  const wrap = document.getElementById('disclosureChart');
  const { rows, params } = data;
  if (!rows.length) {
    wrap.innerHTML = `<div class="empty-state">Không có chủ đầu tư nào có tỷ lệ giải ngân thấp hơn <strong>${fmtDec(params.nationalAvg)}%</strong> với bộ lọc hiện tại.</div>`;
    return;
  }

  // Display up to 30 bars sorted ascending by rate for clarity
  const chartRows = [...rows].sort((a, b) => (a.rate ?? 0) - (b.rate ?? 0)).slice(0, 30);
  const rowH = 29;
  const padTop = 28;
  const padBottom = 28;
  const labelW = 245;
  const rightPad = 78;
  const plotW = 680;
  const svgW = labelW + plotW + rightPad;
  const svgH = padTop + chartRows.length * rowH + padBottom;

  const maxX = 100;
  const xOf = (pct) => labelW + (Math.max(0, Math.min(maxX, pct)) / maxX) * plotW;

  const gridTicks = [0, 20, 40, 60, 80, 100];
  const gridSvg = gridTicks
    .map((t) => {
      const x = xOf(t);
      return `
        <line x1="${x}" y1="${padTop - 4}" x2="${x}" y2="${svgH - padBottom}" stroke="#e2e8f0" stroke-width="1"/>
        <text x="${x}" y="${svgH - 8}" text-anchor="middle" font-size="11" fill="#64748b">${t}%</text>
      `;
    })
    .join('');

  const barsSvg = chartRows
    .map((r, i) => {
      const y = padTop + i * rowH;
      const pct = r.rate ?? 0;
      const barW = Math.max(2, (Math.min(100, pct) / 100) * plotW);
      const fill = r.tier === 'BELOW_BOTH' ? '#dc2626' : '#f59e0b';
      const shortLbl = r.short_name.length > 34 ? r.short_name.slice(0, 33) + '…' : r.short_name;
      const groupBadge = r.investor_group === 'PROVINCIAL' ? '● ' : '';
      return `
        <g class="chart-bar-row" data-investor-id="${r.investor_id}" style="cursor:pointer">
          <title>${esc(r.canonical_name)}: ${fmtDec(pct)}% (Chênh ${fmtDec(r.delta_national)}% vs BQ cả nước; Cần thêm ${fmtInt(r.gap_amount_national)} tr.đ)</title>
          <rect x="0" y="${y}" width="${svgW}" height="${rowH}" fill="transparent" />
          <text x="${labelW - 10}" y="${y + 18}" text-anchor="end" font-size="12" font-weight="${r.investor_group === 'PROVINCIAL' ? '700' : '500'}" fill="#1e293b">
            ${groupBadge}${esc(shortLbl)}
          </text>
          <rect x="${labelW}" y="${y + 5}" width="${plotW}" height="18" rx="4" fill="#f1f5f9"/>
          <rect x="${labelW}" y="${y + 5}" width="${barW}" height="18" rx="4" fill="${fill}"/>
          <text x="${labelW + barW + 7}" y="${y + 18}" font-size="11.5" font-weight="700" fill="${r.tier === 'BELOW_BOTH' ? '#991b1b' : '#92400e'}">
            ${fmtDec(pct)}%
          </text>
        </g>
      `;
    })
    .join('');

  const natX = xOf(params.nationalAvg);
  const provX = xOf(params.provinceAvg);

  wrap.innerHTML = `
    <svg viewBox="0 0 ${svgW} ${svgH}" width="100%" style="max-width:${svgW}px;display:block;">
      ${gridSvg}
      ${barsSvg}
      <!-- Province Average Reference Line -->
      <line x1="${provX}" y1="${padTop - 8}" x2="${provX}" y2="${svgH - padBottom}" stroke="#d97706" stroke-width="2" stroke-dasharray="4 3"/>
      <text x="${provX}" y="${padTop - 12}" text-anchor="middle" font-size="11" font-weight="700" fill="#b45309">BQ tỉnh ${fmtDec(params.provinceAvg)}%</text>
      <!-- National Average Reference Line -->
      <line x1="${natX}" y1="${padTop - 8}" x2="${natX}" y2="${svgH - padBottom}" stroke="#dc2626" stroke-width="2.2" stroke-dasharray="5 3"/>
      <rect x="${natX - 54}" y="2" width="108" height="17" rx="4" fill="#dc2626"/>
      <text x="${natX}" y="14" text-anchor="middle" font-size="10.5" font-weight="700" fill="#ffffff">BQ cả nước ${fmtDec(params.nationalAvg)}%</text>
    </svg>
    ${rows.length > 30 ? `<div class="control-hint" style="margin-top:8px">Đang hiển thị 30 chủ đầu tư có tỷ lệ thấp nhất trên biểu đồ (tổng cộng ${rows.length} đơn vị trong bảng bên dưới).</div>` : ''}
  `;

  wrap.querySelectorAll('.chart-bar-row').forEach((el) => {
    el.addEventListener('click', () => openInvestorDrawer(Number(el.dataset.investorId)));
  });
}

function renderDisclosureTable(data) {
  const { rows } = data;
  const tbody = document.getElementById('disclosureTbody');
  const tfoot = document.getElementById('disclosureTfoot');

  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="11" class="empty-state">Không có chủ đầu tư nào nằm dưới ngưỡng bình quân cả nước (${fmtDec(data.params.nationalAvg)}%).</td></tr>`;
    tfoot.innerHTML = '';
    return;
  }

  tbody.innerHTML = rows
    .map((r, idx) => {
      const rowCls = r.tier === 'BELOW_BOTH' ? 'row-below-both' : 'row-below-nat';
      const barColor = r.tier === 'BELOW_BOTH' ? '#dc2626' : '#f59e0b';
      const rateBadge = r.tier === 'BELOW_BOTH' ? 'pill-red' : 'pill-amber';
      const scoreBadge =
        r.score_rating === 'Giải ngân chưa tốt'
          ? 'pill-red'
          : r.score_rating === 'Giải ngân trung bình'
          ? 'pill-amber'
          : r.score_rating
          ? 'pill-green'
          : 'pill-muted';
      const exObjHint =
        r.rate_ex_objective !== null
          ? `<div class="investor-sub">Loại trừ khách quan: <strong>${fmtDec(r.rate_ex_objective)}%</strong></div>`
          : '';
      return `
        <tr class="clickable ${rowCls}" data-investor-id="${r.investor_id}">
          <td class="col-center">${idx + 1}</td>
          <td>
            <div class="investor-name-cell">${esc(r.canonical_name)}</div>
            ${exObjHint}
          </td>
          <td class="col-center">
            <span class="pill ${r.investor_group === 'PROVINCIAL' ? 'pill-prov' : 'pill-comm'}">
              ${r.investor_group === 'PROVINCIAL' ? 'Khối tỉnh' : 'Địa phương'}
            </span>
          </td>
          <td class="col-num">${fmtInt(r.denominator)}</td>
          <td class="col-num">${fmtInt(r.disbursed_total)}</td>
          <td class="col-num">
            <div class="rate-bar-wrap">
              <span class="pill ${rateBadge}">${fmtDec(r.rate)}%</span>
              <div class="rate-bar-track"><div class="rate-bar-fill" style="width:${Math.min(100, r.rate || 0)}%;background:${barColor}"></div></div>
            </div>
          </td>
          <td class="col-num delta-neg">${fmtDec(r.delta_national)}%</td>
          <td class="col-num"><strong>${fmtInt(r.gap_amount_national)}</strong></td>
          <td class="col-num">${r.monthly_increase_amount ? '+' + fmtInt(r.monthly_increase_amount) : '-'}</td>
          <td class="col-center">
            ${r.score_total !== null ? `<div><strong>${r.score_total} đ</strong></div><span class="pill ${scoreBadge}">${esc(r.score_rating || '-')}</span>` : '<span class="pill pill-muted">Chưa chấm</span>'}
          </td>
          <td class="note-cell">${esc(r.note || '—')}</td>
        </tr>
      `;
    })
    .join('');

  const sumDenom = rows.reduce((a, r) => a + r.denominator, 0);
  const sumDisb = rows.reduce((a, r) => a + r.disbursed_total, 0);
  const sumGap = rows.reduce((a, r) => a + r.gap_amount_national, 0);
  const sumInc = rows.reduce((a, r) => a + (r.monthly_increase_amount || 0), 0);
  const avgRate = sumDenom > 0 ? (sumDisb / sumDenom) * 100 : 0;

  tfoot.innerHTML = `
    <tr>
      <td class="col-center">∑</td>
      <td colspan="2">TỔNG NHÓM CÔNG KHAI (${rows.length} chủ đầu tư)</td>
      <td class="col-num">${fmtInt(sumDenom)}</td>
      <td class="col-num">${fmtInt(sumDisb)}</td>
      <td class="col-num">${fmtDec(avgRate)}%</td>
      <td class="col-num delta-neg">${fmtDec(avgRate - data.params.nationalAvg)}%</td>
      <td class="col-num">${fmtInt(sumGap)}</td>
      <td class="col-num">+${fmtInt(sumInc)}</td>
      <td colspan="2"></td>
    </tr>
  `;

  tbody.querySelectorAll('tr.clickable').forEach((tr) => {
    tr.addEventListener('click', () => openInvestorDrawer(Number(tr.dataset.investorId)));
  });
}

// =========================================================================
// TAB 2: ALL INVESTORS
// =========================================================================
async function loadAllInvestors() {
  const qs = buildDisclosureQuery({
    onlyBelow: false,
    group: state.allGroup,
    search: state.allSearch,
    sort: state.allSort,
  });
  const data = await apiGet(`/api/disclosure?${qs}`);
  const tbody = document.getElementById('allTbody');

  tbody.innerHTML = data.rows
    .map((r, idx) => {
      const cmpPill =
        r.tier === 'BELOW_BOTH'
          ? '<span class="pill pill-red">Thấp hơn cả tỉnh</span>'
          : r.tier === 'BELOW_NATIONAL_ONLY'
          ? '<span class="pill pill-amber">Thấp hơn cả nước</span>'
          : '<span class="pill pill-green">Đạt / Vượt</span>';
      const scoreBadge =
        r.score_rating === 'Giải ngân chưa tốt'
          ? 'pill-red'
          : r.score_rating === 'Giải ngân trung bình'
          ? 'pill-amber'
          : r.score_rating
          ? 'pill-green'
          : 'pill-muted';
      return `
        <tr class="clickable" data-investor-id="${r.investor_id}">
          <td class="col-center">${idx + 1}</td>
          <td class="investor-name-cell">${esc(r.canonical_name)}</td>
          <td class="col-center"><span class="pill ${r.investor_group === 'PROVINCIAL' ? 'pill-prov' : 'pill-comm'}">${r.investor_group === 'PROVINCIAL' ? 'Tỉnh' : 'Xã'}</span></td>
          <td class="col-num">${fmtInt(r.plan_total)}</td>
          <td class="col-num">${r.land_uncollected_deduction ? fmtInt(r.land_uncollected_deduction) : '-'}</td>
          <td class="col-num"><strong>${fmtInt(r.denominator)}</strong></td>
          <td class="col-num">${fmtInt(r.prev_disbursed_total)}</td>
          <td class="col-num"><strong>${fmtInt(r.disbursed_total)}</strong></td>
          <td class="col-num"><strong>${fmtDec(r.rate)}%</strong></td>
          <td class="col-center">${cmpPill}</td>
          <td class="col-num">${r.monthly_registered_amount ? fmtInt(r.monthly_registered_amount) : '-'}</td>
          <td class="col-num">${r.monthly_increase_amount ? fmtInt(r.monthly_increase_amount) : '-'}</td>
          <td class="col-center">
            ${r.score_total !== null ? `<strong>${r.score_total}</strong> <span class="pill ${scoreBadge}">${esc(r.score_rating || '')}</span>` : '—'}
          </td>
        </tr>
      `;
    })
    .join('');

  tbody.querySelectorAll('tr.clickable').forEach((tr) => {
    tr.addEventListener('click', () => openInvestorDrawer(Number(tr.dataset.investorId)));
  });
}

// =========================================================================
// TAB 3: APPENDIX 1 (FUND SUMMARIES)
// =========================================================================
async function loadAppendix1() {
  const { rows } = await apiGet(`/api/periods/${state.periodId}/fund-summaries`);
  const tbody = document.getElementById('appendix1Tbody');
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="10" class="empty-state">Kỳ báo cáo này chưa có dữ liệu Phụ lục 1 (Tổng hợp theo nguồn vốn). Hãy chọn kỳ 30/11/2026 để xem đầy đủ.</td></tr>`;
    return;
  }
  tbody.innerHTML = rows
    .map(
      (r) => `
      <tr class="level-${r.level}">
        <td>${esc(r.item_name)}</td>
        <td class="col-num">${fmtInt(r.plan_pm)}</td>
        <td class="col-num">${fmtInt(r.plan_hdnd)}</td>
        <td class="col-num">${fmtInt(r.plan_after_5pct_saving)}</td>
        <td class="col-num">${fmtInt(r.plan_actual_after_5pct)}</td>
        <td class="col-num">${fmtInt(r.prev_disbursed)}</td>
        <td class="col-num"><strong>${fmtInt(r.disbursed_total)}</strong></td>
        <td class="col-num">${r.rate_vs_pm !== null ? fmtDec(r.rate_vs_pm) + '%' : '-'}</td>
        <td class="col-num">${r.rate_vs_saving !== null ? fmtDec(r.rate_vs_saving) + '%' : '-'}</td>
        <td class="col-num">${fmtInt(r.remaining_total)}</td>
      </tr>
    `
    )
    .join('');
}

// =========================================================================
// TAB 4: APPENDIX 4 (CARRYOVER)
// =========================================================================
async function loadAppendix4() {
  const qs = new URLSearchParams({ group: state.carryGroup, search: state.carrySearch });
  const { rows } = await apiGet(`/api/periods/${state.periodId}/carryover?${qs.toString()}`);
  const tbody = document.getElementById('appendix4Tbody');
  if (!rows.length) {
    tbody.innerHTML = `<tr><td colspan="12" class="empty-state">Kỳ báo cáo này chưa có dữ liệu Phụ lục 4 (Vốn kéo dài 2025 → 2026). Hãy chọn kỳ 30/11/2026.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows
    .map((r, idx) => {
      const scoreBadge =
        r.score_rating === 'Giải ngân chưa tốt'
          ? 'pill-red'
          : r.score_rating === 'Giải ngân trung bình'
          ? 'pill-amber'
          : r.score_rating
          ? 'pill-green'
          : 'pill-muted';
      const errBadge = r.has_source_error
        ? `<div class="pill pill-amber" style="margin-top:4px">⚠ ${esc(r.source_error_detail)}</div>`
        : '';
      return `
        <tr>
          <td class="col-center">${idx + 1}</td>
          <td class="investor-name-cell">${esc(r.canonical_name)}</td>
          <td class="col-center"><span class="pill ${r.investor_group === 'PROVINCIAL' ? 'pill-prov' : 'pill-comm'}">${r.investor_group === 'PROVINCIAL' ? 'Tỉnh' : 'Xã'}</span></td>
          <td class="col-num"><strong>${fmtInt(r.carryover_total)}</strong></td>
          <td class="col-num">${r.sector_total ? fmtInt(r.sector_total) : '-'}</td>
          <td class="col-num">${r.mtqg_total ? fmtInt(r.mtqg_total) : '-'}</td>
          <td class="col-num"><strong>${fmtInt(r.disbursed_total)}</strong></td>
          <td class="col-num">${r.rate_raw !== null ? fmtDec(r.rate_raw) + '%' : '<span class="pill pill-muted">N/A</span>'}</td>
          <td class="col-num">${r.expired_total ? fmtDec(r.expired_total) : '-'}</td>
          <td class="col-num">${r.rate_after_expired !== null ? fmtDec(r.rate_after_expired) + '%' : '<span class="pill pill-muted">N/A</span>'}</td>
          <td class="col-center">${r.score_total !== null ? `<strong>${r.score_total}</strong> <span class="pill ${scoreBadge}">${esc(r.score_rating)}</span>` : '—'}</td>
          <td class="note-cell">${esc(r.note || '')}${errBadge}</td>
        </tr>
      `;
    })
    .join('');
}

// =========================================================================
// TAB 5: MANAGE PERIODS, BENCHMARK HISTORY & AUDIT LOGS
// =========================================================================
async function loadManageTab() {
  const [benchRes, auditRes] = await Promise.all([
    apiGet(`/api/periods/${state.periodId}/benchmarks`),
    apiGet(`/api/periods/${state.periodId}/audit-logs`),
  ]);

  const benchBox = document.getElementById('benchmarkHistoryBox');
  benchBox.innerHTML = benchRes.history.length
    ? benchRes.history
        .map(
          (b) => `
        <div class="log-item ${b.is_official ? 'log-info' : ''}">
          <div class="log-title">
            BQ cả nước: ${fmtDec(b.national_avg_rate)}% • BQ tỉnh: ${fmtDec(b.province_avg_rate)}%
            ${b.is_official ? '<span class="pill pill-green" style="margin-left:6px">Đang áp dụng</span>' : ''}
          </div>
          <div>${esc(b.source_note || '')}</div>
          <div class="investor-sub" style="margin-top:4px">${esc(b.updated_by || '')} • ${esc(b.updated_at)}</div>
        </div>
      `
        )
        .join('')
    : '<div class="empty-state">Chưa có lịch sử cấu hình mốc.</div>';

  const auditBox = document.getElementById('auditLogBox');
  if (!auditRes.logs.length) {
    auditBox.innerHTML = '<div class="empty-state">Không có nhật ký kiểm toán cho kỳ này.</div>';
    return;
  }

  auditBox.innerHTML = auditRes.logs
    .map((log) => {
      const items = (log.validation_report || [])
        .map(
          (v) => `
          <div class="log-item log-${v.severity || 'info'}">
            <div class="log-title">${esc(v.appendix ? `[${v.appendix}] ` : '')}${esc(v.target || '')}</div>
            <div>${esc(v.message)}</div>
          </div>
        `
        )
        .join('');
      return `
        <div style="margin-bottom:8px">
          <div class="investor-sub" style="margin-bottom:6px"><strong>Nguồn:</strong> ${esc(log.source_filename)} (${log.rows_imported} dòng • ${log.warnings_count} mục ghi nhận)</div>
          ${items || '<div class="log-item">Không phát hiện cảnh báo lỗi dữ liệu.</div>'}
        </div>
      `;
    })
    .join('');
}

// =========================================================================
// INVESTOR MULTI-PERIOD DRAWER
// =========================================================================
async function openInvestorDrawer(investorId) {
  const overlay = document.getElementById('drawerOverlay');
  const drawer = document.getElementById('investorDrawer');
  overlay.classList.remove('hidden');
  drawer.classList.remove('hidden');

  document.getElementById('drawerTitle').textContent = 'Đang tải dữ liệu...';
  document.getElementById('drawerBody').innerHTML = '';

  const { investor, records, carryover } = await apiGet(`/api/investors/${investorId}/history`);
  document.getElementById('drawerGroup').textContent = `${investor.investor_group === 'PROVINCIAL' ? 'KHỐI TỈNH' : 'ĐỊA PHƯƠNG'} • MÃ: ${investor.code}`;
  document.getElementById('drawerTitle').textContent = investor.canonical_name;

  const latest = records[records.length - 1];
  const historyRows = records
    .map(
      (r) => `
      <tr>
        <td>${fmtDate(r.report_date)}</td>
        <td class="col-num">${fmtInt(r.adjusted_plan_total)}</td>
        <td class="col-num">${fmtInt(r.disbursed_total)}</td>
        <td class="col-num"><strong>${fmtDec(r.rate)}%</strong></td>
        <td class="col-num">${fmtDec(r.national_avg_rate)}%</td>
        <td class="col-center">
          <span class="pill ${r.is_below_national ? 'pill-red' : 'pill-green'}">
            ${r.is_below_national ? 'Dưới BQ' : 'Đạt BQ'}
          </span>
        </td>
      </tr>
    `
    )
    .join('');

  const carryHtml = carryover.length
    ? carryover
        .map(
          (c) => `
        <div class="log-item">
          <div class="log-title">Kỳ ${fmtDate(c.report_date)}: Tổng vốn kéo dài ${fmtInt(c.carryover_total)} tr.đ</div>
          <div>Đã giải ngân: <strong>${fmtInt(c.disbursed_total)} tr.đ</strong> • Hết nhiệm vụ chi: ${fmtDec(c.expired_total)} tr.đ • Xếp loại: ${esc(c.score_rating || '—')}</div>
          ${c.note ? `<div class="investor-sub" style="margin-top:3px">Ghi chú: ${esc(c.note)}</div>` : ''}
        </div>
      `
        )
        .join('')
    : '<div class="investor-sub">Không phát sinh vốn kéo dài năm 2025 chuyển sang.</div>';

  document.getElementById('drawerBody').innerHTML = `
    <div>
      <h4 class="drawer-section-title">Cơ cấu kế hoạch vốn kỳ gần nhất (${latest ? fmtDate(latest.report_date) : '-'})</h4>
      <div class="mini-stats">
        <div class="mini-stat">
          <div class="mini-stat-label">KH vốn giao ban đầu</div>
          <div class="mini-stat-val">${latest ? fmtInt(latest.plan_total) : '-'} tr.đ</div>
        </div>
        <div class="mini-stat">
          <div class="mini-stat-label">KH sau trừ vốn đất không thu</div>
          <div class="mini-stat-val">${latest ? fmtInt(latest.adjusted_plan_total) : '-'} tr.đ</div>
        </div>
        <div class="mini-stat">
          <div class="mini-stat-label">Lũy kế giải ngân / Tỷ lệ</div>
          <div class="mini-stat-val">${latest ? `${fmtInt(latest.disbursed_total)} tr.đ (${fmtDec(latest.rate)}%)` : '-'}</div>
        </div>
        <div class="mini-stat">
          <div class="mini-stat-label">Đăng ký tháng / Tăng thực tế</div>
          <div class="mini-stat-val">${latest ? `${fmtInt(latest.monthly_registered_amount)} / +${fmtInt(latest.monthly_increase_amount)}` : '-'}</div>
        </div>
      </div>
      ${
        latest && latest.note
          ? `<div class="log-item log-info" style="margin-top:10px"><div class="log-title">Giải trình yếu tố khách quan</div><div>${esc(latest.note)}</div></div>`
          : ''
      }
    </div>

    <div>
      <h4 class="drawer-section-title">Diễn biến giải ngân qua các thời điểm</h4>
      <table class="data-table">
        <thead>
          <tr>
            <th>Thời điểm</th>
            <th class="col-num">KH điều chỉnh</th>
            <th class="col-num">Giải ngân</th>
            <th class="col-num">Tỷ lệ</th>
            <th class="col-num">BQ cả nước</th>
            <th class="col-center">Kết quả</th>
          </tr>
        </thead>
        <tbody>${historyRows}</tbody>
      </table>
    </div>

    <div>
      <h4 class="drawer-section-title">Nguồn vốn kéo dài 2025 → 2026 (Phụ lục 4)</h4>
      ${carryHtml}
    </div>
  `;
}

function closeDrawer() {
  document.getElementById('drawerOverlay').classList.add('hidden');
  document.getElementById('investorDrawer').classList.add('hidden');
}

// =========================================================================
// EVENTS
// =========================================================================
function bindEvents() {
  // Period switcher
  document.getElementById('periodSelect').addEventListener('change', async (e) => {
    const id = Number(e.target.value);
    state.periodId = id;
    const p = state.periods.find((x) => x.id === id);
    if (p) applyPeriodBenchmarks(p);
    await refreshActiveViews();
  });

  // National avg input & slider live sync
  let debounceTimer = null;
  const triggerLiveReload = () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => refreshActiveViews(), 110);
  };

  const natInput = document.getElementById('nationalAvgInput');
  const natSlider = document.getElementById('nationalAvgSlider');

  natInput.addEventListener('input', () => {
    const v = Number(natInput.value);
    if (Number.isFinite(v) && v >= 0 && v <= 100) {
      state.nationalAvg = v;
      natSlider.value = String(v);
      triggerLiveReload();
    }
  });

  natSlider.addEventListener('input', () => {
    const v = Number(natSlider.value);
    state.nationalAvg = v;
    natInput.value = String(v);
    triggerLiveReload();
  });

  document.querySelectorAll('.preset-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      const v = Number(btn.dataset.rate);
      state.nationalAvg = v;
      natInput.value = String(v);
      natSlider.value = String(v);
      refreshActiveViews();
    });
  });

  document.getElementById('resetOfficialBtn').addEventListener('click', () => {
    const p = state.periods.find((x) => x.id === state.periodId);
    if (p) {
      applyPeriodBenchmarks(p);
      refreshActiveViews();
      showToast('Đã khôi phục tỷ lệ bình quân chính thức đã lưu của kỳ này.');
    }
  });

  document.getElementById('provinceAvgInput').addEventListener('input', (e) => {
    const v = Number(e.target.value);
    if (Number.isFinite(v) && v >= 0 && v <= 100) {
      state.provinceAvg = v;
      triggerLiveReload();
    }
  });

  document.getElementById('calcModeSelect').addEventListener('change', (e) => {
    state.calcMode = e.target.value;
    refreshActiveViews();
  });

  // Save user-entered benchmark permanently to SQLite for the selected period
  document.getElementById('saveBenchmarkBtn').addEventListener('click', async () => {
    try {
      const { period } = await apiSend('PUT', `/api/periods/${state.periodId}/benchmark`, {
        nationalAvgRate: state.nationalAvg,
        provinceAvgRate: state.provinceAvg,
        sourceNote: `Người dùng lưu mốc bình quân cả nước ${state.nationalAvg}% và tỉnh ${state.provinceAvg}%`,
        updatedBy: 'Cán bộ quản trị',
      });
      await loadPeriods(period.id);
      await refreshActiveViews();
      showToast(`Đã lưu mốc bình quân cả nước ${fmtDec(state.nationalAvg)}% cho kỳ ${fmtDate(period.report_date)}.`);
    } catch (err) {
      showToast('Lỗi: ' + err.message);
    }
  });

  // Tabs
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      state.activeTab = btn.dataset.tab;
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${state.activeTab}`));
      await refreshActiveViews();
    });
  });

  // Disclosure filters & exports
  document.getElementById('discSearch').addEventListener('input', (e) => {
    state.discSearch = e.target.value;
    triggerLiveReload();
  });
  document.getElementById('discGroup').addEventListener('change', (e) => {
    state.discGroup = e.target.value;
    loadDisclosure();
  });
  document.getElementById('discSort').addEventListener('change', (e) => {
    state.discSort = e.target.value;
    loadDisclosure();
  });

  document.getElementById('exportExcelBtn').addEventListener('click', () => {
    window.location.href = `/api/export/disclosure.xls?${buildDisclosureQuery({ onlyBelow: true })}`;
  });
  document.getElementById('exportCsvBtn').addEventListener('click', () => {
    window.location.href = `/api/export/disclosure.csv?${buildDisclosureQuery({ onlyBelow: true })}`;
  });
  document.getElementById('printNoticeBtn').addEventListener('click', () => window.print());

  // Tab 2 filters
  document.getElementById('allSearch').addEventListener('input', (e) => {
    state.allSearch = e.target.value;
    triggerLiveReload();
  });
  document.getElementById('allGroup').addEventListener('change', (e) => {
    state.allGroup = e.target.value;
    loadAllInvestors();
  });
  document.getElementById('allSort').addEventListener('change', (e) => {
    state.allSort = e.target.value;
    loadAllInvestors();
  });
  document.getElementById('exportAllExcelBtn').addEventListener('click', () => {
    const qs = buildDisclosureQuery({ onlyBelow: false, group: state.allGroup, search: state.allSearch, sort: state.allSort });
    window.location.href = `/api/export/disclosure.xls?${qs}`;
  });

  // Tab 4 filters
  document.getElementById('carrySearch').addEventListener('input', (e) => {
    state.carrySearch = e.target.value;
    triggerLiveReload();
  });
  document.getElementById('carryGroup').addEventListener('change', (e) => {
    state.carryGroup = e.target.value;
    loadAppendix4();
  });

  // Drawer close
  document.getElementById('closeDrawerBtn').addEventListener('click', closeDrawer);
  document.getElementById('drawerOverlay').addEventListener('click', closeDrawer);

  // Import file reader + preview + commit
  document.getElementById('impFileInput').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    document.getElementById('impRawText').value = text;
    showToast(`Đã nạp nội dung từ file "${file.name}". Nhấn "Kiểm tra & Xem trước" để đối chiếu.`);
  });

  document.getElementById('previewImportBtn').addEventListener('click', async () => {
    const box = document.getElementById('importPreviewBox');
    try {
      const rawText = document.getElementById('impRawText').value;
      const { parsedRows, warnings } = await apiSend('POST', '/api/import/preview', { rawText });
      box.classList.remove('hidden');
      const warnHtml = warnings.length
        ? warnings.map((w) => `<div class="log-item log-${w.severity}"><strong>${esc(w.target)}:</strong> ${esc(w.message)}</div>`).join('')
        : '<div class="log-item log-info">Không có cảnh báo lỗi dữ liệu — sẵn sàng lưu vào CSDL!</div>';
      const sampleHtml = parsedRows
        .slice(0, 8)
        .map(
          (r) => `
          <tr>
            <td>${esc(r.canonical_name)} ${r.matched_investor_id ? '<span class="pill pill-green">Khớp CSDL</span>' : '<span class="pill pill-amber">Mới</span>'}</td>
            <td class="col-num">${fmtInt(r.adjusted_plan_total)}</td>
            <td class="col-num">${fmtInt(r.disbursed_total)}</td>
            <td class="col-num"><strong>${r.rate !== null ? fmtDec(r.rate) + '%' : 'N/A'}</strong></td>
          </tr>
        `
        )
        .join('');

      box.innerHTML = `
        <div style="font-weight:700;margin-bottom:8px">Kết quả kiểm tra: Nhận diện ${parsedRows.length} chủ đầu tư • ${warnings.length} cảnh báo</div>
        <div style="display:flex;flex-direction:column;gap:6px;margin-bottom:10px">${warnHtml}</div>
        <table class="data-table">
          <thead><tr><th>Chủ đầu tư (hiển thị tối đa 8 dòng đầu)</th><th class="col-num">KH điều chỉnh</th><th class="col-num">Giải ngân</th><th class="col-num">Tỷ lệ</th></tr></thead>
          <tbody>${sampleHtml}</tbody>
        </table>
      `;
    } catch (err) {
      box.classList.remove('hidden');
      box.innerHTML = `<div class="log-item log-error"><strong>Lỗi kiểm tra dữ liệu:</strong> ${esc(err.message)}</div>`;
    }
  });

  document.getElementById('importForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const fileInput = document.getElementById('impFileInput');
      const result = await apiSend('POST', '/api/import/commit', {
        reportDate: document.getElementById('impDate').value,
        label: document.getElementById('impLabel').value,
        reportNumber: document.getElementById('impReportNo').value,
        nationalAvgRate: Number(document.getElementById('impNatAvg').value),
        provinceAvgRate: Number(document.getElementById('impProvAvg').value),
        sourceFilename: fileInput.files?.[0]?.name || 'excel-paste.tsv',
        rawText: document.getElementById('impRawText').value,
      });
      await loadPeriods(result.period.id);
      state.activeTab = 'disclosure';
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === 'disclosure'));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === 'tab-disclosure'));
      await refreshActiveViews();
      showToast(`Đã lưu thành công ${result.rowsImported} chủ đầu tư cho kỳ ${fmtDate(result.period.report_date)}!`);
    } catch (err) {
      showToast('Lỗi nhập dữ liệu: ' + err.message);
    }
  });
}

init().catch((err) => {
  console.error(err);
  showToast('Không thể khởi tạo ứng dụng: ' + err.message);
});
