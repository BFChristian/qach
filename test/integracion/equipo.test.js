import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { repoTemporal, qach, texto, homeTemporal, gitStatus } from '../helpers.js';
import { EXIT } from '../../src/salida.js';

async function preparar() {
  const dir = repoTemporal('mobile');
  const env = { QACH_HOME: homeTemporal() };
  await qach(dir, ['install'], { env });
  await qach(dir, ['config', 'set', 'app.default', '1.0.0'], { env });
  return { dir, env };
}

test('install ofrece una sola vez las preguntas opcionales de Jira, casos y regresión', async () => {
  const dir = repoTemporal('generico');
  const r1 = await qach(dir, ['install']);
  assert.equal(r1.codigo, EXIT.OK, texto(r1));
  assert.match(texto(r1), /PREGUNTA \(opcional\): casos\.nombres — ¿Cómo nombran test sets y test cases\?/);
  assert.match(texto(r1), /PREGUNTA \(opcional\): regresion\.jql/);
  assert.match(texto(r1), /PREGUNTA \(opcional\): jira\.filtro/);
  assert.match(texto(r1), /PREGUNTA \(opcional\): plantillas — ¿Tienen plantillas propias de bug/);
  const r2 = await qach(dir, ['install']);
  assert.doesNotMatch(texto(r2), /opcional/);
  assert.equal(gitStatus(dir), '');
});

