// qach setup [--claude] [--lang es|en] [--remove]: instala o actualiza agentes y skills en el perfil del usuario.
// Las instrucciones están en inglés; --lang elige el idioma en que los agentes le hablan al usuario (queda guardado).
// Nunca toca repos, ni el mcp.json de VS Code (solo lo lee para detectar el MCP de Jira).
import fs from 'node:fs';
import path from 'node:path';
import { rutasPerfil, cargarModelos, detectarMcpJira, detectarMcpJiraClaude, detectarMcpBs, detectarMcpBsClaude, detectarMcpPostman, detectarMcpPostmanClaude, toolClaude, TOOLS_JIRA, TOOLS_ANALIZAR, TOOLS_BS, TOOLS_POSTMAN, comandoQach, versionKit } from '../perfil.js';
import { leerJson, escribirJson, escribirTexto, borrar, existe, asegurarDir } from '../util/fs.js';
import { EXIT } from '../salida.js';

const RESTOS_HUMO = (p) => [path.join(p.copilotAgentes, 'qach-humo.agent.md'), path.join(p.copilotAgentes, 'qach-humo-sub.agent.md'), path.join(p.copilotSkills, 'qach-humo')];
const ALIAS_CLAUDE = { read: ['Read'], search: ['Grep', 'Glob'], edit: ['Edit', 'Write'], execute: ['Bash'], agent: [], todo: ['TodoWrite'], web: ['WebFetch'] };

// Idioma en que los agentes le hablan al usuario. Las instrucciones son siempre las mismas, en inglés.
export const IDIOMAS = { es: 'Spanish (Rioplatense, with voseo)', en: 'English' };
const NOMBRE_IDIOMA = { es: 'español', en: 'inglés' };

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
    .replace(/\{\{tools:analizar\}\}/g, listaYaml(['read', 'execute', ...v.toolsAnalizar, ...v.toolsPostman]))
    .replace(/\{\{tools:runner\}\}/g, listaYaml(['read', 'execute', ...v.toolsBs]))
    .replace(/\{\{bs:mcp\}\}/g, v.textoBs)
    .replace(/\{\{postman:mcp\}\}/g, v.textoPostman)
    .replace(/\{\{jira:mcp\}\}/g, v.textoMcp)
    .replace(/\{\{analizar:mcp\}\}/g, v.textoMcpAnalizar)
    .replaceAll('{{idioma}}', IDIOMAS[v.idioma])
    .replaceAll('{{QACH}}', 'qach');
  if (v.qach === 'qach') return t;
  return t.replace(/^(---\n[\s\S]*?\n---\n)/, `$1> On this machine \`qach\` is not on the PATH: in the terminal use \`${v.qach}\` every time it says \`qach\`.\n\n`);
}

// Plantilla Copilot → agente de Claude Code (o skill, para el agente principal).
function aClaude(plantilla, v, { comoSkill }) {
  const { frente, cuerpo } = separar(plantilla);
  const salida = [];
  for (const l of frente) {
    const [clave] = l.split(':');
    if (['name', 'description', 'skills'].includes(clave)) {
      if (comoSkill && clave === 'skills') continue;
      salida.push(comoSkill && clave === 'description' ? `${l} Invoke with /qach.` : l);
    } else if (clave === 'model' && !comoSkill) {
      const nivel = /\{\{modelo:(\w+)\}\}/.exec(l)?.[1];
      if (nivel && v.modelos.claude[nivel]) salida.push(`model: ${v.modelos.claude[nivel]}`);
    } else if (clave === 'tools' && !comoSkill) {
      const conMcp = /\{\{tools:(jira|analizar|runner)\}\}/.exec(l)?.[1];
      if (conMcp) {
        // Con el MCP en la config de Claude Code: lista cerrada con sus tools. Sin él (o con un conector de claude.ai,
        // que no se puede detectar) heredan las herramientas de la sesión, menos las que editan archivos.
        const [hay, mcp] = conMcp === 'runner' ? [v.bs, v.toolsBs] : [v.mcp, conMcp === 'jira' ? v.toolsJira : [...v.toolsAnalizar, ...v.toolsPostman]];
        salida.push(hay ? `tools: Read, Bash, Skill, ${mcp.join(', ')}` : 'disallowedTools: Edit, Write, NotebookEdit');
      } else {
        const alias = [...l.matchAll(/'([^']+)'/g)].map((x) => x[1]);
        const tools = [...new Set(alias.flatMap((a) => ALIAS_CLAUDE[a] ?? []))];
        // Skill: las skills que no están en `skills:` se cargan a pedido.
        if (tools.length) salida.push(`tools: ${[...tools, 'Skill'].join(', ')}`);
      }
    }
  }
  return reemplazos(`---\n${salida.join('\n')}\n---\n${cuerpo}`, v);
}

