import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  reporter: [['list'], ['allure-playwright', { resultsDir: 'allure-results' }]],
  use: { baseURL: process.env.BASE_URL },
});
