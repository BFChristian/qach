// qach run "<feature>" [--target <t>] [--app <v>] [--env <ambiente>] [--scenario "<texto>"] [--row N] --dry-run
//   → sin --target arma un plan por target y pregunta dónde; con --target, un solo plan. Muestra el comando exacto.
// qach run --plan <id>                                     → lanza ese plan en segundo plano (solo con el sí del usuario)
// qach run --resume                                        → vuelve a levantar el supervisor del lote activo
import path from 'node:path';
import fs from 'node:fs';
import { contextoRepo } from '../config.js';
import { buscarTests } from '../buscar.js';
import { prepararComando } from '../adaptadores/index.js';
import { chequearPresupuesto, correrCeremonia, pasosCeremonia } from '../presupuesto.js';
import { conLock, agregarAlLote, loteActivoId, leerLote, corridasDeLote, supervisorVivo, rutaCorrida, guardarLote } from '../lote.js';
import { parsearFeature, unidades, evaluarTags, combinarTags, cargarFeatures } from '../gherkin.js';
import { resolverVersion, versionPorDefecto, textoVersion, leerAmbiente } from '../entorno.js';
import { escribirJson, escribirTexto, leerJson, leerTexto, borrar, existe } from '../util/fs.js';
import { idCorto, sha1, horaCorta, mostrarComando, slug, normalizar, tokens } from '../util/texto.js';
import { lanzarDesacoplado } from '../util/proc.js';
import { EXIT, QachError, errorUso, errorPreguntar } from '../salida.js';

const VIGENCIA_PLAN_MS = 10 * 60 * 1000;
const MAX_TARGETS_PREGUNTA = 4;

function resolverTarget(config, pedido) {
  const nombres = Object.keys(config.targets);
  if (!pedido) return null;
  const p = pedido.toLowerCase();
  if (config.targets[p]) return p;
  if (['bs', 'browserstack', 'nube'].includes(p)) return nombres.find((n) => n.startsWith('browserstack')) ?? null;
  if (['local', 'loc'].includes(p)) return nombres.find((n) => n.startsWith('local')) ?? null;
  return nombres.find((n) => n.startsWith(p)) ?? null;
}

function huella(repo, target, features, ambiente) {
  const t = repo.config.targets[target];
  const conf = t?.conf ? leerTexto(path.join(repo.raiz, t.conf), '') : '';
  const contenidos = features.map((f) => leerTexto(path.join(repo.raiz, f.split(/:(?=\d+$)/)[0]), '')).join('\n');
  return sha1(JSON.stringify(t) + repo.config.app.variable + conf + contenidos + (ambiente?.texto ?? '')).slice(0, 16);
}

// Tags que se aplican en un target: en Cucumber, los del target y los pedidos a la vez; en el resto, los pedidos o los del target.
const tagsDe = (config, target, pedidos) => {
  const base = config.targets[target]?.tags ?? null;
  return config.stack === 'wdio-cucumber' ? combinarTags(base, pedidos) : pedidos ?? base;
};

// Variables solo para la corrida: las del target y las del ambiente (la de la app y las de qach van encima).
const variablesDe = (config, target, ambiente) => ({ ...(config.targets[target]?.variables ?? {}), ...(ambiente?.variables ?? {}) });

function armarCorridas(repo, plan, ambiente) {
  return plan.corridas.map((c) => {
    const allureDir = `.qach/runs/<lote>/${c.id}/allure-results`;
    const cmd = prepararComando({ repo, target: plan.target, specs: c.specs, tags: plan.tags, runId: c.id, allureDir, build: c.build, app: plan.app, logsDir: '', variables: variablesDe(repo.config, plan.target, ambiente) });
    return { ...c, argv: cmd.argv, wrapper: cmd.wrapper?.ruta ?? null };
  });
}

