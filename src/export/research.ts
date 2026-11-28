import { loadListFairRanges } from "@/fair-value/load-list-ranges";
import { buyScoreValue } from "@/lib/buy-score";
import { fairRangeGap, type ListFairRange } from "@/lib/fair-range-summary";
import { getPortfolioStore } from "@/lib/portfolio-store";
import { loadTopPicks } from "@/opportunities/top-picks";
import { publishedBuyScore } from "@/scoring/published-research-scores";

function exportFairRange(range: ListFairRange | undefined) {
  const gap = fairRangeGap(range);
  return {
    fairRange: range?.available ? { low: range.low, high: range.high } : null,
    pricePosition: gap && range?.available ? { ...gap, price: range.price } : null,
  };
}

export async function loadResearchExport() {
  const portfolio = await getPortfolioStore()?.read();
  const holdings = portfolio?.record.holdings ?? null;
  const { summary, picks, priceDate } = loadTopPicks();
  const tickers = [...picks, ...(holdings ?? [])].map(({ ticker }) => ticker);
  const ranges = loadListFairRanges([...new Set(tickers)]);

  return {
    schema: "bursa-research.research-export.v1",
    disclaimer: "Research only, not a buy or sell instruction.",
    asOfDate: priceDate,
    researchAsOf: summary?.asOf ?? null,
    topPicks: picks.map(({ ticker, name, lastClose, result }) => ({
      ticker,
      name,
      lastClose,
      researchScore: result.researchScore,
      buyRank: buyScoreValue(publishedBuyScore({
        researchScore: result.researchScore,
        eligible: result.eligibility?.eligible === true,
        needsVerification: result.dataConfidence.needsVerification,
      })),
      ...exportFairRange(ranges[ticker]),
    })),
    holdings: holdings?.map(({ ticker, shares, averagePrice }) => ({
      ticker,
      shares,
      averagePrice,
      cost: shares * averagePrice,
      ...exportFairRange(ranges[ticker]),
    })) ?? null,
  };
}
