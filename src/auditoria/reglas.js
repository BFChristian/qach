// Reglas determinísticas sobre el código de tests. Las usan `validar --changed` (solo cambios) y `auditar` (todo o --since).
import path from 'node:path';
import { leerTexto, existe } from '../util/fs.js';
import { cargarFeatures, variantes, parsearFeature } from '../gherkin.js';
import { cargarSteps, buscarDefiniciones, textoConcreto } from '../steps.js';
import { archivosDe } from '../mapa.js';
import { normalizar } from '../util/texto.js';

const EXT_CODIGO = /\.(m|c)?[tj]sx?$/;
const RE_SPEC = /\.(spec|test)\.(m|c)?[tj]sx?$/;

export const REGLAS = {
  'spec-nuevo': 'En repos Gherkin no se crea un .spec/.test nuevo: el caso va como escenario en un .feature.',
  'step-indefinido': 'Paso sin step definition.',
  'step-ambiguo': 'Paso que coincide con más de una step definition.',
  gherkin: 'Estructura Gherkin inválida.',
  'nombre-repetido': 'Nombre de escenario repetido.',
  'sin-tags': 'Escenario sin tags (ni propios ni del feature).',
  'espera-fija': 'Espera fija (pause/sleep/waitForTimeout): usar esperas por condición.',
  'only-skip': '.only/.skip olvidado.',
  credencial: 'Posible credencial o secreto hardcodeado.',
  'console-log': 'console.log en steps o page objects.',
  'step-duplicado': 'Dos step definitions con el mismo patrón.',
  'step-sin-uso': 'Step definition que ningún feature usa.',
  'po-sin-uso': 'Page/screen object que nadie importa.',
  'ruta-conf': 'Ruta configurada que no existe.',
};

const hallazgo = (sev, regla, ruta, linea, mensaje) => ({ sev, regla, ruta, linea, mensaje: mensaje ?? REGLAS[regla] });

