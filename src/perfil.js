// Todo lo que vive en el perfil del usuario (no en el repo): agentes, skills, modelos y detección del MCP de Jira.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { leerJson, leerJsonc, existe } from './util/fs.js';
import { ejecutarSync } from './util/proc.js';

export function rutasPerfil(env = process.env) {
  const home = env.QACH_HOME || os.homedir();
  const config = path.join(home, '.config', 'qach');
  return {
    home,
    copilotAgentes: path.join(home, '.copilot', 'agents'),
    copilotSkills: path.join(home, '.copilot', 'skills'),
    claudeAgentes: path.join(home, '.claude', 'agents'),
    claudeSkills: path.join(home, '.claude', 'skills'),
    claudeJson: path.join(home, '.claude.json'),
    config,
    manifiesto: path.join(config, 'instalado.json'),
    modelos: path.join(config, 'modelos.json'),
  };
}

export const NIVELES = ['barato', 'medio', 'codigo'];

// modelos.json del kit + override del usuario (~/.config/qach/modelos.json).
export function cargarModelos(kitDir, env = process.env) {
  const kit = leerJson(path.join(kitDir, 'modelos.json'), { niveles: {}, claude: {} });
  const usuario = leerJson(rutasPerfil(env).modelos, {});
  const niveles = { ...kit.niveles };
  const origen = Object.fromEntries(Object.keys(niveles).map((n) => [n, 'kit']));
  for (const [n, lista] of Object.entries(usuario.niveles ?? {})) {
    if (Array.isArray(lista) && lista.length) {
      niveles[n] = lista;
      origen[n] = 'usuario';
    }
  }
  return { niveles, claude: { ...kit.claude, ...(usuario.claude ?? {}) }, origen };
}

export function conSufijoCopilot(m) {
  return /\(copilot\)\s*$/i.test(m) ? m.trim() : `${m.trim()} (copilot)`;
}

function carpetasVscode(env) {
  if (env.QACH_VSCODE_USER) return [env.QACH_VSCODE_USER];
  const home = env.QACH_HOME || os.homedir();
  const bases =
    process.platform === 'darwin'
      ? [path.join(home, 'Library', 'Application Support')]
      : process.platform === 'win32'
        ? [env.APPDATA ?? path.join(home, 'AppData', 'Roaming')]
        : [path.join(home, '.config')];
  return bases.flatMap((b) => ['Code', 'Code - Insiders'].map((v) => path.join(b, v, 'User')));
}

// Busca un servidor MCP de Atlassian/Jira en el mcp.json de usuario o del workspace (solo lectura).
export const detectarMcpJira = (env, cwd) => detectarMcpVscode(env, cwd, servidorAtlassian, env.QACH_MCP_JIRA);
// El de BrowserStack: qach-runner lo usa solo para el link de la sesión de cada falla.
export const detectarMcpBs = (env, cwd) => detectarMcpVscode(env, cwd, servidorBs, env.QACH_MCP_BS);
// El de Postman: qach-analyst lo usa solo para encontrar en qué colección está un endpoint (nombres e ids).
export const detectarMcpPostman = (env, cwd) => detectarMcpVscode(env, cwd, servidorPostman, env.QACH_MCP_POSTMAN);

function detectarMcpVscode(env, cwd, buscar, forzado) {
  if (forzado === 'no') return null;
  if (forzado) return { servidor: forzado, origen: 'forzado' };
  const candidatos = [];
  for (const dir of carpetasVscode(env)) {
    candidatos.push({ archivo: path.join(dir, 'mcp.json'), clave: 'servers' });
    candidatos.push({ archivo: path.join(dir, 'settings.json'), clave: 'mcp' });
  }
  if (cwd) candidatos.push({ archivo: path.join(cwd, '.vscode', 'mcp.json'), clave: 'servers' });
  for (const { archivo, clave } of candidatos) {
    if (!existe(archivo)) continue;
    const json = leerJsonc(archivo, {});
    const servidores = clave === 'mcp' ? json?.mcp?.servers : json?.servers;
    const servidor = buscar(servidores);
    if (servidor) return { servidor, origen: archivo };
  }
  return null;
}

const servidorPor = (re) => (servidores) => Object.entries(servidores ?? {}).find(([nombre, def]) => re.test(nombre) || re.test(JSON.stringify(def ?? {})))?.[0] ?? null;
const servidorAtlassian = servidorPor(/atlassian|jira/i);
const servidorBs = servidorPor(/browserstack/i);
const servidorPostman = servidorPor(/postman/i);

function rutaComparable(p) {
  let r;
  try {
    r = fs.realpathSync.native(p);
  } catch {
    r = path.resolve(p);
  }
  r = r.replace(/\\/g, '/');
  return process.platform === 'win32' ? r.toLowerCase() : r;
}

