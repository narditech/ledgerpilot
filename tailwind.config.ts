import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        paper: "#f4efe4",
        ink: "#1c1915",
        navy: "#141c2b",
        moss: "#1e6b45",
        lime: "#dff26a",
        clay: "#a24b32",
        line: "#e4d9c6",
        card: "#fffdf8",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "ui-sans-serif", "sans-serif"],
        display: ["var(--font-display)", "ui-serif", "serif"],
      },
      boxShadow: {
        card: "0 1px 0 rgba(28, 25, 21, 0.04), 0 16px 40px rgba(20, 28, 43, 0.06)",
      },
    },
  },
  plugins: [],
};

export default config;
