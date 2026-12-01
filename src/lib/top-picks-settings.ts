import { z } from "zod";
import { redisCommand, redisCredentials } from "@/lib/redis-rest";

export const TOP_PICKS_SETTINGS_KEY = "genesis:top-picks-settings:v1";

const settingsSchema = z.object({
  qualityTilt: z.boolean(),
  lotBudget: z.number().positive().optional(),
});

export const defaultTopPicksSettings = { qualityTilt: false };

export function parseTopPicksOptions(params: Record<string, string | string[] | undefined>) {
  const budget = typeof params.lotBudget === "string" && params.lotBudget.trim() ? Number(params.lotBudget) : NaN;
  return { qualityTilt: params.qualityTilt === "on", lotBudget: Number.isFinite(budget) && budget > 0 ? budget : undefined };
}

export function readTopPicksCookie(value: string | undefined) {
  if (value) {
    try { return settingsSchema.parse(JSON.parse(value)); } catch { /* Ignore an invalid cookie. */ }
  }
  return defaultTopPicksSettings;
}

export function getTopPicksStore(env: Parameters<typeof redisCredentials>[0] = process.env, request = fetch) {
  const credentials = redisCredentials(env);
  if (!credentials) return null;
  const command = redisCommand(credentials.url, credentials.token, request);
  return {
    async read() {
      const value = await command("GET", TOP_PICKS_SETTINGS_KEY);
      if (value === null) return defaultTopPicksSettings;
      if (typeof value !== "string") throw new Error("Invalid saved pick settings");
      return settingsSchema.parse(JSON.parse(value));
    },
    async save(settings: z.infer<typeof settingsSchema>) {
      if (await command("SET", TOP_PICKS_SETTINGS_KEY, JSON.stringify(settingsSchema.parse(settings))) !== "OK") {
        throw new Error("Invalid pick settings storage response");
      }
    },
  };
}
