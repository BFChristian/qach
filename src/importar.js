// qach query import: colecciones de Postman (archivo o la nube, con la API de Postman) y Swagger/OpenAPI (JSON) → una
// colección .http de consultas de solo lectura. Toma solo GET y HEAD; los hosts escritos y las credenciales van al .env de
// la carpeta de consultas y el .http queda con variables. Nada de esto muestra valores: devuelve conteos y nombres de claves.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EXIT, errorUso, QachError } from './salida.js';
import { SENSIBLE } from './consultas.js';

const LEIDOS = new Set(['GET', 'HEAD']);

export const slug = (t) =>
  String(t ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const clave = (t) => slug(t).toUpperCase().replace(/-/g, '_');
const primeraLinea = (t, max = 160) => {
  const l = String(t ?? '')
    .split(/\r?\n/)
    .map((x) =>
      x
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/[*_`>#]/g, '')
        .trim(),
    )
    .find(Boolean);
  return l ? (l.length > max ? `${l.slice(0, max - 1)}…` : l) : '';
};
const texto = (d) => (typeof d === 'string' ? d : (d?.content ?? ''));
const primerLink = (t) => /\((https?:\/\/[^)\s]+)\)|(https?:\/\/[^\s)\]]+)/.exec(String(t ?? ''))?.slice(1).find(Boolean) ?? null;
const esVariable = (v) => /^\s*\{\{[^{}]+\}\}\s*$/.test(String(v ?? ''));

// Variables que van al .env: guarda los valores y devuelve la referencia ({{$dotenv CLAVE}}). Un mismo valor reusa la clave.
function bolsa(prefijo) {
  const pares = new Map();
  const porValor = new Map();
  return {
    pares,
    guardar(sufijo, valor) {
      const v = String(valor ?? '');
      if (v && porValor.has(v)) return `{{$dotenv ${porValor.get(v)}}}`;
      let k = `${prefijo}_${sufijo}`;
      for (let i = 2; pares.has(k) && pares.get(k) !== v; i++) k = `${prefijo}_${sufijo}_${i}`;
      pares.set(k, v);
      if (v) porValor.set(v, k);
      return `{{$dotenv ${k}}}`;
    },
  };
}

function nombreUnico(base, usados, prefijo) {
  let n = base || 'consulta';
  if (usados.has(n) && prefijo) n = `${prefijo}-${n}`;
  for (let i = 2; usados.has(n); i++) n = `${base}-${i}`;
  usados.add(n);
  return n;
}

// --- Campos sugeridos (de una respuesta de ejemplo o del esquema de la respuesta 200): solo nombres de claves ---

const escalar = (x) => x === null || typeof x !== 'object';

function clavesDe(o, prefijo, max) {
  const out = [];
  for (const [k, x] of Object.entries(o ?? {})) {
    if (SENSIBLE.test(k)) continue;
    if (escalar(x)) out.push(prefijo + k);
    else if (!Array.isArray(x)) {
      const sub = Object.entries(x).find(([kk, xx]) => escalar(xx) && !SENSIBLE.test(kk));
      if (sub) out.push(`${prefijo}${k}.${sub[0]}`);
    }
    if (out.length >= max) break;
  }
  return out;
}

export function sugerirCampos(v, max = 8) {
  if (Array.isArray(v)) {
    const o = v.find((x) => x && typeof x === 'object' && !Array.isArray(x));
    return o ? clavesDe(o, '[].', max) : [];
  }
  if (!v || typeof v !== 'object') return [];
  const claves = Object.keys(v);
  const lista = claves.length <= 2 ? claves.find((k) => Array.isArray(v[k]) && v[k].some((x) => x && typeof x === 'object')) : null;
  if (lista) return clavesDe(v[lista].find((x) => x && typeof x === 'object'), `${lista}[].`, max);
  return clavesDe(v, '', max);
}

// Del esquema al mismo formato: un ejemplo mínimo con las propiedades, para reusar sugerirCampos.
function ejemploDeEsquema(esquema, resolver, profundidad = 0) {
  const s = resolver(esquema);
  if (!s || profundidad > 4) return null;
  if (s.allOf) return Object.assign({}, ...s.allOf.map((x) => ejemploDeEsquema(x, resolver, profundidad + 1) ?? {}));
  const variante = s.oneOf?.[0] ?? s.anyOf?.[0];
  if (variante) return ejemploDeEsquema(variante, resolver, profundidad + 1);
  if (s.type === 'array' || s.items) return [ejemploDeEsquema(s.items, resolver, profundidad + 1)];
  if (s.type === 'object' || s.properties) {
    return Object.fromEntries(Object.entries(s.properties ?? {}).map(([k, p]) => [k, ejemploDeEsquema(p, resolver, profundidad + 1)]));
  }
  return 1;
}

// --- Postman (colección v2.0/v2.1) ---

const comoObjeto = (p) => (Array.isArray(p) ? Object.fromEntries(p.map((x) => [x.key, x.value])) : (p ?? {}));
const conScripts = (eventos) => (eventos ?? []).some((e) => e.listen === 'prerequest' && [].concat(e.script?.exec ?? []).join('').trim());

function traducirAuth(auth, guardar) {
  if (!auth || auth.type === 'noauth') return { headers: [], query: [] };
  const p = comoObjeto(auth[auth.type]);
  const valor = (v, sufijo) => (esVariable(v) || !v ? (v ?? '') : guardar(sufijo, v));
  if (auth.type === 'bearer') return { headers: [['Authorization', `Bearer ${valor(p.token, 'TOKEN')}`]], query: [] };
  if (auth.type === 'basic') return { headers: [['Authorization', `Basic ${valor(p.username, 'USUARIO')}:${valor(p.password, 'CLAVE')}`]], query: [] };
  if (auth.type === 'apikey') {
    const par = [p.key || 'x-api-key', valor(p.value, 'API_KEY')];
    return p.in === 'query' ? { headers: [], query: [par] } : { headers: [par], query: [] };
  }
  return { headers: [], query: [], sinTraducir: auth.type };
}

function urlPostman(u, query, guardar, hosts) {
  let raw = typeof u === 'string' ? u : (u?.raw ?? '');
  if (!raw && u?.host) raw = `${[].concat(u.host).join('.')}/${[].concat(u.path ?? []).join('/')}`;
  let [base, qs = ''] = raw.split(/\?(.*)/s);
  const params = Array.isArray(u?.query) ? u.query.filter((q) => !q.disabled).map((q) => [q.key, q.value ?? '']) : qs ? qs.split('&').map((x) => x.split(/=(.*)/s)) : [];
  base = base.replace(/\/:([A-Za-z_][\w-]*)/g, '/{{$1}}');
  const origen = /^(https?:\/\/[^/{}]+)/i.exec(base)?.[1];
  if (origen) {
    if (!hosts.has(origen)) hosts.set(origen, guardar(hosts.size ? `HOST_${hosts.size + 1}` : 'HOST', origen));
    base = hosts.get(origen) + base.slice(origen.length);
  }
  const todos = [...params, ...query].map(([k, v]) => [k, !esVariable(v) && SENSIBLE.test(k) && v ? guardar(clave(k), v) : v]);
  return todos.length ? `${base}?${todos.map(([k, v]) => `${k}=${v}`).join('&')}` : base;
}

export function desdePostman(col, { nombre, origen }) {
  const servicio = nombre || slug(col.info?.name) || 'postman';
  const env = bolsa(clave(servicio));
  const guardar = (s, v) => env.guardar(s, v);
  const hosts = new Map();
  const variables = {};
  const renombres = {};
  for (const v of col.variable ?? []) {
    if (!v.key || v.disabled) continue;
    if (SENSIBLE.test(v.key) || v.type === 'secret') {
      const ref = guardar(clave(v.key), v.value ?? '');
      renombres[v.key] = /\{\{\$dotenv (\S+)\}\}/.exec(ref)[1];
    } else variables[v.key] = String(v.value ?? '');
  }
  const conRenombres = (t) => String(t).replace(/\{\{\s*([^{}$\s]+)\s*\}\}/g, (m, n) => (renombres[n] ? `{{$dotenv ${renombres[n]}}}` : m));
  const consultas = [];
  const omitidos = {};
  const usados = new Set();
  let scripts = conScripts(col.event) ? 1 : 0;
  const sinTraducir = new Set();

  const recorrer = (items, carpeta, authHeredada) => {
    for (const it of items ?? []) {
      if (Array.isArray(it.item)) {
        if (conScripts(it.event)) scripts++;
        recorrer(it.item, it.name, it.auth && it.auth.type !== 'inherit' ? it.auth : authHeredada);
        continue;
      }
      const r = typeof it.request === 'string' ? { url: it.request, method: 'GET' } : (it.request ?? {});
      const metodo = String(r.method ?? 'GET').toUpperCase();
      if (!LEIDOS.has(metodo)) {
        omitidos[metodo] = (omitidos[metodo] ?? 0) + 1;
        continue;
      }
      if (conScripts(it.event)) scripts++;
      const a = traducirAuth(r.auth && r.auth.type !== 'inherit' ? r.auth : authHeredada, guardar);
      if (a.sinTraducir) sinTraducir.add(a.sinTraducir);
      const headers = [
        ...a.headers,
        ...[]
          .concat(r.header ?? [])
          .filter((h) => h && typeof h === 'object' && !h.disabled && h.key && !(a.headers.length && /^authorization$/i.test(h.key)))
          .map((h) => [h.key, !esVariable(h.value) && SENSIBLE.test(h.key) && h.value ? guardar(clave(h.key), h.value) : String(h.value ?? '')]),
      ];
      const ejemplo = (it.response ?? []).find((x) => (x.code ?? 200) < 300 && x.body);
      let campos = [];
      try {
        if (ejemplo) campos = sugerirCampos(JSON.parse(ejemplo.body));
      } catch {
        /* el ejemplo no es JSON */
      }
      consultas.push({
        nombre: nombreUnico(slug(it.name), usados, slug(carpeta)),
        descripcion: primeraLinea(texto(r.description)) || `${carpeta ? `${carpeta} › ` : ''}${it.name ?? ''}`.trim(),
        campos,
        metodo,
        url: conRenombres(urlPostman(r.url, a.query, guardar, hosts)),
        headers: headers.map(([k, v]) => [k, conRenombres(v)]),
        fuente: 'postman',
      });
    }
  };
  recorrer(col.item, null, col.auth);
  const desc = texto(col.info?.description);
  return {
    coleccion: { ficha: { servicio, descripcion: primeraLinea(desc) || col.info?.name || '', origen, docs: primerLink(desc) }, variables, consultas },
    env: [...env.pares],
    omitidos,
    scripts,
    sinTraducir: [...sinTraducir],
    titulo: col.info?.name ?? servicio,
  };
}

const AMBIENTES_COMUNES = /(?:^|-)(int|uat|dev|qa|test|stg|staging|preprod|pre|prod|sandbox|local)(?:-|$)/g;

export function desdeEntornoPostman(e) {
  const s = slug(e.name);
  const comunes = [...s.matchAll(AMBIENTES_COMUNES)].map((m) => m[1]);
  return {
    titulo: e.name,
    nombre: comunes.at(-1) ?? s ?? 'ambiente',
    pares: (e.values ?? []).filter((v) => v.key && v.enabled !== false).map((v) => [v.key, String(v.value ?? '')]),
  };
}

// --- Swagger 2.0 / OpenAPI 3.x (JSON) ---

export function desdeOpenApi(spec, { nombre, origen, base }) {
  const servicio = nombre || slug(spec.info?.title) || 'api';
  const env = bolsa(clave(servicio));
  const resolver = (o, n = 0) => {
    if (!o?.$ref || n > 10) return o;
    const destino = String(o.$ref)
      .replace(/^#\//, '')
      .split('/')
      .reduce((x, k) => x?.[k.replace(/~1/g, '/').replace(/~0/g, '~')], spec);
    return resolver(destino, n + 1);
  };
  let host;
  if (spec.swagger) {
    const h = spec.host ?? (base ? new URL(base).host : null);
    host = h ? `${spec.schemes?.[0] ?? (base ? new URL(base).protocol.replace(':', '') : 'https')}://${h}${spec.basePath ?? ''}` : '';
  } else {
    const s = spec.servers?.[0];
    let u = s?.url ?? '';
    for (const [k, v] of Object.entries(s?.variables ?? {})) u = u.replaceAll(`{${k}}`, v.default ?? '');
    host = /^https?:\/\//i.test(u) ? u : base ? new URL(u || '/', base).href : '';
  }
  host = host.replace(/\/+$/, '');
  const refHost = env.guardar('HOST', host);
  const esquemas = spec.components?.securitySchemes ?? spec.securityDefinitions ?? {};
  const avisos = new Set();
  const seguridad = (req) => {
    const headers = [];
    const query = [];
    for (const nombreEsquema of Object.keys(req?.[0] ?? {})) {
      const e = resolver(esquemas[nombreEsquema]);
      if (!e) continue;
      if ((e.type === 'http' && /^basic$/i.test(e.scheme)) || e.type === 'basic') headers.push(['Authorization', `Basic ${env.guardar('USUARIO', '')}:${env.guardar('CLAVE', '')}`]);
      else if (e.type === 'apiKey') (e.in === 'query' ? query : headers).push([e.name, env.guardar('API_KEY', '')]);
      else {
        if (e.type !== 'http') avisos.add(`${e.type}: pegá el token vigente en el .env`);
        headers.push(['Authorization', `Bearer ${env.guardar('TOKEN', '')}`]);
      }
    }
    return { headers, query };
  };
  const consultas = [];
  const omitidos = {};
  const usados = new Set();
  for (const [ruta, item] of Object.entries(spec.paths ?? {})) {
    const p = resolver(item);
    for (const [m, op] of Object.entries(p ?? {})) {
      const metodo = m.toUpperCase();
      if (!['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].includes(metodo)) continue;
      if (!LEIDOS.has(metodo)) {
        omitidos[metodo] = (omitidos[metodo] ?? 0) + 1;
        continue;
      }
      const params = new Map();
      for (const x of [...(p.parameters ?? []), ...(op.parameters ?? [])].map((y) => resolver(y))) if (x?.name) params.set(`${x.in}:${x.name}`, x);
      const sec = seguridad(op.security ?? spec.security);
      const query = [...params.values()].filter((x) => x.in === 'query' && x.required).map((x) => [x.name, `{{${x.name}}}`]);
      const todos = [...query, ...sec.query];
      const headers = [
        ...sec.headers,
        ...[...params.values()].filter((x) => x.in === 'header' && x.required && !/^authorization$/i.test(x.name)).map((x) => [x.name, `{{${slug(x.name).replace(/-/g, '_')}}}`]),
      ];
      const r = op.responses ?? {};
      const exito = r['200'] ?? r['2XX'] ?? r[Object.keys(r).find((k) => /^2\d\d$/.test(k))] ?? r.default;
      const resp = resolver(exito);
      const esquema = resp?.schema ?? resp?.content?.['application/json']?.schema ?? Object.values(resp?.content ?? {})[0]?.schema;
      consultas.push({
        nombre: nombreUnico(slug(op.operationId) || slug(`${metodo} ${ruta}`), usados, slug(op.tags?.[0])),
        descripcion: primeraLinea(op.summary || op.description, 120) || `${metodo} ${ruta}`,
        campos: esquema ? sugerirCampos(ejemploDeEsquema(esquema, resolver)) : [],
        metodo,
        url: `${refHost}${ruta.replace(/\{([^{}]+)\}/g, '{{$1}}')}${todos.length ? `?${todos.map(([k, v]) => `${k}=${v}`).join('&')}` : ''}`,
        headers,
        fuente: 'openapi',
      });
    }
  }
  const titulo = [spec.info?.title, spec.info?.version].filter(Boolean).join(' ');
  return {
    coleccion: {
      ficha: { servicio, descripcion: [titulo, primeraLinea(spec.info?.description, 120)].filter(Boolean).join(' · '), origen, docs: spec.externalDocs?.url ?? spec.info?.contact?.url ?? null },
      variables: {},
      consultas,
    },
    env: [...env.pares],
    omitidos,
    scripts: 0,
    sinTraducir: [...avisos],
    sinHost: !host,
    titulo: titulo || servicio,
  };
}

export function formato(json) {
  if (json?.info && Array.isArray(json.item)) return 'postman';
  if (json?.collection?.info && Array.isArray(json.collection.item)) return 'postman-api';
  if (Array.isArray(json?.values) && (json._postman_variable_scope === 'environment' || json.name)) return 'postman-env';
  if (typeof json?.openapi === 'string' && json.openapi.startsWith('3')) return 'openapi';
  if (json?.swagger === '2.0') return 'openapi';
  return null;
}

// --- Traer el JSON: archivo local o URL ---

export const expandir = (p, env = process.env) => (p?.startsWith('~') ? path.join(env.QACH_HOME || env.HOME || os.homedir(), p.slice(1)) : path.resolve(p));

async function bajar(url, { headers = {}, timeoutMs = 20000 } = {}) {
  const control = new AbortController();
  const t = setTimeout(() => control.abort(), timeoutMs);
  try {
    const r = await fetch(url, { headers, signal: control.signal, redirect: 'follow' });
    return { estado: r.status, ok: r.ok, texto: await r.text() };
  } catch (e) {
    const motivo = e.name === 'AbortError' ? `sin respuesta en ${Math.round(timeoutMs / 1000)} s` : (e.cause?.code ?? e.cause?.errors?.[0]?.code ?? e.cause?.message ?? 'error de red');
    throw new QachError(EXIT.FALLA, `✖ No pude traer ${new URL(url).host}: ${motivo}.`, ['Revisá la VPN o la URL.']);
  } finally {
    clearTimeout(t);
  }
}

function parsear(texto, de) {
  try {
    return JSON.parse(texto);
  } catch {
    if (/^\s*(openapi|swagger)\s*:/m.test(texto)) throw errorUso(`${de} está en YAML: qach importa solo JSON. Probá con la versión JSON (en Spring, /v3/api-docs sin .yaml).`);
    throw errorUso(`${de} no es JSON.`);
  }
}

export async function traerJson(fuente, env) {
  if (/^https?:\/\//i.test(fuente)) {
    const r = await bajar(fuente);
    if (!r.ok) throw new QachError(EXIT.FALLA, `✖ ${new URL(fuente).host} respondió HTTP ${r.estado}.`);
    return { json: parsear(r.texto, 'La respuesta'), base: fuente };
  }
  const ruta = expandir(fuente, env);
  if (!fs.existsSync(ruta)) throw errorUso(`No existe ${fuente}.`);
  return { json: parsear(fs.readFileSync(ruta, 'utf8'), path.basename(ruta)), base: null, ruta };
}

// --- Postman en la nube (API de Postman, con POSTMAN_API_KEY del .env de las consultas) ---

const API_POSTMAN = (env) => (env.QACH_POSTMAN_API || 'https://api.getpostman.com').replace(/\/+$/, '');

export function clavePostman(env, secretos) {
  const k = secretos.POSTMAN_API_KEY || env.POSTMAN_API_KEY;
  if (!k)
    throw errorUso('Falta POSTMAN_API_KEY.', [
      'Creala en Postman (Settings → API keys) y guardala vos en ~/.config/qach/consultas/.env como POSTMAN_API_KEY=… (qach nunca la muestra).',
      'Sin la key, exportá la colección desde Postman y pasá el archivo: qach query import <archivo>.',
    ]);
  return k;
}

export async function postman(env, key, ruta) {
  const r = await bajar(`${API_POSTMAN(env)}${ruta}`, { headers: { 'X-Api-Key': key } });
  if (r.estado === 401 || r.estado === 403) throw new QachError(EXIT.FALLA, `✖ Postman rechazó la API key (HTTP ${r.estado}).`, ['Revisá POSTMAN_API_KEY en el .env de las consultas.']);
  if (!r.ok) throw new QachError(EXIT.FALLA, `✖ La API de Postman respondió HTTP ${r.estado} en ${ruta.split('?')[0]}.`);
  return JSON.parse(r.texto);
}

const normal = (t) => slug(t);

// Busca por uid o por nombre (exacto, o una sola coincidencia parcial). Devuelve { uid, name }.
const PLURAL = { colección: 'colecciones', environment: 'environments' };

export function elegir(lista, buscado, que) {
  if (/^\d+-[0-9a-f-]{36}$/i.test(buscado)) return lista.find((x) => x.uid === buscado) ?? { uid: buscado, name: buscado };
  const exactos = lista.filter((x) => normal(x.name) === normal(buscado));
  const parciales = exactos.length ? exactos : lista.filter((x) => normal(x.name).includes(normal(buscado)));
  if (parciales.length === 1) return parciales[0];
  if (!parciales.length) throw errorUso(`No hay ${que} "${buscado}" en tu Postman.`, [`Ver la lista: qach query import --postman`]);
  throw errorUso(`Hay ${parciales.length} ${PLURAL[que] ?? `${que}s`} que coinciden con "${buscado}":`, [...parciales.slice(0, 10).map((x) => `  ${x.name} · ${x.uid}`), 'Pasá el nombre completo o el uid.']);
}
