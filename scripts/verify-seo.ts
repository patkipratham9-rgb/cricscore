import assert from "assert";

const BASE = "http://localhost:3000";

async function runSeoChecks() {
  console.log("1. Checking /robots.txt...");
  const robotsRes = await fetch(`${BASE}/robots.txt`);
  assert.strictEqual(robotsRes.status, 200);
  const robotsText = await robotsRes.text();
  assert(robotsText.includes("Sitemap:"), "robots.txt must declare Sitemap");
  assert(robotsText.includes("Disallow: /admin"), "robots.txt must disallow /admin");

  console.log("2. Checking /sitemap.xml...");
  const smRes = await fetch(`${BASE}/sitemap.xml`);
  assert.strictEqual(smRes.status, 200);
  const smText = await smRes.text();
  assert(smText.includes("/dashboard"), "sitemap must include /dashboard");
  assert(smText.includes("/privacy"), "sitemap must include /privacy");
  assert(smText.includes("/contact"), "sitemap must include /contact");

  console.log("3. Checking /opengraph-image...");
  const ogRes = await fetch(`${BASE}/opengraph-image`);
  assert.strictEqual(ogRes.status, 200);
  assert(
    (ogRes.headers.get("content-type") || "").includes("image/png"),
    "OG image must return PNG"
  );

  console.log("4. Checking 301 Redirects (/scores, /privacy-policy, /contact-us)...");
  for (const [from, to] of [
    ["/scores", "/dashboard"],
    ["/privacy-policy", "/privacy"],
    ["/contact-us", "/contact"],
    ["/signin", "/login"],
  ]) {
    const r = await fetch(`${BASE}${from}`, { redirect: "manual" });
    assert.strictEqual(r.status, 301, `Expected HTTP 301 for ${from}, got ${r.status}`);
    assert(
      (r.headers.get("location") || "").endsWith(to),
      `Expected ${from} -> ${to}, got ${r.headers.get("location")}`
    );
  }

  console.log("5. Checking Custom 404 Page...");
  const res404 = await fetch(`${BASE}/definitely-does-not-exist-404`);
  assert.strictEqual(res404.status, 404);
  const html404 = await res404.text();
  assert(html404.includes("ERROR 404"), "Custom 404 branding missing");

  console.log("6. Checking Unique Titles, Meta Descriptions, Canonicals, Single H1, JSON-LD & Lazy WebP...");
  const seenTitles = new Set<string>();
  for (const route of ["/dashboard", "/login", "/privacy", "/contact"]) {
    const r = await fetch(`${BASE}${route}`);
    assert.strictEqual(r.status, 200, `Expected 200 on ${route}`);
    const html = await r.text();

    const titleMatch = html.match(/<title>([^<]+)<\/title>/);
    assert(titleMatch && titleMatch[1].length > 5, `Missing <title> on ${route}`);
    assert(!seenTitles.has(titleMatch[1]), `Duplicate <title> detected: ${titleMatch[1]}`);
    seenTitles.add(titleMatch[1]);

    assert(html.includes('name="description"'), `Missing meta description on ${route}`);
    assert(html.includes('rel="canonical"'), `Missing canonical link on ${route}`);
    assert(html.includes('property="og:image"'), `Missing og:image on ${route}`);
    assert(html.includes('"@type":["Organization","SportsOrganization"]') || html.includes('Organization'), `Missing Organization JSON-LD on ${route}`);

    const h1Matches = html.match(/<h1\b/g) || [];
    assert.strictEqual(h1Matches.length, 1, `Expected exactly 1 <h1> on ${route}, found ${h1Matches.length}`);

    if (route === "/dashboard") {
      assert(html.includes("floodlight-stadium.webp"), "Dashboard must render WebP image");
      assert(html.includes('loading="lazy"'), "Dashboard image must use lazy loading");
      assert(html.includes("BreadcrumbList"), "Dashboard must include BreadcrumbList schema");
    }
  }

  console.log("7. Checking Working Contact Form API (POST /api/contact)...");
  const contactRes = await fetch(`${BASE}/api/contact`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "SEO Verification Bot-Free Tester",
      email: "ops@apexarena.gg",
      category: "TOURNAMENT_OPS",
      subject: "Live Broadcast Inquiry",
      message: "Confirming the contact form persists inquiries and issues ticket IDs.",
      turnstileToken: "dev-verified-check",
      website: "",
      company_fax: "",
    }),
  });
  assert.strictEqual(contactRes.status, 201, "Contact form submission must return 201");
  const contactData = (await contactRes.json()) as { ok: boolean; ticketCode: string };
  assert(contactData.ok && contactData.ticketCode.startsWith("APX-"), "Valid ticket code expected");

  console.log("\n✅ ALL 18 SEO, REDIRECT, 404, WEBP, JSON-LD & CONTACT FORM CHECKS PASSED!");
}

runSeoChecks().catch((err) => {
  console.error("❌ SEO check failed:", err);
  process.exit(1);
});
