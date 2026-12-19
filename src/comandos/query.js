// qach query --list [texto] | <nombre> [valor…] [clave=valor…] [--env <ambiente>]
//            import <archivo|URL> [--as <nombre>] [--environment <archivo>] | import --postman [<colección>] [--postman-env <env>]
//            sync [<colección>] | add <colección> <nombre> "GET <url>" [--fields …] [--desc …] | fields <nombre> "<campos>"
// Consultas de solo lectura con nombre (GET o un comando marcado en la colección), desde ~/.config/qach/consultas/.
// Muestra el estado y los campos pedidos; tapa los valores del .env de la carpeta y los headers. Nunca muestra URL ni headers.
import path from 'node:path';
import { contextoRepo } from '../config.js';
import {
  rutaConsultas,
  listarColecciones,
  listarAmbientes,
  cargarConsultas,
  fichas,
  leerSecretos,
  parametros,
  sustituir,
  resumirJson,
  tapar,
  guardarColeccion,
  agregarEnv,
  agregarBloque,
  editarCampos,
  SENSIBLE,
} from '../consultas.js';
import { slug, desdePostman, desdeEntornoPostman, desdeOpenApi, formato, traerJson, clavePostman, postman, elegir } from '../importar.js';
import { ejecutarSync, paraSpawn } from '../util/proc.js';
import { tokenizarComando } from '../util/texto.js';
import { EXIT, errorUso, QachError } from '../salida.js';

const EJEMPLO = [
  'Para sumar un servicio: qach query import <Swagger o colección de Postman> · qach query import --postman · qach query add.',
  'O a mano, en ~/.config/qach/consultas/<servicio>.http (el formato de REST Client de VS Code):',
  '  ### usuario',
  '  # descripcion: Estado y cuentas de un usuario por documento',
  '  # campos: id, estado, cuentas[].tipo',
  '  GET {{$dotenv USUARIOS_HOST}}/usuarios/{{documento}}',
  '  Authorization: Bearer {{$dotenv USUARIOS_TOKEN}}',
  'Hosts y credenciales en ~/.config/qach/consultas/.env. Un comando de solo lectura va como "# comando: <cmd> {{documento}}", sin GET.',
];

