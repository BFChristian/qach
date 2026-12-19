import test from 'node:test';
import assert from 'node:assert/strict';
import { parsearFeature, variantes, regexNombreOutline } from '../../src/gherkin.js';
import { parsearSteps, expresionARegex, buscarDefiniciones } from '../../src/steps.js';
import { prefijoGlob } from '../../src/detectar.js';
import { clasificarCausa } from '../../src/causas.js';
import { tokenizarComando, parsearHora } from '../../src/util/texto.js';
import { parsearArgs, traducirViejos } from '../../src/cli.js';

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
