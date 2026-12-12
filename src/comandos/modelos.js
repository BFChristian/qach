// qach modelos [lista] | set <nivel> <modelo…> | reset [nivel]
// El override vive en ~/.config/qach/modelos.json; se aplica con qach setup.
import fs from 'node:fs';
import path from 'node:path';
import { rutasPerfil, cargarModelos, conSufijoCopilot, NIVELES } from '../perfil.js';
import { leerJson, escribirJson, borrar } from '../util/fs.js';
import { EXIT, errorUso } from '../salida.js';

function agentesPorNivel(kitDir) {
  const dir = path.join(kitDir, 'plantillas', 'copilot');
  const out = {};
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.agent.md'))) {
    const nivel = /\{\{modelo:(\w+)\}\}/.exec(fs.readFileSync(path.join(dir, f), 'utf8'))?.[1];
    if (nivel) (out[nivel] ??= []).push(f.replace('.agent.md', ''));
  }
  return out;
}

export default async function modelos(ctx) {
  const p = rutasPerfil(ctx.env);
  const [accion = 'lista', nivel, ...resto] = ctx.args;
  const usuario = leerJson(p.modelos, {});

  if (accion === 'set') {
    if (!NIVELES.includes(nivel) || !resto.length) throw errorUso(`Uso: qach modelos set <${NIVELES.join('|')}> "<modelo 1>" ["<modelo 2>" …]`);
    escribirJson(p.modelos, { ...usuario, niveles: { ...(usuario.niveles ?? {}), [nivel]: resto.map(conSufijoCopilot) } });
    return { codigo: EXIT.OK, lineas: [`Nivel ${nivel}: ${resto.map(conSufijoCopilot).join(' → ')}`, 'Aplicalo con: qach setup'] };
  }
  if (accion === 'reset') {
    if (nivel) {
      if (!NIVELES.includes(nivel)) throw errorUso(`Nivel desconocido: ${nivel}`);
      const niveles = { ...(usuario.niveles ?? {}) };
      delete niveles[nivel];
      escribirJson(p.modelos, { ...usuario, niveles });
    } else borrar(p.modelos);
    return { codigo: EXIT.OK, lineas: [`${nivel ? `Nivel ${nivel}` : 'Todos los niveles'} vuelven a los del kit. Aplicalo con: qach setup`] };
  }
  if (accion !== 'lista') throw errorUso('Uso: qach modelos [lista] | set <nivel> <modelo…> | reset [nivel]');

  const m = cargarModelos(ctx.kitDir, ctx.env);
  const agentes = agentesPorNivel(ctx.kitDir);
  return {
    codigo: EXIT.OK,
    lineas: [
      'qach (agente principal): el modelo que elijas en el selector (Auto tiene 10% de descuento).',
      ...NIVELES.map((n) => `${n.padEnd(7)} ${(m.niveles[n] ?? []).join(' → ')}${m.origen[n] === 'usuario' ? ' (tuyo)' : ''} · ${(agentes[n] ?? []).join(', ')}`),
      'Para un problema difícil, elegí un modelo fuerte en el selector solo para ese rato.',
    ],
  };
}
