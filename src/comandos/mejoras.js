// qach mejoras [resumen] | guardar (stdin) | mostrar [id] | aplicada <id|repo>
// Junta lo aprendido para mejorar la config del repo y proponer cambios al kit.
// La propuesta se guarda en ~/.config/qach/mejoras/ (fuera de todo repo, porque puede tener datos del proyecto).
import fs from 'node:fs';
import path from 'node:path';
import { contextoRepo } from '../config.js';
import { leerHistorial } from '../resumen.js';
import { leerTexto, escribirTexto, existe } from '../util/fs.js';
import { sello, fechaCorta } from '../util/texto.js';
import { pendientes, marcar, rutaAprendizajes, dirMejoras } from '../mejoras.js';
import { EXIT, errorUso } from '../salida.js';

function repoOpcional(cwd) {
  try {
    const r = contextoRepo(cwd, { requerirConfig: false });
    return r.config ? r : null;
  } catch {
    return null;
  }
}

function fallasSinCausa(repo) {
  const cuenta = new Map();
  for (const h of leerHistorial(repo)) for (const f of h.firmas ?? []) if (f.startsWith('Causa desconocida|')) cuenta.set(f.slice(18), (cuenta.get(f.slice(18)) ?? 0) + 1);
  return [...cuenta.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
}

const propuestas = (env) => (existe(dirMejoras(env)) ? fs.readdirSync(dirMejoras(env)).filter((f) => f.endsWith('.md')).sort() : []);

export default async function mejoras(ctx) {
  const [accion = 'resumen', id] = ctx.args;
  const repo = repoOpcional(ctx.cwd);
  const kit = rutaAprendizajes(ctx.env);

  if (accion === 'resumen') {
    const delRepo = repo ? pendientes(repo.rutas.decisiones) : [];
    const generales = pendientes(kit);
    const sinCausa = repo ? fallasSinCausa(repo) : [];
    if (!delRepo.length && !generales.length && !sinCausa.length) return { codigo: EXIT.OK, lineas: ['Nada pendiente para mejorar.'] };
    return {
      codigo: EXIT.OK,
      lineas: [
        ...(delRepo.length ? [`Del repo (${delRepo.length}), se aplican a la config o al conocimiento:`, ...delRepo.slice(0, 8).map((f) => `  - ${f.aprendizaje} (${f.origen})`)] : []),
        ...(generales.length ? [`Generales (${generales.length}), van a la propuesta del kit:`, ...generales.slice(0, 8).map((f) => `  - ${f.aprendizaje} (${f.origen})`)] : []),
        ...(sinCausa.length ? ['Fallas sin causa conocida (candidatas a una regla en causas):', ...sinCausa.map(([m, n]) => `  - ×${n} ${m}`)] : []),
        'Siguiente: qach-revisar arma la propuesta con la skill qach-mejora y la guarda con qach mejoras guardar.',
      ],
    };
  }

  if (accion === 'guardar') {
    const texto = (await ctx.stdin()).trim();
    if (!texto) throw errorUso('qach mejoras guardar lee la propuesta por stdin y llegó vacía.');
    const nuevo = sello(ctx.ahora());
    const ruta = path.join(dirMejoras(ctx.env), `${nuevo}.md`);
    escribirTexto(ruta, `${texto}\n`);
    const n = marcar(kit, (e) => e === 'pendiente', `en propuesta ${nuevo}`);
    return {
      codigo: EXIT.OK,
      lineas: [
        `Propuesta ${nuevo} guardada en ~/.config/qach/mejoras/ (${n} aprendizajes generales quedan "en propuesta").`,
        'Para aplicarla: abrí el repo del kit qach en VS Code o Claude Code y pegá la propuesta (qach mejoras mostrar). Antes de commitear: npm test y npm run limpio.',
        `Después: qach setup (actualiza los agentes) y qach mejoras aplicada ${nuevo}`,
      ],
    };
  }

  if (accion === 'mostrar') {
    const todas = propuestas(ctx.env);
    const archivo = id ? `${id}.md` : todas.at(-1);
    if (!archivo || !todas.includes(archivo)) return { codigo: EXIT.FALLA, lineas: [id ? `No existe la propuesta ${id}.` : 'No hay propuestas guardadas.'] };
    return { codigo: EXIT.OK, completo: true, lineas: leerTexto(path.join(dirMejoras(ctx.env), archivo), '').trimEnd().split('\n') };
  }

  if (accion === 'aplicada') {
    if (!id) throw errorUso('Uso: qach mejoras aplicada <id de la propuesta> | aplicada repo');
    const hoy = `aplicado ${fechaCorta(ctx.ahora())}`;
    if (id === 'repo') {
      if (!repo) throw errorUso('qach mejoras aplicada repo se corre dentro de un repo con qach instalado.');
      const n = marcar(repo.rutas.decisiones, (e) => e === 'pendiente', hoy);
      return { codigo: EXIT.OK, lineas: [`${n} aprendizajes del repo marcados como aplicados.`] };
    }
    const n = marcar(kit, (e) => e === `en propuesta ${id}`, hoy);
    return { codigo: EXIT.OK, lineas: [`Propuesta ${id}: ${n} aprendizajes generales marcados como aplicados.`] };
  }
  throw errorUso('Uso: qach mejoras [resumen] | guardar | mostrar [id] | aplicada <id|repo>');
}
