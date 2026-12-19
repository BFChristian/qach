// Borrador de bug a partir de una corrida fallida, con la plantilla de la skill qach-bugs.
// La evidencia no pasa por el modelo: links (build, sesión, Allure), las últimas capturas del escenario copiadas a una
// carpeta junto al borrador (para arrastrarlas a Jira) y un espacio marcado para pegarlas en la descripción.
import fs from 'node:fs';
import path from 'node:path';
import { contextoRepo } from '../config.js';
import { corridaPedida, rutaCorrida, leerLote } from '../lote.js';
import { leerJson, leerTexto, escribirTexto, rel, existe, asegurarDir } from '../util/fs.js';
import { abrirEnSistema } from '../util/proc.js';
import { nombreDeValor } from '../entorno.js';
import { corridasDeVersion, historialEscenarios } from '../reporte.js';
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
  const filtro = typeof ctx.flags.scenario === 'string' ? normalizar(ctx.flags.scenario) : null;
  const esc = filtro ? fallidos.find((e) => normalizar(e.nombre).includes(filtro)) : fallidos[0];
  if (!esc) return { codigo: EXIT.FALLA, lineas: [`Ningún escenario fallido coincide con "${ctx.flags.scenario}". Fallidos: ${fallidos.map((e) => e.nombre).join(' · ')}`] };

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
  const app = r.appNombre ?? nombreDeValor(repo, r.app) ?? r.app ?? '-';
  const rutaFeature = r.feature.split(/:(?=\d+$)/)[0];
  const hist = r.app ? historialEscenarios(corridasDeVersion(repo, r.app)).get(`${rutaFeature}|${esc.nombre}`) : null;
  const lote = leerLote(repo, r.lote);
  const sesion = typeof ctx.flags.session === 'string' ? ctx.flags.session : null;
  const esBrowserStack = /browserstack\.com/.test(resumen.buildUrl ?? '') || Boolean(repo.config.targets?.[r.target]?.browserstack);
  const base = path.join(repo.rutas.jira, 'bugs', `${sello()}-${slug(esc.nombre)}`);
  const capturas = (esc.capturas ?? []).filter(existe).slice(-3);
  if (capturas.length) {
    asegurarDir(base);
    capturas.forEach((c, i) => fs.copyFileSync(c, path.join(base, `${i + 1}${path.extname(c) || '.png'}`)));
  }
  const datos = {
    titulo: `[${feature.nombre || path.basename(r.feature)}] ${esc.nombre}: ${esc.causa ?? 'falla'}`,
    ambiente: repo.config.jira.ambiente || '(completar)',
    app,
    target: r.target,
    fecha: fechaCorta(new Date(r.fin ?? Date.now())),
    feature: `${feature.nombre} (${r.feature})`,
    escenario: esc.nombre,
    pasos: lineasPasos.join('\n'),
    esperado: esperados.length ? esperados.map((p) => `- ${p.texto}`).join('\n') : '- (completar)',
    actual: `- Falla en el paso: ${esc.paso ?? '(sin dato)'}\n- Error: ${esc.mensaje || '(sin mensaje)'}`,
    causa: esc.causa ?? 'Causa desconocida',
    frecuencia: `${esc.intentos.length} intento(s): ${esc.intentos.join(' → ')}${hist && hist.corridas > 1 ? ` · con la app ${app}: falló ${hist.fallas} de ${hist.corridas} corridas` : ''}`,
    evidencia: [
      resumen.buildUrl ? `- Build: ${resumen.buildUrl}` : r.importada && r.build ? `- Build: ${r.build}` : null,
      sesion ? `- Sesión del escenario: ${sesion}` : esBrowserStack ? '- Sesión del escenario: (link de la sesión en BrowserStack)' : null,
      lote?.allure ? `- Allure: adjuntar ${path.basename(lote.allure)}` : null,
      `- Corrida qach: ${r.id} (lote ${r.lote})`,
      '- 📎 Pegá acá la captura o el video',
    ]
      .filter(Boolean)
      .join('\n'),
  };
  const texto = rellenar(plantilla, datos);
  const destino = `${base}.md`;
  escribirTexto(destino, texto);
  const lineas = [`Borrador en ${rel(repo.raiz, destino)}. Ajustá título y resumen; crealo en Jira solo con el sí del usuario.`];
  if (capturas.length) lineas.push(`Capturas para adjuntar (${capturas.length}, las últimas del escenario): ${rel(repo.raiz, base)}/`);
  else lineas.push('Sin capturas del escenario en la corrida: el usuario pega la evidencia en el espacio marcado.');
  if (esBrowserStack && !sesion) lineas.push('Falta el link de la sesión: qach-runner lo trae con el MCP de BrowserStack → repetí con --session <url>.');
  if (ctx.flags.open) {
    if (capturas.length) lineas.push(abrirEnSistema(base, ctx.env) ? 'Abrí la carpeta de capturas.' : `No pude abrir la carpeta: ${rel(repo.raiz, base)}/`);
    else lineas.push('No hay carpeta de capturas para abrir.');
  }
  return { codigo: EXIT.OK, completo: true, lineas: [...lineas, '---', ...texto.trimEnd().split('\n')] };
}
