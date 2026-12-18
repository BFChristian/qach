// qach run "<feature>" --target <t> --app <v> --dry-run   → muestra el comando exacto y crea un plan
// qach run --plan <id>                                     → lanza ese plan en segundo plano (solo con el sí del usuario)
// qach run --reanudar                                      → vuelve a levantar el supervisor del lote activo
import path from 'node:path';
import { contextoRepo } from '../config.js';
import { buscarTests } from '../buscar.js';
import { prepararComando } from '../adaptadores/index.js';
import { chequearPresupuesto, correrCeremonia, pasosCeremonia } from '../presupuesto.js';
import { conLock, agregarAlLote, loteActivoId, leerLote, corridasDeLote, supervisorVivo, rutaCorrida, guardarLote } from '../lote.js';
import { escribirJson, escribirTexto, leerJson, leerTexto, borrar, existe } from '../util/fs.js';
import { idCorto, sha1, horaCorta, mostrarComando, slug, normalizar } from '../util/texto.js';
import { lanzarDesacoplado } from '../util/proc.js';
import { EXIT, QachError, errorUso, errorPreguntar } from '../salida.js';

const VIGENCIA_PLAN_MS = 10 * 60 * 1000;

function resolverTarget(config, pedido) {
  const nombres = Object.keys(config.targets);
  if (!pedido) return null;
  const p = pedido.toLowerCase();
  if (config.targets[p]) return p;
  if (['bs', 'browserstack', 'nube'].includes(p)) return nombres.find((n) => n.startsWith('browserstack')) ?? null;
  if (['local', 'loc'].includes(p)) return nombres.find((n) => n.startsWith('local')) ?? null;
  return nombres.find((n) => n.startsWith(p)) ?? null;
}

function huella(repo, target, features) {
  const t = repo.config.targets[target];
  const conf = t?.conf ? leerTexto(path.join(repo.raiz, t.conf), '') : '';
  const contenidos = features.map((f) => leerTexto(path.join(repo.raiz, f.split(/:(?=\d+$)/)[0]), '')).join('\n');
  return sha1(JSON.stringify(t) + repo.config.app.variable + conf + contenidos).slice(0, 16);
}

function armarCorridas(repo, plan) {
  return plan.corridas.map((c) => {
    const allureDir = `.qach/runs/<lote>/${c.id}/allure-results`;
    const cmd = prepararComando({ repo, target: plan.target, specs: c.specs, tags: plan.tags, runId: c.id, allureDir, build: c.build, app: plan.app, logsDir: '' });
    return { ...c, argv: cmd.argv, wrapper: cmd.wrapper?.ruta ?? null };
  });
}

