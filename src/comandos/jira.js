// qach jira <KEY>                 → asocia el issue al lote (una vez), apila sus corridas y regenera el texto
// qach jira <KEY> --merge <archivo|->  → fusiona con la descripción actual del issue (stdin con -)
// qach jira <KEY> --creator <accountId>  → ¿se puede editar? Solo lo que creó el usuario (0 editable · 1 ajeno)
// qach jira <KEY> --comment    → la evidencia como comentario, para los issues ajenos
// qach jira <KEY> --applied      → marca que la evidencia ya quedó en Jira
// qach jira <KEY> --show | --copy
import path from 'node:path';
import { contextoRepo } from '../config.js';
import { loteActual, corridasDeLote, rutaCorrida, conLock, leerLote, guardarLote } from '../lote.js';
import { apilarResumen, regenerarTexto, leerDatos, rutaDatos, rutaTexto, generarAllureIssue, veredictosDe } from '../jira/apilar.js';
import { renderizar } from '../jira/render.js';
import { fusionar } from '../jira/fusionar.js';
import { leerJson, escribirJson, escribirTexto, leerTexto, existe, rel } from '../util/fs.js';
import { rama } from '../util/git.js';
import { ejecutarSync } from '../util/proc.js';
import { fechaCorta, horaCorta } from '../util/texto.js';
import { EXIT, errorPreguntar, errorUso } from '../salida.js';

const rutaPermisos = (repo) => path.join(repo.rutas.jira, 'permisos.json');

// Solo se edita lo que creó el usuario, a mano o con qach (el MCP usa su cuenta). Lo ajeno, como la historia
// funcional que escribió producto, solo recibe comentarios. Ninguna tool filtra por issue: lo decide el CLI.
function permiso(repo, key, ctx) {
  const creador = typeof ctx.flags.creator === 'string' ? ctx.flags.creator.trim() : '';
  if (!creador) throw errorUso(`Uso: qach jira ${key} --creator <accountId del creador> (campo creator de getJiraIssue)`);
  const cuenta = repo.config.jira.cuenta;
  if (!cuenta) throw errorPreguntar(['¿Cuál es tu accountId de Jira? Con MCP sale de atlassianUserInfo → qach config set jira.cuenta <accountId>']);
  const editable = creador === cuenta;
  const permisos = leerJson(rutaPermisos(repo), {});
  permisos[key] = { creador, editable, fecha: ctx.ahora().toISOString() };
  escribirJson(rutaPermisos(repo), permisos);
  if (editable) return { codigo: EXIT.OK, lineas: [`Editable: ${key} lo creaste vos. Se edita solo con el sí del usuario sobre el texto exacto.`] };
  return {
    codigo: EXIT.FALLA,
    lineas: [
      `Ajeno: ${key} lo creó otra persona → no se edita (ni descripción ni campos). Solo comentarios, con el sí del usuario.`,
      `Evidencia: qach jira ${key} --comment → sí → addCommentToJiraIssue → qach jira ${key} --applied`,
    ],
  };
}

function copiarPortapapeles(texto) {
  const opciones = process.platform === 'darwin' ? [['pbcopy', []]] : process.platform === 'win32' ? [['clip', []]] : [['wl-copy', []], ['xclip', ['-selection', 'clipboard']]];
  for (const [cmd, args] of opciones) if (ejecutarSync(cmd, args, { input: texto }).codigo === 0) return true;
  return false;
}

function titulosPendientes(repo, datos) {
  const titulos = leerJson(repo.rutas.titulos, {});
  const originales = new Set();
  for (const f of Object.values(datos.features)) {
    originales.add(f.nombre);
    for (const c of f.casos) originales.add(c.escenario);
  }
  return [...originales].filter((o) => !(o in titulos));
}

