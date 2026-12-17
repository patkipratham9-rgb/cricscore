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
          bg: "#090D16",
          card: "#111827",
          border: "#1F2937",
          blue: "#2563EB",
          orange: "#F97316",
          emerald: "#10B981",
          crimson: "#EF4444",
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
        glow: "0 0 28px -6px rgba(37, 99, 235, 0.45)",
        "glow-orange": "0 0 28px -5px rgba(249, 115, 22, 0.5)",
        "glow-emerald": "0 0 28px -5px rgba(16, 185, 129, 0.45)",
        "glow-crimson": "0 0 28px -5px rgba(239, 68, 68, 0.5)",
        "glow-live": "0 0 26px -4px rgba(249, 115, 22, 0.55)",
      },
      animation: {
        "pulse-slow": "pulse 2.4s cubic-bezier(0.4, 0, 0.6, 1) infinite",
      },
    },
  },
  plugins: [],
};

export default config;