const clave = (t) => slug(t).toUpperCase().replace(/-/g, '_');
const normal = (t) =>
  String(t ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

function cargar(ctx) {
  let config = {};
  try {
    config = contextoRepo(ctx.cwd).config;
  } catch {
    /* fuera de un repo con qach: todas las colecciones */
  }
  const nombres = config.consultas?.colecciones ?? [];
  return { nombres, config, consultas: cargarConsultas(ctx.env, nombres) };
}

function elegirAmbiente(ctx, config) {
  const amb = typeof ctx.flags.env === 'string' ? ctx.flags.env : (config.consultas?.ambiente ?? null);
  if (!amb) return null;
  const hay = listarAmbientes(ctx.env);
  if (!hay.includes(amb)) {
    throw errorUso(`No hay un ambiente "${amb}" en las consultas.`, [
      hay.length ? `Ambientes: ${hay.join(', ')}` : 'Se crean al importar un environment: qach query import --environment <archivo> o --postman-env <nombre>.',
    ]);
  }
  return amb;
}

const basicAuth = (v) => {
  const m = /^Basic\s+([^\s:]+):(.*)$/.exec(v);
  return m ? `Basic ${Buffer.from(`${m[1]}:${m[2]}`).toString('base64')}` : v;
};

async function http(c, url, headers, timeoutMs) {
  const control = new AbortController();
  const t = setTimeout(() => control.abort(), timeoutMs);
  const inicio = Date.now();
  try {
    const r = await fetch(url, { method: c.metodo, headers, signal: control.signal, redirect: 'follow' });
    const texto = c.metodo === 'HEAD' ? '' : await r.text();
    return { estado: r.status, ok: r.ok, texto, ms: Date.now() - inicio, tipo: r.headers.get('content-type') ?? '' };
  } catch (e) {
    const motivo = e.name === 'AbortError' ? `sin respuesta en ${Math.round(timeoutMs / 1000)} s` : (e.cause?.code ?? e.cause?.errors?.[0]?.code ?? e.cause?.message ?? e.code ?? 'error de red');
    throw new QachError(EXIT.FALLA, `✖ ${c.nombre}: ${motivo}.`, ['Revisá la VPN o el host en el .env de las consultas (qach no muestra la URL).']);
  } finally {
    clearTimeout(t);
  }
}

function listar(ctx, { nombres, config, consultas }, filtro) {
  const secretos = leerSecretos(ctx.env, elegirAmbiente(ctx, config));
  if (!consultas.length) {
    const hay = listarColecciones(ctx.env).length;
    return {
      codigo: EXIT.OK,
      lineas: [hay && nombres.length ? `Ninguna de las colecciones de este repo (${nombres.join(', ')}) tiene consultas.` : `No hay consultas en ${rutaConsultas(ctx.env)}.`, ...EJEMPLO],
    };
  }
  const f = normal(filtro);
  const coincide = (...t) => !f || t.some((x) => normal(x).includes(f));
  const elegidas = consultas.filter((c) => coincide(c.nombre, c.descripcion, c.coleccion) || coincide(c.ficha.servicio, c.ficha.descripcion));
  if (!elegidas.length) return { codigo: EXIT.OK, lineas: [`Ninguna consulta ni servicio coincide con "${filtro}". Ver todas: qach query --list`] };
  const amb = elegirAmbiente(ctx, config);
  const ambientes = listarAmbientes(ctx.env);
  const lineas = [
    `Consultas (${elegidas.length}${f ? ` de ${consultas.length}` : ''}, solo lectura)${amb ? ` · ambiente ${amb}` : ''}${ambientes.length && !amb ? ` · ambientes: ${ambientes.join(', ')} (con --env)` : ''}:`,
  ];
  let actual = null;
  for (const c of elegidas) {
    if (c.coleccion !== actual) {
      actual = c.coleccion;
      lineas.push(`[${c.coleccion}]${c.ficha.descripcion ? ` ${c.ficha.descripcion}` : ''}`);
    }
    lineas.push(`  ${c.nombre}${parametros(c, secretos).map((p) => ` <${p}>`).join('')} · ${c.descripcion || (c.comando ? 'comando' : c.metodo)}`);
  }
  lineas.push(`Uso: qach query <nombre> <valor…>${ambientes.length ? ' [--env <ambiente>]' : ''}`);
  return { codigo: EXIT.OK, lineas };
}

async function correr(ctx, { config, consultas }, nombre, resto) {
  const c = consultas.find((x) => x.nombre === nombre.toLowerCase());
  if (!c) throw errorUso(`No hay una consulta "${nombre}". Ver: qach query --list`);
  if (!c.comando && !['GET', 'HEAD'].includes(c.metodo)) throw errorUso(`"${c.nombre}" es un ${c.metodo}: qach query solo consulta (GET). Lo que cambia datos queda en tu herramienta.`);
  const amb = elegirAmbiente(ctx, config);
  const secretos = leerSecretos(ctx.env, amb);

  const params = parametros(c, secretos);
  const valores = { ...c.variablesArchivo };
  const sueltos = [];
  for (const a of resto) {
    const kv = /^([\w.-]+)=(.*)$/.exec(a);
    if (kv && params.includes(kv[1])) valores[kv[1]] = kv[2];
    else sueltos.push(a);
  }
  for (const p of params) if (valores[p] === undefined && sueltos.length) valores[p] = sueltos.shift();
  const faltan = new Set();
  const ambientes = listarAmbientes(ctx.env);
  const faltaron = () =>
    errorUso(`Faltan valores para ${c.nombre}: ${[...faltan].join(', ')}. Uso: qach query ${c.nombre}${params.map((p) => ` <${p}>`).join('')}`, [
      ...(!amb && ambientes.length ? [`¿Falta el ambiente? --env ${ambientes.join(' | ')}`] : []),
    ]);
  const timeoutMs = 20000;
  let salida;
  let encabezado;
  const enviados = [];

  if (c.comando) {
    const argv = tokenizarComando(c.comando).map((t) => sustituir(t, valores, secretos, ctx.env, faltan));
    if (faltan.size) throw faltaron();
    const s = paraSpawn(argv, { env: ctx.env });
    const inicio = Date.now();
    const r = ejecutarSync(s.cmd, s.args, { ...s.opciones, env: { ...ctx.env, ...secretos }, timeoutMs });
    encabezado = `${c.nombre} [${c.coleccion}] · comando · código ${r.codigo} · ${Date.now() - inicio} ms`;
    salida = { ok: r.codigo === 0, texto: r.codigo === 0 ? r.stdout : `${r.stdout}\n${r.stderr}` };
  } else {
    const url = sustituir(c.url, valores, secretos, ctx.env, faltan);
    const headers = Object.fromEntries(c.headers.map(([k, v]) => [k, sustituir(v, valores, secretos, ctx.env, faltan)]));
    if (faltan.size) throw faltaron();
    enviados.push(...Object.values(headers), ...Object.values(headers).flatMap((v) => v.split(/[\s:]+/)));
    for (const k of Object.keys(headers)) if (/^authorization$/i.test(k)) headers[k] = basicAuth(headers[k]);
    enviados.push(...Object.values(headers));
    const r = await http(c, url, headers, timeoutMs);
    encabezado = `${c.nombre} [${c.coleccion}]${amb ? ` · ${amb}` : ''} · HTTP ${r.estado} · ${r.ms} ms`;
    salida = r;
  }

  let cuerpo;
  try {
    cuerpo = resumirJson(JSON.parse(salida.texto), salida.ok ? c.campos : []);
  } catch {
    const lineas = salida.texto.split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean);
    cuerpo = lineas.length > 15 ? [...lineas.slice(0, 15).map((l) => l.slice(0, 200)), `… y ${lineas.length - 15} líneas más`] : lineas.map((l) => l.slice(0, 200));
  }
  const lineas = tapar([encabezado, ...cuerpo.map((l) => `  ${l}`)], [...Object.values(secretos), ...enviados]);
  return { codigo: salida.ok ? EXIT.OK : EXIT.FALLA, lineas, completo: true };
}

