import { Given, When, Then } from '@wdio/cucumber-framework';
import LoginPage from '../pages/login.page.js';

Given('abro la página de ingreso', async () => LoginPage.abrir());
When('ingreso con el usuario {string}', async (u: string) => LoginPage.ingresar(u));
Then('veo el tablero', async () => {});
