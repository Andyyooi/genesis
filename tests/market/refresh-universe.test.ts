import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { instruments } from "@/db/schema";
import { refreshUniverse } from "@/market/refresh-universe";
import { loadLatestMarketScan, rescoreListedMarket } from "@/market/scan";
import type { InstrumentDraft } from "@/providers/types";

const ipo: InstrumentDraft = {
  ticker: "NEWIPO",
  bursaCode: "0999",
  yahooTicker: "0999.KL",
  name: "New IPO Berhad",
  sector: null,
  industry: null,
  listingBoard: null,
  instrumentType: "COMMON_STOCK",
  pn17: false,
  listingStatus: "listed",
  universeSource: "test-screener",
};

function instrument(ticker: string) {
  return getDb().select().from(instruments).where(eq(instruments.ticker, ticker)).get();
}

describe("add-only universe refresh", () => {
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "genesis-universe-"));
    vi.stubEnv("BURSA_SQLITE_PATH", join(directory, "research.db"));
    vi.stubEnv("BURSA_SNAPSHOT_READONLY", "0");
    vi.stubEnv("VERCEL", "0");
    const now = new Date().toISOString();
    getDb().insert(instruments).values({
      ticker: "EXISTING",
      name: "Existing Berhad",
      yahooTicker: "0998.KL",
      instrumentType: "COMMON_STOCK",
      listingStatus: "listed",
      watchlist: false,
      createdAt: now,
      updatedAt: now,
    }).run();
  });

  afterEach(() => {
    const state = globalThis as { sqlite?: { close(): void } };
    state.sqlite?.close();
    delete state.sqlite;
    vi.unstubAllEnvs();
    rmSync(directory, { recursive: true, force: true });
  });

  it("adds a new IPO from a partial response, retains missing names, and publishes it without price history", async () => {
    const provider = { id: ipo.universeSource, list: vi.fn(async () => [ipo]) };

    await expect(refreshUniverse(provider, { addOnly: true })).resolves.toMatchObject({
      fetched: 1, added: 1, upserted: 1, inactivated: 0,
    });
    expect(instrument("EXISTING")?.listingStatus).toBe("listed");
    expect(instrument(ipo.ticker)).toMatchObject({
      yahooTicker: ipo.yahooTicker, name: ipo.name, listingStatus: "listed", watchlist: false,
    });

    provider.list.mockResolvedValue([{ ...ipo, name: "Different Yahoo Name" }]);
    await expect(refreshUniverse(provider, { addOnly: true })).resolves.toMatchObject({
      fetched: 1, added: 0, upserted: 0, inactivated: 0,
    });
    expect(instrument(ipo.ticker)?.name).toBe(ipo.name);

    rescoreListedMarket();
    expect(loadLatestMarketScan().rows).toContainEqual(expect.objectContaining({
      ticker: ipo.ticker, eligible: false, researchScore: null, insufficient: true,
    }));
  });

  it("preserves listed instruments when Yahoo returns no eligible listings", async () => {
    const provider = { id: ipo.universeSource, list: vi.fn(async () => []) };
    await expect(refreshUniverse(provider, { addOnly: true })).resolves.toMatchObject({
      fetched: 0, added: 0, upserted: 0, inactivated: 0,
    });
    expect(instrument("EXISTING")?.listingStatus).toBe("listed");
  });

  it("leaves existing listings alone if the provider fails", async () => {
    const provider = { id: ipo.universeSource, list: vi.fn().mockRejectedValue(new Error("Yahoo unavailable")) };
    await expect(refreshUniverse(provider, { addOnly: true })).rejects.toThrow("Yahoo unavailable");
    expect(instrument("EXISTING")?.listingStatus).toBe("listed");
    expect(instrument(ipo.ticker)).toBeUndefined();
  });

  it("still marks missing non-watchlist names inactive in a full sync", async () => {
    const provider = { id: ipo.universeSource, list: vi.fn(async () => [ipo]) };
    await expect(refreshUniverse(provider)).resolves.toMatchObject({ added: 1, inactivated: 1 });
    expect(instrument("EXISTING")?.listingStatus).toBe("inactive");
  });

  it.each([true, false])("gives a distinct listing its own ticker (addOnly=%s)", async (addOnly) => {
    const original = { ...ipo, ticker: "ABC", bursaCode: "1111", yahooTicker: "1111.KL", name: "Original Berhad" };
    const newcomer = { ...ipo, ticker: "ABC", bursaCode: "2222", yahooTicker: "2222.KL" };
    const provider = { id: ipo.universeSource, list: vi.fn(async () => [original]) };
    await refreshUniverse(provider, { addOnly });

    provider.list.mockResolvedValue([newcomer, original]);
    await expect(refreshUniverse(provider, { addOnly })).resolves.toMatchObject({ added: 1, inactivated: 0 });
    expect(instrument("ABC")).toMatchObject({ bursaCode: "1111", yahooTicker: "1111.KL", name: original.name });
    expect(instrument("ABC2")).toMatchObject({ bursaCode: "2222", yahooTicker: "2222.KL", name: newcomer.name });
    await expect(refreshUniverse(provider, { addOnly })).resolves.toMatchObject({ added: 0, inactivated: 0 });
  });
});
