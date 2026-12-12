import path from 'node:path';
import fs from 'node:fs';
import { ejecutarSync } from './proc.js';
import { leerTexto, escribirTexto } from './fs.js';

const git = (cwd, args) => ejecutarSync('git', args, { cwd });

export function raizRepo(cwd) {
  const r = git(cwd, ['rev-parse', '--show-toplevel']);
  return r.codigo === 0 ? path.resolve(r.stdout.trim()) : null;
}

export function rama(raiz) {
  const r = git(raiz, ['rev-parse', '--abbrev-ref', 'HEAD']);
  return r.codigo === 0 ? r.stdout.trim() : '';
}

export function head(raiz) {
  const r = git(raiz, ['rev-parse', 'HEAD']);
  return r.codigo === 0 ? r.stdout.trim() : '';
}

// Archivos modificados respecto de HEAD, más los nuevos sin trackear (no ignorados).
export function archivosCambiados(raiz) {
  const out = new Set();
  const tieneHead = head(raiz) !== '';
  if (tieneHead) {
    const d = git(raiz, ['diff', '--name-only', 'HEAD']);
    if (d.codigo === 0) d.stdout.split('\n').filter(Boolean).forEach((f) => out.add(f));
  } else {
    const d = git(raiz, ['diff', '--name-only', '--cached']);
    if (d.codigo === 0) d.stdout.split('\n').filter(Boolean).forEach((f) => out.add(f));
  }
  const u = git(raiz, ['ls-files', '--others', '--exclude-standard']);
  if (u.codigo === 0) u.stdout.split('\n').filter(Boolean).forEach((f) => out.add(f));
  return [...out].filter((f) => fs.existsSync(path.join(raiz, f))).sort();
}

// Archivos que cambiaron desde un commit/rama/tag o desde una fecha (YYYY-MM-DD).
export function archivosDesde(raiz, desde) {
  let base = desde;
  if (/^\d{4}-\d{2}-\d{2}/.test(desde)) {
    const r = git(raiz, ['rev-list', '-1', `--before=${desde}`, 'HEAD']);
    base = r.stdout.trim();
    if (!base) {
      const primero = git(raiz, ['rev-list', '--max-parents=0', 'HEAD']);
      base = primero.stdout.trim().split('\n')[0];
      if (!base) return [];
      const todos = git(raiz, ['ls-files']);
      return todos.stdout.split('\n').filter(Boolean);
    }
  }
  const r = git(raiz, ['diff', '--name-only', `${base}..HEAD`]);
  if (r.codigo !== 0) return null;
  return r.stdout
    .split('\n')
    .filter(Boolean)
    .filter((f) => fs.existsSync(path.join(raiz, f)));
}

export function archivosTrackeados(raiz) {
  const r = git(raiz, ['ls-files']);
  return r.codigo === 0 ? r.stdout.split('\n').filter(Boolean) : [];
}

export function estadoPorcelana(raiz) {
  const r = git(raiz, ['status', '--porcelain']);
  return r.codigo === 0 ? r.stdout.split('\n').filter(Boolean) : [];
}

function rutaExclude(raiz) {
  const r = git(raiz, ['rev-parse', '--git-common-dir']);
  const dir = r.codigo === 0 ? r.stdout.trim() : '.git';
  return path.join(path.isAbsolute(dir) ? dir : path.join(raiz, dir), 'info', 'exclude');
}

const MARCA = '# qach (personal, no se versiona)';

export function agregarExclusiones(raiz, patrones) {
  const p = rutaExclude(raiz);
  const actual = leerTexto(p, '');
  const lineas = actual.split('\n');
  const faltan = patrones.filter((pt) => !lineas.includes(pt));
  if (!faltan.length) return false;
  let nuevo = actual;
  if (nuevo && !nuevo.endsWith('\n')) nuevo += '\n';
  if (!lineas.includes(MARCA)) nuevo += `${MARCA}\n`;
  nuevo += `${faltan.join('\n')}\n`;
  escribirTexto(p, nuevo);
  return true;
}

export function quitarExclusiones(raiz, patrones) {
  const p = rutaExclude(raiz);
  const actual = leerTexto(p, null);
  if (actual == null) return false;
  const quitar = new Set([...patrones, MARCA]);
  const nuevo = actual
    .split('\n')
    .filter((l) => !quitar.has(l))
    .join('\n');
  if (nuevo === actual) return false;
  escribirTexto(p, nuevo);
  return true;
}

export function leerExclude(raiz) {
  return leerTexto(rutaExclude(raiz), '');
}
