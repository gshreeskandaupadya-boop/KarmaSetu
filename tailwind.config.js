/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}', './A/frontend/**/*.{js,jsx}', './B/frontend/**/*.{js,jsx}', './C/frontend/**/*.{js,jsx}', './D/frontend/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        primary: '#0F5E59',
        'primary-dark': '#0B4D49',
        sidebar: '#0B3F3C',
        ink: '#16212B',
        muted: '#5F6B76',
        canvas: '#F5F7F8',
        line: '#E1E6EA',
        success: '#1F7A4D',
        warning: '#9A5B00',
        danger: '#B3261E',
        info: '#1F5FA8',
      },
      fontFamily: {
        sans: ['Inter', 'Noto Sans Devanagari', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
      },
      borderRadius: {
        card: '12px',
        control: '8px',
      },
    },
  },
  plugins: [],
};
