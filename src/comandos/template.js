// qach template [list] | show <nombre> | set <nombre> (stdin) | reset <nombre>
import { contextoRepo } from '../config.js';
import { PLANTILLAS, leerPlantilla, rutaPlantillaRepo } from '../plantillas.js';
import { escribirTexto, borrar, existe, rel } from '../util/fs.js';
import { EXIT, errorUso } from '../salida.js';

export default async function plantilla(ctx) {
  const repo = contextoRepo(ctx.cwd);
  const [accion = 'list', nombre] = ctx.args;
  const nombres = Object.keys(PLANTILLAS);
  if (accion === 'list') {
    return {
      codigo: EXIT.OK,
      lineas: [
        ...nombres.map((n) => `${n.padEnd(10)} ${existe(rutaPlantillaRepo(repo, n)) ? 'del equipo' : 'base      '} · ${PLANTILLAS[n].desc}`),
        'Ver: qach template show <nombre> · Usar la del equipo: qach template set <nombre> (texto por stdin)',
      ],
    };
  }
  if (!PLANTILLAS[nombre]) throw errorUso(`Plantilla desconocida: ${nombre ?? '(falta)'}. Opciones: ${nombres.join(', ')}`);
  if (accion === 'show') {
    const { texto, origen } = leerPlantilla(repo, ctx.kitDir, nombre);
    return { codigo: EXIT.OK, completo: true, lineas: [`Plantilla ${nombre} (${origen}):`, ...texto.trimEnd().split('\n')] };
  }
  if (accion === 'set') {
    const texto = (await ctx.stdin()).trim();
    if (!texto) throw errorUso('qach template set lee el texto por stdin y llegó vacío.');
    escribirTexto(rutaPlantillaRepo(repo, nombre), `${texto}\n`);
    const aviso = ['bug', 'test-plan', 'pr'].includes(nombre) && !/\{\{\w+\}\}/.test(texto) ? ' Ojo: no tiene {{campos}}, así que el CLI no va a completar nada.' : '';
    return { codigo: EXIT.OK, lineas: [`Plantilla ${nombre} del equipo guardada en ${rel(repo.raiz, rutaPlantillaRepo(repo, nombre))}.${aviso}`] };
  }
  if (accion === 'reset') {
    borrar(rutaPlantillaRepo(repo, nombre));
    return { codigo: EXIT.OK, lineas: [`Plantilla ${nombre}: vuelve a la base.`] };
  }
  throw errorUso('Uso: qach template [list] | show <nombre> | set <nombre> | reset <nombre>');
}
