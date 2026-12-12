import { spawnSync, spawn } from 'node:child_process';

export function ejecutarSync(cmd, args = [], opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: opts.timeoutMs ?? 15000, ...opts });
  return {
    codigo: r.status ?? (r.error ? 127 : 1),
    stdout: r.stdout ?? '',
    stderr: r.stderr ?? (r.error ? String(r.error.message) : ''),
    error: r.error,
  };
}

export function ejecutarShellSync(comando, opts = {}) {
  return ejecutarSync(process.platform === 'win32' ? 'cmd' : 'sh', process.platform === 'win32' ? ['/c', comando] : ['-c', comando], opts);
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
export function matarGrupo(pid, senal = 'SIGTERM') {
  if (!pid) return false;
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/T', '/F', '/PID', String(pid)]);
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
  const hijo = spawn(cmd, args, { detached: true, stdio: 'ignore', ...opts });
  hijo.unref();
  return hijo.pid;
}

export function existeComando(cmd) {
  const r = ejecutarSync(process.platform === 'win32' ? 'where' : 'which', [cmd]);
  return r.codigo === 0;
}
