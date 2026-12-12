// qach jira <KEY>                 → asocia el issue al lote (una vez), apila sus corridas y regenera el texto
// qach jira <KEY> --fusionar <archivo|->  → fusiona con la descripción actual del issue (stdin con -)
// qach jira <KEY> --aplicado      → marca que la descripción ya se actualizó en Jira
// qach jira <KEY> --mostrar | --copiar
import path from 'node:path';
import { contextoRepo } from '../config.js';
import { loteActual, corridasDeLote, rutaCorrida, conLock, leerLote, guardarLote } from '../lote.js';
import { apilarResumen, regenerarTexto, leerDatos, rutaDatos, rutaTexto, generarAllureIssue } from '../jira/apilar.js';
import { renderizar } from '../jira/render.js';
import { fusionar } from '../jira/fusionar.js';
import { leerJson, escribirJson, escribirTexto, leerTexto, existe } from '../util/fs.js';
import { rama } from '../util/git.js';
import { ejecutarSync } from '../util/proc.js';
import { EXIT, errorPreguntar, errorUso } from '../salida.js';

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

  if (ctx.flags.aplicado) {
    const datos = leerDatos(repo, key);
    datos.ultimaAplicacion = ctx.ahora().toISOString();
    escribirJson(rutaDatos(repo, key), datos);
    return { codigo: EXIT.OK, lineas: [`Marcado: la descripción de ${key} quedó actualizada en Jira.`] };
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

  if (ctx.flags.fusionar) {
    const existente = ctx.flags.fusionar === '-' || ctx.flags.fusionar === true ? await ctx.stdin() : leerTexto(path.resolve(ctx.cwd, ctx.flags.fusionar), null);
    if (existente == null) throw errorUso(`No pude leer ${ctx.flags.fusionar}.`);
    const titulos = leerJson(repo.rutas.titulos, {});
    const render = renderizar(datos, { titulos, ambiente: repo.config.jira.ambiente });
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
        `Guardado en ${path.relative(repo.raiz, destino)}. Mostralo y pedí el sí antes de editar el issue; después: qach jira ${key} --aplicado`,
        '---',
        ...r.texto.trimEnd().split('\n'),
      ],
    };
  }

  const pendientes = titulosPendientes(repo, datos);
  const lineas = [
    ...avisos,
    `Texto de ${key}: ${Object.keys(datos.features).length} features · ${path.relative(repo.raiz, rutaTexto(repo, key))}`,
    `Adjuntar a mano: ${existe(path.join(repo.rutas.jira, `${key}_allure.html`)) ? path.relative(repo.raiz, path.join(repo.rutas.jira, `${key}_allure.html`)) : `${key}_allure.html (se genera al terminar el lote si el repo tiene Allure)`}`,
  ];
  if (pendientes.length) lineas.push(`Títulos sin traducir: ${pendientes.length} → qach titulos pendientes ${key}`);
  if (ctx.flags.copiar) lineas.push(copiarPortapapeles(texto) ? 'Copiado al portapapeles.' : 'No pude copiar al portapapeles: usá --mostrar.');
  if (ctx.flags.mostrar) return { codigo: EXIT.OK, completo: true, lineas: [...lineas, '---', ...texto.trimEnd().split('\n')] };
  lineas.push('Con MCP: getJiraIssue → qach jira KEY --fusionar - (stdin) → sí del usuario → editJiraIssue → --aplicado. Sin MCP: --copiar o --mostrar.');
  return { codigo: EXIT.OK, lineas };
}
