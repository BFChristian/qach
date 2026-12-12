import fs from 'node:fs';
import path from 'node:path';

export const existe = (p) => fs.existsSync(p);

export function asegurarDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function leerTexto(p, def = null) {
  try {
    return fs.readFileSync(p, 'utf8');
  } catch {
    return def;
  }
}

export function leerJson(p, def = null) {
  const t = leerTexto(p);
  if (t == null) return def;
  try {
    return JSON.parse(t);
  } catch {
    return def;
  }
}

// Lee JSON con comentarios (JSONC), como el mcp.json de VS Code.
export function leerJsonc(p, def = null) {
  const t = leerTexto(p);
  if (t == null) return def;
  try {
    return JSON.parse(quitarComentariosJson(t));
  } catch {
    return def;
  }
}

export function quitarComentariosJson(t) {
  let out = '';
  let enCadena = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    const n = t[i + 1];
    if (enCadena) {
      out += c;
      if (c === '\\') {
        out += n ?? '';
        i++;
      } else if (c === '"') enCadena = false;
      continue;
    }
    if (c === '"') {
      enCadena = true;
      out += c;
    } else if (c === '/' && n === '/') {
      while (i < t.length && t[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && n === '*') {
      i += 2;
      while (i < t.length && !(t[i] === '*' && t[i + 1] === '/')) i++;
      i++;
    } else out += c;
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}

// Escritura atómica: escribe a un temporal y renombra.
export function escribirTexto(p, contenido) {
  asegurarDir(path.dirname(p));
  const tmp = `${p}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, contenido);
  fs.renameSync(tmp, p);
}

export function escribirJson(p, data) {
  escribirTexto(p, `${JSON.stringify(data, null, 2)}\n`);
}

const IGNORADOS = new Set(['node_modules', '.git', '.qach', 'dist', 'build', 'coverage', 'allure-results', 'allure-report', '.idea', '.vscode']);

// Lista archivos de forma recursiva, ignorando carpetas pesadas.
export function listarArchivos(dir, filtro = () => true, { max = 20000 } = {}) {
  const out = [];
  const pila = [dir];
  while (pila.length && out.length < max) {
    const actual = pila.pop();
    let entradas;
    try {
      entradas = fs.readdirSync(actual, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entradas) {
      if (e.name.startsWith('.qach-')) continue;
      const p = path.join(actual, e.name);
      if (e.isDirectory()) {
        if (!IGNORADOS.has(e.name)) pila.push(p);
      } else if (filtro(p)) out.push(p);
    }
  }
  return out.sort();
}

export function borrar(p) {
  fs.rmSync(p, { recursive: true, force: true });
}

export function copiarDir(origen, destino) {
  fs.cpSync(origen, destino, { recursive: true });
}

export const rel = (raiz, p) => path.relative(raiz, p).split(path.sep).join('/');
