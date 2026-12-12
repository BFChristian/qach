import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ejecutar } from '../src/cli.js';

export const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

// Copia un fixture a una carpeta temporal y lo convierte en repo git con un commit.
export function repoTemporal(fixture) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `qach-${fixture}-`));
  fs.cpSync(path.join(FIXTURES, fixture), dir, { recursive: true });
  git(dir, 'init', '-q', '-b', 'ABC-101-alta-cliente');
  git(dir, 'config', 'user.email', 'qach@example.com');
  git(dir, 'config', 'user.name', 'qach');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'inicial');
  return dir;
}

export const gitStatus = (dir) => git(dir, 'status', '--porcelain').trim();
export { git };

export function homeTemporal() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'qach-home-'));
}

export async function qach(dir, args, { env = {}, stdin, ahora } = {}) {
  return ejecutar(args, {
    cwd: dir,
    env: { ...process.env, QACH_NOTIFICAR: '0', ...env },
    stdin,
    ahora,
  });
}

export const texto = (r) => r.lineas.join('\n');
