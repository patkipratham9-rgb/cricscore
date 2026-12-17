import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/seo";

export default function robots(): MetadataRoute.Robots {
  const siteUrl = getSiteUrl();

  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/dashboard", "/register-player", "/login", "/privacy", "/terms", "/contact"],
        disallow: [
          "/admin",
          "/admin/",
          "/controller",
          "/controller/",
          "/auction",
          "/auction/",
          "/team",
          "/team/",
        ],
      },
    ],
    sitemap: `${siteUrl}/sitemap.xml`,
    host: siteUrl,
  };
}
