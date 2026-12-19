// Formato del texto para Jira: tabla de features arriba y una sección por feature.
import { fechaCorta, diaMes, horaCorta } from '../util/texto.js';
import { textoVeredicto } from '../veredictos.js';

const mayuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);

export const ENCABEZADO_TABLA = '| Feature | Resultado | App | Fecha | Build |';
export const PREFIJOS_SECCION = ['Resultado:', '|', 'Fallas:', 'Evidencia:', 'Usuarios:'];

// "Alta con plazo de <plazo> días" + [{plazo:30},{plazo:60}] → "Alta con plazo de 30 / 60 días"
export function nombreCompacto(plantilla, listaValores = []) {
  if (!listaValores.length || !listaValores.some((v) => Object.keys(v).length)) return plantilla;
  if (!/<[^<>]+>/.test(plantilla)) {
    const primeros = [...new Set(listaValores.map((v) => Object.values(v)[0]).filter(Boolean))];
    return primeros.length ? `${plantilla} (${primeros.join(' / ')})` : plantilla;
  }
  return plantilla.replace(/<([^<>]+)>/g, (m, k) => [...new Set(listaValores.map((v) => v[k]).filter((x) => x !== undefined))].join(' / ') || m);
}

const traducir = (titulos, t) => titulos[t] ?? t;

export function tituloFeature(f, titulos) {
  return `${traducir(titulos, f.nombre)}${f.keyFeature ? ` (${f.keyFeature})` : ''}`;
}

function conteo(f) {
  let total = 0;
  let ok = 0;
  let reintentos = 0;
  for (const c of f.casos) {
    const n = Math.max(1, c.variantes.length);
    total += n;
    ok += n - c.fallidos.length;
    reintentos += c.conReintento.length;
  }
  return { total, ok, reintentos };
}

const fechaHora = (iso) => {
  const d = new Date(iso);
  return `${diaMes(d)} ${horaCorta(d)}`;
};

function celdaResultado(c) {
  const icono = c.resultado === 'ok' ? '✅' : '❌';
  const partes = [icono];
  if (c.resultado !== 'ok' && c.variantes.length) partes.push(c.fallidos.map((x) => x.variante).filter(Boolean).join(', '));
  const conReint = c.conReintento.filter((x) => x !== undefined);
  if (conReint.length) partes.push(`(↻ ${conReint.filter(Boolean).join(', ') || 'reintento'})`);
  if (c.historial?.length >= 2) {
    const [a, b] = c.historial.slice(-2);
    partes.push(`· ${a.resultado === 'ok' ? '✅' : '❌'} ${fechaHora(a.fecha)} → ${b.resultado === 'ok' ? '✅' : '❌'} ${fechaHora(b.fecha)}`);
  }
  return partes.filter(Boolean).join(' ');
}

const escaparCelda = (t) => String(t ?? '').replace(/\|/g, '\\|');

export function renderSeccion(f, { titulos = {}, ambiente = '', veredictos = {} } = {}) {
  const { total, ok, reintentos } = conteo(f);
  const titulo = tituloFeature(f, titulos);
  const encabezado = [`### ${titulo}`, f.app ? `App ${f.app}` : null, ambiente || null, fechaCorta(new Date(f.fecha))].filter(Boolean).join(' · ');
  let resultado;
  if (ok === total) resultado = reintentos ? `Resultado: ${ok}/${total} OK (${reintentos} con reintento)` : `Resultado: ${ok}/${total} OK en el 1er intento`;
  else resultado = `Resultado: ${ok}/${total} OK · ${total - ok} con falla`;
  const filas = f.casos.map((c) => `| ${escaparCelda(c.caso ?? '-')} | ${escaparCelda(nombreCompacto(traducir(titulos, c.escenario), c.valores))} | ${escaparCelda(celdaResultado(c))} |`);
  const lineas = [encabezado, resultado, '', '| Caso | Escenario | Resultado |', '|---|---|---|', ...filas, ''];
  const porCausa = new Map();
  for (const c of f.casos) {
    for (const x of c.fallidos) {
      const v = veredictos[`${f.run}|${x.nombre ?? c.escenario}`];
      const k = v ? mayuscula(textoVeredicto(v)) : x.causa ?? 'Causa desconocida';
      if (!porCausa.has(k)) porCausa.set(k, []);
      porCausa.get(k).push(`${c.caso ?? traducir(titulos, c.escenario)}${x.variante ? ` (${x.variante})` : ''}`);
    }
  }
  if (porCausa.size) lineas.push(`Fallas: ${[...porCausa].map(([causa, casos]) => `${causa} (${casos.length}): ${casos.join(', ')}`).join(' · ')}`);
  const builds = f.builds?.length ? f.builds.map((u, i) => `[build${f.builds.length > 1 ? ` ${i + 1}` : ''}](${u})`).join(' · ') : f.buildNombre ? `build \`${f.buildNombre}\`` : 'ver Allure adjunto';
  lineas.push(`Evidencia: ${builds}`);
  const usuarios = f.casos.flatMap((c) => c.usuarios.map((u) => `${c.caso ?? traducir(titulos, c.escenario)}${u.variante ? ` (${u.variante})` : ''} — ${u.texto}`));
  if (usuarios.length) lineas.push(`Usuarios: ${usuarios.join(' · ')}`);
  return { titulo, texto: lineas.join('\n') };
}

export function renderEncabezado(datos, { titulos = {} } = {}) {
  const filas = datos.orden
    .map((r) => datos.features[r])
    .filter(Boolean)
    .map((f) => {
      const { total, ok } = conteo(f);
      const build = f.builds?.[0] ? `[ver](${f.builds[0]})` : '-';
      return `| ${escaparCelda(tituloFeature(f, titulos))} | ${ok === total ? '✅' : '❌'} ${ok}/${total} | ${f.app ?? '-'} | ${fechaCorta(new Date(f.fecha))} | ${build} |`;
    });
  return [ENCABEZADO_TABLA, '|---|---|---|---|---|', ...filas, '', `Adjuntar \`${datos.key}_allure.html\``].join('\n');
}

export function renderizar(datos, opciones = {}) {
  const secciones = datos.orden
    .map((r) => datos.features[r])
    .filter(Boolean)
    .map((f) => ({ ruta: f.ruta, ...renderSeccion(f, opciones) }));
  const encabezado = renderEncabezado(datos, opciones);
  const texto = `${[encabezado, ...secciones.map((s) => s.texto)].join('\n\n')}\n`;
  return { texto, encabezado, secciones, titulosUsados: Object.fromEntries(secciones.map((s) => [s.ruta, s.titulo])) };
}
