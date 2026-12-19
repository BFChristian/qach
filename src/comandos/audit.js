// qach audit [--since <commit|rama|AAAA-MM-DD|last>]: auditoría determinística del repo de tests.
// Primero esto (barato); después qach-reviewer mira los hallazgos y una muestra con criterio.
import path from 'node:path';
import { contextoRepo, leerEstado, guardarEstado } from '../config.js';
import { analizar, resumenHallazgos, REGLAS } from '../auditoria/reglas.js';
import { archivosDesde, head } from '../util/git.js';
import { escribirTexto, escribirJson, leerTexto, rel } from '../util/fs.js';
import { sello, fechaCorta } from '../util/texto.js';
import { EXIT, QachError } from '../salida.js';

export default async function auditar(ctx) {
  const repo = contextoRepo(ctx.cwd);
  const estado = leerEstado(repo);
  if (ctx.flags.criteria) {
    if (!estado.ultimaAuditoria) throw new QachError(EXIT.FALLA, 'No hay informe de auditoría: corré qach audit primero.');
    const criterio = (await ctx.stdin()).trim();
    if (!criterio) throw new QachError(EXIT.USO, 'auditar --criteria lee el texto por stdin y llegó vacío.');
    const actual = leerTexto(estado.ultimaAuditoria, '');
    const marca = '_Pendiente: normas que no se pueden chequear con reglas (nombres, diseño de escenarios, reutilización, datos)._';
    escribirTexto(estado.ultimaAuditoria, actual.includes(marca) ? actual.replace(marca, criterio) : `${actual}\n${criterio}\n`);
    return { codigo: EXIT.OK, lineas: [`Criterio agregado a ${rel(repo.raiz, estado.ultimaAuditoria)}.`] };
  }
  let alcance = null;
  let descripcion = 'repo completo';
  let desde = typeof ctx.flags.since === 'string' ? ctx.flags.since : ctx.flags.last ? 'last' : null;
  if (desde === 'last' || desde === 'ultima') {
    if (!estado.ultimoCommitAuditado) throw new QachError(EXIT.PREGUNTAR, 'Todavía no hay una auditoría previa.', ['PREGUNTA: ¿Audito el repo completo (qach audit) o desde una fecha (--since AAAA-MM-DD)?']);
    desde = estado.ultimoCommitAuditado;
  }
  if (desde) {
    const archivos = archivosDesde(repo.raiz, desde);
    if (archivos === null) throw new QachError(EXIT.USO, `No reconozco "${desde}" como commit, rama o fecha.`);
    alcance = archivos;
    descripcion = `cambios desde ${desde.length === 40 ? desde.slice(0, 8) : desde} (${archivos.length} archivos)`;
  }
  const hallazgos = analizar(repo, { alcance, modo: 'auditar' });
  const r = resumenHallazgos(hallazgos, 20);
  const id = sello(ctx.ahora());
  const base = path.join(repo.rutas.auditorias, id);
  const md = [
    `# Auditoría ${fechaCorta(ctx.ahora())} · ${descripcion}`,
    '',
    `Errores: ${r.errores} · Avisos: ${r.avisos}`,
    '',
    '| Regla | Cantidad | Qué es |',
    '|---|---|---|',
    ...Object.entries(r.porRegla).map(([k, n]) => `| ${k} | ${n} | ${REGLAS[k] ?? ''} |`),
    '',
    '## Hallazgos',
    ...hallazgos.map((h) => `- ${h.sev === 'error' ? '✖' : '⚠'} [${h.regla}] \`${h.ruta}${h.linea ? `:${h.linea}` : ''}\` ${h.mensaje}`),
    '',
    '## Revisión con criterio (qach-reviewer)',
    '_Pendiente: normas que no se pueden chequear con reglas (nombres, diseño de escenarios, reutilización, datos)._',
    '',
  ].join('\n');
  escribirTexto(`${base}.md`, md);
  escribirJson(`${base}.json`, { fecha: ctx.ahora().toISOString(), alcance: descripcion, hallazgos });
  const commit = head(repo.raiz);
  if (commit) guardarEstado(repo, { ...estado, ultimoCommitAuditado: commit, ultimaAuditoria: `${base}.md` });
  const lineas = [
    `Auditoría (${descripcion}): ${r.errores} errores · ${r.avisos} avisos`,
    `Por regla: ${Object.entries(r.porRegla).map(([k, n]) => `${k} ${n}`).join(' · ') || 'sin hallazgos'}`,
    ...r.lineas,
    ...(r.resto ? [`… y ${r.resto} más en el informe`] : []),
    `Informe: ${rel(repo.raiz, base)}.md (la sección de criterio la completa qach-reviewer)`,
  ];
  return { codigo: r.errores ? EXIT.FALLA : EXIT.OK, lineas };
}
