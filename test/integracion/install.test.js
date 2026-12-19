import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { repoTemporal, qach, gitStatus, texto } from '../helpers.js';
import { EXIT } from '../../src/salida.js';

test('install en mobile: detecta rutas desde la conf, pregunta lo que falta y es idempotente', async () => {
  const dir = repoTemporal('mobile');
  const r1 = await qach(dir, ['install']);
  assert.equal(r1.codigo, EXIT.PREGUNTAR, texto(r1));
  assert.match(texto(r1), /PREGUNTA: app\.default/);
  const config = JSON.parse(fs.readFileSync(path.join(dir, '.qach/config.json'), 'utf8'));
  assert.equal(config.stack, 'wdio-cucumber');
  assert.equal(config.plataforma, 'mobile');
  assert.deepEqual(config.rutas.features, ['test/features']);
  assert.deepEqual(config.rutas.steps, ['test/steps']);
  assert.deepEqual(config.rutas.pageObjects, ['test/screenobjects']);
  assert.deepEqual(Object.keys(config.targets).sort(), ['browserstack', 'local']);
  assert.equal(config.targets.browserstack.paralelo, 2);
  assert.equal(config.targetDefault, 'browserstack');
  // La variable de la capability de la app de BrowserStack, no la de la versión de la plataforma.
  assert.equal(config.app.variable, 'BS_APP_URL');
  assert.equal(config.wdio.estiloImport, 'sin-extension');

  const set = await qach(dir, ['config', 'set', 'app.default', '1.0.0']);
  assert.equal(set.codigo, EXIT.OK);
  const r2 = await qach(dir, ['install']);
  assert.equal(r2.codigo, EXIT.OK, texto(r2));
  const antes = fs.readFileSync(path.join(dir, '.qach/config.json'), 'utf8');
  const r3 = await qach(dir, ['install']);
  assert.equal(r3.codigo, EXIT.OK);
  assert.match(texto(r3), /Sin cambios/);
  assert.equal(fs.readFileSync(path.join(dir, '.qach/config.json'), 'utf8'), antes);
  assert.equal(gitStatus(dir), '', 'git status no debe mostrar archivos de qach');
});

test('install con scripts en package.json: targets, tags y variables de los scripts, sin confs de Mocha ni falsos BrowserStack', async () => {
  const dir = repoTemporal('scripts');
  const r = await qach(dir, ['install']);
  assert.equal(r.codigo, EXIT.OK, texto(r));
  const config = JSON.parse(fs.readFileSync(path.join(dir, '.qach/config.json'), 'utf8'));
  assert.equal(config.stack, 'wdio-cucumber');
  assert.deepEqual(config.targets, {
    browserstack: {
      conf: 'wdio.cucumber.conf.ts',
      paralelo: 2,
      browserstack: true,
      exportacion: 'esm',
      tags: 'not @wip and not @manual',
      variables: { SESSION_MODE: 'per-scenario' },
    },
    local: { conf: 'wdio.local.cucumber.conf.ts', paralelo: 1, browserstack: false, exportacion: 'esm', tags: 'not @wip and not @manual' },
  });
  assert.equal(config.targetDefault, 'browserstack');
  assert.deepEqual(config.rutas.features, ['test/features']);
  assert.deepEqual(config.rutas.steps, ['test/steps']);
  assert.equal(config.app.variable, 'BS_APP_ID');
  // La versión activa en el .env alcanza: no se pregunta app.default.
  assert.match(texto(r), /app: BS_APP_ID = 2\.1\.0 \(la activa en \.env\)/);
  assert.match(texto(r), /browserstack: tags not @wip and not @manual · SESSION_MODE=per-scenario \(en cada corrida\)/);
  assert.match(texto(r), /No son targets \(framework mocha\): wdio\.android\.conf\.ts/);
  assert.doesNotMatch(texto(r), /PREGUNTA: app\.default/);
  // El @wip del feature no cuenta: los tags del target se aplican también al contar.
  const plan = await qach(dir, ['run', 'inicio', '--dry-run']);
  assert.match(texto(plan), /PREGUNTA: Corro "Inicio de sesión" \(1 escenario\) con la app 2\.1\.0 \(la activa en \.env\)\. ¿browserstack o local\?/);
  assert.match(texto(plan), /--cucumberOpts\.tags 'not @wip and not @manual'|--cucumberOpts\.tags "not @wip and not @manual"/);
});

