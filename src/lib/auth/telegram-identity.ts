import { owlAccessMode } from "./access-mode";
import { verifyHubSession } from "./hub-session";
import { readTelegramSession } from "./telegram-oidc";

/** Private mode must never accept a standalone session, even one issued while
 * registration was public. Hub alone verifies the configured group's members.
 */
export async function telegramIdentity(standaloneToken?: string, hubToken?: string) {
  if (owlAccessMode() === "public") {
    const standalone = await readTelegramSession(standaloneToken);
    if (standalone) return { user: standalone, renewedToken: undefined };
  }
  if (!process.env.ITRENIA_HUB_ORIGIN) return { user: null, renewedToken: undefined };
  return verifyHubSession(hubToken, process.env.ITRENIA_HUB_ORIGIN);
}