// --- import / sync ---

const rutaEnv = (ctx, nombre = '') => path.join(rutaConsultas(ctx.env), `${nombre}.env`);

function informarImport(ctx, r) {
  const nombre = r.coleccion.ficha.servicio;
  const g = guardarColeccion(ctx.env, nombre, r.coleccion);
  const e = agregarEnv(rutaEnv(ctx), r.env);
  const omitidos = Object.entries(r.omitidos).map(([m, n]) => `${n} ${m}`);
  const l = [
    `✔ ${r.titulo} → ${nombre}.http: ${g.nuevas + g.actualizadas} consultas (${g.nuevas} nuevas, ${g.actualizadas} actualizadas${g.quitadas ? `, ${g.quitadas} que ya no están` : ''}${g.manuales ? `, ${g.manuales} tuyas conservadas` : ''}).`,
  ];
  if (omitidos.length) l.push(`  Fuera, porque cambian datos: ${omitidos.join(', ')}.`);
  if (g.sinCampos) l.push(`  ${g.sinCampos} sin "# campos:" (no había un ejemplo de respuesta): qach query fields <nombre> "<campo, campo>".`);
  const guardadas = e.nuevas.length + e.completadas.length;
  if (guardadas) l.push(`  .env: ${guardadas} valores guardados (hosts y credenciales que estaban escritos; qach no los muestra).`);
  const faltan = e.vacias.filter((k) => !(r.sinHost && /_HOST$/.test(k)));
  if (faltan.length) l.push(`  Completá vos en ${rutaEnv(ctx)}: ${faltan.join(', ')}.`);
  if (e.conservadas.length) l.push(`  ${e.conservadas.length} claves del .env ya tenían valor y no se tocaron.`);
  if (r.scripts) l.push(`  ⚠ ${r.scripts} pedido(s) o carpeta(s) usan scripts de Postman, que qach no corre: si llenan un token, pegalo en el .env.`);
  if (r.sinTraducir.length) l.push(`  ⚠ Auth sin traducir: ${r.sinTraducir.join(' · ')}.`);
  const claveHost = r.env.find(([k]) => /_HOST$/.test(k))?.[0];
  if (r.sinHost && e.vacias.includes(claveHost)) l.push(`  ⚠ El Swagger no dice el host: completá ${claveHost} en el .env.`);
  l.push(`  Ver: qach query --list ${nombre}`);
  return l;
}

