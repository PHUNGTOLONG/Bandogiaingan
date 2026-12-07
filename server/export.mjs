function xmlEscape(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function csvEscape(val) {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Build a native Microsoft Excel SpreadsheetML (.xls) document with Vietnamese UTF-8 support,
 * styled headers, formatted numbers, and threshold metadata.
 */
export function buildDisclosureExcelXml(result) {
  const { period, params, kpis, rows } = result;
  const modeLabels = {
    adjusted: 'KH sau trừ tiền đất không thu được cấp xã (chuẩn Phụ lục 2)',
    original: 'KH vốn giao ban đầu năm 2026',
    ex_objective: 'KH sau loại trừ yếu tố khách quan (ODA / dự án chuyển giao)',
  };

  const title = params.onlyBelow
    ? `DANH SÁCH CÔNG KHAI CÁC CHỦ ĐẦU TƯ GIẢI NGÂN THẤP HƠN BÌNH QUÂN CẢ NƯỚC (${params.nationalAvg}%)`
    : `BẢNG TỔNG HỢP TÌNH HÌNH GIẢI NGÂN CÁC CHỦ ĐẦU TƯ (MỐC SO SÁNH CẢ NƯỚC ${params.nationalAvg}%)`;

  const subtitle = `Thời điểm chốt số liệu: ${period.report_date.split('-').reverse().join('/')} (${period.report_number || ''}) | Cơ sở tính: ${modeLabels[params.calcMode] || params.calcMode} | Bình quân tỉnh: ${params.provinceAvg}% | Đơn vị tính: Triệu đồng`;

  const headerCells = [
    'STT',
    'Chủ đầu tư',
    'Khối',
    'KH vốn tính tỷ lệ',
    'Lũy kế giải ngân',
    'Tỷ lệ giải ngân (%)',
    `Chênh lệch so với BQ cả nước (${params.nationalAvg}%)`,
    'Vốn cần giải ngân thêm để đạt BQ cả nước',
    'Còn lại chưa giải ngân',
    'Tăng thêm trong kỳ',
    'Tổng điểm',
    'Xếp loại',
    'Mức cảnh báo',
    'Ghi chú yếu tố khách quan',
  ];

  const tierLabel = {
    BELOW_BOTH: 'Thấp hơn cả tỉnh & cả nước',
    BELOW_NATIONAL_ONLY: 'Thấp hơn bình quân cả nước',
    ABOVE_NATIONAL: 'Đạt/Vượt bình quân cả nước',
  };

  const dataRowsXml = rows
    .map((r, idx) => {
      const styleId = r.tier === 'BELOW_BOTH' ? 'sRed' : r.tier === 'BELOW_NATIONAL_ONLY' ? 'sAmber' : 'sNormal';
      return `<Row>
        <Cell ss:StyleID="sCenter"><Data ss:Type="Number">${idx + 1}</Data></Cell>
        <Cell ss:StyleID="${styleId}"><Data ss:Type="String">${xmlEscape(r.canonical_name)}</Data></Cell>
        <Cell ss:StyleID="sCenter"><Data ss:Type="String">${r.investor_group === 'PROVINCIAL' ? 'Khối tỉnh' : 'Địa phương'}</Data></Cell>
        <Cell ss:StyleID="sNum"><Data ss:Type="Number">${r.denominator}</Data></Cell>
        <Cell ss:StyleID="sNum"><Data ss:Type="Number">${r.disbursed_total}</Data></Cell>
        <Cell ss:StyleID="${styleId}Num"><Data ss:Type="Number">${r.rate ?? 0}</Data></Cell>
        <Cell ss:StyleID="${styleId}Num"><Data ss:Type="Number">${r.delta_national ?? 0}</Data></Cell>
        <Cell ss:StyleID="sNum"><Data ss:Type="Number">${r.gap_amount_national}</Data></Cell>
        <Cell ss:StyleID="sNum"><Data ss:Type="Number">${r.remaining_unspent}</Data></Cell>
        <Cell ss:StyleID="sNum"><Data ss:Type="Number">${r.monthly_increase_amount || 0}</Data></Cell>
        <Cell ss:StyleID="sCenter"><Data ss:Type="${r.score_total !== null ? 'Number' : 'String'}">${r.score_total !== null ? r.score_total : '-'}</Data></Cell>
        <Cell ss:StyleID="sNormal"><Data ss:Type="String">${xmlEscape(r.score_rating || '-')}</Data></Cell>
        <Cell ss:StyleID="${styleId}"><Data ss:Type="String">${xmlEscape(tierLabel[r.tier] || r.tier)}</Data></Cell>
        <Cell ss:StyleID="sNormal"><Data ss:Type="String">${xmlEscape(r.note || '')}</Data></Cell>
      </Row>`;
    })
    .join('\n');

  const sumDenom = rows.reduce((a, r) => a + r.denominator, 0);
  const sumDisb = rows.reduce((a, r) => a + r.disbursed_total, 0);
  const sumGap = rows.reduce((a, r) => a + r.gap_amount_national, 0);
  const sumRem = rows.reduce((a, r) => a + r.remaining_unspent, 0);
  const sumInc = rows.reduce((a, r) => a + (r.monthly_increase_amount || 0), 0);
  const avgRate = sumDenom > 0 ? Number(((sumDisb / sumDenom) * 100).toFixed(2)) : 0;

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
  xmlns:o="urn:schemas-microsoft-com:office:office"
  xmlns:x="urn:schemas-microsoft-com:office:excel"
  xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="Default" ss:Name="Normal"><Font ss:FontName="Times New Roman" ss:Size="11"/></Style>
    <Style ss:ID="sTitle"><Font ss:FontName="Times New Roman" ss:Size="14" ss:Bold="1" ss:Color="#0F172A"/><Alignment ss:Horizontal="Center" ss:Vertical="Center"/></Style>
    <Style ss:ID="sSub"><Font ss:FontName="Times New Roman" ss:Size="10" ss:Italic="1" ss:Color="#475569"/><Alignment ss:Horizontal="Center" ss:Vertical="Center"/></Style>
    <Style ss:ID="sHead">
      <Font ss:FontName="Times New Roman" ss:Size="11" ss:Bold="1" ss:Color="#FFFFFF"/>
      <Interior ss:Color="#1E3A5F" ss:Pattern="Solid"/>
      <Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/>
      <Borders>
        <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1"/>
        <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1"/>
        <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1"/>
        <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1"/>
      </Borders>
    </Style>
    <Style ss:ID="sNormal"><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/></Borders></Style>
    <Style ss:ID="sCenter"><Alignment ss:Horizontal="Center"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/></Borders></Style>
    <Style ss:ID="sNum"><NumberFormat ss:Format="#,##0"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/></Borders></Style>
    <Style ss:ID="sNormalNum"><NumberFormat ss:Format="0.00"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/></Borders></Style>
    <Style ss:ID="sRed"><Font ss:FontName="Times New Roman" ss:Size="11" ss:Bold="1" ss:Color="#991B1B"/><Interior ss:Color="#FEE2E2" ss:Pattern="Solid"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/></Borders></Style>
    <Style ss:ID="sRedNum"><Font ss:FontName="Times New Roman" ss:Size="11" ss:Bold="1" ss:Color="#991B1B"/><Interior ss:Color="#FEE2E2" ss:Pattern="Solid"/><NumberFormat ss:Format="0.00"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/></Borders></Style>
    <Style ss:ID="sAmber"><Font ss:FontName="Times New Roman" ss:Size="11" ss:Color="#92400E"/><Interior ss:Color="#FEF3C7" ss:Pattern="Solid"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/></Borders></Style>
    <Style ss:ID="sAmberNum"><Font ss:FontName="Times New Roman" ss:Size="11" ss:Color="#92400E"/><Interior ss:Color="#FEF3C7" ss:Pattern="Solid"/><NumberFormat ss:Format="0.00"/><Borders><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/><Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/><Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CBD5E1"/></Borders></Style>
    <Style ss:ID="sTotal"><Font ss:FontName="Times New Roman" ss:Size="11" ss:Bold="1"/><Interior ss:Color="#E2E8F0" ss:Pattern="Solid"/><NumberFormat ss:Format="#,##0"/><Borders><Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="2"/><Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="2"/></Borders></Style>
  </Styles>
  <Worksheet ss:Name="CongKhaiGiaiNgan">
    <Table>
      <Column ss:Width="35"/>
      <Column ss:Width="250"/>
      <Column ss:Width="85"/>
      <Column ss:Width="105"/>
      <Column ss:Width="105"/>
      <Column ss:Width="90"/>
      <Column ss:Width="115"/>
      <Column ss:Width="135"/>
      <Column ss:Width="110"/>
      <Column ss:Width="95"/>
      <Column ss:Width="65"/>
      <Column ss:Width="120"/>
      <Column ss:Width="145"/>
      <Column ss:Width="280"/>
      <Row ss:Height="26"><Cell ss:MergeAcross="13" ss:StyleID="sTitle"><Data ss:Type="String">${xmlEscape(title)}</Data></Cell></Row>
      <Row ss:Height="20"><Cell ss:MergeAcross="13" ss:StyleID="sSub"><Data ss:Type="String">${xmlEscape(subtitle)}</Data></Cell></Row>
      <Row ss:Height="8"/>
      <Row ss:Height="34">
        ${headerCells.map((h) => `<Cell ss:StyleID="sHead"><Data ss:Type="String">${xmlEscape(h)}</Data></Cell>`).join('')}
      </Row>
      ${dataRowsXml}
      <Row ss:Height="22">
        <Cell ss:StyleID="sTotal"><Data ss:Type="String"></Data></Cell>
        <Cell ss:StyleID="sTotal"><Data ss:Type="String">TỔNG CỘNG DANH SÁCH (${rows.length} đơn vị / ${kpis.total_investors} toàn kỳ)</Data></Cell>
        <Cell ss:StyleID="sTotal"><Data ss:Type="String"></Data></Cell>
        <Cell ss:StyleID="sTotal"><Data ss:Type="Number">${Math.round(sumDenom)}</Data></Cell>
        <Cell ss:StyleID="sTotal"><Data ss:Type="Number">${Math.round(sumDisb)}</Data></Cell>
        <Cell ss:StyleID="sTotal"><Data ss:Type="Number">${avgRate}</Data></Cell>
        <Cell ss:StyleID="sTotal"><Data ss:Type="String"></Data></Cell>
        <Cell ss:StyleID="sTotal"><Data ss:Type="Number">${Math.round(sumGap)}</Data></Cell>
        <Cell ss:StyleID="sTotal"><Data ss:Type="Number">${Math.round(sumRem)}</Data></Cell>
        <Cell ss:StyleID="sTotal"><Data ss:Type="Number">${Math.round(sumInc)}</Data></Cell>
        <Cell ss:StyleID="sTotal"><Data ss:Type="String"></Data></Cell>
        <Cell ss:StyleID="sTotal"><Data ss:Type="String"></Data></Cell>
        <Cell ss:StyleID="sTotal"><Data ss:Type="String"></Data></Cell>
        <Cell ss:StyleID="sTotal"><Data ss:Type="String"></Data></Cell>
      </Row>
    </Table>
  </Worksheet>
</Workbook>`;
}

export function buildDisclosureCsv(result) {
  const { params, rows } = result;
  const header = [
    'STT',
    'Chủ đầu tư',
    'Khối',
    'KH vốn tính tỷ lệ (triệu đồng)',
    'Lũy kế giải ngân (triệu đồng)',
    'Tỷ lệ giải ngân (%)',
    `Chênh lệch so với BQ cả nước ${params.nationalAvg}% (%)`,
    'Vốn cần giải ngân thêm để đạt BQ cả nước (triệu đồng)',
    'Còn lại chưa giải ngân (triệu đồng)',
    'Tăng thêm trong kỳ (triệu đồng)',
    'Tổng điểm',
    'Xếp loại',
    'Ghi chú',
  ];
  const lines = [header.map(csvEscape).join(',')];
  rows.forEach((r, idx) => {
    lines.push(
      [
        idx + 1,
        r.canonical_name,
        r.investor_group === 'PROVINCIAL' ? 'Khối tỉnh' : 'Địa phương',
        r.denominator,
        r.disbursed_total,
        r.rate ?? '',
        r.delta_national ?? '',
        r.gap_amount_national,
        r.remaining_unspent,
        r.monthly_increase_amount || 0,
        r.score_total ?? '',
        r.score_rating || '',
        r.note || '',
      ]
        .map(csvEscape)
        .join(',')
    );
  });
  return '\uFEFF' + lines.join('\r\n');
}

export function buildImportTemplateCsv(investors) {
  const header = [
    'Chủ đầu tư',
    'Khối',
    'KH vốn giao',
    'Vốn đất không thu được',
    'KH điều chỉnh',
    'Lũy kế giải ngân',
    'Giải ngân NSTW',
    'Giải ngân NSĐP',
    'Đăng ký trong tháng',
    'Tăng thêm trong kỳ',
    'Vốn loại trừ khách quan',
    'Tổng điểm',
    'Xếp loại',
    'Ghi chú',
  ];
  const lines = [header.map(csvEscape).join(',')];
  for (const inv of investors) {
    lines.push(
      [
        inv.canonical_name,
        inv.investor_group === 'PROVINCIAL' ? 'Khối tỉnh' : 'Địa phương',
        inv.plan_total ?? 0,
        inv.land_uncollected_deduction ?? 0,
        inv.adjusted_plan_total ?? 0,
        inv.disbursed_total ?? 0,
        inv.disbursed_nstw ?? 0,
        inv.disbursed_nsdp ?? 0,
        0,
        0,
        inv.objective_excluded_amount ?? 0,
        '',
        '',
        inv.note ?? '',
      ]
        .map(csvEscape)
        .join(',')
    );
  }
  return '\uFEFF' + lines.join('\r\n');
}