// Tools y textos del MCP de Atlassian para cada variante. En Copilot las tools son <servidor>/<tool>; en Claude Code,
// mcp__<servidor>__<tool>. Sin MCP en la config, en Claude Code puede haber igual un conector de claude.ai.
// Cada tool del MCP de Atlassian pide el sitio (cloudId): se resuelve una vez y queda en la config del repo.
const SITIO =
  'Every tool asks for `cloudId`: use `qach config get jira.sitio`. If it is empty, `getAccessibleAtlassianResources` and `qach config set jira.sitio <site url or cloudId>`; if there is more than one site, ask which one with `PREGUNTA:`.';

function valoresMcp(mcp, variante) {
  const claude = variante === 'claude';
  const tool = (t) => (claude ? toolClaude(mcp.servidor, t) : `${mcp.servidor}/${t}`);
  if (mcp) {
    return {
      mcp,
      toolsJira: TOOLS_JIRA.map(tool),
      toolsAnalizar: TOOLS_ANALIZAR.map(tool),
      textoMcpAnalizar: `Jira and Confluence through MCP (\`${mcp.servidor}\`), read-only: \`getJiraIssue\`, \`searchJiraIssuesUsingJql\`, \`searchConfluenceUsingCql\`, \`getConfluencePage\`. ${SITIO}`,
      textoMcp: `Jira through MCP (\`${mcp.servidor}\`): read with \`getJiraIssue\` only what you are going to write; write with \`createJiraIssue\`, \`addCommentToJiraIssue\` or \`editJiraIssue\` (the latter only on the user's issues), always with the approved text. ${SITIO}`,
    };
  }
  const pegar = 'ask with `PREGUNTA:` for the user to paste the story (description and criteria) and the documentation texts or links.';
  const markdown = 'deliver the text as a markdown block and use `--copy` to put it in the clipboard.';
  return {
    mcp: null,
    toolsJira: [],
    toolsAnalizar: [],
    textoMcpAnalizar: claude
      ? `No Atlassian MCP in the Claude Code config. If the session has Jira and Confluence tools from a connector (\`getJiraIssue\`, \`searchJiraIssuesUsingJql\`, \`searchConfluenceUsingCql\`, \`getConfluencePage\`), use them only to read. ${SITIO} Otherwise, ${pegar}`
      : `No Atlassian MCP: ${pegar}`,
    textoMcp: claude
      ? `No Jira MCP in the Claude Code config. If the session has Jira tools from a connector (\`getJiraIssue\`, \`editJiraIssue\`, \`createJiraIssue\`…), use them with these same rules. ${SITIO} Otherwise, ${markdown} If the user wants the MCP, they add it in Claude Code (\`claude mcp add\`, or Atlassian's remote MCP over stdio with \`mcp-remote\`) and run \`qach setup --claude\` again.`
      : `No Jira MCP: ${markdown} If the user wants the MCP, they configure it in VS Code and run \`qach setup\` again.`,
  };
}

// BrowserStack: solo el link de la sesión de cada falla (qach-runner). Sin MCP, el link del build alcanza.
function valoresBs(bs, variante) {
  const claude = variante === 'claude';
  const uso =
    'only `listSessions`, with the build id from the build link in `report` (`…/builds/<id>`), to give the link of the session of each failed scenario or one that passed only on retry (match by scenario name). Nothing else from BrowserStack: no screenshots or logs.';
  if (bs) return { bs, toolsBs: TOOLS_BS.map((t) => (claude ? toolClaude(bs.servidor, t) : `${bs.servidor}/${t}`)), textoBs: `BrowserStack through MCP (\`${bs.servidor}\`): ${uso}` };
  return {
    bs: null,
    toolsBs: [],
    textoBs: claude
      ? `No BrowserStack MCP in the Claude Code config. If the session has BrowserStack tools from a connector: ${uso} Otherwise, the build link only.`
      : 'No BrowserStack MCP: the build link only; the session of each scenario opens from there.',
  };
}

