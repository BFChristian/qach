import fs from 'node:fs';
import path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';

// windowsHide: los procesos que lanza el supervisor (desacoplado, sin consola) no abren ventanas en Windows.
export function ejecutarSync(cmd, args = [], opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: opts.timeoutMs ?? 15000, windowsHide: true, ...opts });
  return {
    codigo: r.status ?? (r.error ? 127 : 1),
    stdout: r.stdout ?? '',
    stderr: r.stderr ?? (r.error ? String(r.error.message) : ''),
    error: r.error,
  };
}

// Variables de entorno sin distinguir mayúsculas (en Windows conviven "Path" y "PATH").
const variable = (env, nombre) => env[Object.keys(env).find((k) => k.toUpperCase() === nombre)] ?? '';
const shellWindows = (env = process.env) => variable(env, 'COMSPEC') || 'cmd.exe';

export function ejecutarShellSync(comando, opts = {}) {
  if (process.platform !== 'win32') return ejecutarSync('sh', ['-c', comando], opts);
  // Como npm y shell: true de Node: con /s y comillas externas, cmd ejecuta el comando tal cual, con sus propias comillas.
  return ejecutarSync(shellWindows(), ['/d', '/s', '/c', `"${comando}"`], { windowsVerbatimArguments: true, ...opts });
}

// Metacaracteres de cmd.exe que se escapan con ^ (mismo criterio que cross-spawn).
const META_CMD = /([()\][%!^"`<>&|;, *?])/g;

// Un argumento para una línea de cmd.exe: comillas según las reglas de MSVCRT y metacaracteres escapados.
// doble: el destino es un .cmd/.bat, que vuelve a interpretar sus argumentos (%*), así que se escapa dos veces.
export function citarArgCmd(arg, doble = false) {
  let a = String(arg)
    .replace(/(\\*)"/g, '$1$1\\"')
    .replace(/(\\*)$/, '$1$1');
  a = `"${a}"`.replace(META_CMD, '^$1');
  return doble ? a.replace(META_CMD, '^$1') : a;
}

const esArchivo = (p) => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};

// Busca un ejecutable como Windows: PATH × PATHEXT (npx → npx.cmd). Ignora los scripts sin extensión (shims de sh).
export function resolverEjecutable(cmd, env = process.env) {
  const exts = (variable(env, 'PATHEXT') || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean).map((e) => e.toLowerCase());
  const candidatos = (base) => (exts.includes(path.extname(base).toLowerCase()) ? [base] : exts.map((e) => base + e));
  const dirs = /[\\/]/.test(cmd) ? [''] : variable(env, 'PATH').split(';').filter(Boolean);
  for (const d of dirs) for (const c of candidatos(d ? path.join(d, cmd) : cmd)) if (esArchivo(c)) return c;
  return null;
}

// Cómo lanzar un argv sin shell. En Windows, spawn no ejecuta .cmd/.bat (npx, npm, yarn) por sí solo, y shell: true
// concatena los argumentos sin comillas (y en procesos desacoplados pierde la salida): los .exe se lanzan directo y
// el resto con cmd.exe, citando cada argumento.
export function paraSpawn(argv, { env = process.env, plataforma = process.platform } = {}) {
  const [cmd, ...args] = argv;
  if (plataforma !== 'win32') return { cmd, args, opciones: {} };
  const ruta = resolverEjecutable(cmd, env);
  if (ruta && /\.(exe|com)$/i.test(ruta)) return { cmd: ruta, args, opciones: { windowsHide: true } };
  const destino = ruta ?? cmd;
  const doble = /\.(cmd|bat)$/i.test(destino);
  const linea = [/[\s&()^|<>%!,;]/.test(destino) ? `"${destino}"` : destino, ...args.map((a) => citarArgCmd(a, doble))].join(' ');
  return { cmd: shellWindows(env), args: ['/d', '/s', '/c', `"${linea}"`], opciones: { windowsVerbatimArguments: true, windowsHide: true } };
}

export function vivo(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

// Detiene un grupo de procesos que lanzó qach (detached => el pid es el líder del grupo).
// En Windows no hay señales: taskkill /T /F corta el árbol de procesos sin darle tiempo a limpiar.
export function matarGrupo(pid, senal = 'SIGTERM') {
  if (!pid) return false;
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)], { windowsHide: true });
    } else {
      process.kill(-pid, senal);
    }
    return true;
  } catch {
    try {
      process.kill(pid, senal);
      return true;
    } catch {
      return false;
    }
  }
}

export function lanzarDesacoplado(cmd, args, opts = {}) {
  const hijo = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true, ...opts });
  hijo.unref();
  return hijo.pid;
}

export function existeComando(cmd) {
  const r = ejecutarSync(process.platform === 'win32' ? 'where' : 'which', [cmd]);
  return r.codigo === 0;
}

// Abre una carpeta o un archivo con la app del sistema (Finder, Explorador…). No espera ni falla si no puede.
export function abrirEnSistema(ruta, env = process.env) {
  if (env.QACH_NO_ABRIR) return false;
  const [cmd, args] = process.platform === 'darwin' ? ['open', [ruta]] : process.platform === 'win32' ? ['explorer', [ruta]] : ['xdg-open', [ruta]];
  try {
    const p = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true });
    p.on('error', () => {});
    p.unref();
    return true;
  } catch {
    return false;
  }
}

export function copiarPortapapeles(texto) {
  const opciones = process.platform === 'darwin' ? [['pbcopy', []]] : process.platform === 'win32' ? [['clip', []]] : [['wl-copy', []], ['xclip', ['-selection', 'clipboard']]];
  for (const [cmd, args] of opciones) if (ejecutarSync(cmd, args, { input: texto }).codigo === 0) return true;
  return false;
}
