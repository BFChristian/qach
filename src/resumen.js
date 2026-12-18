// Resumen determinístico de una corrida: escenarios, reintentos, causas (sin LLM) y usuarios (hook del repo).
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { leerResultados, esFalla } from './allure.js';
import { clasificarCausa, firmaFalla } from './causas.js';
import { existe, leerJson, leerTexto, escribirJson } from './util/fs.js';

const conTimeout = (promesa, ms) => Promise.race([promesa, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

export async function cargarHookUsuarios(repo) {
  const ruta = path.join(repo.raiz, repo.config.hooks?.usuarios ?? '.qach/hooks/usuarios.mjs');
  if (!existe(ruta)) return null;
  try {
    const mod = await import(`${pathToFileURL(ruta).href}?v=${Date.now()}`);
    return typeof mod.default === 'function' ? mod.default : null;
  } catch {
    return null;
  }
}

export function extraerBuildUrl(log) {
  const urls = [...String(log ?? '').matchAll(/https:\/\/(?:app-)?automate\.browserstack\.com\/[^\s'"<>)\]]+/g)].map((m) => m[0]);
  return urls.find((u) => /builds?\//.test(u)) ?? urls[0] ?? null;
}

const primeraLinea = (s) =>
  String(s ?? '')
    .split('\n')
    .map((l) => l.trim())
    .find(Boolean) ?? '';

export async function resumirResultados(repo, { dirAllure, corrida, desde = 0, log = '' }) {
  const escenarios = leerResultados(dirAllure, { desde });
  const hook = await cargarHookUsuarios(repo);
  const out = [];
  for (const e of escenarios) {
    const falla = esFalla(e.estado);
    const ultimo = e.intentos.at(-1);
    const { causa } = falla ? clasificarCausa(`${e.mensaje}\n${ultimo?.traza ?? ''}`, repo.config.causas) : { causa: null };
    let usuario = null;
    if (e.estado === 'passed' && hook) {
      try {
        usuario = await conTimeout(
          Promise.resolve(hook({ escenario: { nombre: e.nombre, feature: e.feature, estado: e.estado, parametros: e.parametros, adjuntos: e.adjuntos, etiquetas: e.etiquetas }, corrida })),
          5000,
        );
      } catch {
        usuario = null;
      }
    }
    out.push({
      id: e.id,
      nombre: e.nombre,
      feature: e.feature,
      etiquetas: e.etiquetas,
      parametros: e.parametros,
      estado: e.estado,
      intentos: e.intentos.map((i) => i.estado),
      mensaje: falla ? primeraLinea(e.mensaje).slice(0, 300) : '',
      paso: falla ? ultimo?.paso ?? null : null,
      causa,
      firma: falla ? firmaFalla(e.mensaje, causa) : null,
      usuario: usuario ? String(usuario) : null,
      capturas: e.adjuntos.filter((a) => /image\//.test(a.tipo ?? '') || /\.(png|jpe?g)$/i.test(a.ruta)).map((a) => a.ruta),
      inicio: e.inicio,
      fin: e.fin,
    });
  }
  const fallidos = out.filter((e) => esFalla(e.estado));
  return {
    total: out.length,
    ok: out.filter((e) => e.estado === 'passed').length,
    fallidos: fallidos.length,
    conReintento: out.filter((e) => e.intentos.length > 1).length,
    escenarios: out,
    buildUrl: extraerBuildUrl(log),
    firmas: [...new Set(fallidos.map((e) => e.firma))].sort(),
    causas: [...new Set(fallidos.map((e) => e.causa))],
  };
}

export async function resumirCorrida(repo, run, dirRun) {
  const log = leerTexto(path.join(dirRun, 'run.log'), '');
  const base = await resumirResultados(repo, {
    dirAllure: path.join(dirRun, 'allure-results'),
    corrida: { id: run.id, target: run.target, app: run.app, dir: dirRun },
    log,
  });
  // build: en las corridas de qach es una etiqueta interna; en las importadas, el nombre que pasó el usuario.
  return { run: run.id, lote: run.lote, feature: run.feature, target: run.target, app: run.app, build: run.build, importada: Boolean(run.importada), inicio: run.inicio, fin: run.fin, codigoSalida: run.codigoSalida, ...base };
}

export function estadoFinal(resumen, codigo, cancelada, error) {
  if (cancelada) return 'cancelado';
  if (error) return 'error';
  if (resumen.total > 0) return resumen.fallidos > 0 ? 'falla' : 'ok';
  return codigo === 0 ? 'ok' : 'falla';
}

// Historial por feature/target para frenar fallas repetidas.
export function registrarHistorial(repo, entrada) {
  const ruta = path.join(repo.dir, 'historial.json');
  const h = leerJson(ruta, []);
  h.push(entrada);
  escribirJson(ruta, h.slice(-300));
}

export const leerHistorial = (repo) => leerJson(path.join(repo.dir, 'historial.json'), []);
