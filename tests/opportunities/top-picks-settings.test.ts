import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/top-picks-settings/route";
import { getTopPicksStore, readTopPicksCookie, TOP_PICKS_SETTINGS_KEY } from "@/lib/top-picks-settings";

const origin = "https://genesis.test";

function submit(values: Record<string, string>, requestOrigin = origin) {
  return POST(new NextRequest(origin + "/api/top-picks-settings", {
    method: "POST",
    headers: { origin: requestOrigin },
    body: new URLSearchParams(values),
  }));
}

function mockRedis() {
  let value: string | null = null;
  return vi.fn(async (_url: string, init: RequestInit) => {
    const [command, key, payload] = JSON.parse(String(init.body));
    expect(key).toBe("genesis:top-picks-settings:v1");
    if (command === "SET") value = payload;
    return Response.json({ result: command === "SET" ? "OK" : value });
  });
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Research Radar settings", () => {
  it("reads saved settings from independent requests and can clear both controls", async () => {
    const redis = mockRedis();
    vi.stubGlobal("fetch", redis);
    vi.stubEnv("KV_REST_API_URL", "https://redis.test");
    vi.stubEnv("KV_REST_API_TOKEN", "test-token");
    expect(await getTopPicksStore()?.read()).toEqual({ qualityTilt: false });

    const response = await submit({ lotBudget: "2500.50", qualityTilt: "on", returnQuery: "list=watchlist&sort=research&lotBudget=10" });
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(origin + "/?list=watchlist&sort=research");
    expect(response.headers.has("set-cookie")).toBe(false);
    expect(await getTopPicksStore()?.read()).toEqual({ qualityTilt: true, lotBudget: 2500.5 });

    await submit({ lotBudget: "" });
    expect(await getTopPicksStore()?.read()).toEqual({ qualityTilt: false });
  });

  it("uses a browser cookie without Redis and ignores corrupt cookie values", async () => {
    for (const name of ["KV_REST_API_URL", "KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"]) {
      vi.stubEnv(name, undefined);
    }
    expect(getTopPicksStore()).toBeNull();
    const response = await submit({ lotBudget: "1200", qualityTilt: "on" });
    expect(response.status).toBe(303);
    expect(readTopPicksCookie(response.cookies.get(TOP_PICKS_SETTINGS_KEY)?.value)).toEqual({ qualityTilt: true, lotBudget: 1200 });
    expect(readTopPicksCookie('{"qualityTilt":true,"lotBudget":-3}')).toEqual({ qualityTilt: false });
  });

  it("does not write on an invalid budget, a cross-origin request, or a Redis failure", async () => {
    vi.stubEnv("KV_REST_API_URL", "https://redis.test");
    vi.stubEnv("KV_REST_API_TOKEN", "test-token");
    const redis = vi.fn(async () => new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", redis);

    expect((await submit({ lotBudget: "-50" })).headers.get("location")).toBe(origin + "/?pickSettingsError=budget");
    expect((await submit({ lotBudget: "50" }, "https://other.test")).status).toBe(403);
    expect(redis).not.toHaveBeenCalled();

    const response = await submit({ lotBudget: "50" });
    expect(response.headers.get("location")).toBe(origin + "/?pickSettingsError=save");
    expect(response.headers.has("set-cookie")).toBe(false);
    expect(redis).toHaveBeenCalledOnce();
  });
});
