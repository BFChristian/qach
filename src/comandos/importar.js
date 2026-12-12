// Suma corridas lanzadas por fuera de qach (otro chat, un script del repo) al lote y al texto de Jira.
import fs from 'node:fs';
import path from 'node:path';
import { contextoRepo } from '../config.js';
import { conLock, agregarAlLote, guardarCorrida, leerCorrida, rutaCorrida, cerrarLote, leerLote, loteActivoId } from '../lote.js';
import { leerJson, escribirJson, asegurarDir } from '../util/fs.js';
import { normalizar, parsearHora, idCorto } from '../util/texto.js';
import { cargarFeatures } from '../gherkin.js';
import { resumirCorrida, estadoFinal, registrarHistorial } from '../resumen.js';
import { apilarResumen, regenerarTexto } from '../jira/apilar.js';
import { lineasReporte } from '../reporte.js';
import { EXIT, errorUso } from '../salida.js';

export default async function importar(ctx) {
  const repo = contextoRepo(ctx.cwd);
  const dirResultados = typeof ctx.flags.results === 'string' ? path.resolve(ctx.cwd, ctx.flags.results) : null;
  if (!dirResultados || !fs.existsSync(dirResultados)) throw errorUso('Uso: qach importar --results <carpeta allure-results> --since <HH:MM | fecha> [--target t] [--app v] [--jira KEY] [--build url]');
  const desde = ctx.flags.since ? parsearHora(String(ctx.flags.since), ctx.ahora()) : 0;
  if (ctx.flags.since && !Number.isFinite(desde)) throw errorUso(`No entiendo la hora "${ctx.flags.since}". Usá HH:MM o AAAA-MM-DD HH:MM.`);

  // Agrupar los resultados por feature (label "feature" de Allure)
  const archivos = fs.readdirSync(dirResultados).filter((f) => f.endsWith('-result.json'));
  const grupos = new Map();
  for (const f of archivos) {
    const r = leerJson(path.join(dirResultados, f));
    if (!r || (desde && (r.start ?? 0) < desde)) continue;
    const feature = (r.labels ?? []).find((l) => l.name === 'feature')?.value ?? '(sin feature)';
    if (!grupos.has(feature)) grupos.set(feature, []);
    grupos.get(feature).push({ archivo: f, r });
  }
  if (!grupos.size) return { codigo: EXIT.FALLA, lineas: [`No hay resultados en ${ctx.flags.results}${ctx.flags.since ? ` desde ${ctx.flags.since}` : ''}.`] };

  const features = cargarFeatures(repo.raiz, repo.config.rutas.features);
  const porNombre = new Map(features.map((f) => [normalizar(f.nombre), f.ruta]));
  const target = typeof ctx.flags.target === 'string' ? ctx.flags.target : repo.config.targetDefault ?? 'externo';
  const app = typeof ctx.flags.app === 'string' ? ctx.flags.app : repo.config.app.default;

  const corridas = [...grupos.keys()].map((nombre) => ({
    id: idCorto('r'),
    feature: porNombre.get(normalizar(nombre)) ?? `(importado) ${nombre}`,
    specs: [],
    target,
    app,
    importada: true,
    build: typeof ctx.flags.build === 'string' ? ctx.flags.build : null,
    _nombre: nombre,
  }));
  const { lote, nuevo } = conLock(repo.rutas.runs, () => {
    const habia = loteActivoId(repo);
    const l = agregarAlLote(repo, corridas.map(({ _nombre, ...c }) => c), ctx.ahora());
    return { lote: l, nuevo: !habia };
  });

  const key = typeof ctx.flags.jira === 'string' ? ctx.flags.jira.toUpperCase() : leerLote(repo, lote.id).jira;
  const lineas = [];
  for (const c of corridas) {
    const dir = rutaCorrida(repo, lote.id, c.id);
    const destino = asegurarDir(path.join(dir, 'allure-results'));
    for (const { archivo, r } of grupos.get(c._nombre)) {
      fs.copyFileSync(path.join(dirResultados, archivo), path.join(destino, archivo));
      const adjuntos = [...(r.attachments ?? []), ...(r.steps ?? []).flatMap((s) => s.attachments ?? [])];
      for (const a of adjuntos) if (fs.existsSync(path.join(dirResultados, a.source))) fs.copyFileSync(path.join(dirResultados, a.source), path.join(destino, a.source));
    }
    if (c.build?.startsWith('http')) fs.writeFileSync(path.join(dir, 'run.log'), `Build: ${c.build}\n`);
    const run = leerCorrida(repo, lote.id, c.id);
    const inicios = grupos.get(c._nombre).map((x) => x.r.start ?? 0);
    const fines = grupos.get(c._nombre).map((x) => x.r.stop ?? 0);
    run.inicio = new Date(Math.min(...inicios)).toISOString();
    run.fin = new Date(Math.max(...fines)).toISOString();
    const resumen = await resumirCorrida(repo, run, dir);
    run.estado = estadoFinal(resumen, resumen.fallidos ? 1 : 0, false, null);
    resumen.estado = run.estado;
    escribirJson(path.join(dir, 'resumen.json'), { ...resumen, importada: true });
    guardarCorrida(repo, run);
    registrarHistorial(repo, { feature: run.feature, target, fin: run.fin, estado: run.estado, firmas: resumen.firmas, causas: resumen.causas });
    if (key) apilarResumen(repo, key, resumen);
    lineas.push(`${run.estado === 'ok' ? '✅' : '❌'} ${c.id} ${run.feature}: ${resumen.ok}/${resumen.total} OK`);
  }
  if (nuevo) cerrarLote(repo, lote.id, ctx.ahora());
  if (key) {
    regenerarTexto(repo, key);
    lineas.push(`Texto de ${key} actualizado.`);
  }
  return { codigo: EXIT.OK, lineas: [`Importadas ${corridas.length} corridas al lote ${lote.id}:`, ...lineas, ...(nuevo ? lineasReporte(repo, lote.id).slice(0, 1) : [])] };
}
