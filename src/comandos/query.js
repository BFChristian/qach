// qach query --list | <nombre> [valor…] [clave=valor…]
// Consultas de solo lectura con nombre (GET o un comando marcado en la colección), desde ~/.config/qach/consultas/.
// Muestra el estado y los campos pedidos; tapa los valores del .env de la carpeta y los headers. Nunca muestra URL ni headers.
import { contextoRepo } from '../config.js';
import { rutaConsultas, listarColecciones, cargarConsultas, leerSecretos, parametros, sustituir, resumirJson, tapar } from '../consultas.js';
import { ejecutarSync, paraSpawn } from '../util/proc.js';
import { tokenizarComando } from '../util/texto.js';
import { EXIT, errorUso, QachError } from '../salida.js';

const EJEMPLO = [
  'Formato (el de REST Client de VS Code), en ~/.config/qach/consultas/<colección>.http:',
  '  ### usuario',
  '  # descripcion: Estado y cuentas de un usuario por documento',
  '  # campos: id, estado, cuentas[].tipo',
  '  GET {{$dotenv USUARIOS_HOST}}/usuarios/{{documento}}',
  '  Authorization: Bearer {{$dotenv USUARIOS_TOKEN}}',
  'Hosts y credenciales en ~/.config/qach/consultas/.env. Un comando de solo lectura va como "# comando: <cmd> {{documento}}", sin GET.',
];

function cargar(ctx) {
  let nombres = [];
  try {
    nombres = contextoRepo(ctx.cwd).config.consultas?.colecciones ?? [];
  } catch {
    /* fuera de un repo con qach: todas las colecciones */
  }
  return { nombres, consultas: cargarConsultas(ctx.env, nombres) };
}

async function http(c, url, headers, timeoutMs) {
  const control = new AbortController();
  const t = setTimeout(() => control.abort(), timeoutMs);
  const inicio = Date.now();
  try {
    const r = await fetch(url, { method: c.metodo, headers, signal: control.signal, redirect: 'follow' });
    const texto = c.metodo === 'HEAD' ? '' : await r.text();
    return { estado: r.status, ok: r.ok, texto, ms: Date.now() - inicio, tipo: r.headers.get('content-type') ?? '' };
  } catch (e) {
    const motivo = e.name === 'AbortError' ? `sin respuesta en ${Math.round(timeoutMs / 1000)} s` : e.cause?.code ?? e.cause?.errors?.[0]?.code ?? e.cause?.message ?? e.code ?? 'error de red';
    throw new QachError(EXIT.FALLA, `✖ ${c.nombre}: ${motivo}.`, ['Revisá la VPN o el host en el .env de las consultas (qach no muestra la URL).']);
  } finally {
    clearTimeout(t);
  }
}

export default async function query(ctx) {
  const { nombres, consultas } = cargar(ctx);
  const secretos = leerSecretos(ctx.env);
  const [nombre, ...resto] = ctx.args;

  if (ctx.flags.list || !nombre) {
    if (!consultas.length) {
      const hay = listarColecciones(ctx.env).length;
      return {
        codigo: EXIT.OK,
        lineas: [hay && nombres.length ? `Ninguna de las colecciones de este repo (${nombres.join(', ')}) tiene consultas.` : `No hay consultas en ${rutaConsultas(ctx.env)}.`, ...EJEMPLO],
      };
    }
    return {
      codigo: EXIT.OK,
      lineas: [
        `Consultas (${consultas.length}, solo lectura):`,
        ...consultas.map((c) => `  ${c.nombre}${parametros(c, secretos).map((p) => ` <${p}>`).join('')} · ${c.descripcion || (c.comando ? 'comando' : c.metodo)} [${c.coleccion}]`),
        'Uso: qach query <nombre> <valor…>',
      ],
    };
  }

  const c = consultas.find((x) => x.nombre === nombre.toLowerCase());
  if (!c) throw errorUso(`No hay una consulta "${nombre}". Ver: qach query --list`);
  if (!c.comando && !['GET', 'HEAD'].includes(c.metodo)) throw errorUso(`"${c.nombre}" es un ${c.metodo}: qach query solo consulta (GET). Lo que cambia datos queda en tu herramienta.`);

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
  const timeoutMs = 20000;
  let salida;
  let encabezado;
  const enviados = [];

  if (c.comando) {
    const argv = tokenizarComando(c.comando).map((t) => sustituir(t, valores, secretos, ctx.env, faltan));
    if (faltan.size) throw errorUso(`Faltan valores para ${c.nombre}: ${[...faltan].join(', ')}. Uso: qach query ${c.nombre}${params.map((p) => ` <${p}>`).join('')}`);
    const s = paraSpawn(argv, { env: ctx.env });
    const inicio = Date.now();
    const r = ejecutarSync(s.cmd, s.args, { ...s.opciones, env: { ...ctx.env, ...secretos }, timeoutMs });
    encabezado = `${c.nombre} [${c.coleccion}] · comando · código ${r.codigo} · ${Date.now() - inicio} ms`;
    salida = { ok: r.codigo === 0, texto: r.codigo === 0 ? r.stdout : `${r.stdout}\n${r.stderr}` };
  } else {
    const url = sustituir(c.url, valores, secretos, ctx.env, faltan);
    const headers = Object.fromEntries(c.headers.map(([k, v]) => [k, sustituir(v, valores, secretos, ctx.env, faltan)]));
    if (faltan.size) throw errorUso(`Faltan valores para ${c.nombre}: ${[...faltan].join(', ')}. Uso: qach query ${c.nombre}${params.map((p) => ` <${p}>`).join('')}`);
    enviados.push(...Object.values(headers), ...Object.values(headers).flatMap((v) => v.split(/\s+/)));
    const r = await http(c, url, headers, timeoutMs);
    encabezado = `${c.nombre} [${c.coleccion}] · HTTP ${r.estado} · ${r.ms} ms`;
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

