import { getSqlite } from "@/db/client";

type ScanMetrics = { price: number | null; marketCap: number | null; dividendYield: number | null };

export function loadMarketScanMetrics(tickers: string[]): Map<string, ScanMetrics> {
  if (!tickers.length) return new Map();
  const rows = getSqlite().prepare(`
    SELECT i.ticker,
      MAX(CASE WHEN metrics.value ->> '$.id' = 'last_close' THEN metrics.value ->> '$.value' END) AS price,
      MAX(CASE WHEN metrics.value ->> '$.id' = 'market_cap' THEN metrics.value ->> '$.value' END) AS marketCap,
      MAX(CASE WHEN metrics.value ->> '$.id' = 'dividend_yield' THEN metrics.value ->> '$.value' END) AS dividendYield
    FROM instruments i
    JOIN (SELECT instrument_id, MAX(id) AS id FROM score_runs GROUP BY instrument_id) latest ON latest.instrument_id = i.id
    JOIN score_runs s ON s.id = latest.id
    JOIN json_each(CASE WHEN json_valid(s.evidence_json) THEN s.evidence_json END, '$.scoredMetrics') AS metrics
      ON metrics.value ->> '$.available' = 1
    WHERE i.ticker IN (${tickers.map(() => "?").join(",")})
      AND CASE WHEN json_valid(s.evidence_json) THEN s.evidence_json ->> '$.storedResult.methodology' END = 'cross-sectional-v2'
    GROUP BY i.ticker
  `).all(...tickers) as ({ ticker: string } & ScanMetrics)[];
  return new Map(rows.map(({ ticker, ...metrics }) => [ticker, metrics]));
}
