// Borrador de bug a partir de una corrida fallida, con la plantilla de la skill qach-bugs.
import path from 'node:path';
import { contextoRepo } from '../config.js';
import { corridaPedida, rutaCorrida } from '../lote.js';
import { leerJson, leerTexto, escribirTexto, rel } from '../util/fs.js';
import { parsearFeature, variantes } from '../gherkin.js';
import { normalizar, fechaCorta, sello, slug, rellenar } from '../util/texto.js';
import { EXIT } from '../salida.js';
import { leerPlantilla } from '../plantillas.js';

export default async function bug(ctx) {
  const repo = contextoRepo(ctx.cwd);
  const r = corridaPedida(repo, ctx.args[0]);
  if (!r) return { codigo: EXIT.FALLA, lineas: ['No hay corridas.'] };
  const resumen = leerJson(path.join(rutaCorrida(repo, r.lote, r.id), 'resumen.json'));
  const fallidos = (resumen?.escenarios ?? []).filter((e) => e.estado === 'failed' || e.estado === 'broken');
  if (!fallidos.length) return { codigo: EXIT.FALLA, lineas: [`La corrida ${r.id} no tiene escenarios fallidos.`] };
  const filtro = typeof ctx.flags.escenario === 'string' ? normalizar(ctx.flags.escenario) : null;
  const esc = filtro ? fallidos.find((e) => normalizar(e.nombre).includes(filtro)) : fallidos[0];
  if (!esc) return { codigo: EXIT.FALLA, lineas: [`Ningún escenario fallido coincide con "${ctx.flags.escenario}". Fallidos: ${fallidos.map((e) => e.nombre).join(' · ')}`] };

  const feature = parsearFeature(leerTexto(path.join(repo.raiz, r.feature.split(/:(?=\d+$)/)[0]), ''), r.feature);
  let pasos = [];
  for (const e of feature.escenarios) {
    const v = variantes(e).find((x) => x.nombre === esc.nombre);
    if (v) {
      pasos = [...feature.fondo, ...v.pasos];
      break;
    }
  }
  const lineasPasos = pasos.length ? pasos.map((p, i) => `${i + 1}. ${p.keyword} ${p.texto}`) : ['(no se pudieron leer los pasos del feature)'];
  const esperados = pasos.filter((p, i) => /^(Then|Entonces)$/i.test(p.keyword) || (i > 0 && /^(And|Y|But|Pero)$/i.test(p.keyword) && /^(Then|Entonces)$/i.test(pasos[i - 1].keyword)));
  const plantilla = leerPlantilla(repo, ctx.kitDir, 'bug').texto;
  const datos = {
    titulo: `[${feature.nombre || path.basename(r.feature)}] ${esc.nombre}: ${esc.causa ?? 'falla'}`,
    ambiente: repo.config.jira.ambiente || '(completar)',
    app: r.app ?? '-',
    target: r.target,
    fecha: fechaCorta(new Date(r.fin ?? Date.now())),
    feature: `${feature.nombre} (${r.feature})`,
    escenario: esc.nombre,
    pasos: lineasPasos.join('\n'),
    esperado: esperados.length ? esperados.map((p) => `- ${p.texto}`).join('\n') : '- (completar)',
    actual: `- Falla en el paso: ${esc.paso ?? '(sin dato)'}\n- Error: ${esc.mensaje || '(sin mensaje)'}`,
    causa: esc.causa ?? 'Causa desconocida',
    frecuencia: `${esc.intentos.length} intento(s): ${esc.intentos.join(' → ')}`,
    evidencia: [
      resumen.buildUrl ? `- Build: ${resumen.buildUrl}` : r.importada && r.build ? `- Build: ${r.build}` : null,
      `- Corrida qach: ${r.id} (lote ${r.lote})`,
      ...(esc.capturas ?? []).slice(0, 3).map((c) => `- Captura: ${rel(repo.raiz, c)}`),
    ]
      .filter(Boolean)
      .join('\n'),
  };
  const texto = rellenar(plantilla, datos);
  const destino = path.join(repo.rutas.jira, 'bugs', `${sello()}-${slug(esc.nombre)}.md`);
  escribirTexto(destino, texto);
  return {
    codigo: EXIT.OK,
    completo: true,
    lineas: [`Borrador en ${rel(repo.raiz, destino)}. Ajustá título y resumen; crealo en Jira solo con el sí del usuario.`, '---', ...texto.trimEnd().split('\n')],
  };
}
