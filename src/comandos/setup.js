// qach setup [--claude] [--quitar]: instala o actualiza agentes y skills en el perfil del usuario.
// Nunca toca repos, ni el mcp.json de VS Code (solo lo lee para detectar el MCP de Jira).
import fs from 'node:fs';
import path from 'node:path';
import { rutasPerfil, cargarModelos, detectarMcpJira, detectarMcpJiraClaude, toolClaude, TOOLS_JIRA, TOOLS_ANALIZAR, comandoQach, versionKit } from '../perfil.js';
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
    } else if (clave === 'tools' && !comoSkill) {
      const conMcp = /\{\{tools:(jira|analizar)\}\}/.exec(l)?.[1];
      if (conMcp) {
        // Con el MCP en la config de Claude Code: lista cerrada con sus tools. Sin él (o con un conector de claude.ai,
        // que no se puede detectar) heredan las herramientas de la sesión, menos las que editan archivos.
        const mcp = conMcp === 'jira' ? v.toolsJira : v.toolsAnalizar;
        salida.push(v.mcp ? `tools: Read, Bash, ${mcp.join(', ')}` : 'disallowedTools: Edit, Write, NotebookEdit');
      } else {
        const alias = [...l.matchAll(/'([^']+)'/g)].map((x) => x[1]);
        const tools = [...new Set(alias.flatMap((a) => ALIAS_CLAUDE[a] ?? []))];
        if (tools.length) salida.push(`tools: ${tools.join(', ')}`);
      }
    }
  }
  return reemplazos(`---\n${salida.join('\n')}\n---\n${cuerpo}`, v);
}

// Tools y textos del MCP de Atlassian para cada variante. En Copilot las tools son <servidor>/<tool>; en Claude Code,
// mcp__<servidor>__<tool>. Sin MCP en la config, en Claude Code puede haber igual un conector de claude.ai.
// Cada tool del MCP de Atlassian pide el sitio (cloudId): se resuelve una vez y queda en la config del repo.
const SITIO =
  'Cada tool pide `cloudId`: usá `qach config get jira.sitio`. Si está vacío, `getAccessibleAtlassianResources` y `qach config set jira.sitio <url del sitio o cloudId>`; si hay más de un sitio, preguntá cuál con `PREGUNTA:`.';

