// Pantalla de Appium Inspector (XML del page source) contra los selectores de un page o screen object.
// El XML no pasa por el modelo: el CLI lo lee y devuelve solo qué selectores siguen, cuáles faltan y qué elementos son nuevos.

const ENTIDADES = { quot: '"', apos: "'", amp: '&', lt: '<', gt: '>' };
const decodificar = (s) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
    return ENTIDADES[e] ?? m;
  });

const IGNORAR_TAGS = new Set(['hierarchy', 'AppiumAUT']);

export function parsearPantalla(xml) {
  const elementos = [];
  for (const m of String(xml).matchAll(/<([A-Za-z_][\w.:-]*)((?:\s+[\w:.-]+\s*=\s*"[^"]*")*)\s*\/?>/g)) {
    if (IGNORAR_TAGS.has(m[1])) continue;
    const attrs = {};
    for (const a of m[2].matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)) attrs[a[1]] = decodificar(a[2]);
    elementos.push({ tag: m[1], attrs });
  }
  const plataforma = elementos.some((e) => e.tag.startsWith('XCUIElementType')) ? 'ios' : 'android';
  return { plataforma, elementos };
}

// Strings del código con su línea. Los template literals con ${…} quedan como dinámicos.
export function stringsDelCodigo(codigo) {
  const out = [];
  const t = String(codigo);
  let linea = 1;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === '\n') {
      linea++;
      continue;
    }
    if (c === '/' && t[i + 1] === '/') {
      while (i < t.length && t[i] !== '\n') i++;
      i--;
      continue;
    }
    if (c === '/' && t[i + 1] === '*') {
      const fin = t.indexOf('*/', i + 2);
      const fragmento = t.slice(i, fin < 0 ? t.length : fin + 2);
      linea += (fragmento.match(/\n/g) ?? []).length;
      i = fin < 0 ? t.length : fin + 1;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      const inicio = linea;
      let valor = '';
      let dinamico = false;
      let j = i + 1;
      for (; j < t.length; j++) {
        const d = t[j];
        if (d === '\\') {
          valor += t[j + 1] ?? '';
          j++;
          continue;
        }
        if (d === c) break;
        if (d === '\n') {
          if (c !== '`') break;
          linea++;
        }
        if (c === '`' && d === '$' && t[j + 1] === '{') dinamico = true;
        valor += d;
      }
      out.push({ valor, linea: inicio, dinamico });
      i = j;
    }
  }
  return out;
}

