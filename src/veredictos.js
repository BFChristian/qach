// Veredicto de una falla: lo decide el usuario (con el diagnóstico a la vista) y queda junto a la corrida.
// Sale en el reporte y en el texto de Jira. Ambiente, datos y flaky no cuentan para el freno de fallas repetidas:
// volver a correr puede andar cuando se arregla el ambiente o el dato, o si era intermitente.
import path from 'node:path';
import { leerJson, escribirJson } from './util/fs.js';
import { rutaCorrida } from './lote.js';
import { esFalla } from './allure.js';
import { rutaHistorial } from './resumen.js';

export const TIPOS = { app: 'bug de la app', test: 'falla del test', env: 'ambiente', data: 'datos', flaky: 'flaky' };
export const SINONIMOS = { bug: 'app', ambiente: 'env', environment: 'env', datos: 'data', dato: 'data', prueba: 'test', intermitente: 'flaky' };
export const FUERA_DEL_FRENO = new Set(['env', 'data', 'flaky']);

export const rutaVeredictos = (repo, lote, run) => path.join(rutaCorrida(repo, lote, run), 'veredictos.json');
export const leerVeredictos = (repo, lote, run) => (lote && run ? leerJson(rutaVeredictos(repo, lote, run), {}) : {});
export const textoVeredicto = (v) => (v ? `${TIPOS[v.tipo] ?? v.tipo}${v.nota ? `: ${v.nota}` : ''}` : null);

// Las firmas de la corrida en el historial, sin las fallas que no cuentan para el freno.
export function recalcularFirmas(repo, run, resumen, veredictos) {
  const ruta = rutaHistorial(repo);
  const historial = leerJson(ruta, []);
  const entrada = historial.find((h) => h.run === run);
  if (!entrada) return false;
  const cuentan = (resumen?.escenarios ?? []).filter((e) => esFalla(e.estado) && !FUERA_DEL_FRENO.has(veredictos[e.nombre]?.tipo));
  entrada.firmas = [...new Set(cuentan.map((e) => e.firma).filter(Boolean))].sort();
  escribirJson(ruta, historial);
  return true;
}
