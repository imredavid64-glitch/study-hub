/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,html}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ["'Space Grotesk'", 'system-ui', 'sans-serif'],
        serif: ["'Crimson Pro'", 'Georgia', 'serif'],
      },
      spacing: {
        1: '4px',
        2: '8px',
        3: '12px',
        4: '16px',
        5: '24px',
        6: '32px',
        8: '48px',
        10: '64px',
      },
      borderRadius: {
        sm: '8px',
        md: '12px',
        lg: '18px',
        xl: '24px',
      },
      boxShadow: {
        sm: '0 1px 2px rgba(18, 36, 34, 0.05)',
        DEFAULT: '0 4px 12px rgba(18, 36, 34, 0.1)',
        md: '0 4px 12px rgba(18, 36, 34, 0.1)',
        lg: '0 16px 35px rgba(18, 36, 34, 0.12)',
        xl: '0 24px 48px rgba(18, 36, 34, 0.15)',
      },
    },
  },
  plugins: [],
};
