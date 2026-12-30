import { createHash, randomBytes } from "node:crypto";

const [, , appId, botUserId] = process.argv;
const valid = /^[a-zA-Z0-9_-][a-zA-Z0-9_.:-]{0,127}$/;
if (!appId || !botUserId || !valid.test(appId) || !valid.test(botUserId)) {
  console.error("Usage: node scripts/new-payment-app.mjs <appId> <owlBotUserId>");
  process.exit(1);
}
const key = randomBytes(32).toString("hex");
const apiKeyHash = createHash("sha256").update(key).digest("hex");
console.log("Save this secret on the calling backend only. Keep this output private.");
console.log("OWL_API_KEY=" + key);
console.log("Append this object to the OWL_PAYMENT_APPS array on Owl.");
console.log(JSON.stringify({ appId, botUserId, apiKeyHash }));
