import type { Config } from "tailwindcss";

// Same stone palette and dark-mode convention as studio-booking, so the inbox feels like the
// same product even though it is deployed separately.
const config: Config = {
  darkMode: ["class"],
  content: ["./src/**/*.{ts,tsx}"],
  theme: { extend: { fontFamily: { sans: ["var(--font-sans)", "sans-serif"] } } },
  plugins: [],
};

export default config;
