import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { repoTemporal, qach, texto, homeTemporal, gitStatus } from '../helpers.js';
import { EXIT } from '../../src/salida.js';
import { KIT_DIR } from '../../src/cli.js';
import setup from '../../src/comandos/setup.js';
import { detectarMcpJiraClaude, toolClaude } from '../../src/perfil.js';

const leer = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const frente = (t) => Object.fromEntries(/^---\n([\s\S]*?)\n---/.exec(t)[1].split('\n').map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).trim()]));

test('setup: agentes y skills en el perfil, modelos, MCP de Jira, variante Claude y quitar', async () => {
  const home = homeTemporal();
  const vscode = path.join(home, 'vscode');
  fs.mkdirSync(vscode, { recursive: true });
  fs.writeFileSync(path.join(vscode, 'mcp.json'), '// config\n{ "servers": { "atlassian": { "type": "http", "url": "https://mcp.atlassian.com/v1/mcp" } } }');
  fs.mkdirSync(path.join(home, '.copilot/agents'), { recursive: true });
  fs.writeFileSync(path.join(home, '.copilot/agents/qach-humo.agent.md'), '---\nname: qach-humo\n---\n');
  const env = { QACH_HOME: home, QACH_VSCODE_USER: vscode, QACH_CMD: 'qach' };
  const dir = repoTemporal('mobile');

  const r = await qach(dir, ['setup'], { env });
  assert.equal(r.codigo, EXIT.OK, texto(r));
  assert.match(texto(r), /Instalado: 8 agentes en ~\/\.copilot\/agents · 12 skills en ~\/\.copilot\/skills/);
  assert.match(texto(r), /MCP "atlassian" detectado/);
  assert.match(texto(r), /1 restos de la prueba de humo/);
  assert.ok(!fs.existsSync(path.join(home, '.copilot/agents/qach-humo.agent.md')));

  const agentes = fs.readdirSync(path.join(home, '.copilot/agents')).sort();
  assert.deepEqual(agentes, ['qach-analyst.agent.md', 'qach-designer.agent.md', 'qach-explorer.agent.md', 'qach-implementer.agent.md', 'qach-jira.agent.md', 'qach-reviewer.agent.md', 'qach-runner.agent.md', 'qach.agent.md']);
  for (const a of agentes) {
    const t = leer(home, '.copilot/agents', a);
    assert.doesNotMatch(t, /\{\{/, a);
    assert.ok(t.split('\n').length < 100, `${a} tiene más de 100 líneas`);
    const f = frente(t);
    assert.equal(`${f.name}.agent.md`, a);
    if (a !== 'qach.agent.md') {
      assert.equal(f['user-invocable'], 'false');
      assert.match(f.model, /^\['Claude (Haiku|Sonnet) 5\.5 \(copilot\)', /);
      assert.equal(f['model-policy'], 'preferred');
    } else assert.equal(f.model, undefined);
  }
  assert.match(leer(home, '.copilot/agents/qach-explorer.agent.md'), /model: \['Claude Haiku 5\.5 \(copilot\)', 'GPT-6 Luna \(copilot\)', 'MAI Code 2 Flash \(copilot\)'\]/);
  // qach-jira escribe y lee solo lo que va a escribir; las búsquedas son de qach-analyst
  assert.match(leer(home, '.copilot/agents/qach-jira.agent.md'), /tools: \['read', 'execute', 'atlassian\/getAccessibleAtlassianResources', 'atlassian\/getJiraIssue', 'atlassian\/atlassianUserInfo', 'atlassian\/editJiraIssue'/);
  // El sitio (cloudId) se resuelve una vez y queda en la config; la autoría sale de creator, pedido de forma explícita
  assert.match(leer(home, '.copilot/agents/qach-jira.agent.md'), /config set jira\.sitio/);
  assert.match(leer(home, '.copilot/agents/qach-jira.agent.md'), /`creator` in `fields` \(never `reporter`\)/);
  assert.doesNotMatch(leer(home, '.copilot/agents/qach-jira.agent.md'), /searchJiraIssuesUsingJql/);
  assert.match(leer(home, '.copilot/agents/qach-jira.agent.md'), /--creator <creator's accountId>/);
  assert.match(leer(home, '.copilot/agents/qach.agent.md'), /`qach run … --dry-run`/);
  assert.match(leer(home, '.copilot/agents/qach-jira.agent.md'), /'atlassian\/createIssueLink'/);
  const analizar = leer(home, '.copilot/agents/qach-analyst.agent.md');
  assert.match(analizar, /tools: \['read', 'execute', 'atlassian\/getAccessibleAtlassianResources', 'atlassian\/getJiraIssue', 'atlassian\/searchJiraIssuesUsingJql', 'atlassian\/getJiraIssueRemoteIssueLinks', 'atlassian\/searchConfluenceUsingCql', 'atlassian\/getConfluencePage'\]/);
  assert.doesNotMatch(analizar, /editJiraIssue|createJiraIssue/);
  assert.match(analizar, /model: \['Claude Sonnet 5\.5 \(copilot\)'/);

  const skills = fs.readdirSync(path.join(home, '.copilot/skills')).sort();
  assert.equal(skills.length, 12);
  for (const s of skills) {
    const t = leer(home, '.copilot/skills', s, 'SKILL.md');
    const f = frente(t);
    assert.equal(f.name, s);
    assert.ok(/^[a-z0-9-]{1,64}$/.test(s));
    assert.ok(f.description.length > 40 && f.description.length <= 1024);
    assert.doesNotMatch(t, /\{\{QACH\}\}/);
  }
  assert.match(leer(home, '.copilot/skills/qach-bugs/plantillas/bug.md'), /\{\{titulo\}\}/);

  // Segunda vez: actualiza sin duplicar
  assert.match(texto(await qach(dir, ['setup'], { env })), /^Actualizado/);
  assert.equal(fs.readdirSync(path.join(home, '.copilot/agents')).length, 8);

  // Modelos propios
  const m = await qach(dir, ['models', 'set', 'barato', 'GPT-6 Luna', 'Claude Haiku 5.5'], { env });
  assert.match(texto(m), /barato: GPT-6 Luna \(copilot\) → Claude Haiku 5\.5 \(copilot\)/);
  assert.match(texto(await qach(dir, ['models'], { env })), /barato  GPT-6 Luna \(copilot\) → Claude Haiku 5\.5 \(copilot\) \(tuyo\) · .*qach-explorer/);
  await qach(dir, ['setup'], { env });
  assert.match(leer(home, '.copilot/agents/qach-runner.agent.md'), /model: \['GPT-6 Luna \(copilot\)', 'Claude Haiku 5\.5 \(copilot\)'\]/);
  await qach(dir, ['models', 'reset'], { env });

  // Variante Claude Code: agentes en ~/.claude/agents, /qach como skill y skills en un solo lugar
  const c = await qach(dir, ['setup', '--claude'], { env });
  assert.equal(c.codigo, EXIT.OK, texto(c));
  const explorar = leer(home, '.claude/agents/qach-explorer.md');
  assert.match(explorar, /^---\nname: qach-explorer\n/);
  assert.match(explorar, /\nmodel: haiku\n/);
  assert.match(explorar, /\ntools: Read, Grep, Glob, Bash, Skill\n/);
  assert.doesNotMatch(explorar, /user-invocable|model-policy|\{\{/);
  assert.match(leer(home, '.claude/agents/qach-implementer.md'), /\nmodel: sonnet\n/);
  // El MCP de VS Code no cuenta para Claude Code: sin MCP en su config, heredan la sesión (un conector de claude.ai) sin editar archivos
  assert.match(texto(c), /Jira en Claude Code: sin MCP en la config/);
  const jiraClaude = leer(home, '.claude/agents/qach-jira.md');
  assert.doesNotMatch(jiraClaude, /\ntools:/);
  assert.match(jiraClaude, /\ndisallowedTools: Edit, Write, NotebookEdit\n/);
  assert.match(jiraClaude, /Jira tools from a connector/);
  assert.match(jiraClaude, /`claude mcp add`/);
  const analizarClaude = leer(home, '.claude/agents/qach-analyst.md');
  assert.doesNotMatch(analizarClaude, /\ntools:|\{\{/);
  assert.match(analizarClaude, /\ndisallowedTools: Edit, Write, NotebookEdit\n/);
  assert.match(analizarClaude, /use them only to read/);
  for (const a of fs.readdirSync(path.join(home, '.claude/agents'))) assert.doesNotMatch(leer(home, '.claude/agents', a), /VS Code|mcp\.json/, a);
  assert.match(leer(home, '.claude/skills/qach/SKILL.md'), /^---\nname: qach\ndescription: .*Invoke with \/qach\.\n---/);
  assert.doesNotMatch(leer(home, '.claude/skills/qach/SKILL.md'), /mcp\.json/);
  assert.equal(fs.readdirSync(path.join(home, '.claude/skills')).length, 13);
  assert.ok(!fs.existsSync(path.join(home, '.copilot/skills/qach-conventions')));

  // Sin --claude vuelve todo a ~/.copilot y limpia lo de Claude
  await qach(dir, ['setup'], { env });
  assert.ok(!fs.existsSync(path.join(home, '.claude/agents/qach-explorer.md')));
  assert.ok(!fs.existsSync(path.join(home, '.claude/skills/qach')));
  assert.ok(fs.existsSync(path.join(home, '.copilot/skills/qach-conventions/SKILL.md')));

  // Doctor
  const d = await qach(dir, ['doctor'], { env });
  assert.match(texto(d), /✔ Agentes y skills 0\.1\.0/);
  assert.match(texto(d), /⚠ qach no está instalado en este repo/);

  // Quitar
  const q = await qach(dir, ['setup', '--remove'], { env });
  assert.match(texto(q), /qach quitado del perfil/);
  assert.equal(fs.readdirSync(path.join(home, '.copilot/agents')).length, 0);
  assert.equal(fs.readdirSync(path.join(home, '.copilot/skills')).length, 0);
  assert.ok(!fs.existsSync(path.join(home, '.config/qach/instalado.json')));
  assert.equal(gitStatus(dir), '');
});

test('setup --claude con el MCP de Atlassian en la config de Claude Code: lista cerrada de tools mcp__', async () => {
  const home = homeTemporal();
  const dir = repoTemporal('generico');
  // Alcance local de ~/.claude.json: la clave es la ruta del proyecto (en Windows, con /)
  const servidores = { 'atlassian jira': { type: 'http', url: 'https://mcp.atlassian.com/v1/mcp' } };
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ projects: { [dir.split(path.sep).join('/')]: { mcpServers: servidores } } }));
  const env = { QACH_HOME: home, QACH_VSCODE_USER: path.join(home, 'nada'), QACH_CMD: 'qach' };
  const r = await qach(dir, ['setup', '--claude'], { env });
  assert.equal(r.codigo, EXIT.OK, texto(r));
  assert.match(texto(r), /Jira: sin MCP detectado/);
  assert.match(texto(r), /Jira en Claude Code: MCP "atlassian jira" detectado/);
  const jira = leer(home, '.claude/agents/qach-jira.md');
  assert.match(jira, /\ntools: Read, Bash, Skill, mcp__atlassian_jira__getAccessibleAtlassianResources, mcp__atlassian_jira__getJiraIssue, mcp__atlassian_jira__atlassianUserInfo, mcp__atlassian_jira__editJiraIssue, /);
  assert.doesNotMatch(jira, /disallowedTools/);
  assert.match(jira, /Jira through MCP \(`atlassian jira`\)/);
  const analizar = leer(home, '.claude/agents/qach-analyst.md');
  assert.match(analizar, /\ntools: Read, Bash, Skill, mcp__atlassian_jira__getAccessibleAtlassianResources, mcp__atlassian_jira__getJiraIssue, mcp__atlassian_jira__searchJiraIssuesUsingJql, mcp__atlassian_jira__getJiraIssueRemoteIssueLinks, mcp__atlassian_jira__searchConfluenceUsingCql, mcp__atlassian_jira__getConfluencePage\n/);
  assert.doesNotMatch(analizar, /editJiraIssue|createJiraIssue/);
  // La variante Copilot no cambia: sigue sin MCP
  assert.match(leer(home, '.copilot/agents/qach-jira.agent.md'), /tools: \['read', 'execute'\]/);
  assert.equal(JSON.parse(leer(home, '.config/qach/instalado.json')).mcpJiraClaude, 'atlassian jira');
  assert.doesNotMatch(texto(await qach(dir, ['doctor'], { env })), /MCP de Jira en Claude Code/);
  // Si el MCP desaparece de la config, doctor avisa
  fs.writeFileSync(path.join(home, '.claude.json'), '{}');
  assert.match(texto(await qach(dir, ['doctor'], { env })), /MCP de Jira en Claude Code ya no detectado .*qach setup --claude/);
});

test('detectarMcpJiraClaude: alcance local, .mcp.json del proyecto, usuario, forzado y sin MCP', () => {
  const home = homeTemporal();
  const proyecto = homeTemporal();
  const env = { QACH_HOME: home };
  const claudeJson = (j) => fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify(j));
  assert.equal(detectarMcpJiraClaude(env, proyecto), null);
  claudeJson({ mcpServers: { jira: { command: 'npx' } }, projects: { '/otro/proyecto': { mcpServers: { atlassian: {} } } } });
  assert.equal(detectarMcpJiraClaude(env, proyecto).servidor, 'jira');
  fs.writeFileSync(path.join(proyecto, '.mcp.json'), JSON.stringify({ mcpServers: { 'equipo-atl': { url: 'https://mcp.atlassian.com/v1/mcp' } } }));
  assert.equal(detectarMcpJiraClaude(env, proyecto).servidor, 'equipo-atl');
  claudeJson({ mcpServers: { jira: {} }, projects: { [proyecto]: { mcpServers: { github: {}, 'mi-atlassian': {} } } } });
  assert.equal(detectarMcpJiraClaude(env, proyecto).servidor, 'mi-atlassian');
  // Variante local por stdio con mcp-remote hacia el endpoint remoto de Atlassian
  claudeJson({});
  fs.writeFileSync(path.join(proyecto, '.mcp.json'), JSON.stringify({ mcpServers: { rovo: { type: 'stdio', command: 'npx', args: ['-y', 'mcp-remote', 'https://mcp.atlassian.com/v2/mcp'] } } }));
  assert.equal(detectarMcpJiraClaude(env, proyecto).servidor, 'rovo');
  assert.equal(detectarMcpJiraClaude({ ...env, QACH_MCP_JIRA: 'no' }, proyecto), null);
  assert.equal(detectarMcpJiraClaude({ ...env, QACH_MCP_JIRA: 'x' }, proyecto).servidor, 'x');
  assert.equal(toolClaude('atlassian jira.v2', 'getJiraIssue'), 'mcp__atlassian_jira_v2__getJiraIssue');
});

test('setup sin MCP de Jira: qach-jira trabaja con markdown y portapapeles', async () => {
  const home = homeTemporal();
  const env = { QACH_HOME: home, QACH_VSCODE_USER: path.join(home, 'nada'), QACH_CMD: 'qach' };
  const r = await qach(repoTemporal('generico'), ['setup'], { env });
  assert.match(texto(r), /sin MCP detectado/);
  const t = leer(home, '.copilot/agents/qach-jira.agent.md');
  assert.match(t, /tools: \['read', 'execute'\]/);
  assert.match(t, /No Jira MCP/);
  assert.match(leer(home, '.copilot/agents/qach-analyst.agent.md'), /No Atlassian MCP: ask with `PREGUNTA:`/);
  assert.doesNotMatch(t, /is not on the PATH/);
});

test('setup con el MCP de BrowserStack: qach-runner solo con listSessions; sin él, el link del build', async () => {
  const home = homeTemporal();
  const vscode = path.join(home, 'vscode');
  fs.mkdirSync(vscode, { recursive: true });
  fs.writeFileSync(path.join(vscode, 'mcp.json'), JSON.stringify({ servers: { browserstack: { command: 'npx', args: ['@browserstack/mcp-server'] } } }));
  const dir = repoTemporal('generico');
  fs.writeFileSync(path.join(dir, '.mcp.json'), JSON.stringify({ mcpServers: { bstack: { command: 'npx', args: ['@browserstack/mcp-server'] } } }));
  const env = { QACH_HOME: home, QACH_VSCODE_USER: vscode, QACH_CMD: 'qach' };
  const r = await qach(dir, ['setup', '--claude'], { env });
  assert.equal(r.codigo, EXIT.OK, texto(r));
  assert.match(texto(r), /BrowserStack: MCP "browserstack" detectado → qach-runner trae el link de la sesión/);
  const copilot = leer(home, '.copilot/agents/qach-runner.agent.md');
  assert.match(copilot, /tools: \['read', 'execute', 'browserstack\/listSessions'\]/);
  assert.match(copilot, /BrowserStack through MCP \(`browserstack`\): only `listSessions`/);
  const claude = leer(home, '.claude/agents/qach-runner.md');
  assert.match(claude, /\ntools: Read, Bash, Skill, mcp__bstack__listSessions\n/);
  assert.equal(JSON.parse(leer(home, '.config/qach/instalado.json')).mcpBsClaude, 'bstack');

  // Sin MCP: Copilot da el link del build; Claude Code puede usar un conector, sin editar archivos.
  const home2 = homeTemporal();
  const env2 = { QACH_HOME: home2, QACH_VSCODE_USER: path.join(home2, 'nada'), QACH_CMD: 'qach' };
  const r2 = await qach(repoTemporal('generico'), ['setup', '--claude'], { env: env2 });
  assert.doesNotMatch(texto(r2), /BrowserStack/);
  assert.match(leer(home2, '.copilot/agents/qach-runner.agent.md'), /tools: \['read', 'execute'\][\s\S]*No BrowserStack MCP: the build link only/);
  const claude2 = leer(home2, '.claude/agents/qach-runner.md');
  assert.match(claude2, /\ndisallowedTools: Edit, Write, NotebookEdit\n/);
  assert.match(claude2, /If the session has BrowserStack tools from a connector/);
});

test('setup con el MCP de Postman: qach-analyst solo busca y lista; sin él, query import --postman', async () => {
  const home = homeTemporal();
  const vscode = path.join(home, 'vscode');
  fs.mkdirSync(vscode, { recursive: true });
  fs.writeFileSync(
    path.join(vscode, 'mcp.json'),
    JSON.stringify({ servers: { atlassian: { type: 'http', url: 'https://mcp.atlassian.com/v1/mcp' }, postman: { type: 'stdio', command: 'npx', args: ['-y', '@postman/postman-mcp-server'], envFile: '${userHome}/.config/qach/consultas/.env' } } }),
  );
  const dir = repoTemporal('generico');
  fs.writeFileSync(path.join(dir, '.mcp.json'), JSON.stringify({ mcpServers: { rovo: { command: 'npx', args: ['-y', 'mcp-remote', 'https://mcp.atlassian.com/v2/mcp'] }, pm: { command: 'npx', args: ['-y', '@postman/postman-mcp-server'] } } }));
  const env = { QACH_HOME: home, QACH_VSCODE_USER: vscode, QACH_CMD: 'qach' };
  const r = await qach(dir, ['setup', '--claude'], { env });
  assert.equal(r.codigo, EXIT.OK, texto(r));
  assert.match(texto(r), /Postman: MCP "postman" detectado → qach-analyst busca en qué colección está un endpoint/);
  const copilot = leer(home, '.copilot/agents/qach-analyst.agent.md');
  assert.match(copilot, /tools: \[[^\n]*'atlassian\/getConfluencePage', 'postman\/searchPostmanElements', 'postman\/getWorkspaces', 'postman\/getCollections'\]/);
  assert.match(copilot, /Postman through MCP \(`postman`\): only to find which collection[\s\S]*`qach query import --postman "<collection>"`/);
  assert.doesNotMatch(copilot, /postman\/getCollection'|\{\{/);
  assert.doesNotMatch(leer(home, '.copilot/agents/qach.agent.md'), /postman\//);
  assert.match(leer(home, '.claude/agents/qach-analyst.md'), /\ntools: Read, Bash, Skill, mcp__rovo__[^\n]*, mcp__pm__searchPostmanElements, mcp__pm__getWorkspaces, mcp__pm__getCollections\n/);
  assert.equal(JSON.parse(leer(home, '.config/qach/instalado.json')).mcpPostmanClaude, 'pm');

  const home2 = homeTemporal();
  await qach(repoTemporal('generico'), ['setup'], { env: { QACH_HOME: home2, QACH_VSCODE_USER: path.join(home2, 'nada'), QACH_CMD: 'qach' } });
  assert.match(leer(home2, '.copilot/agents/qach-analyst.agent.md'), /No Postman MCP: `qach query import --postman` lists the collections by name/);
});

test('setup sin qach en el PATH: una sola nota por agente con el comando real', async () => {
  const home = homeTemporal();
  const env = { QACH_HOME: home, QACH_VSCODE_USER: path.join(home, 'nada'), QACH_CMD: 'node "/kit/bin/qach.js"' };
  await qach(repoTemporal('generico'), ['setup'], { env });
  const t = leer(home, '.copilot/agents/qach-implementer.agent.md');
  assert.equal((t.match(/\/kit\/bin\/qach\.js/g) ?? []).length, 1);
  assert.match(t, /\n---\n> On this machine `qach` is not on the PATH: in the terminal use `node "\/kit\/bin\/qach\.js"`/);
  assert.match(t, /`qach validate --changed`/);
  assert.doesNotMatch(leer(home, '.copilot/skills/qach-execution/SKILL.md'), /\/kit\//);
});

test('setup con el kit en CRLF (git con core.autocrlf en Windows): instala con LF y con la nota del PATH', async () => {
  const kit = homeTemporal();
  for (const x of ['plantillas', 'skills', 'modelos.json', 'package.json']) fs.cpSync(path.join(KIT_DIR, x), path.join(kit, x), { recursive: true });
  const aCrlf = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) aCrlf(p);
      else if (e.name.endsWith('.md')) fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(/\r?\n/g, '\r\n'));
    }
  };
  aCrlf(kit);
  const home = homeTemporal();
  const env = { ...process.env, QACH_HOME: home, QACH_VSCODE_USER: path.join(home, 'nada'), QACH_CMD: 'node "/kit/bin/qach.js"' };
  const r = await setup({ cwd: repoTemporal('generico'), env, args: [], flags: {}, kitDir: kit, ahora: () => new Date() });
  assert.equal(r.codigo, EXIT.OK, r.lineas.join('\n'));
  for (const a of fs.readdirSync(path.join(home, '.copilot/agents'))) {
    const t = leer(home, '.copilot/agents', a);
    assert.doesNotMatch(t, /\r/, a);
    assert.match(t, /\n---\n> On this machine `qach` is not on the PATH/, a);
    assert.equal(frente(t).name, a.replace('.agent.md', ''));
  }
  const skill = leer(home, '.copilot/skills/qach-bugs/SKILL.md');
  assert.doesNotMatch(skill, /\r/);
  assert.equal(frente(skill).name, 'qach-bugs');
});

test('setup --lang: instrucciones en inglés, idioma de respuesta elegido y guardado', async () => {
  const home = homeTemporal();
  const env = { QACH_HOME: home, QACH_CMD: 'qach' };
  const dir = repoTemporal('mobile');
  const r = await qach(dir, ['setup'], { env });
  assert.equal(r.codigo, EXIT.OK, texto(r));
  assert.match(texto(r), /Los agentes te hablan en español \(para cambiarlo: qach setup --lang en\)/);
  const principal = leer(home, '.copilot/agents/qach.agent.md');
  assert.match(principal, /Talk to the user in Spanish \(Rioplatense, with voseo\)/);
  assert.doesNotMatch(principal, /\{\{idioma\}\}/);
  for (const a of fs.readdirSync(path.join(home, '.copilot/agents'))) assert.doesNotMatch(leer(home, '.copilot/agents', a), /\{\{/, a);

  assert.equal((await qach(dir, ['setup', '--lang', 'en'], { env })).codigo, EXIT.OK);
  assert.match(leer(home, '.copilot/agents/qach-runner.agent.md'), /Answer in English\./);
  // Sin --lang se conserva el último elegido.
  assert.match(texto(await qach(dir, ['setup'], { env })), /te hablan en inglés/);
  assert.match(leer(home, '.copilot/agents/qach.agent.md'), /Talk to the user in English/);

  assert.equal((await qach(dir, ['setup', '--lang', 'fr'], { env })).codigo, EXIT.USO);
});
