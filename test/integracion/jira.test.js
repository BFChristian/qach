import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { repoTemporal, qach, texto, FIXTURES, gitStatus } from '../helpers.js';
import { EXIT } from '../../src/salida.js';

const RUNNER = path.join(FIXTURES, 'runner-falso.js');
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

async function preparar() {
  const dir = repoTemporal('mobile');
  await qach(dir, ['install']);
  for (const [k, v] of [
    ['app.default', '1.0.0'],
    ['allure.comando', 'null'],
    ['jira.ambiente', 'UAT'],
    ['targets.browserstack.comando', `node ${RUNNER} {spec} --bs`],
  ])
    await qach(dir, ['config', 'set', k, v]);
  return dir;
}

async function correr(dir, consulta, env) {
  const plan = await qach(dir, ['run', consulta, '--target', 'bs', '--app', 'default', '--dry-run']);
  assert.equal(plan.codigo, EXIT.OK, texto(plan));
  const id = /Plan (p-[0-9a-f]+)/.exec(texto(plan))[1];
  const r = await qach(dir, ['run', '--plan', id], { env: { QACH_TICK_MS: '50', FALSO_MS: '100', ...env } });
  assert.equal(r.codigo, EXIT.OK, texto(r));
}

async function esperarFin(dir) {
  for (let i = 0; i < 300; i++) {
    if (!fs.existsSync(path.join(dir, '.qach/runs/activo.json'))) {
      await esperar(300); // el supervisor termina el reporte final
      return;
    }
    await esperar(100);
  }
  throw new Error('no terminó');
}

const DESCRIPCION = `Descripción de la historia escrita a mano.

| Feature | Resultado | App | Fecha | Build |
|---|---|---|---|---|
| vieja | ✅ 1/1 | 0.9.0 | 01/12/2026 | - |

Adjuntar \`ABC-101_allure.html\`

### Transferencia entre cuentas (ABC-102) · App 0.9.0 · UAT · 01/12/2026
Resultado: 1/1 OK en el 1er intento

| Caso | Escenario | Resultado |
|---|---|---|
| ABC-1101 | Transferencia exitosa | ✅ |

Evidencia: ver Allure adjunto
Nota manual pegada debajo.`;