// --scenario "<texto>" y --row N: acota un feature a un escenario o a una fila de Examples (ruta:línea), sin que el agente lea el feature.
export function acotar(repo, feature, { escenario, fila }) {
  const [ruta] = feature.split(/:(?=\d+$)/);
  if (!ruta.endsWith('.feature')) throw errorUso('--scenario y --row son para features de Gherkin.');
  const f = parsearFeature(leerTexto(path.join(repo.raiz, ruta), ''), ruta);
  const filas = unidades(f);
  const listar = (escs) => escs.slice(0, 10).map((e, i) => `${i + 1}. ${e.nombre} (línea ${e.linea})`);
  let elegidos = f.escenarios;
  let porFila = [];
  if (escenario) {
    const ts = tokens(escenario);
    const coincide = (nombre) => ts.every((t) => normalizar(nombre).includes(t));
    elegidos = f.escenarios.filter((e) => coincide(e.nombre));
    if (!elegidos.length) {
      porFila = filas.filter((u) => coincide(u.nombre));
      elegidos = [...new Set(porFila.map((u) => u.escenario))];
    }
    if (!elegidos.length) {
      throw new QachError(EXIT.PREGUNTAR, `Ningún escenario de ${ruta} coincide con "${escenario}".`, [...listar(f.escenarios), 'PREGUNTA: ¿Cuál querés correr? (pasá un texto más preciso o ruta:línea)']);
    }
    if (elegidos.length > 1) {
      throw new QachError(EXIT.PREGUNTAR, `"${escenario}" coincide con ${elegidos.length} escenarios de ${ruta}:`, [...listar(elegidos), 'PREGUNTA: ¿Cuál querés correr? (pasá un texto más preciso o ruta:línea)']);
    }
  } else if (fila) {
    elegidos = f.escenarios.filter((e) => e.tipo === 'outline');
    if (elegidos.length !== 1) {
      throw new QachError(EXIT.PREGUNTAR, elegidos.length ? `${ruta} tiene ${elegidos.length} Scenario Outline:` : `${ruta} no tiene Scenario Outline.`, [...listar(elegidos), 'PREGUNTA: ¿De cuál? (sumá --scenario "<texto>")']);
    }
  }
  const e = elegidos[0];
  const deEste = filas.filter((u) => u.escenario === e);
  if (fila) {
    const n = Number(fila);
    if (e.tipo !== 'outline' || !Number.isInteger(n) || n < 1 || n > deEste.length) {
      throw errorUso(`--row va de 1 a ${e.tipo === 'outline' ? deEste.length : 0} en "${e.nombre}"${e.tipo === 'outline' ? '' : ' (no es un Scenario Outline)'}.`);
    }
    return { spec: `${ruta}:${deEste[n - 1].linea}`, nombre: deEste[n - 1].nombre };
  }
  const filasPedidas = porFila.filter((u) => u.escenario === e);
  if (filasPedidas.length === 1) return { spec: `${ruta}:${filasPedidas[0].linea}`, nombre: filasPedidas[0].nombre };
  if (filasPedidas.length > 1) {
    throw new QachError(EXIT.PREGUNTAR, `"${escenario}" coincide con ${filasPedidas.length} filas de "${e.nombre}":`, [
      ...filasPedidas.slice(0, 10).map((u) => `${deEste.indexOf(u) + 1}. ${u.nombre} (línea ${u.linea})`),
      'PREGUNTA: ¿Cuál? (sumá --row N)',
    ]);
  }
  return { spec: `${ruta}:${e.linea}`, nombre: e.nombre };
}

// Escenarios que va a correr un plan (filas de Examples incluidas), con los tags que se aplican. null si no son features.
function contarEscenarios(repo, specs, tags) {
  let lista;
  if (specs.length) {
    if (!specs.every((s) => /\.feature(:\d+)?$/.test(s))) return null;
    lista = specs.map((s) => {
      const [ruta, linea] = s.split(/:(?=\d+$)/);
      return { f: parsearFeature(leerTexto(path.join(repo.raiz, ruta), ''), ruta), linea: linea ? Number(linea) : null };
    });
  } else {
    if (repo.config.stack !== 'wdio-cucumber') return null;
    lista = cargarFeatures(repo.raiz, repo.config.rutas.features).map((f) => ({ f, linea: null }));
  }
  let n = 0;
  let aprox = false;
  for (const { f, linea } of lista) {
    for (const u of unidades(f)) {
      if (linea && u.linea !== linea && u.escenario.linea !== linea) continue;
      const ok = evaluarTags(tags, u.tags);
      if (ok === null) aprox = true;
      if (ok !== false) n++;
    }
  }
  return { n, aprox };
}

const textoEscenarios = (c) => (c ? `${c.aprox ? '~' : ''}${c.n} escenario${c.n === 1 ? '' : 's'}` : null);

