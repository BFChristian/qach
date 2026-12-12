import { contextoRepo } from '../config.js';
import { buscarTests } from '../buscar.js';
import { EXIT, errorUso } from '../salida.js';

export default async function find(ctx) {
  const repo = contextoRepo(ctx.cwd);
  const consulta = ctx.args.join(' ');
  if (!consulta) throw errorUso('Uso: qach find "<texto, alias o ruta>"');
  const r = buscarTests(repo, consulta);
  if (r.estado === 'ninguno') return { codigo: EXIT.FALLA, lineas: [`Sin resultados para "${consulta}". Probá con otras palabras o un tag.`] };
  const lineas = r.candidatos.map((c, i) => `${i + 1}. ${c.ruta}${c.nombre ? ` — ${c.nombre}` : ''}${c.escenario ? ` (escenario: ${c.escenario.nombre}, línea ${c.escenario.linea})` : ''}`);
  if (r.estado === 'resuelto') return { codigo: EXIT.OK, lineas: [`Resuelto: ${r.candidatos[0].ruta}${r.candidatos[0].motivo ? ` (${r.candidatos[0].motivo})` : ''}`, ...lineas.slice(1)] };
  return { codigo: EXIT.PREGUNTAR, lineas: [`Hay ${r.candidatos.length} candidatos para "${consulta}":`, ...lineas, 'PREGUNTA: ¿Cuál querés correr? (podés guardar un alias: qach config set "alias.<texto>" <ruta>)'] };
}
