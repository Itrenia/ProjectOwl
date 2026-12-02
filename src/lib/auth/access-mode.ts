/** Server-side access policy for Telegram authentication. */
export function owlAccessMode(): "public" | "private" {
  const mode = process.env.OWL_ACCESS_MODE ?? "public";
  if (mode !== "public" && mode !== "private") {
    throw new Error("OWL_ACCESS_MODE must be public or private");
  }
  return mode;
}
