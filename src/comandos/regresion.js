// qach regresion [estado] | jql | preparar | mostrar | aplicado --key <TP> | checklist | nucleo [lista|agregar|quitar]
// Arranque del ciclo de regresión del sprint. El CLI no habla con Jira: el agente trae las historias por MCP
// (o el usuario las pasa) y el CLI arma la selección, el borrador del test plan y el checklist.
import fs from 'node:fs';
import path from 'node:path';
import { contextoRepo, guardarConfig } from '../config.js';
import { leerJson, escribirJson, escribirTexto, leerTexto, existe } from '../util/fs.js';
import { fechaCorta, rellenar } from '../util/texto.js';
import { leerPlantilla } from '../plantillas.js';
import { EXIT, errorUso, errorPreguntar } from '../salida.js';

const PRIORIDAD = { alta: 0, media: 1, baja: 2 };
const lista = (v) => (typeof v === 'string' ? v.split(',').map((k) => k.trim().toUpperCase()).filter(Boolean) : []);
const aplicar = (patron, valores) => String(patron ?? '').replace(/\{(\w+)\}/g, (t, k) => (valores[k] != null ? valores[k] : t));
const carpetaVersion = (v) => String(v).replace(/[^\w.-]+/g, '-');

function ciclos(repo) {
  if (!existe(repo.rutas.regresion)) return [];
  return fs
    .readdirSync(repo.rutas.regresion)
    .map((d) => leerJson(path.join(repo.rutas.regresion, d, 'plan.json')))
    .filter(Boolean)
    .sort((a, b) => String(a.creado).localeCompare(String(b.creado)));
}

function cicloPedido(repo, version) {
  const todos = ciclos(repo);
  const c = version ? todos.find((x) => x.version === version) : todos.at(-1);
  if (!c) throw errorUso(version ? `No hay ciclo de regresión para la versión ${version}.` : 'No hay ciclo de regresión armado. Empezá con: qach regresion preparar --version <v> --sprint "<sprint>"');
  return c;
}

const rutaPlan = (repo, version) => path.join(repo.rutas.regresion, carpetaVersion(version));

function normalizarHistorias(datos) {
  const arr = Array.isArray(datos) ? datos : datos?.historias ?? [];
  return arr
    .map((h) => ({
      key: String(h.key ?? '').toUpperCase(),
      resumen: h.resumen ?? h.summary ?? '',
      estado: h.estado ?? h.status ?? null,
      testSets: (h.testSets ?? []).map((t) => ({ key: String(t.key ?? '').toUpperCase(), nombre: t.nombre ?? t.summary ?? '', casos: Number.isFinite(t.casos) ? t.casos : null })),
    }))
    .filter((h) => h.key);
}

function seleccionar(conf, historias, { incluir, excluir, previo }) {
  const items = new Map();
  const sumar = (t, prioridad, origen) => {
    if (!t.key) return;
    const x = items.get(t.key) ?? { key: t.key, nombre: t.nombre || '?', casos: t.casos ?? null, prioridad, origenes: [] };
    if (PRIORIDAD[prioridad] < PRIORIDAD[x.prioridad]) x.prioridad = prioridad;
    if (x.casos == null && t.casos != null) x.casos = t.casos;
    if (x.nombre === '?' && t.nombre) x.nombre = t.nombre;
    x.origenes.push(origen);
    items.set(t.key, x);
  };
  for (const h of historias) for (const t of h.testSets) sumar(t, 'alta', h.key);
  for (const n of conf.nucleo) sumar({ key: String(n.key).toUpperCase(), nombre: n.nombre, casos: n.casos ?? null }, n.prioridad in PRIORIDAD ? n.prioridad : 'media', 'núcleo');
  const conocidos = new Map([...(previo?.fuera ?? []), ...(previo?.excluidos ?? [])].map((x) => [x.key, x]));
  // Lo que el usuario pide incluir va primero y no se recorta; conserva sus orígenes (núcleo, historia).
  for (const k of incluir) {
    if (!items.has(k)) {
      const conocido = conocidos.get(k);
      for (const o of conocido?.origenes ?? []) if (o !== 'manual') sumar({ ...conocido, key: k }, conocido.prioridad ?? 'media', o);
      if (!items.has(k)) items.set(k, { key: k, nombre: conocido?.nombre ?? '?', casos: conocido?.casos ?? null, prioridad: 'alta', origenes: [] });
    }
    sumar({ key: k }, 'alta', 'manual');
    items.get(k).forzado = true;
  }
  const excluidos = excluir.filter((k) => items.has(k)).map((k) => items.get(k));
  for (const k of excluir) items.delete(k);

  const orden = [...items.values()].sort(
    (a, b) => Number(Boolean(b.forzado)) - Number(Boolean(a.forzado)) || PRIORIDAD[a.prioridad] - PRIORIDAD[b.prioridad] || Number(a.origenes.includes('núcleo')) - Number(b.origenes.includes('núcleo')) || (a.casos ?? 0) - (b.casos ?? 0),
  );
  const tope = conf.capacidad?.casosPorDia ? conf.capacidad.dias * conf.capacidad.casosPorDia : null;
  const elegidos = [];
  const fuera = [];
  let total = 0;
  for (const x of orden) {
    if (tope != null && !x.forzado && total + (x.casos ?? 0) > tope) fuera.push(x);
    else {
      elegidos.push(x);
      total += x.casos ?? 0;
    }
  }
  return { elegidos, fuera, excluidos, total, tope };
}

