// Quita qach del repo. Por defecto conserva evidencia y conocimiento; con --todo borra .qach/ y la exclusión.
import fs from 'node:fs';
import path from 'node:path';
import { contextoRepo } from '../config.js';
import { loteActivoId, corridasDeLote, ACTIVOS } from '../lote.js';
import { borrar, existe, listarArchivos } from '../util/fs.js';
import { quitarExclusiones } from '../util/git.js';
import { EXCLUSIONES } from './install.js';
import { EXIT } from '../salida.js';

export default async function uninstall(ctx) {
  const repo = contextoRepo(ctx.cwd, { requerirConfig: false });
  if (!existe(repo.dir)) return { codigo: EXIT.OK, lineas: ['qach no está instalado en este repo.'] };
  const activo = loteActivoId(repo);
  if (activo && corridasDeLote(repo, activo).some((r) => ACTIVOS.has(r.estado))) {
    return { codigo: EXIT.FALLA, lineas: [`Hay corridas activas en el lote ${activo}. Cancelalas (qach cancel --lote) o esperá a que terminen.`] };
  }
  // Confs envoltorio que hayan quedado de corridas interrumpidas
  const restos = listarArchivos(repo.raiz, (f) => /^\.qach-r-[0-9a-f]+\./.test(path.basename(f)), { max: 2000 });
  // listarArchivos ignora .qach-*; los buscamos al lado de las confs conocidas
  for (const conf of Object.values(repo.config?.confs ?? {}).filter(Boolean)) {
    const dir = path.dirname(path.join(repo.raiz, conf));
    for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) if (/^\.qach-r-[0-9a-f]+\./.test(f)) restos.push(path.join(dir, f));
  }
  for (const r of new Set(restos)) borrar(r);

  if (ctx.flags.todo) {
    borrar(repo.dir);
    quitarExclusiones(repo.raiz, EXCLUSIONES);
    return { codigo: EXIT.OK, lineas: ['qach desinstalado por completo: se borró .qach/ y su línea en .git/info/exclude.'] };
  }
  for (const f of ['config.json', 'estado.json', 'mapa.json', 'planes']) borrar(path.join(repo.dir, f));
  return {
    codigo: EXIT.OK,
    lineas: [
      'qach desinstalado. Se conservan evidencia y conocimiento en .qach/ (runs, jira, auditorías, conocimiento, decisiones, títulos, hooks), que sigue excluido de git.',
      'Para borrar todo: qach uninstall --todo',
    ],
  };
}
