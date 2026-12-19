// Reporte del lote y Allure combinado de un solo archivo.
import fs from 'node:fs';
import path from 'node:path';
import { leerLote, guardarLote, corridasDeLote, rutaLote, rutaCorrida, listarLotes } from './lote.js';
import { leerJson, escribirTexto, existe, asegurarDir, borrar, rel } from './util/fs.js';
import { ejecutarShellSync } from './util/proc.js';
import { notificar } from './notificar.js';
import { esFalla } from './allure.js';
import { fechaCorta, horaCorta, duracion, diaMes } from './util/texto.js';
import { reintentos } from './resumen.js';
import { nombreDeValor, resolverVersion } from './entorno.js';
import { leerVeredictos, textoVeredicto } from './veredictos.js';

const ICONO = { ok: '✅', falla: '❌', cancelado: '⏹', error: '⚠️', 'en-cola': '⏳', corriendo: '▶' };

export function lineasReporte(repo, loteId) {
  const lote = leerLote(repo, loteId);
  const corridas = corridasDeLote(repo, loteId);
  const resumenes = corridas.map((r) => ({ r, s: leerJson(path.join(rutaCorrida(repo, loteId, r.id), 'resumen.json')) }));
  const n = (e) => corridas.filter((r) => r.estado === e).length;
  const lineas = [
    `Lote ${loteId} · ${corridas.length} corridas · ${n('ok')} ok · ${n('falla')} con fallas${n('cancelado') ? ` · ${n('cancelado')} canceladas` : ''}${lote?.jira ? ` · issue ${lote.jira}` : ''}`,
  ];
  for (const { r, s } of resumenes) {
    const app = r.app ? `app ${r.appNombre ?? nombreDeValor(repo, r.app) ?? r.app}` : null;
    const dispositivos = [...new Set((s?.escenarios ?? []).flatMap((e) => Object.entries(e.parametros ?? {}).filter(([k]) => /device/i.test(k)).map(([, v]) => v)))];
    const tiempo = r.inicio && r.fin ? duracion(Date.parse(r.fin) - Date.parse(r.inicio)) : null;
    const datos = [r.target, app, r.ambiente ? `ambiente ${r.ambiente}` : null, ...dispositivos, tiempo, r.importada ? 'importada' : null].filter(Boolean).join(' · ');
    const base = `${ICONO[r.estado] ?? '?'} ${r.id} ${path.basename(r.feature)} (${datos})`;
    if (!s) {
      lineas.push(`${base}: ${r.estado}`);
      continue;
    }
    const { recuperados, repetidos, vueltas } = reintentos(s.escenarios);
    const veredictos = leerVeredictos(repo, loteId, r.id);
    const conVeredicto = (e) => (veredictos[e.nombre] ? ` · veredicto: ${textoVeredicto(veredictos[e.nombre])}` : '');
    const resultado = s.total ? `${s.ok}/${s.total} OK${recuperados.length ? ` · ${recuperados.length} pasó al reintentar` : ''}` : `sin resultados de Allure (código ${r.codigoSalida ?? '-'})`;
    lineas.push(`${base}: ${resultado}${s.buildUrl ? ` · build ${s.buildUrl}` : ''}`);
    if (repetidos.length) lineas.push(`   ⟳ El archivo se corrió ${vueltas} veces (reintento del archivo completo): ${repetidos.length} escenario${repetidos.length === 1 ? '' : 's'} se repitieron sin cambios.`);
    for (const e of s.escenarios) {
      if (esFalla(e.estado)) lineas.push(`   ✖ ${e.nombre} · ${e.intentos.join(' → ')} · causa: ${e.causa}${e.paso ? ` · paso: ${e.paso}` : ''}${conVeredicto(e)}`);
      else if (recuperados.includes(e)) {
        const antes = e.reintento ? ` · antes: ${[e.reintento.paso ? `paso ${e.reintento.paso}` : null, e.reintento.mensaje || null].filter(Boolean).join(' · ') || e.reintento.estado}` : '';
        lineas.push(`   ↻ ${e.nombre} · ${e.intentos.join(' → ')}${antes}${conVeredicto(e)}`);
      }
    }
    const usuarios = s.escenarios.filter((e) => e.estado === 'passed' && e.usuario);
    if (usuarios.length) lineas.push(`   Usuarios OK: ${usuarios.map((e) => `${e.nombre} → ${e.usuario}`).join(' · ')}`);
  }
  if (lote?.allure) lineas.push(`Allure combinado: ${lote.allure}`);
  return lineas;
}

