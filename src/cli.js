import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXIT, QachError, recortar, MAX_LINEAS } from './salida.js';

export const KIT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Flags que no llevan valor.
const BOOLEANOS = new Set([
  'dry-run', 'all', 'failed', 'copy', 'show', 'json', 'changed', 'claude', 'remove', 'si',
  'batch', 'help', 'h', 'detectar', 'force', 'last', 'allure', 'pendientes', 'local-repo', 'resume', 'criteria', 'applied',
  'comment', 'open', 'summary', 'list', 'fetch',
]);

// Nombres de antes (en español): siguen andando un tiempo, pero agentes, skills y ayuda usan los nuevos.
const COMANDOS_VIEJOS = {
  analisis: 'analysis', auditar: 'audit', capturas: 'screenshots', casos: 'cases', cobertura: 'coverage',
  conocimiento: 'knowledge', importar: 'import', mapa: 'map', mejoras: 'improvements', modelos: 'models',
  plantilla: 'template', regresion: 'regression', titulos: 'titles', validar: 'validate',
};
const SUBCOMANDOS_VIEJOS = {
  estado: 'status', guardar: 'save', mostrar: 'show', lista: 'list', pendientes: 'pending', nombres: 'names',
  validar: 'validate', registrar: 'register', verificar: 'verify', preparar: 'prepare', aplicado: 'applied',
  aplicada: 'applied', nucleo: 'core', agregar: 'add', quitar: 'remove', resumen: 'summary', documento: 'document',
};
const CON_SUBCOMANDOS = new Set(['knowledge', 'titles', 'analysis', 'cases', 'template', 'regression', 'improvements', 'models', 'config']);
const FLAGS_VIEJOS = {
  fusionar: 'merge', casos: 'cases', prioridad: 'priority', permiso: 'creator', forzar: 'force', escenario: 'scenario',
  archivo: 'file', todo: 'all', origen: 'source', nombre: 'name', copiar: 'copy', ultima: 'last', reanudar: 'resume',
  quitar: 'remove', mostrar: 'show', lote: 'batch', linkeadas: 'linked', incluir: 'include', excluir: 'exclude',
  criterio: 'criteria', comentario: 'comment', aplicado: 'applied', alcance: 'scope',
};

// Pasa los nombres viejos a los nuevos: comando, subcomando (y el de "regression core") y flags.
export function traducirViejos(argv) {
  const r = [...argv];
  const iCmd = r.findIndex((a) => !a.startsWith('-'));
  if (iCmd >= 0 && COMANDOS_VIEJOS[r[iCmd]]) r[iCmd] = COMANDOS_VIEJOS[r[iCmd]];
  const cmd = iCmd >= 0 ? r[iCmd] : null;
  if (CON_SUBCOMANDOS.has(cmd)) {
    const iSub = r.findIndex((a, i) => i > iCmd && !a.startsWith('-'));
    if (iSub >= 0 && SUBCOMANDOS_VIEJOS[r[iSub]]) r[iSub] = SUBCOMANDOS_VIEJOS[r[iSub]];
    if (cmd === 'regression' && r[iSub] === 'core') {
      const iSub2 = r.findIndex((a, i) => i > iSub && !a.startsWith('-'));
      if (iSub2 >= 0 && ['lista', 'agregar', 'quitar'].includes(r[iSub2])) r[iSub2] = SUBCOMANDOS_VIEJOS[r[iSub2]];
    }
  }
  return r.map((a) => {
    const m = /^--([a-z-]+)(=.*)?$/.exec(a);
    return m && FLAGS_VIEJOS[m[1]] ? `--${FLAGS_VIEJOS[m[1]]}${m[2] ?? ''}` : a;
  });
}

export function parsearArgs(argv) {
  const pos = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') {
      pos.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      const nombre = eq > 0 ? a.slice(2, eq) : a.slice(2);
      if (eq > 0) flags[nombre] = a.slice(eq + 1);
      else if (BOOLEANOS.has(nombre)) flags[nombre] = true;
      else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) flags[nombre] = argv[++i];
      else flags[nombre] = true;
    } else if (a === '-h') flags.help = true;
    else pos.push(a);
  }
  return { pos, flags };
}

