class LoginScreen {
  async esperar() {
    await $('~login').waitForDisplayed();
  }

  async verMensaje(texto: string) {
    await expect($(`android=new UiSelector().text("${texto}")`)).toBeDisplayed();
  }
}

export default new LoginScreen();
