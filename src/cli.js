import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXIT, QachError, recortar, MAX_LINEAS } from './salida.js';

export const KIT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Flags que no llevan valor.
const BOOLEANOS = new Set([
  'dry-run', 'todo', 'failed', 'copiar', 'mostrar', 'json', 'changed', 'claude', 'quitar', 'si',
  'lote', 'help', 'h', 'detectar', 'forzar', 'ultima', 'allure', 'pendientes', 'local-repo', 'reanudar', 'criterio', 'aplicado',
  'comentario',
]);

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
  setup: ['./comandos/setup.js', 'Instala o actualiza agentes y skills en tu perfil (--claude, --quitar)'],
  install: ['./comandos/install.js', 'Prepara este repo: detecta stack, crea .qach/ y lo excluye de git'],
  uninstall: ['./comandos/uninstall.js', 'Quita qach del repo (conserva evidencia salvo --todo)'],
  doctor: ['./comandos/doctor.js', 'Revisa que todo esté en orden'],
  status: ['./comandos/status.js', 'Estado del repo, conocimiento y lote activo (un solo vistazo)'],
  mapa: ['./comandos/mapa.js', 'Mapa determinístico del repo (stack, rutas, tags, conteos)'],
  conocimiento: ['./comandos/conocimiento.js', 'Guarda o muestra .qach/conocimiento.md (guardar lee stdin)'],
  find: ['./comandos/find.js', 'Busca el feature por alias, nombre o tags (hasta 3 candidatos)'],
  cobertura: ['./comandos/cobertura.js', 'Busca cobertura existente para pasos dados'],
  run: ['./comandos/run.js', 'Prepara (--dry-run) o lanza (--plan <id>) una corrida'],
  cancel: ['./comandos/cancel.js', 'Cancela una corrida o el lote (solo procesos de qach)'],
  report: ['./comandos/report.js', 'Reporte del lote: escenarios, reintentos, causas y usuarios'],
  logs: ['./comandos/logs.js', 'Logs filtrados de una corrida (--failed | --grep <regex>), máx. 80 líneas'],
  capturas: ['./comandos/capturas.js', 'Rutas de capturas de una corrida (máx. 3 por lote)'],
  importar: ['./comandos/importar.js', 'Suma resultados de corridas hechas por fuera (--results <dir> --since <hora>)'],
  validar: ['./comandos/validar.js', 'Valida los cambios de tests (--changed) contra las normas'],
  auditar: ['./comandos/auditar.js', 'Audita el repo completo o desde una fecha/commit (--since)'],
  jira: ['./comandos/jira.js', 'Texto para Jira apilado por issue (--fusionar <archivo|->, --copiar, --mostrar)'],
  bug: ['./comandos/bug.js', 'Borrador de bug a partir de una corrida fallida'],
  titulos: ['./comandos/titulos.js', 'Títulos en español: pendientes, set, lista'],
  analisis: ['./comandos/analisis.js', 'Análisis guardado de una historia: guardar <KEY> (stdin) | mostrar <KEY> | lista'],
  casos: ['./comandos/casos.js', 'Test sets y test cases: nombres | validar | registrar <KEY> | verificar <KEY> | lista'],
  plantilla: ['./comandos/plantilla.js', 'Plantillas del equipo: lista | mostrar | set (stdin) | reset'],
  regresion: ['./comandos/regresion.js', 'Ciclo de regresión: jql | preparar | mostrar | aplicado | checklist | nucleo'],
  decision: ['./comandos/decision.js', 'Registra un aprendizaje pendiente (--alcance repo|kit)'],
  upgrade: ['./comandos/upgrade.js', 'Genera el documento de mejora del kit con todo lo registrado'],
  mejoras: ['./comandos/mejoras.js', 'Mejora continua: resumen | documento | guardar (stdin) | mostrar | aplicada <id|repo>'],
  config: ['./comandos/config.js', 'Lee o cambia la config del repo: get <clave> | set <clave> <valor>'],
  modelos: ['./comandos/modelos.js', 'Niveles de modelo de los agentes: lista | set <nivel> <modelos…>'],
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
  const { pos, flags } = parsearArgs(argv);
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
    return { codigo: r.codigo ?? EXIT.OK, lineas: r.lineas ?? [], completo: r.completo || flags.todo };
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
