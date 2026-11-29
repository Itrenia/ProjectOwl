// Paste this module into a Cloudflare Worker, or deploy with wrangler.toml.
// Only attach the /projectowl* route documented in README.md.
const PUBLIC_ORIGIN = "https://itrenia.com";
const OWL_ORIGIN = "https://project-owl-staging.vercel.app";

/** Forward requests without buffering uploads or following auth redirects. */
export async function proxyOwl(request, fetchUpstream = fetch) {
  const incoming = new URL(request.url);
  if (incoming.host !== new URL(PUBLIC_ORIGIN).host ||
      (incoming.pathname !== "/projectowl" && !incoming.pathname.startsWith("/projectowl/"))) {
    return new Response("Not found", { status: 404 });
  }
  if (incoming.protocol !== "https:") {
    return Response.redirect(PUBLIC_ORIGIN + incoming.pathname + incoming.search, 308);
  }

  const upstreamUrl = new URL(request.url);
  upstreamUrl.host = new URL(OWL_ORIGIN).host;
  const upstream = new Request(upstreamUrl, request);
  // Vercel needs its own Host for routing. Overwrite forwarded headers rather
  // than trusting client-provided values. Preserve the browser's Origin for CSRF.
  upstream.headers.delete("host");
  upstream.headers.delete("forwarded");
  upstream.headers.set("x-forwarded-host", incoming.host);
  upstream.headers.set("x-forwarded-proto", "https");

  let response;
  try {
    // Never follow redirects with a user's cookies or Authorization header.
    response = await fetchUpstream(upstream, { redirect: "manual", cache: "no-store" });
  } catch {
    return new Response("Project Owl is temporarily unavailable", {
      status: 502, headers: { "Cache-Control": "no-store" },
    });
  }

  const outgoing = new Response(response.body, response);
  const location = response.headers.get("location");
  if (location) {
    const target = new URL(location, upstreamUrl);
    // Telegram/external destinations keep their original location. Relative
    // and direct-Vercel redirects use the public hostname without losing paths.
    if (target.origin === OWL_ORIGIN) {
      outgoing.headers.set("location", PUBLIC_ORIGIN + target.pathname + target.search + target.hash);
    }
  }
  // Owl serves private account data. Do not introduce shared caching here.
  outgoing.headers.set("Cache-Control", "private, no-store");
  outgoing.headers.set("CDN-Cache-Control", "no-store");
  outgoing.headers.set("Cloudflare-CDN-Cache-Control", "no-store");
  return outgoing;
}

export default { fetch: request => proxyOwl(request) };
