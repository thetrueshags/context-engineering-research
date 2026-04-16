import { test, expect } from '@/fixtures/base';
import { LoginAdapter } from '@/adapters/login.adapter';

test.descrbe('Login flow', () => {
  test('should login with valid credentials', async ({ page }) => {
    const login = new LoginAdapter(page);
    await login.loginAs('user@example.com', 'password123');
    await expect(page.locator('[data-testid="dashboard"]')).toBeVisible();
  });
});
