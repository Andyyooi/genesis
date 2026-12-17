import { beforeEach, describe, expect, it } from "vitest";
import {
  classifyIpoHeadlines,
  detectBoard,
  detectStage,
  extractAmountToRaise,
  extractCompanyName,
  extractListingDate,
  extractOfferPrice,
  groupIpoHeadlines,
  ipoFeedUrl,
  isRelevantIpoHeadline,
  loadUpcomingIpos,
  resetIpoCacheForTests,
} from "../src/news/upcoming-ipos";
import type { Headline } from "../src/news/google-news";

const headline = (title: string, publishedAt: string, source = "The Edge Malaysia", id = title): Headline => ({
  title,
  source,
  link: `https://news.google.com/articles/${encodeURIComponent(id)}`,
  publishedAt,
});

describe("upcoming IPOs", () => {
  beforeEach(() => resetIpoCacheForTests());

  it("builds a Malaysia Google News RSS feed URL", () => {
    const url = ipoFeedUrl();
    expect(url).toContain("https://news.google.com/rss/search?");
    expect(url).toContain("gl=MY");
    expect(url).toContain("hl=en-MY");
    expect(url).toContain("when%3A30d");
  });

  it("detects Bursa Malaysia market boards", () => {
    expect(detectBoard("KK Mart sets Main Market IPO at 55 sen apiece")).toBe("Main Market");
    expect(detectBoard("Emits launches ACE Market IPO at 16 sen per share")).toBe("ACE Market");
    expect(detectBoard("Example Co eyes LEAP Market listing")).toBe("LEAP Market");
    expect(detectBoard("Company plans Bursa Malaysia IPO")).toBeNull();
  });

  it("classifies IPO stages without confusing 'ahead of debut' with listed", () => {
    expect(detectStage("Emits IPO oversubscribed by 6.43 times ahead of ACE Market debut")).toBe("launched");
    expect(detectStage("KK Mart sets Main Market IPO at 55 sen apiece to raise RM462 mil")).toBe("launched");
    expect(detectStage("Panda Eyes inks underwriting agreement with M&A Securities for ACE Market IPO")).toBe("preparing");
    expect(detectStage("Example Co will debut on ACE Market on Dec 15")).toBe("preparing");
    expect(detectStage("Rosado puts ACE Market IPO on hold, citing market uncertainty")).toBe("delayed");
    expect(detectStage("Rosado delays ACE Market IPO launch following meltdown in data centre stocks")).toBe("delayed");
    expect(detectStage("Yes Group ends flat on ACE Market debut")).toBe("listed");
    expect(detectStage("KEB Makes Flat ACE Market Debut At IPO Price")).toBe("listed");
    expect(detectStage("Big Caring makes Main Market debut, targets 40-50 new outlets")).toBe("listed");
    expect(detectStage("Big Caring rebounds to end above IPO price in debut on Bursa Malaysia’s Main Market")).toBe("listed");
    expect(detectStage("Impact Capital debuts at 45% premium on ACE Market")).toBe("listed");
  });

  it("extracts offer price, target raise, and mentioned listing date when stated", () => {
    expect(extractOfferPrice("KK Mart sets Main Market IPO at 55 sen apiece")).toBe("55 sen");
    expect(extractOfferPrice("Big Caring sets Main Market IPO at RM1.08 apiece")).toBe("RM1.08");
    expect(extractOfferPrice("IOIPG REIT lowers IPO price to 91 sen")).toBe("91 sen");
    expect(extractOfferPrice("Panda Eyes inks underwriting deal for ACE Market IPO")).toBeNull();

    expect(extractAmountToRaise("EMPG Group to raise RM34.05mil from IPO ahead of ACE Market listing")).toBe("RM34.05 mil");
    expect(extractAmountToRaise("Big Caring to launch Main Market IPO to raise some RM2.45b")).toBe("RM2.45 bil");
    expect(extractAmountToRaise("Panda Eyes inks underwriting deal")).toBeNull();

    expect(extractListingDate("Emits’ ACE Market IPO oversubscribed by 6.43 times ahead of Dec 1 listing")).toBe("Dec 1");
    expect(extractListingDate("KEB's IPO fully subscribed ahead of Nov 16 debut")).toBe("Nov 16");
    expect(extractListingDate("KK Mart Targets Dec 15 Main Market Listing")).toBe("Dec 15");
    expect(extractListingDate("KK Mart sets Main Market IPO at 55 sen apiece")).toBeNull();
  });

  it("extracts clean company names across Malaysian headline formats", () => {
    expect(extractCompanyName("Mechanical engineering firm SCA Solutions launches ACE Market IPO at 28 sen per share")).toBe("SCA Solutions");
    expect(extractCompanyName("ACE Market-bound Yes Travel aims to raise RM16.54mil from IPO")).toBe("Yes Travel");
    expect(extractCompanyName("Panda Eyes inks underwriting deal for ACE Market IPO")).toBe("Panda Eyes");
    expect(extractCompanyName("Parkland: Regulator green-lights Main Market IPO")).toBe("Parkland");
    expect(extractCompanyName("Stock Today: MyDCD Rises 7.78% After Weak ACE Market Debut")).toBe("MyDCD");
    expect(extractCompanyName("Emits, which makes antenna, launches ACE Market IPO at 16 sen per share")).toBe("Emits");
    expect(extractCompanyName("Advance Technologies seals underwriting deal ahead of ACE Market listing")).toBe("Advance Technologies");
    expect(extractCompanyName("SCA Solutions expects to raise RM31.92mil from ACE Market IPO")).toBe("SCA Solutions");
  });

  it("filters out how-to guides, roundups, analyst valuations, and macro counts", () => {
    expect(isRelevantIpoHeadline("How to Invest Big Caring Group IPO Malaysia 2026")).toBe(false);
    expect(isRelevantIpoHeadline("IPO Watch: KEB and MyDCD make their debut on ACE Market this week")).toBe(false);
    expect(isRelevantIpoHeadline("PublicInvest values ACE Market-bound SKA Capital at 70 sen")).toBe(false);
    expect(isRelevantIpoHeadline("Bursa Malaysia targets 60 IPOs in 2026")).toBe(false);
    expect(isRelevantIpoHeadline("Bursa Malaysia records 20 new ACE Market listings")).toBe(false);
    expect(isRelevantIpoHeadline("Bursa Malaysia’s class of 2026: Who delivered after the IPO frenzy?")).toBe(false);
    expect(isRelevantIpoHeadline("Perak engineering firm MMIS files for listing transfer to ACE Market")).toBe(false);
    expect(isRelevantIpoHeadline("EMPG Group overvalued at IPO price for ACE Market listing, TA Securities flags")).toBe(false);
    expect(isRelevantIpoHeadline("KK Mart sets Main Market IPO at 55 sen apiece to raise RM462 mil")).toBe(true);
    expect(isRelevantIpoHeadline("Impact Capital debuts at 45% premium on ACE Market")).toBe(true);
  });

  it("groups IPO headlines that describe the same issuer with different names", () => {
    const items = [
      headline("ACE Market-bound Unioleo’s IPO subscribed 1.16 times", "2026-12-16T08:00:00.000Z"),
      headline("Tyre recycler Unioleo's IPO oversubscribed 1.16 times ahead of Dec 22 ACE Market listing", "2026-12-16T07:00:00.000Z"),
      headline("ACE Market Bound Unioleo, Records IPO Subscription Rate Of 1.16 Times", "2026-12-16T06:00:00.000Z"),
      headline("Waste tyre recycler Unioleo launches ACE Market IPO at 20 sen per share", "2026-12-15T08:00:00.000Z"),
      headline("Rentak Segar Group Berhad Powers Up For ACE Market Debut with Prospectus Exposure", "2026-12-16T09:00:00.000Z"),
      headline("Rentak Segar plans ACE Market listing", "2026-12-15T08:00:00.000Z"),
      headline("EMPG Group Berhad's IPO Subscription Rate of 1.54 Times", "2026-12-16T08:00:00.000Z"),
      headline("Apparel retailer EMPG’s public tranche oversubscribed by 1.54 times", "2026-12-16T06:00:00.000Z"),
      headline("Emits outperforms in ACE Market debut", "2026-12-01T08:00:00.000Z"),
      headline("Emits rises 15.6% on ACE Market debut", "2026-12-01T07:00:00.000Z"),
    ];
    const grouped = groupIpoHeadlines(classifyIpoHeadlines(items));
    expect(grouped.upcoming.map(({ company, moreHeadlines }) => [company, moreHeadlines.length])).toEqual([
      ["Rentak Segar Group Berhad", 1], ["Unioleo", 3], ["EMPG Group Berhad", 1],
    ]);
    expect(grouped.recentDebuts.map(({ company, moreHeadlines }) => [company, moreHeadlines.length])).toEqual([["Emits", 1]]);
  });

  it("leads with the latest debut report rather than more recent pre-listing coverage", () => {
    const items = [
      headline("KK Mart Launches IPO At RM0.55 Sen, Targets Dec 15 Main Market Listing", "2026-12-15T06:25:43.000Z"),
      headline("KK Mart ends Main Market debut 4.72% higher", "2026-12-15T01:26:18.000Z"),
      headline("IOIPG Malaysia REIT Signs Underwriting Agreement For Main Market IPO", "2026-12-16T08:00:00.000Z"),
      headline("IOIPG Malaysia REIT ends trading debut marginally below IPO price", "2026-11-25T08:00:00.000Z"),
    ];
    const grouped = groupIpoHeadlines(classifyIpoHeadlines(items));
    expect(grouped.recentDebuts.map(({ headline }) => headline.title)).toEqual([items[1].title, items[3].title]);
    expect(grouped.recentDebuts[0].moreHeadlines).toEqual([items[0]]);
  });

  it("groups coverage by company, merges facts, and moves debuted or delayed IPOs out of upcoming", () => {
    const items: Headline[] = [
      headline("KK Mart sets Main Market IPO at 55 sen apiece to raise RM462 mil", "2026-11-26T02:49:14.000Z", "The Edge Malaysia", "kk1"),
      headline("KK Mart signs retail underwriting deal with Maybank IB ahead of Main Market IPO", "2026-11-16T08:00:00.000Z", "The Star", "kk2"),
      headline("Emits’ ACE Market IPO oversubscribed by 6.43 times ahead of Dec 1 listing", "2026-11-23T09:35:06.000Z", "The Edge Malaysia", "em1"),
      headline("Emits launches ACE Market IPO at 16 sen per share", "2026-11-06T08:00:00.000Z", "The Edge Malaysia", "em2"),
      headline("Panda Eyes inks underwriting deal for ACE Market IPO", "2026-11-12T08:00:00.000Z", "The Star", "pe1"),
      headline("Rosado puts ACE Market IPO on hold, citing market uncertainty", "2026-11-27T08:00:00.000Z", "The Malaysian Reserve", "ro2"),
      headline("Rosado inks underwriting deal for ACE Market IPO", "2026-11-06T08:00:00.000Z", "The Star", "ro1"),
      headline("Yes Group ends flat on ACE Market debut", "2026-11-26T08:00:00.000Z", "The Edge Malaysia", "yg2"),
      headline("Yes Group prices ACE Market IPO at 18 sen", "2026-11-03T08:00:00.000Z", "NST Online", "yg1"),
    ];

    const grouped = groupIpoHeadlines(classifyIpoHeadlines(items));

    expect(grouped.upcoming.map((e) => e.company)).toEqual(["KK Mart", "Emits", "Panda Eyes"]);
    expect(grouped.upcoming[0]).toMatchObject({
      company: "KK Mart",
      board: "Main Market",
      stage: "launched",
      offerPrice: "55 sen",
      amountToRaise: "RM462 mil",
    });
    expect(grouped.upcoming[0].moreHeadlines).toHaveLength(1);
    expect(grouped.upcoming[1]).toMatchObject({
      company: "Emits",
      board: "ACE Market",
      stage: "launched",
      offerPrice: "16 sen",
      listingDate: "Dec 1",
    });
    expect(grouped.upcoming[2]).toMatchObject({
      company: "Panda Eyes",
      board: "ACE Market",
      stage: "preparing",
    });

    expect(grouped.delayed.map((e) => e.company)).toEqual(["Rosado"]);
    expect(grouped.delayed[0].moreHeadlines).toHaveLength(1);

    expect(grouped.recentDebuts.map((e) => e.company)).toEqual(["Yes Group"]);
    expect(grouped.recentDebuts[0].offerPrice).toBe("18 sen");
  });

  it("merges trade-name and abbreviated REIT aliases so debuted issuers do not stay in upcoming", () => {
    const items: Headline[] = [
      headline("Yes Group ends flat on ACE Market debut", "2026-11-26T08:00:00.000Z", "The Edge Malaysia", "yg-debut"),
      headline("Travel agency Yes Group launches ACE Market IPO at 18 sen per share", "2026-11-04T08:00:00.000Z", "The Edge Malaysia", "yg-launch"),
      headline("ACE Market-bound Yes Travel aims to raise RM16.54mil from IPO", "2026-11-04T07:00:00.000Z", "The Star", "yt-raise"),
      headline("IOIPG Malaysia REIT ends trading debut marginally below IPO price", "2026-11-25T08:00:00.000Z", "The Edge Malaysia", "ioi-1"),
      headline("IOI Properties Reit falls 4.4pct on Bursa Malaysia debut after RM2bil IPO", "2026-11-25T02:00:00.000Z", "NST Online", "ioi-2"),
      headline("IOI REIT launches Main Market IPO at 96 sen apiece", "2026-11-03T08:00:00.000Z", "The Star", "ioi-3"),
    ];

    const grouped = groupIpoHeadlines(classifyIpoHeadlines(items));

    expect(grouped.upcoming).toEqual([]);
    expect(grouped.recentDebuts).toHaveLength(2);
    const yesEntry = grouped.recentDebuts.find((e) => e.company.includes("Yes"));
    expect(yesEntry?.moreHeadlines).toHaveLength(2);
    const ioiEntry = grouped.recentDebuts.find((e) => e.company.toLowerCase().includes("reit"));
    expect(ioiEntry?.moreHeadlines).toHaveLength(2);
    expect(ioiEntry?.amountToRaise).toBe("RM2 bil");
  });

  it("does not merge distinct REITs or unrelated issuers sharing generic words like capital", () => {
    const items: Headline[] = [
      headline("Sunway REIT launches Main Market IPO at RM1.00 apiece", "2026-11-20T08:00:00.000Z", "The Edge Malaysia", "sw-reit"),
      headline("SunCon REIT launches Main Market IPO at RM1.20 apiece", "2026-11-21T08:00:00.000Z", "The Edge Malaysia", "sc-reit"),
      headline("Apex ends flat on ACE Market debut after raising capital", "2026-11-25T08:00:00.000Z", "The Edge Malaysia", "apex-1"),
      headline("Apex Capital inks underwriting deal for ACE Market IPO", "2026-11-24T08:00:00.000Z", "The Star", "apex-2"),
    ];

    const grouped = groupIpoHeadlines(classifyIpoHeadlines(items));

    expect(grouped.upcoming.map((e) => e.company)).toEqual(["SunCon REIT", "Sunway REIT", "Apex Capital"]);
    expect(grouped.recentDebuts.map((e) => e.company)).toEqual(["Apex"]);
  });

  it("does not mistake a debut closing price for an IPO offer price", () => {
    const items = classifyIpoHeadlines([
      headline("Big Caring closes at RM1.09 on Main Market debut, one sen above IPO price", "2026-11-19T08:00:00.000Z"),
    ]);
    expect(items[0].stage).toBe("listed");
    expect(items[0].offerPrice).toBeNull();
  });

  it("returns a friendly error when the news source is unavailable", async () => {
    const result = await loadUpcomingIpos(async () => {
      throw new Error("network down");
    });
    expect(result.error).toContain("unavailable");
    expect(result.upcoming).toEqual([]);
    expect(result.delayed).toEqual([]);
    expect(result.recentDebuts).toEqual([]);
  });
});
