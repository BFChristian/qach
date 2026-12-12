import path from 'node:path';
import { errorUso } from '../salida.js';

const sufijoImport = (estilo, ext) => {
  if (!['.ts', '.mts', '.cts'].includes(ext)) return ext; // JS: siempre con su extensión
  if (estilo === 'js') return '.js';
  if (estilo === 'ts') return ext;
  return '';
};

export function contenidoWrapper({ importPath, cjs, ts, runId }) {
  const cuerpo = `const allureDir = process.env.QACH_ALLURE_DIR;
const build = process.env.QACH_BUILD;
const logsDir = process.env.QACH_LOGS_DIR;
const conAllure = (r) => {
  if (r === 'allure') return ['allure', { outputDir: allureDir }];
  if (Array.isArray(r) && r[0] === 'allure') return ['allure', { ...(r[1] || {}), outputDir: allureDir }];
  return r;
};
const conBuild = (c) =>
  c && typeof c === 'object' && build && (c['bstack:options'] || base.services?.some((s) => s === 'browserstack' || (Array.isArray(s) && s[0] === 'browserstack')))
    ? { ...c, 'bstack:options': { ...(c['bstack:options'] || {}), buildName: build } }
    : c;
const config = {
  ...base,
  ...(logsDir ? { outputDir: logsDir } : {}),
  reporters: (base.reporters || []).map(conAllure),
  capabilities: Array.isArray(base.capabilities) ? base.capabilities.map(conBuild) : conBuild(base.capabilities),
  ...(base.commonCapabilities ? { commonCapabilities: conBuild(base.commonCapabilities) } : {}),
};
`;
  const encabezado = `${ts ? '// @ts-nocheck\n' : ''}// Generado por qach para la corrida ${runId}. Se borra al terminar. No editar ni versionar.\n`;
  if (cjs) return `${encabezado}const { config: base } = require('${importPath}');\n${cuerpo}exports.config = config;\n`;
  return `${encabezado}import { config as base } from '${importPath}';\n${cuerpo}export { config };\n`;
}

export function preparar({ config, target, t, specs, tags, runId }) {
  if (!t.conf) throw errorUso(`El target ${target} no tiene conf. Configuralo: qach config set targets.${target}.conf <ruta>`);
  const conf = t.conf;
  const ext = path.posix.extname(conf);
  const nombre = path.posix.basename(conf, ext);
  const wrapperRuta = path.posix.join(path.posix.dirname(conf), `.qach-${runId}.${path.posix.basename(conf)}`);
  const importPath = `./${nombre}${sufijoImport(config.wdio?.estiloImport, ext)}`;
  const contenido = contenidoWrapper({
    importPath,
    cjs: t.exportacion === 'cjs' || ext === '.cjs',
    ts: ['.ts', '.mts', '.cts'].includes(ext),
    runId,
  });
  const argv = ['npx', 'wdio', 'run', wrapperRuta, ...specs.flatMap((s) => ['--spec', s]), ...(tags ? ['--cucumberOpts.tags', tags] : [])];
  return { argv, wrapper: { ruta: wrapperRuta, contenido } };
}
