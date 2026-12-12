// qach setup [--claude] [--quitar]: instala o actualiza agentes y skills en el perfil del usuario.
// Nunca toca repos, ni el mcp.json de VS Code (solo lo lee para detectar el MCP de Jira).
import fs from 'node:fs';
import path from 'node:path';
import { rutasPerfil, cargarModelos, detectarMcpJira, TOOLS_JIRA, TOOLS_ANALIZAR, comandoQach, versionKit } from '../perfil.js';
import { leerJson, escribirJson, escribirTexto, borrar, existe, asegurarDir } from '../util/fs.js';
import { EXIT } from '../salida.js';

const RESTOS_HUMO = (p) => [path.join(p.copilotAgentes, 'qach-humo.agent.md'), path.join(p.copilotAgentes, 'qach-humo-sub.agent.md'), path.join(p.copilotSkills, 'qach-humo')];
const ALIAS_CLAUDE = { read: ['Read'], search: ['Grep', 'Glob'], edit: ['Edit', 'Write'], execute: ['Bash'], agent: [], todo: ['TodoWrite'], web: ['WebFetch'] };

const listaYaml = (arr) => `[${arr.map((x) => `'${String(x).replace(/'/g, "''")}'`).join(', ')}]`;

// Con core.autocrlf (Git para Windows) el kit queda con CRLF: lo instalado sale siempre con LF.
const leerLf = (p) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');

function separar(texto) {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(texto);
  return m ? { frente: m[1].split('\n'), cuerpo: m[2] } : { frente: [], cuerpo: texto };
}

// Los textos dicen siempre `qach`; si en esta máquina no está en el PATH, el agente lleva una sola nota con el comando real.
function reemplazos(texto, v) {
  const t = texto
    .replace(/\{\{modelo:(\w+)\}\}/g, (_, n) => listaYaml(v.modelos.niveles[n] ?? []))
    .replace(/\{\{tools:jira\}\}/g, listaYaml(['read', 'execute', ...v.toolsJira]))
    .replace(/\{\{tools:analizar\}\}/g, listaYaml(['read', 'execute', ...v.toolsAnalizar]))
    .replace(/\{\{jira:mcp\}\}/g, v.textoMcp)
    .replace(/\{\{analizar:mcp\}\}/g, v.textoMcpAnalizar)
    .replaceAll('{{QACH}}', 'qach');
  if (v.qach === 'qach') return t;
  return t.replace(/^(---\n[\s\S]*?\n---\n)/, `$1> En esta máquina \`qach\` no está en el PATH: en la terminal usá \`${v.qach}\` cada vez que diga \`qach\`.\n\n`);
}

