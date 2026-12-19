// qach doctor: chequeos rápidos de perfil y repo. Solo lee (del .env, solo los nombres de las claves).
import fs from 'node:fs';
import path from 'node:path';
import { rutasPerfil, versionKit, detectarMcpJira, detectarMcpJiraClaude } from '../perfil.js';
import { contextoRepo } from '../config.js';
import { raizRepo, leerExclude } from '../util/git.js';
import { existeComando } from '../util/proc.js';
import { leerJson, existe } from '../util/fs.js';
import { estadoConocimiento } from '../mapa.js';
import { preguntasPendientes } from '../detectar.js';
import { versionPorDefecto, compararEnvEjemplo } from '../entorno.js';
import { loteActual, corridasDeLote, supervisorVivo, ACTIVOS } from '../lote.js';
import { tokenizarComando } from '../util/texto.js';
import { EXIT } from '../salida.js';

export default async function doctor(ctx) {
  const ok = [];
  const avisos = [];
  const errores = [];
  const [mayor] = process.versions.node.split('.').map(Number);
  (mayor >= 20 ? ok : errores).push(`Node ${process.versions.node}${mayor >= 20 ? '' : ' (hace falta 20 o más)'}`);

  const p = rutasPerfil(ctx.env);
  const man = leerJson(p.manifiesto);
  if (!man) avisos.push('Agentes y skills no instalados en el perfil → qach setup');
  else {
    const faltan = [...man.archivos, ...man.carpetas].filter((f) => !existe(f));
    if (faltan.length) errores.push(`Faltan ${faltan.length} archivos instalados (ej. ${faltan[0]}) → qach setup`);
    else if (man.version !== versionKit(ctx.kitDir)) avisos.push(`Agentes de la versión ${man.version}; el kit es ${versionKit(ctx.kitDir)} → qach setup`);
    else ok.push(`Agentes y skills ${man.version}${man.claude ? ' (+ Claude Code)' : ''}`);
    const mcp = detectarMcpJira(ctx.env, ctx.cwd);
    if ((mcp?.servidor ?? null) !== (man.mcpJira ?? null)) avisos.push(`MCP de Jira ${mcp ? `"${mcp.servidor}" disponible` : 'ya no detectado'} y los agentes no lo reflejan → qach setup`);
    if (man.claude) {
      const mcpClaude = detectarMcpJiraClaude(ctx.env, ctx.cwd);
      if ((mcpClaude?.servidor ?? null) !== (man.mcpJiraClaude ?? null)) avisos.push(`MCP de Jira en Claude Code ${mcpClaude ? `"${mcpClaude.servidor}" disponible` : 'ya no detectado'} y los agentes no lo reflejan → qach setup --claude`);
    }
  }
  if (existe(path.join(p.copilotAgentes, 'qach-humo.agent.md'))) avisos.push('Quedan restos de la prueba de humo → qach setup los quita');

  const notif = process.platform === 'darwin' ? 'osascript' : process.platform === 'win32' ? 'powershell' : 'notify-send';
  (existeComando(notif) ? ok : avisos).push(`Notificaciones del sistema (${notif})${existeComando(notif) ? '' : ' no disponibles: vas a tener que preguntar el estado'}`);

  if (raizRepo(ctx.cwd)) {
    const repo = contextoRepo(ctx.cwd, { requerirConfig: false });
    if (!repo.config) avisos.push('qach no está instalado en este repo → qach install');
    else {
      ok.push(`Repo ${path.basename(repo.raiz)}: ${repo.config.stack}/${repo.config.plataforma}`);
      if (!leerExclude(repo.raiz).includes('.qach/')) errores.push('.qach/ no está en .git/info/exclude → qach install');
      const preguntas = preguntasPendientes(repo.config, { hayVersion: Boolean(versionPorDefecto(repo)) });
      if (preguntas.length) avisos.push(`Config incompleta: ${preguntas.length} pregunta(s) → qach install`);
      const c = estadoConocimiento(repo, ctx.ahora());
      (c.estado === 'vigente' ? ok : avisos).push(`Conocimiento ${c.estado}${c.motivo ? ` (${c.motivo})` : ''}`);
      const allure = repo.config.allure?.comando;
      if (allure) {
        const bin = tokenizarComando(allure)[0];
        (existeComando(bin) ? ok : avisos).push(`Allure: ${allure}${existeComando(bin) ? '' : ' (no encontrado: no habrá Allure combinado)'}`);
      }
      const restos = Object.values(repo.config.confs ?? {})
        .filter(Boolean)
        .flatMap((conf) => {
          const dir = path.dirname(path.join(repo.raiz, conf));
          return existe(dir) ? fs.readdirSync(dir).filter((f) => /^\.qach-r-/.test(f)) : [];
        });
      const env = compararEnvEjemplo(repo.raiz);
      if (env) {
        const nombres = (l) => `${l.slice(0, 10).join(', ')}${l.length > 10 ? ` y ${l.length - 10} más` : ''}`;
        if (env.sinEnv) avisos.push(`No hay .env y ${env.ejemplo} tiene ${env.esperadas} claves: copialo y completá los valores`);
        else if (env.faltan.length || env.vacias.length) {
          avisos.push(
            `.env contra ${env.ejemplo}: ${[env.faltan.length ? `faltan ${nombres(env.faltan)}` : null, env.vacias.length ? `vacías ${nombres(env.vacias)}` : null].filter(Boolean).join(' · ')} (qach no edita el .env: completalo vos)`,
          );
        } else ok.push(`.env con las ${env.esperadas} claves de ${env.ejemplo}${env.extra.length ? ` (y ${env.extra.length} propias)` : ''}`);
      }
      const lote = loteActual(repo);
      const activas = lote ? corridasDeLote(repo, lote.id).filter((r) => ACTIVOS.has(r.estado)) : [];
      if (activas.length && !supervisorVivo(lote)) errores.push(`Lote ${lote.id} con ${activas.length} corridas activas y sin supervisor → qach run --resume`);
      else if (restos.length && !activas.length) avisos.push(`${restos.length} conf(s) envoltorio huérfanas junto a las confs → qach uninstall las limpia`);
    }
  }
  const lineas = [...errores.map((l) => `✖ ${l}`), ...avisos.map((l) => `⚠ ${l}`), ...ok.map((l) => `✔ ${l}`)];
  return { codigo: errores.length ? EXIT.FALLA : EXIT.OK, lineas };
}