// Las corridas de una versión de la app en todos los lotes (las canceladas no cuentan).
export function corridasDeVersion(repo, pedido) {
  const v = resolverVersion(repo, pedido);
  const valores = new Set([pedido, v?.valor].filter(Boolean));
  const coincide = (r) => r.app && (valores.has(r.app) || r.appNombre === pedido || nombreDeValor(repo, r.app) === pedido);
  return listarLotes(repo)
    .flatMap((l) => corridasDeLote(repo, l.id))
    .filter((r) => r.estado !== 'cancelado' && coincide(r))
    .map((r) => ({ r, s: leerJson(path.join(rutaCorrida(repo, r.lote, r.id), 'resumen.json')), veredictos: leerVeredictos(repo, r.lote, r.id) }))
    .filter((x) => x.s);
}

// Historial de cada escenario en esas corridas: cuántas veces corrió, falló o pasó recién al reintentar, y la última falla.
export function historialEscenarios(corridas) {
  const mapa = new Map();
  for (const { r, s, veredictos } of corridas) {
    const ruta = r.feature.split(/:(?=\d+$)/)[0];
    const { recuperados } = reintentos(s.escenarios);
    for (const e of s.escenarios) {
      const k = `${ruta}|${e.nombre}`;
      if (!mapa.has(k)) mapa.set(k, { nombre: e.nombre, ruta, corridas: 0, fallas: 0, recuperados: 0, ultimaFalla: null });
      const h = mapa.get(k);
      h.corridas += 1;
      if (recuperados.includes(e)) h.recuperados += 1;
      if (esFalla(e.estado)) {
        h.fallas += 1;
        h.ultimaFalla = { run: r.id, causa: e.causa ?? 'Causa desconocida', paso: e.paso, veredicto: veredictos[e.nombre] ?? null };
      }
    }
  }
  return mapa;
}

// qach report --app <versión>: todas las fallas de esa versión, agrupadas por causa (o por veredicto, si lo tienen).
export function lineasPorVersion(repo, pedido, { max = 30 } = {}) {
  const corridas = corridasDeVersion(repo, pedido);
  if (!corridas.length) return null;
  const hist = [...historialEscenarios(corridas).values()];
  const lotes = new Set(corridas.map(({ r }) => r.lote));
  const fechas = corridas.map(({ r }) => r.fin ?? r.creado).filter(Boolean).sort();
  const rango = fechas.length ? ` (${diaMes(new Date(fechas[0]))} → ${diaMes(new Date(fechas.at(-1)))})` : '';
  const features = new Set(hist.map((h) => h.ruta));
  const totalFallas = hist.reduce((n, h) => n + h.fallas, 0);
  const conFalla = hist.filter((h) => h.fallas).sort((a, b) => b.fallas - a.fallas);
  const lineas = [
    `App ${pedido} · ${corridas.length} corrida${corridas.length === 1 ? '' : 's'} en ${lotes.size} lote${lotes.size === 1 ? '' : 's'}${rango} · ${features.size} feature${features.size === 1 ? '' : 's'} · ${hist.length} escenarios · ${totalFallas} falla${totalFallas === 1 ? '' : 's'} en ${conFalla.length} escenario${conFalla.length === 1 ? '' : 's'}`,
  ];
  const grupos = new Map();
  for (const h of conFalla) {
    const k = h.ultimaFalla.veredicto ? textoVeredicto(h.ultimaFalla.veredicto) : h.ultimaFalla.causa;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(h);
  }
  for (const [causa, lista] of [...grupos].sort((a, b) => b[1].length - a[1].length)) {
    lineas.push(`✖ ${causa} (${lista.length}):`);
    for (const h of lista) lineas.push(`   ${h.nombre} · falló ${h.fallas} de ${h.corridas} · última: ${h.ultimaFalla.run}${h.ultimaFalla.paso ? ` · paso: ${h.ultimaFalla.paso}` : ''}`);
  }
  const flaky = hist.filter((h) => h.recuperados).sort((a, b) => b.recuperados - a.recuperados);
  if (flaky.length) lineas.push(`↻ Pasaron recién al reintentar: ${flaky.map((h) => `${h.nombre} (${h.recuperados} de ${h.corridas})`).join(' · ')}`);
  if (!conFalla.length && !flaky.length) lineas.push('Sin fallas ni reintentos con esta versión.');
  if (lineas.length > max) return [...lineas.slice(0, max - 1), `… y ${lineas.length - max + 1} líneas más: acotá con qach report <lote>.`];
  return lineas;
}