const cond = (attr, op, valor) => ({ attr, op, valor });
const comillas = /(["'])((?:\\.|(?!\1).)*)\1/;

// Selector → { tipo, plataforma (android | ios | ambas), condiciones: [{ attr, op, valor }] } o null si no es un selector.
export function clasificarSelector(s) {
  const v = s.trim();
  if (!v) return null;
  if (v.startsWith('~')) return { tipo: 'accessibility id', plataforma: 'ambas', condiciones: [cond('accesibilidad', '==', v.slice(1))] };
  if (/^id=/.test(v)) return { tipo: 'id', plataforma: 'ambas', condiciones: [cond('id', '==', v.slice(3))] };
  if (/^[\w.]+:id\/[\w.-]+$/.test(v)) return { tipo: 'resource-id', plataforma: 'android', condiciones: [cond('id', '==', v)] };
  if (v.startsWith('android=')) {
    const condiciones = [];
    const mapa = { resourceId: ['id', '=='], text: ['text', '=='], textContains: ['text', 'contains'], textStartsWith: ['text', 'starts'], description: ['content-desc', '=='], descriptionContains: ['content-desc', 'contains'], className: ['tipo', '=='] };
    for (const m of v.matchAll(/\.?(resourceId|textContains|textStartsWith|text|descriptionContains|description|className)\(\s*(["'])((?:\\.|(?!\2).)*)\2\s*\)/g)) {
      const [attr, op] = mapa[m[1]];
      condiciones.push(cond(attr, op, m[3]));
    }
    return condiciones.length ? { tipo: 'UiSelector', plataforma: 'android', condiciones } : { tipo: 'UiSelector', plataforma: 'android', condiciones: [], sinComparar: true };
  }
  const ios = /^-ios (predicate string|class chain):(.*)$/s.exec(v);
  if (ios) {
    const condiciones = [];
    const tipoChain = /XCUIElementType\w+/.exec(ios[2]);
    if (ios[1] === 'class chain' && tipoChain) condiciones.push(cond('tipo', '==', tipoChain[0]));
    for (const m of ios[2].matchAll(/\b(name|label|value|type)\s*(==|CONTAINS|BEGINSWITH)(?:\[[a-z]+\])?\s*(["'])((?:\\.|(?!\3).)*)\3/gi)) {
      const op = m[2] === '==' ? '==' : m[2].toUpperCase() === 'CONTAINS' ? 'contains' : 'starts';
      condiciones.push(cond(m[1] === 'type' ? 'tipo' : m[1], op, m[4]));
    }
    return { tipo: ios[1] === 'class chain' ? 'class chain' : 'predicate', plataforma: 'ios', condiciones, ...(condiciones.length ? {} : { sinComparar: true }) };
  }
  if (/^\(?\.?\/\//.test(v)) {
    // XPath: cada predicado de atributo tiene que existir en algún elemento (aproximación: no se recorre el árbol).
    const condiciones = [];
    for (const m of v.matchAll(/@([\w:-]+)\s*=\s*(["'])((?:(?!\2).)*)\2/g)) condiciones.push(cond(m[1], '==', m[3]));
    for (const m of v.matchAll(/(contains|starts-with)\(\s*@([\w:-]+)\s*,\s*(["'])((?:(?!\3).)*)\3\s*\)/g)) condiciones.push(cond(m[2], m[1] === 'contains' ? 'contains' : 'starts', m[4]));
    for (const m of v.matchAll(/text\(\)\s*=\s*(["'])((?:(?!\1).)*)\1/g)) condiciones.push(cond('text', '==', m[2]));
    return { tipo: 'xpath', plataforma: 'ambas', condiciones, separadas: true, ...(condiciones.length ? {} : { sinComparar: true }) };
  }
  return null;
}

// Valores de un elemento para una condición, según la plataforma del XML.
function valoresDe(e, attr) {
  const a = e.attrs;
  switch (attr) {
    case 'accesibilidad':
      return [a['content-desc'], a.name, a['accessibility-id']];
    case 'id': {
      const rid = a['resource-id'];
      return [rid, rid?.includes(':id/') ? rid.split(':id/')[1] : null, a.name];
    }
    case 'tipo':
      return [e.tag, a.class, a.type];
    default:
      return [a[attr]];
  }
}

const cumple = (e, c) =>
  valoresDe(e, c.attr).some((x) => {
    if (x == null || x === '') return false;
    if (c.op === '==') return x === c.valor;
    if (c.op === 'contains') return x.includes(c.valor);
    return x.startsWith(c.valor);
  });

// Elementos que cumple un selector (en XPath, alcanza con que cada condición la cumpla algún elemento).
export function coincidencias(sel, elementos) {
  if (sel.separadas) return sel.condiciones.every((c) => elementos.some((e) => cumple(e, c))) ? elementos.filter((e) => sel.condiciones.some((c) => cumple(e, c))) : [];
  return elementos.filter((e) => sel.condiciones.every((c) => cumple(e, c)));
}

export function selectoresDe(codigo) {
  const out = [];
  const vistos = new Set();
  for (const s of stringsDelCodigo(codigo)) {
    const sel = clasificarSelector(s.valor);
    if (!sel) continue;
    const clave = `${s.valor}|${s.dinamico}`;
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    out.push({ ...sel, texto: s.valor, linea: s.linea, dinamico: s.dinamico || /\$\{/.test(s.valor) });
  }
  return out;
}

const SISTEMA = /^(android:id\/|com\.android\.systemui)/;

// Elementos con identidad propia (id, accesibilidad o texto en algo tocable) que pueden ir a un page object.
export function elementosConId(pantalla) {
  const out = [];
  const vistos = new Set();
  for (const e of pantalla.elementos) {
    const a = e.attrs;
    let clave;
    let sugerido;
    if (pantalla.plataforma === 'android') {
      const rid = a['resource-id'] && !SISTEMA.test(a['resource-id']) ? a['resource-id'] : null;
      if (a['content-desc']) [clave, sugerido] = [`content-desc "${a['content-desc']}"`, `~${a['content-desc']}`];
      else if (rid) [clave, sugerido] = [`resource-id "${rid}"`, `id=${rid}`];
      else if (a.text && a.clickable === 'true') [clave, sugerido] = [`text "${a.text}" (tocable, sin id)`, null];
    } else if (a.name && (a.accessible === 'true' || /Button|TextField|SecureTextField|Switch|Cell|Link|StaticText/.test(e.tag))) {
      [clave, sugerido] = [`name "${a.name}"${a.label && a.label !== a.name ? ` · label "${a.label}"` : ''}`, `~${a.name}`];
    }
    if (!clave || vistos.has(clave)) continue;
    vistos.add(clave);
    out.push({ e, clave, sugerido, tipo: (a.class ?? e.tag).split('.').pop().replace('XCUIElementType', '') });
  }
  return out;
}

// Compara: siguen, faltan, dinámicos, de la otra plataforma y elementos nuevos (con id y sin ningún selector que los tome).
export function compararPantalla(pantalla, selectores) {
  const r = { siguen: [], faltan: [], dinamicos: [], otraPlataforma: [], nuevos: [] };
  const usados = new Set();
  for (const s of selectores) {
    if (s.dinamico || s.sinComparar) {
      r.dinamicos.push(s);
      continue;
    }
    if (s.plataforma !== 'ambas' && s.plataforma !== pantalla.plataforma) {
      r.otraPlataforma.push(s);
      continue;
    }
    const m = coincidencias(s, pantalla.elementos);
    if (m.length) {
      r.siguen.push(s);
      for (const e of m) usados.add(e);
    } else r.faltan.push(s);
  }
  r.nuevos = elementosConId(pantalla).filter((x) => !usados.has(x.e));
  return r;
}