test('texto de Jira apilado por issue: formato, fusión, re-corridas, títulos, importar y bug', async () => {
  const dir = await preparar();
  // Las corridas de un mismo lote comparten el entorno con que se lanzó el supervisor (la primera).
  const env = { FALSO_REINTENTO: 'plazo de 60', FALSO_FALLA: 'Transferencia exitosa' };
  await correr(dir, 'alta cliente', env);
  await correr(dir, 'transferencia', env);
  await esperarFin(dir);

  const sinKey = await qach(dir, ['jira']);
  assert.equal(sinKey.codigo, EXIT.PREGUNTAR);
  assert.match(texto(sinKey), /sugerido por la rama: ABC-101/);

  const j = await qach(dir, ['jira', 'ABC-101', '--mostrar']);
  assert.equal(j.codigo, EXIT.OK, texto(j));
  const t = texto(j);
  assert.match(t, /\| Feature \| Resultado \| App \| Fecha \| Build \|/);
  assert.match(t, /\| Alta de cliente \(ABC-101\) \| ✅ 4\/4 \| 1\.0\.0 \|/);
  assert.match(t, /Adjuntar `ABC-101_allure\.html`/);
  assert.match(t, /### Alta de cliente \(ABC-101\) · App 1\.0\.0 · UAT · \d\d\/\d\d\/\d{4}/);
  assert.match(t, /Resultado: 4\/4 OK \(1 con reintento\)/);
  assert.match(t, /\| ABC-1002 \| Alta con plazo de 30 \/ 60 \/ 90 días \| ✅ \(↻ 60 días\) \|/);
  assert.match(t, /Usuarios: ABC-1002 \(30 días\) — U-0001 · ABC-1002 \(60 días\) — U-0002/);
  assert.match(t, /Resultado: 0\/1 OK · 1 con falla/);
  assert.match(t, /Fallas: Elemento no encontrado \(selector o espera\) \(1\): ABC-1101/);
  assert.match(t, /Evidencia: \[build\]\(https:\/\/automate\.browserstack\.com/);

  // Permiso: solo se edita lo que creó el usuario; sin permiso registrado no hay fusión
  const sinPermiso = await qach(dir, ['jira', 'ABC-101', '--fusionar', '-'], { stdin: DESCRIPCION });
  assert.equal(sinPermiso.codigo, EXIT.PREGUNTAR, texto(sinPermiso));
  assert.match(texto(sinPermiso), /--permiso <accountId>/);
  const sinCuenta = await qach(dir, ['jira', 'ABC-101', '--permiso', '557058:producto']);
  assert.equal(sinCuenta.codigo, EXIT.PREGUNTAR);
  assert.match(texto(sinCuenta), /atlassianUserInfo → qach config set jira\.cuenta/);
  await qach(dir, ['config', 'set', 'jira.cuenta', '557058:yo']);
  const ajeno = await qach(dir, ['jira', 'ABC-101', '--permiso', '557058:producto']);
  assert.equal(ajeno.codigo, EXIT.FALLA);
  assert.match(texto(ajeno), /Ajeno: ABC-101 lo creó otra persona → no se edita/);
  const fusionAjena = await qach(dir, ['jira', 'ABC-101', '--fusionar', '-'], { stdin: DESCRIPCION });
  assert.equal(fusionAjena.codigo, EXIT.USO);
  assert.match(texto(fusionAjena), /su descripción no se edita.*--comentario/);
  assert.ok(!fs.existsSync(path.join(dir, '.qach/jira/ABC-101.fusionado.md')));
  // En lo ajeno, la evidencia va como comentario
  const com = await qach(dir, ['jira', 'ABC-101', '--comentario']);
  assert.equal(com.codigo, EXIT.OK, texto(com));
  assert.match(texto(com), /Comentario para ABC-101: 2 features/);
  const comentario = fs.readFileSync(path.join(dir, '.qach/jira/ABC-101.comentario.md'), 'utf8');
  assert.match(comentario, /^\*\*Evidencia de ejecución\*\* · \d\d\/\d\d\/\d{4} \d\d:\d\d\n\n\| Feature \| Resultado/);
  assert.match(comentario, /### Alta de cliente \(ABC-101\)/);
  assert.doesNotMatch(comentario, /Descripción de la historia escrita a mano/);
  const editable = await qach(dir, ['jira', 'ABC-101', '--permiso', '557058:yo']);
  assert.equal(editable.codigo, EXIT.OK);
  assert.match(texto(editable), /Editable: ABC-101 lo creaste vos/);

  // Fusión: conserva lo manual y reemplaza solo el feature corrido
  const f = await qach(dir, ['jira', 'ABC-101', '--fusionar', '-'], { stdin: DESCRIPCION });
  assert.equal(f.codigo, EXIT.OK, texto(f));
  const fus = fs.readFileSync(path.join(dir, '.qach/jira/ABC-101.fusionado.md'), 'utf8');
  assert.ok(fus.startsWith('Descripción de la historia escrita a mano.'));
  assert.match(fus, /Nota manual pegada debajo\./);
  assert.doesNotMatch(fus, /App 0\.9\.0/);
  assert.doesNotMatch(fus, /\| vieja \|/);
  assert.match(fus, /### Transferencia entre cuentas \(ABC-102\) · App 1\.0\.0/);
  assert.match(fus, /### Alta de cliente \(ABC-101\)/);
  assert.ok(fus.indexOf('Transferencia entre cuentas (ABC-102) · App 1.0.0') < fus.indexOf('Nota manual pegada debajo.'));
  assert.equal(await qach(dir, ['jira', 'ABC-101', '--aplicado']).then((r) => r.codigo), EXIT.OK);

  // Títulos en español: se guardan una vez y la fusión sigue encontrando la sección vieja
  const pend = await qach(dir, ['titulos', 'pendientes', 'ABC-101']);
  assert.match(texto(pend), /"Transferencia entre cuentas": ""/);
  await qach(dir, ['titulos', 'set'], { stdin: JSON.stringify({ 'Transferencia entre cuentas': 'Transferencia entre cuentas propias' }) });

  // Re-corrida: el lote nuevo se asocia al issue una vez y el texto se regenera solo al terminar
  await correr(dir, 'transferencia', {});
  const asociar = await qach(dir, ['jira', 'ABC-101']);
  assert.match(texto(asociar), /Todavía no hay corridas terminadas|Texto de ABC-101/);
  await esperarFin(dir);
  const md = fs.readFileSync(path.join(dir, '.qach/jira/ABC-101.md'), 'utf8');
  assert.match(md, /### Transferencia entre cuentas propias \(ABC-102\)/);
  assert.match(md, /Resultado: 1\/1 OK en el 1er intento/);
  assert.match(md, /❌ \d\d\/\d\d \d\d:\d\d → ✅ \d\d\/\d\d \d\d:\d\d/);
  const f2 = await qach(dir, ['jira', 'ABC-101', '--fusionar', path.join(dir, '.qach/jira/ABC-101.fusionado.md')]);
  assert.match(texto(f2), /1 reemplazadas · 0 agregadas · 1 sin tocar/);
  const fus2 = fs.readFileSync(path.join(dir, '.qach/jira/ABC-101.fusionado.md'), 'utf8');
  assert.match(fus2, /### Transferencia entre cuentas propias \(ABC-102\)/);
  assert.equal((fus2.match(/### Transferencia/g) ?? []).length, 1);
  assert.match(fus2, /Nota manual pegada debajo\./);
  // El comentario de una re-corrida lleva solo lo corrido desde la última vez
  const com2 = await qach(dir, ['jira', 'ABC-101', '--comentario']);
  assert.match(texto(com2), /Comentario para ABC-101: 1 features \(los corridos desde la última vez\)/);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, '.qach/jira/ABC-101.comentario.md'), 'utf8'), /### Alta de cliente/);

  // Importar corridas hechas por fuera
  const externo = fs.mkdtempSync(path.join(os.tmpdir(), 'qach-ext-'));
  const antes = new Date(Date.now() - 1000);
  execFileSync('node', [RUNNER, 'test/features/clientes/alta.feature'], { cwd: dir, env: { ...process.env, QACH_ALLURE_DIR: externo, FALSO_MS: '10', QACH_RUN: 'ext' } });
  const hora = `${String(antes.getHours()).padStart(2, '0')}:${String(antes.getMinutes()).padStart(2, '0')}`;
  const imp = await qach(dir, ['importar', '--results', externo, '--since', hora, '--jira', 'ABC-101']);
  assert.equal(imp.codigo, EXIT.OK, texto(imp));
  assert.match(texto(imp), /test\/features\/clientes\/alta\.feature: 4\/4 OK/);
  assert.match(texto(imp), /Texto de ABC-101 actualizado/);

  // Borrador de bug desde la corrida fallida
  const lotes = fs.readdirSync(path.join(dir, '.qach/runs')).filter((d) => d.startsWith('l-'));
  let fallida;
  for (const l of lotes) {
    for (const r of fs.readdirSync(path.join(dir, '.qach/runs', l)).filter((d) => d.startsWith('r-'))) {
      const run = JSON.parse(fs.readFileSync(path.join(dir, '.qach/runs', l, r, 'run.json'), 'utf8'));
      if (run.estado === 'falla') fallida = run.id;
    }
  }
  const b = await qach(dir, ['bug', fallida]);
  assert.equal(b.codigo, EXIT.OK, texto(b));
  assert.match(texto(b), /1\. Given que la app está abierta/);
  assert.match(texto(b), /\| Causa probable \| Elemento no encontrado/);
  assert.match(texto(b), /- veo el comprobante/);
  assert.equal(gitStatus(dir), '');
});

test('desinstalación: conserva evidencia por defecto y con --todo no deja rastros', async () => {
  const dir = await preparar();
  await correr(dir, 'alta cliente', {});
  await esperarFin(dir);
  const u = await qach(dir, ['uninstall']);
  assert.equal(u.codigo, EXIT.OK, texto(u));
  assert.ok(fs.existsSync(path.join(dir, '.qach/runs')));
  assert.ok(!fs.existsSync(path.join(dir, '.qach/config.json')));
  assert.equal(gitStatus(dir), '');
  const u2 = await qach(dir, ['uninstall', '--todo']);
  assert.equal(u2.codigo, EXIT.OK);
  assert.ok(!fs.existsSync(path.join(dir, '.qach')));
  assert.doesNotMatch(fs.readFileSync(path.join(dir, '.git/info/exclude'), 'utf8'), /qach/);
  assert.equal(gitStatus(dir), '');
});
