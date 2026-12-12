import { When, Then } from '@wdio/cucumber-framework';

When('completo el formulario de alta con {string} y {string}', async (nombre: string, apellido: string) => {
  void nombre;
  void apellido;
});

When(/^elijo un plazo de (\d+) días$/, async (plazo: string) => {
  void plazo;
});

Then('veo el resumen del plazo', async () => {});

When('transfiero {int} a la cuenta {string}', async () => {});

Then('veo el comprobante', async () => {
  await browser.pause(3000);
});

Then('paso que nadie usa', async () => {});
