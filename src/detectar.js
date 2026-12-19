// Detección determinística del stack, confs, targets y rutas reales (leídas de la conf).
import path from 'node:path';
import { existe, leerJson, leerTexto, listarArchivos, rel } from './util/fs.js';
import { existeComando } from './util/proc.js';

const cadenas = (bloque) => [...bloque.matchAll(/(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)].map((m) => m[2]);

// Saca los comentarios de JS/TS sin tocar strings (un glob como '**/*.ts' no es un comentario).
export function sinComentarios(texto) {
  let out = '';
  let comilla = null;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    const s = texto[i + 1];
    if (comilla) {
      out += c;
      if (c === '\\') out += texto[++i] ?? '';
      else if (c === comilla) comilla = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      comilla = c;
      out += c;
    } else if (c === '/' && s === '/') {
      while (i < texto.length && texto[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && s === '*') {
      const fin = texto.indexOf('*/', i + 2);
      i = fin < 0 ? texto.length : fin + 1;
    } else out += c;
  }
  return out;
}

function bloque(texto, clave, abre, cierra) {
  const m = new RegExp(`\\b${clave}\\s*:\\s*\\${abre}`).exec(texto);
  if (!m) return null;
  let i = m.index + m[0].length;
  let prof = 1;
  const inicio = i;
  while (i < texto.length && prof > 0) {
    if (texto[i] === abre) prof++;
    else if (texto[i] === cierra) prof--;
    i++;
  }
  return texto.slice(inicio, i - 1);
}

// Un import que es otra conf de WDIO (wdio.shared.conf, base.conf, shared-config), no un módulo cualquiera (envConfig, WdioSlackReporter).
const esImportDeConf = (imp) => /^wdio[.\-_]|(^|[.\-_])(conf|config)([.\-_]|$)/i.test(path.basename(imp).replace(/\.(m|c)?[tj]s$/, ''));

// Variable de entorno de la capability de la app ('appium:app' o app del servicio de BrowserStack).
const RE_VAR_APP = /(?:['"`]appium:app['"`]|\bapp)\s*:\s*(?:process\.env\.|[A-Za-z_$][\w$]*\.)([A-Z][A-Z0-9_]*)\b/;

function bloqueArray(texto, clave) {
  const re = new RegExp(`\\b${clave}\\s*:\\s*\\[`, 'g');
  const m = re.exec(texto);
  if (!m) return null;
  let i = m.index + m[0].length;
  let prof = 1;
  const inicio = i;
  while (i < texto.length && prof > 0) {
    if (texto[i] === '[') prof++;
    else if (texto[i] === ']') prof--;
    i++;
  }
  return texto.slice(inicio, i - 1);
}

// Prefijo estático de un glob: ./test/features/**/*.feature -> test/features
export function prefijoGlob(glob) {
  const partes = glob.replace(/\\/g, '/').split('/');
  const fijas = [];
  for (const p of partes) {
    if (/[*?{[]/.test(p)) break;
    fijas.push(p);
  }
  let r = fijas.join('/');
  if (/\.[a-z]+$/i.test(r)) r = path.posix.dirname(r);
  return r;
}

// Lee una conf de WDIO de forma estática (sin ejecutarla), siguiendo imports de otras confs.
export function leerConfWdio(raiz, archivo, visitados = new Set()) {
  const abs = path.resolve(raiz, archivo);
  if (visitados.has(abs)) return null;
  visitados.add(abs);
  const texto = sinComentarios(leerTexto(abs, ''));
  const dir = path.dirname(abs);
  const info = {
    ruta: rel(raiz, abs),
    specs: [],
    steps: [],
    browserstack: /['"`]browserstack['"`]|browserstack-service|bstack:options|BROWSERSTACK_/.test(texto),
    appium: /appium|platformName|['"`]android['"`]|['"`]ios['"`]/i.test(texto),
    allure: /['"`]allure['"`]|allure-reporter/.test(texto),
    capacidades: /capabilities\s*:/.test(texto),
    env: [...new Set([...texto.matchAll(/process\.env\.([A-Z0-9_]+)/g)].map((m) => m[1]))],
    framework: /\bframework\s*:\s*['"`](\w+)['"`]/.exec(texto)?.[1] ?? null,
    varApp: RE_VAR_APP.exec(texto)?.[1] ?? null,
    estiloImport: null,
    exportacion: /exports\.config\s*=|module\.exports/.test(texto) ? 'cjs' : 'esm',
    importa: [],
  };
  // WDIO resuelve specs relativo a la conf; cucumberOpts.require suele ser relativo al cwd.
  // Probamos ambos y nos quedamos con el que existe.
  const resolver = (s, preferirConf) => {
    const opciones = preferirConf ? [dir, raiz] : [raiz, dir];
    for (const base of opciones) {
      const r = rel(raiz, path.resolve(base, s));
      if (existe(path.join(raiz, prefijoGlob(r)))) return r;
    }
    return rel(raiz, path.resolve(opciones[0], s));
  };
  const specs = bloqueArray(texto, 'specs');
  if (specs) info.specs = cadenas(specs).map((s) => resolver(s, true));
  // Steps: el require de cucumberOpts, y solo rutas (tsconfig-paths/register es un módulo, no una carpeta).
  const req = bloqueArray(bloque(texto, 'cucumberOpts', '{', '}') ?? texto, 'require');
  if (req) info.steps = cadenas(req).filter((s) => /^\.{0,2}\//.test(s) || s.includes('*')).map((s) => resolver(s, false));
  for (const m of texto.matchAll(/(?:from\s+|require\()\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
    const imp = m[1];
    if (!esImportDeConf(imp)) continue;
    // ./wdio.shared.conf no tiene extensión: ".conf" es parte del nombre.
    const ext = /\.(m|c)?[tj]s$/.test(imp) ? path.extname(imp) : '';
    info.estiloImport = ext === '.js' ? 'js' : ext === '.ts' ? 'ts' : 'sin-extension';
    const candidatos = ext ? [imp, imp.replace(/\.js$/, '.ts')] : ['.ts', '.js', '.mjs', '.cjs'].map((e) => imp + e);
    const encontrado = candidatos.map((c) => path.resolve(dir, c)).find((c) => existe(c));
    if (!encontrado) continue;
    const base = leerConfWdio(raiz, encontrado, visitados);
    if (!base) continue;
    info.importa.push(base.ruta);
    if (!info.specs.length) info.specs = base.specs;
    if (!info.steps.length) info.steps = base.steps;
    info.browserstack ||= base.browserstack;
    info.appium ||= base.appium;
    info.allure ||= base.allure;
    info.capacidades ||= base.capacidades;
    info.framework ??= base.framework;
    info.varApp ??= base.varApp;
    info.env = [...new Set([...info.env, ...base.env])];
  }
  return info;
}

function nombreTarget(ruta, esBs, usados) {
  const base = path.basename(ruta).toLowerCase();
  const fichas = base
    .replace(/\.(m|c)?[tj]s$/, '')
    .split(/[.\-_]/)
    .filter((t) => !['wdio', 'conf', 'config', 'bs', 'browserstack', 'local'].includes(t) && t);
  const raizNombre = esBs ? 'browserstack' : 'local';
  let nombre = raizNombre;
  if (usados.has(nombre) || fichas.length) nombre = [raizNombre, ...fichas].join('-');
  let k = 2;
  while (usados.has(nombre)) nombre = `${raizNombre}-${k++}`;
  usados.add(nombre);
  return nombre;
}

const unicos = (arr) => [...new Set(arr.filter(Boolean))];

// Qué conf de WDIO corre cada script de package.json, con sus variables y tags (siguiendo `npm run x -- …`).
export function usosDeScripts(scripts = {}) {
  const resolver = (nombre, visitados) => {
    const cmd = scripts[nombre];
    if (typeof cmd !== 'string' || visitados.has(nombre)) return null;
    visitados.add(nombre);
    const tags = /--cucumberOpts\.tags[= ]\s*(["'])(.*?)\1/.exec(cmd)?.[2] ?? null;
    const m = /\bwdio\s+(?:run\s+)?["']?([^\s"';&|]+\.(?:m|c)?[tj]s)\b/.exec(cmd);
    if (m) {
      const variables = {};
      for (const v of cmd.slice(0, m.index).matchAll(/(?:^|[\s;&])([A-Z_][A-Z0-9_]*)=("[^"]*"|'[^']*'|[^\s;&]+)/g)) {
        const valor = v[2].replace(/^["']|["']$/g, '');
        if (!valor.includes('$')) variables[v[1]] = valor;
      }
      return { conf: path.posix.normalize(m[1].replace(/^\.\//, '')), variables, tags };
    }
    const sub = /\b(?:npm|pnpm|yarn)\s+(?:run\s+)?([\w:.-]+)/.exec(cmd)?.[1];
    const base = sub ? resolver(sub, visitados) : null;
    return base ? { ...base, tags: tags ?? base.tags } : null;
  };
  return Object.fromEntries(
    Object.keys(scripts)
      .map((n) => [n, resolver(n, new Set())])
      .filter(([, u]) => u),
  );
}

// Por conf: las variables que comparten todos sus scripts y los tags que usa la mayoría (sin expresiones con $).
export function usosPorConf(usos) {
  const grupos = {};
  for (const [script, u] of Object.entries(usos)) {
    const g = (grupos[u.conf] ??= { scripts: [], usos: [] });
    g.scripts.push(script);
    g.usos.push(u);
  }
  const out = {};
  for (const [conf, g] of Object.entries(grupos)) {
    const [primero, ...resto] = g.usos;
    const variables = Object.fromEntries(Object.entries(primero.variables).filter(([k, v]) => resto.every((u) => u.variables[k] === v)));
    const conTags = g.usos.map((u) => u.tags).filter((x) => x && !x.includes('$'));
    const cuenta = {};
    for (const x of conTags) cuenta[x] = (cuenta[x] ?? 0) + 1;
    const [mejor, n] = Object.entries(cuenta).sort((a, b) => b[1] - a[1])[0] ?? [];
    out[conf] = { scripts: g.scripts, variables, tags: mejor && n >= 2 && n * 2 > conTags.length ? mejor : null };
  }
  return out;
}

export function detectar(raiz) {
  const pkg = leerJson(path.join(raiz, 'package.json'), {});
  const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
  const tiene = (n) => Object.keys(deps).some((d) => d === n || d.startsWith(`${n}/`));
  const scripts = pkg.scripts ?? {};
  const det = {
    stack: 'generico',
    plataforma: 'generico',
    rutas: { features: [], steps: [], pageObjects: [], tests: [] },
    confs: {},
    targets: {},
    targetDefault: null,
    app: { variable: null, default: null, requerida: false },
    allure: { comando: null },
    wdio: { estiloImport: null },
    scripts: Object.fromEntries(Object.entries(scripts).filter(([k, v]) => /test|wdio|bs|e2e|allure|playwright|run/i.test(`${k} ${v}`))),
    notas: [],
  };

  const archivos = listarArchivos(raiz, (f) => /\.(m|c)?[tj]s$/.test(f), { max: 5000 }).map((f) => rel(raiz, f));
  const confsWdio = archivos.filter((f) => /wdio/i.test(path.basename(f)) && /conf/i.test(path.basename(f)) && f.split('/').length <= 4);
  const confPw = archivos.find((f) => /^playwright\.config\.(m|c)?[tj]s$/.test(path.basename(f)) && f.split('/').length <= 2);

  if (tiene('@wdio/cli') || confsWdio.length) {
    det.stack = tiene('@wdio/cucumber-framework') || confsWdio.some((c) => /cucumberOpts/.test(leerTexto(path.join(raiz, c), ''))) ? 'wdio-cucumber' : 'wdio';
    const infos = confsWdio.map((c) => leerConfWdio(raiz, c)).filter(Boolean);
    const esMobile = tiene('appium') || tiene('@wdio/appium-service') || infos.some((i) => i.appium);
    det.plataforma = esMobile ? 'mobile' : 'web';
    for (const info of infos) if (info.estiloImport) det.wdio.estiloImport = info.estiloImport;
    // Con Cucumber, las confs de Mocha o Jasmine no corren features: no son targets ni aportan rutas.
    const otras = det.stack === 'wdio-cucumber' ? infos.filter((i) => i.framework && i.framework !== 'cucumber') : [];
    if (otras.length) det.notas.push(`No son targets (framework ${unicos(otras.map((i) => i.framework)).join(', ')}): ${otras.map((i) => i.ruta).join(', ')}`);
    const propias = infos.filter((i) => !otras.includes(i));
    // Las confs base/compartidas no son targets.
    const esBase = (info) => /shared|base|common|comun/i.test(path.basename(info.ruta)) || (!info.capacidades && propias.length > 1);
    let candidatas = propias.filter((i) => !esBase(i));
    // Si los scripts de package.json corren algunas de esas confs, los targets son esas, con sus variables y tags.
    const porConf = usosPorConf(usosDeScripts(scripts));
    const usadas = candidatas.filter((i) => porConf[i.ruta]);
    if (usadas.length) {
      const sinScript = candidatas.filter((i) => !porConf[i.ruta]);
      if (sinScript.length) det.notas.push(`Sin script en package.json, no son targets: ${sinScript.map((i) => i.ruta).join(', ')}`);
      candidatas = usadas;
    }
    for (const info of candidatas.length ? [...candidatas, ...propias.filter(esBase)] : propias) {
      det.rutas.features.push(...info.specs.map(prefijoGlob));
      det.rutas.steps.push(...info.steps.map(prefijoGlob));
    }
    // Nombre del target: browserstack o local si hay una sola de cada tipo; si no, con lo que distingue a cada conf.
    const usados = new Set();
    for (const info of candidatas) {
      const tipo = info.browserstack ? 'browserstack' : 'local';
      const unica = candidatas.filter((i) => i.browserstack === info.browserstack).length === 1;
      const nombre = unica && !usados.has(tipo) ? tipo : nombreTarget(info.ruta, info.browserstack, usados);
      usados.add(nombre);
      const uso = porConf[info.ruta];
      det.confs[nombre] = info.ruta;
      det.targets[nombre] = {
        conf: info.ruta,
        paralelo: info.browserstack ? 2 : 1,
        browserstack: info.browserstack,
        exportacion: info.exportacion,
        ...(uso?.tags ? { tags: uso.tags } : {}),
        ...(uso && Object.keys(uso.variables).length ? { variables: uso.variables } : {}),
      };
    }
    if (!det.wdio.estiloImport) det.wdio.estiloImport = pkg.type === 'module' ? 'js' : 'sin-extension';
    det.rutas.features = unicos(det.rutas.features);
    det.rutas.steps = unicos(det.rutas.steps);
    if (esMobile) {
      det.app.requerida = true;
      // Primero la variable de la capability de la app (la de BrowserStack, si hay); después, por el nombre.
      const conApp = candidatas.filter((i) => i.varApp);
      const envs = unicos(candidatas.flatMap((i) => i.env));
      const otraCosa = (e) => /PLATFORM|DEVICE|OS_VERSION|NODE|BROWSER/.test(e);
      det.app.variable =
        conApp.find((i) => i.browserstack)?.varApp ??
        conApp[0]?.varApp ??
        envs.find((e) => /APP/.test(e) && /VERSION/.test(e) && !otraCosa(e)) ??
        envs.find((e) => /VERSION/.test(e) && !otraCosa(e)) ??
        envs.find((e) => /APP/.test(e) && !/KEY|USER|PASS|TOKEN/.test(e)) ??
        null;
    }
    if (infos.some((i) => i.allure) || tiene('@wdio/allure-reporter')) det.allure = comandoAllure(tiene);
  } else if (tiene('@playwright/test') || confPw) {
    det.stack = 'playwright';
    const texto = confPw ? leerTexto(path.join(raiz, confPw), '') : '';
    const testDir = /testDir\s*:\s*['"`]([^'"`]+)['"`]/.exec(texto)?.[1] ?? 'tests';
    const dirConf = confPw ? path.dirname(path.join(raiz, confPw)) : raiz;
    det.rutas.tests = [rel(raiz, path.resolve(dirConf, testDir))];
    const muestra = listarArchivos(path.join(raiz, det.rutas.tests[0]), (f) => /\.(spec|test)\.[tj]s$/.test(f), { max: 50 })
      .map((f) => leerTexto(f, ''))
      .join('\n');
    det.plataforma = /\brequest\b|APIRequestContext|request\.(get|post|put|delete)/.test(muestra) && !/\bpage\./.test(muestra) ? 'api' : 'web';
    det.confs.local = confPw ?? null;
    det.targets.local = { conf: confPw ?? null, paralelo: 1 };
    if (tiene('allure-playwright')) det.allure = comandoAllure(tiene);
  } else {
    det.stack = 'generico';
    det.rutas.tests = ['test', 'tests', 'spec', 'e2e', '__tests__'].filter((d) => existe(path.join(raiz, d)));
    if (scripts.test && !/no test specified/.test(scripts.test)) det.targets.local = { paralelo: 1, comando: 'npm test -- {spec}' };
    else det.notas.push('No hay script de test: falta el comando para correr un test.');
  }

  // Features sueltos (por si la conf no los declara)
  if (det.stack.startsWith('wdio') && !det.rutas.features.length) {
    const sueltos = unicos(listarArchivos(raiz, (f) => f.endsWith('.feature'), { max: 2000 }).map((f) => path.posix.dirname(rel(raiz, f)).split('/').slice(0, 2).join('/')));
    det.rutas.features = sueltos;
  }

  // Page objects / screen objects
  // Dentro de las carpetas de tests, o en la raíz (pages/ y screens/ en la raíz solo si sus archivos parecen page objects).
  const carpetasTest = unicos([...det.rutas.features, ...det.rutas.steps, ...det.rutas.tests].map((r) => r.split('/')[0]));
  const enRaiz = ['pageobjects', 'page-objects', 'screenobjects', 'screen-objects', 'po', 'pages', 'screens'].filter((d) => existe(path.join(raiz, d)));
  const dirsPo = new Set();
  for (const c of unicos([...(carpetasTest.length ? carpetasTest : ['.']), ...enRaiz])) {
    for (const f of listarArchivos(path.join(raiz, c), (p) => /\.(m|c)?[tj]s$/.test(p), { max: 5000 })) {
      const r = rel(raiz, f);
      const m = /^((?:.*?\/)?(?:pageobjects|page-objects|pages|screens|screenobjects|screen-objects|po))\//i.exec(r);
      if (!m) continue;
      if (/^(pages|screens)$/i.test(m[1]) && !/\.(page|screen)\.|(Page|Screen)\.(m|c)?[tj]s$/.test(path.basename(r))) continue;
      dirsPo.add(m[1]);
    }
  }
  det.rutas.pageObjects = [...dirsPo].sort();

  // Los submódulos son código compartido con otros repos: validate avisa si se tocan.
  det.compartidos = [...leerTexto(path.join(raiz, '.gitmodules'), '').matchAll(/^\s*path\s*=\s*(.+?)\s*$/gm)].map((m) => `${m[1].replace(/\/$/, '')}/`);

  const nombresTargets = Object.keys(det.targets);
  det.targetDefault = nombresTargets.find((t) => t.startsWith('browserstack')) ?? nombresTargets[0] ?? null;
  return det;
}

// Reporter de Allure detectado: CLI del repo (npx) o el allure instalado en la máquina; si no hay, sin reporte combinado.
function comandoAllure(tiene) {
  const comando = tiene('allure-commandline') || tiene('allure') ? 'npx allure' : existeComando('allure') ? 'allure' : null;
  return { comando, reporter: true };
}

// Cómo se muestra Allure en install y mapa.
export function textoAllure(allure) {
  if (allure?.comando) return allure.comando;
  return allure?.reporter ? 'resultados sí, sin CLI para el reporte combinado (qach config set allure.comando "npx allure")' : 'no detectado';
}

// Preguntas para lo que no se pudo detectar. Cada una dice cómo guardarla.
// hayVersion: ya hay una versión por defecto (por ejemplo, la activa en el .env).
export function preguntasPendientes(config, { hayVersion = false } = {}) {
  const p = [];
  const hayTests = config.rutas.features.length || config.rutas.tests.length;
  if (!hayTests) p.push('rutas.features — ¿En qué carpeta están los tests/features? → qach config set rutas.features \'["test/features"]\'');
  if (!Object.keys(config.targets).length)
    p.push('targets.local.comando — ¿Con qué comando se corre un test? Usá {spec} donde va el archivo → qach config set targets.local.comando "npm test -- {spec}"');
  if (config.app.requerida && !config.app.variable)
    p.push('app.variable — ¿Qué variable de entorno usa la conf para la versión de app? → qach config set app.variable APP_VERSION');
  if (config.app.requerida && !config.app.default && !hayVersion) p.push('app.default — ¿Qué versión de app se usa por defecto? → qach config set app.default 1.0.0');
  return p;
}

// Lo que depende de cómo trabaja cada equipo (Jira, Xray, casos, regresión). Se ofrece una vez al instalar;
// si el usuario no contesta, cada función lo vuelve a preguntar la primera vez que se usa.
export function preguntasOpcionales(config) {
  const p = [];
  if (!config.jira.proyecto) p.push('jira.proyecto — ¿Clave del proyecto de Jira? → qach config set jira.proyecto ABC');
  if (!config.jira.filtro)
    p.push(
      'jira.filtro — ¿Qué JQL acota las búsquedas a tu equipo (proyecto, equipo, componentes)? Si tenés el link del tablero, el JQL está en el filtro del tablero. Ej.: project = ABC AND component = "Pagos" → qach config set jira.filtro "<jql>"',
    );
  if (!config.casos.nombres.testCase)
    p.push(
      'casos.nombres — ¿Cómo nombran test sets y test cases? Ej.: test set "{producto}" · caso "[{testSet}] {caso}" · error "[{testSet}] Error: {caso}" → qach config set casos.nombres.testCase "[{testSet}] {caso}" (ídem testSet y testCaseError) y un par de ejemplos reales con qach config add casos.ejemplos "<nombre>". También sirve la key de un test set real: se leen sus casos, se propone el patrón y se guarda con qach config set casos.referencia <KEY>',
    );
  p.push(
    'plantillas — ¿Tienen plantillas propias de bug, historia de automatización, test set, test case o test plan? Pegalas, o pasá la key de un issue real que sirva de ejemplo y se arma la plantilla a partir de él; se guardan con qach template set <nombre>. Si no, se usan las base (qach template list).',
  );
  if (!config.regresion.jql)
    p.push('regresion.jql — ¿Qué JQL trae las historias del ciclo de regresión? Ej.: project = {proyecto} AND sprint in openSprints() AND status = "<estado del tablero>" → qach config set regresion.jql "<jql>"');
  if (!config.confluence.espacios.length) p.push('confluence.espacios — ¿En qué espacios de Confluence está la documentación funcional? → qach config set confluence.espacios \'["ESP"]\'');
  if (!config.confluence.paginas?.length)
    p.push('confluence.paginas — ¿Hay una página o carpeta de Confluence donde buscar primero? Pasá su link o id → qach config set confluence.paginas \'["123456"]\'');
  return p;
}
