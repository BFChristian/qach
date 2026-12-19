import path from 'node:path';
import { contextoRepo } from '../config.js';
import { loteActual, leerLote, corridasDeLote, rutaCorrida, rutaLote, guardarLote } from '../lote.js';
import { lineasReporte, generarAllure, lineasPorVersion } from '../reporte.js';
import { catalogoVersiones } from '../entorno.js';
import { rel } from '../util/fs.js';
import { EXIT } from '../salida.js';

export default async function report(ctx) {
  const repo = contextoRepo(ctx.cwd);
  if (ctx.flags.app !== undefined) {
    if (typeof ctx.flags.app !== 'string') return { codigo: EXIT.USO, lineas: ['Uso: qach report --app <versión>'] };
    const lineas = lineasPorVersion(repo, ctx.flags.app);
    if (lineas) return { codigo: EXIT.OK, lineas };
    const conocidas = Object.keys(catalogoVersiones(repo));
    return { codigo: EXIT.FALLA, lineas: [`No hay corridas con la app ${ctx.flags.app}.${conocidas.length ? ` Versiones conocidas: ${conocidas.join(', ')}.` : ''}`] };
  }
  const lote = ctx.args[0] ? leerLote(repo, ctx.args[0]) : loteActual(repo);
  if (!lote) return { codigo: EXIT.FALLA, lineas: ['No hay lotes todavía.'] };
  const lineas = [];
  if (ctx.flags.allure) {
    const dirs = corridasDeLote(repo, lote.id)
      .filter((r) => r.estado !== 'cancelado')
      .map((r) => path.join(rutaCorrida(repo, lote.id, r.id), 'allure-results'));
    const a = generarAllure(repo, dirs, path.join(rutaLote(repo, lote.id), `${lote.jira ?? lote.id}_allure.html`));
    if (a.ok) {
      lote.allure = rel(repo.raiz, a.ruta);
      guardarLote(repo, lote);
    } else lineas.push(`Allure: ${a.motivo}`);
  }
  lineas.unshift(...lineasReporte(repo, lote.id));
  const conFallas = corridasDeLote(repo, lote.id).some((r) => r.estado === 'falla' || r.estado === 'error');
  return { codigo: conFallas ? EXIT.FALLA : EXIT.OK, lineas };
}
