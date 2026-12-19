import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { repoTemporal, homeTemporal, qach, texto, gitStatus } from '../helpers.js';
import { buscarTests } from '../../src/buscar.js';
import { contextoRepo } from '../../src/config.js';
import { EXIT } from '../../src/salida.js';

test('mejoras documento: solo aprendizajes generales, sin datos del repo y sin ensuciar git', async () => {
  const dir = repoTemporal('mobile');
  const env = { QACH_HOME: homeTemporal() };
  await qach(dir, ['install'], { env });
  await qach(dir, ['decision', 'entrar por la pestaña Cuentas'], { env });
  await qach(dir, ['decision', 'Las confs envoltorio no se editan', '--scope', 'kit'], { env });
  const r = await qach(dir, ['upgrade'], { env });
  assert.equal(r.codigo, EXIT.OK, texto(r));
  const carpeta = path.join(dir, '.qach/mejoras');
  const [archivo] = fs.readdirSync(carpeta);
  const doc = fs.readFileSync(path.join(carpeta, archivo), 'utf8');
  assert.match(doc, /Las confs envoltorio no se editan/);
  // La navegación de la app es del repo: queda en qach improvements, no en el documento para el kit
  assert.doesNotMatch(doc, /pestaña Cuentas/);
  assert.match(texto(await qach(dir, ['improvements'], { env })), /Del repo \(1\)[\s\S]*pestaña Cuentas/);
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