test('plantillas del equipo: base, propia y uso en el bug', async () => {
  const { dir, env } = await preparar();
  assert.match(texto(await qach(dir, ['plantilla'], { env })), /test-case  base/);
  const base = await qach(dir, ['plantilla', 'mostrar', 'test-case'], { env });
  assert.match(texto(base), /^Plantilla test-case \(base\):/);
  await qach(dir, ['plantilla', 'set', 'test-case'], { env, stdin: '# {{nombre}}\nPasos del equipo' });
  assert.match(texto(await qach(dir, ['plantilla', 'mostrar', 'test-case'], { env })), /\(equipo\):\n# \{\{nombre\}\}\nPasos del equipo/);
  assert.match(texto(await qach(dir, ['plantilla'], { env })), /test-case  del equipo/);
  const sinCampos = await qach(dir, ['plantilla', 'set', 'bug'], { env, stdin: 'Bug sin campos' });
  assert.match(texto(sinCampos), /no tiene \{\{campos\}\}/);
  await qach(dir, ['plantilla', 'reset', 'test-case'], { env });
  assert.match(texto(await qach(dir, ['plantilla', 'mostrar', 'test-case'], { env })), /\(base\)/);
  assert.equal((await qach(dir, ['plantilla', 'mostrar', 'otra'], { env })).codigo, EXIT.USO);
});

test('casos: semántica de nombres, regla antes de automatizar y registro', async () => {
  const { dir, env } = await preparar();
  assert.equal((await qach(dir, ['casos', 'nombres'], { env })).codigo, EXIT.PREGUNTAR);
  await qach(dir, ['config', 'set', 'casos.nombres.testSet', '{producto}'], { env });
  await qach(dir, ['config', 'set', 'casos.nombres.testCase', '[{testSet}] {caso}'], { env });
  await qach(dir, ['config', 'set', 'casos.nombres.testCaseError', '[{testSet}] Error: {caso}'], { env });
  await qach(dir, ['config', 'agregar', 'casos.ejemplos', '[Alta de cliente] Alta exitosa con datos válidos'], { env });
  assert.match(texto(await qach(dir, ['casos', 'nombres'], { env })), /Test case: \[\{testSet\}\] \{caso\}[\s\S]*Ejemplos:\n {2}\[Alta de cliente\] Alta exitosa/);

  const ok = await qach(dir, ['casos', 'validar'], {
    env,
    stdin: JSON.stringify({ testSet: 'Alta de cliente', casos: [{ nombre: '[Alta de cliente] Alta con plazo de 30 días' }, { nombre: '[Alta de cliente] Error: documento inválido', tipo: 'error' }] }),
  });
  assert.equal(ok.codigo, EXIT.OK, texto(ok));
  const mal = await qach(dir, ['casos', 'validar'], {
    env,
    stdin: JSON.stringify({ testSet: 'Alta de cliente', casos: ['Alta sin documento', { nombre: '[Alta de cliente] documento inválido', tipo: 'error' }, '[Transferencias] Alta exitosa'] }),
  });
  assert.equal(mal.codigo, EXIT.FALLA);
  assert.match(texto(mal), /✖ "Alta sin documento" no sigue "\[\{testSet\}\] \{caso\}" → "\[Alta de cliente\] Alta sin documento"/);
  assert.match(texto(mal), /✖ "\[Alta de cliente\] documento inválido" no sigue "\[\{testSet\}\] Error: \{caso\}" → "\[Alta de cliente\] Error: documento inválido"/);
  assert.match(texto(mal), /✖ "\[Transferencias\] Alta exitosa"/);

  const sin = await qach(dir, ['casos', 'verificar', 'abc-123'], { env });
  assert.equal(sin.codigo, EXIT.PREGUNTAR);
  assert.match(texto(sin), /ABC-123 no tiene test set ni test cases registrados\. Regla de calidad/);
  const reg = await qach(dir, ['casos', 'registrar', 'ABC-123', '--test-set', 'abc-200', '--nombre', 'Alta de cliente', '--casos', 'ABC-201,ABC-202'], { env });
  assert.match(texto(reg), /ABC-123: test set ABC-200 \(Alta de cliente\) · 2 test cases registrados/);
  await qach(dir, ['casos', 'registrar', 'ABC-123', '--test-set', 'ABC-200', '--casos', 'ABC-203'], { env });
  const ver = await qach(dir, ['casos', 'verificar', 'ABC-123'], { env });
  assert.equal(ver.codigo, EXIT.OK);
  assert.match(texto(ver), /3 test cases → se puede automatizar\.\nTags para los escenarios: @ABC-201 @ABC-202 @ABC-203/);
  assert.match(texto(await qach(dir, ['casos', 'lista'], { env })), /ABC-123 → ABC-200 \(Alta de cliente\) · 3 casos/);

  await qach(dir, ['config', 'set', 'casos.requerirAntesDeAutomatizar', 'false'], { env });
  assert.equal((await qach(dir, ['casos', 'verificar', 'ABC-999'], { env })).codigo, EXIT.OK);
});

test('análisis guardado de una historia', async () => {
  const { dir, env } = await preparar();
  assert.equal((await qach(dir, ['analisis', 'mostrar', 'ABC-123'], { env })).codigo, EXIT.FALLA);
  await qach(dir, ['analisis', 'guardar', 'abc-123'], { env, stdin: '## ABC-123 · Alta de cliente\n### De qué se trata\nAlta desde la app.' });
  assert.match(texto(await qach(dir, ['analisis', 'mostrar', 'ABC-123'], { env })), /\(guardado el \d{4}-\d\d-\d\d\)\n## ABC-123 · Alta de cliente/);
  assert.match(texto(await qach(dir, ['analisis'], { env })), /ABC-123/);
  const largo = await qach(dir, ['analisis', 'guardar', 'ABC-124'], { env, stdin: Array.from({ length: 201 }, (_, i) => `l${i}`).join('\n') });
  assert.equal(largo.codigo, EXIT.USO);
});

const HISTORIAS = {
  historias: [
    { key: 'ABC-120', resumen: 'Alta de cliente con validación de identidad', testSets: [{ key: 'ABC-300', nombre: 'Alta de cliente', casos: 8 }] },
    { key: 'ABC-121', resumen: 'Transferencias programadas', testSets: [{ key: 'ABC-310', nombre: 'Transferencias', casos: 30 }] },
    { key: 'ABC-122', resumen: 'Ajuste de textos', testSets: [] },
  ],
};

test('regresión: JQL, núcleo, selección por capacidad, borrador, alta y checklist', async () => {
  const { dir, env } = await preparar();
  assert.equal((await qach(dir, ['regresion', 'jql'], { env })).codigo, EXIT.PREGUNTAR);
  await qach(dir, ['config', 'set', 'regresion.jql', 'project = {proyecto} AND sprint = "{sprint}" AND status = "Listo para regresión"'], { env });
  assert.equal((await qach(dir, ['regresion', 'jql', '--sprint', 'Sprint 45'], { env })).codigo, EXIT.PREGUNTAR);
  await qach(dir, ['config', 'set', 'jira.proyecto', 'ABC'], { env });
  assert.match(texto(await qach(dir, ['regresion', 'jql', '--sprint', 'Sprint 45'], { env })), /^project = ABC AND sprint = "Sprint 45" AND status = "Listo para regresión"/);

  await qach(dir, ['regresion', 'nucleo', 'agregar', 'abc-400', 'Login', '--casos', '10', '--prioridad', 'alta'], { env });
  await qach(dir, ['regresion', 'nucleo', 'agregar', 'ABC-401', 'Consulta de saldos', '--casos', '25', '--prioridad', 'baja'], { env });
  await qach(dir, ['regresion', 'nucleo', 'agregar', 'ABC-300', 'Alta de cliente', '--casos', '8'], { env });
  assert.match(texto(await qach(dir, ['regresion', 'nucleo'], { env })), /Núcleo \(3 test sets · 43 casos\)/);
  await qach(dir, ['config', 'set', 'regresion.capacidad', '{"dias":3,"casosPorDia":20}'], { env });

  const p = await qach(dir, ['regresion', 'preparar', '--version', '2.4.0', '--sprint', 'Sprint 45'], { env, stdin: JSON.stringify(HISTORIAS) });
  assert.equal(p.codigo, EXIT.OK, texto(p));
  const t = texto(p);
  assert.match(t, /Borrador del test plan: Regresión 2\.4\.0 · Sprint 45/);
  assert.match(t, /Tipo Test Plan · proyecto ABC · etiquetas: regresion, v2\.4\.0/);
  assert.match(t, /Historias a linkear \(3, link "Relates"\): ABC-120, ABC-121, ABC-122/);
  assert.match(t, /Test sets \(3 · 48 casos · capacidad 60 casos \(3 días × 20\)\):/);
  assert.match(t, /ABC-300 Alta de cliente · 8 casos · alta · ABC-120, núcleo/);
  assert.match(t, /Fuera por capacidad \(1\): ABC-401 \(25\)/);
  assert.match(t, /Historias sin test set \(1\): ABC-122/);
  const md = fs.readFileSync(path.join(dir, '.qach/regresion/2.4.0/plan.md'), 'utf8');
  assert.match(md, /^# Regresión 2\.4\.0 · Sprint 45/);
  assert.match(md, /\| ABC-121 \| Transferencias programadas \| ABC-310 \|/);
  assert.match(md, /\*\*Total:\*\* 48 casos/);
  assert.match(md, /- ABC-401 Consulta de saldos \(25 casos, baja\)/);
  assert.doesNotMatch(md, /\{\{\w+\}\}/);

  // Ajustes: sumar el que quedó afuera y sacar otro, sin volver a pasar las historias
  const p2 = await qach(dir, ['regresion', 'preparar', '--version', '2.4.0', '--incluir', 'ABC-401', '--excluir', 'ABC-310'], { env, stdin: '' });
  assert.match(texto(p2), /Test sets \(3 · 43 casos/);
  assert.match(texto(p2), /ABC-401 Consulta de saldos · 25 casos · alta · núcleo, manual/);
  assert.doesNotMatch(texto(p2), /ABC-310/);
  assert.match(texto(await qach(dir, ['regresion', 'mostrar'], { env })), /Sprint 45/);

  // Alta registrada y checklist de lo manual
  const pre = await qach(dir, ['regresion', 'checklist'], { env });
  assert.match(texto(pre), /☐ Crear el test plan/);
  await qach(dir, ['regresion', 'aplicado', '--key', 'abc-500', '--linkeadas', 'ABC-120,ABC-121'], { env });
  const ch = texto(await qach(dir, ['regresion', 'checklist'], { env }));
  assert.match(ch, /✔ Test plan ABC-500 creado \(Regresión 2\.4\.0 · Sprint 45\) · etiquetas: regresion, v2\.4\.0/);
  assert.match(ch, /☐ Linkear al test plan: ABC-122/);
  assert.match(ch, /☐ En Xray: agregar al test plan ABC-500 los test sets: ABC-401 \(Consulta de saldos, 25 casos\) · ABC-300 \(Alta de cliente, 8 casos\) · ABC-400 \(Login, 10 casos\)/);
  assert.match(ch, /☐ Historias sin test set: ABC-122/);
  assert.match(ch, /qach jira ABC-500/);
  assert.match(texto(await qach(dir, ['regresion'], { env })), /2\.4\.0 · Sprint 45 · ABC-500 · 3 test sets · 43 casos · 2\/3 historias linkeadas/);
  await qach(dir, ['regresion', 'nucleo', 'quitar', 'ABC-401'], { env });
  assert.match(texto(await qach(dir, ['regresion', 'nucleo'], { env })), /Núcleo \(2 test sets/);
  assert.equal(gitStatus(dir), '');
});

test('mejora continua: aprendizajes del repo y generales, propuesta y aplicado', async () => {
  const { dir, env } = await preparar();
  assert.match(texto(await qach(dir, ['mejoras'], { env })), /Nada pendiente/);
  await qach(dir, ['decision', 'Los escenarios de error van en un feature aparte', '--origen', 'ABC-123'], { env });
  await qach(dir, ['decision', 'Antes de sugerir casos, preguntar el canal (app o web)', '--alcance', 'kit'], { env });
  fs.writeFileSync(path.join(dir, '.qach/historial.json'), JSON.stringify([{ firmas: ['Causa desconocida|Error: sesión vencida #'] }, { firmas: ['Causa desconocida|Error: sesión vencida #'] }]));
  assert.match(texto(await qach(dir, ['status'], { env })), /Aprendizajes pendientes: 1 del repo · 1 generales → qach mejoras/);
  const r = texto(await qach(dir, ['mejoras'], { env }));
  assert.match(r, /Del repo \(1\)[\s\S]*Los escenarios de error van en un feature aparte \(ABC-123\)/);
  assert.match(r, /Generales \(1\)[\s\S]*preguntar el canal \(app o web\) \(qach-mobile-\w+\)/);
  assert.match(r, /×2 Error: sesión vencida #/);

  const g1 = await qach(dir, ['mejoras', 'guardar'], { env, stdin: '# Propuesta de mejoras qach\n| 1 | Preguntar el canal | skills/qach-casos/SKILL.md | … | … |' });
  const id1 = /Documento (\d{8}-\d{6}(?:-\d+)?) guardado/.exec(texto(g1))[1];
  assert.match(texto(g1), /1 aprendizajes generales quedan "en propuesta"/);
  assert.match(fs.readFileSync(path.join(env.QACH_HOME, '.config/qach/aprendizajes.md'), 'utf8'), new RegExp(`\\| en propuesta ${id1} \\|`));

  // Un segundo documento reemplaza al primero: lleva lo que estaba en propuesta y lo nuevo, y aplicarlo cierra todo.
  await qach(dir, ['decision', 'Los nombres de build los define el repo', '--alcance', 'kit'], { env });
  const g = await qach(dir, ['mejoras', 'guardar'], { env, stdin: '# Propuesta de mejoras qach\n| 1 | Preguntar el canal | … | … | … |\n| 2 | Build del repo | … | … | … |' });
  const id = /Documento (\d{8}-\d{6}(?:-\d+)?) guardado/.exec(texto(g))[1];
  assert.notEqual(id, id1);
  assert.match(texto(g), /2 aprendizajes generales quedan "en propuesta"[\s\S]*Reemplaza a /);
  const doc = texto(await qach(dir, ['mejoras', 'mostrar'], { env }));
  assert.match(doc, /^# Documento de mejora[\s\S]*Reemplaza a [\s\S]*# Propuesta de mejoras qach[\s\S]*preguntar el canal[\s\S]*nombres de build/);
  // Nada del proyecto: ni correcciones del repo, ni su origen, ni fallas sin causa
  assert.doesNotMatch(doc, /Los escenarios de error van en un feature aparte|ABC-123|qach-mobile-|sesión vencida|correcciones de este repo|Fallas sin causa/);
  assert.match(texto(await qach(dir, ['mejoras', 'aplicada', id1], { env })), /0 aprendizajes[\s\S]*fue reemplazado por /);
  assert.match(texto(await qach(dir, ['mejoras', 'aplicada', id], { env })), /2 aprendizajes generales marcados como aplicados/);
  assert.match(texto(await qach(dir, ['mejoras', 'aplicada', 'repo'], { env })), /1 aprendizajes del repo marcados como aplicados/);
  assert.match(fs.readFileSync(path.join(dir, '.qach/decisiones.md'), 'utf8'), /\| ABC-123 \| aplicado \d\d\/\d\d\/\d{4} \|/);
  assert.doesNotMatch(texto(await qach(dir, ['status'], { env })), /Aprendizajes pendientes/);
  assert.equal(gitStatus(dir), '');
});
