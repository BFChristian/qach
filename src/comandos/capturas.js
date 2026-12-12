// Capturas de pantalla de escenarios fallidos. Solo con permiso del usuario y máximo 3 por lote.
import path from 'node:path';
import { contextoRepo } from '../config.js';
import { corridaPedida, rutaCorrida, conLock, leerLote, guardarLote } from '../lote.js';
import { leerJson } from '../util/fs.js';
import { EXIT, QachError } from '../salida.js';

export default async function capturas(ctx) {
  const repo = contextoRepo(ctx.cwd);
  const r = corridaPedida(repo, ctx.args[0]);
  if (!r) return { codigo: EXIT.FALLA, lineas: ['No hay corridas.'] };
  const resumen = leerJson(path.join(rutaCorrida(repo, r.lote, r.id), 'resumen.json'));
  const disponibles = (resumen?.escenarios ?? []).filter((e) => e.capturas?.length && e.estado !== 'passed').flatMap((e) => e.capturas.map((c) => ({ escenario: e.nombre, ruta: c })));
  if (!disponibles.length) return { codigo: EXIT.OK, lineas: ['No hay capturas de escenarios fallidos en esta corrida.'] };
  const limite = repo.config.presupuesto.capturas ?? 3;
  const elegidas = conLock(repo.rutas.runs, () => {
    const lote = leerLote(repo, r.lote);
    const usadas = lote.capturasUsadas ?? 0;
    if (usadas >= limite) throw new QachError(EXIT.PRESUPUESTO, `Presupuesto de capturas agotado (${usadas}/${limite} en este lote).`);
    const n = Math.min(limite - usadas, Number(ctx.flags.max ?? 1), disponibles.length);
    lote.capturasUsadas = usadas + n;
    guardarLote(repo, lote);
    return { lista: disponibles.slice(0, n), restantes: limite - usadas - n };
  });
  return {
    codigo: EXIT.OK,
    lineas: [...elegidas.lista.map((c) => `${c.escenario}: ${path.relative(repo.raiz, c.ruta)}`), `Capturas restantes en el lote: ${elegidas.restantes}`],
  };
}
