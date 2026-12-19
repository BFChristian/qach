import test from 'node:test';
import assert from 'node:assert/strict';
import { parsearFeature, variantes, regexNombreOutline } from '../../src/gherkin.js';
import { parsearSteps, expresionARegex, buscarDefiniciones } from '../../src/steps.js';
import { prefijoGlob } from '../../src/detectar.js';
import { clasificarCausa } from '../../src/causas.js';
import { tokenizarComando, parsearHora } from '../../src/util/texto.js';
import { parsearArgs, traducirViejos } from '../../src/cli.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { evaluarTags, combinarTags } from '../../src/gherkin.js';
import { extraerBuildUrl, reintentos } from '../../src/resumen.js';
import { usosDeScripts, usosPorConf, sinComentarios } from '../../src/detectar.js';
import { versionesEnv, parsearEnv } from '../../src/entorno.js';

test('parsea features en inglés y español con Outline y Background', () => {
  const f = parsearFeature(
    `# language: es
@a @ABC-1
Característica: Alta
  Antecedentes:
    Dado que abro la app
  @x
  Esquema del escenario: Plazo <p>
    Cuando elijo <p>
    Ejemplos:
      | p  |
      | 30 |
      | 60 |
  Escenario: Simple
    Entonces veo algo
`,
    'a.feature',
  );
  assert.equal(f.nombre, 'Alta');
  assert.deepEqual(f.tags, ['@a', '@ABC-1']);
  assert.equal(f.fondo.length, 1);
  assert.equal(f.escenarios.length, 2);
  const v = variantes(f.escenarios[0]);
  assert.deepEqual(v.map((x) => x.nombre), ['Plazo 30', 'Plazo 60']);
  assert.equal(v[1].pasos[0].texto, 'elijo 60');
  assert.ok(regexNombreOutline('Plazo de <p> días').test('Plazo de 30 días'));
});

test('convierte Cucumber Expressions y regex', () => {
  assert.ok(expresionARegex('transfiero {int} a la cuenta {string}').test('transfiero 100 a la cuenta "Ahorro"'));
  assert.ok(expresionARegex('veo {int} item(s)').test('veo 1 item'));
  assert.ok(expresionARegex('veo {int} item(s)').test('veo 2 items'));
  assert.ok(expresionARegex('hago click/tap en el botón').test('hago tap en el botón'));
  assert.ok(!expresionARegex('veo el tablero').test('veo el tablero rojo'));
  const defs = parsearSteps(`Given('a {string}', fn);\nWhen(/^b (\\d+)$/, fn);\nThen("c", fn)`, 's.ts');
  assert.equal(defs.length, 3);
  assert.equal(defs[1].linea, 2);
  assert.equal(buscarDefiniciones(defs, 'b 12').length, 1);
  assert.equal(buscarDefiniciones(defs, 'a "x"').length, 1);
});

test('prefijo estático de globs', () => {
  assert.equal(prefijoGlob('test/features/**/*.feature'), 'test/features');
  assert.equal(prefijoGlob('features/login.feature'), 'features');
  assert.equal(prefijoGlob('./steps/{a,b}/*.ts'), './steps');
});

test('clasifica causas conocidas sin LLM, primero las del repo', () => {
  assert.equal(clasificarCausa('Error: element ("~login") still not displayed after 10000ms').causa, 'Elemento no encontrado (selector o espera)');
  assert.equal(clasificarCausa('connect ECONNREFUSED 127.0.0.1').causa, 'Servicio o red no disponible');
  assert.equal(clasificarCausa('OTP inválido', [{ patron: 'OTP', causa: 'OTP vencido' }]).causa, 'OTP vencido');
  assert.equal(clasificarCausa('algo raro').conocida, false);
});

test('utilidades de texto y argumentos', () => {
  assert.deepEqual(tokenizarComando(`npx wdio run "a b.ts" --spec 'x y'`), ['npx', 'wdio', 'run', 'a b.ts', '--spec', 'x y']);
  const base = new Date(2026, 11, 10, 10, 0);
  assert.equal(new Date(parsearHora('15:20', base)).getHours(), 15);
  const a = parsearArgs(['run', 'alta cliente', '--dry-run', '--target', 'local', '--app=1.2']);
  assert.deepEqual(a.pos, ['run', 'alta cliente']);
  assert.deepEqual(a.flags, { 'dry-run': true, target: 'local', app: '1.2' });
});

test('los nombres viejos en español siguen andando como alias', () => {
  assert.deepEqual(traducirViejos(['mejoras', 'aplicada', '20261218-1', '--alcance', 'kit']), ['improvements', 'applied', '20261218-1', '--scope', 'kit']);
  assert.deepEqual(traducirViejos(['regresion', 'nucleo', 'agregar', 'ABC-1', '--casos=3']), ['regression', 'core', 'add', 'ABC-1', '--cases=3']);
  assert.deepEqual(traducirViejos(['jira', 'ABC-1', '--fusionar', '-', '--permiso', 'x']), ['jira', 'ABC-1', '--merge', '-', '--creator', 'x']);
  // En comandos sin subcomandos, el texto libre no se toca.
  assert.deepEqual(traducirViejos(['find', 'lista de precios']), ['find', 'lista de precios']);
  assert.deepEqual(traducirViejos(['coverage', 'mostrar el saldo']), ['coverage', 'mostrar el saldo']);
});

