import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PriceChart } from "@/components/research/price-chart";
import * as holdingsStore from "@/components/holdings-store";
import { formatMyr, formatSharePrice } from "@/lib/format-myr";
import {
  calendarDateTicks,
  formatPriceChange,
  movingAverage,
  summariseMarketPrices,
  latestPriceChange,
  priceChange,
  pricePlot,
  selectPriceRange,
  type PricePoint,
} from "@/lib/price-history";

const point = (date: string, close: number | null): PricePoint => ({
  date,
  close,
});

describe("stock chart overlays and calendar axis", () => {
  it("draws averages only from complete trading windows, including closes outside the visible range", () => {
    const prices = [
      point("2026-08-10", 1),
      point("2026-08-11", 2),
      point("2026-08-12", 3),
      point("2026-08-13", null),
      point("2026-08-14", 5),
      point("2026-08-17", 6),
    ];
    expect(movingAverage(prices, 2).map(({ close }) => close)).toEqual([null, 1.5, 2.5, null, null, 5.5]);
    const average = movingAverage(prices, 2).slice(1, 3);
    const plot = pricePlot(prices.slice(1, 3), 100, 50, 0, { overlays: [average] });
    expect(plot?.overlayPaths[0]).toMatch(/M.*L/);
    expect(plot?.min).toBeLessThan(1.5);
  });

  it("uses elapsed calendar time for positions, hover and intermediate All-range labels", () => {
    const prices = [point("2024-01-01", 1), point("2024-01-02", 2), point("2026-01-01", 3)];
    const plot = pricePlot(prices, 100, 50, 0, { calendar: true });
    expect(plot?.x(1)).toBeLessThan(1);
    expect(plot?.nearestIndex(15)).toBe(1);
    expect(calendarDateTicks(prices)).toHaveLength(5);
    expect(calendarDateTicks(prices)[2].date).toBe("2025-01-01");
    expect(calendarDateTicks(prices).filter((tick) => tick.compact)).toHaveLength(3);
  });
});

describe("share-price precision", () => {
  it("keeps half-sen closes distinct without changing financial-amount formatting", () => {
    expect(formatSharePrice(0.245)).toMatch(/0\.245$/);
    expect(formatSharePrice(0.25)).toMatch(/0\.25$/);
    expect(formatSharePrice(0.245)).not.toBe(formatSharePrice(0.25));
    expect(formatSharePrice(9.87)).toBe(formatMyr(9.87));
    expect(formatMyr(0.245)).toMatch(/0\.25$/);
  });

  it("never presents missing or invalid closes as prices", () => {
    for (const close of [null, undefined, 0, -1, NaN, Infinity]) {
      expect(formatSharePrice(close)).toBe("Data unavailable");
    }
  });

  it("preserves half-sen precision in the chart inspector and exact-close table", () => {
    const html = renderToStaticMarkup(
      createElement(PriceChart, {
        ticker: "HALFSEN",
        points: [point("2026-11-19", 0.25), point("2026-11-20", 0.245)],
      }),
    );
    expect(html).toContain(
      `aria-valuetext="2026-11-20: ${formatSharePrice(0.245)}"`,
    );
    const table = html.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1];
    expect(table).toContain(formatSharePrice(0.245));
    expect(table).toContain(formatSharePrice(0.25));
  });
});

describe("published market breadth", () => {
  it("counts the whole listed universe but only compares valid same-date pairs", () => {
    const summary = summariseMarketPrices([
      { date: "2026-11-20", close: 10, previousClose: 9 },
      { date: "2026-11-20", close: 8, previousClose: 9 },
      { date: "2026-11-20", close: 9, previousClose: 9 },
      { date: "2026-11-19", close: 10, previousClose: 9 },
      { date: "2026-11-20", close: null, previousClose: 9 },
      { date: "2026-11-20", close: 10, previousClose: 0 },
      { date: null, close: null, previousClose: null },
    ]);
    expect(summary).toEqual({
      date: "2026-11-20",
      total: 7,
      higher: 1,
      lower: 1,
      unchanged: 1,
      covered: 3,
      missing: 4,
    });
    expect(summariseMarketPrices([])).toEqual({
      date: null,
      total: 0,
      higher: 0,
      lower: 0,
      unchanged: 0,
      covered: 0,
      missing: 0,
    });
  });
});

