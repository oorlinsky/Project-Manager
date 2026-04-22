/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{vue,js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
      colors: {
        surface: {
          DEFAULT: 'hsl(220 14% 97%)',
          muted: 'hsl(220 13% 94%)',
          card: 'hsl(0 0% 100%)',
        },
        border: 'hsl(220 13% 91%)',
        foreground: 'hsl(224 71% 4%)',
        muted: 'hsl(220 9% 46%)',
        accent: 'hsl(221 83% 53%)',
        health: {
          green: 'hsl(142 76% 36%)',
          yellow: 'hsl(38 92% 50%)',
          red: 'hsl(0 72% 51%)',
        },
      },
    },
  },
  plugins: [],
}