// Genera un Allure de un solo archivo a partir de varias carpetas de resultados.
export function generarAllure(repo, dirsResultados, destinoHtml) {
  const comando = repo.config.allure?.comando;
  if (!comando) return { ok: false, motivo: 'Allure no detectado en el repo (config allure.comando).' };
  const dirs = dirsResultados.filter((d) => existe(d) && fs.readdirSync(d).some((f) => f.endsWith('-result.json')));
  if (!dirs.length) return { ok: false, motivo: 'No hay resultados de Allure para combinar.' };
  const salida = `${destinoHtml}.dir`;
  borrar(salida);
  const citar = (p) => `"${p.replace(/"/g, '\\"')}"`;
  const r = ejecutarShellSync(`${comando} generate --single-file --clean -o ${citar(salida)} ${dirs.map(citar).join(' ')}`, { cwd: repo.raiz, timeoutMs: 180000 });
  const index = path.join(salida, 'index.html');
  if (r.codigo !== 0 || !existe(index)) {
    borrar(salida);
    return { ok: false, motivo: `allure generate falló (código ${r.codigo}).` };
  }
  asegurarDir(path.dirname(destinoHtml));
  fs.copyFileSync(index, destinoHtml);
  borrar(salida);
  return { ok: true, ruta: destinoHtml };
}

export async function finalizarLote(repo, loteId, { env = process.env } = {}) {
  const lote = leerLote(repo, loteId);
  const corridas = corridasDeLote(repo, loteId).filter((r) => r.estado !== 'cancelado');
  const nombre = lote.jira ?? loteId;
  const dirs = corridas.map((r) => path.join(rutaCorrida(repo, loteId, r.id), 'allure-results'));
  const allure = generarAllure(repo, dirs, path.join(rutaLote(repo, loteId), `${nombre}_allure.html`));
  if (allure.ok) {
    lote.allure = rel(repo.raiz, allure.ruta);
    guardarLote(repo, lote);
  }
  if (lote.jira) {
    try {
      const { generarAllureIssue } = await import('./jira/apilar.js');
      generarAllureIssue(repo, lote.jira);
    } catch {
      // el texto de Jira no depende del Allure
    }
  }
  const lineas = lineasReporte(repo, loteId);
  escribirTexto(path.join(rutaLote(repo, loteId), 'reporte.md'), `# Reporte ${loteId} · ${fechaCorta()} ${horaCorta()}\n\n${lineas.join('\n')}\n${allure.ok ? '' : `\nAllure: ${allure.motivo}\n`}`);
  if (corridas.length > 1) {
    const ok = corridas.filter((r) => r.estado === 'ok').length;
    notificar('qach · lote terminado', `${ok}/${corridas.length} corridas OK${lote.jira ? ` · ${lote.jira}` : ''}`, env);
  }
}