export default async function jira(ctx) {
  const repo = contextoRepo(ctx.cwd);
  const patron = new RegExp(repo.config.jira.patronKey);
  let key = ctx.args[0];
  if (!key) {
    const sugerida = patron.exec(rama(repo.raiz))?.[0];
    throw errorPreguntar([`¿A qué issue va la evidencia? ${sugerida ? `(sugerido por la rama: ${sugerida})` : ''} → qach jira <KEY>`.trim()]);
  }
  key = key.toUpperCase();
  if (!new RegExp(`^${repo.config.jira.patronKey}$`).test(key)) throw errorUso(`"${key}" no parece una key de Jira (patrón ${repo.config.jira.patronKey}).`);

  if (ctx.flags.creator !== undefined) return permiso(repo, key, ctx);

  if (ctx.flags.applied) {
    const datos = leerDatos(repo, key);
    datos.ultimaAplicacion = ctx.ahora().toISOString();
    escribirJson(rutaDatos(repo, key), datos);
    return { codigo: EXIT.OK, lineas: [`Marcado: la evidencia de ${key} quedó en Jira.`] };
  }

  // Asociar el issue al lote actual (se confirma una vez por lote) y apilar sus corridas terminadas
  const lote = loteActual(repo);
  const avisos = [];
  if (lote) {
    conLock(repo.rutas.runs, () => {
      const l = leerLote(repo, lote.id);
      if (l.jira && l.jira !== key) avisos.push(`El lote ${l.id} estaba asociado a ${l.jira}; ahora va a ${key}.`);
      l.jira = key;
      guardarLote(repo, l);
    });
    for (const r of corridasDeLote(repo, lote.id)) {
      if (!['ok', 'falla'].includes(r.estado)) continue;
      const resumen = leerJson(path.join(rutaCorrida(repo, lote.id, r.id), 'resumen.json'));
      if (resumen) apilarResumen(repo, key, resumen);
    }
  }
  const { datos, texto } = regenerarTexto(repo, key);
  if (!Object.keys(datos.features).length) {
    return { codigo: EXIT.FALLA, lineas: [...avisos, `Todavía no hay corridas terminadas para ${key}. Al terminar cada corrida del lote, el texto se regenera solo.`] };
  }
  if (lote?.estado === 'terminado' && !existe(path.join(repo.rutas.jira, `${key}_allure.html`))) generarAllureIssue(repo, key);

  if (ctx.flags.merge) {
    const p = leerJson(rutaPermisos(repo), {})[key];
    if (!p) throw errorPreguntar([`¿Quién creó ${key}? Antes de editar su descripción: getJiraIssue (campo creator) → qach jira ${key} --creator <accountId>`]);
    if (!p.editable) throw errorUso(`${key} lo creó otra persona: su descripción no se edita. La evidencia va como comentario: qach jira ${key} --comment`);
    const existente = ctx.flags.merge === '-' || ctx.flags.merge === true ? await ctx.stdin() : leerTexto(path.resolve(ctx.cwd, ctx.flags.merge), null);
    if (existente == null) throw errorUso(`No pude leer ${ctx.flags.merge}.`);
    const titulos = leerJson(repo.rutas.titulos, {});
    const render = renderizar(datos, { titulos, ambiente: repo.config.jira.ambiente, veredictos: veredictosDe(repo, datos) });
    const desde = datos.ultimaAplicacion ? Date.parse(datos.ultimaAplicacion) : 0;
    const actualizadas = Object.values(datos.features)
      .filter((f) => Date.parse(f.fecha) > desde)
      .map((f) => f.ruta);
    const titulosPrevios = Object.fromEntries(
      Object.values(datos.features).map((f) => [f.ruta, [...(f.titulos ?? []), f.tituloRenderizado, `${f.nombre}${f.keyFeature ? ` (${f.keyFeature})` : ''}`, f.nombre].filter(Boolean)]),
    );
    const r = fusionar(existente, render, { titulosPrevios, actualizadas });
    const destino = path.join(repo.rutas.jira, `${key}.fusionado.md`);
    escribirTexto(destino, r.texto);
    return {
      codigo: EXIT.OK,
      completo: true,
      lineas: [
        `Fusión para ${key}: ${r.reemplazadas.length} reemplazadas · ${r.agregadas.length} agregadas · ${r.conservadas.length} sin tocar · el resto del texto queda igual.`,
        `Guardado en ${rel(repo.raiz, destino)}. Mostralo y pedí el sí antes de editar el issue; después: qach jira ${key} --applied`,
        '---',
        ...r.texto.trimEnd().split('\n'),
      ],
    };
  }

  if (ctx.flags.comment) {
    // Solo lo corrido desde la última vez que se aplicó (o todo, la primera): los comentarios se suman, no se reemplazan.
    const desde = datos.ultimaAplicacion ? Date.parse(datos.ultimaAplicacion) : 0;
    const nuevas = Object.keys(datos.features).filter((r) => Date.parse(datos.features[r].fecha) > desde);
    const rutas = new Set(nuevas.length ? nuevas : Object.keys(datos.features));
    const parcial = { ...datos, orden: datos.orden.filter((r) => rutas.has(r)), features: Object.fromEntries(Object.entries(datos.features).filter(([r]) => rutas.has(r))) };
    const ahora = ctx.ahora();
    const cuerpo = renderizar(parcial, { titulos: leerJson(repo.rutas.titulos, {}), ambiente: repo.config.jira.ambiente, veredictos: veredictosDe(repo, parcial) }).texto;
    const comentario = `**Evidencia de ejecución** · ${fechaCorta(ahora)} ${horaCorta(ahora)}\n\n${cuerpo}`;
    const destino = path.join(repo.rutas.jira, `${key}.comentario.md`);
    escribirTexto(destino, comentario);
    const lineas = [
      `Comentario para ${key}: ${rutas.size} features${nuevas.length && desde ? ' (los corridos desde la última vez)' : ''} · ${rel(repo.raiz, destino)}`,
      `Mostralo y pedí el sí; después addCommentToJiraIssue y qach jira ${key} --applied`,
    ];
    if (ctx.flags.copy) lineas.push(copiarPortapapeles(comentario) ? 'Copiado al portapapeles: pegalo como comentario del issue.' : 'No pude copiar al portapapeles.');
    return { codigo: EXIT.OK, completo: true, lineas: [...lineas, '---', ...comentario.trimEnd().split('\n')] };
  }

  const pendientes = titulosPendientes(repo, datos);
  const lineas = [
    ...avisos,
    `Texto de ${key}: ${Object.keys(datos.features).length} features · ${rel(repo.raiz, rutaTexto(repo, key))}`,
    `Adjuntar a mano: ${existe(path.join(repo.rutas.jira, `${key}_allure.html`)) ? rel(repo.raiz, path.join(repo.rutas.jira, `${key}_allure.html`)) : `${key}_allure.html (se genera al terminar el lote si el repo tiene Allure)`}`,
  ];
  if (pendientes.length) lineas.push(`Títulos sin traducir: ${pendientes.length} → qach titles pending ${key}`);
  if (ctx.flags.copy) lineas.push(copiarPortapapeles(texto) ? 'Copiado al portapapeles.' : 'No pude copiar al portapapeles: usá --show.');
  if (ctx.flags.show) return { codigo: EXIT.OK, completo: true, lineas: [...lineas, '---', ...texto.trimEnd().split('\n')] };
  lineas.push(
    `Con MCP: getJiraIssue → qach jira ${key} --creator <creator>. Editable: --merge - (stdin) → sí → editJiraIssue → --applied. Ajeno: --comment → sí → addCommentToJiraIssue → --applied.`,
    'Sin MCP: --copy o --show; si el issue no lo creó el usuario, --comment --copy.',
  );
  return { codigo: EXIT.OK, lineas };
}
