/** @type {import('tailwindcss').Config} */
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Theme colours live in src/index.css (light in :root, dark in .dark).
        navy:      v('navy'),      // main text
        ink2:      v('ink2'),      // secondary text
        muted:     v('muted'),     // hints
        surface:   v('surface'),   // cards
        canvas:    v('canvas'),    // page background
        soft:      v('soft'),      // chips
        line:      v('line'),      // borders
        fieldline: v('fieldline'), // input borders
        accent:    v('accent'),
        agent:     v('agent'),
        ok:        v('ok'),
        warn:      v('warn'),
        bad:       v('bad'),
      },
      fontFamily: { sans: ['Inter', 'system-ui', 'sans-serif'] },
    },
  },
  plugins: [],
};
