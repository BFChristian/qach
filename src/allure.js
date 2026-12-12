// Lectura de allure-results: agrupa reintentos por escenario y devuelve el último resultado.
import fs from 'node:fs';
import path from 'node:path';
import { leerJson } from './util/fs.js';

const ESTADOS_FALLA = new Set(['failed', 'broken']);
export const esFalla = (estado) => ESTADOS_FALLA.has(estado);

function pasoFallido(pasos = []) {
  for (const p of pasos) {
    const sub = pasoFallido(p.steps);
    if (sub) return sub;
    if (esFalla(p.status)) return p.name;
  }
  return null;
}

export function leerResultados(dir, { desde = 0 } = {}) {
  let archivos = [];
  try {
    archivos = fs.readdirSync(dir).filter((f) => f.endsWith('-result.json'));
  } catch {
    return [];
  }
  const grupos = new Map();
  for (const f of archivos) {
    const r = leerJson(path.join(dir, f));
    if (!r || (desde && (r.start ?? 0) < desde)) continue;
    const etiquetas = (r.labels ?? []).filter((l) => l.name === 'tag').map((l) => (l.value.startsWith('@') ? l.value : `@${l.value}`));
    const feature = (r.labels ?? []).find((l) => l.name === 'feature')?.value ?? (r.labels ?? []).find((l) => l.name === 'suite')?.value ?? '';
    const clave = r.historyId ?? r.testCaseId ?? `${feature}::${r.fullName ?? r.name}`;
    if (!grupos.has(clave)) grupos.set(clave, []);
    grupos.get(clave).push({ ...r, _etiquetas: etiquetas, _feature: feature });
  }
  const out = [];
  for (const [clave, lista] of grupos) {
    lista.sort((a, b) => (a.start ?? 0) - (b.start ?? 0));
    const ultimo = lista.at(-1);
    out.push({
      id: clave,
      nombre: ultimo.name,
      feature: ultimo._feature,
      etiquetas: ultimo._etiquetas,
      parametros: Object.fromEntries((ultimo.parameters ?? []).map((p) => [p.name, p.value])),
      estado: ultimo.status,
      intentos: lista.map((r) => ({
        estado: r.status,
        mensaje: r.statusDetails?.message ?? '',
        traza: r.statusDetails?.trace ?? '',
        paso: pasoFallido(r.steps),
        inicio: r.start,
        fin: r.stop,
      })),
      mensaje: ultimo.statusDetails?.message ?? '',
      adjuntos: lista.flatMap((r) => [...(r.attachments ?? []), ...adjuntosDePasos(r.steps)]).map((a) => ({ nombre: a.name, tipo: a.type, ruta: path.join(dir, a.source) })),
      inicio: lista[0].start,
      fin: ultimo.stop,
    });
  }
  return out.sort((a, b) => (a.inicio ?? 0) - (b.inicio ?? 0));
}

function adjuntosDePasos(pasos = []) {
  return pasos.flatMap((p) => [...(p.attachments ?? []), ...adjuntosDePasos(p.steps)]);
}
