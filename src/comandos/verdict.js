// qach verdict <run|last> ["<escenario>" <app|test|env|data|flaky|clear> ["nota"]]
// Sin escenario lista las fallas de la corrida con su veredicto. Lo decide el usuario: el agente solo lo registra.
import path from 'node:path';
import { contextoRepo } from '../config.js';
import { corridaPedida, rutaCorrida, conLock, leerLote } from '../lote.js';
import { leerJson, escribirJson, rel } from '../util/fs.js';
import { normalizar } from '../util/texto.js';
import { esFalla } from '../allure.js';
import { EXIT, QachError, errorPreguntar } from '../salida.js';
import { TIPOS, SINONIMOS, FUERA_DEL_FRENO, rutaVeredictos, leerVeredictos, textoVeredicto, recalcularFirmas } from '../veredictos.js';

const USO = 'qach verdict <run|last> "<escenario>" <app|test|env|data|flaky|clear> ["nota"]';

export default async function verdict(ctx) {
  const repo = contextoRepo(ctx.cwd);
  const [runPedido, textoEsc, tipoPedido, ...nota] = ctx.args;
  const r = corridaPedida(repo, runPedido);
  if (!r) return { codigo: EXIT.FALLA, lineas: [runPedido && runPedido !== 'last' ? `No encuentro la corrida ${runPedido}.` : 'No hay corridas.'] };
  const resumen = leerJson(path.join(rutaCorrida(repo, r.lote, r.id), 'resumen.json'));
  // Las fallas y lo que pasó recién al reintentar (candidato a flaky).
  const candidatos = (resumen?.escenarios ?? []).filter((e) => esFalla(e.estado) || e.intentos.some((i) => i !== 'passed'));
  const actuales = leerVeredictos(repo, r.lote, r.id);

  if (!textoEsc) {
    if (!candidatos.length) return { codigo: EXIT.OK, lineas: [`La corrida ${r.id} no tiene fallas ni reintentos.`] };
    return {
      codigo: EXIT.OK,
      lineas: [
        `Corrida ${r.id} (${path.basename(r.feature)}):`,
        ...candidatos.map((e) => {
          const que = esFalla(e.estado) ? `✖ ${e.nombre} · ${e.causa ?? 'Causa desconocida'}` : `↻ ${e.nombre} · pasó al reintentar${e.reintento?.mensaje ? ` (antes: ${e.reintento.mensaje})` : ''}`;
          return `${que} · ${actuales[e.nombre] ? `veredicto: ${textoVeredicto(actuales[e.nombre])}` : 'sin veredicto'}`;
        }),
        `Uso: ${USO}`,
      ],
    };
  }

  const crudo = normalizar(tipoPedido ?? '');
  const tipo = SINONIMOS[crudo] ?? crudo;
  if (!TIPOS[tipo] && tipo !== 'clear') throw new QachError(EXIT.USO, `Tipo de veredicto: app | test | env | data | flaky (clear lo borra). Uso: ${USO}`);
  if (!candidatos.length) return { codigo: EXIT.FALLA, lineas: [`La corrida ${r.id} no tiene fallas ni reintentos.`] };
  const filtro = normalizar(textoEsc);
  const coinciden = candidatos.filter((e) => normalizar(e.nombre).includes(filtro));
  const exacto = coinciden.find((e) => normalizar(e.nombre) === filtro);
  if (!coinciden.length) return { codigo: EXIT.FALLA, lineas: [`Ninguna falla de ${r.id} coincide con "${textoEsc}". Fallas: ${candidatos.map((e) => e.nombre).join(' · ')}`] };
  if (coinciden.length > 1 && !exacto) {
    throw errorPreguntar([`¿Cuál? ${coinciden.map((e, i) => `${i + 1}. ${e.nombre}`).join(' · ')} → repetí con más texto del nombre`], `"${textoEsc}" coincide con ${coinciden.length} escenarios.`);
  }
  const esc = exacto ?? coinciden[0];

  const veredictos = conLock(repo.rutas.runs, () => {
    const v = leerVeredictos(repo, r.lote, r.id);
    if (tipo === 'clear') delete v[esc.nombre];
    else v[esc.nombre] = { tipo, nota: nota.join(' ').trim() || null, fecha: new Date().toISOString() };
    escribirJson(rutaVeredictos(repo, r.lote, r.id), v);
    recalcularFirmas(repo, r.id, resumen, v);
    return v;
  });

  const lineas = [tipo === 'clear' ? `Veredicto borrado: "${esc.nombre}" (${r.id}).` : `Veredicto de "${esc.nombre}" (${r.id}): ${textoVeredicto(veredictos[esc.nombre])}.`];
  if (tipo !== 'clear' && esFalla(esc.estado)) {
    lineas.push(FUERA_DEL_FRENO.has(tipo) ? 'No cuenta para el freno de fallas repetidas.' : 'Sigue contando para el freno: repetir la corrida no lo arregla.');
  }
  const lote = leerLote(repo, r.lote);
  if (lote?.jira) {
    const { regenerarTexto, rutaTexto } = await import('../jira/apilar.js');
    regenerarTexto(repo, lote.jira);
    lineas.push(`Texto de Jira actualizado: ${rel(repo.raiz, rutaTexto(repo, lote.jira))}`);
  }
  return { codigo: EXIT.OK, lineas };
}