function elegirVersion(ctx, repo, pedidoTexto) {
  const { config } = repo;
  const flag = typeof ctx.flags.app === 'string' ? ctx.flags.app : null;
  const version = flag && flag !== 'default' ? { ...resolverVersion(repo, flag), origen: 'pedida' } : versionPorDefecto(repo);
  if (!version) {
    if (config.app.requerida) throw errorPreguntar(['¿Con qué versión de app? → --app <versión>'], 'No hay versión de app: ni activa en .env ni app.default.');
    return null;
  }
  // Versiones marcadas como malas para ese test: se frenan salvo --force.
  const choque = [version.evitarPara ?? []].flat().find((x) => normalizar(pedidoTexto).includes(normalizar(x)));
  if (choque && !ctx.flags.force) {
    throw errorPreguntar(
      [`¿Otra versión con --app <versión>, o la forzamos con --force? Disponibles: ${Object.keys(config.app.versiones ?? {}).join(', ')}`],
      `La versión ${textoVersion(version)} está marcada para evitar en "${choque}"${version.nota ? `: ${version.nota}` : ''}.`,
    );
  }
  return version;
}

function crearPlan(ctx, repo, { target, features, pedidos, version, ambiente, grupo }) {
  const ahora = ctx.ahora();
  const unidadesPlan = features.length ? features.map((f) => [f]) : [[]];
  const tags = tagsDe(repo.config, target, pedidos);
  const plan = {
    id: idCorto('p'),
    grupo,
    creado: ahora.toISOString(),
    vence: new Date(ahora.getTime() + VIGENCIA_PLAN_MS).toISOString(),
    target,
    app: version?.valor ?? null,
    appNombre: version?.nombre ?? null,
    ambiente: ambiente?.nombre ?? null,
    tags,
    forzar: Boolean(ctx.flags.force),
    huella: huella(repo, target, features, ambiente),
    corridas: unidadesPlan.map((specs) => {
      const id = idCorto('r');
      const feature = specs[0] ?? `tags ${tags}`;
      // Etiqueta interna de la corrida: sin la app (puede ser un id interno, como bs://…). El nombre visible del build es el del repo.
      const build = `qach ${slug(path.basename(String(feature).split(/:(?=\d+$)/)[0]).replace(/\.feature$|\.(spec|test)\..*$/, ''))} ${id}`;
      return { id, feature, specs, build };
    }),
  };
  plan.corridas = armarCorridas(repo, plan, ambiente);
  plan.escenarios = contarEscenarios(repo, features, tags);
  escribirJson(path.join(repo.rutas.planes, `${plan.id}.json`), plan);
  return plan;
}

