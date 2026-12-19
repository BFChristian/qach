// Consultas de solo lectura con nombre, desde colecciones .http que viven en el perfil del usuario (fuera de todo repo):
// ~/.config/qach/consultas/<colección>.http, con hosts y credenciales en ~/.config/qach/consultas/.env.
// El agente ve solo la lista (nombre, parámetros y descripción) y el resultado recortado: nunca URLs, headers ni secretos.
import fs from 'node:fs';
import path from 'node:path';
import { rutasPerfil } from './perfil.js';
import { leerTexto, existe } from './util/fs.js';
import { parsearEnv } from './entorno.js';

export const rutaConsultas = (env) => path.join(rutasPerfil(env).config, 'consultas');

// Colecciones disponibles: todas las de la carpeta, o solo las que nombra consultas.colecciones de la config del repo.
export function listarColecciones(env, nombres = []) {
  const dir = rutaConsultas(env);
  if (!existe(dir)) return [];
  const todas = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.http') || f.endsWith('.rest'))
    .map((f) => ({ nombre: f.replace(/\.(http|rest)$/, ''), ruta: path.join(dir, f) }));
  return nombres.length ? todas.filter((c) => nombres.includes(c.nombre)) : todas;
}

export const leerSecretos = (env) => parsearEnv(leerTexto(path.join(rutaConsultas(env), '.env'), ''));

const RE_VAR = /\{\{\s*([^{}]+?)\s*\}\}/g;
const METODO = /^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)\s+(\S+)/i;

