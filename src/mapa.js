import path from 'node:path';
import { listarArchivos, leerTexto, rel } from './util/fs.js';
import { sha1 } from './util/texto.js';
import { cargarFeatures, contarEscenarios } from './gherkin.js';
import { cargarSteps } from './steps.js';
import { leerEstado } from './config.js';

const EXT_CODIGO = /\.(m|c)?[tj]sx?$/;

export function archivosDe(raiz, carpetas, filtro) {
  const out = new Set();
  for (const c of carpetas) for (const f of listarArchivos(path.join(raiz, c), filtro)) out.add(rel(raiz, f));
  return [...out].sort();
}

// Firma estructural: cambia si cambian las confs o la lista de archivos de tests.
export function firmaConocimiento(repo) {
  const { raiz, config } = repo;
  const confs = Object.values(config.confs ?? {}).filter(Boolean);
  const contenidoConfs = confs.map((c) => `${c}\n${leerTexto(path.join(raiz, c), '')}`).join('\n');
  const carpetas = [...config.rutas.features, ...config.rutas.steps, ...config.rutas.pageObjects, ...config.rutas.tests];
  const lista = archivosDe(raiz, carpetas, (f) => f.endsWith('.feature') || EXT_CODIGO.test(f)).join('\n');
  return sha1(`${contenidoConfs}\n--\n${lista}`).slice(0, 16);
}

export function estadoConocimiento(repo, ahora = new Date()) {
  const est = leerEstado(repo).conocimiento;
  const hay = leerTexto(repo.rutas.conocimiento, null);
  if (!hay || !est) return { estado: 'falta' };
  const dias = (ahora.getTime() - Date.parse(est.fecha)) / 86400000;
  if (est.firma !== firmaConocimiento(repo)) return { estado: 'desactualizado', motivo: 'cambiaron confs o archivos de tests', fecha: est.fecha };
  if (dias > 60) return { estado: 'desactualizado', motivo: `tiene ${Math.round(dias)} días`, fecha: est.fecha };
  return { estado: 'vigente', fecha: est.fecha };
}

export function construirMapa(repo) {
  const { raiz, config } = repo;
  const features = cargarFeatures(raiz, config.rutas.features);
  const { defs } = cargarSteps(raiz, config.rutas.steps);
  const pageObjects = archivosDe(raiz, config.rutas.pageObjects, (f) => EXT_CODIGO.test(f));
  const tests = archivosDe(raiz, config.rutas.tests, (f) => /\.(spec|test)\.(m|c)?[tj]sx?$/.test(f));
  const tags = {};
  for (const f of features) {
    for (const t of f.tags) tags[t] = (tags[t] ?? 0) + 1;
    for (const e of f.escenarios) for (const t of e.tags) tags[t] = (tags[t] ?? 0) + 1;
  }
  const carpetas = {};
  for (const f of features) {
    const partes = f.ruta.split('/');
    const c = partes.length > 1 ? partes.at(-2) : '.';
    carpetas[c] = (carpetas[c] ?? 0) + 1;
  }
  return {
    features: features.length,
    escenarios: contarEscenarios(features),
    steps: defs.length,
    pageObjects: pageObjects.length,
    tests: tests.length,
    tags: Object.entries(tags).sort((a, b) => b[1] - a[1]),
    carpetas: Object.entries(carpetas).sort((a, b) => b[1] - a[1]),
  };
}