test('adaptación a web, playwright (api) y genérico', async () => {
  const web = repoTemporal('web');
  await qach(web, ['install']);
  let c = JSON.parse(fs.readFileSync(path.join(web, '.qach/config.json'), 'utf8'));
  assert.equal(c.stack, 'wdio-cucumber');
  assert.equal(c.plataforma, 'web');
  assert.deepEqual(c.rutas.features, ['features']);
  assert.deepEqual(c.rutas.steps, ['step-definitions']);
  assert.equal(c.wdio.estiloImport, 'js');
  assert.deepEqual(c.rutas.pageObjects, ['pages']);
  assert.equal(c.allure.reporter, true);

  const pw = repoTemporal('playwright');
  const rpw = await qach(pw, ['install']);
  assert.equal(rpw.codigo, EXIT.OK, texto(rpw));
  c = JSON.parse(fs.readFileSync(path.join(pw, '.qach/config.json'), 'utf8'));
  assert.equal(c.stack, 'playwright');
  assert.equal(c.plataforma, 'api');
  assert.deepEqual(c.rutas.tests, ['tests']);
  assert.equal(c.allure.reporter, true);
  assert.match(texto(rpw), /Allure: (npx allure|allure|resultados sí, sin CLI)/);

  const gen = repoTemporal('generico');
  const rg = await qach(gen, ['install']);
  assert.equal(rg.codigo, EXIT.OK, texto(rg));
  c = JSON.parse(fs.readFileSync(path.join(gen, '.qach/config.json'), 'utf8'));
  assert.equal(c.stack, 'generico');
  assert.equal(c.targets.local.comando, 'npm test -- {spec}');
  for (const d of [web, pw, gen]) assert.equal(gitStatus(d), '');
});

test('mapa, conocimiento y su vigencia', async () => {
  const dir = repoTemporal('mobile');
  await qach(dir, ['install']);
  const m = await qach(dir, ['map']);
  assert.equal(m.codigo, EXIT.OK);
  assert.match(texto(m), /2 features · 5 escenarios · 8 steps · 2 page objects/);
  assert.match(texto(m), /Conocimiento: falta/);
  const g = await qach(dir, ['knowledge', 'save'], { stdin: '# Conocimiento\n- stack wdio' });
  assert.equal(g.codigo, EXIT.OK, texto(g));
  assert.match(texto(await qach(dir, ['knowledge', 'status'])), /vigente/);
  fs.writeFileSync(path.join(dir, 'test/features/nuevo.feature'), 'Feature: Nuevo\n');
  assert.match(texto(await qach(dir, ['knowledge', 'status'])), /desactualizado/);
  const largo = Array.from({ length: 200 }, (_, i) => `l${i}`).join('\n');
  assert.equal((await qach(dir, ['knowledge', 'save'], { stdin: largo })).codigo, EXIT.USO);
});

test('mapa: Allure con reporter y sin CLI no sale como no detectado', async () => {
  const dir = repoTemporal('web');
  await qach(dir, ['install']);
  const m = await qach(dir, ['map']);
  assert.equal(m.codigo, EXIT.OK, texto(m));
  assert.match(texto(m), /Allure: (npx allure|allure|resultados sí, sin CLI)/);
});

test('fuera de un repo o sin instalar, guía con códigos de salida', async () => {
  const dir = repoTemporal('generico');
  const r = await qach(dir, ['map']);
  assert.equal(r.codigo, EXIT.PREGUNTAR);
  assert.match(texto(r), /qach install/);
  const u = await qach(dir, ['nada']);
  assert.equal(u.codigo, EXIT.USO);
});
