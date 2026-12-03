/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        navy:   '#0B1628',
        accent: '#E85D28',
        agent:  '#2B5BD7',
        ok:     '#0E8A54',
        warn:   '#9E6A12',
        bad:    '#C1352B',
        canvas: '#F7F8FA',
        line:   '#E8EBF0',
        muted:  '#8593A8',
      },
      fontFamily: { sans: ['Inter', 'system-ui', 'sans-serif'] },
    },
  },
  plugins: [],
};
