import path from 'node:path';
import { leerJson, escribirJson } from './util/fs.js';
import { raizRepo } from './util/git.js';
import { QachError, EXIT, errorPreguntar } from './salida.js';

export const DEFAULTS = Object.freeze({
  version: 1,
  stack: 'generico', // wdio-cucumber | playwright | generico
  plataforma: 'generico', // mobile | web | api | generico
  rutas: { features: [], steps: [], pageObjects: [], tests: [] },
  confs: {}, // nombre -> ruta de la conf
  targets: {}, // nombre -> { conf, paralelo, comando?, tags?, variables? } (tags y variables van en cada corrida de ese target)
  targetDefault: null,
  app: { variable: null, default: null, requerida: false, versiones: {} }, // versiones: nombre -> { valor, nota?, evitarPara? }
  alias: {}, // "alta cliente" -> "test/features/clientes/alta.feature"
  sinonimos: {}, // término de búsqueda -> equivalentes, ej. "alta": ["registro"]
  causas: [], // [{ patron, causa, accion? }]
  glosario: {}, // término -> traducción preferida
  ceremonia: [], // [{ nombre, comando, targets?, timeoutMs? }]
  presupuesto: { corridasPorLote: 12, repeticionesMismaFalla: 2, capturas: 3, lineasLog: 80 },
  jira: {
    patronKey: '[A-Z][A-Z0-9]+-\\d+',
    ambiente: '',
    proyecto: '', // clave del proyecto (ej. ABC)
    sitio: '', // cloudId o URL del sitio de Atlassian: el MCP lo pide en cada llamada (sale de getAccessibleAtlassianResources)
    filtro: '', // fragmento de JQL que acota las búsquedas al equipo (proyecto, equipo, componentes)
    cuenta: '', // accountId de Jira del usuario: solo se editan los issues que creó él; en los demás, solo comentarios
    tipos: { bug: 'Bug', historia: 'Story', testPlan: 'Test Plan', testSet: 'Test Set', test: 'Test' },
    tipoLink: 'Relates', // tipo de link entre test plan e historias
  },
  confluence: { espacios: [], paginas: [] }, // espacios y páginas raíz (ids) donde buscar documentación primero
  xray: { modo: 'manual' }, // manual: qach deja el checklist de lo que se carga a mano en Xray
  casos: {
    // Semántica de nombres del proyecto. Variables: {producto} {testSet} {caso}
    nombres: { testSet: null, testCase: null, testCaseError: null },
    ejemplos: [], // nombres reales de referencia para imitar
    referencia: null, // key de un test set real del que se infieren patrón y ejemplos
    requerirAntesDeAutomatizar: true, // regla: sin test set y test cases no se automatiza
  },
  regresion: {
    jql: null, // JQL que trae las historias del ciclo. Variables: {proyecto} {sprint} {version}
    titulo: 'Regresión {version} · {sprint}',
    etiquetas: ['regresion'],
    version: { campo: 'labels', formato: 'v{version}' }, // labels | fixVersions
    capacidad: { dias: 3, casosPorDia: null }, // con casosPorDia se recorta la selección
    nucleo: [], // test sets que siempre van: [{ key, nombre, casos, prioridad }]
  },
  allure: { comando: null },
  validar: { comandos: [] },
  pr: { base: null }, // rama base de los PR (ej. origin/develop); sin valor, la de origin/HEAD
  consultas: { colecciones: [], ambiente: null }, // colecciones .http de ~/.config/qach/consultas/ que usa este repo (vacío: todas) y su ambiente por defecto (<nombre>.env)
  wdio: { estiloImport: null },
  hooks: { usuarios: '.qach/hooks/usuarios.mjs' },
  protegidos: ['.env', '.env.*'], // archivos que qach nunca modifica (validar --changed los marca como error)
  compartidos: [], // código que usan otros equipos o proyectos (ej. un submódulo "commons/"): validate --changed avisa si se toca
});

export function rutasQach(dir) {
  return {
    dir,
    config: path.join(dir, 'config.json'),
    estado: path.join(dir, 'estado.json'),
    conocimiento: path.join(dir, 'conocimiento.md'),
    decisiones: path.join(dir, 'decisiones.md'),
    titulos: path.join(dir, 'titulos.json'),
    mapa: path.join(dir, 'mapa.json'),
    hooks: path.join(dir, 'hooks'),
    runs: path.join(dir, 'runs'),
    planes: path.join(dir, 'planes'),
    jira: path.join(dir, 'jira'),
    auditorias: path.join(dir, 'auditorias'),
    analisis: path.join(dir, 'analisis'),
    casos: path.join(dir, 'casos'),
    regresion: path.join(dir, 'regresion'),
    plantillas: path.join(dir, 'plantillas'),
    ambientes: path.join(dir, 'ambientes'),
    pendientes: path.join(dir, 'pendientes.json'),
    pr: path.join(dir, 'pr'),
  };
}

const esObjeto = (v) => v && typeof v === 'object' && !Array.isArray(v);

export function mezclar(base, extra) {
  if (!esObjeto(base) || !esObjeto(extra)) return extra === undefined ? base : extra;
  const out = { ...base };
  for (const [k, v] of Object.entries(extra)) out[k] = esObjeto(v) && esObjeto(base[k]) ? mezclar(base[k], v) : v;
  return out;
}

export function obtener(obj, ruta) {
  return ruta.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

export function asignar(obj, ruta, valor) {
  const partes = ruta.split('.');
  let o = obj;
  for (const k of partes.slice(0, -1)) {
    if (!esObjeto(o[k])) o[k] = {};
    o = o[k];
  }
  o[partes.at(-1)] = valor;
  return obj;
}

// "2" -> 2, "true" -> true, '["a"]' -> ["a"], resto -> string
export function parsearValor(v) {
  if (v === undefined) return undefined;
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
}

export function contextoRepo(cwd, { requerirConfig = true } = {}) {
  const raiz = raizRepo(cwd);
  if (!raiz) throw new QachError(EXIT.USO, 'No estás dentro de un repo git. Corré qach desde la raíz del repo de tests.');
  const dir = path.join(raiz, '.qach');
  const rutas = rutasQach(dir);
  const crudo = leerJson(rutas.config);
  if (requerirConfig && !crudo) {
    throw errorPreguntar(['qach no está instalado en este repo. ¿Lo instalo con `qach install`?'], 'qach no está instalado en este repo');
  }
  return { raiz, dir, rutas, crudo, config: crudo ? mezclar(DEFAULTS, crudo) : null };
}

export function guardarConfig(repo, crudo) {
  escribirJson(repo.rutas.config, crudo);
  repo.crudo = crudo;
  repo.config = mezclar(DEFAULTS, crudo);
}

export const leerEstado = (repo) => leerJson(repo.rutas.estado, {});
export const guardarEstado = (repo, estado) => escribirJson(repo.rutas.estado, estado);
