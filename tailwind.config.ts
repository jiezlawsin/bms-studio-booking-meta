import type { Config } from "tailwindcss";

// Design tokens for the "front desk" look (v0.13.0): warm black / warm paper surfaces, cream cards,
// amber accent, cyan secondary. Semantic colours come from CSS variables in globals.css so light
// and dark switch in one place. `stone` is re-tuned warm so older stone-* classes match the look.
const v = (name: string) => `rgb(var(--c-${name}) / <alpha-value>)`;

const config: Config = {
  darkMode: ["class"],
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      // Compact type scale (jiez, 2026-12-03): everything 2px smaller than Tailwind's default.
      fontSize: {
        xs: ["10px", "1.4"],
        sm: ["12px", "1.4"],
        base: ["14px", "1.45"],
        lg: ["16px", "1.35"],
        xl: ["18px", "1.3"],
      },
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
      },
      colors: {
        stone: {
          50: "#faf7f2",
          100: "#f3ede5",
          200: "#e6dccf",
          300: "#d6c9b9",
          400: "#a89c90",
          500: "#85776b",
          600: "#6b5f55",
          700: "#4a403a",
          800: "#2a2320",
          900: "#1a1513",
          950: "#0e0b0a",
        },
        bg: v("bg"),
        panel: v("panel"),
        panel2: v("panel2"),
        line: v("line"),
        ink: v("ink"),
        muted: v("muted"),
        card: { DEFAULT: v("card"), ink: v("card-ink"), muted: v("card-muted"), line: v("card-line") },
        chip: v("chip"),
        accent: { DEFAULT: v("accent"), ink: v("accent-ink") },
        info: { DEFAULT: v("info"), ink: v("info-ink") },
        danger: v("danger"),
        ok: v("ok"),
        rail: { DEFAULT: "#0b0807", line: "#221c19", hover: "#1a1513", active: "#1f1916", text: "#bfb3a7" },
      },
      keyframes: {
        "rise-in": { from: { opacity: "0", transform: "translateY(10px)" } },
        "drop-in": { from: { opacity: "0", transform: "translateY(-16px) scale(.97)" } },
        "live-pulse": { "0%": { boxShadow: "0 0 0 0 rgb(79 191 135 / .6)" }, "70%, 100%": { boxShadow: "0 0 0 7px rgb(79 191 135 / 0)" } },
        "soft-blink": { "50%": { opacity: ".45" } },
        "stripe-slide": { to: { backgroundPosition: "-14px 0" } },
        flash: { "30%": { boxShadow: "0 0 0 3px rgb(var(--c-info) / .25)" } },
      },
      animation: {
        "rise-in": "rise-in .45s cubic-bezier(.2,.8,.2,1) both",
        "drop-in": "drop-in .6s cubic-bezier(.2,.8,.2,1) both",
        "live-pulse": "live-pulse 2s infinite",
        "soft-blink": "soft-blink 1.6s ease-in-out infinite",
        "stripe-slide": "stripe-slide 1s linear infinite",
        flash: "flash 1s",
      },
      boxShadow: {
        glow: "0 0 0 1px rgb(var(--c-info)), 0 0 22px rgb(var(--c-info) / .35)",
        lift: "0 10px 24px rgb(0 0 0 / .22)",
      },
    },
  },
  plugins: [],
};

export default config;