// Formato .http (el de REST Client de VS Code): "###" separa pedidos; "# @name", "# campos:", "# descripcion:" y
// "# comando:" van como comentarios del bloque; "@var = valor" fuera de los bloques define variables del archivo.
export function parsearColeccion(texto, coleccion) {
  const variables = {};
  const consultas = [];
  const bloques = String(texto).split(/^###.*$/m);
  const titulos = [...String(texto).matchAll(/^###\s*(.*)$/gm)].map((m) => m[1].trim());
  bloques.forEach((bloque, i) => {
    const c = { coleccion, nombre: i > 0 ? titulos[i - 1] || null : null, descripcion: '', campos: [], metodo: null, url: null, headers: [], comando: null };
    let enHeaders = false;
    for (const cruda of bloque.split(/\r?\n/)) {
      const l = cruda.trim();
      if (enHeaders) {
        if (!l) {
          enHeaders = false;
          c.cuerpo = true;
          continue;
        }
        const h = /^([\w-]+)\s*:\s*(.*)$/.exec(l);
        if (h) c.headers.push([h[1], h[2]]);
        continue;
      }
      if (c.cuerpo) continue;
      if (!l) continue;
      const comentario = /^(#|\/\/)\s*(.*)$/.exec(l);
      if (comentario) {
        const meta = /^@?(name|nombre|campos|fields|descripcion|description|desc|comando|command)\s*[:=]?\s*(.*)$/i.exec(comentario[2]);
        if (!meta) continue;
        const clave = meta[1].toLowerCase();
        if (clave === 'name' || clave === 'nombre') c.nombre = meta[2].trim().split(/\s+/)[0];
        else if (clave === 'campos' || clave === 'fields') c.campos = meta[2].split(',').map((x) => x.trim()).filter(Boolean);
        else if (clave.startsWith('desc')) c.descripcion = meta[2].trim();
        else c.comando = meta[2].trim();
        continue;
      }
      const v = /^@([\w.-]+)\s*=\s*(.*)$/.exec(l);
      if (v && !c.metodo) {
        variables[v[1]] = v[2].trim();
        continue;
      }
      if (!c.metodo) {
        const m = METODO.exec(l);
        [c.metodo, c.url] = m ? [m[1].toUpperCase(), m[2]] : ['GET', l.split(/\s+/)[0]];
        enHeaders = true;
      }
    }
    if (c.nombre) c.nombre = c.nombre.replace(/\s+/g, '-').toLowerCase();
    if (c.nombre && (c.url || c.comando)) consultas.push(c);
  });
  return { variables, consultas };
}

export function cargarConsultas(env, nombres = []) {
  const out = [];
  for (const col of listarColecciones(env, nombres)) {
    const { variables, consultas } = parsearColeccion(leerTexto(col.ruta, ''), col.nombre);
    for (const c of consultas) out.push({ ...c, variablesArchivo: variables });
  }
  return out;
}

// Parámetros de una consulta: las variables que no salen del archivo, del .env de la carpeta ni del entorno.
export function parametros(c, secretos) {
  const textos = [c.url ?? '', c.comando ?? '', ...c.headers.map(([, v]) => v)];
  const out = [];
  for (const t of textos) {
    for (const m of t.matchAll(RE_VAR)) {
      const n = m[1];
      if (n.startsWith('$') || n in c.variablesArchivo || n in secretos || out.includes(n)) continue;
      out.push(n);
    }
  }
  return out;
}

// Reemplaza {{var}}, {{$dotenv X}} y {{$processEnv X}}. Devuelve el texto y las variables que faltaron.
export function sustituir(texto, valores, secretos, env, faltan = new Set(), profundidad = 0) {
  return String(texto).replace(RE_VAR, (m, n) => {
    const dot = /^\$dotenv\s+(\S+)$/.exec(n);
    const proc = /^\$processEnv\s+(\S+)$/.exec(n);
    let v;
    if (dot) v = secretos[dot[1]];
    else if (proc) v = env[proc[1]];
    else v = valores[n] ?? secretos[n];
    if (v === undefined) {
      faltan.add(dot?.[1] ?? proc?.[1] ?? n);
      return m;
    }
    return profundidad < 3 && /\{\{[^{}]+\}\}/.test(v) ? sustituir(v, valores, secretos, env, faltan, profundidad + 1) : v;
  });
}

// --- Resultado compacto ---

const SENSIBLE = /pass(word)?|token|secret|authorization|api[-_]?key|cookie|cvv|\bpin\b|credential/i;

// "cuentas[].tipo" sobre un objeto → valor (o lista de valores si hay [] en la ruta).
export function extraer(obj, ruta) {
  let actuales = [obj];
  let multiple = false;
  for (const parte of ruta.split('.')) {
    const m = /^([^[\]]*)(?:\[(\d*)\])?$/.exec(parte);
    if (!m) return undefined;
    const [, clave, indice] = m;
    actuales = actuales.flatMap((o) => {
      const v = clave ? o?.[clave] : o;
      if (indice === undefined) return [v];
      if (!Array.isArray(v)) return [];
      if (indice === '') {
        multiple = true;
        return v;
      }
      return [v[Number(indice)]];
    });
    actuales = actuales.filter((v) => v !== undefined);
  }
  return multiple ? actuales : actuales[0];
}

function mostrarValor(v, clave = '') {
  if (SENSIBLE.test(clave)) return '***';
  if (v === null) return 'null';
  if (Array.isArray(v)) {
    if (v.every((x) => x === null || typeof x !== 'object')) return `[${v.slice(0, 10).join(', ')}${v.length > 10 ? `, … ${v.length - 10} más` : ''}]`;
    return `[${v.length} elementos]`;
  }
  if (typeof v === 'object') {
    const json = JSON.stringify(v, (k, x) => (k && SENSIBLE.test(k) ? '***' : x));
    return json.length > 200 ? `${json.slice(0, 197)}…` : json;
  }
  return String(v);
}

export function resumirJson(datos, campos, max = 25) {
  if (campos.length) return campos.map((c) => `${c}: ${extraer(datos, c) === undefined ? '(no viene)' : mostrarValor(extraer(datos, c), c.split('.').pop())}`);
  const lineas = [];
  let base = datos;
  if (Array.isArray(datos)) {
    lineas.push(`${datos.length} elementos${datos.length ? '; el primero:' : ''}`);
    base = datos[0];
  }
  if (base && typeof base === 'object' && !Array.isArray(base)) {
    for (const [k, v] of Object.entries(base)) lineas.push(`${k}: ${v && typeof v === 'object' && !Array.isArray(v) ? `{${Object.keys(v).length} claves: ${Object.keys(v).slice(0, 6).join(', ')}}` : mostrarValor(v, k)}`);
  } else if (base !== undefined) lineas.push(mostrarValor(base));
  return lineas.length > max ? [...lineas.slice(0, max), `… y ${lineas.length - max} más (pedí campos con "# campos:" en la colección)`] : lineas;
}

// Tapa en el texto cualquier valor del .env de la carpeta o de los headers enviados.
export function tapar(lineas, secretos) {
  const valores = [...new Set(secretos.filter((s) => s && s.length >= 6))].sort((a, b) => b.length - a.length);
  return lineas.map((l) => valores.reduce((t, s) => t.split(s).join('***'), l));
}
