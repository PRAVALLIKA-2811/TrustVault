/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      colors: {
        vault: {
          bg: '#101412',
          surface: '#171C19',
          elevated: '#202722',
          border: '#2A342D',
          accent: '#B7E34A',
          accentHover: '#A3CF38',
          text: '#F5F7F2',
          muted: '#9CA89F'
        }
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace']
      }
    }
  },
  plugins: []
};
