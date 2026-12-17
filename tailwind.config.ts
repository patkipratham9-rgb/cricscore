import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        arena: {
          bg: "#F4F6FA",
          card: "#FFFFFF",
          well: "#EEF2F7",
          border: "#E2E8F0",
          blue: "#1D4ED8",
          orange: "#EA580C",
          emerald: "#059669",
          crimson: "#DC2626",
          ink: "#0F172A",
          muted: "#64748B",
        },
      },
      fontFamily: {
        display: [
          "'Space Grotesk'",
          "Inter",
          "ui-sans-serif",
          "system-ui",
          "sans-serif",
        ],
        sans: ["'Inter'", "ui-sans-serif", "system-ui", "-apple-system", "sans-serif"],
        mono: [
          "'JetBrains Mono'",
          "ui-monospace",
          "SFMono-Regular",
          "Menlo",
          "monospace",
        ],
      },
      boxShadow: {
        card: "0 2px 12px rgba(15, 23, 42, 0.06)",
        glow: "0 4px 16px -4px rgba(29, 78, 216, 0.30)",
        "glow-orange": "0 4px 16px -4px rgba(234, 88, 12, 0.32)",
        "glow-emerald": "0 4px 16px -4px rgba(5, 150, 105, 0.28)",
        "glow-crimson": "0 4px 16px -4px rgba(220, 38, 38, 0.30)",
        "glow-live": "0 4px 16px -4px rgba(234, 88, 12, 0.36)",
      },
      animation: {
        "pulse-slow": "pulse 2.4s cubic-bezier(0.4, 0, 0.6, 1) infinite",
      },
    },
  },
  plugins: [],
};

export default config;
