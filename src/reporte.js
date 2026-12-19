// Reporte del lote y Allure combinado de un solo archivo.
import fs from 'node:fs';
import path from 'node:path';
import { leerLote, guardarLote, corridasDeLote, rutaLote, rutaCorrida } from './lote.js';
import { leerJson, escribirTexto, existe, asegurarDir, borrar, rel } from './util/fs.js';
import { ejecutarShellSync } from './util/proc.js';
import { notificar } from './notificar.js';
import { esFalla } from './allure.js';
import { fechaCorta, horaCorta, duracion } from './util/texto.js';
import { reintentos } from './resumen.js';
import { nombreDeValor } from './entorno.js';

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
    const resultado = s.total ? `${s.ok}/${s.total} OK${recuperados.length ? ` · ${recuperados.length} pasó al reintentar` : ''}` : `sin resultados de Allure (código ${r.codigoSalida ?? '-'})`;
    lineas.push(`${base}: ${resultado}${s.buildUrl ? ` · build ${s.buildUrl}` : ''}`);
    if (repetidos.length) lineas.push(`   ⟳ El archivo se corrió ${vueltas} veces (reintento del archivo completo): ${repetidos.length} escenario${repetidos.length === 1 ? '' : 's'} se repitieron sin cambios.`);
    for (const e of s.escenarios) {
      if (esFalla(e.estado)) lineas.push(`   ✖ ${e.nombre} · ${e.intentos.join(' → ')} · causa: ${e.causa}${e.paso ? ` · paso: ${e.paso}` : ''}`);
      else if (recuperados.includes(e)) {
        const antes = e.reintento ? ` · antes: ${[e.reintento.paso ? `paso ${e.reintento.paso}` : null, e.reintento.mensaje || null].filter(Boolean).join(' · ') || e.reintento.estado}` : '';
        lineas.push(`   ↻ ${e.nombre} · ${e.intentos.join(' → ')}${antes}`);
      }
    }
    const usuarios = s.escenarios.filter((e) => e.estado === 'passed' && e.usuario);
    if (usuarios.length) lineas.push(`   Usuarios OK: ${usuarios.map((e) => `${e.nombre} → ${e.usuario}`).join(' · ')}`);
  }
  if (lote?.allure) lineas.push(`Allure combinado: ${lote.allure}`);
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
