// qach pr [--base <rama>] [--key <KEY>] [--fetch] [--copy]
// Borrador de la descripción del PR con la plantilla del equipo: commits, archivos, key y las corridas de los features
// tocados. Antes revisa la rama: atrasada respecto de la base, sin pushear, submódulos y archivos sin commitear.
// No crea el PR ni pushea: el borrador queda en .qach/pr/.
import fs from 'node:fs';
import path from 'node:path';
import { contextoRepo } from '../config.js';
import { leerPlantilla } from '../plantillas.js';
import { listarLotes, corridasDeLote, rutaCorrida } from '../lote.js';
import { nombreDeValor } from '../entorno.js';
import { rama } from '../util/git.js';
import { ejecutarSync, copiarPortapapeles } from '../util/proc.js';
import { leerJson, escribirTexto, rel } from '../util/fs.js';
import { rellenar, sello, slug, diaMes, duracion } from '../util/texto.js';
import { EXIT, errorUso, errorPreguntar } from '../salida.js';

const git = (cwd, args, timeoutMs) => ejecutarSync('git', args, { cwd, ...(timeoutMs ? { timeoutMs } : {}) });
const salida = (r) => (r.codigo === 0 ? r.stdout.trim() : '');
const existeRef = (raiz, ref) => git(raiz, ['rev-parse', '--verify', '--quiet', ref]).codigo === 0;

