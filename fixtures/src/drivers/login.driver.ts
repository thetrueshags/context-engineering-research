import { loginSelectors } from '@/selectors/login.selectors';

export class LoginDriver {
  constructor(private page: any) {}

  async fillEmail(email: string) {
    await this.page.locator(loginSelectors.emailInput).fill(email);
  }

  async fillPassword(password: string) {
    await this.page.locator(loginSelectors.passwordInput).fill(password);
  }

  async clickSubmit() {
    await this.page.locator(loginSelectors.submitButton).click();
  }
}
