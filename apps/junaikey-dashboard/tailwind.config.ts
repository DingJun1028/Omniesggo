import type { Config } from 'tailwindcss';
import { junaikeyPreset } from '@esggo/ui/styles/tailwind-preset';

const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
    '../../packages/ui/src/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  presets: [junaikeyPreset],
  plugins: [],
};

export default config;
