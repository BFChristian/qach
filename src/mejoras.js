// Aprendizajes: tablas markdown "| Fecha | Aprendizaje | Origen | Estado |".
// Del repo: .qach/decisiones.md · Generales (para el kit): ~/.config/qach/aprendizajes.md (fuera de todo repo).
import path from 'node:path';
import { leerTexto, escribirTexto } from './util/fs.js';
import { rutasPerfil } from './perfil.js';

export const ENCABEZADO = '| Fecha | Aprendizaje | Origen | Estado |\n|---|---|---|---|\n';
export const rutaAprendizajes = (env) => path.join(rutasPerfil(env).config, 'aprendizajes.md');
export const dirMejoras = (env) => path.join(rutasPerfil(env).config, 'mejoras');

const celdas = (l) =>
  l
    .trim()
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((c) => c.trim());

export function filas(ruta) {
  const lineas = leerTexto(ruta, '').split('\n');
  const out = [];
  lineas.forEach((l, i) => {
    if (!/^\|/.test(l.trim()) || /^\|\s*-/.test(l.trim()) || /^\|\s*Fecha\s*\|/i.test(l.trim())) return;
    const [fecha, aprendizaje, origen, estado] = celdas(l);
    if (aprendizaje) out.push({ i, fecha, aprendizaje, origen, estado: estado ?? '' });
  });
  return out;
}

export const pendientes = (ruta) => filas(ruta).filter((f) => f.estado === 'pendiente');

export function agregarFila(ruta, { fecha, aprendizaje, origen }) {
  const limpio = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
  const actual = leerTexto(ruta, ENCABEZADO);
  escribirTexto(ruta, `${actual.trimEnd()}\n| ${fecha} | ${limpio(aprendizaje)} | ${limpio(origen)} | pendiente |\n`);
}

// Cambia el estado de las filas que cumplen el filtro. Devuelve cuántas cambió.
export function marcar(ruta, filtro, nuevo) {
  const lineas = leerTexto(ruta, '').split('\n');
  let n = 0;
  for (const f of filas(ruta)) {
    if (!filtro(f.estado)) continue;
    const c = celdas(lineas[f.i]);
    c[3] = nuevo;
    lineas[f.i] = `| ${c.join(' | ')} |`;
    n++;
  }
  if (n) escribirTexto(ruta, lineas.join('\n'));
  return n;
}
