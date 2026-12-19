// qach coverage "<paso>" ["<paso>" …] | --file borrador.feature | --summary [--set <KEY> --cases <K1,K2,…>]
// Para cada paso busca: step definition reutilizable (camino), escenarios que ya lo usan (posible objeto de prueba)
// o pasos parecidos. La decisión final (redundante / extiende / nuevo) la toma qach-designer.
// --summary: escenarios activos y excluidos por tag de feature, y el % automatizado de cada test set registrado o pasado.
import fs from 'node:fs';
import path from 'node:path';
import { contextoRepo } from '../config.js';
import { cargarFeatures, parsearFeature, variantes, unidades, evaluarTags } from '../gherkin.js';
import { cargarSteps, buscarDefiniciones, textoConcreto } from '../steps.js';
import { leerTexto, leerJson, existe } from '../util/fs.js';
import { normalizar, tokens } from '../util/texto.js';
import { EXIT, errorUso } from '../salida.js';

const jaccard = (a, b) => {
  const A = new Set(tokens(a));
  const B = new Set(tokens(b));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
};

// Tags que, sin tags en el target por defecto, marcan un escenario como no activo.
const PENDIENTES = ['@wip', '@pending', '@skip', '@ignore', '@manual', '@todo', '@disabled'];

function testSetsRegistrados(repo) {
  const sets = new Map();
  const dir = repo.rutas.casos;
  for (const f of existe(dir) ? fs.readdirSync(dir).filter((x) => x.endsWith('.json')) : []) {
    const r = leerJson(path.join(dir, f), null);
    if (!r?.testSet?.key) continue;
    const s = sets.get(r.testSet.key) ?? { key: r.testSet.key, nombre: r.testSet.nombre ?? null, casos: new Set() };
    for (const c of r.casos ?? []) s.casos.add(c);
    sets.set(r.testSet.key, s);
  }
  return sets;
}

function resumenCobertura(ctx, repo) {
  const c = repo.config;
  const target = c.targets[c.targetDefault] ?? null;
  const expr = target?.tags ?? null;
  const activo = expr ? (tags) => evaluarTags(expr, tags) !== false : (tags) => !tags.some((t) => PENDIENTES.includes(t.toLowerCase()));
  const criterio = expr ? `tags del target ${c.targetDefault}: ${expr}` : `sin tags en el target: no activos los ${PENDIENTES.join(' ')}`;
  const features = cargarFeatures(repo.raiz, c.rutas.features);
  const todas = features.flatMap((f) => unidades(f).map((u) => ({ ...u, ruta: f.ruta, featureTags: f.tags, activo: activo(u.tags) })));
  const nActivos = todas.filter((u) => u.activo).length;
  const lineas = [`Escenarios: ${todas.length} en ${features.length} features (Outline expandido) · ${nActivos} activos · ${todas.length - nActivos} excluidos (${criterio})`];

  // Por tag de feature con forma de key (suele ser el test set o la historia).
  const reKey = new RegExp(`^@(${c.jira.patronKey})$`);
  const porTag = new Map();
  for (const u of todas) {
    for (const t of u.featureTags.filter((x) => reKey.test(x))) {
      const g = porTag.get(t) ?? { total: 0, activos: 0, features: new Set() };
      g.total++;
      if (u.activo) g.activos++;
      g.features.add(u.ruta);
      porTag.set(t, g);
    }
  }
  if (porTag.size) {
    lineas.push('Por tag de feature:');
    const orden = [...porTag.entries()].sort((a, b) => b[1].total - a[1].total);
    for (const [t, g] of orden.slice(0, 12)) lineas.push(`  ${t}: ${g.total} escenarios · ${g.activos} activos · ${g.total - g.activos} excluidos${g.features.size > 1 ? ` · ${g.features.size} features` : ''}`);
    if (orden.length > 12) lineas.push(`  … y ${orden.length - 12} tags más`);
  }

  // % automatizado por test set: los registrados (qach cases register) o el que se pasa con --set y --cases.
  const sets = testSetsRegistrados(repo);
  if (typeof ctx.flags.set === 'string') {
    const key = ctx.flags.set.toUpperCase();
    const casos = typeof ctx.flags.cases === 'string' ? ctx.flags.cases.split(',').map((k) => k.trim().toUpperCase()).filter(Boolean) : [];
    if (!casos.length) throw errorUso('Con --set van las keys de sus test cases: qach coverage --summary --set ABC-200 --cases ABC-201,ABC-202');
    sets.clear();
    sets.set(key, { key, nombre: null, casos: new Set(casos) });
  }
  if (sets.size) {
    lineas.push('Por test set (automatizado = algún escenario con el tag @KEY del caso):');
    for (const s of [...sets.values()].slice(0, 12)) {
      const casos = [...s.casos];
      const usos = casos.map((k) => ({ k, us: todas.filter((u) => u.tags.includes(`@${k}`)) }));
      const auto = usos.filter((x) => x.us.length);
      const activos = auto.filter((x) => x.us.some((u) => u.activo));
      const faltan = usos.filter((x) => !x.us.length).map((x) => x.k);
      const pct = casos.length ? Math.round((auto.length * 100) / casos.length) : 0;
      lineas.push(
        `  ${s.key}${s.nombre ? ` ${s.nombre}` : ''}: ${auto.length}/${casos.length} automatizados (${pct} %) · ${activos.length} activos${auto.length - activos.length ? ` · ${auto.length - activos.length} solo en excluidos` : ''}${faltan.length ? ` · sin automatizar: ${faltan.slice(0, 6).join(', ')}${faltan.length > 6 ? ` y ${faltan.length - 6} más` : ''}` : ''}`,
      );
    }
  } else {
    lineas.push('Sin test sets registrados: para el % por test set, pasá sus casos (qach coverage --summary --set <KEY> --cases <K1,K2,…>) o registralos con qach cases register.');
  }
  return { codigo: EXIT.OK, lineas };
}

