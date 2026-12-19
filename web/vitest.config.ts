import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Unit tests for the web app: `npm test -w web`. Pages run in jsdom, a browser stand-in.
export default defineConfig({
  plugins: [react()],
  test: { environment: 'jsdom', include: ['src/**/*.test.{ts,tsx}'], restoreMocks: true },
});
