// qach todo "<texto>" [--source <tarea>] | list [--all] | done <n>
// Lo que se deja para después ("después lo vemos", "anotalo") queda en .qach/pendientes.json y aparece en qach status.
import { contextoRepo } from '../config.js';
import { leerJson, escribirJson } from '../util/fs.js';
import { fechaCorta } from '../util/texto.js';
import { EXIT, errorUso } from '../salida.js';

export const leerPendientes = (repo) => leerJson(repo.rutas.pendientes, []);
export const abiertos = (repo) => leerPendientes(repo).filter((p) => p.estado === 'abierto');

const linea = (p) => `#${p.n} ${p.fecha} · ${p.texto}${p.origen ? ` (${p.origen})` : ''}${p.estado === 'hecho' ? ` · hecho ${p.hecho}` : ''}`;

export default async function todo(ctx) {
  const repo = contextoRepo(ctx.cwd);
  const lista = leerPendientes(repo);
  const [primero, segundo] = ctx.args;

  if (!primero || primero === 'list') {
    const ver = ctx.flags.all ? lista : lista.filter((p) => p.estado === 'abierto');
    if (!ver.length) return { codigo: EXIT.OK, lineas: [ctx.flags.all ? 'No hay pendientes anotados.' : 'No hay pendientes abiertos.'] };
    return { codigo: EXIT.OK, lineas: [`Pendientes${ctx.flags.all ? '' : ' abiertos'} (${ver.length}):`, ...ver.map(linea), 'Cerrar uno: qach todo done <n>'] };
  }

  if (primero === 'done' && /^\d+$/.test(segundo ?? '')) {
    const p = lista.find((x) => x.n === Number(segundo));
    if (!p) throw errorUso(`No existe el pendiente #${segundo}. Ver: qach todo list --all`);
    if (p.estado === 'hecho') return { codigo: EXIT.OK, lineas: [`El pendiente #${p.n} ya estaba hecho.`] };
    p.estado = 'hecho';
    p.hecho = fechaCorta(ctx.ahora());
    escribirJson(repo.rutas.pendientes, lista);
    return { codigo: EXIT.OK, lineas: [`Pendiente #${p.n} hecho: ${p.texto}`] };
  }

  const texto = ctx.args.join(' ').replace(/\s+/g, ' ').trim();
  if (!texto) throw errorUso('Uso: qach todo "<qué quedó pendiente>" [--source <tarea>] | qach todo list [--all] | qach todo done <n>');
  const n = lista.reduce((m, p) => Math.max(m, p.n), 0) + 1;
  const nuevo = { n, fecha: fechaCorta(ctx.ahora()), texto, origen: typeof ctx.flags.source === 'string' ? ctx.flags.source : null, estado: 'abierto' };
  escribirJson(repo.rutas.pendientes, [...lista, nuevo]);
  return { codigo: EXIT.OK, lineas: [`Pendiente #${n} anotado. Aparece en qach status hasta que lo cierres con qach todo done ${n}.`] };
}
