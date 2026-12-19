// qach validate --changed: valida solo los archivos de tests cambiados (contra HEAD + nuevos) antes del gate de cierre.
import { contextoRepo } from '../config.js';
import { analizar, resumenHallazgos } from '../auditoria/reglas.js';
import { archivosCambiados, archivosTrackeados } from '../util/git.js';
import { ejecutarShellSync } from '../util/proc.js';
import { EXIT, errorUso } from '../salida.js';

// ".env.*" → /^(.*\/)?\.env\.[^/]*$/ ; "test/data/users.ts" → coincidencia exacta
const globARegex = (g) => new RegExp(`^${g.includes('/') ? '' : '(.*/)?'}${g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')}$`);

export default async function validar(ctx) {
  const repo = contextoRepo(ctx.cwd);
  if (!ctx.flags.changed) throw errorUso('Uso: qach validate --changed   (valida los archivos de tests modificados o nuevos)');
  const carpetas = Object.values(repo.config.rutas).flat();
  const enTests = (f) => carpetas.some((c) => f === c || f.startsWith(`${c.replace(/\/$/, '')}/`));
  const todos = archivosCambiados(repo.raiz);
  const protegidos = (repo.config.protegidos ?? []).map(globARegex);
  const tocados = todos.filter((f) => protegidos.some((re) => re.test(f)));
  const cambiados = todos.filter(enTests);
  if (!cambiados.length && !tocados.length) return { codigo: EXIT.OK, lineas: ['No hay archivos de tests cambiados.'] };
  const trackeados = new Set(archivosTrackeados(repo.raiz));
  const nuevos = cambiados.filter((f) => !trackeados.has(f));
  const hallazgos = [
    ...tocados.map((f) => ({ sev: 'error', regla: 'protegido', ruta: f, linea: 0, mensaje: 'Archivo protegido modificado (config protegidos): revertí el cambio.' })),
    ...(cambiados.length ? analizar(repo, { alcance: cambiados, modo: 'validar', nuevos }) : []),
  ];
  const r = resumenHallazgos(hallazgos);
  const lineas = [`Validación de ${cambiados.length} archivos cambiados: ${r.errores} errores · ${r.avisos} avisos`, ...r.lineas, ...(r.resto ? [`… y ${r.resto} más`] : [])];

  let fallaComando = false;
  for (const comando of repo.config.validar?.comandos ?? []) {
    const c = ejecutarShellSync(comando, { cwd: repo.raiz, timeoutMs: 180000 });
    if (c.codigo === 0) lineas.push(`✔ ${comando}`);
    else {
      fallaComando = true;
      const ult = `${c.stdout}\n${c.stderr}`
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(-5);
      lineas.push(`✖ ${comando} (código ${c.codigo})`, ...ult.map((l) => `  ${l.slice(0, 200)}`));
    }
  }
  return { codigo: r.errores || fallaComando ? EXIT.FALLA : EXIT.OK, lineas };
}
