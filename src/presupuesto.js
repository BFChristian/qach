import { QachError, EXIT } from './salida.js';
import { loteActivoId, corridasDeLote } from './lote.js';
import { leerHistorial } from './resumen.js';
import { ejecutarShellSync } from './util/proc.js';

export function chequearPresupuesto(repo, { features, target, forzar = false }) {
  const p = repo.config.presupuesto;
  const loteId = loteActivoId(repo);
  if (loteId) {
    const n = corridasDeLote(repo, loteId).filter((c) => c.estado !== 'cancelado').length;
    if (n + features.length > p.corridasPorLote) {
      throw new QachError(EXIT.PRESUPUESTO, `Presupuesto del lote agotado: ${n}/${p.corridasPorLote} corridas.`, [
        'Esperá a que termine el lote, o pedile al usuario subir el límite: qach config set presupuesto.corridasPorLote <n>',
      ]);
    }
  }
  if (forzar) return;
  const historial = leerHistorial(repo);
  const n = p.repeticionesMismaFalla;
  for (const f of features) {
    const ultimas = historial.filter((h) => h.feature === f && h.target === target).slice(-n);
    if (ultimas.length < n || !ultimas.every((h) => h.estado === 'falla' && h.firmas?.length)) continue;
    const firma = JSON.stringify(ultimas[0].firmas);
    if (ultimas.every((h) => JSON.stringify(h.firmas) === firma)) {
      throw new QachError(EXIT.PRESUPUESTO, `FRENO: ${f} falló ${n} veces seguidas en ${target} con la misma falla (${ultimas.at(-1).causas?.join('; ') || 'misma firma'}).`, [
        'No vuelvas a correr: diagnosticá primero (qach logs --failed, qach-runner).',
        'Si la falla es de ambiente, de datos o intermitente, con el OK del usuario: qach verdict <run> "<escenario>" env|data|flaky (deja de contar para el freno).',
        'Solo si el usuario lo pide explícitamente: agregar --force.',
      ]);
    }
  }
}

export function correrCeremonia(repo, target) {
  const hechos = [];
  for (const paso of repo.config.ceremonia ?? []) {
    if (paso.targets && !paso.targets.includes(target)) continue;
    const r = ejecutarShellSync(paso.comando, { cwd: repo.raiz, timeoutMs: paso.timeoutMs ?? 15000 });
    if (r.codigo !== 0) {
      const salida = `${r.stdout}\n${r.stderr}`
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(-3);
      throw new QachError(EXIT.CEREMONIA, `Ceremonia previa falló: ${paso.nombre}. No se lanzó nada.`, [...salida, ...(paso.ayuda ? [`Qué hacer: ${paso.ayuda}`] : [])]);
    }
    hechos.push(paso.nombre);
  }
  return hechos;
}

export const pasosCeremonia = (repo, target) => (repo.config.ceremonia ?? []).filter((p) => !p.targets || p.targets.includes(target)).map((p) => p.nombre);
