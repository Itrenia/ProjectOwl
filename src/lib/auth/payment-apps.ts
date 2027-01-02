import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Integration } from "@/lib/actions/external";

export const identifier = z.string().regex(/^[a-zA-Z0-9_-][a-zA-Z0-9_.:-]{0,127}$/);

const paymentApps = z.array(z.object({
  appId: identifier,
  botUserId: identifier,
  apiKeyHash: z.string().regex(/^[a-f0-9]{64}$/i).transform(value => value.toLowerCase()),
}).strict());

function registry() {
  const configured = process.env.OWL_PAYMENT_APPS;
  let raw: unknown;
  if (configured === undefined) {
    // Preserve existing deployments until they explicitly switch to the registry.
    raw = [{
      appId: "itrePredict",
      botUserId: process.env.OWL_ITREPREDICT_BOT_USER_ID,
      apiKeyHash: process.env.OWL_ITREPREDICT_KEY_SHA256,
    }];
  } else {
    try {
      raw = JSON.parse(configured);
    } catch {
      return undefined;
    }
  }

  const apps = paymentApps.safeParse(raw);
  if (!apps.success) return undefined;
  const ids = new Set<string>();
  const hashes = new Set<string>();
  const bots = new Set<string>();
  for (const { appId, botUserId, apiKeyHash } of apps.data) {
    // Never select an identity by entry order or expose the hash to the handler.
    if (ids.has(appId) || hashes.has(apiKeyHash) || bots.has(botUserId)) return undefined;
    ids.add(appId);
    bots.add(botUserId);
    hashes.add(apiKeyHash);
  }
  return apps.data;
}

export function configuredBots(): Integration[] {
  return (registry() ?? []).map(({ appId, botUserId }) => ({ appId, botUserId }));
}

export function authenticate(token: string): Integration | undefined {
  const digest = createHash("sha256").update(token).digest();
  let match: Integration | undefined;
  for (const { appId, botUserId, apiKeyHash } of registry() ?? []) {
    if (timingSafeEqual(Buffer.from(apiKeyHash, "hex"), digest)) match = { appId, botUserId };
  }
  return match;
}