describe("saved-price changes", () => {
  it("uses the latest two saved closes, not the chart's first observation", () => {
    const series = [
      point("2026-01-01", 4),
      point("2026-01-02", 10),
      point("2026-01-05", 11),
    ];
    expect(latestPriceChange(series)).toBeCloseTo(10);
    expect(priceChange(series)).toBeCloseTo(175);
    expect(formatPriceChange(latestPriceChange(series))).toBe("+10.00%");
  });

  it("never replaces missing, zero, or invalid endpoints with an older price", () => {
    for (const invalid of [null, 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(
        priceChange([point("2026-01-01", invalid), point("2026-01-02", 10)]),
      ).toBeNull();
      expect(
        latestPriceChange([
          point("2026-01-01", 8),
          point("2026-01-02", 10),
          point("2026-01-03", invalid),
        ]),
      ).toBeNull();
    }
    expect(latestPriceChange([point("2026-01-01", 10)])).toBeNull();
    expect(priceChange([])).toBeNull();
    expect(formatPriceChange(null)).toBe("Unavailable");
  });
});

describe("snapshot-anchored calendar ranges", () => {
  const series = [
    point("2024-12-31", 8),
    point("2025-02-28", 9),
    point("2025-03-01", 10),
    point("2025-03-31", 11),
  ];
  it("ends at the saved date even when the snapshot is old", () => {
    expect(selectPriceRange(series, "1M")).toEqual(series.slice(1));
    expect(selectPriceRange(series, "3M")).toEqual(series);
    expect(selectPriceRange(series, "ALL")).toEqual(series);
    expect(selectPriceRange([], "1Y")).toEqual([]);
  });
  it("clamps leap-day lookbacks to the previous February", () => {
    const leap = [
      point("2023-02-27", 1),
      point("2023-02-28", 2),
      point("2024-02-29", 3),
    ];
    expect(selectPriceRange(leap, "1Y")).toEqual(leap.slice(1));
  });
});

describe("price chart geometry", () => {
  it("draws flat prices without NaN and breaks the line at missing closes", () => {
    const plot = pricePlot([
      point("1", 10),
      point("2", 10),
      point("3", null),
      point("4", 10),
    ]);
    expect(plot?.path.match(/M/g)).toHaveLength(2);
    expect(plot?.path).not.toMatch(/NaN|Infinity/);
    expect(plot?.min).toBeLessThan(10);
    expect(plot?.max).toBeGreaterThan(10);
  });
  it("does not invent a line when fewer than two valid observations exist", () => {
    expect(pricePlot([point("1", null), point("2", 10)])).toBeNull();
    expect(pricePlot([])).toBeNull();
  });

  it("enables available moving-average indicators on PriceChart by default", async () => {
    const React = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { PriceChart } = await import("@/components/research/price-chart");
    const longSeries = Array.from({ length: 210 }, (_, idx) => {
      const date = new Date(Date.UTC(2025, 0, 1 + idx)).toISOString().slice(0, 10);
      return point(date, 10 + idx * 0.01);
    });
    const html = renderToStaticMarkup(React.createElement(PriceChart, { points: longSeries, ticker: "MAYBANK" }));
    const maSection = html.slice(html.indexOf('aria-label="Moving averages"'), html.indexOf('<div class="price-plot">'));
    expect(maSection).toContain("50-day average");
    expect(maSection).toContain("200-day average");
    expect(maSection).toContain('aria-pressed="true"');
    expect(maSection).not.toContain('aria-pressed="false"');
    expect(html).toContain('stroke="var(--primary)"');
    expect(html).toContain('stroke="var(--caution)"');
  });

  it("offers the fair range as an optional overlay and keeps personal price levels on by default", () => {
    const portfolio = vi.spyOn(holdingsStore, "usePortfolio").mockReturnValue({
      mode: "browser", busy: false,
      portfolio: { revision: 1, starred: [], holdings: [
        { ticker: "OTHER", shares: 100, averagePrice: 20 },
        { ticker: "TEST", shares: 100, averagePrice: 1.5 },
      ] },
    });
    try {
      const points = [point("2026-11-23", 2), point("2026-11-24", 2.5)];
      const html = renderToStaticMarkup(createElement(PriceChart, {
        points, ticker: "TEST", fairRange: { low: 2.998, high: 3.503 }, watchTarget: 4,
      }));
      expect(html).toMatch(/<button[^>]*aria-pressed="false"[^>]*>(?:(?!<\/button>).)*Genesis fair range: RM.?3.00 to RM.?3.505/);
      expect(html).toContain(`Your average buy price: ${formatSharePrice(1.5)}`);
      expect(html).toContain(`Your watch target: ${formatSharePrice(4)}`);
      expect(html).not.toContain("<title>Genesis fair range</title>");
      expect(html).toMatch(/<line[^>]*><title>Your average buy price<\/title><\/line>/);
      expect(html).toMatch(/<line[^>]*><title>Your watch target<\/title><\/line>/);
      const plain = renderToStaticMarkup(createElement(PriceChart, { points, ticker: "UNHELD" }));
      expect(plain).not.toContain('aria-label="Research and personal price levels"');
    } finally {
      portfolio.mockRestore();
    }
  });

  it("scales the price axis to include reference levels outside the closing prices", () => {
    const plot = pricePlot([point("2026-11-23", 2), point("2026-11-24", 2.5)], 730, 210, 12, {
      levels: [1.5, 4, Infinity],
    });
    expect(plot?.min).toBeLessThan(1.5);
    expect(plot?.max).toBeGreaterThan(4);
    expect(plot?.y(4)).toBeGreaterThanOrEqual(12);
    expect(plot?.y(1.5)).toBeLessThanOrEqual(198);
  });
});
