import path from 'node:path';
import { contextoRepo } from '../config.js';
import { estadoConocimiento } from '../mapa.js';
import { preguntasPendientes } from '../detectar.js';
import { loteActual, corridasDeLote, supervisorVivo, ACTIVOS } from '../lote.js';
import { leerJson } from '../util/fs.js';
import { rama } from '../util/git.js';
import { duracion } from '../util/texto.js';
import { EXIT } from '../salida.js';
import { pendientes, rutaAprendizajes } from '../mejoras.js';
import { reintentos } from '../resumen.js';
import { versionPorDefecto, textoVersion, listarAmbientes, nombreDeValor } from '../entorno.js';
import { abiertos } from './todo.js';

const ICONO = { 'en-cola': '⏳', corriendo: '▶', ok: '✅', falla: '❌', cancelado: '⏹', error: '⚠️' };

export default async function status(ctx) {
  const repo = contextoRepo(ctx.cwd);
  const c = repo.config;
  const ahora = ctx.ahora().getTime();
  const conoc = estadoConocimiento(repo, ctx.ahora());
  const version = versionPorDefecto(repo);
  const ambientes = listarAmbientes(repo);
  const targets = Object.entries(c.targets).map(([n, t]) => `${n}(${t.paralelo ?? 1})${n === c.targetDefault ? '*' : ''}`);
  const lineas = [
    `qach · ${path.basename(repo.raiz)} (rama ${rama(repo.raiz) || '-'}) · ${c.stack}/${c.plataforma}`,
    `Conocimiento: ${conoc.estado}${conoc.motivo ? ` (${conoc.motivo})` : ''}${conoc.estado !== 'vigente' ? ' → delegar exploratorio antes de cambiar código' : ''}`,
    `Targets: ${targets.join(' · ') || '-'}${c.app.requerida || version ? ` · app ${version ? `${textoVersion(version)} (${version.origen})` : '?'}` : ''}${ambientes.length ? ` · ambientes: ${ambientes.join(', ')} (--env)` : ''}`,
  ];
  const lote = loteActual(repo);
  if (lote) {
    const corridas = corridasDeLote(repo, lote.id);
    const cuenta = (e) => corridas.filter((r) => r.estado === e).length;
    const activo = lote.estado === 'activo';
    lineas.push(
      `Lote ${lote.id} (${activo ? 'activo' : 'terminado'})${lote.jira ? ` · issue ${lote.jira}` : ''}: ${cuenta('corriendo')} corriendo · ${cuenta('en-cola')} en cola · ${cuenta('ok')} ok · ${cuenta('falla')} con fallas${cuenta('cancelado') ? ` · ${cuenta('cancelado')} canceladas` : ''}`,
    );
    for (const r of corridas.slice(-10)) {
      const res = leerJson(path.join(repo.rutas.runs, lote.id, r.id, 'resumen.json'));
      const t = r.fin ? duracion(Date.parse(r.fin) - Date.parse(r.inicio ?? r.creado)) : r.inicio ? duracion(ahora - Date.parse(r.inicio)) : duracion(ahora - Date.parse(r.creado));
      const recuperados = res?.escenarios ? reintentos(res.escenarios).recuperados.length : 0;
      const detalle = res?.total ? ` · ${res.ok}/${res.total} OK${recuperados ? ` (${recuperados} pasó al reintentar)` : ''}` : '';
      const app = r.app ? ` · ${r.appNombre ?? nombreDeValor(repo, r.app) ?? r.app}` : '';
      lineas.push(`  ${ICONO[r.estado] ?? '?'} ${r.id} ${path.basename(r.feature)} · ${r.target}${app} · ${r.estado} ${t}${detalle}`);
    }
    if (activo && corridas.some((r) => ACTIVOS.has(r.estado)) && !supervisorVivo(lote)) {
      lineas.push('⚠ El supervisor no está corriendo. Reanudalo con: qach run --resume');
    }
    if (lote.allure) lineas.push(`Allure combinado: ${lote.allure}`);
  } else lineas.push('Sin corridas todavía.');
  const tareas = abiertos(repo);
  if (tareas.length) {
    const corto = (t) => (t.length > 60 ? `${t.slice(0, 57)}…` : t);
    lineas.push(`Pendientes (${tareas.length}): ${tareas.slice(-3).map((p) => `#${p.n} ${corto(p.texto)}`).join(' · ')}${tareas.length > 3 ? ' · …' : ''} → qach todo list`);
  }
  const nRepo = pendientes(repo.rutas.decisiones).length;
  const nKit = pendientes(rutaAprendizajes(ctx.env)).length;
  if (nRepo || nKit) lineas.push(`Aprendizajes pendientes: ${nRepo} del repo · ${nKit} generales → qach improvements`);
  const preguntas = preguntasPendientes(c, { hayVersion: Boolean(version) });
  if (preguntas.length) lineas.push(...preguntas.map((p) => `PREGUNTA: ${p}`));
  return { codigo: preguntas.length ? EXIT.PREGUNTAR : EXIT.OK, lineas };
}