function reglasDeCodigo(ruta, texto, { esStep, esPo, esSpec }) {
  const out = [];
  texto.split('\n').forEach((l, i) => {
    const n = i + 1;
    if (/^\s*(\/\/|\*)/.test(l)) return;
    if (/\b(browser|driver)\.pause\s*\(|\bsleep\s*\(\s*\d|waitForTimeout\s*\(|new Promise\s*\(\s*\(?\w*\)?\s*=>\s*setTimeout/.test(l)) out.push(hallazgo('aviso', 'espera-fija', ruta, n));
    if (/\b(it|describe|test|context|Scenario)\.only\s*\(/.test(l)) out.push(hallazgo('error', 'only-skip', ruta, n, '.only olvidado: deja afuera al resto de los tests.'));
    else if (esSpec && /\b(it|describe|test)\.skip\s*\(/.test(l)) out.push(hallazgo('aviso', 'only-skip', ruta, n, '.skip: confirmar que es intencional y tiene ticket.'));
    if (/(password|passwd|contrase[ñn]a|secret|token|api[_-]?key|access[_-]?key)\w*\s*[:=]\s*['"`][^'"`\s]{4,}['"`]/i.test(l) && !/process\.env/.test(l)) out.push(hallazgo('error', 'credencial', ruta, n));
    if ((esStep || esPo) && /\bconsole\.log\s*\(/.test(l)) out.push(hallazgo('aviso', 'console-log', ruta, n));
  });
  return out;
}

/**
 * @param {object} repo
 * @param {{ alcance?: string[]|null, modo: 'validar'|'auditar', nuevos?: string[] }} opciones
 *   alcance: rutas relativas a revisar (null = todo). nuevos: archivos sin trackear (para spec-nuevo).
 */
export function analizar(repo, { alcance = null, modo = 'auditar', nuevos = [] } = {}) {
  const { raiz, config } = repo;
  const enAlcance = (r) => !alcance || alcance.includes(r);
  const gherkin = config.stack === 'wdio-cucumber' || config.rutas.features.length > 0;
  const out = [];

  // Rutas de la config
  if (modo === 'auditar') {
    for (const [tipo, lista] of Object.entries(config.rutas)) for (const r of lista) if (!existe(path.join(raiz, r))) out.push(hallazgo('error', 'ruta-conf', '.qach/config.json', 0, `rutas.${tipo}: "${r}" no existe.`));
    for (const [n, c] of Object.entries(config.confs ?? {})) if (c && !existe(path.join(raiz, c))) out.push(hallazgo('error', 'ruta-conf', '.qach/config.json', 0, `confs.${n}: "${c}" no existe.`));
  }

  const features = cargarFeatures(raiz, config.rutas.features);
  const { defs, archivos: archivosSteps } = cargarSteps(raiz, config.rutas.steps);
  const pageObjects = archivosDe(raiz, config.rutas.pageObjects, (f) => EXT_CODIGO.test(f));
  const specs = archivosDe(raiz, config.rutas.tests, (f) => RE_SPEC.test(f));

  // .spec nuevo en repo Gherkin
  if (gherkin) {
    for (const n of nuevos) if (RE_SPEC.test(n) && !/node_modules/.test(n)) out.push(hallazgo('error', 'spec-nuevo', n, 1));
  }

  // Features: estructura, pasos sin definir/ambiguos, tags, nombres
  const usosDef = new Map();
  const nombres = new Map();
  for (const f of features) {
    const revisar = enAlcance(f.ruta);
    if (revisar && !f.nombre) out.push(hallazgo('error', 'gherkin', f.ruta, 1, 'Falta "Feature:" con nombre.'));
    const enFeature = new Set();
    for (const e of f.escenarios) {
      const clave = normalizar(e.nombre);
      if (revisar) {
        if (!e.pasos.length) out.push(hallazgo('error', 'gherkin', f.ruta, e.linea, `Escenario sin pasos: "${e.nombre}".`));
        if (e.tipo === 'outline' && !e.ejemplos.some((x) => x.filas.length)) out.push(hallazgo('error', 'gherkin', f.ruta, e.linea, `Outline sin filas en Examples: "${e.nombre}".`));
        if (enFeature.has(clave)) out.push(hallazgo('error', 'gherkin', f.ruta, e.linea, `Escenario repetido en el mismo feature: "${e.nombre}".`));
        if (!e.tags.length && !f.tags.length) out.push(hallazgo('aviso', 'sin-tags', f.ruta, e.linea, `Sin tags: "${e.nombre}".`));
      }
      enFeature.add(clave);
      if (!nombres.has(clave)) nombres.set(clave, []);
      nombres.get(clave).push(`${f.ruta}:${e.linea}`);
      const vs = variantes(e);
      const pasos = [...f.fondo, ...(vs[0]?.pasos ?? e.pasos)];
      for (const p of pasos) {
        const texto = textoConcreto(p.texto);
        const encontrados = buscarDefiniciones(defs, texto);
        for (const d of encontrados) usosDef.set(d, (usosDef.get(d) ?? 0) + 1);
        if (!revisar || !defs.length) continue;
        if (!encontrados.length) out.push(hallazgo('error', 'step-indefinido', f.ruta, p.linea, `Paso sin step definition: "${p.texto}".`));
        else if (encontrados.length > 1) out.push(hallazgo('error', 'step-ambiguo', f.ruta, p.linea, `"${p.texto}" coincide con ${encontrados.map((d) => `${d.ruta}:${d.linea}`).join(' y ')}.`));
      }
    }
  }
  if (modo === 'auditar') {
    for (const [, lugares] of nombres) {
      if (lugares.length < 2) continue;
      const [primero, ...resto] = lugares;
      for (const l of resto) {
        const [r, n] = l.split(/:(?=\d+$)/);
        if (enAlcance(r)) out.push(hallazgo('aviso', 'nombre-repetido', r, Number(n), `Nombre repetido (también en ${primero}).`));
      }
    }
  }

  // Step definitions: duplicadas y sin uso
  const porPatron = new Map();
  for (const d of defs) {
    if (porPatron.has(d.patron) && enAlcance(d.ruta)) out.push(hallazgo('aviso', 'step-duplicado', d.ruta, d.linea, `Mismo patrón que ${porPatron.get(d.patron).ruta}:${porPatron.get(d.patron).linea}: ${d.patron}`));
    else porPatron.set(d.patron, d);
    if (modo === 'auditar' && features.length && !usosDef.get(d) && enAlcance(d.ruta)) out.push(hallazgo('aviso', 'step-sin-uso', d.ruta, d.linea, `Sin uso: ${d.patron}`));
  }

  // Código: steps, page objects y specs
  const codigo = [...new Set([...archivosSteps, ...pageObjects, ...specs])];
  for (const r of codigo) {
    if (!enAlcance(r)) continue;
    out.push(...reglasDeCodigo(r, leerTexto(path.join(raiz, r), ''), { esStep: archivosSteps.includes(r), esPo: pageObjects.includes(r), esSpec: specs.includes(r) }));
  }

  // Page objects sin uso
  if (modo === 'auditar' && pageObjects.length) {
    const fuentes = [...archivosSteps, ...pageObjects, ...specs].map((r) => leerTexto(path.join(raiz, r), '')).join('\n');
    for (const po of pageObjects) {
      if (!enAlcance(po)) continue;
      const base = path.basename(po).replace(EXT_CODIGO, '');
      const re = new RegExp(`['"\`][^'"\`]*\\b${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\.(m|c)?[tj]sx?)?['"\`]`);
      if (!re.test(fuentes)) out.push(hallazgo('aviso', 'po-sin-uso', po, 1, `Nadie importa ${path.basename(po)}.`));
    }
  }
  return out;
}

export function resumenHallazgos(hallazgos, max = 25) {
  const errores = hallazgos.filter((h) => h.sev === 'error');
  const avisos = hallazgos.filter((h) => h.sev === 'aviso');
  const porRegla = {};
  for (const h of hallazgos) porRegla[h.regla] = (porRegla[h.regla] ?? 0) + 1;
  const ordenados = [...errores, ...avisos];
  return {
    errores: errores.length,
    avisos: avisos.length,
    porRegla,
    lineas: ordenados.slice(0, max).map((h) => `${h.sev === 'error' ? '✖' : '⚠'} [${h.regla}] ${h.ruta}${h.linea ? `:${h.linea}` : ''} ${h.mensaje}`),
    resto: Math.max(0, ordenados.length - max),
  };
}

export { parsearFeature };
