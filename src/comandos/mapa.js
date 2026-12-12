import path from 'node:path';
import { contextoRepo } from '../config.js';
import { construirMapa, estadoConocimiento, firmaConocimiento } from '../mapa.js';
import { detectar } from '../detectar.js';
import { escribirJson } from '../util/fs.js';
import { rama } from '../util/git.js';
import { EXIT } from '../salida.js';

export default async function mapa(ctx) {
  const repo = contextoRepo(ctx.cwd);
  const c = repo.config;
  const m = construirMapa(repo);
  const det = detectar(repo.raiz);
  const firma = firmaConocimiento(repo);
  escribirJson(repo.rutas.mapa, { fecha: ctx.ahora().toISOString(), firma, ...m, scripts: det.scripts });
  const conoc = estadoConocimiento(repo, ctx.ahora());
  const lineas = [
    `Repo: ${path.basename(repo.raiz)} · rama ${rama(repo.raiz) || '-'} · ${c.stack} (${c.plataforma})`,
    `Confs: ${Object.entries(c.confs).map(([n, r]) => `${n} → ${r}`).join(' · ') || '-'}`,
    `Targets: ${Object.entries(c.targets).map(([n, t]) => `${n}(${t.paralelo ?? 1})${n === c.targetDefault ? '*' : ''}`).join(' · ') || '-'}${c.app.requerida ? ` · app ${c.app.variable ?? '?'}=${c.app.default ?? '?'}` : ''}`,
    `Rutas: features ${c.rutas.features.join(', ') || '-'} · steps ${c.rutas.steps.join(', ') || '-'} · page objects ${c.rutas.pageObjects.join(', ') || '-'}${c.rutas.tests.length ? ` · tests ${c.rutas.tests.join(', ')}` : ''}`,
    `Conteos: ${m.features} features · ${m.escenarios} escenarios · ${m.steps} steps · ${m.pageObjects} page objects${m.tests ? ` · ${m.tests} specs` : ''}`,
    `Tags: ${m.tags.slice(0, 15).map(([t, n]) => `${t}(${n})`).join(' ') || '-'}`,
    `Carpetas: ${m.carpetas.slice(0, 12).map(([d, n]) => `${d}(${n})`).join(' ') || '-'}`,
    `Scripts: ${Object.entries(det.scripts).slice(0, 8).map(([k, v]) => `${k} → ${v}`).join(' | ') || '-'}`,
    `Allure: ${c.allure.comando ?? 'no detectado'} · Conocimiento: ${conoc.estado}${conoc.motivo ? ` (${conoc.motivo})` : ''}`,
  ];
  return { codigo: EXIT.OK, lineas };
}