// Plantilla Copilot → agente de Claude Code (o skill, para el agente principal).
function aClaude(plantilla, v, { comoSkill }) {
  const { frente, cuerpo } = separar(plantilla);
  const salida = [];
  for (const l of frente) {
    const [clave] = l.split(':');
    if (['name', 'description', 'skills'].includes(clave)) {
      if (comoSkill && clave === 'skills') continue;
      salida.push(comoSkill && clave === 'description' ? `${l} Invocar con /qach.` : l);
    } else if (clave === 'model' && !comoSkill) {
      const nivel = /\{\{modelo:(\w+)\}\}/.exec(l)?.[1];
      if (nivel && v.modelos.claude[nivel]) salida.push(`model: ${v.modelos.claude[nivel]}`);
    } else if (clave === 'tools' && !comoSkill && !/\{\{tools:/.test(l)) {
      const alias = [...l.matchAll(/'([^']+)'/g)].map((x) => x[1]);
      const tools = [...new Set(alias.flatMap((a) => ALIAS_CLAUDE[a] ?? []))];
      if (tools.length) salida.push(`tools: ${tools.join(', ')}`);
    }
  }
  return reemplazos(`---\n${salida.join('\n')}\n---\n${cuerpo}`, v);
}

function copiarSkill(origen, destino, v, escritos) {
  borrar(destino);
  for (const ent of fs.readdirSync(origen, { withFileTypes: true })) {
    const o = path.join(origen, ent.name);
    const d = path.join(destino, ent.name);
    if (ent.isDirectory()) copiarSkill(o, d, v, escritos);
    else {
      // bug.md tiene sus propios {{campos}}: solo se reemplaza {{QACH}}.
      escribirTexto(d, ent.name.endsWith('.md') ? leerLf(o).replaceAll('{{QACH}}', 'qach') : fs.readFileSync(o));
      escritos.push(d);
    }
  }
}

function quitarInstalado(manifiesto, conservar = new Set()) {
  let n = 0;
  for (const p of [...(manifiesto?.archivos ?? []), ...(manifiesto?.carpetas ?? [])]) {
    if (conservar.has(p) || !existe(p)) continue;
    borrar(p);
    n++;
  }
  return n;
}

export default async function setup(ctx) {
  const p = rutasPerfil(ctx.env);
  const casa = (x) => x.replace(p.home, '~').split(path.sep).join('/');
  const previo = leerJson(p.manifiesto);
  const humo = RESTOS_HUMO(p).filter(existe);
  for (const r of humo) borrar(r);

  if (ctx.flags.quitar) {
    const n = quitarInstalado(previo);
    borrar(p.manifiesto);
    return {
      codigo: EXIT.OK,
      lineas: [n || humo.length ? `qach quitado del perfil (${n} elementos${humo.length ? ` + ${humo.length} restos de la prueba de humo` : ''}).` : 'qach no estaba instalado en el perfil.', 'Los .qach/ de cada repo quedan; para borrarlos: qach uninstall --todo en cada repo.'],
    };
  }

  const kit = ctx.kitDir;
  const claude = Boolean(ctx.flags.claude);
  const mcp = detectarMcpJira(ctx.env, ctx.cwd);
  const v = {
    modelos: cargarModelos(kit, ctx.env),
    qach: comandoQach(kit, ctx.env),
    toolsJira: mcp ? TOOLS_JIRA.map((t) => `${mcp.servidor}/${t}`) : [],
    toolsAnalizar: mcp ? TOOLS_ANALIZAR.map((t) => `${mcp.servidor}/${t}`) : [],
    textoMcpAnalizar: mcp
      ? `Jira y Confluence por MCP (\`${mcp.servidor}\`), solo lectura: \`getJiraIssue\`, \`searchJiraIssuesUsingJql\`, \`searchConfluenceUsingCql\`, \`getConfluencePage\`.`
      : 'Sin MCP de Atlassian: pedí con `PREGUNTA:` que el usuario pegue la historia (descripción y criterios) y los textos o links de la documentación.',
    textoMcp: mcp
      ? `Jira por MCP (\`${mcp.servidor}\`): leer con \`getJiraIssue\`, buscar con \`searchJiraIssuesUsingJql\`, escribir con \`editJiraIssue\`, \`createJiraIssue\` o \`addCommentToJiraIssue\` (siempre con el texto aprobado).`
      : 'Sin MCP de Jira: entregá el texto como bloque markdown y usá `--copiar` para dejarlo en el portapapeles. Si el usuario quiere el MCP, que lo configure en VS Code y vuelva a correr `qach setup`.',
  };
  const plantillas = fs.readdirSync(path.join(kit, 'plantillas', 'copilot')).filter((f) => f.endsWith('.agent.md')).sort();
  const skills = fs.readdirSync(path.join(kit, 'skills'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  const archivos = [];
  const carpetas = [];

  for (const f of plantillas) {
    const plantilla = leerLf(path.join(kit, 'plantillas', 'copilot', f));
    const destino = path.join(p.copilotAgentes, f);
    escribirTexto(destino, reemplazos(plantilla, v));
    archivos.push(destino);
    if (claude) {
      const nombre = f.replace('.agent.md', '');
      if (nombre === 'qach') {
        const d = path.join(p.claudeSkills, 'qach', 'SKILL.md');
        escribirTexto(d, aClaude(plantilla, v, { comoSkill: true }));
        carpetas.push(path.dirname(d));
      } else {
        const d = path.join(p.claudeAgentes, `${nombre}.md`);
        escribirTexto(d, aClaude(plantilla, v, { comoSkill: false }));
        archivos.push(d);
      }
    }
  }
  // Las skills van a un solo lugar: con --claude, a ~/.claude/skills (VS Code también lo lee); si no, a ~/.copilot/skills.
  const dirSkills = claude ? p.claudeSkills : p.copilotSkills;
  for (const s of skills) {
    const destino = path.join(dirSkills, s);
    copiarSkill(path.join(kit, 'skills', s), destino, v, []);
    carpetas.push(destino);
  }
  const quitados = quitarInstalado(previo, new Set([...archivos, ...carpetas]));
  asegurarDir(p.config);
  escribirJson(p.manifiesto, { version: versionKit(kit), fecha: ctx.ahora().toISOString(), claude, qach: v.qach, mcpJira: mcp?.servidor ?? null, archivos, carpetas });

  const m = v.modelos;
  const lineas = [
    `${previo ? 'Actualizado' : 'Instalado'}: ${plantillas.length} agentes en ${casa(p.copilotAgentes)} · ${skills.length} skills en ${casa(dirSkills)}${claude ? ` · variante Claude Code en ${casa(p.claudeAgentes)} y /qach` : ''}`,
    ...['barato', 'medio', 'codigo'].map((n) => `  ${n.padEnd(7)} ${(m.niveles[n] ?? []).map((x) => x.replace(/ \(copilot\)$/, '')).join(' → ')}${m.origen[n] === 'usuario' ? ' (tuyo)' : ''}`),
    mcp ? `Jira: MCP "${mcp.servidor}" detectado → qach-jira puede leer y, con tu sí, escribir.` : 'Jira: sin MCP detectado → qach-jira entrega markdown y lo copia al portapapeles.',
    `Los agentes llaman al CLI como: ${v.qach}${v.qach === 'qach' ? '' : '  (para acortarlo: npm link desde el kit y qach setup de nuevo)'}`,
    ...(humo.length ? [`Se quitaron ${humo.length} restos de la prueba de humo.`] : []),
    ...(quitados ? [`Se quitaron ${quitados} elementos de una instalación anterior que ya no corresponden.`] : []),
    ...(claude ? ['Ojo: VS Code también lee ~/.claude/agents; si ves los subagentes duplicados en el selector, avisame.'] : []),
    'Siguiente: en VS Code elegí "qach" en el selector de agentes. Para ver el gasto por subagente: chat.subagents.showCreditUsage.',
  ];
  return { codigo: EXIT.OK, lineas };
}
