// qach validate --changed: valida solo los archivos de tests cambiados (contra HEAD + nuevos) antes del gate de cierre.
import { contextoRepo } from '../config.js';
import { analizar, resumenHallazgos } from '../auditoria/reglas.js';
import { archivosCambiados, archivosTrackeados } from '../util/git.js';
import { ejecutarShellSync } from '../util/proc.js';
import { EXIT, errorUso } from '../salida.js';

// ".env.*" → cualquier carpeta · "test/data/users.ts" → exacta · "commons/" → la carpeta (o el submódulo) entera · "**" → cualquier ruta
export const globARegex = (g) => {
  const carpeta = g.endsWith('/');
  const cuerpo = (carpeta ? g.slice(0, -1) : g)
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '\u0000')
    .replace(/\*/g, '[^/]*')
    .replace(/\u0000/g, '.*');
  return new RegExp(`^${g.includes('/') ? '' : '(.*/)?'}${cuerpo}${carpeta ? '(/.*)?' : ''}$`);
};

export default async function validar(ctx) {
  const repo = contextoRepo(ctx.cwd);
  if (!ctx.flags.changed) throw errorUso('Uso: qach validate --changed   (valida los archivos de tests modificados o nuevos)');
  const carpetas = Object.values(repo.config.rutas).flat();
  const enTests = (f) => carpetas.some((c) => f === c || f.startsWith(`${c.replace(/\/$/, '')}/`));
  const todos = archivosCambiados(repo.raiz);
  const protegidos = (repo.config.protegidos ?? []).map(globARegex);
  const tocados = todos.filter((f) => protegidos.some((re) => re.test(f)));
  const compartidos = (repo.config.compartidos ?? []).map(globARegex);
  const compartidosTocados = todos.filter((f) => !tocados.includes(f) && compartidos.some((re) => re.test(f)));
  const cambiados = todos.filter(enTests);
  if (!cambiados.length && !tocados.length && !compartidosTocados.length) return { codigo: EXIT.OK, lineas: ['No hay archivos de tests cambiados.'] };
  const trackeados = new Set(archivosTrackeados(repo.raiz));
  const nuevos = cambiados.filter((f) => !trackeados.has(f));
  const hallazgos = [
    ...tocados.map((f) => ({ sev: 'error', regla: 'protegido', ruta: f, linea: 0, mensaje: 'Archivo protegido modificado (config protegidos): revertí el cambio.' })),
    ...compartidosTocados.map((f) => ({ sev: 'aviso', regla: 'compartido', ruta: f, linea: 0, mensaje: 'Código compartido (config compartidos): listá quién lo usa y confirmá el cambio con el usuario antes de dejarlo.' })),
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