const tablaHistorias = (hs) =>
  hs.length ? ['| Historia | Resumen | Test sets |', '|---|---|---|', ...hs.map((h) => `| ${h.key} | ${h.resumen.replace(/\|/g, '/')} | ${h.testSets.map((t) => t.key).join(', ') || '—'} |`)].join('\n') : '_Sin historias en este ciclo._';
const tablaSets = (xs) =>
  xs.length
    ? ['| Test set | Nombre | Casos | Prioridad | Origen |', '|---|---|---|---|---|', ...xs.map((x) => `| ${x.key} | ${x.nombre} | ${x.casos ?? '?'} | ${x.prioridad} | ${x.origenes.join(', ')} |`)].join('\n')
    : '_Ninguno._';

export default async function regresion(ctx) {
  const repo = contextoRepo(ctx.cwd);
  const conf = repo.config.regresion;
  const [accion = 'estado', ...resto] = ctx.args;

  if (accion === 'jql') {
    if (!conf.jql)
      throw errorPreguntar(
        ['regresion.jql — ¿Qué JQL trae las historias del ciclo? Ej.: project = {proyecto} AND sprint in openSprints() AND status = "<estado del tablero>" → qach config set regresion.jql "<jql>"'],
        'Falta la JQL del tablero para la regresión',
      );
    const jql = aplicar(conf.jql, { proyecto: repo.config.jira.proyecto || null, sprint: ctx.flags.sprint, version: ctx.flags.version });
    const faltan = [...jql.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    if (faltan.length) throw errorPreguntar(faltan.map((f) => `La JQL usa {${f}}: pasalo con --${f === 'proyecto' ? 'proyecto o qach config set jira.proyecto ABC' : f}`), 'Faltan datos para la JQL');
    return { codigo: EXIT.OK, lineas: [jql, 'Traé key, summary, status e issuelinks (test sets con key, nombre y cantidad de casos) y pasalos a qach regresion preparar.'] };
  }

  if (accion === 'preparar') {
    const version = typeof ctx.flags.version === 'string' ? ctx.flags.version : repo.config.app.default;
    if (!version) throw errorPreguntar(['¿Qué versión de app entra en esta regresión? → qach regresion preparar --version <v>'], 'Falta la versión');
    const previo = leerJson(path.join(rutaPlan(repo, version), 'plan.json'));
    const entrada = (await ctx.stdin()).trim();
    let historias;
    if (entrada) {
      try {
        historias = normalizarHistorias(JSON.parse(entrada));
      } catch {
        throw errorUso('qach regresion preparar espera JSON por stdin: {"historias":[{"key":"ABC-120","resumen":"…","testSets":[{"key":"ABC-300","nombre":"…","casos":8}]}]}');
      }
    } else historias = previo?.historias ?? [];
    const sprint = typeof ctx.flags.sprint === 'string' ? ctx.flags.sprint : previo?.sprint ?? '-';
    // --incluir / --excluir se acumulan entre corridas de preparar; el último pedido manda.
    const inc = lista(ctx.flags.incluir);
    const exc = lista(ctx.flags.excluir);
    const incluir = [...new Set([...(previo?.incluir ?? []), ...inc])].filter((k) => !exc.includes(k));
    const excluir = [...new Set([...(previo?.excluir ?? []), ...exc])].filter((k) => !inc.includes(k));
    const sel = seleccionar(conf, historias, { incluir, excluir, previo });
    const sinCasos = historias.filter((h) => !h.testSets.length);
    const titulo = aplicar(conf.titulo, { version, sprint });
    const etiqueta = aplicar(conf.version.formato, { version });
    const etiquetas = [...conf.etiquetas, ...(conf.version.campo === 'labels' ? [etiqueta] : [])];
    const fixVersion = conf.version.campo === 'fixVersions' ? etiqueta : null;
    const capacidad = sel.tope != null ? `${sel.tope} casos (${conf.capacidad.dias} días × ${conf.capacidad.casosPorDia})` : `${conf.capacidad.dias} días (sin tope de casos configurado)`;
    const descripcion = rellenar(leerPlantilla(repo, ctx.kitDir, 'test-plan').texto, {
      titulo,
      version,
      sprint,
      fecha: fechaCorta(ctx.ahora()),
      historias: tablaHistorias(historias),
      testSets: tablaSets(sel.elegidos),
      totalCasos: sel.total,
      capacidad,
      fuera: sel.fuera.length ? sel.fuera.map((x) => `- ${x.key} ${x.nombre} (${x.casos ?? '?'} casos, ${x.prioridad})`).join('\n') : '_Nada quedó afuera._',
      sinCasos: sinCasos.length ? sinCasos.map((h) => `- ${h.key} ${h.resumen}: armar test set y test cases antes de ejecutarla.`).join('\n') : '_Todas tienen test set._',
    });
    const plan = {
      version,
      sprint,
      titulo,
      proyecto: repo.config.jira.proyecto || null,
      tipo: repo.config.jira.tipos.testPlan,
      tipoLink: repo.config.jira.tipoLink,
      etiquetas,
      fixVersion,
      historias,
      seleccion: sel.elegidos,
      fuera: sel.fuera,
      excluidos: sel.excluidos,
      incluir,
      excluir,
      totalCasos: sel.total,
      creado: previo?.creado ?? ctx.ahora().toISOString(),
      actualizado: ctx.ahora().toISOString(),
      key: previo?.key ?? null,
      linkeadas: previo?.linkeadas ?? [],
    };
    const dir = rutaPlan(repo, version);
    escribirJson(path.join(dir, 'plan.json'), plan);
    escribirTexto(path.join(dir, 'plan.md'), descripcion.trimEnd() + '\n');
    const lineas = [
      `Borrador del test plan: ${titulo}`,
      `Tipo ${plan.tipo} · proyecto ${plan.proyecto ?? '?'} · etiquetas: ${etiquetas.join(', ')}${fixVersion ? ` · fixVersion ${fixVersion}` : ''}`,
      `Historias a linkear (${historias.length}, link "${plan.tipoLink}"): ${historias.map((h) => h.key).join(', ') || '—'}`,
      `Test sets (${sel.elegidos.length} · ${sel.total} casos · capacidad ${capacidad}):`,
      ...sel.elegidos.map((x) => `  ${x.key} ${x.nombre} · ${x.casos ?? '?'} casos · ${x.prioridad} · ${x.origenes.join(', ')}`),
      ...(sel.fuera.length ? [`Fuera por capacidad (${sel.fuera.length}): ${sel.fuera.map((x) => `${x.key} (${x.casos ?? '?'})`).join(', ')} → para sumar uno: --incluir <KEY>`] : []),
      ...(sinCasos.length ? [`Historias sin test set (${sinCasos.length}): ${sinCasos.map((h) => h.key).join(', ')} → regla: armar los casos antes de ejecutarlas`] : []),
      `Descripción completa: qach regresion mostrar · ajustes: --incluir K1,K2 / --excluir K3`,
      'Con el sí del usuario: crear el test plan, linkear las historias y después qach regresion aplicado --key <TP> --linkeadas <K1,K2,…>',
    ];
    if (!plan.proyecto) {
      lineas.push('PREGUNTA: ¿En qué proyecto de Jira se crea el test plan? → qach config set jira.proyecto ABC');
      return { codigo: EXIT.PREGUNTAR, lineas, completo: true };
    }
    return { codigo: EXIT.OK, lineas, completo: true };
  }

  if (accion === 'mostrar') {
    const c = cicloPedido(repo, ctx.flags.version);
    return { codigo: EXIT.OK, completo: true, lineas: leerTexto(path.join(rutaPlan(repo, c.version), 'plan.md'), '').trimEnd().split('\n') };
  }

  if (accion === 'aplicado') {
    const key = typeof ctx.flags.key === 'string' ? ctx.flags.key.toUpperCase() : null;
    if (!key) throw errorUso('Uso: qach regresion aplicado --key <KEY del test plan> [--linkeadas K1,K2] [--version v]');
    const c = cicloPedido(repo, ctx.flags.version);
    c.key = key;
    c.aplicado = ctx.ahora().toISOString();
    c.linkeadas = [...new Set([...(c.linkeadas ?? []), ...lista(ctx.flags.linkeadas)])];
    escribirJson(path.join(rutaPlan(repo, c.version), 'plan.json'), c);
    return { codigo: EXIT.OK, lineas: [`Test plan ${key} registrado para la versión ${c.version} (${c.linkeadas.length}/${c.historias.length} historias linkeadas).`, 'Lo que falta: qach regresion checklist'] };
  }

  if (accion === 'checklist') {
    const c = cicloPedido(repo, ctx.flags.version);
    const faltanLinks = c.historias.map((h) => h.key).filter((k) => !c.linkeadas.includes(k));
    const sinCasos = c.historias.filter((h) => !h.testSets.length);
    const lineas = [
      `Regresión ${c.version}${c.sprint !== '-' ? ` · ${c.sprint}` : ''}:`,
      c.key ? `✔ Test plan ${c.key} creado (${c.titulo}) · etiquetas: ${c.etiquetas.join(', ')}${c.fixVersion ? ` · fixVersion ${c.fixVersion}` : ''}` : '☐ Crear el test plan (borrador listo: qach regresion mostrar)',
      faltanLinks.length ? `☐ Linkear al test plan: ${faltanLinks.join(', ')}` : `✔ ${c.historias.length} historias linkeadas`,
    ];
    if (repo.config.xray.modo !== 'manual') lineas.push(`⚠ xray.modo "${repo.config.xray.modo}" todavía no está implementado: sigue el checklist manual.`);
    lineas.push(
      `☐ En Xray: agregar al test plan ${c.key ?? '<TP>'} los test sets: ${c.seleccion.map((x) => `${x.key} (${x.nombre}, ${x.casos ?? '?'} casos)`).join(' · ') || '—'}`,
      '☐ En Xray: crear la ejecución del ciclo (Test Execution), si el equipo la usa.',
      ...(sinCasos.length ? [`☐ Historias sin test set: ${sinCasos.map((h) => h.key).join(', ')} → armar los casos (análisis → test set y test cases) antes de ejecutarlas.`] : []),
      ...(c.key ? [`Para la evidencia de las corridas del ciclo: qach jira ${c.key}`] : []),
    );
    return { codigo: EXIT.OK, completo: true, lineas };
  }

  if (accion === 'nucleo') {
    const [sub = 'lista', key, ...nombre] = resto;
    const crudo = structuredClone(repo.crudo);
    crudo.regresion = { ...(crudo.regresion ?? {}) };
    const actual = crudo.regresion.nucleo ?? conf.nucleo;
    if (sub === 'lista') {
      if (!actual.length) return { codigo: EXIT.OK, lineas: ['El núcleo de regresión está vacío. Cargalo una vez: qach regresion nucleo agregar <KEY> "<nombre>" --casos <n> --prioridad alta|media|baja'] };
      const total = actual.reduce((s, n) => s + (n.casos ?? 0), 0);
      return { codigo: EXIT.OK, lineas: [`Núcleo (${actual.length} test sets · ${total} casos):`, ...actual.map((n) => `  ${n.key} ${n.nombre} · ${n.casos ?? '?'} casos · ${n.prioridad ?? 'media'}`)] };
    }
    if (sub === 'agregar') {
      if (!key || !nombre.length) throw errorUso('Uso: qach regresion nucleo agregar <KEY> "<nombre>" [--casos n] [--prioridad alta|media|baja]');
      const prioridad = typeof ctx.flags.prioridad === 'string' && ctx.flags.prioridad in PRIORIDAD ? ctx.flags.prioridad : 'media';
      const casos = ctx.flags.casos != null && Number.isFinite(Number(ctx.flags.casos)) ? Number(ctx.flags.casos) : null;
      crudo.regresion.nucleo = [...actual.filter((n) => n.key !== key.toUpperCase()), { key: key.toUpperCase(), nombre: nombre.join(' '), casos, prioridad }];
      guardarConfig(repo, crudo);
      return { codigo: EXIT.OK, lineas: [`Núcleo: ${key.toUpperCase()} ${nombre.join(' ')} (${casos ?? '?'} casos, ${prioridad}). Total: ${crudo.regresion.nucleo.length} test sets.`] };
    }
    if (sub === 'quitar') {
      if (!key) throw errorUso('Uso: qach regresion nucleo quitar <KEY>');
      crudo.regresion.nucleo = actual.filter((n) => n.key !== key.toUpperCase());
      guardarConfig(repo, crudo);
      return { codigo: EXIT.OK, lineas: [`Núcleo: quitado ${key.toUpperCase()}. Quedan ${crudo.regresion.nucleo.length} test sets.`] };
    }
    throw errorUso('Uso: qach regresion nucleo [lista] | agregar <KEY> "<nombre>" | quitar <KEY>');
  }

  if (accion === 'estado') {
    const todos = ciclos(repo);
    if (!todos.length) return { codigo: EXIT.OK, lineas: ['No hay ciclos de regresión armados. Para arrancar: "arranca la regresión" (skill qach-regresion).'] };
    return { codigo: EXIT.OK, lineas: todos.slice(-5).map((c) => `${c.version} · ${c.sprint} · ${c.key ?? 'sin crear'} · ${c.seleccion.length} test sets · ${c.totalCasos} casos · ${(c.linkeadas ?? []).length}/${c.historias.length} historias linkeadas`) };
  }
  throw errorUso('Uso: qach regresion [estado] | jql | preparar | mostrar | aplicado --key <TP> | checklist | nucleo');
}
