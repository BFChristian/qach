// Resolución de "ejecutá alta cliente" → archivo de test, por alias o búsqueda puntuada.
import path from 'node:path';
import { existe, rel } from './util/fs.js';
import { normalizar, tokens } from './util/texto.js';
import { cargarFeatures } from './gherkin.js';
import { archivosDe } from './mapa.js';

const contiene = (campo, t) => campo.split(' ').some((p) => p === t || (t.length >= 4 && p.startsWith(t)) || (p.length >= 4 && t.startsWith(p)));

function catalogo(repo) {
  const { raiz, config } = repo;
  if (config.rutas.features.length) {
    return cargarFeatures(raiz, config.rutas.features).map((f) => ({
      ruta: f.ruta,
      nombre: f.nombre || path.basename(f.ruta),
      campos: [
        [normalizar(path.basename(f.ruta, '.feature')), 3],
        [normalizar(f.nombre), 3],
        [normalizar(f.tags.join(' ')), 2],
        [normalizar(f.ruta.split('/').slice(-2, -1).join(' ')), 1],
        [normalizar(f.escenarios.map((e) => `${e.nombre} ${e.tags.join(' ')}`).join(' ')), 1],
      ],
      escenarios: f.escenarios.map((e) => ({ nombre: e.nombre, linea: e.linea, norm: normalizar(e.nombre) })),
    }));
  }
  return archivosDe(raiz, config.rutas.tests, (f) => /\.(spec|test)\.(m|c)?[tj]sx?$/.test(f)).map((r) => ({
    ruta: r,
    nombre: path.basename(r),
    campos: [
      [normalizar(path.basename(r).replace(/\.(spec|test)\..*$/, '')), 3],
      [normalizar(r.split('/').slice(0, -1).join(' ')), 1],
    ],
    escenarios: [],
  }));
}

// Cada grupo es un término de la consulta con sus equivalentes (config.sinonimos).
function grupos(frase, sinonimos = {}) {
  let resto = ` ${frase} `;
  const out = [];
  for (const [clave, valores] of Object.entries(sinonimos)) {
    const c = normalizar(clave);
    if (!c || !resto.includes(` ${c} `)) continue;
    resto = resto.replace(` ${c} `, ' ');
    out.push([c, ...[valores].flat().map(normalizar)].map(tokens).filter((a) => a.length));
  }
  return [...out, ...tokens(resto).map((t) => [[t]])].filter((g) => g.length);
}

const coincide = (campo, grupo) => grupo.some((alternativa) => alternativa.every((t) => contiene(campo, t)));

export function buscarTests(repo, consulta) {
  const { raiz, config } = repo;
  const limpia = consulta.trim();
  const [rutaSola, linea] = limpia.split(/:(?=\d+$)/);
  if (existe(path.join(raiz, rutaSola)) && /\.[a-z]+$/i.test(rutaSola)) {
    return { estado: 'resuelto', candidatos: [{ ruta: rel(raiz, path.join(raiz, rutaSola)) + (linea ? `:${linea}` : ''), puntaje: 100, motivo: 'ruta' }] };
  }
  const n = normalizar(limpia);
  for (const [alias, ruta] of Object.entries(config.alias ?? {})) {
    if (normalizar(alias) === n) return { estado: 'resuelto', candidatos: [{ ruta, puntaje: 100, motivo: `alias "${alias}"` }] };
  }
  const ts = grupos(n, config.sinonimos);
  if (!ts.length) return { estado: 'ninguno', candidatos: [] };
  const puntuados = [];
  for (const item of catalogo(repo)) {
    let puntaje = 0;
    const encontrados = new Set();
    for (const t of ts) {
      let mejor = 0;
      for (const [campo, peso] of item.campos) if (coincide(campo, t)) mejor = Math.max(mejor, peso);
      if (mejor) encontrados.add(t);
      puntaje += mejor;
    }
    if (!puntaje) continue;
    if (encontrados.size === ts.length) puntaje += 2;
    const escenario = item.escenarios.find((e) => ts.every((t) => coincide(e.norm, t)));
    puntuados.push({ ruta: item.ruta, nombre: item.nombre, puntaje, completo: encontrados.size === ts.length, escenario: escenario ? { nombre: escenario.nombre, linea: escenario.linea } : null });
  }
  puntuados.sort((a, b) => b.puntaje - a.puntaje || a.ruta.localeCompare(b.ruta));
  const top = puntuados.slice(0, 3);
  if (!top.length) return { estado: 'ninguno', candidatos: [] };
  const [a, b] = top;
  const claro = a.completo && (!b || a.puntaje >= b.puntaje * 1.5 || !b.completo);
  return { estado: claro ? 'resuelto' : 'ambiguo', candidatos: claro ? [a] : top };
}
