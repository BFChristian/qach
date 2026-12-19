import path from 'node:path';
import { contextoRepo, guardarConfig, mezclar, DEFAULTS, leerEstado, guardarEstado } from '../config.js';
import { detectar, preguntasPendientes, preguntasOpcionales, textoAllure } from '../detectar.js';
import { existe, asegurarDir, leerTexto, escribirTexto, escribirJson, rel } from '../util/fs.js';
import { agregarExclusiones } from '../util/git.js';
import { EXIT } from '../salida.js';
import { versionPorDefecto, textoVersion } from '../entorno.js';

export const EXCLUSIONES = ['.qach/', '.qach-*'];

const vacio = (v) => v == null || v === '' || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length);

function configInicial(det) {
  return {
    version: 1,
    stack: det.stack,
    plataforma: det.plataforma,
    rutas: det.rutas,
    confs: det.confs,
    targets: det.targets,
    targetDefault: det.targetDefault,
    app: det.app,
    alias: {},
    causas: [],
    glosario: {},
    ceremonia: [],
    presupuesto: { ...DEFAULTS.presupuesto },
    jira: { ...DEFAULTS.jira },
    allure: det.allure,
    wdio: det.wdio,
    protegidos: [...DEFAULTS.protegidos],
    compartidos: det.compartidos ?? [],
  };
}

// Completa solo lo que está vacío: nunca pisa lo que configuraste a mano.
function completar(crudo, det) {
  const out = structuredClone(crudo);
  const base = configInicial(det);
  for (const [k, v] of Object.entries(base)) {
    if (out[k] === undefined) out[k] = v;
    else if (typeof v === 'object' && v && !Array.isArray(v) && typeof out[k] === 'object' && out[k] && !Array.isArray(out[k])) {
      for (const [k2, v2] of Object.entries(v)) if (vacio(out[k][k2]) && !vacio(v2)) out[k][k2] = v2;
    } else if (vacio(out[k]) && !vacio(v)) out[k] = v;
  }
  return out;
}

export default async function install(ctx) {
  const repo = contextoRepo(ctx.cwd, { requerirConfig: false });
  const det = detectar(repo.raiz);
  const cambios = [];

  let crudo = repo.crudo;
  if (!crudo) {
    crudo = configInicial(det);
    guardarConfig(repo, crudo);
    cambios.push('creado .qach/config.json');
  } else {
    const completo = completar(crudo, det);
    if (JSON.stringify(completo) !== JSON.stringify(crudo)) {
      guardarConfig(repo, completo);
      cambios.push('completado .qach/config.json (sin pisar valores tuyos)');
    } else repo.config = mezclar(DEFAULTS, crudo);
  }

  for (const d of [repo.rutas.hooks, repo.rutas.runs, repo.rutas.planes, repo.rutas.jira, repo.rutas.auditorias]) {
    if (!existe(d)) asegurarDir(d);
  }
  const plantillas = path.join(ctx.kitDir, 'plantillas', 'repo');
  const archivos = [
    [repo.rutas.decisiones, leerTexto(path.join(plantillas, 'decisiones.md'))],
    [path.join(repo.rutas.hooks, 'usuarios.mjs'), leerTexto(path.join(plantillas, 'usuarios.mjs'))],
  ];
  for (const [destino, contenido] of archivos) {
    if (!existe(destino)) {
      escribirTexto(destino, contenido);
      cambios.push(`creado ${rel(repo.raiz, destino)}`);
    }
  }
  if (!existe(repo.rutas.titulos)) {
    escribirJson(repo.rutas.titulos, {});
    cambios.push('creado .qach/titulos.json');
  }
  if (agregarExclusiones(repo.raiz, EXCLUSIONES)) cambios.push('agregado .qach/ a .git/info/exclude');

  const c = repo.config;
  const version = versionPorDefecto(repo);
  const targets = Object.entries(c.targets).map(([n, t]) => `${n}(${t.paralelo ?? 1})${n === c.targetDefault ? '*' : ''}`);
  const lineas = [
    `Stack: ${c.stack} · plataforma: ${c.plataforma}`,
    `Targets: ${targets.join(' · ') || '(ninguno)'}${c.app.requerida ? ` · app: ${c.app.variable ?? '?'} = ${version ? `${textoVersion(version)} (${version.origen})` : '?'}` : ''}`,
    ...Object.entries(c.targets)
      .filter(([, t]) => t.tags || t.variables)
      .map(([n, t]) => `  ${n}: ${[t.tags ? `tags ${t.tags}` : null, ...Object.entries(t.variables ?? {}).map(([k, v]) => `${k}=${v}`)].filter(Boolean).join(' · ')} (en cada corrida)`),
    `Features: ${c.rutas.features.join(', ') || '-'} · Steps: ${c.rutas.steps.join(', ') || '-'}${c.rutas.tests.length ? ` · Tests: ${c.rutas.tests.join(', ')}` : ''}`,
    `Page objects: ${c.rutas.pageObjects.join(', ') || '-'} · Allure: ${textoAllure(c.allure)}`,
    ...(c.compartidos?.length ? [`Código compartido (validate avisa si se toca): ${c.compartidos.join(', ')}`] : []),
    ...det.notas.map((x) => `· ${x}`),
    ...(cambios.length ? cambios.map((x) => `+ ${x}`) : ['Sin cambios: qach ya estaba instalado y al día.']),
  ];
  // Opcionales (Jira, casos, regresión): se ofrecen una sola vez; después las pide cada función al usarse.
  const estado = leerEstado(repo);
  const opcionales = estado.opcionalesOfrecidas ? [] : preguntasOpcionales(c);
  if (opcionales.length) guardarEstado(repo, { ...estado, opcionalesOfrecidas: ctx.ahora().toISOString() });
  const lineasOpcionales = opcionales.length
    ? ['Opcional (Jira, casos y regresión; se puede contestar ahora o cuando se use cada función):', ...opcionales.map((p) => `PREGUNTA (opcional): ${p}`)]
    : [];
  const preguntas = preguntasPendientes(c, { hayVersion: Boolean(version) });
  if (preguntas.length) {
    lineas.push('Faltan datos (preguntalos una sola vez y guardalos):', ...preguntas.map((p) => `PREGUNTA: ${p}`), ...lineasOpcionales);
    return { codigo: EXIT.PREGUNTAR, lineas, completo: true };
  }
  lineas.push(...lineasOpcionales, 'Siguiente: el exploratorio (qach-explorer) arma .qach/conocimiento.md antes de cualquier cambio.');
  return { codigo: EXIT.OK, lineas, completo: opcionales.length > 0 };
}
