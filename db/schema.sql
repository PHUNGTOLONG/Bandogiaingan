PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS investors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  canonical_name TEXT NOT NULL UNIQUE,
  short_name TEXT NOT NULL,
  investor_group TEXT NOT NULL CHECK (investor_group IN ('PROVINCIAL', 'COMMUNE')),
  admin_level TEXT NOT NULL CHECK (admin_level IN ('SO_BAN_NGANH', 'BQLDA', 'XA', 'PHUONG', 'DAC_KHU')),
  gis_code TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS investor_aliases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  investor_id INTEGER NOT NULL REFERENCES investors(id) ON DELETE CASCADE,
  alias_name TEXT NOT NULL UNIQUE,
  normalized_key TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_investor_aliases_norm ON investor_aliases(normalized_key);

CREATE TABLE IF NOT EXISTS reporting_periods (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fiscal_year INTEGER NOT NULL,
  report_date TEXT NOT NULL UNIQUE,
  prev_report_date TEXT,
  label TEXT NOT NULL,
  report_number TEXT,
  issued_date TEXT,
  issuing_agency TEXT DEFAULT 'Sở Tài chính tỉnh Quảng Ngãi',
  status TEXT NOT NULL DEFAULT 'PUBLISHED' CHECK (status IN ('DRAFT', 'PUBLISHED')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS benchmark_configs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  period_id INTEGER NOT NULL REFERENCES reporting_periods(id) ON DELETE CASCADE,
  national_avg_rate REAL NOT NULL,
  province_avg_rate REAL NOT NULL,
  source_note TEXT,
  is_official INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT DEFAULT 'Quản trị viên',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_benchmark_period ON benchmark_configs(period_id, is_official, updated_at);

CREATE TABLE IF NOT EXISTS disbursement_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  period_id INTEGER NOT NULL REFERENCES reporting_periods(id) ON DELETE CASCADE,
  investor_id INTEGER NOT NULL REFERENCES investors(id) ON DELETE CASCADE,
  rank_in_report INTEGER,
  plan_total REAL NOT NULL DEFAULT 0,
  plan_nstw REAL NOT NULL DEFAULT 0,
  plan_nsdp REAL NOT NULL DEFAULT 0,
  plan_nsdp_xdcb REAL NOT NULL DEFAULT 0,
  plan_nsdp_land REAL NOT NULL DEFAULT 0,
  plan_nsdp_lottery REAL NOT NULL DEFAULT 0,
  land_actual_collected REAL NOT NULL DEFAULT 0,
  land_uncollected_deduction REAL NOT NULL DEFAULT 0,
  adjusted_plan_total REAL NOT NULL DEFAULT 0,
  adjusted_plan_nstw REAL NOT NULL DEFAULT 0,
  adjusted_plan_nsdp REAL NOT NULL DEFAULT 0,
  prev_disbursed_total REAL NOT NULL DEFAULT 0,
  disbursed_total REAL NOT NULL DEFAULT 0,
  disbursed_nstw REAL NOT NULL DEFAULT 0,
  disbursed_nsdp REAL NOT NULL DEFAULT 0,
  monthly_registered_amount REAL NOT NULL DEFAULT 0,
  monthly_increase_amount REAL NOT NULL DEFAULT 0,
  objective_excluded_amount REAL NOT NULL DEFAULT 0,
  score_2_1 REAL,
  score_2_2 REAL,
  score_2_3 REAL,
  score_total REAL,
  score_rating TEXT,
  note TEXT,
  UNIQUE(period_id, investor_id)
);

CREATE INDEX IF NOT EXISTS idx_disb_period ON disbursement_records(period_id);
CREATE INDEX IF NOT EXISTS idx_disb_investor ON disbursement_records(investor_id);

CREATE TABLE IF NOT EXISTS carryover_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  period_id INTEGER NOT NULL REFERENCES reporting_periods(id) ON DELETE CASCADE,
  investor_id INTEGER NOT NULL REFERENCES investors(id) ON DELETE CASCADE,
  carryover_total REAL NOT NULL DEFAULT 0,
  sector_total REAL NOT NULL DEFAULT 0,
  sector_nstw REAL NOT NULL DEFAULT 0,
  sector_nsdp REAL NOT NULL DEFAULT 0,
  mtqg_total REAL NOT NULL DEFAULT 0,
  mtqg_nstw REAL NOT NULL DEFAULT 0,
  mtqg_nsdp REAL NOT NULL DEFAULT 0,
  disbursed_total REAL NOT NULL DEFAULT 0,
  disbursed_nstw REAL NOT NULL DEFAULT 0,
  disbursed_nsdp REAL NOT NULL DEFAULT 0,
  expired_total REAL NOT NULL DEFAULT 0,
  expired_returned REAL NOT NULL DEFAULT 0,
  expired_unreturned REAL NOT NULL DEFAULT 0,
  score_1_1 REAL,
  score_1_2 REAL,
  score_1_3 REAL,
  score_total REAL,
  score_rating TEXT,
  note TEXT,
  has_source_error INTEGER NOT NULL DEFAULT 0,
  source_error_detail TEXT,
  UNIQUE(period_id, investor_id)
);

CREATE INDEX IF NOT EXISTS idx_carry_period ON carryover_records(period_id);

CREATE TABLE IF NOT EXISTS fund_summaries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  period_id INTEGER NOT NULL REFERENCES reporting_periods(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL,
  item_code TEXT NOT NULL,
  parent_code TEXT,
  level INTEGER NOT NULL DEFAULT 0,
  item_name TEXT NOT NULL,
  plan_pm REAL,
  plan_hdnd REAL,
  plan_after_5pct_saving REAL,
  plan_actual_after_5pct REAL,
  prev_disbursed REAL,
  disbursed_total REAL,
  rate_vs_pm REAL,
  rate_vs_saving REAL,
  rate_vs_actual REAL,
  remaining_total REAL,
  remaining_saving_land_shortfall REAL,
  remaining_detailed REAL
);

CREATE INDEX IF NOT EXISTS idx_fund_period ON fund_summaries(period_id, sort_order);

CREATE TABLE IF NOT EXISTS import_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  period_id INTEGER NOT NULL REFERENCES reporting_periods(id) ON DELETE CASCADE,
  source_filename TEXT NOT NULL,
  rows_imported INTEGER NOT NULL DEFAULT 0,
  warnings_count INTEGER NOT NULL DEFAULT 0,
  validation_report TEXT,
  imported_at TEXT NOT NULL DEFAULT (datetime('now'))
);
