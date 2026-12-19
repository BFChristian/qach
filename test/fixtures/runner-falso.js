#!/usr/bin/env node
// Runner falso para tests: simula una corrida y escribe resultados de Allure. Nunca corre nada real.
// Variables: FALSO_MS (duración), FALSO_FALLA (regex: fallan siempre), FALSO_REINTENTO (regex: fallan y después pasan),
// FALSO_MARCAS (archivo donde registra inicio/fin para verificar paralelismo),
// FALSO_ARCHIVO_REINTENTO (los demás se repiten: simula el reintento del archivo entero, como specFileRetries).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { parsearFeature, variantes } from '../../src/gherkin.js';

const args = process.argv.slice(2);
const specs = args.filter((a) => /\.feature(:\d+)?$/.test(a));
const out = process.env.QACH_ALLURE_DIR;
fs.mkdirSync(out, { recursive: true });
const ms = Number(process.env.FALSO_MS ?? 200);
const falla = process.env.FALSO_FALLA ? new RegExp(process.env.FALSO_FALLA) : null;
const reintento = process.env.FALSO_REINTENTO ? new RegExp(process.env.FALSO_REINTENTO) : null;
const marcas = process.env.FALSO_MARCAS;
const marcar = (m) => marcas && fs.appendFileSync(marcas, `${m} ${process.env.QACH_RUN} ${Date.now()}\n`);

marcar('inicio');
process.on('SIGTERM', () => {
  marcar('cancelado');
  process.exit(143);
});
console.log(`Runner falso · app ${process.env.QACH_APP_VERSION ?? '-'} · build ${process.env.QACH_BUILD}`);
console.log(`Args: ${JSON.stringify(args)}`);
if (args.includes('--bs')) console.log('BrowserStack build: https://automate.browserstack.com/dashboard/v2/builds/abc123def');
await new Promise((r) => setTimeout(r, ms));

let fallo = false;
let t = Date.now();
for (const spec of specs) {
  const ruta = spec.split(/:(?=\d+$)/)[0];
  const f = parsearFeature(fs.readFileSync(ruta, 'utf8'), ruta);
  for (const e of f.escenarios) {
    for (const v of variantes(e)) {
      const historyId = crypto.createHash('md5').update(ruta + v.nombre).digest('hex');
      const escribir = (status, message) => {
        const uuid = crypto.randomUUID();
        const attachments = [];
        if (status !== 'passed') {
          const png = `${uuid}-attachment.png`;
          fs.writeFileSync(path.join(out, png), 'png-falso');
          attachments.push({ name: 'captura', source: png, type: 'image/png' });
        }
        fs.writeFileSync(
          path.join(out, `${uuid}-result.json`),
          JSON.stringify({
            uuid,
            historyId,
            name: v.nombre,
            fullName: `${f.nombre}: ${v.nombre}`,
            status,
            statusDetails: message ? { message, trace: `Error: ${message}\n    at World.<anonymous> (test/steps/x.steps.ts:10:5)` } : {},
            start: t++,
            stop: t++,
            labels: [{ name: 'feature', value: f.nombre }, ...[...f.tags, ...e.tags].map((x) => ({ name: 'tag', value: x }))],
            parameters: [...Object.entries(v.valores).map(([name, value]) => ({ name, value })), ...(args.includes('--bs') ? [{ name: 'device', value: 'Teléfono de prueba' }] : [])],
            steps: status === 'passed' ? [] : [{ name: v.pasos.at(-1)?.texto ?? 'paso', status }],
            attachments,
          }),
        );
      };
      if (reintento?.test(v.nombre)) {
        escribir('failed', 'element ("~boton") still not displayed after 10000ms');
        escribir('passed');
      } else if (falla?.test(v.nombre)) {
        escribir('failed', 'element ("~comprobante") still not displayed after 10000ms');
        fallo = true;
      } else {
        escribir('passed');
        if (process.env.FALSO_ARCHIVO_REINTENTO) escribir('passed');
      }
    }
  }
}
marcar('fin');
process.exit(fallo ? 1 : 0);
