import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { repoTemporal, qach, texto, FIXTURES, gitStatus } from '../helpers.js';
import { EXIT } from '../../src/salida.js';
import { vivo } from '../../src/util/proc.js';

const RUNNER = path.join(FIXTURES, 'runner-falso.js');
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

async function preparar({ paraleloBs = 2 } = {}) {
  const dir = repoTemporal('mobile');
  await qach(dir, ['install']);
  await qach(dir, ['config', 'set', 'app.default', '1.0.0']);
  await qach(dir, ['config', 'set', 'targets.local.comando', `node ${RUNNER} {spec}`]);
  await qach(dir, ['config', 'set', 'targets.browserstack.comando', `node ${RUNNER} {spec} --bs`]);
  await qach(dir, ['config', 'set', 'targets.browserstack.paralelo', String(paraleloBs)]);
  await qach(dir, ['config', 'set', 'allure.comando', 'null']);
  const marcas = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'qach-marcas-')), 'marcas.txt');
  const notif = path.join(path.dirname(marcas), 'notif.txt');
  return { dir, marcas, notif };
}

const envBase = (extra) => ({ QACH_TICK_MS: '50', ...extra });

async function planYLanzar(dir, consulta, target, env, extra = []) {
  const plan = await qach(dir, ['run', consulta, '--target', target, '--app', 'default', '--dry-run', ...extra]);
  assert.equal(plan.codigo, EXIT.OK, texto(plan));
  const id = /Plan (p-[0-9a-f]+)/.exec(texto(plan))[1];
  const lanz = await qach(dir, ['run', '--plan', id], { env });
  assert.equal(lanz.codigo, EXIT.OK, texto(lanz));
  return { plan, lanz };
}

async function esperarFinLote(dir, timeout = 25000) {
  const activo = path.join(dir, '.qach/runs/activo.json');
  const limite = Date.now() + timeout;
  while (Date.now() < limite) {
    if (!fs.existsSync(activo)) {
      const lote = fs
        .readdirSync(path.join(dir, '.qach/runs'))
        .filter((d) => d.startsWith('l-'))
        .map((d) => JSON.parse(fs.readFileSync(path.join(dir, '.qach/runs', d, 'lote.json'), 'utf8')))
        .sort((a, b) => a.creado.localeCompare(b.creado))
        .at(-1);
      if (lote?.estado === 'terminado' && fs.existsSync(path.join(dir, '.qach/runs', lote.id, 'reporte.md'))) return lote;
    }
    await esperar(100);
  }
  throw new Error('El lote no terminó a tiempo');
}

const corridas = (dir, loteId) =>
  fs
    .readdirSync(path.join(dir, '.qach/runs', loteId))
    .filter((d) => d.startsWith('r-'))
    .map((d) => JSON.parse(fs.readFileSync(path.join(dir, '.qach/runs', loteId, d, 'run.json'), 'utf8')));

test('dry-run sin target: un plan por target y una sola pregunta con feature, escenarios y versión', async () => {
  const { dir } = await preparar();
  const sin = await qach(dir, ['run', 'alta cliente', '--dry-run']);
  assert.equal(sin.codigo, EXIT.PREGUNTAR, texto(sin));
  assert.match(texto(sin), /PREGUNTA: Corro "Alta de cliente" \(4 escenarios\) con la app 1\.0\.0 \(app\.default\)\. ¿(browserstack o local|local o browserstack)\?/);
  const ids = Object.fromEntries([...texto(sin).matchAll(/(browserstack|local) → (p-[0-9a-f]+)/g)].map((m) => [m[1], m[2]]));
  assert.ok(ids.browserstack && ids.local, texto(sin));
  // La respuesta elige el plan; el otro se descarta al lanzar.
  const lanz = await qach(dir, ['run', '--plan', ids.local], { env: envBase() });
  assert.equal(lanz.codigo, EXIT.OK, texto(lanz));
  assert.ok(!fs.existsSync(path.join(dir, '.qach/planes', `${ids.browserstack}.json`)));
  await esperarFinLote(dir);

  const ok = await qach(dir, ['run', 'alta cliente', '--target', 'bs', '--app', '1.2.3', '--dry-run']);
  assert.equal(ok.codigo, EXIT.OK, texto(ok));
  assert.match(texto(ok), /test\/features\/clientes\/alta\.feature → browserstack · app 1\.2\.3 · 4 escenarios/);
  assert.match(texto(ok), /node .*runner-falso\.js test\/features\/clientes\/alta\.feature --bs/);
  assert.match(texto(ok), /BS_APP_URL=1\.2\.3/);
  assert.match(texto(ok), /Resumen: Corro "Alta de cliente" \(4 escenarios\) con la app 1\.2\.3 en browserstack\./);
  assert.match(texto(ok), /qach run --plan p-/);
  const sinDry = await qach(dir, ['run', 'alta cliente', '--target', 'bs']);
  assert.equal(sinDry.codigo, EXIT.USO);
  // Sin versión en ningún lado: se pregunta.
  await qach(dir, ['config', 'set', 'app.default', 'null']);
  const sinVersion = await qach(dir, ['run', 'alta cliente', '--target', 'bs', '--dry-run']);
  assert.equal(sinVersion.codigo, EXIT.PREGUNTAR);
  assert.match(texto(sinVersion), /¿Con qué versión de app\?/);
});

