// qach cobertura "<paso>" ["<paso>" …] | --archivo borrador.feature
// Para cada paso busca: step definition reutilizable (camino), escenarios que ya lo usan (posible objeto de prueba)
// o pasos parecidos. La decisión final (redundante / extiende / nuevo) la toma qach-disenar.
import path from 'node:path';
import { contextoRepo } from '../config.js';
import { cargarFeatures, parsearFeature, variantes } from '../gherkin.js';
import { cargarSteps, buscarDefiniciones, textoConcreto } from '../steps.js';
import { leerTexto } from '../util/fs.js';
import { normalizar, tokens } from '../util/texto.js';
import { EXIT, errorUso } from '../salida.js';

const jaccard = (a, b) => {
  const A = new Set(tokens(a));
  const B = new Set(tokens(b));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
};

export default async function cobertura(ctx) {
  const repo = contextoRepo(ctx.cwd);
  let pasos = ctx.args;
  if (typeof ctx.flags.archivo === 'string') {
    const f = parsearFeature(leerTexto(path.resolve(ctx.cwd, ctx.flags.archivo), ''), ctx.flags.archivo);
    pasos = [...f.fondo, ...f.escenarios.flatMap((e) => variantes(e)[0]?.pasos ?? e.pasos)].map((p) => p.texto);
  }
  if (!pasos.length) throw errorUso('Uso: qach cobertura "<paso 1>" "<paso 2>" …  |  qach cobertura --archivo <borrador.feature>');
  const features = cargarFeatures(repo.raiz, repo.config.rutas.features);
  const { defs } = cargarSteps(repo.raiz, repo.config.rutas.steps);
  const usos = []; // { texto, ruta, linea, escenario }
  for (const f of features) for (const e of f.escenarios) for (const p of [...f.fondo, ...e.pasos]) usos.push({ texto: textoConcreto(p.texto), ruta: f.ruta, linea: p.linea, escenario: e.nombre });

  const lineas = [];
  let sinCobertura = 0;
  pasos.forEach((texto, i) => {
    const t = textoConcreto(texto);
    const encontrados = buscarDefiniciones(defs, t);
    const iguales = usos.filter((u) => normalizar(u.texto) === normalizar(t));
    const mismaDef = encontrados.length ? usos.filter((u) => buscarDefiniciones(encontrados, u.texto).length) : [];
    let linea;
    if (iguales.length) {
      const lugares = [...new Map(iguales.map((u) => [`${u.ruta}:${u.linea}`, u])).values()];
      linea = `objeto de prueba? mismo paso en ${iguales.length} escenario(s): ${lugares
        .slice(0, 3)
        .map((u) => `${u.ruta}:${u.linea} (${iguales.filter((x) => x.ruta === u.ruta && x.linea === u.linea).length > 1 ? 'Background' : u.escenario})`)
        .join(' · ')}`;
    } else if (encontrados.length) {
      linea = `camino: ${encontrados.map((d) => `${d.ruta}:${d.linea}`).join(' y ')}${mismaDef.length ? ` · usado en ${mismaDef.length} paso(s), ej. ${mismaDef[0].ruta}:${mismaDef[0].linea}` : ' · sin uso todavía'}`;
    } else {
      sinCobertura++;
      const parecidos = usos
        .map((u) => ({ u, s: jaccard(u.texto, t) }))
        .filter((x) => x.s >= 0.5)
        .sort((a, b) => b.s - a.s)
        .slice(0, 2);
      linea = `sin cobertura${parecidos.length ? ` · parecidos: ${parecidos.map((x) => `"${x.u.texto}" ${x.u.ruta}:${x.u.linea}`).join(' · ')}` : ''}`;
    }
    lineas.push(`${i + 1}. "${texto}" → ${linea}`);
  });
  lineas.unshift(`Cobertura de ${pasos.length} pasos (${sinCobertura} sin cobertura). La decisión redundante / extiende / nuevo la toma qach-disenar.`);
  return { codigo: EXIT.OK, lineas, completo: true };
}