const COMANDOS = {
  setup: ['./comandos/setup.js', 'Instala o actualiza agentes y skills en tu perfil (--claude, --remove)'],
  install: ['./comandos/install.js', 'Prepara este repo: detecta stack, crea .qach/ y lo excluye de git'],
  uninstall: ['./comandos/uninstall.js', 'Quita qach del repo (conserva evidencia salvo --all)'],
  doctor: ['./comandos/doctor.js', 'Revisa que todo esté en orden'],
  status: ['./comandos/status.js', 'Estado del repo, conocimiento y lote activo (un solo vistazo)'],
  map: ['./comandos/map.js', 'Mapa determinístico del repo (stack, rutas, tags, conteos)'],
  knowledge: ['./comandos/knowledge.js', 'Guarda o muestra .qach/conocimiento.md: status | save (stdin) | show'],
  find: ['./comandos/find.js', 'Busca el feature por alias, nombre o tags (hasta 3 candidatos)'],
  coverage: ['./comandos/coverage.js', 'Busca cobertura existente para pasos dados · --summary: activos, excluidos y % automatizado por test set'],
  run: ['./comandos/run.js', 'Prepara (--dry-run: un plan por target, o --target) o lanza (--plan <id>) una corrida · --app --env --scenario --row --tags'],
  cancel: ['./comandos/cancel.js', 'Cancela una corrida o el lote (solo procesos de qach)'],
  report: ['./comandos/report.js', 'Reporte del lote: escenarios, reintentos, causas y usuarios · --app <versión>: fallas de esa versión en todos los lotes'],
  logs: ['./comandos/logs.js', 'Logs filtrados de una corrida (--failed | --grep <regex>), máx. 80 líneas'],
  screenshots: ['./comandos/screenshots.js', 'Rutas de capturas de una corrida (máx. 3 por lote)'],
  screen: ['./comandos/screen.js', 'XML de Appium Inspector contra un page object: qué selectores siguen, faltan y qué elementos son nuevos (--page)'],
  import: ['./comandos/import.js', 'Suma resultados de corridas hechas por fuera (--results <dir> --since <hora>)'],
  validate: ['./comandos/validate.js', 'Valida los cambios de tests (--changed) contra las normas'],
  audit: ['./comandos/audit.js', 'Audita el repo completo o desde una fecha/commit (--since)'],
  jira: ['./comandos/jira.js', 'Texto para Jira apilado por issue (--merge <archivo|->, --copy, --show)'],
  verdict: ['./comandos/verdict.js', 'Veredicto de una falla (app | test | env | data | flaky): reporte, Jira y freno'],
  query: ['./comandos/query.js', 'Consultas de solo lectura con nombre, desde tu colección .http fuera del repo: --list | <nombre> <valor…>'],
  bug: ['./comandos/bug.js', 'Borrador de bug con evidencia: links, capturas en una carpeta y espacio para pegar (--session, --open)'],
  pr: ['./comandos/pr.js', 'Borrador de la descripción del PR (plantilla del equipo) y chequeos de la rama: atrasada, sin pushear, submódulos (--fetch --copy)'],
  titles: ['./comandos/titles.js', 'Títulos en español: pending | set | list'],
  analysis: ['./comandos/analysis.js', 'Análisis guardado de una historia: save <KEY> (stdin) | show <KEY> | list'],
  cases: ['./comandos/cases.js', 'Test sets y test cases: names | validate | register <KEY> | verify <KEY> | list'],
  template: ['./comandos/template.js', 'Plantillas del equipo: list | show | set (stdin) | reset'],
  regression: ['./comandos/regression.js', 'Ciclo de regresión: jql | prepare | show | applied | checklist | core'],
  todo: ['./comandos/todo.js', 'Pendientes para después: "<texto>" | list [--all] | done <n> (aparecen en status)'],
  decision: ['./comandos/decision.js', 'Registra un aprendizaje pendiente (--scope repo|kit)'],
  upgrade: ['./comandos/upgrade.js', 'Genera el documento de mejora del kit con todo lo registrado'],
  improvements: ['./comandos/improvements.js', 'Mejora continua: summary | document | save (stdin) | show | applied <id|repo>'],
  config: ['./comandos/config.js', 'Lee o cambia la config del repo: get <clave> | set <clave> <valor> | add <clave> <valor>'],
  models: ['./comandos/models.js', 'Niveles de modelo de los agentes: list | set <nivel> <modelos…> | reset'],
  __supervisar: ['./supervisor/main.js', null],
};

