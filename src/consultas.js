// Consultas de solo lectura con nombre, desde colecciones .http que viven en el perfil del usuario (fuera de todo repo):
// ~/.config/qach/consultas/<colección>.http, con hosts y credenciales en ~/.config/qach/consultas/.env.
// El agente ve solo la lista (nombre, parámetros y descripción) y el resultado recortado: nunca URLs, headers ni secretos.
import fs from 'node:fs';
import path from 'node:path';
import { rutasPerfil } from './perfil.js';
import { leerTexto, existe, asegurarDir } from './util/fs.js';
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

// Ambientes: <nombre>.env en la misma carpeta, que se suman al .env (y lo pisan) con --env <nombre>.
export function listarAmbientes(env) {
  const dir = rutaConsultas(env);
  if (!existe(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.env') && f !== '.env')
    .map((f) => f.slice(0, -4))
    .sort();
}

export const leerSecretos = (env, ambiente = null) => ({
  ...parsearEnv(leerTexto(path.join(rutaConsultas(env), '.env'), '')),
  ...(ambiente ? parsearEnv(leerTexto(path.join(rutaConsultas(env), `${ambiente}.env`), '')) : {}),
});

const RE_VAR = /\{\{\s*([^{}]+?)\s*\}\}/g;
// La URL puede tener espacios dentro de {{ }} ({{$dotenv X}}); al final puede ir la versión de HTTP.
const METODO = /^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)\s+(.+?)(?:\s+HTTP\/[\d.]+)?$/i;

// Formato .http (el de REST Client de VS Code): "###" separa pedidos; "# @name", "# campos:", "# descripcion:",
// "# fuente:" y "# comando:" van como comentarios del bloque; "@var = valor" fuera de los bloques define variables del archivo.
// Antes del primer "###" va la ficha del servicio: "# servicio:", "# descripcion:", "# origen:" y "# docs:".
// "# fuente: postman|openapi" marca lo que generó qach query import; lo que no la tiene se conserva en cada sync.
export function parsearColeccion(texto, coleccion) {
  const variables = {};
  const consultas = [];
  const ficha = { servicio: null, descripcion: '', origen: null, docs: null };
  const bloques = String(texto).split(/^###.*$/m);
  const titulos = [...String(texto).matchAll(/^###\s*(.*)$/gm)].map((m) => m[1].trim());
  bloques.forEach((bloque, i) => {
    const c = { coleccion, nombre: i > 0 ? titulos[i - 1] || null : null, descripcion: '', campos: [], metodo: null, url: null, headers: [], comando: null, fuente: null, indice: i };
    c.crudo = i > 0 ? `### ${titulos[i - 1]}${bloque}` : bloque;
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
        const meta = /^@?(name|nombre|campos|fields|descripcion|description|desc|comando|command|fuente|source|servicio|service|origen|origin|docs)\s*[:=]?\s*(.*)$/i.exec(comentario[2]);
        if (!meta) continue;
        const clave = meta[1].toLowerCase();
        const valor = meta[2].trim();
        if (clave === 'name' || clave === 'nombre') c.nombre = valor.split(/\s+/)[0];
        else if (clave === 'campos' || clave === 'fields') c.campos = valor.split(',').map((x) => x.trim()).filter(Boolean);
        else if (clave.startsWith('desc')) c.descripcion = valor;
        else if (clave === 'fuente' || clave === 'source') c.fuente = valor || null;
        else if (clave === 'servicio' || clave === 'service') ficha.servicio = valor;
        else if (clave === 'origen' || clave === 'origin') ficha.origen = valor;
        else if (clave === 'docs') ficha.docs = valor;
        else c.comando = valor;
        continue;
      }
      const v = /^@([\w.-]+)\s*=\s*(.*)$/.exec(l);
      if (v && !c.metodo) {
        variables[v[1]] = v[2].trim();
        continue;
      }
      if (!c.metodo) {
        const m = METODO.exec(l);
        [c.metodo, c.url] = m ? [m[1].toUpperCase(), m[2]] : ['GET', l.replace(/\s+HTTP\/[\d.]+$/i, '')];
        enHeaders = true;
      }
    }
    if (i === 0 && !c.metodo && !c.comando) ficha.descripcion = c.descripcion;
    if (c.nombre) c.nombre = c.nombre.replace(/\s+/g, '-').toLowerCase();
    if (c.nombre && (c.url || c.comando)) consultas.push(c);
  });
  return { variables, consultas, ficha };
}

export function cargarConsultas(env, nombres = []) {
  const out = [];
  for (const col of listarColecciones(env, nombres)) {
    const { variables, consultas, ficha } = parsearColeccion(leerTexto(col.ruta, ''), col.nombre);
    for (const c of consultas) out.push({ ...c, variablesArchivo: variables, ficha, ruta: col.ruta });
  }
  return out;
}

export const fichas = (env, nombres = []) =>
  listarColecciones(env, nombres).map((col) => ({ coleccion: col.nombre, ruta: col.ruta, ...parsearColeccion(leerTexto(col.ruta, ''), col.nombre).ficha }));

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

export const SENSIBLE = /pass(word)?|token|secret|authorization|api[-_]?key|cookie|cvv|\bpin\b|credential/i;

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

// --- Escribir: colecciones generadas, el .env y los cambios puntuales ---

const NOTA = 'Generado con qach query import. Lo que agregues a mano (sin "# fuente:") se conserva en cada qach query sync.';

function bloqueTexto(c) {
  const l = [`### ${c.nombre}`];
  if (c.descripcion) l.push(`# descripcion: ${c.descripcion}`);
  if (c.campos?.length) l.push(`# campos: ${c.campos.join(', ')}`);
  if (c.fuente) l.push(`# fuente: ${c.fuente}`);
  l.push(`${c.metodo} ${c.url}`, ...(c.headers ?? []).map(([k, v]) => `${k}: ${v}`));
  return l.join('\n');
}

function fichaTexto(ficha, { nota = true } = {}) {
  const l = [];
  if (ficha.servicio) l.push(`# servicio: ${ficha.servicio}`);
  if (ficha.descripcion) l.push(`# descripcion: ${ficha.descripcion}`);
  if (ficha.origen) l.push(`# origen: ${ficha.origen}`);
  if (ficha.docs) l.push(`# docs: ${ficha.docs}`);
  if (nota) l.push(`# ${NOTA}`);
  return l.join('\n');
}

export function serializarColeccion({ ficha, variables = {}, consultas = [] }, manuales = []) {
  const partes = [fichaTexto(ficha)];
  const vars = Object.entries(variables).map(([k, v]) => `@${k} = ${v}`);
  if (vars.length) partes.push(vars.join('\n'));
  for (const c of consultas) partes.push(bloqueTexto(c));
  for (const m of manuales) partes.push(m.crudo.trim());
  return `${partes.join('\n\n')}\n`;
}

export const rutaColeccion = (env, nombre) => path.join(rutaConsultas(env), `${nombre}.http`);

// Reescribe una colección generada: conserva las consultas sin "# fuente:" (hechas a mano), los campos que ya tenían
// las importadas con el mismo nombre y el link de docs si la fuente nueva no trae uno.
export function guardarColeccion(env, nombre, nueva) {
  const ruta = rutaColeccion(env, nombre);
  const previa = existe(ruta) ? parsearColeccion(leerTexto(ruta, ''), nombre) : null;
  const antes = new Map((previa?.consultas ?? []).filter((c) => c.fuente).map((c) => [c.nombre, c]));
  const manuales = (previa?.consultas ?? []).filter((c) => !c.fuente);
  const deMano = new Set(manuales.map((c) => c.nombre));
  const consultas = nueva.consultas.filter((c) => !deMano.has(c.nombre)).map((c) => (antes.get(c.nombre)?.campos.length ? { ...c, campos: antes.get(c.nombre).campos } : c));
  const ficha = { ...nueva.ficha, docs: nueva.ficha.docs || previa?.ficha.docs || null };
  asegurarDir(path.dirname(ruta));
  fs.writeFileSync(ruta, serializarColeccion({ ...nueva, ficha, consultas }, manuales));
  const nuevos = new Set(consultas.map((c) => c.nombre));
  return {
    ruta,
    nuevas: consultas.filter((c) => !antes.has(c.nombre)).length,
    actualizadas: consultas.filter((c) => antes.has(c.nombre)).length,
    quitadas: [...antes.keys()].filter((n) => !nuevos.has(n)).length,
    manuales: manuales.length,
    pisadas: nueva.consultas.length - consultas.length,
    sinCampos: consultas.filter((c) => !c.campos.length).length,
  };
}

const lineaEnv = (k, v) => `${k}=${/[\s#"'\\]/.test(v) ? `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"` : v}`;

// Suma claves al .env (o a <ambiente>.env) sin pisar nunca un valor que ya tiene contenido: completa las vacías y agrega
// las que faltan. Devuelve solo nombres de claves.
export function agregarEnv(ruta, pares) {
  const texto = leerTexto(ruta, '') ?? '';
  const actuales = parsearEnv(texto);
  let lineas = texto ? texto.replace(/\n$/, '').split('\n') : [];
  const r = { nuevas: [], completadas: [], conservadas: [], vacias: [] };
  let cambio = false;
  for (const [k, v] of pares) {
    if (k in actuales) {
      if (String(actuales[k]).length) r.conservadas.push(k);
      else if (v) {
        const re = new RegExp(`^\\s*(export\\s+)?${k}\\s*=.*$`);
        lineas = lineas.map((l) => (re.test(l) ? lineaEnv(k, v) : l));
        actuales[k] = v;
        r.completadas.push(k);
        cambio = true;
      } else r.vacias.push(k);
      continue;
    }
    lineas.push(lineaEnv(k, v));
    actuales[k] = v;
    (v ? r.nuevas : r.vacias).push(k);
    cambio = true;
  }
  if (cambio) {
    asegurarDir(path.dirname(ruta));
    fs.writeFileSync(ruta, `${lineas.join('\n')}\n`, { mode: 0o600 });
    try {
      fs.chmodSync(ruta, 0o600);
    } catch {
      /* Windows */
    }
  }
  return r;
}

// Agrega un pedido hecho a mano al final de una colección (la crea con su ficha si no existe).
export function agregarBloque(env, nombre, c, ficha) {
  const ruta = rutaColeccion(env, nombre);
  const previo = existe(ruta) ? leerTexto(ruta, '') : `${fichaTexto(ficha, { nota: false })}\n`;
  asegurarDir(path.dirname(ruta));
  fs.writeFileSync(ruta, `${previo.replace(/\s*$/, '')}\n\n${bloqueTexto(c)}\n`);
  return ruta;
}

// Cambia (o agrega) la línea "# campos:" de una consulta, tocando solo esa línea del archivo.
export function editarCampos(c, campos) {
  const lineas = leerTexto(c.ruta, '').split('\n');
  const separadores = lineas.map((l, i) => (/^###/.test(l) ? i : -1)).filter((i) => i >= 0);
  const desde = c.indice === 0 ? 0 : separadores[c.indice - 1];
  const hasta = separadores[c.indice] ?? lineas.length;
  const nueva = `# campos: ${campos.join(', ')}`;
  const i = lineas.findIndex((l, j) => j >= desde && j < hasta && /^\s*(#|\/\/)\s*@?(campos|fields)\b/i.test(l));
  if (i >= 0) lineas[i] = nueva;
  else lineas.splice(c.indice === 0 ? desde : desde + 1, 0, nueva);
  fs.writeFileSync(c.ruta, lineas.join('\n'));
}