export default async function cobertura(ctx) {
  const repo = contextoRepo(ctx.cwd);
  if (ctx.flags.summary) return resumenCobertura(ctx, repo);
  let pasos = ctx.args;
  if (typeof ctx.flags.file === 'string') {
    const f = parsearFeature(leerTexto(path.resolve(ctx.cwd, ctx.flags.file), ''), ctx.flags.file);
    pasos = [...f.fondo, ...f.escenarios.flatMap((e) => variantes(e)[0]?.pasos ?? e.pasos)].map((p) => p.texto);
  }
  if (!pasos.length) throw errorUso('Uso: qach coverage "<paso 1>" "<paso 2>" …  |  qach coverage --file <borrador.feature>  |  qach coverage --summary');
  const features = cargarFeatures(repo.raiz, repo.config.rutas.features);
  const { defs } = cargarSteps(repo.raiz, repo.config.rutas.steps);
  const usos = []; // { texto, ruta, linea, escenario }
  for (const f of features) for (const e of f.escenarios) for (const p of [...f.fondo, ...e.pasos]) usos.push({ texto: textoConcreto(p.texto), ruta: f.ruta, linea: p.linea, escenario: e.nombre });

  const lineas = [];
  let sinCobertura = 0;
  pasos.forEach((texto, i) => {
    const t = textoConcreto(texto);
    const encontrados = buscarDefiniciones(defs, t);
    const iguales = usos.filter((u) => normalizar(u.texto) === normalizar(t));
    const mismaDef = encontrados.length ? usos.filter((u) => buscarDefiniciones(encontrados, u.texto).length) : [];
    let linea;
    if (iguales.length) {
      const lugares = [...new Map(iguales.map((u) => [`${u.ruta}:${u.linea}`, u])).values()];
      linea = `objeto de prueba? mismo paso en ${iguales.length} escenario(s): ${lugares
        .slice(0, 3)
        .map((u) => `${u.ruta}:${u.linea} (${iguales.filter((x) => x.ruta === u.ruta && x.linea === u.linea).length > 1 ? 'Background' : u.escenario})`)
        .join(' · ')}`;
    } else if (encontrados.length) {
      linea = `camino: ${encontrados.map((d) => `${d.ruta}:${d.linea}`).join(' y ')}${mismaDef.length ? ` · usado en ${mismaDef.length} paso(s), ej. ${mismaDef[0].ruta}:${mismaDef[0].linea}` : ' · sin uso todavía'}`;
    } else {
      sinCobertura++;
      const parecidos = usos
        .map((u) => ({ u, s: jaccard(u.texto, t) }))
        .filter((x) => x.s >= 0.5)
        .sort((a, b) => b.s - a.s)
        .slice(0, 2);
      linea = `sin cobertura${parecidos.length ? ` · parecidos: ${parecidos.map((x) => `"${x.u.texto}" ${x.u.ruta}:${x.u.linea}`).join(' · ')}` : ''}`;
    }
    lineas.push(`${i + 1}. "${texto}" → ${linea}`);
  });
  lineas.unshift(`Cobertura de ${pasos.length} pasos (${sinCobertura} sin cobertura). La decisión redundant / extends / new la toma qach-designer.`);
  return { codigo: EXIT.OK, lineas, completo: true };
}
