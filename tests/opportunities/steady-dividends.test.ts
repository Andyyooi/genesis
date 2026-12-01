import { describe, expect, it } from "vitest";
import { coveredDividendYears } from "@/opportunities/steady-dividends";

const annual = (fiscalYear: number, cashDividendsPaid: number | null = 80, capex: number | null = -20) => ({
  fiscalYear, periodEnd: `${fiscalYear}-12-31`, ocf: 100, capex, cashDividendsPaid,
});
const asOf = "2026-10-01";

describe("steady dividends", () => {
  it("takes up to five consecutive recent years and includes exact cash coverage", () => {
    const periods = [2020, 2021, 2025, 2023, 2024, 2022].map(year => annual(year));
    expect(coveredDividendYears(periods, asOf)).toEqual(
      [2025, 2024, 2023, 2022, 2021].map(fiscalYear => ({ fiscalYear, coverage: 1 })),
    );
  });

  it("allows a three-year streak, ending it at the first undercovered year", () => {
    const periods = [annual(2025, 40), annual(2024), annual(2023), annual(2022, 81), annual(2021)];
    expect(coveredDividendYears(periods, asOf)).toEqual([
      { fiscalYear: 2025, coverage: 2 }, { fiscalYear: 2024, coverage: 1 }, { fiscalYear: 2023, coverage: 1 },
    ]);
    expect(coveredDividendYears([annual(2025, 81), ...periods.slice(1)], asOf)).toEqual([]);
  });

  it("does not count gaps, cuts, missing data, or stale runs as steady", () => {
    for (const missingYear of [[], [annual(2024, 0)], [annual(2024, null)], [annual(2024, 80, null)]]) {
      expect(coveredDividendYears([annual(2025), ...missingYear, annual(2023), annual(2022), annual(2021)], asOf)).toEqual([]);
    }
    expect(coveredDividendYears([annual(2023), annual(2022), annual(2021)], asOf)).toEqual([]);
  });
});