function informarAmbiente(ctx, e, nombre) {
  const r = agregarEnv(rutaEnv(ctx, nombre), e.pares);
  const l = [`✔ Environment "${e.titulo}" → ${nombre}.env: ${e.pares.length} variables (${r.nuevas.length + r.completadas.length} guardadas, ${r.conservadas.length} ya tenían valor).`];
  if (r.vacias.length) {
    l.push(
      `  Vacías (${r.vacias.length}; completalas vos si las usás): ${r.vacias.slice(0, 15).join(', ')}${r.vacias.length > 15 ? `, … ${r.vacias.length - 15} más` : ''}.`,
      '  Postman comparte solo el valor inicial: lo que tenés únicamente como valor actual llega vacío.',
    );
  }
  l.push(`  Usalo con: qach query <nombre> --env ${nombre}`);
  return l;
}

async function listarPostman(ctx, key) {
  const { workspaces = [] } = await postman(ctx.env, key, '/workspaces');
  const l = ['Tu Postman (solo nombres):'];
  for (const w of workspaces.slice(0, 20)) {
    const { workspace = {} } = await postman(ctx.env, key, `/workspaces/${w.id}`);
    l.push(`[${w.name}]`);
    for (const c of workspace.collections ?? []) l.push(`  colección: ${c.name}`);
    for (const e of workspace.environments ?? []) l.push(`  environment: ${e.name}`);
  }
  if (workspaces.length > 20) l.push(`… y ${workspaces.length - 20} workspaces más.`);
  l.push('Importar: qach query import --postman "<colección>" [--postman-env "<environment>"]');
  return { codigo: EXIT.OK, lineas: l };
}

async function importar(ctx, [fuente]) {
  const comoNombre = typeof ctx.flags.as === 'string' ? slug(ctx.flags.as) : null;
  const lineas = [];
  if (ctx.flags.postman !== undefined || ctx.flags['postman-env'] !== undefined) {
    const key = clavePostman(ctx.env, leerSecretos(ctx.env));
    const col = typeof ctx.flags.postman === 'string' ? ctx.flags.postman : null;
    const amb = typeof ctx.flags['postman-env'] === 'string' ? ctx.flags['postman-env'] : null;
    if (!col && !amb) return listarPostman(ctx, key);
    if (col) {
      const elegida = elegir((await postman(ctx.env, key, '/collections')).collections ?? [], col, 'colección');
      const { collection } = await postman(ctx.env, key, `/collections/${elegida.uid}`);
      lineas.push(...informarImport(ctx, desdePostman(collection, { nombre: comoNombre, origen: `postman ${elegida.uid}` })));
    }
    if (amb) {
      const elegido = elegir((await postman(ctx.env, key, '/environments')).environments ?? [], amb, 'environment');
      const { environment } = await postman(ctx.env, key, `/environments/${elegido.uid}`);
      const e = desdeEntornoPostman(environment);
      lineas.push(...informarAmbiente(ctx, e, !col && comoNombre ? comoNombre : e.nombre));
    }
    return { codigo: EXIT.OK, lineas };
  }
  if (!fuente) {
    throw errorUso('Uso: qach query import <archivo o URL> [--as <nombre>] [--environment <archivo>]', [
      'Postman en la nube: qach query import --postman [<colección>] [--postman-env <environment>]',
      'Swagger u OpenAPI en JSON: qach query import https://<servicio>/v3/api-docs --as <nombre>',
    ]);
  }
  const { json, base, ruta } = await traerJson(fuente, ctx.env);
  const tipo = formato(json);
  if (tipo === 'postman-env') {
    const e = desdeEntornoPostman(json);
    return { codigo: EXIT.OK, lineas: informarAmbiente(ctx, e, comoNombre ?? e.nombre) };
  }
  if (tipo === 'postman' || tipo === 'postman-api') {
    lineas.push(...informarImport(ctx, desdePostman(tipo === 'postman' ? json : json.collection, { nombre: comoNombre, origen: `postman-archivo ${ruta}` })));
  } else if (tipo === 'openapi') {
    lineas.push(...informarImport(ctx, desdeOpenApi(json, { nombre: comoNombre, origen: `openapi ${base ?? ruta}`, base })));
  } else {
    throw errorUso('No reconozco el formato.', ['qach importa colecciones y environments de Postman (v2.x) y Swagger u OpenAPI en JSON.']);
  }
  if (typeof ctx.flags.environment === 'string') {
    const { json: ej } = await traerJson(ctx.flags.environment, ctx.env);
    if (formato(ej) !== 'postman-env') throw errorUso(`${ctx.flags.environment} no es un environment de Postman.`);
    const e = desdeEntornoPostman(ej);
    lineas.push(...informarAmbiente(ctx, e, e.nombre));
  }
  return { codigo: EXIT.OK, lineas };
}

