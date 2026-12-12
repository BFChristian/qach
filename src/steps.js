// Lectura estática de step definitions (Cucumber JS/TS) y matching contra pasos de Gherkin.
import { leerTexto, listarArchivos, rel } from './util/fs.js';

const EXT_CODIGO = /\.(m|c)?[tj]sx?$/;
const RE_DEF =
  /\b(Given|When|Then|defineStep|Step|Dado|Cuando|Entonces)\s*\(\s*(?:(['"`])((?:\\.|(?!\2)[^\\])*)\2|\/((?:\\.|[^/\\\n])+)\/([a-z]*))/g;

const escaparRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const PARAMETROS = {
  int: '-?\\d+',
  float: '-?\\d*\\.?\\d+',
  word: '[^\\s]+',
  string: '(?:"[^"]*"|\'[^\']*\')',
  '': '.*',
  bigdecimal: '-?\\d*\\.?\\d+',
  double: '-?\\d*\\.?\\d+',
  byte: '-?\\d+',
  short: '-?\\d+',
  long: '-?\\d+',
  biginteger: '-?\\d+',
};

// Convierte una Cucumber Expression a RegExp.
export function expresionARegex(expr) {
  const especial = (c) => /[\s{}()/\\]/.test(c);
  const leerPalabra = (desde) => {
    let j = desde;
    while (j < expr.length && !especial(expr[j])) j++;
    return [expr.slice(desde, j), j];
  };
  let out = '';
  let i = 0;
  while (i < expr.length) {
    const c = expr[i];
    if (c === '\\' && i + 1 < expr.length) {
      out += escaparRegex(expr[i + 1]);
      i += 2;
    } else if (c === '{') {
      const fin = expr.indexOf('}', i);
      const nombre = fin > i ? expr.slice(i + 1, fin) : '';
      out += `(${PARAMETROS[nombre] ?? '.*?'})`;
      i = fin > i ? fin + 1 : i + 1;
    } else if (c === '(') {
      const fin = expr.indexOf(')', i);
      if (fin < 0) {
        out += '\\(';
        i++;
      } else {
        out += `(?:${escaparRegex(expr.slice(i + 1, fin))})?`;
        i = fin + 1;
      }
    } else if (!especial(c)) {
      // Palabra, con posibles alternativas: palabra1/palabra2
      let [palabra, j] = leerPalabra(i);
      const alternativas = [palabra];
      while (expr[j] === '/' && j + 1 < expr.length && !especial(expr[j + 1])) {
        [palabra, j] = leerPalabra(j + 1);
        alternativas.push(palabra);
      }
      out += alternativas.length > 1 ? `(?:${alternativas.map(escaparRegex).join('|')})` : escaparRegex(alternativas[0]);
      i = j;
    } else {
      out += escaparRegex(c);
      i++;
    }
  }
  return new RegExp(`^${out}$`);
}

export function parsearSteps(texto, ruta = '') {
  const defs = [];
  RE_DEF.lastIndex = 0;
  let m;
  while ((m = RE_DEF.exec(texto))) {
    const linea = texto.slice(0, m.index).split('\n').length;
    if (m[3] !== undefined) {
      const patron = m[3].replace(/\\(['"`])/g, '$1');
      let regex;
      try {
        regex = expresionARegex(patron);
      } catch {
        regex = null;
      }
      defs.push({ ruta, linea, keyword: m[1], tipo: 'expresion', patron, regex });
    } else {
      let regex;
      try {
        regex = new RegExp(m[4], m[5].replace(/[gy]/g, ''));
      } catch {
        regex = null;
      }
      defs.push({ ruta, linea, keyword: m[1], tipo: 'regex', patron: `/${m[4]}/${m[5]}`, regex });
    }
  }
  return defs;
}

export function cargarSteps(raiz, carpetas) {
  const defs = [];
  const archivos = [];
  for (const c of carpetas) {
    for (const p of listarArchivos(`${raiz}/${c}`, (f) => EXT_CODIGO.test(f) && !f.endsWith('.d.ts'))) {
      archivos.push(rel(raiz, p));
      defs.push(...parsearSteps(leerTexto(p, ''), rel(raiz, p)));
    }
  }
  return { defs, archivos };
}

export function buscarDefiniciones(defs, textoPaso) {
  const out = [];
  for (const d of defs) {
    if (!d.regex) continue;
    d.regex.lastIndex = 0;
    if (d.regex.test(textoPaso)) out.push(d);
  }
  return out;
}

// Reemplaza <param> por un valor de ejemplo plausible cuando no hay Examples.
export const textoConcreto = (texto) => texto.replace(/<([^<>]+)>/g, '1');
