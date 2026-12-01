import { NextRequest, NextResponse } from "next/server";
import { isSameOrigin, requestOrigin } from "@/auth/origin";
import { isProduction } from "@/auth/session";
import { getTopPicksStore, parseTopPicksOptions, TOP_PICKS_SETTINGS_KEY } from "@/lib/top-picks-settings";

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "Invalid form" }, { status: 400 });
  const budget = form.get("lotBudget");
  const settings = parseTopPicksOptions({
    qualityTilt: form.get("qualityTilt") === "on" ? "on" : undefined,
    lotBudget: typeof budget === "string" ? budget : undefined,
  });
  const destination = new URL("/", requestOrigin(request)!);
  const returnQuery = form.get("returnQuery");
  if (typeof returnQuery === "string") destination.search = new URLSearchParams(returnQuery).toString();
  for (const key of ["lotBudget", "qualityTilt", "pickSettingsError"]) destination.searchParams.delete(key);

  const store = getTopPicksStore();
  if (typeof budget !== "string" || (budget.trim() && settings.lotBudget === undefined)) {
    destination.searchParams.set("pickSettingsError", "budget");
  } else if (store) {
    try {
      await store.save(settings);
    } catch {
      destination.searchParams.set("pickSettingsError", "save");
    }
  }

  const response = NextResponse.redirect(destination, 303);
  response.headers.set("Cache-Control", "private, no-store");
  if (!store && !destination.searchParams.has("pickSettingsError")) {
    response.cookies.set(TOP_PICKS_SETTINGS_KEY, JSON.stringify(settings), {
      path: "/", httpOnly: true, secure: isProduction(process.env), sameSite: "lax", maxAge: 365 * 24 * 60 * 60,
    });
  }
  return response;
}
