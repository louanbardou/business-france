DROP TABLE entries;
--> statement-breakpoint
CREATE TABLE listings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  source_url TEXT NOT NULL,
  title TEXT NOT NULL,
  city TEXT,
  department TEXT,
  region TEXT,
  lat REAL,
  lng REAL,
  sector TEXT NOT NULL DEFAULT 'Autre',
  sector_raw TEXT,
  price INTEGER,
  price_text TEXT,
  revenue INTEGER,
  revenue_text TEXT,
  cash_flow INTEGER,
  cash_flow_text TEXT,
  rent_monthly INTEGER,
  surface_m2 INTEGER,
  employees INTEGER,
  year_established INTEGER,
  inventory_text TEXT,
  seller_financing INTEGER NOT NULL DEFAULT 0,
  real_estate_included INTEGER NOT NULL DEFAULT 0,
  lease_text TEXT,
  broker_name TEXT,
  broker_company TEXT,
  description TEXT,
  facilities TEXT,
  support_training TEXT,
  reason_selling TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  miss_count INTEGER NOT NULL DEFAULT 0,
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE favorites (
  listing_id INTEGER PRIMARY KEY,
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE sync_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  status TEXT NOT NULL DEFAULT 'running',
  listings_found INTEGER NOT NULL DEFAULT 0,
  listings_new INTEGER NOT NULL DEFAULT 0,
  message TEXT
);
