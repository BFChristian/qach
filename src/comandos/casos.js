// qach casos nombres | validar (JSON por stdin) | registrar <KEY> | verificar <KEY> | lista
// Semántica de nombres del proyecto y la regla "sin test set y test cases no se automatiza".
import path from 'node:path';
import fs from 'node:fs';
import { contextoRepo } from '../config.js';
import { leerJson, escribirJson, existe } from '../util/fs.js';
import { EXIT, errorUso, errorPreguntar } from '../salida.js';

const escapar = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const limpiar = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

// "[{testSet}] {caso}" → /^\[Alta de cliente\] (.+?)$/ (las variables conocidas van literales)
export function patronARegex(patron, valores = {}) {
  let re = '';
  let i = 0;
  for (const m of patron.matchAll(/\{(\w+)\}/g)) {
    re += escapar(patron.slice(i, m.index)) + (valores[m[1]] != null ? escapar(valores[m[1]]) : '(.+?)');
    i = m.index + m[0].length;
  }
  return new RegExp(`^${re}${escapar(patron.slice(i))}$`);
}

const aplicar = (patron, valores) => patron.replace(/\{(\w+)\}/g, (t, k) => valores[k] ?? t);

function preguntaNombres() {
  return errorPreguntar(
    [
      'casos.nombres — ¿Cómo nombran test sets y test cases en este proyecto? Ej.: test set "{producto}" · caso "[{testSet}] {caso}" · error "[{testSet}] Error: {caso}". Guardalo con qach config set casos.nombres.testCase "<patrón>" (ídem testSet y testCaseError) y sumá 2 o 3 nombres reales con qach config agregar casos.ejemplos "<nombre>".',
    ],
    'La semántica de nombres de casos no está configurada',
  );
}

const rutaRegistro = (repo, key) => path.join(repo.rutas.casos, `${key.toUpperCase()}.json`);

