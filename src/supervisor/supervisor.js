// Supervisor de un lote: corre en segundo plano, respeta el paralelismo por target, encola el resto,
// atiende cancelaciones y, al terminar cada corrida, arma su resumen, notifica y actualiza Jira.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { conLock, leerLote, guardarLote, corridasDeLote, leerCorrida, guardarCorrida, rutaCorrida, cerrarLote, ACTIVOS } from '../lote.js';
import { resumirCorrida, estadoFinal, registrarHistorial } from '../resumen.js';
import { notificar } from '../notificar.js';
import { asegurarDir, existe, escribirJson, borrar } from '../util/fs.js';
import { vivo, matarGrupo, paraSpawn } from '../util/proc.js';

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

export async function supervisar(repo, loteId, { env = process.env } = {}) {
  const tick = Number(env.QACH_TICK_MS ?? 500);
  const logSup = path.join(repo.rutas.runs, loteId, 'supervisor.log');
  const registrar = (msg) => fs.appendFileSync(logSup, `${new Date().toISOString()} ${msg}\n`);

  const tomado = conLock(repo.rutas.runs, () => {
    const lote = leerLote(repo, loteId);
    if (!lote || lote.estado !== 'activo') return false;
    if (lote.supervisor?.pid && lote.supervisor.pid !== process.pid && vivo(lote.supervisor.pid)) return false;
    lote.supervisor = { pid: process.pid, desde: new Date().toISOString() };
    guardarLote(repo, lote);
    return true;
  });
  if (!tomado) return;
  registrar(`supervisor ${process.pid} iniciado`);

  const hijos = new Map();
  const posprocesos = new Set();
  const terminadas = new Set();

  const flagCancelar = (r) => path.join(rutaCorrida(repo, loteId, r.id), 'cancelar');

  function alTerminar(runId, codigo, senal, error) {
    if (terminadas.has(runId)) return;
    terminadas.add(runId);
    hijos.delete(runId);
    const p = (async () => {
      const r = leerCorrida(repo, loteId, runId);
      const dir = rutaCorrida(repo, loteId, runId);
      r.fin = new Date().toISOString();
      r.codigoSalida = codigo;
      r.senal = senal ?? null;
      if (error) {
        r.error = error;
        fs.appendFileSync(path.join(dir, 'run.log'), `\n[qach] No se pudo lanzar: ${error}\n`);
      }
      const resumen = await resumirCorrida(repo, r, dir);
      r.estado = estadoFinal(resumen, codigo, existe(flagCancelar(r)), error);
      resumen.estado = r.estado;
      resumen.fin = r.fin;
      escribirJson(path.join(dir, 'resumen.json'), resumen);
      guardarCorrida(repo, r);
      if (r.wrapper) borrar(path.join(repo.raiz, r.wrapper));
      if (r.estado !== 'cancelado') {
        registrarHistorial(repo, { run: r.id, feature: r.feature, target: r.target, fin: r.fin, estado: r.estado, firmas: resumen.firmas, causas: resumen.causas });
      }
      const marca = { ok: '✅', falla: '❌', cancelado: '⏹', error: '⚠️' }[r.estado] ?? '';
      const detalle = resumen.total ? `${resumen.ok}/${resumen.total} OK${resumen.conReintento ? ` (${resumen.conReintento} pasó al reintentar)` : ''}` : `código ${codigo ?? senal}`;
      notificar(`qach ${marca} ${path.basename(r.feature)}`, `${detalle} · ${r.target}${r.app ? ` · app ${r.appNombre ?? r.app}` : ''}`, env);
      const lote = leerLote(repo, loteId);
      if (lote?.jira && r.estado !== 'cancelado') {
        try {
          const { actualizarJiraConCorrida } = await import('../jira/apilar.js');
          await actualizarJiraConCorrida(repo, lote.jira, resumen, lote);
        } catch (e) {
          registrar(`jira: ${e.message}`);
        }
      }
      registrar(`${runId} terminó: ${r.estado} (${detalle})`);
    })()
      .catch((e) => registrar(`error posprocesando ${runId}: ${e.stack}`))
      .finally(() => posprocesos.delete(p));
    posprocesos.add(p);
  }

  function iniciar(r) {
    const dir = rutaCorrida(repo, loteId, r.id);
    asegurarDir(path.join(dir, 'allure-results'));
    asegurarDir(path.join(dir, 'logs'));
    const fd = fs.openSync(path.join(dir, 'run.log'), 'a');
    let hijo;
    try {
      const envHijo = { ...env, ...r.env };
      const { cmd, args, opciones } = paraSpawn(r.argv, { env: envHijo });
      hijo = spawn(cmd, args, {
        cwd: repo.raiz,
        // POSIX: grupo de procesos propio para cancelarlo entero. Windows: sin detached, porque un hijo desacoplado
        // lanzado por cmd.exe pierde la salida; para cancelar alcanza con taskkill /T sobre el árbol.
        detached: process.platform !== 'win32',
        env: envHijo,
        stdio: ['ignore', fd, fd],
        ...opciones,
      });
    } catch (e) {
      fs.closeSync(fd);
      r.estado = 'corriendo';
      r.inicio = new Date().toISOString();
      guardarCorrida(repo, r);
      alTerminar(r.id, 127, null, e.message);
      return;
    }
    fs.closeSync(fd);
    r.estado = 'corriendo';
    r.inicio = new Date().toISOString();
    r.pid = hijo.pid ?? null;
    guardarCorrida(repo, r);
    hijos.set(r.id, hijo);
    hijo.on('error', (e) => alTerminar(r.id, 127, null, e.message));
    hijo.on('exit', (codigo, senal) => alTerminar(r.id, codigo, senal));
    registrar(`${r.id} iniciada (pid ${r.pid}, ${r.target})`);
  }

  for (;;) {
    const corridas = corridasDeLote(repo, loteId);

    // Cancelaciones pedidas con qach cancel (solo procesos de qach)
    for (const r of corridas) {
      if (!existe(flagCancelar(r))) continue;
      if (r.estado === 'en-cola') {
        r.estado = 'cancelado';
        r.fin = new Date().toISOString();
        guardarCorrida(repo, r);
        registrar(`${r.id} cancelada antes de empezar`);
      } else if (r.estado === 'corriendo' && !r.cancelando) {
        r.cancelando = true;
        guardarCorrida(repo, r);
        matarGrupo(r.pid);
        setTimeout(() => vivo(r.pid) && matarGrupo(r.pid, 'SIGKILL'), 5000).unref();
        registrar(`${r.id} cancelando (pid ${r.pid})`);
      }
    }

    // Corridas huérfanas (de un supervisor anterior que se cayó)
    for (const r of corridas) {
      if (r.estado === 'corriendo' && !hijos.has(r.id) && !terminadas.has(r.id) && !vivo(r.pid)) alTerminar(r.id, null, 'huerfana');
    }

    // Lanzar lo que esté en cola si hay lugar en su target
    const enCurso = {};
    for (const r of corridas) if (r.estado === 'corriendo' && !terminadas.has(r.id)) enCurso[r.target] = (enCurso[r.target] ?? 0) + 1;
    for (const r of corridas) {
      if (r.estado !== 'en-cola' || existe(flagCancelar(r))) continue;
      const limite = Math.max(1, Number(repo.config.targets[r.target]?.paralelo ?? 1));
      if ((enCurso[r.target] ?? 0) < limite) {
        iniciar(r);
        enCurso[r.target] = (enCurso[r.target] ?? 0) + 1;
      }
    }

    // ¿Terminó el lote?
    if (!corridas.some((r) => ACTIVOS.has(r.estado)) && hijos.size === 0 && posprocesos.size === 0) {
      const cerrado = conLock(repo.rutas.runs, () => {
        if (corridasDeLote(repo, loteId).some((r) => ACTIVOS.has(r.estado))) return false;
        cerrarLote(repo, loteId);
        return true;
      });
      if (cerrado) {
        try {
          const { finalizarLote } = await import('../reporte.js');
          await finalizarLote(repo, loteId, { env });
        } catch (e) {
          registrar(`reporte final: ${e.message}`);
        }
        registrar('lote terminado');
        return;
      }
    }
    await esperar(tick);
  }
}
