// Parser de Gherkin liviano (inglés y español). Alcanza para buscar, validar, auditar y reportar.
import { leerTexto, listarArchivos, rel } from './util/fs.js';

const KW = {
  feature: /^(Feature|Característica|Caracteristica|Funcionalidad|Necesidad del negocio|Requisito):\s*(.*)$/i,
  rule: /^(Rule|Regla):\s*(.*)$/i,
  background: /^(Background|Antecedentes|Contexto):\s*(.*)$/i,
  outline: /^(Scenario Outline|Scenario Template|Esquema del escenario|Esquema del Escenario):\s*(.*)$/i,
  scenario: /^(Scenario|Example|Escenario|Ejemplo):\s*(.*)$/i,
  examples: /^(Examples|Scenarios|Ejemplos|Escenarios):\s*(.*)$/i,
  step: /^(Given|When|Then|And|But|\*|Dado|Dada|Dados|Dadas|Cuando|Entonces|Y|E|Pero)\s+(.*)$/,
};

const celdas = (linea) =>
  linea
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());

export function parsearFeature(texto, ruta = '') {
  const feature = { ruta, nombre: '', linea: 0, tags: [], fondo: [], escenarios: [] };
  const lineas = texto.split(/\r?\n/);
  let tagsPendientes = [];
  let actual = null; // escenario actual
  let ejemplos = null; // bloque Examples actual
  let enFondo = false;
  let enDocString = null;
  let ultimoPaso = null;

  lineas.forEach((cruda, i) => {
    const n = i + 1;
    const l = cruda.trim();
    if (enDocString) {
      if (l.startsWith(enDocString)) enDocString = null;
      return;
    }
    if (l.startsWith('"""') || l.startsWith('```')) {
      enDocString = l.slice(0, 3);
      return;
    }
    if (!l || l.startsWith('#')) return;
    if (l.startsWith('@')) {
      tagsPendientes.push(...l.split(/\s+/).filter((t) => t.startsWith('@')));
      return;
    }
    let m;
    if ((m = KW.feature.exec(l))) {
      Object.assign(feature, { nombre: m[2].trim(), linea: n, tags: tagsPendientes });
      tagsPendientes = [];
      return;
    }
    if ((m = KW.rule.exec(l))) {
      tagsPendientes = [];
      return;
    }
    if ((m = KW.background.exec(l))) {
      enFondo = true;
      actual = null;
      ejemplos = null;
      tagsPendientes = [];
      return;
    }
    if ((m = KW.outline.exec(l)) || (m = KW.scenario.exec(l))) {
      const esOutline = KW.outline.test(l);
      enFondo = false;
      ejemplos = null;
      actual = { tipo: esOutline ? 'outline' : 'scenario', nombre: m[2].trim(), linea: n, tags: tagsPendientes, pasos: [], ejemplos: [] };
      feature.escenarios.push(actual);
      tagsPendientes = [];
      return;
    }
    if ((m = KW.examples.exec(l))) {
      if (actual) {
        ejemplos = { tags: tagsPendientes, linea: n, cabecera: null, filas: [] };
        actual.ejemplos.push(ejemplos);
      }
      tagsPendientes = [];
      return;
    }
    if (l.startsWith('|')) {
      if (ejemplos) {
        if (!ejemplos.cabecera) ejemplos.cabecera = celdas(l);
        else ejemplos.filas.push({ valores: celdas(l), linea: n });
      } else if (ultimoPaso) ultimoPaso.tabla = (ultimoPaso.tabla ?? 0) + 1;
      return;
    }
    if ((m = KW.step.exec(l))) {
      const paso = { keyword: m[1], texto: m[2].trim(), linea: n };
      ultimoPaso = paso;
      if (enFondo) feature.fondo.push(paso);
      else if (actual) actual.pasos.push(paso);
    }
  });
  return feature;
}

// Expande un escenario a sus variantes concretas (un Outline da una por fila de Examples, con los tags de su Examples).
export function variantes(escenario) {
  if (escenario.tipo !== 'outline') return [{ nombre: escenario.nombre, valores: {}, linea: escenario.linea, tags: [], pasos: escenario.pasos }];
  const out = [];
  for (const ej of escenario.ejemplos) {
    for (const fila of ej.filas) {
      const valores = Object.fromEntries((ej.cabecera ?? []).map((c, i) => [c, fila.valores[i] ?? '']));
      const sust = (t) => t.replace(/<([^<>]+)>/g, (mm, k) => (k in valores ? valores[k] : mm));
      out.push({ nombre: sust(escenario.nombre), valores, linea: fila.linea, tags: ej.tags ?? [], pasos: escenario.pasos.map((p) => ({ ...p, texto: sust(p.texto) })) });
    }
  }
  return out.length ? out : [{ nombre: escenario.nombre, valores: {}, linea: escenario.linea, tags: [], pasos: escenario.pasos }];
}

// Cada ejecución concreta de un feature (escenario o fila de Examples) con su línea y todos sus tags.
export function unidades(feature) {
  return feature.escenarios.flatMap((e) => variantes(e).map((v) => ({ escenario: e, nombre: v.nombre, linea: v.linea, tags: [...feature.tags, ...e.tags, ...v.tags] })));
}

// Evalúa una expresión de tags de Cucumber (not, and, or y paréntesis). null si no se puede interpretar.
export function evaluarTags(expr, tags) {
  if (!expr || !String(expr).trim()) return true;
  const toks = String(expr).match(/\(|\)|[^\s()]+/g) ?? [];
  const hay = new Set(tags);
  let i = 0;
  const primario = () => {
    const t = toks[i++];
    if (t === undefined) throw new Error('expresión incompleta');
    if (t.toLowerCase() === 'not') return !primario();
    if (t === '(') {
      const v = o();
      if (toks[i++] !== ')') throw new Error('falta )');
      return v;
    }
    if (t.startsWith('@')) return hay.has(t);
    throw new Error(`token ${t}`);
  };
  const y = () => {
    let v = primario();
    while (toks[i]?.toLowerCase() === 'and') {
      i++;
      const d = primario();
      v = v && d;
    }
    return v;
  };
  const o = () => {
    let v = y();
    while (toks[i]?.toLowerCase() === 'or') {
      i++;
      const d = y();
      v = v || d;
    }
    return v;
  };
  try {
    const v = o();
    return i === toks.length ? v : null;
  } catch {
    return null;
  }
}

// Tags del target y tags pedidos: se cumplen los dos.
export const combinarTags = (base, pedido) => (base && pedido ? `(${base}) and (${pedido})` : base || pedido || null);

// Regex que reconoce los nombres concretos generados a partir de un Outline.
export function regexNombreOutline(nombre) {
  const partes = nombre.split(/<[^<>]+>/).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`^${partes.join('.+?')}$`);
}

export function cargarFeatures(raiz, carpetas) {
  const out = [];
  const vistos = new Set();
  for (const c of carpetas.length ? carpetas : ['.']) {
    for (const p of listarArchivos(`${raiz}/${c}`, (f) => f.endsWith('.feature'))) {
      if (vistos.has(p)) continue;
      vistos.add(p);
      out.push(parsearFeature(leerTexto(p, ''), rel(raiz, p)));
    }
  }
  return out;
}

export const contarEscenarios = (features) => features.reduce((a, f) => a + f.escenarios.reduce((b, e) => b + variantes(e).length, 0), 0);