function valoresMcp(mcp, variante) {
  const claude = variante === 'claude';
  const tool = (t) => (claude ? toolClaude(mcp.servidor, t) : `${mcp.servidor}/${t}`);
  if (mcp) {
    return {
      mcp,
      toolsJira: TOOLS_JIRA.map(tool),
      toolsAnalizar: TOOLS_ANALIZAR.map(tool),
      textoMcpAnalizar: `Jira y Confluence por MCP (\`${mcp.servidor}\`), solo lectura: \`getJiraIssue\`, \`searchJiraIssuesUsingJql\`, \`searchConfluenceUsingCql\`, \`getConfluencePage\`. ${SITIO}`,
      textoMcp: `Jira por MCP (\`${mcp.servidor}\`): leer con \`getJiraIssue\` solo lo que vas a escribir; escribir con \`createJiraIssue\`, \`addCommentToJiraIssue\` o \`editJiraIssue\` (este, solo en issues del usuario), siempre con el texto aprobado. ${SITIO}`,
    };
  }
  const pegar = 'pedí con `PREGUNTA:` que el usuario pegue la historia (descripción y criterios) y los textos o links de la documentación.';
  const markdown = 'entregá el texto como bloque markdown y usá `--copiar` para dejarlo en el portapapeles.';
  return {
    mcp: null,
    toolsJira: [],
    toolsAnalizar: [],
    textoMcpAnalizar: claude
      ? `Sin MCP de Atlassian en la config de Claude Code. Si en la sesión tenés tools de Jira y Confluence de un conector (\`getJiraIssue\`, \`searchJiraIssuesUsingJql\`, \`searchConfluenceUsingCql\`, \`getConfluencePage\`), usalas solo para leer. ${SITIO} Si no, ${pegar}`
      : `Sin MCP de Atlassian: ${pegar}`,
    textoMcp: claude
      ? `Sin MCP de Jira en la config de Claude Code. Si en la sesión tenés tools de Jira de un conector (\`getJiraIssue\`, \`editJiraIssue\`, \`createJiraIssue\`…), usalas con estas mismas reglas. ${SITIO} Si no, ${markdown} Si el usuario quiere el MCP, que lo agregue en Claude Code (\`claude mcp add\`, o el MCP remoto de Atlassian por stdio con \`mcp-remote\`) y vuelva a correr \`qach setup --claude\`.`
      : `Sin MCP de Jira: ${markdown} Si el usuario quiere el MCP, que lo configure en VS Code y vuelva a correr \`qach setup\`.`,
  };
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
  const base = { modelos: cargarModelos(kit, ctx.env), qach: comandoQach(kit, ctx.env) };
  const v = { ...base, ...valoresMcp(mcp, 'copilot') };
  const mcpClaude = claude ? detectarMcpJiraClaude(ctx.env, ctx.cwd) : null;
  const vClaude = { ...base, ...valoresMcp(mcpClaude, 'claude') };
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
        escribirTexto(d, aClaude(plantilla, vClaude, { comoSkill: true }));
        carpetas.push(path.dirname(d));
      } else {
        const d = path.join(p.claudeAgentes, `${nombre}.md`);
        escribirTexto(d, aClaude(plantilla, vClaude, { comoSkill: false }));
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
  escribirJson(p.manifiesto, { version: versionKit(kit), fecha: ctx.ahora().toISOString(), claude, qach: v.qach, mcpJira: mcp?.servidor ?? null, mcpJiraClaude: mcpClaude?.servidor ?? null, archivos, carpetas });

  const m = v.modelos;
  const lineas = [
    `${previo ? 'Actualizado' : 'Instalado'}: ${plantillas.length} agentes en ${casa(p.copilotAgentes)} · ${skills.length} skills en ${casa(dirSkills)}${claude ? ` · variante Claude Code en ${casa(p.claudeAgentes)} y /qach` : ''}`,
    ...['barato', 'medio', 'codigo'].map((n) => `  ${n.padEnd(7)} ${(m.niveles[n] ?? []).map((x) => x.replace(/ \(copilot\)$/, '')).join(' → ')}${m.origen[n] === 'usuario' ? ' (tuyo)' : ''}`),
    mcp ? `Jira: MCP "${mcp.servidor}" detectado → qach-jira puede leer y, con tu sí, escribir.` : 'Jira: sin MCP detectado → qach-jira entrega markdown y lo copia al portapapeles.',
    ...(claude
      ? [
          mcpClaude
            ? `Jira en Claude Code: MCP "${mcpClaude.servidor}" detectado → qach-jira y qach-analizar quedan con una lista cerrada de tools.`
            : 'Jira en Claude Code: sin MCP en la config → qach-jira y qach-analizar usan el conector de Atlassian de claude.ai si lo tenés (sin poder editar archivos); si no, markdown.',
        ]
      : []),
    `Los agentes llaman al CLI como: ${v.qach}${v.qach === 'qach' ? '' : '  (para acortarlo: npm link desde el kit y qach setup de nuevo)'}`,
    ...(humo.length ? [`Se quitaron ${humo.length} restos de la prueba de humo.`] : []),
    ...(quitados ? [`Se quitaron ${quitados} elementos de una instalación anterior que ya no corresponden.`] : []),
    ...(claude ? ['Ojo: VS Code también lee ~/.claude/agents; si ves los subagentes duplicados en el selector, avisame.'] : []),
    `Siguiente: en VS Code elegí "qach" en el selector de agentes. Para ver el gasto por subagente: chat.subagents.showCreditUsage.${claude ? ' En Claude Code: /qach.' : ''}`,
  ];
  return { codigo: EXIT.OK, lineas };
}
