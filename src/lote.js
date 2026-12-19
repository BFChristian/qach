// Estado de lotes y corridas en .qach/runs/. Un lote agrupa corridas pedidas mientras otra corre.
import fs from 'node:fs';
import path from 'node:path';
import { asegurarDir, escribirJson, existe, leerJson } from './util/fs.js';
import { idCorto, sello } from './util/texto.js';
import { vivo } from './util/proc.js';

const dormir = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// Lock con mkdir (atómico). Detecta locks huérfanos.
export function conLock(dirRuns, fn) {
  asegurarDir(dirRuns);
  const lock = path.join(dirRuns, '.lock');
  const limite = Date.now() + 10000;
  for (;;) {
    try {
      fs.mkdirSync(lock);
      fs.writeFileSync(path.join(lock, 'pid'), String(process.pid));
      break;
    } catch {
      let pid = 0;
      try {
        pid = Number(fs.readFileSync(path.join(lock, 'pid'), 'utf8')) || 0;
      } catch {
        pid = 0;
      }
      let viejo = false;
      try {
        viejo = Date.now() - fs.statSync(lock).mtimeMs > 30000;
      } catch {
        continue;
      }
      if ((pid && !vivo(pid)) || viejo) {
        fs.rmSync(lock, { recursive: true, force: true });
        continue;
      }
      if (Date.now() > limite) throw new Error('No se pudo tomar el lock de .qach/runs (otra operación de qach en curso).');
      dormir(25);
    }
  }
  try {
    return fn();
  } finally {
    fs.rmSync(lock, { recursive: true, force: true });
  }
}

export const rutaLote = (repo, loteId) => path.join(repo.rutas.runs, loteId);
export const rutaCorrida = (repo, loteId, runId) => path.join(repo.rutas.runs, loteId, runId);
const rutaActivo = (repo) => path.join(repo.rutas.runs, 'activo.json');

export const leerLote = (repo, loteId) => leerJson(path.join(rutaLote(repo, loteId), 'lote.json'));
export const guardarLote = (repo, lote) => escribirJson(path.join(rutaLote(repo, lote.id), 'lote.json'), lote);
export const leerCorrida = (repo, loteId, runId) => leerJson(path.join(rutaCorrida(repo, loteId, runId), 'run.json'));
export const guardarCorrida = (repo, run) => escribirJson(path.join(rutaCorrida(repo, run.lote, run.id), 'run.json'), run);

export function loteActivoId(repo) {
  const a = leerJson(rutaActivo(repo));
  if (!a?.lote) return null;
  const lote = leerLote(repo, a.lote);
  return lote && lote.estado === 'activo' ? a.lote : null;
}

export function listarLotes(repo) {
  if (!existe(repo.rutas.runs)) return [];
  return fs
    .readdirSync(repo.rutas.runs, { withFileTypes: true })
    .filter((e) => e.isDirectory() && e.name.startsWith('l-'))
    .map((e) => leerLote(repo, e.name))
    .filter(Boolean)
    .sort((a, b) => a.creado.localeCompare(b.creado));
}

// El lote activo, o el último si no hay activo.
export function loteActual(repo) {
  const id = loteActivoId(repo);
  if (id) return leerLote(repo, id);
  return listarLotes(repo).at(-1) ?? null;
}

export function corridasDeLote(repo, loteId) {
  const dir = rutaLote(repo, loteId);
  if (!existe(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && e.name.startsWith('r-'))
    .map((e) => leerCorrida(repo, loteId, e.name))
    .filter(Boolean)
    .sort((a, b) => a.creado.localeCompare(b.creado));
}

export function buscarCorrida(repo, runId) {
  for (const lote of listarLotes(repo).reverse()) {
    const r = leerCorrida(repo, lote.id, runId);
    if (r) return r;
  }
  return null;
}

// Devuelve la corrida pedida o la última del lote actual.
export function corridaPedida(repo, runId) {
  if (runId && runId !== 'ultima' && runId !== 'last') return buscarCorrida(repo, runId);
  const lote = loteActual(repo);
  if (!lote) return null;
  const corridas = corridasDeLote(repo, lote.id);
  const terminadas = corridas.filter((c) => c.fin);
  return terminadas.at(-1) ?? corridas.at(-1) ?? null;
}

// Agrega corridas al lote activo (o crea uno). Debe llamarse dentro de conLock.
export function agregarAlLote(repo, corridas, ahora = new Date()) {
  let loteId = loteActivoId(repo);
  let lote;
  if (!loteId) {
    loteId = `l-${sello(ahora)}-${idCorto('x').slice(2, 6)}`;
    lote = { id: loteId, creado: ahora.toISOString(), estado: 'activo', jira: null, supervisor: null, capturasUsadas: 0 };
    asegurarDir(rutaLote(repo, loteId));
    guardarLote(repo, lote);
    escribirJson(rutaActivo(repo), { lote: loteId });
  } else lote = leerLote(repo, loteId);
  for (const c of corridas) {
    const run = { ...c, lote: loteId, estado: 'en-cola', creado: new Date(ahora.getTime()).toISOString(), inicio: null, fin: null, pid: null, codigoSalida: null };
    asegurarDir(rutaCorrida(repo, loteId, c.id));
    guardarCorrida(repo, run);
  }
  return lote;
}

export function cerrarLote(repo, loteId, ahora = new Date()) {
  const lote = leerLote(repo, loteId);
  lote.estado = 'terminado';
  lote.terminado = ahora.toISOString();
  guardarLote(repo, lote);
  const a = leerJson(rutaActivo(repo));
  if (a?.lote === loteId) fs.rmSync(rutaActivo(repo), { force: true });
  return lote;
}

export const ACTIVOS = new Set(['en-cola', 'corriendo']);
export const supervisorVivo = (lote) => Boolean(lote?.supervisor?.pid && vivo(lote.supervisor.pid));
