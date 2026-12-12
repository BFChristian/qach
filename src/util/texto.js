import crypto from 'node:crypto';

export const sinAcentos = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '');

export const normalizar = (s) =>
  sinAcentos(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export const tokens = (s) => normalizar(s).split(' ').filter((t) => t.length > 1);

export const slug = (s) => normalizar(s).replace(/ /g, '-').slice(0, 60) || 'x';

export const sha1 = (s) => crypto.createHash('sha1').update(s).digest('hex');

export const idCorto = (prefijo) => `${prefijo}-${crypto.randomBytes(3).toString('hex')}`;

const dos = (n) => String(n).padStart(2, '0');

// 10/12/2026
export const fechaCorta = (d = new Date()) => `${dos(d.getDate())}/${dos(d.getMonth() + 1)}/${d.getFullYear()}`;
// 10/12
export const diaMes = (d = new Date()) => `${dos(d.getDate())}/${dos(d.getMonth() + 1)}`;
// 15:20
export const horaCorta = (d = new Date()) => `${dos(d.getHours())}:${dos(d.getMinutes())}`;
// 20261210-1520
export const sello = (d = new Date()) =>
  `${d.getFullYear()}${dos(d.getMonth() + 1)}${dos(d.getDate())}-${dos(d.getHours())}${dos(d.getMinutes())}${dos(d.getSeconds())}`;

export function duracion(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '-';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${dos(s % 60)}s`;
  return `${Math.floor(m / 60)}h ${dos(m % 60)}m`;
}

// Interpreta "15:20", "2026-12-10 15:20" o una fecha ISO. Devuelve ms o NaN.
export function parsearHora(valor, ahora = new Date()) {
  if (!valor) return NaN;
  const hhmm = /^(\d{1,2}):(\d{2})$/.exec(valor);
  if (hhmm) {
    const d = new Date(ahora);
    d.setHours(Number(hhmm[1]), Number(hhmm[2]), 0, 0);
    return d.getTime();
  }
  const t = Date.parse(valor.replace(' ', 'T'));
  return t;
}

// Divide un comando en argumentos respetando comillas simples y dobles.
export function tokenizarComando(cmd) {
  const out = [];
  let actual = '';
  let comilla = null;
  let hay = false;
  for (const c of cmd) {
    if (comilla) {
      if (c === comilla) comilla = null;
      else actual += c;
    } else if (c === '"' || c === "'") {
      comilla = c;
      hay = true;
    } else if (/\s/.test(c)) {
      if (actual || hay) out.push(actual);
      actual = '';
      hay = false;
    } else actual += c;
  }
  if (actual || hay) out.push(actual);
  return out;
}

// Para mostrar un comando de forma copiable. En Windows, las rutas con \ van sin comillas y, si hacen falta, dobles
// (las simples no agrupan en cmd).
export const citarArg = (a, plataforma = process.platform) =>
  plataforma === 'win32'
    ? /^[\w@%+=:,./\\-]+$/.test(a)
      ? a
      : `"${String(a).replace(/"/g, '\\"')}"`
    : /^[\w@%+=:,./-]+$/.test(a)
      ? a
      : `'${String(a).replace(/'/g, "'\\''")}'`;
export const mostrarComando = (argv, plataforma = process.platform) => argv.map((a) => citarArg(a, plataforma)).join(' ');

// Reemplaza {clave} en una plantilla.
export const rellenar = (plantilla, valores) =>
  plantilla.replace(/\{\{?(\w+)\}?\}/g, (m, k) => (valores[k] !== undefined && valores[k] !== null ? String(valores[k]) : m));
