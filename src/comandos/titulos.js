// Títulos en español para el texto de Jira: se traducen una vez, quedan guardados y se pueden editar.
import fs from 'node:fs';
import path from 'node:path';
import { contextoRepo } from '../config.js';
import { leerJson, escribirJson } from '../util/fs.js';
import { EXIT, errorUso } from '../salida.js';

function originales(repo, key) {
  const dir = repo.rutas.jira;
  const archivos = key ? [`${key}.json`] : fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^[A-Z][A-Z0-9]+-\d+\.json$/.test(f)) : [];
  const out = new Set();
  for (const a of archivos) {
    const d = leerJson(path.join(dir, a));
    for (const f of Object.values(d?.features ?? {})) {
      out.add(f.nombre);
      for (const c of f.casos) out.add(c.escenario);
    }
  }
  return [...out];
}

export default async function titulos(ctx) {
  const repo = contextoRepo(ctx.cwd);
  const [accion = 'lista', ...resto] = ctx.args;
  const actuales = leerJson(repo.rutas.titulos, {});
  if (accion === 'pendientes') {
    const faltan = originales(repo, resto[0]?.toUpperCase()).filter((o) => !(o in actuales));
    if (!faltan.length) return { codigo: EXIT.OK, lineas: ['No hay títulos pendientes.'] };
    const glosario = repo.config.glosario ?? {};
    return {
      codigo: EXIT.OK,
      completo: true,
      lineas: [
        `${faltan.length} títulos sin traducir. Traducilos al español (si ya están en español, copialos igual) y guardalos con: qach titulos set < archivo.json`,
        ...(Object.keys(glosario).length ? [`Glosario: ${Object.entries(glosario).map(([k, v]) => `${k} → ${v}`).join(' · ')}`] : []),
        JSON.stringify(Object.fromEntries(faltan.slice(0, 60).map((o) => [o, ''])), null, 2),
      ],
    };
  }
  if (accion === 'set') {
    let nuevos;
    if (resto.length >= 2) nuevos = { [resto[0]]: resto.slice(1).join(' ') };
    else {
      try {
        nuevos = JSON.parse(await ctx.stdin());
      } catch {
        throw errorUso('Uso: qach titulos set "<original>" "<título>"  o  qach titulos set < archivo.json  ({"original": "título"})');
      }
    }
    const validos = Object.fromEntries(Object.entries(nuevos).filter(([, v]) => typeof v === 'string' && v.trim()));
    escribirJson(repo.rutas.titulos, { ...actuales, ...validos });
    return { codigo: EXIT.OK, lineas: [`Guardados ${Object.keys(validos).length} títulos. Regenerá el texto con qach jira <KEY>.`] };
  }
  if (accion === 'lista') {
    const entradas = Object.entries(actuales);
    return { codigo: EXIT.OK, lineas: entradas.length ? entradas.map(([o, t]) => `${o} → ${t}`) : ['Todavía no hay títulos guardados.'] };
  }
  throw errorUso('Uso: qach titulos pendientes [KEY] | set … | lista');
}