// Lo mismo en la config de Claude Code (solo lectura): ~/.claude.json, con el alcance local del proyecto
// (projects["<ruta>"].mcpServers) y el de usuario (mcpServers), y el .mcp.json del proyecto.
// Los conectores de claude.ai no figuran en ningún archivo: no se pueden detectar.
export const detectarMcpJiraClaude = (env, cwd) => detectarMcpClaude(env, cwd, servidorAtlassian, env.QACH_MCP_JIRA);
export const detectarMcpBsClaude = (env, cwd) => detectarMcpClaude(env, cwd, servidorBs, env.QACH_MCP_BS);
export const detectarMcpPostmanClaude = (env, cwd) => detectarMcpClaude(env, cwd, servidorPostman, env.QACH_MCP_POSTMAN);

function detectarMcpClaude(env, cwd, buscar, forzado) {
  if (forzado === 'no') return null;
  if (forzado) return { servidor: forzado, origen: 'forzado' };
  const archivo = rutasPerfil(env).claudeJson;
  const global = leerJson(archivo, {}) ?? {};
  const local = cwd ? Object.entries(global.projects ?? {}).find(([ruta]) => rutaComparable(ruta) === rutaComparable(cwd))?.[1] : null;
  const proyecto = cwd ? path.join(cwd, '.mcp.json') : null;
  const fuentes = [
    [local?.mcpServers, archivo],
    [proyecto ? leerJson(proyecto, {})?.mcpServers : null, proyecto],
    [global.mcpServers, archivo],
  ];
  for (const [servidores, origen] of fuentes) {
    const servidor = buscar(servidores);
    if (servidor) return { servidor, origen };
  }
  return null;
}

// Nombre de una tool de MCP en Claude Code: mcp__<servidor>__<tool>, con el servidor solo en [A-Za-z0-9_-].
export const toolClaude = (servidor, tool) => `mcp__${servidor.replace(/[^A-Za-z0-9_-]/g, '_')}__${tool}`;

// Tools del MCP de Atlassian por agente (mínimo necesario). qach-analyst lee, consulta y busca; qach-jira escribe con el
// sí del usuario y lee solo lo que va a escribir (descripción, creador, campos obligatorios, su propia cuenta).
// Las dos necesitan getAccessibleAtlassianResources: cada tool pide el cloudId del sitio (jira.sitio).
export const TOOLS_JIRA = [
  'getAccessibleAtlassianResources',
  'getJiraIssue',
  'atlassianUserInfo',
  'editJiraIssue',
  'createJiraIssue',
  'addCommentToJiraIssue',
  'createIssueLink',
  'getIssueLinkTypes',
  'getJiraIssueTypeMetaWithFields',
  'getJiraProjectIssueTypesMetadata',
  'getVisibleJiraProjects',
];
// BrowserStack: solo listar las sesiones de un build, para dar el link de la sesión de cada falla.
export const TOOLS_BS = ['listSessions'];
// Postman: solo buscar y listar (nombres e ids). La colección la baja qach query import, sin pasar por el modelo.
export const TOOLS_POSTMAN = ['searchPostmanElements', 'getWorkspaces', 'getCollections'];
export const TOOLS_ANALIZAR = [
  'getAccessibleAtlassianResources',
  'getJiraIssue',
  'searchJiraIssuesUsingJql',
  'getJiraIssueRemoteIssueLinks',
  'searchConfluenceUsingCql',
  'getConfluencePage',
];

// El script al que lleva un comando del PATH. En macOS y Linux npm link deja un symlink; en Windows, shims
// (qach.cmd, qach.ps1 y uno de sh) que llaman a node con "<carpeta>\node_modules\<paquete>\bin\qach.js".
export function destinoComando(encontrado) {
  const real = (p) => {
    try {
      return fs.realpathSync(p);
    } catch {
      return null;
    }
  };
  let texto = '';
  try {
    if (fs.statSync(encontrado).size < 10000) texto = fs.readFileSync(encontrado, 'utf8');
  } catch {
    /* no se pudo leer: queda solo la ruta */
  }
  const m = /node_modules[\\/][^"'\s]+?\.[cm]?js/.exec(texto);
  return [real(encontrado), m ? real(path.join(path.dirname(encontrado), m[0])) : null].filter(Boolean);
}

// Cómo invocan los agentes al CLI: "qach" si está en el PATH y apunta a este kit; si no, node + ruta absoluta.
export function comandoQach(kitDir, env = process.env) {
  if (env.QACH_CMD) return env.QACH_CMD;
  const bin = path.join(kitDir, 'bin', 'qach.js');
  const r = ejecutarSync(process.platform === 'win32' ? 'where' : 'which', ['qach']);
  if (r.codigo === 0) {
    const igual = process.platform === 'win32' ? (a, b) => a.toLowerCase() === b.toLowerCase() : (a, b) => a === b;
    try {
      const real = fs.realpathSync(bin);
      const encontrados = r.stdout.split('\n').map((l) => l.trim()).filter(Boolean);
      if (encontrados.some((e) => destinoComando(e).some((d) => igual(d, real)))) return 'qach';
    } catch {
      /* sigue */
    }
  }
  return `node "${bin}"`;
}

export function versionKit(kitDir) {
  return leerJson(path.join(kitDir, 'package.json'), {}).version ?? '0.0.0';
}
