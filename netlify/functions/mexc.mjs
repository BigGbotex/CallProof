// Same-origin proxy for MEXC public ticker. MEXC sends no CORS header,
// so browsers cannot read api.mexc.com directly from the live site.
export default async (req) => {
  const url = new URL(req.url);
  const symbol = (url.searchParams.get("symbol") || "BTCUSDT").toUpperCase();
  if (!/^[A-Z0-9]{5,20}$/.test(symbol)) {
    return Response.json({ error: "bad symbol" }, { status: 400 });
  }
  const upstream = await fetch(
    "https://api.mexc.com/api/v3/ticker/24hr?symbol=" + encodeURIComponent(symbol),
    { headers: { accept: "application/json" } }
  );
  const body = await upstream.text();
  return new Response(body, {
    status: upstream.status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
};