test('versión de la app desde el .env: la activa por defecto, el historial por nombre y nada más del archivo', async () => {
  const { dir } = await preparar();
  fs.writeFileSync(
    path.join(dir, '.env'),
    "SECRETO_KEY='no-mostrar'\n# la 1.1.0\n#BS_APP_URL='bs://viejo'\n# la 1.2.0\nBS_APP_URL='bs://nuevo'\nOTRA=1\n",
  );
  const r = await qach(dir, ['run', 'alta cliente', '--target', 'bs', '--dry-run']);
  assert.equal(r.codigo, EXIT.OK, texto(r));
  assert.match(texto(r), /→ browserstack · app 1\.2\.0/);
  assert.match(texto(r), /BS_APP_URL=bs:\/\/nuevo/);
  assert.match(texto(r), /con la app 1\.2\.0 \(la activa en \.env\)/);
  assert.doesNotMatch(texto(r), /no-mostrar|OTRA/);
  const vieja = await qach(dir, ['run', 'alta cliente', '--target', 'bs', '--app', '1.1.0', '--dry-run']);
  assert.match(texto(vieja), /BS_APP_URL=bs:\/\/viejo/);
  assert.match(texto(await qach(dir, ['status'])), /app 1\.2\.0 \(la activa en \.env\)/);
  assert.equal(fs.readFileSync(path.join(dir, '.env'), 'utf8').includes("BS_APP_URL='bs://nuevo'"), true);
});

