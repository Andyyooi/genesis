import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { StockPortfolioControls } from "@/components/research/stock-portfolio-controls";
import { formatMyr, formatSharePrice } from "@/lib/format-myr";
import { emptyPortfolio, MAX_STARS } from "@/lib/portfolio";

const mocks = vi.hoisted(() => ({ usePortfolio: vi.fn() }));
vi.mock("@/components/holdings-store", () => ({
  usePortfolio: mocks.usePortfolio,
  refreshPortfolio: vi.fn(),
  savePortfolio: vi.fn(),
}));

const holding = { ticker: "INARI", shares: 100, averagePrice: 1.835 };
const render = (lastClose: number | null) => renderToStaticMarkup(
  createElement(StockPortfolioControls, { ticker: holding.ticker, lastClose }),
);

it("shows the starred state and values owned shares at the last close", () => {
  mocks.usePortfolio.mockReturnValue({
    mode: "browser", busy: false,
    portfolio: { ...emptyPortfolio, holdings: [holding], starred: [holding.ticker] },
  });
  const html = render(2.125);
  expect(html).toContain('aria-pressed="true"');
  expect(html).toContain(`You own 100 shares · avg ${formatSharePrice(1.835)} · worth ${formatMyr(212.5)} at last close`);
  expect(render(null)).toContain("value at last close unavailable");
});

it("omits the ownership summary when the stock is not held", () => {
  mocks.usePortfolio.mockReturnValue({ mode: "server", busy: false, portfolio: emptyPortfolio });
  const html = render(2);
  expect(html).not.toContain("You own");
  expect(html).toContain('aria-pressed="false"');
  expect(html).not.toContain(' disabled=""');
});

it("disables the Star button while loading, unavailable, busy or adding beyond the limit", () => {
  for (const state of [
    { mode: "loading", busy: false, portfolio: emptyPortfolio },
    { mode: "error", busy: false, portfolio: emptyPortfolio, error: "Could not sync your saved stocks." },
    { mode: "server", busy: true, portfolio: emptyPortfolio },
  ]) {
    mocks.usePortfolio.mockReturnValue(state);
    expect(render(2)).toContain(' disabled=""');
    if ("error" in state) expect(render(2)).toContain(state.error);
  }
  const starred = Array.from({ length: MAX_STARS }, (_, i) => `STOCK${i}`);
  mocks.usePortfolio.mockReturnValue({ mode: "server", busy: false, portfolio: { ...emptyPortfolio, starred } });
  expect(render(2)).toContain(`You can star up to ${MAX_STARS} stocks.`);
  expect(render(2)).toContain(' disabled=""');

  starred[0] = holding.ticker;
  expect(render(2)).not.toContain(' disabled=""');
});
