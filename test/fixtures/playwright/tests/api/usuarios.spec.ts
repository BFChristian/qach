import { test, expect } from '@playwright/test';

test('lista usuarios', async ({ request }) => {
  const r = await request.get('/usuarios');
  expect(r.ok()).toBeTruthy();
});
