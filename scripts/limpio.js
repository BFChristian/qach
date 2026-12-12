#!/usr/bin/env node
// Control de limpieza del repo qach: que no se cuelen términos prohibidos, secretos ni datos personales.
//   node scripts/limpio.js                 revisa los archivos trackeados y los nuevos no ignorados
//   node scripts/limpio.js --staged        revisa solo lo que está en el índice (lo usa el pre-commit)
//   node scripts/limpio.js --instalar-hook instala el pre-commit local (.git/hooks, no se versiona)
// Los términos prohibidos viven FUERA del repo: ~/.config/qach/terminos-prohibidos.txt (uno por línea, # comenta)
// o la ruta de la variable QACH_TERMINOS.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const git = (...a) => execFileSync('git', a, { cwd: RAIZ, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const args = new Set(process.argv.slice(2));

if (args.has('--instalar-hook')) {
  const hooks = git('rev-parse', '--git-path', 'hooks').trim();
  const destino = path.resolve(RAIZ, hooks, 'pre-commit');
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.writeFileSync(destino, '#!/bin/sh\n# Instalado por scripts/limpio.js (local, no versionado)\nexec node scripts/limpio.js --staged\n', { mode: 0o755 });
  console.log(`Pre-commit instalado en ${path.relative(RAIZ, destino)}.`);
  process.exit(0);
}

const sinAcentos = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const rutaTerminos = process.env.QACH_TERMINOS || path.join(os.homedir(), '.config', 'qach', 'terminos-prohibidos.txt');
const terminos = fs.existsSync(rutaTerminos)
  ? fs
      .readFileSync(rutaTerminos, 'utf8')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'))
  : null;

const EMAILS_OK = /@(example\.(com|org|net)|anthropic\.com|users\.noreply\.github\.com)$/i;
const PATRONES = [
  ['secreto', /AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{36,}|xox[baprs]-[A-Za-z0-9-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}/],
  ['credencial', /(password|passwd|contrase[ñn]a|secret|token|api[_-]?key)\w*\s*[:=]\s*['"`][^'"`\s]{8,}['"`]/i],
  ['dni', /\bDNI\b\D{0,3}\d{7,8}\b|\b\d{1,2}\.\d{3}\.\d{3}\b/],
  ['cuit', /\b(20|23|24|27|30|33|34)-\d{8}-\d\b/],
  ['url-interna', /https?:\/\/[\w.-]+\.(internal|corp|local|intranet)\b/i],
];
// Excepciones conocidas del propio kit (fixtures y tests usan datos inventados a propósito).
const EXCEPCIONES = [
  { archivo: /^test\//, tipos: new Set(['credencial']) },
  { archivo: /^src\/auditoria\/reglas\.js$|^scripts\/limpio\.js$/, tipos: new Set(['credencial', 'secreto']) },
];

const archivos = args.has('--staged')
  ? git('diff', '--cached', '--name-only', '--diff-filter=ACMR').split('\n').filter(Boolean)
  : git('ls-files', '-co', '--exclude-standard').split('\n').filter(Boolean);
const leer = (f) => (args.has('--staged') ? git('show', `:${f}`) : fs.readFileSync(path.join(RAIZ, f), 'utf8'));

const hallazgos = [];
for (const f of archivos) {
  if (!args.has('--staged') && !fs.existsSync(path.join(RAIZ, f))) continue;
  let texto;
  try {
    texto = leer(f);
  } catch {
    continue;
  }
  if (texto.includes('\u0000')) continue; // binario
  const excepto = EXCEPCIONES.filter((e) => e.archivo.test(f)).flatMap((e) => [...e.tipos]);
  const enRuta = sinAcentos(f);
  for (const t of terminos ?? []) if (enRuta.includes(sinAcentos(t))) hallazgos.push(`${f} [término en la ruta] "${t}"`);
  texto.split('\n').forEach((linea, i) => {
    const plana = sinAcentos(linea);
    for (const t of terminos ?? []) if (plana.includes(sinAcentos(t))) hallazgos.push(`${f}:${i + 1} [término] "${t}"`);
    for (const [tipo, re] of PATRONES) if (!excepto.includes(tipo) && re.test(linea)) hallazgos.push(`${f}:${i + 1} [${tipo}] ${linea.trim().slice(0, 100)}`);
    for (const m of linea.matchAll(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g)) if (!EMAILS_OK.test(m[0]) && !/^[\w.+-]+@\d/.test(m[0])) hallazgos.push(`${f}:${i + 1} [email] ${m[0]}`);
  });
}

const aviso = terminos ? `${terminos.length} términos de ${rutaTerminos.replace(os.homedir(), '~')}` : `sin lista de términos (${rutaTerminos.replace(os.homedir(), '~')} no existe): solo patrones`;
if (hallazgos.length) {
  console.log(`✖ ${hallazgos.length} hallazgos en ${archivos.length} archivos (${aviso}):`);
  for (const h of hallazgos.slice(0, 50)) console.log(`  ${h}`);
  if (hallazgos.length > 50) console.log(`  … y ${hallazgos.length - 50} más`);
  process.exit(1);
}
console.log(`✔ Limpio: ${archivos.length} archivos revisados (${aviso}).`);
