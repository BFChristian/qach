// Logs filtrados: nunca devuelve más de presupuesto.lineasLog (80) líneas.
import path from 'node:path';
import { contextoRepo } from '../config.js';
import { corridaPedida, rutaCorrida } from '../lote.js';
import { leerJson, leerTexto } from '../util/fs.js';
import { leerResultados, esFalla } from '../allure.js';
import { EXIT, errorUso } from '../salida.js';

const sinAnsi = (s) => s.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
const RUIDO = /^\s*$|^\s*at .*node_modules|^\s*at (node:|internal\/)|DEBUG|^\[0-0\] ?$/;

export default async function logs(ctx) {
  const repo = contextoRepo(ctx.cwd);
  const max = Math.min(80, repo.config.presupuesto.lineasLog ?? 80);
  const r = corridaPedida(repo, ctx.args[0]);
  if (!r) return { codigo: EXIT.FALLA, lineas: ['No hay corridas.'] };
  const dir = rutaCorrida(repo, r.lote, r.id);
  const lineas = [`Corrida ${r.id} · ${path.basename(r.feature)} · ${r.target} · ${r.estado}`];

  if (ctx.flags.failed) {
    const escenarios = leerResultados(path.join(dir, 'allure-results')).filter((e) => esFalla(e.estado));
    const resumen = leerJson(path.join(dir, 'resumen.json'));
    if (!escenarios.length) lineas.push(resumen?.total === 0 ? 'Sin resultados de Allure: revisá con --grep sobre el log.' : 'Sin escenarios fallidos.');
    for (const e of escenarios) {
      const i = e.intentos.at(-1);
      const causa = resumen?.escenarios?.find((x) => x.id === e.id)?.causa;
      lineas.push(`✖ ${e.nombre} (intentos: ${e.intentos.map((x) => x.estado).join(' → ')})${causa ? ` · causa: ${causa}` : ''}`);
      if (i.paso) lineas.push(`  paso: ${i.paso}`);
      lineas.push(...sinAnsi(i.mensaje).split('\n').filter((l) => l.trim()).slice(0, 3).map((l) => `  ${l.trim().slice(0, 240)}`));
      lineas.push(...sinAnsi(i.traza).split('\n').filter((l) => /^\s*at /.test(l) && !RUIDO.test(l)).slice(0, 3).map((l) => `  ${l.trim().slice(0, 200)}`));
    }
    return { codigo: EXIT.OK, lineas: lineas.slice(0, max), completo: true };
  }

  const log = sinAnsi(leerTexto(path.join(dir, 'run.log'), '')).split('\n');
  if (typeof ctx.flags.grep === 'string') {
    let re;
    try {
      re = new RegExp(ctx.flags.grep, 'i');
    } catch {
      throw errorUso(`Regex inválida: ${ctx.flags.grep}`);
    }
    const out = [];
    log.forEach((l, i) => {
      if (re.test(l)) out.push(`${i + 1}: ${l.trim().slice(0, 240)}`, ...(log[i + 1]?.trim() ? [`${i + 2}: ${log[i + 1].trim().slice(0, 240)}`] : []));
    });
    lineas.push(...(out.length ? [...new Set(out)] : ['Sin coincidencias.']));
    return { codigo: EXIT.OK, lineas: lineas.slice(0, max), completo: true };
  }

  const utiles = log.filter((l) => !RUIDO.test(l)).map((l) => l.trim().slice(0, 240));
  lineas.push(...utiles.slice(-Math.min(30, max - 1)));
  return { codigo: EXIT.OK, lineas, completo: true };
}
