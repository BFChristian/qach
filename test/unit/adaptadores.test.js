import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as wdio from '../../src/adaptadores/wdio.js';
import * as playwright from '../../src/adaptadores/playwright.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'qach-adap-'));

test('wdio: import según el estilo del repo y CJS/ESM', () => {
  const base = { target: 'browserstack', specs: ['test/features/a.feature'], tags: '@ABC-1', runId: 'r-1a2b' };
  const ts = (estilo) => wdio.preparar({ ...base, config: { wdio: { estiloImport: estilo } }, t: { conf: 'config/wdio.bs.conf.ts' } });
  assert.match(ts('sin-extension').wrapper.contenido, /import \{ config as base \} from '\.\/wdio\.bs\.conf';/);
  assert.match(ts('js').wrapper.contenido, /from '\.\/wdio\.bs\.conf\.js';/);
  assert.match(ts('ts').wrapper.contenido, /from '\.\/wdio\.bs\.conf\.ts';/);
  assert.match(ts(null).wrapper.contenido, /^\/\/ @ts-nocheck\n/);
  const r = ts('sin-extension');
  assert.equal(r.wrapper.ruta, 'config/.qach-r-1a2b.wdio.bs.conf.ts');
  assert.deepEqual(r.argv, ['npx', 'wdio', 'run', 'config/.qach-r-1a2b.wdio.bs.conf.ts', '--spec', 'test/features/a.feature', '--cucumberOpts.tags', '@ABC-1']);
  const cjs = wdio.preparar({ ...base, config: {}, t: { conf: 'wdio.conf.js', exportacion: 'cjs' } });
  assert.match(cjs.wrapper.contenido, /const \{ config: base \} = require\('\.\/wdio\.conf\.js'\);[\s\S]*exports\.config = config;/);
  assert.throws(() => wdio.preparar({ ...base, config: {}, t: {} }), /no tiene conf/);
});

test('wdio: el envoltorio cambia solo outputDir de Allure y conserva capabilities y build del repo', async () => {
  const dir = tmp();
  fs.writeFileSync(
    path.join(dir, 'wdio.bs.conf.mjs'),
    `export const config = {
  services: ['browserstack'],
  reporters: ['spec', ['allure', { outputDir: 'allure-results', disableWebdriverStepsReporting: true }]],
  capabilities: [{ platformName: 'Android', 'appium:app': 'bs://abc123', 'bstack:options': { deviceName: 'Pixel', buildName: 'proyecto-uat-' + Date.now() } }],
  maxInstances: 3,
};\n`,
  );
  const { wrapper } = wdio.preparar({ config: {}, target: 'bs', t: { conf: 'wdio.bs.conf.mjs' }, specs: [], runId: 'r-9' });
  fs.writeFileSync(path.join(dir, path.basename(wrapper.ruta)), wrapper.contenido);
  process.env.QACH_ALLURE_DIR = '/tmp/qach/r-9/allure-results';
  process.env.QACH_BUILD = 'qach alta r-9';
  const { config: base } = await import(pathToFileURL(path.join(dir, 'wdio.bs.conf.mjs')).href);
  const { config } = await import(pathToFileURL(path.join(dir, path.basename(wrapper.ruta))).href);
  assert.deepEqual(config.reporters, ['spec', ['allure', { outputDir: '/tmp/qach/r-9/allure-results', disableWebdriverStepsReporting: true }]]);
  // El nombre de build lo arma la conf del repo (acá, con su sello de hora); qach no lo pisa ni le agrega la app.
  assert.equal(config.capabilities, base.capabilities);
  assert.match(config.capabilities[0]['bstack:options'].buildName, /^proyecto-uat-\d+$/);
  assert.doesNotMatch(wrapper.contenido, /buildName|QACH_BUILD|capabilities/);
  assert.equal(config.maxInstances, 3);
  delete process.env.QACH_ALLURE_DIR;
  delete process.env.QACH_BUILD;
});

test('playwright: config envoltorio con resultsDir propio y --grep', async () => {
  const r = playwright.preparar({ t: { conf: 'playwright.config.mjs' }, specs: ['tests/api.spec.ts'], tags: '@humo', runId: 'r-7' });
  assert.deepEqual(r.argv, ['npx', 'playwright', 'test', '--config', '.qach-r-7.playwright.config.mjs', 'tests/api.spec.ts', '--grep', '@humo']);
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'playwright.config.mjs'), "export default { testDir: './tests', reporter: [['list'], ['allure-playwright', { detail: true }]] };\n");
  fs.writeFileSync(path.join(dir, r.wrapper.ruta), r.wrapper.contenido);
  process.env.QACH_ALLURE_DIR = '/tmp/qach/r-7/allure-results';
  const { default: conf } = await import(pathToFileURL(path.join(dir, r.wrapper.ruta)).href);
  assert.deepEqual(conf.reporter, [['list'], ['allure-playwright', { detail: true, resultsDir: '/tmp/qach/r-7/allure-results' }]]);
  assert.equal(conf.testDir, './tests');
  delete process.env.QACH_ALLURE_DIR;
  assert.deepEqual(playwright.preparar({ t: {}, specs: ['a.spec.ts'], runId: 'r-8' }), { argv: ['npx', 'playwright', 'test', 'a.spec.ts'], wrapper: null });
});
