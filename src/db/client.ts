import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "@/db/schema";
import { resolveSqliteSource } from "@/db/snapshot-file";

const globalForDb = globalThis as unknown as {
  sqlite?: Database.Database;
};

function ensureSchema(sqlite: Database.Database) {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS instruments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticker TEXT NOT NULL UNIQUE,
      bursa_code TEXT,
      yahoo_ticker TEXT,
      name TEXT NOT NULL,
      sector TEXT,
      industry TEXT,
      listing_board TEXT,
      instrument_type TEXT NOT NULL,
      pn17 INTEGER NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'MYR',
      shariah_compliant INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS price_bars (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      instrument_id INTEGER NOT NULL REFERENCES instruments(id),
      bar_date TEXT NOT NULL,
      open REAL,
      high REAL,
      low REAL,
      close REAL,
      volume REAL,
      as_of TEXT,
      source TEXT NOT NULL,
      adjusted INTEGER NOT NULL DEFAULT 0,
      retrieved_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS price_bars_instrument_date_source
      ON price_bars (instrument_id, bar_date, source);

    CREATE TABLE IF NOT EXISTS dividend_coverage (
      instrument_id INTEGER PRIMARY KEY REFERENCES instruments(id),
      yahoo_symbol TEXT NOT NULL,
      covered_from TEXT NOT NULL,
      covered_through TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cash_dividends (
      instrument_id INTEGER NOT NULL REFERENCES instruments(id),
      source TEXT NOT NULL,
      source_id TEXT NOT NULL,
      ex_date TEXT NOT NULL,
      amount REAL NOT NULL,
      retrieved_at TEXT NOT NULL,
      PRIMARY KEY (instrument_id, source, source_id)
    ) WITHOUT ROWID;

    CREATE TABLE IF NOT EXISTS company_calendar (
      instrument_id INTEGER PRIMARY KEY REFERENCES instruments(id),
      yahoo_symbol TEXT NOT NULL,
      checked_at TEXT NOT NULL,
      results_from TEXT,
      results_through TEXT,
      results_estimated INTEGER NOT NULL,
      ex_date TEXT,
      payment_date TEXT,
      dividend_amount REAL,
      dividend_currency TEXT,
      annual_yield_percent REAL
    );

    CREATE TABLE IF NOT EXISTS financial_periods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      instrument_id INTEGER NOT NULL REFERENCES instruments(id),
      fiscal_year INTEGER,
      fiscal_quarter INTEGER,
      period_end TEXT NOT NULL,
      available_at TEXT,
      retrieved_at TEXT NOT NULL,
      statement_type TEXT NOT NULL,
      source TEXT NOT NULL,
      actual_or_estimate TEXT NOT NULL DEFAULT 'actual',
      line_items_json TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS financial_periods_unique
      ON financial_periods (instrument_id, period_end, statement_type, source);

    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      instrument_id INTEGER REFERENCES instruments(id),
      occurred_at TEXT,
      available_at TEXT,
      source TEXT,
      source_url TEXT,
      headline TEXT,
      excerpt TEXT,
      classification TEXT,
      relevance_note TEXT,
      created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS events_unique
      ON events (instrument_id, occurred_at, source, headline);

    CREATE TABLE IF NOT EXISTS ingest_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      started_at TEXT NOT NULL,
      finished_at TEXT NOT NULL,
      summary_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS score_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      instrument_id INTEGER NOT NULL REFERENCES instruments(id),
      as_of TEXT NOT NULL,
      config_hash TEXT,
      instrument_profile TEXT,
      research_score REAL,
      valuation_score REAL,
      category_scores_json TEXT,
      coverage_json TEXT,
      data_confidence TEXT,
      evidence_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      instrument_id INTEGER NOT NULL REFERENCES instruments(id),
      ticker TEXT NOT NULL,
      rule_id TEXT NOT NULL,
      title TEXT NOT NULL,
      why TEXT NOT NULL,
      evidence_json TEXT NOT NULL,
      href TEXT NOT NULL,
      fingerprint TEXT NOT NULL,
      triggered_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS alerts_unique
      ON alerts (instrument_id, rule_id, fingerprint);

    CREATE TABLE IF NOT EXISTS alert_state (
      instrument_id INTEGER PRIMARY KEY REFERENCES instruments(id),
      last_research_score REAL,
      last_health_score REAL,
      last_concern_ids_json TEXT NOT NULL DEFAULT '[]',
      last_list_ids_json TEXT NOT NULL DEFAULT '[]',
      last_event_keys_json TEXT NOT NULL DEFAULT '[]',
      last_close REAL,
      last_close_date TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ingest_failures (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      ticker TEXT,
      yahoo_ticker TEXT,
      reason TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS market_scan_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      as_of TEXT NOT NULL,
      summary_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS market_scan_rows (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id INTEGER NOT NULL REFERENCES market_scan_runs(id),
      instrument_id INTEGER NOT NULL REFERENCES instruments(id),
      ticker TEXT NOT NULL,
      payload_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS fair_value_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      instrument_id INTEGER NOT NULL REFERENCES instruments(id),
      ticker TEXT NOT NULL,
      research_profile TEXT NOT NULL,
      model_version TEXT NOT NULL,
      valuation_date TEXT,
      fundamentals_period_end TEXT,
      current_price REAL,
      fair_value_low REAL,
      fair_value_base REAL,
      fair_value_high REAL,
      difference_vs_price REAL,
      confidence TEXT NOT NULL,
      methods_json TEXT NOT NULL,
      assumptions_json TEXT NOT NULL,
      unavailable_reason TEXT,
      calculated_at TEXT NOT NULL,
      quality_status TEXT,
      base_use TEXT,
      quality_version TEXT,
      quality_json TEXT,
      observation_key TEXT
    );

    CREATE TABLE IF NOT EXISTS track_record_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pick_date TEXT NOT NULL,
      basket TEXT NOT NULL,
      ticker TEXT NOT NULL,
      rank INTEGER NOT NULL,
      score REAL,
      entry_close REAL NOT NULL,
      recorded_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS track_record_date_basket_ticker
      ON track_record_entries (pick_date, basket, ticker);

    CREATE TABLE IF NOT EXISTS refresh_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id TEXT NOT NULL,
      dataset TEXT NOT NULL,
      source TEXT NOT NULL,
      status TEXT NOT NULL,
      started_at TEXT NOT NULL,
      completed_at TEXT NOT NULL,
      market_date TEXT,
      attempted_count INTEGER NOT NULL DEFAULT 0,
      updated_count INTEGER NOT NULL DEFAULT 0,
      unchanged_count INTEGER NOT NULL DEFAULT 0,
      failed_count INTEGER NOT NULL DEFAULT 0,
      unavailable_count INTEGER NOT NULL DEFAULT 0,
      last_successful_at TEXT,
      error_summary TEXT,
      metadata_json TEXT
    );
  `);

  addColumn(sqlite, "instruments", "watchlist", "INTEGER NOT NULL DEFAULT 0");
  addColumn(sqlite, "instruments", "warning_flag", "INTEGER NOT NULL DEFAULT 0");
  addColumn(sqlite, "instruments", "listing_status", "TEXT NOT NULL DEFAULT 'listed'");
  addColumn(sqlite, "instruments", "universe_source", "TEXT");
  addColumn(sqlite, "instruments", "universe_synced_at", "TEXT");
  addColumn(sqlite, "price_bars", "adj_close", "REAL");
  addColumn(sqlite, "score_runs", "data_confidence", "TEXT");
  addColumn(sqlite, "ingest_failures", "failure_code", "TEXT");
  addColumn(sqlite, "instruments", "research_profile", "TEXT");
  addColumn(sqlite, "score_runs", "research_profile", "TEXT");
  addColumn(sqlite, "score_runs", "valuation_context_json", "TEXT");
  addColumn(sqlite, "financial_periods", "fiscal_period", "TEXT");
  addColumn(sqlite, "financial_periods", "filing_date", "TEXT");
  addColumn(sqlite, "financial_periods", "available_at_source", "TEXT");
  addColumn(sqlite, "dividend_coverage", "long_history_requested", "INTEGER NOT NULL DEFAULT 0");
  sqlite.exec(
    "UPDATE instruments SET watchlist = 1 WHERE watchlist IS NULL OR (watchlist = 0 AND universe_source IS NULL)",
  );

  const eventCols = sqlite.pragma("table_info(events)") as { name: string }[];
  if (eventCols.length && !eventCols.some((col) => col.name === "relevance_note")) {
    sqlite.exec("ALTER TABLE events ADD COLUMN relevance_note TEXT");
  }
  // Phase 16 event infrastructure columns (additive; never invent dates).
  addColumn(sqlite, "events", "published_at", "TEXT");
  addColumn(sqlite, "events", "retrieved_at", "TEXT");
  addColumn(sqlite, "events", "source_id", "TEXT");
  addColumn(sqlite, "events", "event_type", "TEXT");
  addColumn(sqlite, "events", "sentiment", "TEXT");
  addColumn(sqlite, "events", "materiality", "TEXT");
  addColumn(sqlite, "events", "event_confidence", "TEXT");
  addColumn(sqlite, "events", "mapping_confidence", "TEXT");
  addColumn(sqlite, "events", "source_reliability", "TEXT");
  addColumn(sqlite, "events", "company_name_raw", "TEXT");
  addColumn(sqlite, "events", "bursa_code_raw", "TEXT");
  addColumn(sqlite, "events", "dedupe_key", "TEXT");
  addColumn(sqlite, "events", "updated_at", "TEXT");
  sqlite.exec("CREATE UNIQUE INDEX IF NOT EXISTS events_dedupe_key ON events (dedupe_key)");
  addColumn(sqlite, "fair_value_runs", "quality_status", "TEXT");
  addColumn(sqlite, "fair_value_runs", "base_use", "TEXT");
  addColumn(sqlite, "fair_value_runs", "quality_version", "TEXT");
  addColumn(sqlite, "fair_value_runs", "quality_json", "TEXT");
  addColumn(sqlite, "fair_value_runs", "observation_key", "TEXT");
  sqlite.exec(
    `CREATE UNIQUE INDEX IF NOT EXISTS fair_value_runs_observation
     ON fair_value_runs (instrument_id, model_version, quality_version, observation_key)`,
  );
}

function addColumn(sqlite: Database.Database, table: string, name: string, ddl: string) {
  const cols = sqlite.pragma(`table_info(${table})`) as { name: string }[];
  if (cols.length && !cols.some((col) => col.name === name)) {
    sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${ddl}`);
  }
}

/** Apply CREATE/ALTER migrations to a writable database or disposable snapshot copy. */
export function migrateSqliteSchema(sqlite: Database.Database) {
  ensureSchema(sqlite);
}

export function getSqlite() {
  getDb();
  return globalForDb.sqlite as Database.Database;
}

export function getDb() {
  if (!globalForDb.sqlite) {
    const source = resolveSqliteSource();
    const sqlite = source.readonly ? new Database(source.buffer) : new Database(source.path);
    try {
      sqlite.pragma("foreign_keys = ON");
      if (!source.readonly) sqlite.pragma("journal_mode = WAL");
      ensureSchema(sqlite);
      if (source.readonly) sqlite.pragma("query_only = ON");
    } catch (error) {
      sqlite.close();
      throw error;
    }
    globalForDb.sqlite = sqlite;
  }
  return drizzle(globalForDb.sqlite, { schema });
}
