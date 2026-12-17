import { ImageResponse } from "next/og";

export const runtime = "edge";
export const alt = "CricScore: Live Tournament, Scoring & Franchise Auction";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "56px 64px",
          background:
            "radial-gradient(circle at 18% 12%, rgba(37,99,235,0.42), transparent 52%), radial-gradient(circle at 86% 18%, rgba(249,115,22,0.28), transparent 48%), #090D16",
          color: "#FFFFFF",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <div
              style={{
                width: 56,
                height: 56,
                borderRadius: 14,
                background: "#2563EB",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 28,
                fontWeight: 900,
                color: "#FFFFFF",
              }}
            >
              C
            </div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ fontSize: 28, fontWeight: 800, letterSpacing: 2 }}>
                CricScore
              </span>
              <span style={{ fontSize: 16, color: "#94A3B8" }}>
                FLOODLIGHT ARENA BROADCAST
              </span>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "10px 20px",
              borderRadius: 8,
              border: "2px solid #F97316",
              background: "rgba(249,115,22,0.18)",
              color: "#F97316",
              fontSize: 18,
              fontWeight: 800,
              letterSpacing: 3,
            }}
          >
            LIVE SCORING &amp; AUCTION
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div
            style={{
              fontSize: 64,
              fontWeight: 900,
              lineHeight: 1.08,
              letterSpacing: -1.5,
              maxWidth: 960,
            }}
          >
            Real-Time Tournament Scoring &amp; Live Franchise Auctions
          </div>
          <div style={{ fontSize: 24, color: "#CBD5E1", maxWidth: 900 }}>
            Ball-by-ball broadcast telemetry, tiered bid escalation, dynamic team
            portals, and hardened multi-role administration.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 24,
            borderTop: "1px solid #1F2937",
            paddingTop: 24,
            fontSize: 18,
            fontWeight: 700,
          }}
        >
          <span style={{ color: "#2563EB" }}>● Live Ball-by-Ball</span>
          <span style={{ color: "#F97316" }}>● Tiered Live Auction</span>
          <span style={{ color: "#10B981" }}>● Points Table &amp; NRR</span>
          <span style={{ color: "#EF4444" }}>● 2FA Hardened RBAC</span>
        </div>
      </div>
    ),
    { ...size }
  );
}
