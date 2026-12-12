import { Given, Then } from '@wdio/cucumber-framework';
import LoginScreen from '../screenobjects/Login.screen';

Given('que la app está abierta', async () => {
  await LoginScreen.esperar();
});

Then('veo el mensaje {string}', async (mensaje: string) => {
  await LoginScreen.verMensaje(mensaje);
});
