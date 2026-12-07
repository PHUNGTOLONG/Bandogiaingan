/**
 * Normalize Vietnamese investor names while PRESERVING Vietnamese diacritics
 * (critical because distinct communes like "Sơn Hà" vs "Sơn Hạ" and "Ba Tơ" vs "Ba Tô"
 * differ only by tone/vowel marks!).
 *
 * Unifies known administrative prefixes and spelling variants:
 * - "UBND xã Đăk Tờ Kan" === "Xã Đắk Tờ Kan"
 * - "BQLDA ĐTXD các công trình Giao thông tỉnh" === "BQL dự án ĐTXD các công trình Giao thông"
 * - "BQLDA đầu tư Tây Quảng Ngãi" === "Ban QLDA ĐT Tây Quảng Ngãi"
 */
export function normalizeInvestorKey(raw) {
  if (!raw) return '';
  let s = String(raw)
    .trim()
    .toLowerCase()
    .normalize('NFC')
    .replace(/\s+/g, ' ');

  // Normalize common administrative prefixes
  s = s
    .replace(/^ubnd\s+/g, '')
    .replace(/^(xã|phường|đặc khu|thị trấn)\s+/g, '')
    .replace(/^ban quản lý dự án\s+/g, 'bqlda ')
    .replace(/^bql dự án\s+/g, 'bqlda ')
    .replace(/^ban qlda\s+/g, 'bqlda ')
    .replace(/^bqlda đt\s+/g, 'bqlda đầu tư ')
    .replace(/\s+tỉnh$/g, '')
    // Known spelling variants in Quang Ngai / Kon Tum reports (avoid ASCII \b on Unicode)
    .replace(/(^|\s)đắk(?=\s|$)/g, '$1đăk')
    .replace(/(^|\s)pêk(?=\s|$)/g, '$1pék')
    .replace(/[.,;:\-–—()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return s;
}

export function slugCode(prefix, rawName, idx) {
  const ascii = normalizeInvestorKey(rawName)
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toUpperCase()
    .slice(0, 18);
  return `${prefix}_${String(idx).padStart(3, '0')}_${ascii}`;
}
