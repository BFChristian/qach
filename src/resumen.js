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

// Link del build de BrowserStack: el del dashboard de Automate o App Automate y, si no está, el de Test Reporting (automation u observability).
export function extraerBuildUrl(log) {
  const urls = [...String(log ?? '').matchAll(/https:\/\/(?:app-automate|automate|automation|observability)\.browserstack\.com\/[^\s'"<>)\]]+/g)].map((m) => m[0]);
  const dashboard = (u) => /^https:\/\/(app-)?automate\./.test(u);
  const builds = urls.filter((u) => /\/builds?\//.test(u));
  return builds.find(dashboard) ?? builds[0] ?? urls.find(dashboard) ?? null;
}

// Reintentos: los que pasaron recién al reintentar y los que se repitieron sin cambios (se reintentó el archivo entero).
export function reintentos(escenarios = []) {
  const multiples = escenarios.filter((e) => (e.intentos?.length ?? 0) > 1);
  return {
    recuperados: multiples.filter((e) => e.estado === 'passed' && e.intentos.some((i) => i !== 'passed')),
    repetidos: multiples.filter((e) => e.intentos.every((i) => i === 'passed')),
    vueltas: Math.max(1, ...escenarios.map((e) => e.intentos?.length ?? 1)),
  };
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
    // Si pasó al reintentar: por qué falló antes.
    const previa = falla ? null : e.intentos.slice(0, -1).find((i) => esFalla(i.estado));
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
      reintento: previa ? { estado: previa.estado, paso: previa.paso ?? null, mensaje: primeraLinea(previa.mensaje).slice(0, 200) } : null,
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
    conReintento: reintentos(out).recuperados.length,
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
  return { run: run.id, lote: run.lote, feature: run.feature, target: run.target, app: run.app, appNombre: run.appNombre ?? null, ambiente: run.ambiente ?? null, build: run.build, importada: Boolean(run.importada), inicio: run.inicio, fin: run.fin, codigoSalida: run.codigoSalida, ...base };
}

export function estadoFinal(resumen, codigo, cancelada, error) {
  if (cancelada) return 'cancelado';
  if (error) return 'error';
  if (resumen.total > 0) return resumen.fallidos > 0 ? 'falla' : 'ok';
  return codigo === 0 ? 'ok' : 'falla';
}

// Historial por feature/target para frenar fallas repetidas.
export const rutaHistorial = (repo) => path.join(repo.dir, 'historial.json');

export function registrarHistorial(repo, entrada) {
  const ruta = rutaHistorial(repo);
  const h = leerJson(ruta, []);
  h.push(entrada);
  escribirJson(ruta, h.slice(-300));
}

export const leerHistorial = (repo) => leerJson(rutaHistorial(repo), []);