async function sincronizar(ctx, [nombre]) {
  const todas = fichas(ctx.env);
  const cols = todas.filter((f) => f.origen && f.origen !== 'manual' && (!nombre || f.coleccion === nombre));
  if (nombre && !cols.length) {
    throw errorUso(todas.some((f) => f.coleccion === nombre) ? `"${nombre}" se armó a mano: no tiene de dónde sincronizar.` : `No hay una colección "${nombre}". Ver: qach query --list`);
  }
  if (!cols.length) return { codigo: EXIT.OK, lineas: ['No hay colecciones importadas para sincronizar.'] };
  const lineas = [];
  let codigo = EXIT.OK;
  for (const f of cols) {
    const [tipo, ...resto] = f.origen.split(' ');
    const donde = resto.join(' ');
    try {
      let r;
      if (tipo === 'postman') {
        const { collection } = await postman(ctx.env, clavePostman(ctx.env, leerSecretos(ctx.env)), `/collections/${donde}`);
        r = desdePostman(collection, { nombre: f.coleccion, origen: f.origen });
      } else if (tipo === 'postman-archivo') {
        const { json } = await traerJson(donde, ctx.env);
        r = desdePostman(json.collection ?? json, { nombre: f.coleccion, origen: f.origen });
      } else if (tipo === 'openapi') {
        const { json, base } = await traerJson(donde, ctx.env);
        r = desdeOpenApi(json, { nombre: f.coleccion, origen: f.origen, base });
      } else {
        lineas.push(`· ${f.coleccion}: origen "${tipo}" desconocido, sin cambios.`);
        continue;
      }
      lineas.push(...informarImport(ctx, r));
    } catch (e) {
      codigo = EXIT.FALLA;
      lineas.push(`✖ ${f.coleccion}: ${e.message.replace(/^✖\s*/, '')}`);
    }
  }
  return { codigo, lineas };
}

// --- add / fields ---

