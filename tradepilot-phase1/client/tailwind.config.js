/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        tp: {
          bg: '#111315',
          panel: '#191c1f',
          raised: '#202428',
          line: '#2c3237',
          gold: '#d6ad55',
          goldLight: '#f0d48b',
          muted: '#929ba3',
          white: '#f5f5f2'
        }
      },
      boxShadow: { gold: '0 0 28px rgba(214,173,85,.13)' }
    }
  },
  plugins: []
};
