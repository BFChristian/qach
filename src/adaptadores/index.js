// Cada adaptador arma el comando exacto y, si hace falta, una conf envoltorio por corrida.
// La conf envoltorio importa la original y solo cambia rutas propias de qach: outputDir de Allure y logs.
// Capabilities y nombre de build quedan como los define el repo.
import path from 'node:path';
import { tokenizarComando, rellenar } from '../util/texto.js';
import { errorUso } from '../salida.js';
import * as wdio from './wdio.js';
import * as playwright from './playwright.js';

// Variables que viajan solo en el proceso hijo de cada corrida (nunca en .env).
// QACH_BUILD es una etiqueta interna de la corrida: qach no la usa como nombre visible en BrowserStack.
// Encima de las variables del target y del ambiente van la de la app y las de qach.
export function variablesCorrida({ config, app, allureDir, build, runId, logsDir, variables = {} }) {
  const env = { ...variables, QACH_RUN: runId, QACH_ALLURE_DIR: allureDir, QACH_BUILD: build, QACH_LOGS_DIR: logsDir };
  if (app) {
    env.QACH_APP_VERSION = app;
    if (config.app.variable) env[config.app.variable] = app;
  }
  return env;
}

function generico({ target, t, specs, tags, allureDir, build, app }) {
  if (!t.comando) throw errorUso(`El target ${target} no tiene comando. Configuralo: qach config set targets.${target}.comando "npm test -- {spec}"`);
  const valores = { spec: specs.join(' '), tags: tags ?? '', allureDir, build, app: app ?? '' };
  const argv = tokenizarComando(rellenar(t.comando, valores)).filter((a) => a !== '');
  return { argv, wrapper: null };
}

export function prepararComando({ repo, target, specs, tags, runId, allureDir, build, app, logsDir, variables }) {
  const { config } = repo;
  const t = config.targets[target];
  if (!t) throw errorUso(`No existe el target "${target}". Targets: ${Object.keys(config.targets).join(', ') || '(ninguno)'}`);
  const base = { config, target, t, specs, tags, runId, allureDir, build, app, logsDir };
  let r;
  if (t.comando) r = generico(base);
  else if (config.stack.startsWith('wdio')) r = wdio.preparar(base);
  else if (config.stack === 'playwright') r = playwright.preparar(base);
  else r = generico(base);
  return { ...r, env: variablesCorrida({ config, app, allureDir, build, runId, logsDir, variables }) };
}

export const rutaWrapper = (conf, runId) => path.posix.join(path.posix.dirname(conf), `.qach-${runId}.${path.posix.basename(conf)}`);
