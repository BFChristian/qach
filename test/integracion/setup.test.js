import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { repoTemporal, qach, texto, homeTemporal, gitStatus } from '../helpers.js';
import { EXIT } from '../../src/salida.js';
import { KIT_DIR } from '../../src/cli.js';
import setup from '../../src/comandos/setup.js';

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
  assert.deepEqual(agentes, ['qach-analizar.agent.md', 'qach-disenar.agent.md', 'qach-ejecutar.agent.md', 'qach-explorar.agent.md', 'qach-implementar.agent.md', 'qach-jira.agent.md', 'qach-revisar.agent.md', 'qach.agent.md']);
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
  assert.match(leer(home, '.copilot/agents/qach-explorar.agent.md'), /model: \['Claude Haiku 5\.5 \(copilot\)', 'GPT-6 Luna \(copilot\)', 'MAI Code 2 Flash \(copilot\)'\]/);
  assert.match(leer(home, '.copilot/agents/qach-jira.agent.md'), /tools: \['read', 'execute', 'atlassian\/getJiraIssue', 'atlassian\/searchJiraIssuesUsingJql', 'atlassian\/editJiraIssue'/);
  assert.match(leer(home, '.copilot/agents/qach.agent.md'), /`qach run … --dry-run`/);
  assert.match(leer(home, '.copilot/agents/qach-jira.agent.md'), /'atlassian\/createIssueLink'/);
  const analizar = leer(home, '.copilot/agents/qach-analizar.agent.md');
  assert.match(analizar, /tools: \['read', 'execute', 'atlassian\/getJiraIssue', 'atlassian\/searchJiraIssuesUsingJql', 'atlassian\/getJiraIssueRemoteIssueLinks', 'atlassian\/searchConfluenceUsingCql', 'atlassian\/getConfluencePage'\]/);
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
  const m = await qach(dir, ['modelos', 'set', 'barato', 'GPT-6 Luna', 'Claude Haiku 5.5'], { env });
  assert.match(texto(m), /barato: GPT-6 Luna \(copilot\) → Claude Haiku 5\.5 \(copilot\)/);
  assert.match(texto(await qach(dir, ['modelos'], { env })), /barato  GPT-6 Luna \(copilot\) → Claude Haiku 5\.5 \(copilot\) \(tuyo\) · .*qach-explorar/);
  await qach(dir, ['setup'], { env });
  assert.match(leer(home, '.copilot/agents/qach-ejecutar.agent.md'), /model: \['GPT-6 Luna \(copilot\)', 'Claude Haiku 5\.5 \(copilot\)'\]/);
  await qach(dir, ['modelos', 'reset'], { env });

  // Variante Claude Code: agentes en ~/.claude/agents, /qach como skill y skills en un solo lugar
  const c = await qach(dir, ['setup', '--claude'], { env });
  assert.equal(c.codigo, EXIT.OK, texto(c));
  const explorar = leer(home, '.claude/agents/qach-explorar.md');
  assert.match(explorar, /^---\nname: qach-explorar\n/);
  assert.match(explorar, /\nmodel: haiku\n/);
  assert.match(explorar, /\ntools: Read, Grep, Glob, Bash\n/);
  assert.doesNotMatch(explorar, /user-invocable|model-policy|\{\{/);
  assert.match(leer(home, '.claude/agents/qach-implementar.md'), /\nmodel: sonnet\n/);
  assert.doesNotMatch(leer(home, '.claude/agents/qach-jira.md'), /\ntools:/);
  assert.doesNotMatch(leer(home, '.claude/agents/qach-analizar.md'), /\ntools:|\{\{/);
  assert.match(leer(home, '.claude/skills/qach/SKILL.md'), /^---\nname: qach\ndescription: .*Invocar con \/qach\.\n---/);
  assert.equal(fs.readdirSync(path.join(home, '.claude/skills')).length, 13);
  assert.ok(!fs.existsSync(path.join(home, '.copilot/skills/qach-normas')));

  // Sin --claude vuelve todo a ~/.copilot y limpia lo de Claude
  await qach(dir, ['setup'], { env });
  assert.ok(!fs.existsSync(path.join(home, '.claude/agents/qach-explorar.md')));
  assert.ok(!fs.existsSync(path.join(home, '.claude/skills/qach')));
  assert.ok(fs.existsSync(path.join(home, '.copilot/skills/qach-normas/SKILL.md')));

  // Doctor
  const d = await qach(dir, ['doctor'], { env });
  assert.match(texto(d), /✔ Agentes y skills 0\.1\.0/);
  assert.match(texto(d), /⚠ qach no está instalado en este repo/);

  // Quitar
  const q = await qach(dir, ['setup', '--quitar'], { env });
  assert.match(texto(q), /qach quitado del perfil/);
  assert.equal(fs.readdirSync(path.join(home, '.copilot/agents')).length, 0);
  assert.equal(fs.readdirSync(path.join(home, '.copilot/skills')).length, 0);
  assert.ok(!fs.existsSync(path.join(home, '.config/qach/instalado.json')));
  assert.equal(gitStatus(dir), '');
});

test('setup sin MCP de Jira: qach-jira trabaja con markdown y portapapeles', async () => {
  const home = homeTemporal();
  const env = { QACH_HOME: home, QACH_VSCODE_USER: path.join(home, 'nada'), QACH_CMD: 'qach' };
  const r = await qach(repoTemporal('generico'), ['setup'], { env });
  assert.match(texto(r), /sin MCP detectado/);
  const t = leer(home, '.copilot/agents/qach-jira.agent.md');
  assert.match(t, /tools: \['read', 'execute'\]/);
  assert.match(t, /Sin MCP de Jira/);
  assert.match(leer(home, '.copilot/agents/qach-analizar.agent.md'), /Sin MCP de Atlassian: pedí con `PREGUNTA:`/);
  assert.doesNotMatch(t, /no está en el PATH/);
});

test('setup sin qach en el PATH: una sola nota por agente con el comando real', async () => {
  const home = homeTemporal();
  const env = { QACH_HOME: home, QACH_VSCODE_USER: path.join(home, 'nada'), QACH_CMD: 'node "/kit/bin/qach.js"' };
  await qach(repoTemporal('generico'), ['setup'], { env });
  const t = leer(home, '.copilot/agents/qach-implementar.agent.md');
  assert.equal((t.match(/\/kit\/bin\/qach\.js/g) ?? []).length, 1);
  assert.match(t, /\n---\n> En esta máquina `qach` no está en el PATH: en la terminal usá `node "\/kit\/bin\/qach\.js"`/);
  assert.match(t, /`qach validar --changed`/);
  assert.doesNotMatch(leer(home, '.copilot/skills/qach-ejecucion/SKILL.md'), /\/kit\//);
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
    assert.match(t, /\n---\n> En esta máquina `qach` no está en el PATH/, a);
    assert.equal(frente(t).name, a.replace('.agent.md', ''));
  }
  const skill = leer(home, '.copilot/skills/qach-bugs/SKILL.md');
  assert.doesNotMatch(skill, /\r/);
  assert.equal(frente(skill).name, 'qach-bugs');
});
