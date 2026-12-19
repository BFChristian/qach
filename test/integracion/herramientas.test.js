import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { repoTemporal, homeTemporal, qach, texto, git, gitStatus } from '../helpers.js';
import { EXIT } from '../../src/salida.js';

test('doctor: claves del .env contra .env.example, sin mostrar valores', async () => {
  const dir = repoTemporal('mobile');
  await qach(dir, ['install']);
  fs.writeFileSync(path.join(dir, '.env.example'), 'API_HOST=\nAPI_TOKEN=\nAPP_ID=\n# COMENTADA=\n');
  let t = texto(await qach(dir, ['doctor']));
  assert.match(t, /No hay \.env y \.env\.example tiene 3 claves/);
  fs.writeFileSync(path.join(dir, '.env'), "API_HOST=https://valor-secreto.example\nAPI_TOKEN=''\n# APP_ID=bs://viejo\nPROPIA=valor-propio\n");
  t = texto(await qach(dir, ['doctor']));
  assert.match(t, /⚠ \.env contra \.env\.example: faltan APP_ID · vacías API_TOKEN \(qach no edita el \.env: completalo vos\)/);
  assert.doesNotMatch(t, /valor-secreto|valor-propio|bs:\/\/viejo|PROPIA/);
  fs.writeFileSync(path.join(dir, '.env'), 'API_HOST=a\nAPI_TOKEN=b\nAPP_ID=c\nPROPIA=d\n');
  assert.match(texto(await qach(dir, ['doctor'])), /✔ \.env con las 3 claves de \.env\.example \(y 1 propias\)/);
});