async function prepararPlan(ctx, repo) {
  const { config } = repo;
  const consultas = ctx.args.length ? ctx.args : [];
  const tags = typeof ctx.flags.tags === 'string' ? ctx.flags.tags : null;
  if (!consultas.length && !tags) throw errorUso('Uso: qach run "<feature o alias>" [más features…] [--tags expr] --target <local|browserstack> [--app <versión>] --dry-run');

  // 1. Resolver features
  const features = [];
  for (const q of consultas) {
    const r = buscarTests(repo, q);
    if (r.estado === 'ninguno') throw new QachError(EXIT.FALLA, `No encontré nada para "${q}".`);
    if (r.estado === 'ambiguo') {
      throw new QachError(EXIT.PREGUNTAR, `"${q}" es ambiguo:`, [
        ...r.candidatos.map((c, i) => `${i + 1}. ${c.ruta}${c.nombre ? ` — ${c.nombre}` : ''}`),
        'PREGUNTA: ¿Cuál querés correr? (pasá la ruta exacta)',
      ]);
    }
    features.push(r.candidatos[0].ruta);
  }

  // 2. Target y versión de app: se preguntan siempre (con default propuesto)
  const preguntas = [];
  const target = resolverTarget(config, ctx.flags.target);
  if (!target) {
    const opciones = Object.keys(config.targets).join(' / ') || '(sin targets)';
    preguntas.push(`¿Local o BrowserStack? Opciones: ${opciones} (default: ${config.targetDefault ?? '-'}) → --target <nombre>`);
  }
  let app = typeof ctx.flags.app === 'string' ? ctx.flags.app : null;
  if (app === 'default') app = config.app.default;
  // Catálogo de versiones: traduce el nombre al valor real y frena las marcadas como malas para ese test.
  const version = app ? (config.app.versiones?.[app] ?? Object.values(config.app.versiones ?? {}).find((v) => v.valor === app)) : null;
  if (version) {
    const pedido = normalizar([...consultas, ...features, tags ?? ''].join(' '));
    const choque = [version.evitarPara ?? []].flat().find((p) => pedido.includes(normalizar(p)));
    if (choque && !ctx.flags.forzar) {
      throw errorPreguntar(
        [`¿Otra versión con --app <versión>, o la forzamos con --forzar? Disponibles: ${Object.keys(config.app.versiones).join(', ')}`],
        `La versión ${app} está marcada para evitar en "${choque}"${version.nota ? `: ${version.nota}` : ''}.`,
      );
    }
    app = version.valor ?? app;
  }
  if (config.app.requerida && !app) preguntas.push(`¿Versión de app? (default: ${config.app.default ?? 'sin default'}) → --app <versión> o --app default`);
  if (preguntas.length) throw errorPreguntar(preguntas, 'Antes de armar el plan necesito:');

  // 3. Presupuesto y fallas repetidas
  chequearPresupuesto(repo, { features: features.length ? features : ['(tags)'], target, forzar: Boolean(ctx.flags.forzar) });

  // 4. Plan con ids de corrida ya asignados (el comando mostrado es exactamente el que se lanza)
  const ahora = ctx.ahora();
  const unidades = features.length ? features.map((f) => [f]) : [[]];
  const plan = {
    id: idCorto('p'),
    creado: ahora.toISOString(),
    vence: new Date(ahora.getTime() + VIGENCIA_PLAN_MS).toISOString(),
    target,
    app,
    tags,
    forzar: Boolean(ctx.flags.forzar),
    huella: huella(repo, target, features),
    corridas: unidades.map((specs) => {
      const id = idCorto('r');
      const feature = specs[0] ?? `tags ${tags}`;
      // Etiqueta interna de la corrida: sin la app (puede ser un id interno, como bs://…). El nombre visible del build es el del repo.
      const build = `qach ${slug(path.basename(String(feature).split(/:(?=\d+$)/)[0]).replace(/\.feature$|\.(spec|test)\..*$/, ''))} ${id}`;
      return { id, feature, specs, build };
    }),
  };
  plan.corridas = armarCorridas(repo, plan);
  escribirJson(path.join(repo.rutas.planes, `${plan.id}.json`), plan);

  const loteId = loteActivoId(repo);
  const enLote = loteId ? corridasDeLote(repo, loteId) : [];
  const variables = [config.app.variable && app ? `${config.app.variable}=${app}` : null].filter(Boolean);
  const ceremonia = pasosCeremonia(repo, target);
  const lineas = [
    `Plan ${plan.id} · vence ${horaCorta(new Date(plan.vence))} (10 min)`,
    loteId
      ? `Se suma al lote ${loteId} (${enLote.filter((c) => c.estado === 'corriendo').length} corriendo, ${enLote.filter((c) => c.estado === 'en-cola').length} en cola) · mismo reporte`
      : 'Lote nuevo',
    ...plan.corridas.flatMap((c, i) => [`${i + 1}. ${c.id} ${c.feature} → ${target}${app ? ` · app ${app}` : ''}${tags ? ` · tags ${tags}` : ''}`, `   ${mostrarComando(c.argv)}`]),
    `Solo para esta corrida: ${variables.length ? variables.join(' · ') : 'sin variables extra'} · Allure y logs propios; el build lo nombra la conf del repo (nunca toca .env)`,
    ...(ceremonia.length ? [`Ceremonia al lanzar: ${ceremonia.join(', ')}`] : []),
    `Con el sí del usuario: qach run --plan ${plan.id}`,
  ];
  return { codigo: EXIT.OK, lineas };
}

export function asegurarSupervisor(ctx, repo, loteId) {
  const lote = leerLote(repo, loteId);
  if (supervisorVivo(lote)) return lote.supervisor.pid;
  return lanzarDesacoplado(process.execPath, [path.join(ctx.kitDir, 'bin', 'qach.js'), '__supervisar', loteId], { cwd: repo.raiz, env: ctx.env });
}