// Postman: qach-analyst busca en qué colección está un endpoint; la colección la baja qach query import (sin pasar por el modelo).
function valoresPostman(pm, variante) {
  const claude = variante === 'claude';
  const uso =
    'only to find which collection or workspace has an endpoint (`searchPostmanElements`, `getWorkspaces`, `getCollections`: names and ids). Never read a collection or an environment through it: propose `{{QACH}} query import --postman "<collection>"`, which downloads it without passing it through you.';
  if (pm) return { pm, toolsPostman: TOOLS_POSTMAN.map((t) => (claude ? toolClaude(pm.servidor, t) : `${pm.servidor}/${t}`)), textoPostman: `Postman through MCP (\`${pm.servidor}\`): ${uso}` };
  return {
    pm: null,
    toolsPostman: [],
    textoPostman: claude
      ? `No Postman MCP in the Claude Code config. If the session has Postman tools from a connector, use them ${uso} Otherwise \`{{QACH}} query import --postman\` lists the collections (it needs POSTMAN_API_KEY in the queries .env).`
      : 'No Postman MCP: `{{QACH}} query import --postman` lists the collections by name (it needs POSTMAN_API_KEY in the queries .env).',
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

  if (ctx.flags.remove) {
    const n = quitarInstalado(previo);
    borrar(p.manifiesto);
    return {
      codigo: EXIT.OK,
      lineas: [n || humo.length ? `qach quitado del perfil (${n} elementos${humo.length ? ` + ${humo.length} restos de la prueba de humo` : ''}).` : 'qach no estaba instalado en el perfil.', 'Los .qach/ de cada repo quedan; para borrarlos: qach uninstall --all en cada repo.'],
    };
  }

  const kit = ctx.kitDir;
  const claude = Boolean(ctx.flags.claude);
  const mcp = detectarMcpJira(ctx.env, ctx.cwd);
  const pedido = typeof ctx.flags.lang === 'string' ? ctx.flags.lang.toLowerCase() : null;
  if (pedido && !IDIOMAS[pedido]) return { codigo: EXIT.USO, lineas: [`Idioma desconocido: ${pedido}. Opciones: ${Object.keys(IDIOMAS).join(', ')}.`] };
  const idioma = pedido ?? (IDIOMAS[previo?.idioma] ? previo.idioma : 'es');
  const base = { modelos: cargarModelos(kit, ctx.env), qach: comandoQach(kit, ctx.env), idioma };
  const bs = detectarMcpBs(ctx.env, ctx.cwd);
  const pm = detectarMcpPostman(ctx.env, ctx.cwd);
  const v = { ...base, ...valoresMcp(mcp, 'copilot'), ...valoresBs(bs, 'copilot'), ...valoresPostman(pm, 'copilot') };
  const mcpClaude = claude ? detectarMcpJiraClaude(ctx.env, ctx.cwd) : null;
  const bsClaude = claude ? detectarMcpBsClaude(ctx.env, ctx.cwd) : null;
  const pmClaude = claude ? detectarMcpPostmanClaude(ctx.env, ctx.cwd) : null;
  const vClaude = { ...base, ...valoresMcp(mcpClaude, 'claude'), ...valoresBs(bsClaude, 'claude'), ...valoresPostman(pmClaude, 'claude') };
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
  escribirJson(p.manifiesto, { version: versionKit(kit), fecha: ctx.ahora().toISOString(), claude, idioma, qach: v.qach, mcpJira: mcp?.servidor ?? null, mcpJiraClaude: mcpClaude?.servidor ?? null, mcpBs: bs?.servidor ?? null, mcpBsClaude: bsClaude?.servidor ?? null, mcpPostman: pm?.servidor ?? null, mcpPostmanClaude: pmClaude?.servidor ?? null, archivos, carpetas });

  const m = v.modelos;
  const lineas = [
    `${previo ? 'Actualizado' : 'Instalado'}: ${plantillas.length} agentes en ${casa(p.copilotAgentes)} · ${skills.length} skills en ${casa(dirSkills)}${claude ? ` · variante Claude Code en ${casa(p.claudeAgentes)} y /qach` : ''}`,
    ...['barato', 'medio', 'codigo'].map((n) => `  ${n.padEnd(7)} ${(m.niveles[n] ?? []).map((x) => x.replace(/ \(copilot\)$/, '')).join(' → ')}${m.origen[n] === 'usuario' ? ' (tuyo)' : ''}`),
    `Los agentes te hablan en ${NOMBRE_IDIOMA[idioma]} (para cambiarlo: qach setup --lang ${idioma === 'es' ? 'en' : 'es'}).`,
    mcp ? `Jira: MCP "${mcp.servidor}" detectado → qach-jira puede leer y, con tu sí, escribir.` : 'Jira: sin MCP detectado → qach-jira entrega markdown y lo copia al portapapeles.',
    ...(bs || bsClaude ? [`BrowserStack: MCP "${(bs ?? bsClaude).servidor}" detectado → qach-runner trae el link de la sesión de cada falla.`] : []),
    ...(pm || pmClaude ? [`Postman: MCP "${(pm ?? pmClaude).servidor}" detectado → qach-analyst busca en qué colección está un endpoint (solo nombres).`] : []),
    ...(claude
      ? [
          mcpClaude
            ? `Jira en Claude Code: MCP "${mcpClaude.servidor}" detectado → qach-jira y qach-analyst quedan con una lista cerrada de tools.`
            : 'Jira en Claude Code: sin MCP en la config → qach-jira y qach-analyst usan el conector de Atlassian de claude.ai si lo tenés (sin poder editar archivos); si no, markdown.',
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