function baseDelPr(repo, ctx) {
  if (typeof ctx.flags.base === 'string') return ctx.flags.base;
  if (repo.config.pr?.base) return repo.config.pr.base;
  const porDefecto = salida(git(repo.raiz, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'])) || ['origin/main', 'origin/master'].find((r) => existeRef(repo.raiz, r));
  if (existeRef(repo.raiz, 'origin/develop') && porDefecto !== 'origin/develop') {
    throw errorPreguntar([`¿Contra qué rama van los PR en este repo: develop o ${porDefecto?.replace('origin/', '') ?? 'main'}? Se guarda con qach config set pr.base origin/<rama>.`], 'Falta la rama base de los PR');
  }
  if (!porDefecto) throw errorPreguntar(['¿Contra qué rama van los PR? Guardala con qach config set pr.base origin/<rama>.'], 'No encuentro la rama base');
  return porDefecto;
}

function revisarSubmodulos(raiz) {
  const avisos = [];
  for (const l of salida(git(raiz, ['submodule', 'status', '--recursive'])).split('\n').filter(Boolean)) {
    const m = /^([ +\-U])[0-9a-f]+\s+(\S+)/.exec(l);
    if (!m) continue;
    const [, marca, ruta] = m;
    if (marca === '-') continue;
    if (marca === 'U') avisos.push(`Submódulo ${ruta}: con conflictos`);
    if (marca === '+') avisos.push(`Submódulo ${ruta}: está en otro commit que el que registra la rama (commitealo o volvelo a su commit)`);
    const dir = path.join(raiz, ruta);
    if (salida(git(dir, ['status', '--porcelain']))) avisos.push(`Submódulo ${ruta}: tiene cambios sin commitear`);
    const enRemoto = git(dir, ['branch', '-r', '--contains', 'HEAD']);
    if (enRemoto.codigo === 0 && !enRemoto.stdout.trim()) avisos.push(`Submódulo ${ruta}: su commit no está en su remoto (pushealo antes: el PR apuntaría a un commit que nadie más tiene)`);
  }
  return avisos;
}

function hace(raiz, ahora) {
  const dirGit = salida(git(raiz, ['rev-parse', '--git-dir']));
  try {
    const t = fs.statSync(path.resolve(raiz, dirGit, 'FETCH_HEAD')).mtimeMs;
    return `último fetch hace ${duracion(ahora - t)}`;
  } catch {
    return 'sin fetch registrado';
  }
}

// La última corrida de qach de cada feature tocado.
function corridasDe(repo, features) {
  const ultimas = new Map();
  for (const lote of listarLotes(repo)) {
    for (const r of corridasDeLote(repo, lote.id)) {
      if (!features.includes(r.feature) || !r.fin || r.estado === 'cancelado') continue;
      ultimas.set(r.feature, { r, s: leerJson(path.join(rutaCorrida(repo, r.lote, r.id), 'resumen.json')) });
    }
  }
  return [...ultimas.values()].map(({ r, s }) => {
    const app = r.app ? ` · app ${r.appNombre ?? nombreDeValor(repo, r.app) ?? r.app}` : '';
    const res = s?.total ? `${s.ok}/${s.total} OK` : r.estado;
    return `- ${path.basename(r.feature)}: ${res} · ${r.target}${app} · ${diaMes(new Date(r.fin))} (${r.id})${s?.buildUrl ? ` · ${s.buildUrl}` : ''}`;
  });
}

export default async function pr(ctx) {
  const repo = contextoRepo(ctx.cwd);
  const raiz = repo.raiz;
  const actual = rama(raiz);
  if (!actual || actual === 'HEAD') throw errorUso('No estás en una rama (HEAD suelto): cambiá a la rama del PR.');
  if (ctx.flags.fetch) {
    const f = git(raiz, ['fetch', '--quiet', 'origin'], 60000);
    if (f.codigo !== 0) throw errorUso(`git fetch falló: ${f.stderr.trim().split('\n').at(-1) ?? ''}`);
  }
  const base = baseDelPr(repo, ctx);
  if (!existeRef(raiz, base)) throw errorUso(`No existe la rama base ${base}. Probá con --fetch o --base origin/<rama>.`);
  const avisos = [];

  const submodulos = salida(git(raiz, ['config', '--file', '.gitmodules', '--get-regexp', 'path'])).split('\n').filter(Boolean).map((l) => l.split(/\s+/)[1]);
  const estado = git(raiz, ['status', '--porcelain', '--ignore-submodules=dirty']);
  const pendientes = (estado.codigo === 0 ? estado.stdout : '').split('\n').filter(Boolean).map((l) => l.slice(3)).filter((f) => !submodulos.includes(f));
  if (pendientes.length) avisos.push(`${pendientes.length} archivo(s) sin commitear: ${pendientes.slice(0, 4).join(', ')}${pendientes.length > 4 ? ' …' : ''}`);

  const [atras = 0, adelante = 0] = salida(git(raiz, ['rev-list', '--left-right', '--count', `${base}...HEAD`])).split(/\s+/).map(Number);
  if (atras) avisos.push(`La rama está ${atras} commit(s) atrás de ${base} (${hace(raiz, ctx.ahora().getTime())}): actualizala como use el equipo (merge o rebase) antes del PR`);
  if (!adelante) avisos.push(`No hay commits nuevos respecto de ${base}`);

  const upstream = salida(git(raiz, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']));
  if (!upstream) avisos.push('La rama no está pusheada (no tiene upstream)');
  else {
    const sinPush = Number(salida(git(raiz, ['rev-list', '--count', '@{u}..HEAD'])) || 0);
    if (sinPush) avisos.push(`${sinPush} commit(s) sin pushear a ${upstream}`);
  }
  avisos.push(...revisarSubmodulos(raiz));

  // Borrador.
  const reKey = new RegExp(repo.config.jira.patronKey);
  const key = typeof ctx.flags.key === 'string' ? ctx.flags.key.toUpperCase() : reKey.exec(actual)?.[0] ?? null;
  const commits = salida(git(raiz, ['log', '--no-merges', '--reverse', '--format=%s', `${base}..HEAD`])).split('\n').filter(Boolean);
  const archivos = salida(git(raiz, ['diff', '--name-only', `${base}...HEAD`])).split('\n').filter(Boolean);
  const en = (f, carpetas) => carpetas.some((c) => f.startsWith(`${c.replace(/\/$/, '')}/`));
  const features = archivos.filter((f) => f.endsWith('.feature'));
  const grupos = [
    [features.length, 'features'],
    [archivos.filter((f) => en(f, repo.config.rutas.steps) && !f.endsWith('.feature')).length, 'steps'],
    [archivos.filter((f) => en(f, repo.config.rutas.pageObjects)).length, 'page objects'],
  ];
  const otros = archivos.length - grupos.reduce((a, [n]) => a + n, 0);
  const resumenArchivos = [...grupos.filter(([n]) => n).map(([n, t]) => `${n} ${t}`), ...(otros > 0 ? [`${otros} otros`] : [])].join(' · ') || '(sin cambios)';
  const corridas = corridasDe(repo, features);
  const titulo = [key, commits[0]?.replace(new RegExp(`^${key ?? '\\b'}[:\\s-]*`), '')].filter(Boolean).join(' · ') || actual;
  const { texto: plantilla, origen } = leerPlantilla(repo, ctx.kitDir, 'pr');
  const borrador = rellenar(plantilla, {
    titulo,
    key: key ?? '(sin key en la rama: --key <KEY>)',
    rama: actual,
    base,
    commits: commits.length ? commits.slice(0, 15).map((c) => `- ${c}`).join('\n') + (commits.length > 15 ? `\n- … y ${commits.length - 15} más` : '') : '- (sin commits)',
    archivos: [resumenArchivos, ...features.slice(0, 8).map((f) => `- ${f}`)].join('\n'),
    corridas: corridas.length ? corridas.join('\n') : features.length ? '- (sin corridas de qach para estos features: agregá cómo se probó)' : '- (no se tocaron features)',
  }).trimEnd();
  const ruta = path.join(repo.rutas.pr, `${sello(ctx.ahora())}-${slug(actual)}.md`);
  escribirTexto(ruta, `${borrador}\n`);

  const lineas = [
    `PR de ${actual} → ${base}: ${adelante} commit(s) · ${archivos.length} archivo(s)${avisos.length ? ` · ${avisos.length} aviso(s)` : ''}`,
    ...avisos.map((a) => `⚠ ${a}`),
    `Borrador (plantilla ${origen === 'equipo' ? 'del equipo' : 'base'}): ${rel(raiz, ruta)}`,
  ];
  if (ctx.flags.copy) lineas.push(copiarPortapapeles(borrador) ? 'Copiado al portapapeles.' : 'No pude copiar al portapapeles.');
  lineas.push('---', ...borrador.split('\n').slice(0, 30));
  return { codigo: EXIT.OK, lineas, completo: true };
}
