import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GET } from "@/app/api/stock-search/route";
import { getDb } from "@/db/client";
import { searchStocks } from "@/db/queries";
import { instruments } from "@/db/schema";

const env = { ...process.env };
const now = "2026-12-01T12:00:00Z";

function seed(ticker: string, name: string, bursaCode: string | null = null) {
  getDb().insert(instruments).values({ ticker, name, bursaCode, instrumentType: "COMMON_STOCK", createdAt: now, updatedAt: now }).run();
}

beforeEach(() => {
  process.env.BURSA_SQLITE_PATH = ":memory:";
  process.env.BURSA_SNAPSHOT_READONLY = "0";
  process.env.VERCEL = "0";
  seed("MAYBANK", "Malayan Banking Berhad", "1155");
  seed("MAYBANKER", "Prefix Company");
  seed("BANKS", "Example Maybank Company");
  seed("EXAMPLE", "Maybank Example", "11550");
});

afterEach(() => {
  const global = globalThis as { sqlite?: { close: () => void } };
  global.sqlite?.close();
  delete global.sqlite;
  process.env = { ...env };
});

describe("stock search", () => {
  it("matches tickers, names, and Bursa codes, with exact symbols first", async () => {
    expect(searchStocks("  mAyBaNk  ").map(({ ticker }) => ticker)).toEqual(["MAYBANK", "MAYBANKER", "EXAMPLE", "BANKS"]);
    expect(searchStocks("banking").map(({ ticker }) => ticker)).toEqual(["MAYBANK"]);
    const response = GET(new Request("https://example.com/api/stock-search?q=1155"));
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual([
      { ticker: "MAYBANK", name: "Malayan Banking Berhad", bursaCode: "1155" },
      { ticker: "EXAMPLE", name: "Maybank Example", bursaCode: "11550" },
    ]);
  });

  it("limits suggestions and treats special characters literally", () => {
    for (let i = 0; i < 10; i++) seed(`MANY${i}`, `Many Company ${i}`);
    expect(searchStocks("many").map(({ ticker }) => ticker)).toEqual(Array.from({ length: 8 }, (_, i) => `MANY${i}`));
    for (const input of [" ", "%", "_", "unknown", "m".repeat(101)]) expect(searchStocks(input)).toEqual([]);
  });

  it("matches and ranks lettered Bursa codes regardless of case", () => {
    seed("ZSTAPLED", "Stapled Example", "5235SS");
    seed("APREFIX", "Example", "5235SS1");
    expect(searchStocks("5235Ss").map(({ ticker }) => ticker)).toEqual(["ZSTAPLED", "APREFIX"]);
  });
});