function ayuda() {
  const lineas = ['qach — coach QA personal. Uso: qach <comando> [opciones]', ''];
  for (const [nombre, [, desc]] of Object.entries(COMANDOS)) if (desc) lineas.push(`  ${nombre.padEnd(13)} ${desc}`);
  lineas.push('', 'Códigos de salida: 0 ok · 1 falla · 2 preguntar · 3 ceremonia previa · 4 presupuesto · 64 uso');
  return lineas;
}

// Lee stdin si viene algo (heredoc, pipe). Si stdin no es una terminal pero nadie escribe ni lo cierra
// (pasa con algunas herramientas de agentes), no se queda esperando: a los 2 s sin datos sigue con texto vacío.
function leerStdin() {
  if (process.stdin.isTTY) return Promise.resolve('');
  return new Promise((resolve) => {
    const partes = [];
    let listo = false;
    const fin = (texto) => {
      if (listo) return;
      listo = true;
      clearTimeout(espera);
      resolve(texto);
    };
    const espera = setTimeout(() => {
      if (partes.length) return;
      process.stdin.pause();
      process.stdin.destroy();
      fin('');
    }, 2000);
    process.stdin.on('data', (d) => partes.push(d));
    process.stdin.on('end', () => fin(Buffer.concat(partes).toString('utf8')));
    process.stdin.on('error', () => fin(''));
  });
}

export async function ejecutar(argv, opciones = {}) {
  const { pos, flags } = parsearArgs(traducirViejos(argv));
  const nombre = pos[0];
  const ctx = {
    cwd: opciones.cwd ?? process.cwd(),
    env: opciones.env ?? process.env,
    args: pos.slice(1),
    flags,
    kitDir: KIT_DIR,
    ahora: opciones.ahora ?? (() => new Date()),
    stdin: opciones.stdin !== undefined ? async () => opciones.stdin : leerStdin,
  };
  if (!nombre || flags.help) return { codigo: nombre || flags.help ? EXIT.OK : EXIT.USO, lineas: ayuda(), completo: true };
  const entrada = COMANDOS[nombre];
  if (!entrada) return { codigo: EXIT.USO, lineas: [`Comando desconocido: ${nombre}`, ...ayuda()] };
  try {
    const mod = await import(entrada[0]);
    const r = (await mod.default(ctx)) ?? { codigo: EXIT.OK, lineas: [] };
    return { codigo: r.codigo ?? EXIT.OK, lineas: r.lineas ?? [], completo: r.completo || flags.all };
  } catch (e) {
    if (e instanceof QachError) return { codigo: e.codigo, lineas: [`${e.message}`, ...e.lineas] };
    return { codigo: EXIT.FALLA, lineas: [`Error inesperado: ${e.message}`, ...(ctx.env.QACH_DEBUG ? String(e.stack).split('\n') : [])] };
  }
}

export async function main(argv) {
  const r = await ejecutar(argv);
  const lineas = r.completo ? r.lineas : recortar(r.lineas, MAX_LINEAS);
  // Todo va a stdout: el agente lee una sola salida, corta y en orden.
  if (lineas.length) process.stdout.write(`${lineas.join('\n')}\n`);
  return r.codigo;
}