function agregar(ctx, [coleccion, nombre, pedido]) {
  const uso = 'Uso: qach query add <colección> <nombre> "GET https://host/ruta/{id}" [--fields "a, b"] [--desc "…"] [--header "Clave: valor"]';
  if (!coleccion || !nombre || !pedido) throw errorUso(uso);
  const col = slug(coleccion);
  const n = slug(nombre);
  const m = /^(?:([A-Za-z]+)\s+)?(\S+)$/.exec(pedido.trim());
  if (!m) throw errorUso(uso);
  const metodo = (m[1] ?? 'GET').toUpperCase();
  if (!['GET', 'HEAD'].includes(metodo)) throw errorUso(`qach query solo consulta: un ${metodo} cambia datos y queda en tu herramienta.`);
  const existente = cargarConsultas(ctx.env).find((c) => c.nombre === n);
  if (existente) throw errorUso(`Ya hay una consulta "${n}" en ${existente.coleccion}. Elegí otro nombre.`);
  const prefijo = clave(col);
  const credencial = (k, v) => SENSIBLE.test(k) && v && !/\{\{[^{}]+\}\}/.test(v);
  const rechazar = () =>
    errorUso('No escribo credenciales en la colección.', [
      `Guardala vos en ${rutaEnv(ctx)} (por ejemplo ${prefijo}_TOKEN=…) y pasá la referencia: --header "Authorization: Bearer {{$dotenv ${prefijo}_TOKEN}}".`,
    ]);

  let url = m[2].replace(/\{(\w[\w.-]*)\}/g, '{{$1}}').replace(/\/:([A-Za-z_][\w-]*)/g, '/{{$1}}');
  const [, qs = ''] = url.split(/\?(.*)/s);
  if (qs.split('&').some((p) => credencial(...p.split(/=(.*)/s)))) throw rechazar();
  const lineas = [];
  const origen = /^(https?:\/\/[^/{}]+)/i.exec(url)?.[1];
  if (origen) {
    const secretos = leerSecretos(ctx.env);
    let k = Object.entries(secretos).find(([, v]) => v === origen)?.[0];
    if (!k) {
      k = `${prefijo}_HOST`;
      for (let i = 2; secretos[k] && secretos[k] !== origen; i++) k = `${prefijo}_HOST_${i}`;
      agregarEnv(rutaEnv(ctx), [[k, origen]]);
      lineas.push(`  Host guardado en el .env como ${k} (qach no lo muestra).`);
    }
    url = `{{$dotenv ${k}}}${url.slice(origen.length)}`;
  }
  const headers = [];
  if (typeof ctx.flags.header === 'string') {
    const h = /^([\w-]+)\s*:\s*(.*)$/.exec(ctx.flags.header);
    if (!h) throw errorUso('--header va como "Clave: valor".');
    if (credencial(h[1], h[2])) throw rechazar();
    headers.push([h[1], h[2]]);
  }
  const nueva = !listarColecciones(ctx.env).some((c) => c.nombre === col);
  const campos = typeof ctx.flags.fields === 'string' ? ctx.flags.fields.split(',').map((x) => x.trim()).filter(Boolean) : [];
  const c = { nombre: n, descripcion: typeof ctx.flags.desc === 'string' ? ctx.flags.desc : '', campos, metodo, url, headers, fuente: null };
  agregarBloque(ctx.env, col, c, {
    servicio: col,
    descripcion: typeof ctx.flags.about === 'string' ? ctx.flags.about : '',
    origen: 'manual',
    docs: typeof ctx.flags.docs === 'string' ? ctx.flags.docs : null,
  });
  const params = [...new Set([...url.matchAll(/\{\{\s*([^{}$\s]+)\s*\}\}/g)].map((x) => x[1]))];
  return {
    codigo: EXIT.OK,
    lineas: [
      `✔ ${n} sumada a ${col}.http${nueva ? ' (servicio nuevo)' : ''}.${params.length ? ` Parámetros: ${params.map((p) => `<${p}>`).join(' ')}.` : ''}`,
      ...lineas,
      ...(campos.length ? [] : ['  Sin "# campos:": la primera respuesta se resume entera. Después: qach query fields ' + n + ' "<campo, campo>".']),
      `  Probala: qach query ${n}${params.map((p) => ` <${p}>`).join('')}`,
    ],
  };
}

function campos(ctx, [nombre, lista]) {
  if (!nombre || !lista) throw errorUso('Uso: qach query fields <nombre> "<campo, campo[].sub, …>"');
  const c = cargarConsultas(ctx.env).find((x) => x.nombre === nombre.toLowerCase());
  if (!c) throw errorUso(`No hay una consulta "${nombre}". Ver: qach query --list`);
  const nuevos = lista.split(',').map((x) => x.trim()).filter(Boolean);
  if (!nuevos.length) throw errorUso('Pasá al menos un campo.');
  editarCampos(c, nuevos);
  return { codigo: EXIT.OK, lineas: [`✔ ${c.nombre} [${c.coleccion}]: # campos: ${nuevos.join(', ')}.`] };
}

export default async function query(ctx) {
  const [primero, ...resto] = ctx.args;
  if (primero === 'import') return importar(ctx, resto);
  if (primero === 'sync') return sincronizar(ctx, resto);
  if (primero === 'add') return agregar(ctx, resto);
  if (primero === 'fields') return campos(ctx, resto);
  const datos = cargar(ctx);
  if (ctx.flags.list || !primero) return listar(ctx, datos, ctx.args.join(' '));
  return correr(ctx, datos, primero, resto);
}
