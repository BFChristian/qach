import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { paraSpawn, citarArgCmd, resolverEjecutable, ejecutarShellSync } from '../../src/util/proc.js';
import { mostrarComando } from '../../src/util/texto.js';
import { destinoComando } from '../../src/perfil.js';

const tmp = (prefijo) => fs.mkdtempSync(path.join(os.tmpdir(), prefijo));
const tocar = (p, contenido = '') => {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, contenido);
  return p;
};
const RARO = ['test/a b.feature', '@smoke and not @wip', 'x&y', '100%', '%PATH%', 'comilla"dentro', 'fin\\', 'car^et', 'excl!', '(par)', 'a,b;c', '', 'C:\\con espacio\\', 'a|b', '<x>'];

test('paraSpawn: fuera de Windows lanza el argv tal cual', () => {
  assert.deepEqual(paraSpawn(['npx', 'wdio', 'a b'], { plataforma: 'darwin' }), { cmd: 'npx', args: ['wdio', 'a b'], opciones: {} });
});

test('paraSpawn en Windows: .exe directo; .cmd y .bat por cmd.exe con cada argumento citado', () => {
  const base = tmp('qach-path-');
  const exe = tocar(path.join(base, 'bin', 'herr.exe'));
  const npx = tocar(path.join(base, 'con espacio', 'npx.cmd'));
  tocar(path.join(base, 'con espacio', 'qach')); // shim de sh sin extensión: no es ejecutable en Windows
  const qachCmd = tocar(path.join(base, 'con espacio', 'qach.cmd'));
  const env = { Path: [path.join(base, 'bin'), path.join(base, 'con espacio')].join(';'), PATHEXT: '.COM;.EXE;.BAT;.CMD', ComSpec: 'C:\\Windows\\system32\\cmd.exe' };

  assert.equal(resolverEjecutable('herr', env), exe);
  assert.equal(resolverEjecutable('qach', env), qachCmd);
  assert.equal(resolverEjecutable('nada', env), null);

  assert.deepEqual(paraSpawn(['herr', 'a b'], { env, plataforma: 'win32' }), { cmd: exe, args: ['a b'], opciones: { windowsHide: true } });

  const s = paraSpawn(['npx', 'wdio', '--spec', 'a b.feature'], { env, plataforma: 'win32' });
  assert.equal(s.cmd, 'C:\\Windows\\system32\\cmd.exe');
  assert.deepEqual(s.args.slice(0, 3), ['/d', '/s', '/c']);
  assert.equal(s.args[3], `""${npx}" ^^^"wdio^^^" ^^^"--spec^^^" ^^^"a^^^ b.feature^^^""`);
  assert.deepEqual(s.opciones, { windowsVerbatimArguments: true, windowsHide: true });

  // Sin resolver (builtin de cmd): un solo escape.
  assert.equal(paraSpawn(['echo', 'a&b'], { env, plataforma: 'win32' }).args[3], '"echo ^"a^&b^""');
});

test('citarArgCmd: comillas de MSVCRT y metacaracteres de cmd', () => {
  assert.equal(citarArgCmd('simple'), '^"simple^"');
  assert.equal(citarArgCmd('a b'), '^"a^ b^"');
  assert.equal(citarArgCmd('dice "hola"'), '^"dice^ \\^"hola\\^"^"');
  assert.equal(citarArgCmd('C:\\dir\\'), '^"C:\\dir\\\\^"');
  assert.equal(citarArgCmd('a&b', true), '^^^"a^^^&b^^^"');
});

test('paraSpawn en Windows: los argumentos llegan intactos a través de un .cmd en una ruta con espacios', { skip: process.platform !== 'win32' && 'solo en Windows' }, () => {
  const base = tmp('qach con espacio-');
  const eco = tocar(path.join(base, 'eco.js'), 'console.log(JSON.stringify(process.argv.slice(2)))');
  tocar(path.join(base, 'node_modules', '.bin', 'eco.cmd'), `@ECHO off\r\nnode "${eco}" %*\r\n`);
  const env = { ...process.env };
  const clave = Object.keys(env).find((k) => k.toUpperCase() === 'PATH');
  env[clave] = `${path.join(base, 'node_modules', '.bin')};${env[clave]}`;
  for (const argv of [['eco', ...RARO], ['node', eco, ...RARO]]) {
    const s = paraSpawn(argv, { env });
    const r = spawnSync(s.cmd, s.args, { ...s.opciones, env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), RARO, argv[0]);
  }
});

test('ejecutarShellSync respeta las comillas del comando', () => {
  const r = ejecutarShellSync(`node -e "process.stdout.write('a  b'); process.exit(3)"`);
  assert.equal(r.codigo, 3, r.stderr);
  assert.equal(r.stdout, 'a  b');
});

test('mostrarComando: copiable en cada plataforma', () => {
  const argv = ['node', 'D:\\kit\\runner.js', 'test/a.feature', '@smoke and not @wip'];
  assert.equal(mostrarComando(argv, 'win32'), 'node D:\\kit\\runner.js test/a.feature "@smoke and not @wip"');
  assert.equal(mostrarComando(argv, 'darwin'), "node 'D:\\kit\\runner.js' test/a.feature '@smoke and not @wip'");
});

test('destinoComando: sigue los shims que deja npm link en Windows hasta el script del kit', () => {
  const npm = tmp('qach-npm-');
  const bin = tocar(path.join(npm, 'node_modules', 'qach', 'bin', 'qach.js'), '#!/usr/bin/env node\n');
  const real = fs.realpathSync(bin);
  const cmd = tocar(path.join(npm, 'qach.cmd'), '@ECHO off\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\qach\\bin\\qach.js" %*\r\n');
  const sh = tocar(path.join(npm, 'qach'), '#!/bin/sh\nexec node  "$basedir/node_modules/qach/bin/qach.js" "$@"\n');
  const ps1 = tocar(path.join(npm, 'qach.ps1'), '& "node$exe"  "$basedir/node_modules/qach/bin/qach.js" $args\n');
  for (const shim of [cmd, sh, ps1]) assert.ok(destinoComando(shim).includes(real), shim);
  assert.deepEqual(destinoComando(bin), [real]);
  assert.deepEqual(destinoComando(path.join(npm, 'no-existe')), []);
});