async function prepararPlan(ctx, repo) {
  const { config } = repo;
  const consultas = ctx.args.length ? ctx.args : [];
  const pedidos = typeof ctx.flags.tags === 'string' ? ctx.flags.tags : null;
  if (!consultas.length && !pedidos) throw errorUso('Uso: qach run "<feature o alias>" [más features…] [--tags expr] [--target <t>] [--app <versión>] [--env <ambiente>] [--scenario "<texto>"] [--row N] --dry-run');

  // 1. Features (y, si se pidió, un escenario o una fila)
  let features = [];
  let acotado = null;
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
  const escenario = typeof ctx.flags.scenario === 'string' ? ctx.flags.scenario : null;
  const fila = ctx.flags.row !== undefined ? String(ctx.flags.row) : null;
  if (escenario || fila) {
    if (features.length !== 1) throw errorUso('--scenario y --row van con un solo feature.');
    acotado = acotar(repo, features[0], { escenario, fila });
    features = [acotado.spec];
  }

  // 2. Versión de app (la activa en .env si no se pide otra) y ambiente
  const version = elegirVersion(ctx, repo, [...consultas, ...features, pedidos ?? ''].join(' '));
  const ambiente = leerAmbiente(repo, typeof ctx.flags.env === 'string' ? ctx.flags.env : null);

  // 3. Targets: el pedido, o uno por target para preguntar dónde en una sola pregunta
  const nombres = Object.keys(config.targets);
  if (!nombres.length) throw errorUso('No hay targets configurados: corré qach install.');
  let targets;
  if (ctx.flags.target) {
    const t = resolverTarget(config, String(ctx.flags.target));
    if (!t) throw errorUso(`No existe el target "${ctx.flags.target}". Targets: ${nombres.join(', ')}`);
    targets = [t];
  } else if (nombres.length > MAX_TARGETS_PREGUNTA) {
    throw errorPreguntar([`¿Dónde? Opciones: ${nombres.join(' / ')} (default: ${config.targetDefault ?? '-'}) → --target <nombre>`], 'Antes de armar el plan necesito:');
  } else targets = nombres;

  // 4. Presupuesto y fallas repetidas: un target frenado queda afuera; si quedan todos afuera, se frena.
  const frenados = [];
  const habilitados = [];
  for (const t of targets) {
    try {
      chequearPresupuesto(repo, { features: features.length ? features : ['(tags)'], target: t, forzar: Boolean(ctx.flags.force) });
      habilitados.push(t);
    } catch (e) {
      if (!(e instanceof QachError) || targets.length === 1 || !/^FRENO/.test(e.message)) throw e;
      frenados.push(`${t}: ${e.message}`);
    }
  }
  if (!habilitados.length) throw new QachError(EXIT.PRESUPUESTO, frenados[0]);

  // 5. Un plan por target, con ids de corrida ya asignados (el comando mostrado es exactamente el que se lanza)
  const grupo = idCorto('g');
  const planes = habilitados.map((target) => crearPlan(ctx, repo, { target, features, pedidos, version, ambiente, grupo }));

  const loteId = loteActivoId(repo);
  const enLote = loteId ? corridasDeLote(repo, loteId) : [];
  const nombreFeature = (() => {
    if (acotado) return `"${acotado.nombre}"`;
    if (features.length === 1 && features[0].split(/:(?=\d+$)/)[0].endsWith('.feature')) {
      const ruta = features[0].split(/:(?=\d+$)/)[0];
      const f = parsearFeature(leerTexto(path.join(repo.raiz, ruta), ''), ruta);
      return `"${f.nombre || path.basename(ruta)}"`;
    }
    return features.length ? `${features.length} archivos` : `los tests con tags ${pedidos}`;
  })();
  const textoApp = version ? `la app ${textoVersion(version)}${version.origen === 'pedida' ? '' : ` (${version.origen})`}` : null;
  const lineas = [
    loteId
      ? `Se suma al lote ${loteId} (${enLote.filter((c) => c.estado === 'corriendo').length} corriendo, ${enLote.filter((c) => c.estado === 'en-cola').length} en cola) · mismo reporte`
      : 'Lote nuevo',
  ];
  for (const plan of planes) {
    const ceremonia = pasosCeremonia(repo, plan.target);
    const fijas = Object.entries(config.targets[plan.target]?.variables ?? {}).map(([k, v]) => `${k}=${v}`);
    const variables = [...fijas, config.app.variable && plan.app ? `${config.app.variable}=${plan.app}` : null].filter(Boolean);
    lineas.push(
      `Plan ${plan.id} · ${plan.target} · vence ${horaCorta(new Date(plan.vence))} (10 min)`,
      ...plan.corridas.flatMap((c, i) => [
        `${i + 1}. ${c.id} ${c.feature} → ${plan.target}${plan.app ? ` · app ${plan.appNombre ?? plan.app}` : ''}${plan.tags ? ` · tags ${plan.tags}` : ''}${plan.escenarios ? ` · ${textoEscenarios(plan.escenarios)}` : ''}`,
        `   ${mostrarComando(c.argv)}`,
      ]),
      `   Solo para esta corrida: ${variables.length ? variables.join(' · ') : 'sin variables extra'}${ambiente ? ` · ambiente ${ambiente.nombre} (${Object.keys(ambiente.variables).join(', ') || 'sin variables'}; valores ocultos)` : ''} · Allure y logs propios (nunca toca .env)`,
      ...(ceremonia.length ? [`   Ceremonia al lanzar: ${ceremonia.join(', ')}`] : []),
    );
  }
  if (frenados.length) lineas.push(...frenados.map((f) => `Sin plan en ${f}`));
  const cuentas = [...new Set(planes.map((p) => textoEscenarios(p.escenarios)).filter(Boolean))];
  const detalle = [cuentas.length === 1 ? cuentas[0] : planes.map((p) => `${textoEscenarios(p.escenarios) ?? '?'} en ${p.target}`).join(', '), ambiente ? `ambiente ${ambiente.nombre}` : null]
    .filter(Boolean)
    .join(' · ');
  const que = `Corro ${nombreFeature}${detalle ? ` (${detalle})` : ''}${textoApp ? ` con ${textoApp}` : ''}`;
  if (planes.length === 1) {
    lineas.push(`Resumen: ${que} en ${planes[0].target}.`, `Con el sí del usuario: qach run --plan ${planes[0].id}`);
    return { codigo: EXIT.OK, lineas };
  }
  lineas.push(
    `PREGUNTA: ${que}. ¿${planes.map((p) => p.target).join(' o ')}?`,
    `La respuesta ya es el sí: qach run --plan <id> del target elegido (${planes.map((p) => `${p.target} → ${p.id}`).join(' · ')}).`,
  );
  return { codigo: EXIT.PREGUNTAR, lineas };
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
  const ambiente = plan.ambiente ? leerAmbiente(repo, plan.ambiente) : null;
  if (huella(repo, plan.target, features, ambiente) !== plan.huella) {
    borrar(rutaPlan);
    throw new QachError(EXIT.FALLA, 'Cambió la conf o el feature desde el dry-run. Armá un plan nuevo y volvé a pedir el sí.');
  }
  chequearPresupuesto(repo, { features: features.length ? features : ['(tags)'], target: plan.target, forzar: plan.forzar });
  const ceremonia = correrCeremonia(repo, plan.target);

  const lote = conLock(repo.rutas.runs, () => {
    const corridas = plan.corridas.map((c) => ({
      id: c.id,
      plan: plan.id,
      feature: c.feature,
      specs: c.specs,
      tags: plan.tags,
      target: plan.target,
      app: plan.app,
      appNombre: plan.appNombre ?? null,
      ambiente: plan.ambiente ?? null,
      build: c.build,
    }));
    const l = agregarAlLote(repo, corridas, ctx.ahora());
    // Ahora que hay lote: comando, variables y conf envoltorio definitivos de cada corrida
    for (const c of corridas) {
      const dir = rutaCorrida(repo, l.id, c.id);
      const allureDir = path.join(dir, 'allure-results');
      const logsDir = path.join(dir, 'logs');
      const cmd = prepararComando({ repo, target: plan.target, specs: c.specs, tags: plan.tags, runId: c.id, allureDir, build: c.build, app: plan.app, logsDir, variables: variablesDe(repo.config, plan.target, ambiente) });
      if (cmd.wrapper) escribirTexto(path.join(repo.raiz, cmd.wrapper.ruta), cmd.wrapper.contenido);
      const run = leerJson(path.join(dir, 'run.json'));
      escribirJson(path.join(dir, 'run.json'), { ...run, argv: cmd.argv, env: cmd.env, wrapper: cmd.wrapper?.ruta ?? null });
    }
    return l;
  });
  borrar(rutaPlan);
  // Los planes de los otros targets de la misma pregunta ya no sirven.
  if (plan.grupo) {
    for (const f of fs.readdirSync(repo.rutas.planes).filter((x) => x.endsWith('.json'))) {
      if (leerJson(path.join(repo.rutas.planes, f))?.grupo === plan.grupo) borrar(path.join(repo.rutas.planes, f));
    }
  }
  asegurarSupervisor(ctx, repo, lote.id);
  return {
    codigo: EXIT.OK,
    lineas: [
      `Lanzado en segundo plano (lote ${lote.id}): ${plan.corridas.map((c) => `${c.id} ${path.basename(c.feature)}`).join(', ')} · ${plan.target}${plan.app ? ` · app ${plan.appNombre ?? plan.app}` : ''}${plan.ambiente ? ` · ambiente ${plan.ambiente}` : ''}`,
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
  if (ctx.flags.resume) return reanudar(ctx, repo);
  if (typeof ctx.flags.plan === 'string') return lanzarPlan(ctx, repo, ctx.flags.plan);
  if (!ctx.flags['dry-run']) {
    throw errorUso('Primero el dry-run: qach run "<feature>" [--target <t>] [--app <v>] --dry-run. Con el sí del usuario: qach run --plan <id>.');
  }
  if (!existe(repo.rutas.planes)) throw errorUso('Falta .qach/planes: corré qach install.');
  return prepararPlan(ctx, repo);
}
