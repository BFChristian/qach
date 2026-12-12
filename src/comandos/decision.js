// qach decision "<aprendizaje>" [--alcance repo|kit] [--origen <texto>]
// repo: va a .qach/decisiones.md (se aplica a la config y al conocimiento de este repo).
// kit: va a ~/.config/qach/aprendizajes.md (sirve en cualquier proyecto; alimenta las mejoras del kit).
import path from 'node:path';
import { contextoRepo } from '../config.js';
import { fechaCorta } from '../util/texto.js';
import { agregarFila, rutaAprendizajes } from '../mejoras.js';
import { EXIT, errorUso } from '../salida.js';

export default async function decision(ctx) {
  const texto = ctx.args.join(' ').trim();
  const alcance = ctx.flags.alcance ?? 'repo';
  if (!texto || !['repo', 'kit'].includes(alcance)) throw errorUso('Uso: qach decision "<aprendizaje>" [--alcance repo|kit] [--origen <tarea o corrida>]');
  const fecha = fechaCorta(ctx.ahora());
  if (alcance === 'kit') {
    let repo = null;
    try {
      repo = contextoRepo(ctx.cwd, { requerirConfig: false });
    } catch {
      /* fuera de un repo también sirve */
    }
    const origen = [repo ? path.basename(repo.raiz) : null, ctx.flags.origen].filter(Boolean).join(' · ') || '-';
    agregarFila(rutaAprendizajes(ctx.env), { fecha, aprendizaje: texto, origen });
    return { codigo: EXIT.OK, lineas: ['Aprendizaje general agregado como pendiente (~/.config/qach/aprendizajes.md). Va a la próxima propuesta de mejoras del kit.'] };
  }
  const repo = contextoRepo(ctx.cwd);
  agregarFila(repo.rutas.decisiones, { fecha, aprendizaje: texto, origen: ctx.flags.origen ?? '-' });
  return { codigo: EXIT.OK, lineas: ['Aprendizaje agregado como pendiente en .qach/decisiones.md.'] };
}