test('todo: anotar, ver en status y cerrar', async () => {
  const dir = repoTemporal('mobile');
  await qach(dir, ['install']);
  assert.match(texto(await qach(dir, ['todo'])), /No hay pendientes abiertos/);
  assert.match(texto(await qach(dir, ['todo', 'revisar el timeout de la pantalla de resumen', '--source', 'corrida del lunes'])), /Pendiente #1 anotado/);
  await qach(dir, ['todo', 'subir', 'el', 'paso', 'nuevo']);
  let t = texto(await qach(dir, ['status']));
  assert.match(t, /Pendientes \(2\): #1 revisar el timeout de la pantalla de resumen · #2 subir el paso nuevo → qach todo list/);
  assert.match(texto(await qach(dir, ['todo', 'list'])), /#1 \d\d\/\d\d\/\d{4} · revisar el timeout de la pantalla de resumen \(corrida del lunes\)/);
  assert.match(texto(await qach(dir, ['todo', 'done', '1'])), /Pendiente #1 hecho/);
  t = texto(await qach(dir, ['status']));
  assert.match(t, /Pendientes \(1\): #2 subir el paso nuevo/);
  assert.match(texto(await qach(dir, ['todo', 'list', '--all'])), /#1 .* · hecho /);
  assert.equal((await qach(dir, ['todo', 'done', '9'])).codigo, EXIT.USO);
  assert.equal(gitStatus(dir), '');
});

test('coverage --summary: activos, excluidos y % automatizado por test set', async () => {
  const dir = repoTemporal('mobile');
  await qach(dir, ['install']);
  fs.appendFileSync(path.join(dir, 'test/features/pagos/transferencia.feature'), '\n  @wip @ABC-1102\n  Scenario: Transferencia programada\n    Given que la app está abierta\n');
  let r = await qach(dir, ['coverage', '--summary']);
  assert.equal(r.codigo, EXIT.OK, texto(r));
  let t = texto(r);
  assert.match(t, /Escenarios: 6 en 2 features \(Outline expandido\) · 5 activos · 1 excluidos/);
  assert.match(t, /@ABC-101: 4 escenarios · 4 activos · 0 excluidos/);
  assert.match(t, /@ABC-102: 2 escenarios · 1 activos · 1 excluidos/);
  assert.match(t, /Sin test sets registrados/);

  await qach(dir, ['cases', 'register', 'ABC-101', '--test-set', 'ABC-200', '--name', 'Alta de cliente', '--cases', 'ABC-1001,ABC-1002,ABC-1003']);
  t = texto(await qach(dir, ['coverage', '--summary']));
  assert.match(t, /ABC-200 Alta de cliente: 2\/3 automatizados \(67 %\) · 2 activos · sin automatizar: ABC-1003/);

  t = texto(await qach(dir, ['coverage', '--summary', '--set', 'ABC-300', '--cases', 'ABC-1101,ABC-1102,ABC-1199']));
  assert.match(t, /ABC-300: 2\/3 automatizados \(67 %\) · 1 activos · 1 solo en excluidos · sin automatizar: ABC-1199/);
  assert.doesNotMatch(t, /ABC-200/);
  assert.equal((await qach(dir, ['coverage', '--summary', '--set', 'ABC-300'])).codigo, EXIT.USO);
});

const XML_LOGIN = `<?xml version="1.0" encoding="UTF-8"?>
<hierarchy index="0" class="hierarchy" rotation="0" width="1080" height="2400">
  <android.widget.FrameLayout index="0" class="android.widget.FrameLayout" resource-id="android:id/content" clickable="false">
    <android.view.ViewGroup index="0" class="android.view.ViewGroup" content-desc="login" clickable="false">
      <android.widget.EditText index="0" class="android.widget.EditText" text="" resource-id="com.demo:id/usuario" clickable="true"/>
      <android.widget.Button index="1" class="android.widget.Button" text="Ingresar" content-desc="btn-ingresar" clickable="true"/>
      <android.widget.TextView index="2" class="android.widget.TextView" text="Olvid&#233; mi clave" clickable="true"/>
    </android.view.ViewGroup>
  </android.widget.FrameLayout>
</hierarchy>
`;

test('screen: XML de Appium contra el screen object, sin leer el XML', async () => {
  const dir = repoTemporal('mobile');
  await qach(dir, ['install']);
  const xml = path.join(os.tmpdir(), `qach-pantalla-${process.pid}.xml`);
  fs.writeFileSync(xml, XML_LOGIN);
  let r = await qach(dir, ['screen', xml]);
  assert.equal(r.codigo, EXIT.OK, texto(r));
  assert.match(texto(r), /Pantalla qach-pantalla-\d+\.xml \(android\): 5 elementos\./);
  assert.match(texto(r), /test\/screenobjects\/Login\.screen\.ts: 1 de 1 selectores/);

  fs.appendFileSync(path.join(dir, 'test/screenobjects/Login.screen.ts'), "\nexport const viejos = { clave: 'android=new UiSelector().resourceId(\"com.demo:id/clave\")', ios: '-ios predicate string:name == \"login\"' };\n");
  r = await qach(dir, ['screen', xml, '--page', 'test/screenobjects/Login.screen.ts']);
  const t = texto(r);
  assert.match(t, /contra test\/screenobjects\/Login\.screen\.ts \(4 selectores\)/);
  assert.match(t, /✔ Siguen: 1 \(~login\)/);
  assert.match(t, /✖ No están en la pantalla \(1\):\n  línea \d+: android=new UiSelector\(\)\.resourceId\("com\.demo:id\/clave"\)/);
  assert.match(t, /EditText · resource-id "com\.demo:id\/usuario" → id=com\.demo:id\/usuario/);
  assert.match(t, /Button · content-desc "btn-ingresar" → ~btn-ingresar/);
  assert.match(t, /TextView · text "Olvidé mi clave" \(tocable, sin id\)/);
  assert.match(t, /\? Sin comparar \(1, armados en tiempo de ejecución\)/);
  assert.match(t, /· De la otra plataforma, sin comparar: 1/);
  assert.equal((await qach(dir, ['screen', xml, '--page', 'no/existe.ts'])).codigo, EXIT.USO);
  fs.rmSync(xml);
});

function servidor() {
  return new Promise((resolve) => {
    const s = http.createServer((req, res) => {
      if (req.headers.authorization !== 'Bearer tok-de-prueba-123') {
        res.writeHead(401, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ error: 'no autorizado' }));
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ id: req.url.split('/').pop(), estado: 'ACTIVO', token: 'otro', eco: 'tok-de-prueba-123', cuentas: [{ tipo: 'CA' }, { tipo: 'CC' }], perfil: { nivel: 2 } }));
    });
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
}

test('query: colección .http fuera del repo, solo lectura, campos pedidos y secretos tapados', async () => {
  const dir = repoTemporal('mobile');
  const home = homeTemporal();
  const env = { QACH_HOME: home };
  await qach(dir, ['install'], { env });
  assert.match(texto(await qach(dir, ['query', '--list'], { env })), /No hay consultas en .*consultas\.[\s\S]*### usuario/);

  const s = await servidor();
  const carpeta = path.join(home, '.config', 'qach', 'consultas');
  fs.mkdirSync(carpeta, { recursive: true });
  fs.writeFileSync(path.join(carpeta, '.env'), `DEMO_HOST=http://127.0.0.1:${s.address().port}\nDEMO_TOKEN=tok-de-prueba-123\n`);
  fs.writeFileSync(
    path.join(carpeta, 'demo.http'),
    `@base = {{$dotenv DEMO_HOST}}

### usuario
# descripcion: Estado del usuario por documento
# campos: id, estado, cuentas[].tipo, perfil.nivel, token
GET {{base}}/usuarios/{{documento}}
Authorization: Bearer {{$dotenv DEMO_TOKEN}}

### completo
GET {{base}}/usuarios/{{documento}}
Authorization: Bearer {{DEMO_TOKEN}}

### alta
POST {{base}}/usuarios
Content-Type: application/json

{"documento": "1"}

### local
# descripcion: Herramienta propia de solo lectura
# comando: node -e "console.log(JSON.stringify({ documento: process.argv[1], listo: true }))" {{documento}}
`,
  );
  fs.writeFileSync(path.join(carpeta, 'otro.http'), '### ajena\nGET http://127.0.0.1:1/x\n');
  try {
    let r = await qach(dir, ['query', '--list'], { env });
    let t = texto(r);
    assert.match(t, /\[demo\]\n {2}usuario <documento> · Estado del usuario por documento\n/);
    assert.match(t, / {2}local <documento> · Herramienta propia de solo lectura\n/);
    assert.match(t, /\[otro\]\n {2}ajena · GET/);
    assert.doesNotMatch(t, /127\.0\.0\.1|tok-de-prueba|Authorization/);

    await qach(dir, ['config', 'set', 'consultas.colecciones', '["demo"]'], { env });
    assert.doesNotMatch(texto(await qach(dir, ['query', '--list'], { env })), /ajena/);

    r = await qach(dir, ['query', 'usuario', '123'], { env });
    t = texto(r);
    assert.equal(r.codigo, EXIT.OK, t);
    assert.match(t, /usuario \[demo\] · HTTP 200 · \d+ ms\n  id: 123\n  estado: ACTIVO\n  cuentas\[\]\.tipo: \[CA, CC\]\n  perfil\.nivel: 2\n  token: \*\*\*/);
    t = texto(await qach(dir, ['query', 'completo', 'documento=55'], { env }));
    assert.match(t, /id: 55/);
    assert.match(t, /eco: \*\*\*/);
    assert.match(t, /cuentas: \[2 elementos\]/);
    assert.doesNotMatch(t, /tok-de-prueba|127\.0\.0\.1/);
    t = texto(await qach(dir, ['query', 'local', '789'], { env }));
    assert.match(t, /local \[demo\] · comando · código 0[\s\S]*documento: 789\n  listo: true/);

    assert.equal((await qach(dir, ['query', 'alta'], { env })).codigo, EXIT.USO);
    assert.match(texto(await qach(dir, ['query', 'usuario'], { env })), /Faltan valores para usuario: documento/);
    fs.writeFileSync(path.join(carpeta, '.env'), `DEMO_HOST=http://127.0.0.1:${s.address().port}\nDEMO_TOKEN=token-equivocado\n`);
    r = await qach(dir, ['query', 'usuario', '1'], { env });
    assert.equal(r.codigo, EXIT.FALLA);
    assert.match(texto(r), /HTTP 401[\s\S]*error: no autorizado/);
    assert.equal(gitStatus(dir), '');
  } finally {
    s.close();
  }
});

function repoConRemoto() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'qach-pr-'));
  const g = (cwd, ...a) => git(cwd, '-c', 'protocol.file.allow=always', ...a);
  const remoto = path.join(base, 'remoto.git');
  g(base, 'init', '-q', '--bare', '-b', 'main', remoto);
  const subSrc = path.join(base, 'sub-src');
  fs.mkdirSync(subSrc);
  g(subSrc, 'init', '-q', '-b', 'main');
  g(subSrc, 'config', 'user.email', 'qach@example.com');
  g(subSrc, 'config', 'user.name', 'qach');
  fs.writeFileSync(path.join(subSrc, 'util.ts'), 'export const x = 1;\n');
  g(subSrc, 'add', '.');
  g(subSrc, 'commit', '-q', '-m', 'sub');
  const subRemoto = path.join(base, 'sub.git');
  g(base, 'clone', '-q', '--bare', subSrc, subRemoto);

  const dir = repoTemporal('mobile');
  g(dir, 'checkout', '-q', '-b', 'main');
  g(dir, 'remote', 'add', 'origin', remoto);
  g(dir, 'submodule', 'add', '-q', subRemoto, 'commons');
  g(dir, 'commit', '-q', '-m', 'submódulo');
  g(dir, 'push', '-q', '-u', 'origin', 'main');
  g(dir, 'remote', 'set-head', 'origin', 'main');
  return { dir, remoto, base, g };
}

test('pr: chequeos de la rama y borrador con la plantilla, sin crear nada', async () => {
  const { dir, remoto, base, g } = repoConRemoto();
  await qach(dir, ['install']);
  assert.match(texto(await qach(dir, ['config', 'get', 'compartidos'])), /commons\//);

  g(dir, 'checkout', '-q', '-b', 'ABC-123-plazo-maximo');
  fs.appendFileSync(path.join(dir, 'test/features/clientes/alta.feature'), '\n  @ABC-1003\n  Scenario: Plazo máximo\n    Given que la app está abierta\n');
  g(dir, 'commit', '-q', '-am', 'ABC-123: valida el plazo máximo');
  fs.appendFileSync(path.join(dir, 'test/steps/clientes.steps.ts'), '\n');
  g(dir, 'commit', '-q', '-am', 'Ajusta el paso del plazo');

  // Alguien suma un commit a main.
  const otro = path.join(base, 'otro');
  g(base, 'clone', '-q', remoto, otro);
  g(otro, 'config', 'user.email', 'otra@example.com');
  g(otro, 'config', 'user.name', 'otra');
  fs.writeFileSync(path.join(otro, 'LEEME.md'), 'x\n');
  g(otro, 'add', '.');
  g(otro, 'commit', '-q', '-m', 'cambio en main');
  g(otro, 'push', '-q', 'origin', 'main');

  // Submódulo con un commit local sin pushear y un archivo suelto.
  const sub = path.join(dir, 'commons');
  g(sub, 'config', 'user.email', 'qach@example.com');
  g(sub, 'config', 'user.name', 'qach');
  fs.appendFileSync(path.join(sub, 'util.ts'), 'export const y = 2;\n');
  g(sub, 'commit', '-q', '-am', 'local');
  fs.writeFileSync(path.join(dir, 'suelto.txt'), 'x\n');

  let r = await qach(dir, ['pr']);
  let t = texto(r);
  assert.equal(r.codigo, EXIT.OK, t);
  assert.match(t, /PR de ABC-123-plazo-maximo → origin\/main: 2 commit\(s\) · 2 archivo\(s\)/);
  assert.match(t, /⚠ 1 archivo\(s\) sin commitear: suelto\.txt/);
  assert.doesNotMatch(t, /atrás/);
  assert.match(t, /⚠ La rama no está pusheada \(no tiene upstream\)/);
  assert.match(t, /⚠ Submódulo commons: está en otro commit que el que registra la rama/);
  assert.match(t, /⚠ Submódulo commons: su commit no está en su remoto/);
  assert.match(t, /Borrador \(plantilla base\): \.qach\/pr\/\d{8}-\d{6}-abc-123-plazo-maximo\.md/);
  assert.match(t, /## ABC-123 · valida el plazo máximo[\s\S]*- ABC-123: valida el plazo máximo\n- Ajusta el paso del plazo[\s\S]*1 features · 1 steps\n- test\/features\/clientes\/alta\.feature[\s\S]*sin corridas de qach para estos features/);

  r = await qach(dir, ['pr', '--fetch']);
  assert.match(texto(r), /⚠ La rama está 1 commit\(s\) atrás de origin\/main \(último fetch hace/);

  await qach(dir, ['template', 'set', 'pr'], { stdin: '{{key}}: {{titulo}}\n{{commits}}' });
  t = texto(await qach(dir, ['pr', '--key', 'XYZ-9']));
  assert.match(t, /Borrador \(plantilla del equipo\)[\s\S]*---\nXYZ-9: XYZ-9 · ABC-123: valida el plazo máximo/);

  // Con develop en el remoto y sin pr.base, pregunta una sola vez.
  g(dir, 'push', '-q', 'origin', 'main:develop');
  g(dir, 'fetch', '-q', 'origin');
  r = await qach(dir, ['pr']);
  assert.equal(r.codigo, EXIT.PREGUNTAR);
  assert.match(texto(r), /¿Contra qué rama van los PR en este repo: develop o main\?/);
  await qach(dir, ['config', 'set', 'pr.base', 'origin/develop']);
  assert.match(texto(await qach(dir, ['pr'])), /→ origin\/develop/);

  // validate avisa (sin frenar) si se toca código compartido.
  fs.appendFileSync(path.join(dir, 'test/steps/comunes.steps.ts'), '\n');
  await qach(dir, ['config', 'add', 'compartidos', 'test/steps/comunes.steps.ts']);
  r = await qach(dir, ['validate', '--changed']);
  assert.match(texto(r), /⚠ \[compartido\] commons Código compartido/);
  assert.match(texto(r), /⚠ \[compartido\] test\/steps\/comunes\.steps\.ts/);
  assert.equal(r.codigo, EXIT.OK, texto(r));
});
