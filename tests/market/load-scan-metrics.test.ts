import Database from "better-sqlite3";
import { expect, it, vi } from "vitest";
import { getSqlite } from "@/db/client";
import { loadMarketScanMetrics } from "@/market/load-scan-metrics";

vi.mock("@/db/client", () => ({ getSqlite: vi.fn() }));

it("loads available metrics from the newest published scores without requiring a fair range", () => {
  const sqlite = new Database(":memory:");
  try {
    vi.mocked(getSqlite).mockReturnValue(sqlite);
    sqlite.exec(`
      CREATE TABLE instruments (id INTEGER, ticker TEXT);
      CREATE TABLE score_runs (id INTEGER, instrument_id INTEGER, evidence_json TEXT);
      INSERT INTO instruments VALUES (1, 'STOCK'), (2, 'LEGACY'), (3, 'BROKEN'), (4, 'NOT_REQUESTED');
    `);
    const insert = sqlite.prepare("INSERT INTO score_runs VALUES (?, ?, ?)");
    const evidence = (methodology: string, price: number) => JSON.stringify({
      storedResult: { methodology },
      scoredMetrics: [
        { id: "last_close", available: true, value: price },
        { id: "market_cap", available: false, value: 2e9 },
        { id: "dividend_yield", available: true, value: 0 },
      ],
    });
    insert.run(1, 1, evidence("cross-sectional-v2", 1));
    insert.run(2, 1, evidence("cross-sectional-v2", 4.005));
    insert.run(3, 2, evidence("legacy", 10));
    insert.run(4, 3, "{");
    insert.run(5, 4, evidence("cross-sectional-v2", 20));
    expect(loadMarketScanMetrics(["STOCK", "LEGACY", "BROKEN"])).toEqual(new Map([
      ["STOCK", { price: 4.005, marketCap: null, dividendYield: 0 }],
    ]));
  } finally {
    sqlite.close();
  }
});