test('tags y variables por target, ambiente con nombre, un escenario o una fila', async () => {
  const { dir } = await preparar();
  await qach(dir, ['config', 'set', 'targets.browserstack.tags', 'not @ABC-1002']);
  await qach(dir, ['config', 'set', 'targets.browserstack.variables', '{"AISLAMIENTO":"session"}']);
  const r = await qach(dir, ['run', 'alta cliente', '--target', 'bs', '--tags', '@smoke', '--dry-run']);
  assert.equal(r.codigo, EXIT.OK, texto(r));
  assert.match(texto(r), /tags \(not @ABC-1002\) and \(@smoke\) · 1 escenario\b/);
  assert.match(texto(r), /AISLAMIENTO=session/);
  const plan = JSON.parse(fs.readFileSync(path.join(dir, '.qach/planes', `${/Plan (p-[0-9a-f]+)/.exec(texto(r))[1]}.json`), 'utf8'));
  assert.equal(plan.tags, '(not @ABC-1002) and (@smoke)');

  // Ambiente: las variables viajan con la corrida y sus valores no se muestran.
  const falta = await qach(dir, ['run', 'alta cliente', '--target', 'local', '--env', 'int', '--dry-run']);
  assert.equal(falta.codigo, EXIT.USO);
  assert.match(texto(falta), /\.qach\/ambientes\/int\.env/);
  fs.mkdirSync(path.join(dir, '.qach/ambientes'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.qach/ambientes/int.env'), 'API_URL=https://int.example\nTOKEN="muy-secreto"\n');
  const conEnv = await qach(dir, ['run', 'alta cliente', '--target', 'local', '--env', 'int', '--dry-run']);
  assert.equal(conEnv.codigo, EXIT.OK, texto(conEnv));
  assert.match(texto(conEnv), /ambiente int \(API_URL, TOKEN; valores ocultos\)/);
  assert.doesNotMatch(texto(conEnv), /muy-secreto|int\.example/);
  const id = /Plan (p-[0-9a-f]+)/.exec(texto(conEnv))[1];
  const lanz = await qach(dir, ['run', '--plan', id], { env: envBase() });
  assert.equal(lanz.codigo, EXIT.OK, texto(lanz));
  const lote = await esperarFinLote(dir);
  const [corrida] = corridas(dir, lote.id);
  assert.equal(corrida.env.TOKEN, 'muy-secreto');
  assert.equal(corrida.ambiente, 'int');
  assert.match(texto(await qach(dir, ['report'])), /\(local · app 1\.0\.0 · ambiente int · /);

  // Un escenario por texto y una fila de Examples, sin leer el feature desde el agente.
  const esc = await qach(dir, ['run', 'alta cliente', '--target', 'local', '--scenario', 'datos validos', '--dry-run']);
  assert.match(texto(esc), /alta\.feature:8 → local .* · 1 escenario\b/);
  const fila = await qach(dir, ['run', 'alta cliente', '--target', 'local', '--row', '2', '--dry-run']);
  assert.match(texto(fila), /alta\.feature:20 → local/);
  assert.match(texto(fila), /Corro "Alta con plazo de 60 días"/);
  const porValor = await qach(dir, ['run', 'alta cliente', '--target', 'local', '--scenario', 'plazo de 90', '--dry-run']);
  assert.match(texto(porValor), /alta\.feature:21 → local/);
  const varios = await qach(dir, ['run', 'alta cliente', '--target', 'local', '--scenario', 'alta', '--dry-run']);
  assert.equal(varios.codigo, EXIT.PREGUNTAR);
  assert.match(texto(varios), /1\. Alta exitosa con datos válidos \(línea 8\)/);
});

test('corridas apiladas: mismo lote, 2 en paralelo en BrowserStack y el resto en cola', async () => {
  const { dir, marcas, notif } = await preparar();
  const env = envBase({ FALSO_MS: '700', FALSO_MARCAS: marcas, QACH_NOTIF_ARCHIVO: notif, FALSO_REINTENTO: 'plazo de 60', FALSO_ARCHIVO_REINTENTO: '1' });
  await planYLanzar(dir, 'alta cliente', 'bs', env);
  await planYLanzar(dir, 'transferencia', 'bs', env);
  const tercera = await planYLanzar(dir, 'test/features/clientes/alta.feature', 'bs', env);
  assert.match(texto(tercera.plan), /Se suma al lote l-/);
  const st = await qach(dir, ['status']);
  assert.match(texto(st), /en cola|corriendo/);
  const lote = await esperarFinLote(dir);
  const cs = corridas(dir, lote.id);
  assert.equal(cs.length, 3);
  assert.ok(cs.every((c) => c.estado === 'ok'), JSON.stringify(cs.map((c) => c.estado)));
  // Nunca más de 2 a la vez
  const eventos = fs.readFileSync(marcas, 'utf8').trim().split('\n').map((l) => l.split(' '));
  let enCurso = 0;
  let maximo = 0;
  for (const [tipo] of eventos.sort((a, b) => Number(a[2]) - Number(b[2]))) {
    enCurso += tipo === 'inicio' ? 1 : tipo === 'fin' ? -1 : 0;
    maximo = Math.max(maximo, enCurso);
  }
  assert.equal(maximo, 2);
  // Cada corrida con su evidencia propia
  const dirsAllure = cs.map((c) => c.env.QACH_ALLURE_DIR);
  assert.equal(new Set(dirsAllure).size, 3);
  assert.equal(new Set(cs.map((c) => c.build)).size, 3);
  // La etiqueta interna no lleva la app (puede ser un id interno de la plataforma, como bs://…)
  assert.ok(cs.every((c) => c.app && !c.build.includes(c.app)), JSON.stringify(cs.map((c) => [c.build, c.app])));
  // Reintentos y build en el reporte
  const rep = await qach(dir, ['report', '--all']);
  assert.match(texto(rep), /↻ Alta con plazo de 60 días · failed → passed · antes: paso veo el resumen del plazo · element \("~boton"\) still not displayed/);
  assert.match(texto(rep), /\(browserstack · app 1\.0\.0 · Teléfono de prueba · \d+s\): 4\/4 OK · 1 pasó al reintentar · build https:/);
  assert.match(texto(rep), /⟳ El archivo se corrió 2 veces \(reintento del archivo completo\): 3 escenarios se repitieron sin cambios\./);
  assert.doesNotMatch(texto(rep), /↻ Alta exitosa/);
  assert.match(texto(rep), /build https:\/\/automate\.browserstack\.com/);
  assert.match(texto(rep), /Usuarios OK: .*U-0001/);
  assert.equal(fs.readFileSync(notif, 'utf8').trim().split('\n').length, 4); // 3 corridas + lote
  assert.equal(gitStatus(dir), '');
});

test('falla repetida dos veces: frena con código 4 y no deja correr de nuevo', async () => {
  const { dir } = await preparar();
  const env = envBase({ FALSO_MS: '50', FALSO_FALLA: 'Transferencia exitosa' });
  await planYLanzar(dir, 'transferencia', 'local', env);
  await esperarFinLote(dir);
  const logs = await qach(dir, ['logs', '--failed']);
  assert.match(texto(logs), /causa: Elemento no encontrado/);
  assert.ok(texto(logs).split('\n').length <= 80);
  await planYLanzar(dir, 'transferencia', 'local', env);
  await esperarFinLote(dir);
  const tercera = await qach(dir, ['run', 'transferencia', '--target', 'local', '--app', 'default', '--dry-run']);
  assert.equal(tercera.codigo, EXIT.PRESUPUESTO, texto(tercera));
  assert.match(texto(tercera), /FRENO/);
  const caps = await qach(dir, ['screenshots']);
  assert.equal(caps.codigo, EXIT.OK, texto(caps));
  assert.match(texto(caps), /Capturas restantes en el lote: 2/);
  await qach(dir, ['screenshots']);
  await qach(dir, ['screenshots']);
  assert.equal((await qach(dir, ['screenshots'])).codigo, EXIT.PRESUPUESTO);
});

test('después de la corrida: veredicto, freno, fallas por versión, Jira y bug con evidencia', async () => {
  const { dir } = await preparar();
  const env = envBase({ FALSO_MS: '50', FALSO_FALLA: 'Transferencia exitosa' });
  await planYLanzar(dir, 'transferencia', 'bs', env);
  await esperarFinLote(dir);
  await planYLanzar(dir, 'transferencia', 'bs', env);
  await esperarFinLote(dir);
  const frenada = await qach(dir, ['run', 'transferencia', '--target', 'bs', '--dry-run']);
  assert.equal(frenada.codigo, EXIT.PRESUPUESTO, texto(frenada));
  assert.match(texto(frenada), /qach verdict <run> "<escenario>" env\|data\|flaky/);

  // Lista de fallas y veredicto (lo decide el usuario).
  const lista = await qach(dir, ['verdict', 'last']);
  assert.match(texto(lista), /✖ Transferencia exitosa · Elemento no encontrado.* · sin veredicto/);
  assert.equal((await qach(dir, ['verdict', 'last', 'transferencia', 'raro'])).codigo, EXIT.USO);
  const v = await qach(dir, ['verdict', 'last', 'transferencia', 'ambiente', 'VPN', 'caída']);
  assert.equal(v.codigo, EXIT.OK, texto(v));
  assert.match(texto(v), /Veredicto de "Transferencia exitosa" \(r-[0-9a-f]+\): ambiente: VPN caída\./);
  assert.match(texto(v), /No cuenta para el freno/);
  // Con el veredicto de ambiente ya no frena.
  assert.equal((await qach(dir, ['run', 'transferencia', '--target', 'bs', '--dry-run'])).codigo, EXIT.OK);
  assert.match(texto(await qach(dir, ['report'])), /✖ Transferencia exitosa .* · veredicto: ambiente: VPN caída/);

  // Todas las fallas de la versión, en todos los lotes.
  const porVersion = await qach(dir, ['report', '--app', '1.0.0']);
  assert.equal(porVersion.codigo, EXIT.OK, texto(porVersion));
  assert.match(texto(porVersion), /App 1\.0\.0 · 2 corridas en 2 lotes .* · 1 feature · 1 escenarios · 2 fallas en 1 escenario/);
  assert.match(texto(porVersion), /✖ ambiente: VPN caída \(1\):\n {3}Transferencia exitosa · falló 2 de 2 · última: r-/);
  assert.equal((await qach(dir, ['report', '--app', '9.9.9'])).codigo, EXIT.FALLA);

  // El texto de Jira toma el veredicto.
  await qach(dir, ['jira', 'ABC-102']);
  assert.match(fs.readFileSync(path.join(dir, '.qach/jira/ABC-102.md'), 'utf8'), /Fallas: Ambiente: VPN caída \(1\): ABC-1101/);

  // Bug: links, capturas copiadas a una carpeta y espacio para pegar; el modelo no ve las imágenes.
  const sinSesion = await qach(dir, ['bug', 'last']);
  assert.match(texto(sinSesion), /- Sesión del escenario: \(link de la sesión en BrowserStack\)/);
  assert.match(texto(sinSesion), /Falta el link de la sesión/);
  const b = await qach(dir, ['bug', 'last', '--session', 'https://app-automate.browserstack.com/builds/b1/sessions/s1']);
  assert.equal(b.codigo, EXIT.OK, texto(b));
  assert.match(texto(b), /- Build: https:\/\/automate\.browserstack\.com\/dashboard\/v2\/builds\/abc123def/);
  assert.match(texto(b), /- Sesión del escenario: https:\/\/app-automate\.browserstack\.com\/builds\/b1\/sessions\/s1/);
  assert.match(texto(b), /- 📎 Pegá acá la captura o el video/);
  assert.match(texto(b), /\| Versión de app \| 1\.0\.0 \|/);
  assert.match(texto(b), /con la app 1\.0\.0: falló 2 de 2 corridas/);
  const carpeta = /Capturas para adjuntar \(1, las últimas del escenario\): (\S+)\//.exec(texto(b))?.[1];
  assert.ok(carpeta, texto(b));
  assert.deepEqual(fs.readdirSync(path.join(dir, carpeta)), ['1.png']);
  assert.doesNotMatch(texto(b), /\.png/);
  assert.equal(gitStatus(dir), '');
});

test('cancelación: solo la corrida pedida, y la evidencia de otras queda intacta', async () => {
  const { dir, marcas } = await preparar();
  await planYLanzar(dir, 'transferencia', 'local', envBase({ FALSO_MS: '50', FALSO_MARCAS: marcas }));
  const primero = await esperarFinLote(dir);
  const okId = corridas(dir, primero.id)[0].id;
  await planYLanzar(dir, 'alta cliente', 'local', envBase({ FALSO_MS: '15000', FALSO_MARCAS: marcas }));
  const loteId = JSON.parse(fs.readFileSync(path.join(dir, '.qach/runs/activo.json'), 'utf8')).lote;
  const id = corridas(dir, loteId)[0].id;
  for (let i = 0; i < 100 && corridas(dir, loteId)[0].estado !== 'corriendo'; i++) await esperar(50);
  const yaTerminada = await qach(dir, ['cancel', okId]);
  assert.match(texto(yaTerminada), /ya terminó/);
  const c = await qach(dir, ['cancel', id]);
  assert.equal(c.codigo, EXIT.OK, texto(c));
  const lote = await esperarFinLote(dir);
  const cancelada = corridas(dir, lote.id)[0];
  assert.equal(cancelada.estado, 'cancelado');
  if (process.platform === 'win32') {
    // Windows no tiene SIGTERM: taskkill /T /F corta el árbol sin que el runner llegue a marcar nada.
    assert.ok(!vivo(cancelada.pid), `el proceso ${cancelada.pid} sigue vivo`);
    assert.doesNotMatch(fs.readFileSync(marcas, 'utf8'), new RegExp(`fin ${id}`));
  } else assert.match(fs.readFileSync(marcas, 'utf8'), new RegExp(`cancelado ${id}`));
  assert.equal(corridas(dir, primero.id)[0].estado, 'ok');
});

test('target por un script envoltorio con espacios en la ruta (como npx.cmd en Windows): argumentos intactos y salida capturada', async () => {
  const { dir } = await preparar();
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'qach bin '));
  const script = process.platform === 'win32' ? path.join(carpeta, 'falso.cmd') : path.join(carpeta, 'falso');
  if (process.platform === 'win32') fs.writeFileSync(script, `@echo off\r\nnode "${RUNNER}" %*\r\n`);
  else fs.writeFileSync(script, `#!/bin/sh\nexec node "${RUNNER}" "$@"\n`, { mode: 0o755 });
  await qach(dir, ['config', 'set', 'targets.browserstack.comando', `"${script}" {spec} --bs --tags "@smoke and not @wip"`]);
  await planYLanzar(dir, 'transferencia', 'bs', envBase({ FALSO_MS: '50' }));
  const lote = await esperarFinLote(dir);
  const [c] = corridas(dir, lote.id);
  const log = fs.readFileSync(path.join(dir, '.qach/runs', lote.id, c.id, 'run.log'), 'utf8');
  assert.equal(c.estado, 'ok', log);
  assert.match(log, /Args: \["test\/features\/pagos\/transferencia\.feature","--bs","--tags","@smoke and not @wip"\]/);
  assert.match(texto(await qach(dir, ['report'])), /build https:\/\/automate\.browserstack\.com/);
});

test('ceremonia previa que falla: código 3 y no se lanza nada', async () => {
  const { dir } = await preparar();
  // Comando válido en sh y en cmd (Windows corre la ceremonia con cmd, como npm).
  const falla = `node -e \\"console.log('sin VPN'); process.exit(1)\\"`;
  await qach(dir, ['config', 'set', 'ceremonia', `[{"nombre":"VPN","comando":"${falla}","ayuda":"Conectá la VPN"}]`]);
  const plan = await qach(dir, ['run', 'alta cliente', '--target', 'local', '--app', 'default', '--dry-run']);
  assert.match(texto(plan), /Ceremonia al lanzar: VPN/);
  const id = /Plan (p-[0-9a-f]+)/.exec(texto(plan))[1];
  const r = await qach(dir, ['run', '--plan', id], { env: envBase() });
  assert.equal(r.codigo, EXIT.CEREMONIA);
  assert.match(texto(r), /sin VPN/);
  assert.ok(!fs.existsSync(path.join(dir, '.qach/runs/activo.json')));
});

test('el plan vence, cambia o se agota el presupuesto del lote', async () => {
  const { dir } = await preparar();
  const ahora = new Date();
  const plan = await qach(dir, ['run', 'alta cliente', '--target', 'local', '--app', 'default', '--dry-run'], { ahora: () => ahora });
  const id = /Plan (p-[0-9a-f]+)/.exec(texto(plan))[1];
  const tarde = await qach(dir, ['run', '--plan', id], { ahora: () => new Date(ahora.getTime() + 11 * 60000) });
  assert.equal(tarde.codigo, EXIT.FALLA);
  assert.match(texto(tarde), /venció/);

  const plan2 = await qach(dir, ['run', 'alta cliente', '--target', 'local', '--app', 'default', '--dry-run']);
  const id2 = /Plan (p-[0-9a-f]+)/.exec(texto(plan2))[1];
  fs.appendFileSync(path.join(dir, 'test/features/clientes/alta.feature'), '\n');
  const cambiado = await qach(dir, ['run', '--plan', id2]);
  assert.match(texto(cambiado), /Cambió la conf o el feature/);

  await qach(dir, ['config', 'set', 'presupuesto.corridasPorLote', '1']);
  await planYLanzar(dir, 'alta cliente', 'local', envBase({ FALSO_MS: '3000' }));
  const otro = await qach(dir, ['run', 'transferencia', '--target', 'local', '--app', 'default', '--dry-run']);
  assert.equal(otro.codigo, EXIT.PRESUPUESTO);
  await qach(dir, ['cancel', '--batch']);
  await esperarFinLote(dir);
});
