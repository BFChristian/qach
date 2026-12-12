import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { repoTemporal, qach, texto, git } from '../helpers.js';
import { EXIT } from '../../src/salida.js';

test('validar --changed: solo los cambios, con errores que frenan', async () => {
  const dir = repoTemporal('mobile');
  await qach(dir, ['install']);
  assert.match(texto(await qach(dir, ['validar', '--changed'])), /No hay archivos de tests cambiados/);
  fs.appendFileSync(
    path.join(dir, 'test/features/pagos/transferencia.feature'),
    `
  @ABC-1102
  Scenario: Transferencia sin saldo
    Given que la app está abierta
    When transfiero 999999 a la cuenta "Ahorro"
    Then veo el aviso de saldo insuficiente
`,
  );
  fs.writeFileSync(path.join(dir, 'test/steps/nuevo.spec.ts'), "it.only('x', () => {});\n");
  const r = await qach(dir, ['validar', '--changed']);
  assert.equal(r.codigo, EXIT.FALLA, texto(r));
  assert.match(texto(r), /\[step-indefinido\] test\/features\/pagos\/transferencia\.feature:\d+ Paso sin step definition: "veo el aviso de saldo insuficiente"/);
  assert.match(texto(r), /\[spec-nuevo\] test\/steps\/nuevo\.spec\.ts/);
  assert.match(texto(r), /\[only-skip\]/);
  assert.doesNotMatch(texto(r), /alta\.feature/);
});

test('auditar: repo completo, informe y --since ultima', async () => {
  const dir = repoTemporal('mobile');
  await qach(dir, ['install']);
  const r = await qach(dir, ['auditar']);
  assert.equal(r.codigo, EXIT.OK, texto(r));
  const t = texto(r);
  assert.match(t, /\[step-sin-uso\] test\/steps\/clientes\.steps\.ts:\d+ Sin uso: paso que nadie usa/);
  assert.match(t, /\[po-sin-uso\] test\/screenobjects\/Huerfano\.screen\.ts/);
  assert.match(t, /\[espera-fija\] test\/steps\/clientes\.steps\.ts/);
  assert.match(t, /Informe: \.qach\/auditorias\/.*\.md/);
  const informes = fs.readdirSync(path.join(dir, '.qach/auditorias')).filter((f) => f.endsWith('.md'));
  assert.equal(informes.length, 1);

  const sinCambios = await qach(dir, ['auditar', '--since', 'ultima']);
  assert.match(texto(sinCambios), /cambios desde [0-9a-f]{8} \(0 archivos\)\): 0 errores · 0 avisos/);
  fs.writeFileSync(path.join(dir, 'test/steps/pagos.steps.ts'), "import { Then } from '@wdio/cucumber-framework';\nThen('veo el comprobante', async () => { const password = 'abc12345'; });\n");
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'pagos');
  const conCambios = await qach(dir, ['auditar', '--since', 'ultima']);
  assert.equal(conCambios.codigo, EXIT.FALLA);
  assert.match(texto(conCambios), /\[credencial\] test\/steps\/pagos\.steps\.ts:2/);
  assert.match(texto(conCambios), /\[step-duplicado\] test\/steps\/pagos\.steps\.ts:2/);
  assert.doesNotMatch(texto(conCambios), /Huerfano/);
});

test('cobertura: camino, objeto de prueba y sin cobertura', async () => {
  const dir = repoTemporal('mobile');
  await qach(dir, ['install']);
  const r = await qach(dir, ['cobertura', 'que la app está abierta', 'transfiero 50 a la cuenta "Corriente"', 'veo el aviso de saldo insuficiente']);
  const t = texto(r);
  assert.match(t, /1\. "que la app está abierta" → objeto de prueba\? mismo paso en 3 escenario\(s\): test\/features\/clientes\/alta\.feature:5 \(Background\) · test\/features\/pagos\/transferencia\.feature:6/);
  assert.match(t, /2\. .* → camino: test\/steps\/clientes\.steps\.ts:\d+ · usado en 1 paso/);
  assert.match(t, /3\. .* → sin cobertura/);
});
