import fs from 'node:fs';
import path from 'node:path';
import { contextoRepo } from '../config.js';
import { loteActual, corridasDeLote, buscarCorrida, rutaCorrida, leerLote, supervisorVivo, guardarCorrida, ACTIVOS } from '../lote.js';
import { matarGrupo } from '../util/proc.js';
import { EXIT, errorUso } from '../salida.js';

// Cancela solo corridas de qach: marca la corrida y el supervisor detiene su grupo de procesos.
export default async function cancel(ctx) {
  const repo = contextoRepo(ctx.cwd);
  let objetivo;
  if (ctx.flags.batch) {
    const lote = loteActual(repo);
    objetivo = lote ? corridasDeLote(repo, lote.id).filter((r) => ACTIVOS.has(r.estado)) : [];
  } else {
    const id = ctx.args[0];
    if (!id) throw errorUso('Uso: qach cancel <id-corrida> | --batch');
    const r = buscarCorrida(repo, id);
    if (!r) return { codigo: EXIT.FALLA, lineas: [`No existe la corrida ${id}.`] };
    objetivo = [r];
  }
  if (!objetivo.length) return { codigo: EXIT.OK, lineas: ['No hay corridas activas para cancelar.'] };
  const lineas = [];
  for (const r of objetivo) {
    if (!ACTIVOS.has(r.estado)) {
      lineas.push(`${r.id} ya terminó (${r.estado}); no se toca su evidencia.`);
      continue;
    }
    fs.writeFileSync(path.join(rutaCorrida(repo, r.lote, r.id), 'cancelar'), ctx.ahora().toISOString());
    const lote = leerLote(repo, r.lote);
    if (!supervisorVivo(lote)) {
      // Sin supervisor: cancelamos directamente (solo el grupo que registró qach).
      if (r.estado === 'corriendo' && r.pid) matarGrupo(r.pid);
      r.estado = 'cancelado';
      r.fin = ctx.ahora().toISOString();
      guardarCorrida(repo, r);
      lineas.push(`${r.id} cancelada.`);
    } else lineas.push(`${r.id} cancelación pedida (el supervisor la detiene y guarda lo que haya).`);
  }
  return { codigo: EXIT.OK, lineas };
}