async function lanzarPlan(ctx, repo, planId) {
  const rutaPlan = path.join(repo.rutas.planes, `${planId}.json`);
  const plan = leerJson(rutaPlan);
  if (!plan) throw new QachError(EXIT.FALLA, `No existe el plan ${planId} (¿ya se lanzó?). Armá uno nuevo con --dry-run.`);
  if (Date.parse(plan.vence) < ctx.ahora().getTime()) {
    borrar(rutaPlan);
    throw new QachError(EXIT.FALLA, `El plan ${planId} venció. Armá uno nuevo con --dry-run y volvé a pedir el sí.`);
  }
  const features = plan.corridas.map((c) => c.specs[0]).filter(Boolean);
  if (huella(repo, plan.target, features) !== plan.huella) {
    borrar(rutaPlan);
    throw new QachError(EXIT.FALLA, 'Cambió la conf o el feature desde el dry-run. Armá un plan nuevo y volvé a pedir el sí.');
  }
  chequearPresupuesto(repo, { features: features.length ? features : ['(tags)'], target: plan.target, forzar: plan.forzar });
  const ceremonia = correrCeremonia(repo, plan.target);

  const lote = conLock(repo.rutas.runs, () => {
    const corridas = plan.corridas.map((c) => ({ id: c.id, plan: plan.id, feature: c.feature, specs: c.specs, tags: plan.tags, target: plan.target, app: plan.app, build: c.build }));
    const l = agregarAlLote(repo, corridas, ctx.ahora());
    // Ahora que hay lote: comando, variables y conf envoltorio definitivos de cada corrida
    for (const c of corridas) {
      const dir = rutaCorrida(repo, l.id, c.id);
      const allureDir = path.join(dir, 'allure-results');
      const logsDir = path.join(dir, 'logs');
      const cmd = prepararComando({ repo, target: plan.target, specs: c.specs, tags: plan.tags, runId: c.id, allureDir, build: c.build, app: plan.app, logsDir });
      if (cmd.wrapper) escribirTexto(path.join(repo.raiz, cmd.wrapper.ruta), cmd.wrapper.contenido);
      const run = leerJson(path.join(dir, 'run.json'));
      escribirJson(path.join(dir, 'run.json'), { ...run, argv: cmd.argv, env: cmd.env, wrapper: cmd.wrapper?.ruta ?? null });
    }
    return l;
  });
  borrar(rutaPlan);
  asegurarSupervisor(ctx, repo, lote.id);
  return {
    codigo: EXIT.OK,
    lineas: [
      `Lanzado en segundo plano (lote ${lote.id}): ${plan.corridas.map((c) => `${c.id} ${path.basename(c.feature)}`).join(', ')} · ${plan.target}${plan.app ? ` · app ${plan.app}` : ''}`,
      ...(ceremonia.length ? [`Ceremonia OK: ${ceremonia.join(', ')}`] : []),
      'Te llega una notificación del sistema al terminar. No consultes en loop: "¿cómo va?" = un solo qach status.',
    ],
  };
}

function reanudar(ctx, repo) {
  const loteId = loteActivoId(repo);
  if (!loteId) return { codigo: EXIT.OK, lineas: ['No hay lote activo.'] };
  const lote = leerLote(repo, loteId);
  if (supervisorVivo(lote)) return { codigo: EXIT.OK, lineas: [`El supervisor del lote ${loteId} ya está corriendo.`] };
  lote.supervisor = null;
  guardarLote(repo, lote);
  asegurarSupervisor(ctx, repo, loteId);
  return { codigo: EXIT.OK, lineas: [`Supervisor del lote ${loteId} reanudado.`] };
}

export default async function run(ctx) {
  const repo = contextoRepo(ctx.cwd);
  if (ctx.flags.reanudar) return reanudar(ctx, repo);
  if (typeof ctx.flags.plan === 'string') return lanzarPlan(ctx, repo, ctx.flags.plan);
  if (!ctx.flags['dry-run']) {
    throw errorUso('Primero el dry-run: qach run "<feature>" --target <t> [--app <v>] --dry-run. Con el sí del usuario: qach run --plan <id>.');
  }
  if (!existe(repo.rutas.planes)) throw errorUso('Falta .qach/planes: corré qach install.');
  return prepararPlan(ctx, repo);
}
