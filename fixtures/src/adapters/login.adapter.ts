import { LoginDriver } from '@/drivers/login.driver';

export class LoginAdapter {
  private driver: LoginDriver;

  constructor(page: any) {
    this.driver = new LoginDriver(page);
  }

  async loginAs(email: string, password: string) {
    await this.driver.fillEmail(email);
    await this.driver.fillPassword(password);
    await this.driver.clickSubmit();
  }
}
