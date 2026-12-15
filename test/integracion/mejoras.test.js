import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { repoTemporal, homeTemporal, qach, texto, gitStatus } from '../helpers.js';
import { buscarTests } from '../../src/buscar.js';
import { contextoRepo } from '../../src/config.js';
import { EXIT } from '../../src/salida.js';

test('mejoras documento: junta lo registrado dentro del repo sin ensuciar git', async () => {
  const dir = repoTemporal('mobile');
  const env = { QACH_HOME: homeTemporal() };
  await qach(dir, ['install'], { env });
  await qach(dir, ['decision', 'entrar por la pestaña Cuentas'], { env });
  const r = await qach(dir, ['upgrade'], { env });
  assert.equal(r.codigo, EXIT.OK, texto(r));
  const carpeta = path.join(dir, '.qach/mejoras');
  const [archivo] = fs.readdirSync(carpeta);
  assert.match(fs.readFileSync(path.join(carpeta, archivo), 'utf8'), /entrar por la pestaña Cuentas/);
  assert.equal(gitStatus(dir), '');
});

test('sinónimos y versión a evitar', async () => {
  const dir = repoTemporal('mobile');
  await qach(dir, ['install']);
  await qach(dir, ['config', 'set', 'sinonimos', '{"envio de plata":["transferencia"]}']);
  assert.equal(buscarTests(contextoRepo(dir), 'envio de plata').estado, 'resuelto');
  await qach(dir, ['config', 'set', 'app.versiones', '{"9.9":{"valor":"id-9","evitarPara":["transferencia"]}}']);
  const args = ['run', 'transferencia', '--target', 'local', '--app', '9.9', '--dry-run'];
  const r = await qach(dir, args);
  assert.equal(r.codigo, EXIT.PREGUNTAR, texto(r));
  assert.match(texto(r), /marcada para evitar/);
});