export default async function casos(ctx) {
  const repo = contextoRepo(ctx.cwd);
  const conf = repo.config.casos;
  const [accion = 'nombres', key] = ctx.args;

  if (accion === 'nombres') {
    if (!conf.nombres.testCase) throw preguntaNombres();
    return {
      codigo: EXIT.OK,
      lineas: [
        `Test set:  ${conf.nombres.testSet ?? '(libre)'}`,
        `Test case: ${conf.nombres.testCase}`,
        `Error:     ${conf.nombres.testCaseError ?? '(igual que test case)'}`,
        ...(conf.ejemplos.length ? ['Ejemplos:', ...conf.ejemplos.slice(0, 8).map((e) => `  ${e}`)] : ['Sin ejemplos guardados (qach config agregar casos.ejemplos "<nombre>").']),
      ],
    };
  }

  if (accion === 'validar') {
    if (!conf.nombres.testCase) throw preguntaNombres();
    let datos;
    try {
      datos = JSON.parse(await ctx.stdin());
    } catch {
      throw errorUso('qach casos validar espera JSON por stdin: {"testSet":"<nombre>","casos":[{"nombre":"…","tipo":"positivo|error|borde"}]}');
    }
    const testSet = limpiar(datos.testSet);
    const lineas = [];
    let malos = 0;
    if (conf.nombres.testSet && testSet && !patronARegex(conf.nombres.testSet).test(testSet)) {
      malos++;
      lineas.push(`✖ test set "${testSet}" no sigue "${conf.nombres.testSet}"`);
    } else if (testSet) lineas.push(`✔ test set ${testSet}`);
    for (const c of datos.casos ?? []) {
      const nombre = limpiar(typeof c === 'string' ? c : c.nombre);
      const tipo = typeof c === 'string' ? 'positivo' : c.tipo ?? 'positivo';
      const patron = tipo === 'error' && conf.nombres.testCaseError ? conf.nombres.testCaseError : conf.nombres.testCase;
      if (patronARegex(patron, { testSet: testSet || null }).test(nombre)) {
        lineas.push(`✔ ${nombre}`);
        continue;
      }
      malos++;
      const caso = nombre.replace(/^\[[^\]]*\]\s*/, '').replace(/^error\s*[:-]\s*/i, '');
      lineas.push(`✖ "${nombre}" no sigue "${patron}" → "${aplicar(patron, { testSet, producto: testSet, caso })}"`);
    }
    lineas.unshift(`${malos ? `${malos} nombre(s) a corregir` : 'Nombres OK'} según la semántica del proyecto:`);
    return { codigo: malos ? EXIT.FALLA : EXIT.OK, lineas };
  }

  if (accion === 'registrar') {
    if (!key) throw errorUso('Uso: qach casos registrar <KEY-historia> --test-set <KEY> --nombre "<test set>" --casos <K1,K2,…>');
    const ts = typeof ctx.flags['test-set'] === 'string' ? ctx.flags['test-set'].toUpperCase() : null;
    const nuevos = typeof ctx.flags.casos === 'string' ? ctx.flags.casos.split(',').map((k) => k.trim().toUpperCase()).filter(Boolean) : [];
    if (!ts || !nuevos.length) throw errorUso('Faltan --test-set y --casos. Ej.: qach casos registrar ABC-123 --test-set ABC-200 --nombre "Alta de cliente" --casos ABC-201,ABC-202');
    const previo = leerJson(rutaRegistro(repo, key), null);
    const registro = {
      historia: key.toUpperCase(),
      testSet: { key: ts, nombre: typeof ctx.flags.nombre === 'string' ? ctx.flags.nombre : previo?.testSet?.nombre ?? null },
      casos: [...new Set([...(previo?.testSet?.key === ts ? previo.casos : []), ...nuevos])],
      fecha: ctx.ahora().toISOString(),
    };
    escribirJson(rutaRegistro(repo, key), registro);
    return { codigo: EXIT.OK, lineas: [`${registro.historia}: test set ${ts}${registro.testSet.nombre ? ` (${registro.testSet.nombre})` : ''} · ${registro.casos.length} test cases registrados.`] };
  }

  if (accion === 'verificar') {
    if (!key) throw errorUso('Uso: qach casos verificar <KEY-historia>');
    const r = leerJson(rutaRegistro(repo, key), null);
    if (r?.testSet?.key && r.casos.length) {
      return { codigo: EXIT.OK, lineas: [`${r.historia}: test set ${r.testSet.key}${r.testSet.nombre ? ` (${r.testSet.nombre})` : ''} · ${r.casos.length} test cases → se puede automatizar.`, `Tags para los escenarios: ${r.casos.map((c) => `@${c}`).join(' ')}`] };
    }
    if (!conf.requerirAntesDeAutomatizar) return { codigo: EXIT.OK, lineas: [`⚠ ${key.toUpperCase()} no tiene casos registrados, pero la regla está desactivada en este repo (casos.requerirAntesDeAutomatizar).`] };
    throw errorPreguntar(
      [
        `${key.toUpperCase()} no tiene test set ni test cases registrados. Regla de calidad: primero análisis → test set y test cases en Jira → registro, y recién después la automatización. ¿Los armamos ahora?`,
        `Si ya existen en Jira, registralos: qach casos registrar ${key.toUpperCase()} --test-set <KEY> --nombre "<test set>" --casos <K1,K2,…>`,
      ],
      'Sin casos no se automatiza',
    );
  }

  if (accion === 'lista') {
    const archivos = existe(repo.rutas.casos) ? fs.readdirSync(repo.rutas.casos).filter((f) => f.endsWith('.json')) : [];
    if (!archivos.length) return { codigo: EXIT.OK, lineas: ['No hay casos registrados todavía.'] };
    return {
      codigo: EXIT.OK,
      lineas: archivos.map((f) => {
        const r = leerJson(path.join(repo.rutas.casos, f), {});
        return `${r.historia} → ${r.testSet?.key}${r.testSet?.nombre ? ` (${r.testSet.nombre})` : ''} · ${r.casos?.length ?? 0} casos`;
      }),
    };
  }
  throw errorUso('Uso: qach casos nombres | validar | registrar <KEY> | verificar <KEY> | lista');
}
