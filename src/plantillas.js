// Plantillas de textos para Jira y el PR: la del equipo (.qach/plantillas/<nombre>.md) manda sobre la base del kit.
import path from 'node:path';
import { leerTexto, existe } from './util/fs.js';

export const PLANTILLAS = {
  bug: { kit: 'skills/qach-bugs/plantillas/bug.md', desc: 'Bug (la completa qach bug con {{campos}})' },
  historia: { kit: 'skills/qach-jira/plantillas/historia.md', desc: 'Historia de automatización' },
  'test-set': { kit: 'skills/qach-jira/plantillas/test-set.md', desc: 'Test set' },
  'test-case': { kit: 'skills/qach-jira/plantillas/test-case.md', desc: 'Test case' },
  'test-plan': { kit: 'skills/qach-jira/plantillas/test-plan.md', desc: 'Test plan de regresión (la completa qach regression con {{campos}})' },
  pr: { kit: 'plantillas/pr/pr.md', desc: 'Descripción del PR (la completa qach pr con {{campos}})' },
};

export const rutaPlantillaRepo = (repo, nombre) => path.join(repo.rutas.plantillas, `${nombre}.md`);

export function leerPlantilla(repo, kitDir, nombre) {
  const propia = rutaPlantillaRepo(repo, nombre);
  if (existe(propia)) return { texto: leerTexto(propia, ''), origen: 'equipo' };
  return { texto: leerTexto(path.join(kitDir, PLANTILLAS[nombre].kit), ''), origen: 'base' };
}
