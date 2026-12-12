import { contextoRepo, leerEstado, guardarEstado } from '../config.js';
import { estadoConocimiento, firmaConocimiento } from '../mapa.js';
import { escribirTexto, leerTexto } from '../util/fs.js';
import { EXIT, errorUso } from '../salida.js';

export const MAX_LINEAS_CONOCIMIENTO = 150;

export default async function conocimiento(ctx) {
  const repo = contextoRepo(ctx.cwd);
  const accion = ctx.args[0] ?? 'mostrar';
  if (accion === 'estado') {
    const e = estadoConocimiento(repo, ctx.ahora());
    return { codigo: EXIT.OK, lineas: [`Conocimiento: ${e.estado}${e.motivo ? ` (${e.motivo})` : ''}${e.fecha ? ` · ${e.fecha.slice(0, 10)}` : ''}`] };
  }
  if (accion === 'guardar') {
    const texto = (await ctx.stdin()).trim();
    if (!texto) throw errorUso('conocimiento guardar lee el contenido por stdin y llegó vacío.');
    const n = texto.split('\n').length;
    if (n > MAX_LINEAS_CONOCIMIENTO) throw errorUso(`El conocimiento tiene ${n} líneas; el máximo es ${MAX_LINEAS_CONOCIMIENTO}. Resumilo.`);
    escribirTexto(repo.rutas.conocimiento, `${texto}\n`);
    const estado = leerEstado(repo);
    estado.conocimiento = { firma: firmaConocimiento(repo), fecha: ctx.ahora().toISOString() };
    guardarEstado(repo, estado);
    return { codigo: EXIT.OK, lineas: [`Guardado .qach/conocimiento.md (${n} líneas). Estado: vigente.`] };
  }
  if (accion === 'mostrar') {
    const t = leerTexto(repo.rutas.conocimiento, null);
    if (!t) return { codigo: EXIT.PREGUNTAR, lineas: ['Todavía no hay conocimiento de este repo.', 'PREGUNTA: ¿Corro el exploratorio (qach-explorar) para armarlo?'] };
    return { codigo: EXIT.OK, lineas: t.trimEnd().split('\n'), completo: true };
  }
  throw errorUso('Uso: qach conocimiento [mostrar | estado | guardar < archivo]');
}
