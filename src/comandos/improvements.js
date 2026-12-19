// qach improvements [summary] | document | save (stdin) | show [id] | applied <id|repo>
// Junta lo aprendido para mejorar la config del repo y proponer cambios al kit.
// El documento queda en ~/.config/qach/mejoras/ y, dentro de un repo, también en .qach/mejoras/ (excluido de git).
// Lleva solo la propuesta y los aprendizajes generales: nada del proyecto (correcciones del repo, fallas, keys, cuentas).
// Cada documento nuevo reemplaza a los anteriores sin aplicar: lo que estaba "en propuesta" pasa al nuevo.
import fs from 'node:fs';
import path from 'node:path';
import { contextoRepo } from '../config.js';
import { leerHistorial } from '../resumen.js';
import { leerTexto, escribirTexto, existe } from '../util/fs.js';
import { sello, fechaCorta } from '../util/texto.js';
import { filas, pendientes, marcar, rutaAprendizajes, dirMejoras } from '../mejoras.js';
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

// Ordenadas por id (sin la extensión, así 20261218-101500 va antes que 20261218-101500-2).
const sinExt = (f) => f.replace(/\.md$/, '');
const propuestas = (env) =>
  existe(dirMejoras(env))
    ? fs
        .readdirSync(dirMejoras(env))
        .filter((f) => f.endsWith('.md'))
        .sort((a, b) => (sinExt(a) < sinExt(b) ? -1 : sinExt(a) > sinExt(b) ? 1 : 0))
    : [];

const EN_PROPUESTA = /^en propuesta (\S+)/;
// Lo que entra al documento: generales sin aplicar ni descartar (pendientes o en una propuesta anterior).
const vigentes = (ruta) => filas(ruta).filter((f) => f.estado === 'pendiente' || EN_PROPUESTA.test(f.estado));

// Documento autocontenido para llevar al repo del kit: propuesta (si hay) y aprendizajes generales.
// Las correcciones del repo y las fallas sin causa no van: se aplican en el repo (qach improvements) y pueden tener datos del proyecto.
function armarDocumento(id, propuesta, kit, reemplaza) {
  const item = (f) => `- ${f.fecha}: ${f.aprendizaje}`;
  const generales = vigentes(kit).map(item);
  return [
    `# Documento de mejora qach · ${id}`,
    '',
    '## Cómo aplicarlo',
    'Abrí el repo del kit qach en Claude Code o VS Code, pegá este documento y pedí: "aplicá estas mejoras".',
    '- Aplicá solo lo que sirva en cualquier proyecto, generalizado: el repo del kit es público.',
    '- No copies al kit nombres, keys, URLs ni datos del proyecto, ni commitees este documento.',
    '- Corré npm test y npm run limpio, y mostrá el diff antes de commitear.',
    '- El repo del kit es personal: commit y push con la cuenta personal de GitHub, nunca la de la empresa.',
    `- Después: qach setup y qach improvements applied ${id}`,
    ...(reemplaza.length ? [`- Reemplaza a ${reemplaza.join(', ')}: aplicá solo este.`] : []),
    '',
    '## Propuesta',
    propuesta || 'Sin propuesta redactada: armala a partir de lo registrado abajo.',
    '',
    '## Registrado: aprendizajes generales',
    ...(generales.length ? generales : ['- Nada registrado.']),
    '',
  ].join('\n');
}

// Id del documento: el sello de la hora y, si ya hay uno en ese segundo, un sufijo.
function idNuevo(env, ahora) {
  const base = sello(ahora);
  let id = base;
  for (let n = 2; existe(path.join(dirMejoras(env), `${id}.md`)); n++) id = `${base}-${n}`;
  return id;
}

export default async function mejoras(ctx) {
  const [accion = 'summary', id] = ctx.args;
  const repo = repoOpcional(ctx.cwd);
  const kit = rutaAprendizajes(ctx.env);

  if (accion === 'summary') {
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
        'Siguiente: qach-reviewer arma la propuesta con la skill qach-improvement y la guarda con qach improvements save.',
      ],
    };
  }

  if (accion === 'save' || accion === 'document') {
    let propuesta = '';
    if (accion === 'save') {
      propuesta = (await ctx.stdin()).trim();
      if (!propuesta) throw errorUso('qach improvements save lee la propuesta por stdin y llegó vacía.');
    }
    const nuevo = idNuevo(ctx.env, ctx.ahora());
    const reemplaza = [...new Set(vigentes(kit).map((f) => EN_PROPUESTA.exec(f.estado)?.[1]).filter(Boolean))];
    const documento = armarDocumento(nuevo, propuesta, kit, reemplaza);
    escribirTexto(path.join(dirMejoras(ctx.env), `${nuevo}.md`), documento);
    if (repo) escribirTexto(path.join(repo.rutas.dir, 'mejoras', `${nuevo}.md`), documento);
    const n = marcar(kit, (e) => e === 'pendiente' || EN_PROPUESTA.test(e), `en propuesta ${nuevo}`);
    return {
      codigo: EXIT.OK,
      lineas: [
        `Documento ${nuevo} guardado en ${repo ? `.qach/mejoras/${nuevo}.md (y en ~/.config/qach/mejoras/)` : '~/.config/qach/mejoras/'} · ${n} aprendizajes generales quedan "en propuesta".`,
        ...(reemplaza.length ? [`Reemplaza a ${reemplaza.join(', ')}: para aplicar, usá solo este.`] : []),
        'Las correcciones del repo y las fallas sin causa no van al documento: se aplican en el repo (qach improvements).',
        'Para aplicarlo: abrí el repo del kit qach en VS Code o Claude Code y pegá el documento. Antes de commitear: npm test y npm run limpio.',
        `Después: qach setup (actualiza los agentes) y qach improvements applied ${nuevo}`,
      ],
    };
  }

  if (accion === 'show') {
    const todas = propuestas(ctx.env);
    const archivo = id ? `${id}.md` : todas.at(-1);
    if (!archivo || !todas.includes(archivo)) return { codigo: EXIT.FALLA, lineas: [id ? `No existe la propuesta ${id}.` : 'No hay propuestas guardadas.'] };
    return { codigo: EXIT.OK, completo: true, lineas: leerTexto(path.join(dirMejoras(ctx.env), archivo), '').trimEnd().split('\n') };
  }

  if (accion === 'applied') {
    if (!id) throw errorUso('Uso: qach improvements applied <id de la propuesta> | applied repo');
    const hoy = `aplicado ${fechaCorta(ctx.ahora())}`;
    if (id === 'repo') {
      if (!repo) throw errorUso('qach improvements applied repo se corre dentro de un repo con qach instalado.');
      const n = marcar(repo.rutas.decisiones, (e) => e === 'pendiente', hoy);
      return { codigo: EXIT.OK, lineas: [`${n} aprendizajes del repo marcados como aplicados.`] };
    }
    const n = marcar(kit, (e) => e === `en propuesta ${id}`, hoy);
    const vigente = filas(kit).map((f) => EN_PROPUESTA.exec(f.estado)?.[1]).find(Boolean);
    const aviso = !n && vigente && vigente !== id ? [`El documento ${id} fue reemplazado por ${vigente}: si aplicaste ese, qach improvements applied ${vigente}.`] : [];
    return { codigo: EXIT.OK, lineas: [`Propuesta ${id}: ${n} aprendizajes generales marcados como aplicados.`, ...aviso] };
  }
  throw errorUso('Uso: qach improvements [summary] | document | save | show [id] | applied <id|repo>');
}
