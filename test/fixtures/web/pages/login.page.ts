class LoginPage {
  async abrir() {
    await browser.url('/login');
  }

  async ingresar(usuario: string) {
    await $('#usuario').setValue(usuario);
  }
}

export default new LoginPage();
