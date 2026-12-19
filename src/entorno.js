// Versión de la app y ambientes con nombre.
// Del .env solo se leen las líneas de la variable de la app (nunca se edita ni se muestran otras claves).
// Los ambientes viven en .qach/ambientes/<nombre>.env (fuera de git): sus valores viajan con la corrida y nunca se muestran.
import fs from 'node:fs';
import path from 'node:path';
import { leerTexto, existe, rel } from './util/fs.js';
import { QachError, EXIT } from './salida.js';

const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// "'bs://x'" → bs://x · valor # comentario → valor
export function sinComillas(v) {
  const t = String(v ?? '').trim();
  const m = /^(['"])(.*)\1/.exec(t);
  return m ? m[2] : t.replace(/\s+#.*$/, '').trim();
}

// Líneas de `variable` en el .env: las activas y las comentadas (historial), con el comentario de arriba como nombre.
// Ej.: "# la 1.2.0" seguido de "APP_ID='bs://…'" → { nombre: '1.2.0', valor: 'bs://…', activa: true }
export function versionesEnv(raiz, variable) {
  if (!variable) return [];
  const texto = leerTexto(path.join(raiz, '.env'), null);
  if (texto == null) return [];
  const re = new RegExp(`^\\s*(#\\s*)?(?:export\\s+)?${escapar(variable)}\\s*=\\s*(.*)$`);
  const lineas = texto.split(/\r?\n/);
  const out = [];
  lineas.forEach((l, i) => {
    const m = re.exec(l);
    if (!m) return;
    const valor = sinComillas(m[2]);
    if (!valor) return;
    const previa = (lineas[i - 1] ?? '').trim();
    const etiqueta = previa.startsWith('#') && !/^#\s*(export\s+)?[A-Za-z_][A-Za-z0-9_]*\s*=/.test(previa) ? previa.replace(/^#+\s*/, '').trim() : '';
    const nombre = /\d+(?:\.\d+)+(?:[-+][\w.]+)?/.exec(etiqueta)?.[0] ?? (etiqueta.slice(0, 40) || null);
    out.push({ nombre, valor, activa: !m[1] });
  });
  return out;
}

// Catálogo de versiones: el historial del .env más app.versiones de la config (la config manda: notas y evitarPara).
export function catalogoVersiones(repo) {
  const cat = {};
  for (const v of versionesEnv(repo.raiz, repo.config.app.variable)) if (v.nombre) cat[v.nombre] = { valor: v.valor };
  for (const [n, v] of Object.entries(repo.config.app.versiones ?? {})) cat[n] = { ...cat[n], ...v };
  return cat;
}

// Nombre o valor → { nombre, valor, nota?, evitarPara? }. Un valor desconocido viaja tal cual.
export function resolverVersion(repo, pedido) {
  if (!pedido) return null;
  const cat = catalogoVersiones(repo);
  if (cat[pedido]) return { ...cat[pedido], nombre: pedido, valor: cat[pedido].valor ?? pedido };
  const porValor = Object.entries(cat).find(([, v]) => v.valor === pedido);
  if (porValor) return { ...porValor[1], nombre: porValor[0], valor: pedido };
  return { nombre: null, valor: pedido };
}

// Versión por defecto: la activa en el .env (la última, como hace dotenv); si no hay, app.default de la config.
export function versionPorDefecto(repo) {
  const activa = versionesEnv(repo.raiz, repo.config.app.variable)
    .filter((v) => v.activa)
    .at(-1);
  if (activa) return { ...resolverVersion(repo, activa.valor), ...(activa.nombre ? { nombre: activa.nombre } : {}), origen: 'la activa en .env' };
  const d = repo.config.app.default;
  return d ? { ...resolverVersion(repo, d), origen: 'app.default' } : null;
}

// Cómo se muestra una versión: el nombre si lo tiene (1.2.0), si no el valor (bs://…).
export const textoVersion = (v) => (v ? v.nombre ?? v.valor : '-');
export const nombreDeValor = (repo, valor) => (valor ? resolverVersion(repo, valor)?.nombre ?? null : null);

// --- Ambientes ---

export const rutaAmbientes = (repo) => path.join(repo.dir, 'ambientes');

export function listarAmbientes(repo) {
  const dir = rutaAmbientes(repo);
  if (!existe(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.env'))
    .map((f) => f.replace(/\.env$/, ''))
    .sort();
}

export function parsearEnv(texto) {
  const variables = {};
  for (const l of String(texto ?? '').split(/\r?\n/)) {
    if (l.trim().startsWith('#')) continue;
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(l);
    if (m) variables[m[1]] = sinComillas(m[2]);
  }
  return variables;
}

export function leerAmbiente(repo, nombre) {
  if (!nombre) return null;
  const ruta = path.join(rutaAmbientes(repo), `${nombre}.env`);
  const texto = leerTexto(ruta, null);
  if (texto == null) {
    const hay = listarAmbientes(repo);
    throw new QachError(EXIT.USO, `No existe el ambiente "${nombre}".`, [
      `Crealo en ${rel(repo.raiz, ruta)} con las variables de ese ambiente (CLAVE=valor, como el .env). Queda fuera de git; qach solo lo lee y nunca muestra los valores.`,
      hay.length ? `Ambientes: ${hay.join(', ')}` : 'Todavía no hay ambientes.',
    ]);
  }
  return { nombre, ruta, texto, variables: parsearEnv(texto) };
}

// --- .env contra su ejemplo ---

// Nombres de las claves activas de un .env (las comentadas no cuentan) y cuáles están vacías. Nunca devuelve valores.
export function clavesEnv(texto) {
  const claves = new Map();
  for (const l of String(texto ?? '').split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(l);
    if (m) claves.set(m[1], { vacia: sinComillas(m[2]) === '' });
  }
  return claves;
}

export const EJEMPLOS_ENV = ['.env.example', '.env.sample', '.env.template', '.env.dist'];

// Compara los nombres de las claves del .env con los del ejemplo del repo. null si no hay ejemplo.
export function compararEnvEjemplo(raiz) {
  const ejemplo = EJEMPLOS_ENV.find((f) => existe(path.join(raiz, f)));
  if (!ejemplo) return null;
  const esperadas = clavesEnv(leerTexto(path.join(raiz, ejemplo), ''));
  const texto = leerTexto(path.join(raiz, '.env'), null);
  if (texto == null) return { ejemplo, sinEnv: true, esperadas: esperadas.size, faltan: [...esperadas.keys()], vacias: [], extra: [] };
  const actuales = clavesEnv(texto);
  return {
    ejemplo,
    sinEnv: false,
    esperadas: esperadas.size,
    faltan: [...esperadas.keys()].filter((k) => !actuales.has(k)),
    vacias: [...esperadas.keys()].filter((k) => actuales.get(k)?.vacia),
    extra: [...actuales.keys()].filter((k) => !esperadas.has(k)),
  };
}
