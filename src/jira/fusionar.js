// Fusiona el texto de qach con la descripción actual del issue sin pisar lo que pegaste a mano:
// reemplaza la tabla de arriba y solo las secciones de features que se volvieron a correr.
import { ENCABEZADO_TABLA, PREFIJOS_SECCION } from './render.js';

const esEncabezadoTabla = (l) => /^\|\s*Feature\s*\|\s*Resultado\s*\|\s*App\s*\|\s*Fecha\s*\|\s*Build\s*\|/.test(l.trim());
const esLineaSeccion = (l) => !l.trim() || PREFIJOS_SECCION.some((p) => l.trim().startsWith(p));

function finBloque(lineas, desde, aceptar) {
  let i = desde + 1;
  while (i < lineas.length && aceptar(lineas[i])) i++;
  while (i > desde + 1 && !lineas[i - 1].trim()) i--; // las líneas vacías del final quedan afuera
  return i;
}

/**
 * @param {string} existente descripción actual del issue (markdown)
 * @param {{ encabezado: string, secciones: {ruta:string, titulo:string, texto:string}[] }} nuevo render de qach
 * @param {{ titulosPrevios: Record<string,string[]>, actualizadas: string[] }} opciones
 */
export function fusionar(existente, nuevo, { titulosPrevios = {}, actualizadas = [] } = {}) {
  const lineas = String(existente ?? '').replace(/\r\n/g, '\n').split('\n');
  const bloques = []; // { tipo: 'encabezado'|'seccion'|'texto', ruta?, lineas }
  const titulosPorRuta = Object.fromEntries(nuevo.secciones.map((s) => [s.ruta, [s.titulo, ...(titulosPrevios[s.ruta] ?? [])].filter(Boolean)]));
  let texto = [];
  const cerrarTexto = () => {
    if (texto.length) bloques.push({ tipo: 'texto', lineas: texto });
    texto = [];
  };
  for (let i = 0; i < lineas.length; ) {
    const l = lineas[i];
    if (esEncabezadoTabla(l)) {
      cerrarTexto();
      const fin = finBloque(lineas, i, (x) => x.trim().startsWith('|') || !x.trim() || /^Adjuntar `/.test(x.trim()));
      bloques.push({ tipo: 'encabezado', lineas: lineas.slice(i, fin) });
      i = fin;
      continue;
    }
    if (l.startsWith('### ')) {
      const titulo = l.slice(4).trim();
      const ruta = Object.keys(titulosPorRuta).find((r) => titulosPorRuta[r].some((t) => titulo === t || titulo.startsWith(`${t} ·`)));
      if (ruta) {
        cerrarTexto();
        const fin = finBloque(lineas, i, esLineaSeccion);
        bloques.push({ tipo: 'seccion', ruta, lineas: lineas.slice(i, fin) });
        i = fin;
        continue;
      }
    }
    texto.push(l);
    i++;
  }
  cerrarTexto();

  const reemplazadas = [];
  const conservadas = [];
  const vistas = new Set();
  let ultimoQach = -1;
  bloques.forEach((b, idx) => {
    if (b.tipo === 'encabezado') {
      b.lineas = nuevo.encabezado.split('\n');
      ultimoQach = idx;
    } else if (b.tipo === 'seccion') {
      vistas.add(b.ruta);
      ultimoQach = idx;
      if (actualizadas.includes(b.ruta)) {
        b.lineas = nuevo.secciones.find((s) => s.ruta === b.ruta).texto.split('\n');
        reemplazadas.push(b.ruta);
      } else conservadas.push(b.ruta);
    }
  });
  const nuevas = nuevo.secciones.filter((s) => !vistas.has(s.ruta));
  const tieneEncabezado = bloques.some((b) => b.tipo === 'encabezado');
  const agregados = [];
  if (!tieneEncabezado) agregados.push({ tipo: 'encabezado', lineas: nuevo.encabezado.split('\n') });
  agregados.push(...nuevas.map((s) => ({ tipo: 'seccion', ruta: s.ruta, lineas: s.texto.split('\n') })));
  const separar = (b) => [{ tipo: 'texto', lineas: [''] }, b];
  if (agregados.length) {
    const insertar = agregados.flatMap(separar);
    if (ultimoQach >= 0 && tieneEncabezado) bloques.splice(ultimoQach + 1, 0, ...insertar);
    else {
      while (bloques.length && bloques.at(-1).tipo === 'texto' && bloques.at(-1).lineas.every((x) => !x.trim())) bloques.pop();
      if (!bloques.length) insertar.shift();
      bloques.push(...insertar);
    }
  }
  const resultado = `${bloques
    .flatMap((b) => b.lineas)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()}\n`;
  return { texto: resultado, reemplazadas, agregadas: nuevas.map((s) => s.ruta), conservadas };
}

export { ENCABEZADO_TABLA };
