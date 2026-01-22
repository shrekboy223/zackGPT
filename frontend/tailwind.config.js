/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui"]
      },
      colors: {
        "ultra-bg": "#0b0d12",
        "ultra-panel": "#141827",
        "ultra-accent": "#7c5cff",
        "ultra-muted": "#8b95b7"
      },
      boxShadow: {
        glow: "0 0 24px rgba(124, 92, 255, 0.35)"
      },
      keyframes: {
        float: {
          "0%, 100%": { transform: "translateY(0)" },
          "50%": { transform: "translateY(-6px)" }
        }
      },
      animation: {
        float: "float 6s ease-in-out infinite"
      }
    }
  },
  plugins: [require("@tailwindcss/typography")]
};