test('expresiones de tags de Cucumber y combinación con los del target', () => {
  assert.equal(evaluarTags('not @wip and not @manual', ['@smoke']), true);
  assert.equal(evaluarTags('not @wip and not @manual', ['@smoke', '@wip']), false);
  assert.equal(evaluarTags('(@a or @b) and not @c', ['@b']), true);
  assert.equal(evaluarTags('(@a or @b) and not @c', ['@b', '@c']), false);
  assert.equal(evaluarTags('', ['@x']), true);
  assert.equal(evaluarTags('@a and', ['@a']), null);
  assert.equal(combinarTags('not @wip', '@smoke'), '(not @wip) and (@smoke)');
  assert.equal(combinarTags(null, '@smoke'), '@smoke');
  assert.equal(combinarTags('not @wip', null), 'not @wip');
});

test('link del build de BrowserStack: dashboard primero, después Test Reporting; nunca el hub', () => {
  const tra = 'x https://hub-cloud.browserstack.com/wd/hub/session/abc/execute/sync\nVer https://automation.browserstack.com/builds/xyz123 ok';
  assert.equal(extraerBuildUrl(tra), 'https://automation.browserstack.com/builds/xyz123');
  assert.equal(extraerBuildUrl(`${tra}\nhttps://app-automate.browserstack.com/dashboard/v2/builds/def456`), 'https://app-automate.browserstack.com/dashboard/v2/builds/def456');
  assert.equal(extraerBuildUrl('sin links'), null);
});

test('reintentos: los que pasaron al reintentar y los repetidos sin cambios por reintentar el archivo entero', () => {
  const r = reintentos([
    { estado: 'passed', intentos: ['passed', 'passed'] },
    { estado: 'passed', intentos: ['broken', 'passed'] },
    { estado: 'failed', intentos: ['failed', 'failed'] },
    { estado: 'passed', intentos: ['passed'] },
  ]);
  assert.equal(r.recuperados.length, 1);
  assert.equal(r.repetidos.length, 1);
  assert.equal(r.vueltas, 2);
});

test('scripts de package.json: conf, variables y tags, siguiendo npm run', () => {
  const usos = usosDeScripts({
    'bs:run': 'MODO=session npx wdio run ./wdio.bs.conf.ts',
    'bs:a': 'npm run bs:run -- --cucumberOpts.tags "not @wip"',
    'bs:b': 'npm run bs:run -- --cucumberOpts.tags "not @wip"',
    'bs:tag': 'npm run bs:run -- --cucumberOpts.tags "${TAG}"',
    'local:tag': 'TAG=${TAG:-@x}; npx wdio run ./wdio.local.conf.ts',
    lint: 'eslint .',
  });
  assert.deepEqual(Object.keys(usos).sort(), ['bs:a', 'bs:b', 'bs:run', 'bs:tag', 'local:tag']);
  assert.deepEqual(usos['bs:a'], { conf: 'wdio.bs.conf.ts', variables: { MODO: 'session' }, tags: 'not @wip' });
  assert.deepEqual(usos['local:tag'].variables, {});
  const porConf = usosPorConf(usos);
  assert.equal(porConf['wdio.bs.conf.ts'].tags, 'not @wip');
  assert.deepEqual(porConf['wdio.bs.conf.ts'].variables, { MODO: 'session' });
  assert.equal(porConf['wdio.local.conf.ts'].tags, null);
});

test('confs sin comentarios: los strings con globs y URLs quedan intactos', () => {
  const t = sinComentarios("const a = './x/**/*.ts'; // browserstack\n/* @wdio/browserstack-service */ const b = 'https://x';");
  assert.match(t, /'\.\/x\/\*\*\/\*\.ts'/);
  assert.match(t, /'https:\/\/x'/);
  assert.doesNotMatch(t, /browserstack/);
});

test('versiones del .env: la activa, el historial con el comentario como nombre y ninguna otra clave', () => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'qach-env-'));
  fs.writeFileSync(path.join(raiz, '.env'), "CLAVE=secreta\n# la 1.0.0\n#APP='bs://uno'\n# versión 1.1.0-rc1\nAPP=\"bs://dos\" # comentario\n#APP=bs://suelta\n");
  assert.deepEqual(versionesEnv(raiz, 'APP'), [
    { nombre: '1.0.0', valor: 'bs://uno', activa: false },
    { nombre: '1.1.0-rc1', valor: 'bs://dos', activa: true },
    { nombre: null, valor: 'bs://suelta', activa: false },
  ]);
  assert.deepEqual(versionesEnv(raiz, 'NO_ESTA'), []);
  assert.deepEqual(parsearEnv('# x\nA=1\nexport B="dos"\n'), { A: '1', B: 'dos' });
});
