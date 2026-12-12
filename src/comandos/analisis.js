// qach analisis guardar <KEY> (stdin) | mostrar <KEY> | lista
// El análisis de una historia se guarda una vez: los pasos siguientes (casos, automatización) lo reutilizan
// sin volver a leer Jira ni Confluence.
import fs from 'node:fs';
import path from 'node:path';
import { contextoRepo } from '../config.js';
import { leerTexto, escribirTexto, existe } from '../util/fs.js';
import { EXIT, errorUso } from '../salida.js';

const MAX = 200;

export default async function analisis(ctx) {
  const repo = contextoRepo(ctx.cwd);
  const [accion = 'lista', key] = ctx.args;
  const ruta = key ? path.join(repo.rutas.analisis, `${key.toUpperCase()}.md`) : null;
  if (accion === 'guardar') {
    if (!key) throw errorUso('Uso: qach analisis guardar <KEY>   (el análisis va por stdin)');
    const texto = (await ctx.stdin()).trim();
    if (!texto) throw errorUso('El análisis llegó vacío.');
    const n = texto.split('\n').length;
    if (n > MAX) throw errorUso(`El análisis tiene ${n} líneas; el máximo es ${MAX}. Resumí: lo que importa para probar.`);
    escribirTexto(ruta, `${texto}\n`);
    return { codigo: EXIT.OK, lineas: [`Análisis de ${key.toUpperCase()} guardado (${n} líneas) en ${path.relative(repo.raiz, ruta)}.`] };
  }
  if (accion === 'mostrar') {
    if (!key) throw errorUso('Uso: qach analisis mostrar <KEY>');
    if (!existe(ruta)) return { codigo: EXIT.FALLA, lineas: [`No hay análisis guardado de ${key.toUpperCase()}.`] };
    const fecha = fs.statSync(ruta).mtime.toISOString().slice(0, 10);
    return { codigo: EXIT.OK, completo: true, lineas: [`(guardado el ${fecha})`, ...leerTexto(ruta, '').trimEnd().split('\n')] };
  }
  if (accion === 'lista') {
    const archivos = existe(repo.rutas.analisis) ? fs.readdirSync(repo.rutas.analisis).filter((f) => f.endsWith('.md')) : [];
    return { codigo: EXIT.OK, lineas: archivos.length ? archivos.map((f) => f.replace(/\.md$/, '')) : ['No hay análisis guardados.'] };
  }
  throw errorUso('Uso: qach analisis guardar <KEY> | mostrar <KEY> | lista');
}
