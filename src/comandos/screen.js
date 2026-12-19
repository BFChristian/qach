// qach screen <pantalla.xml> [--page <page object>]
// Compara el XML de Appium Inspector con los selectores de un page o screen object, sin que el XML pase por el modelo.
// Sin --page: lista los page objects del repo que más selectores comparten con la pantalla.
import fs from 'node:fs';
import path from 'node:path';
import { contextoRepo } from '../config.js';
import { parsearPantalla, selectoresDe, compararPantalla, coincidencias } from '../pantalla.js';
import { archivosDe } from '../mapa.js';
import { leerTexto, existe, rel } from '../util/fs.js';
import { EXIT, errorUso } from '../salida.js';

const EXT = /\.(m|c)?[tj]sx?$/;
const MAX = 12;

function resolver(repo, cwd, ruta) {
  for (const base of [cwd, repo.raiz]) {
    const p = path.resolve(base, ruta);
    if (existe(p)) return fs.realpathSync(p);
  }
  return null;
}

const lista = (items, fmt) => [...items.slice(0, MAX).map(fmt), ...(items.length > MAX ? [`    … y ${items.length - MAX} más`] : [])];

export default async function screen(ctx) {
  const repo = contextoRepo(ctx.cwd);
  const [archivo] = ctx.args;
  if (!archivo) throw errorUso('Uso: qach screen <pantalla.xml> [--page <page object>]   (el XML se exporta desde Appium Inspector)');
  const rutaXml = resolver(repo, ctx.cwd, archivo);
  if (!rutaXml) throw errorUso(`No encuentro ${archivo}.`);
  const pantalla = parsearPantalla(leerTexto(rutaXml, ''));
  if (!pantalla.elementos.length) throw errorUso(`${archivo} no parece un XML de pantalla de Appium (no tiene elementos).`);

  if (typeof ctx.flags.page !== 'string') {
    const candidatos = archivosDe(repo.raiz, repo.config.rutas.pageObjects, (f) => EXT.test(f))
      .map((r) => {
        const sels = selectoresDe(leerTexto(path.join(repo.raiz, r), '')).filter((s) => !s.dinamico && !s.sinComparar);
        return { r, total: sels.length, ok: sels.filter((s) => coincidencias(s, pantalla.elementos).length).length };
      })
      .filter((c) => c.ok)
      .sort((a, b) => b.ok - a.ok || a.total - b.total)
      .slice(0, 3);
    return {
      codigo: EXIT.OK,
      lineas: [
        `Pantalla ${path.basename(rutaXml)} (${pantalla.plataforma}): ${pantalla.elementos.length} elementos.`,
        ...(candidatos.length ? ['Page objects que más coinciden:', ...candidatos.map((c) => `  ${c.r}: ${c.ok} de ${c.total} selectores`)] : ['Ningún page object del repo tiene selectores de esta pantalla (puede ser una pantalla nueva).']),
        `Comparar: qach screen ${archivo} --page <ruta>`,
      ],
    };
  }

  const rutaPo = resolver(repo, ctx.cwd, ctx.flags.page);
  if (!rutaPo) throw errorUso(`No encuentro el page object ${ctx.flags.page}.`);
  const selectores = selectoresDe(leerTexto(rutaPo, ''));
  const r = compararPantalla(pantalla, selectores);
  const lineas = [
    `Pantalla ${path.basename(rutaXml)} (${pantalla.plataforma}, ${pantalla.elementos.length} elementos) contra ${rel(repo.raiz, rutaPo)} (${selectores.length} selectores):`,
    `✔ Siguen: ${r.siguen.length}${r.siguen.length ? ` (${r.siguen.slice(0, 6).map((s) => s.texto).join(' · ')}${r.siguen.length > 6 ? ' …' : ''})` : ''}`,
  ];
  if (r.faltan.length) lineas.push(`✖ No están en la pantalla (${r.faltan.length}):`, ...lista(r.faltan, (s) => `  línea ${s.linea}: ${s.texto}`));
  if (r.nuevos.length) lineas.push(`+ En la pantalla y sin selector (${r.nuevos.length}):`, ...lista(r.nuevos, (n) => `  ${n.tipo} · ${n.clave}${n.sugerido ? ` → ${n.sugerido}` : ''}`));
  if (r.dinamicos.length) lineas.push(`? Sin comparar (${r.dinamicos.length}, armados en tiempo de ejecución): ${r.dinamicos.slice(0, 4).map((s) => `línea ${s.linea}`).join(', ')}${r.dinamicos.length > 4 ? ' …' : ''}`);
  if (r.otraPlataforma.length) lineas.push(`· De la otra plataforma, sin comparar: ${r.otraPlataforma.length}`);
  if (!r.faltan.length && !r.nuevos.length) lineas.push('El page object está al día con la pantalla.');
  else lineas.push('Los selectores sugeridos son un punto de partida: el estilo lo marcan el page object y las normas (accessibility id antes que XPath o textos).');
  return { codigo: EXIT.OK, lineas, completo: true };
}
