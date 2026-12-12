import path from 'node:path';

export function preparar({ t, specs, tags, runId }) {
  const conf = t.conf;
  const argvBase = ['npx', 'playwright', 'test'];
  const filtros = [...specs, ...(tags ? ['--grep', tags] : [])];
  if (!conf) return { argv: [...argvBase, ...filtros], wrapper: null };
  const ext = path.posix.extname(conf);
  const nombre = path.posix.basename(conf, ext);
  const wrapperRuta = path.posix.join(path.posix.dirname(conf), `.qach-${runId}.${path.posix.basename(conf)}`);
  const ts = ['.ts', '.mts', '.cts'].includes(ext);
  const contenido = `${ts ? '// @ts-nocheck\n' : ''}// Generado por qach para la corrida ${runId}. Se borra al terminar. No editar ni versionar.
import base from './${nombre}${ts ? '' : ext}';

const resultsDir = process.env.QACH_ALLURE_DIR;
const conAllure = (r) => (Array.isArray(r) && r[0] === 'allure-playwright' ? ['allure-playwright', { ...(r[1] || {}), resultsDir }] : r);
const reporter = Array.isArray(base.reporter) ? base.reporter.map(conAllure) : base.reporter === 'allure-playwright' ? [conAllure(['allure-playwright'])] : base.reporter;

export default { ...base, reporter, ...(process.env.QACH_LOGS_DIR ? { outputDir: process.env.QACH_LOGS_DIR } : {}) };
`;
  return { argv: [...argvBase, '--config', wrapperRuta, ...filtros], wrapper: { ruta: wrapperRuta, contenido } };
}
