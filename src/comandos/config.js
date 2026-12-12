import { contextoRepo, guardarConfig, obtener, asignar, parsearValor } from '../config.js';
import { EXIT, errorUso } from '../salida.js';

export default async function config(ctx) {
  const repo = contextoRepo(ctx.cwd);
  const [accion, clave, ...resto] = ctx.args;
  if (!accion || accion === 'get') {
    const valor = clave ? obtener(repo.config, clave) : repo.config;
    if (valor === undefined) return { codigo: EXIT.FALLA, lineas: [`No existe la clave ${clave}.`] };
    return { codigo: EXIT.OK, lineas: JSON.stringify(valor, null, 2).split('\n') };
  }
  if (accion === 'set') {
    if (!clave || !resto.length) throw errorUso('Uso: qach config set <clave> <valor>   (el valor puede ser JSON)');
    const valor = parsearValor(resto.join(' '));
    const crudo = structuredClone(repo.crudo);
    asignar(crudo, clave, valor);
    guardarConfig(repo, crudo);
    return { codigo: EXIT.OK, lineas: [`OK ${clave} = ${JSON.stringify(valor)}`] };
  }
  if (accion === 'agregar') {
    if (!clave || !resto.length) throw errorUso('Uso: qach config agregar <clave-lista> <valor-json>   (ej.: causas \'{"patron":"x","causa":"y"}\')');
    const crudo = structuredClone(repo.crudo);
    const actual = obtener(crudo, clave) ?? [];
    if (!Array.isArray(actual)) throw errorUso(`${clave} no es una lista.`);
    asignar(crudo, clave, [...actual, parsearValor(resto.join(' '))]);
    guardarConfig(repo, crudo);
    return { codigo: EXIT.OK, lineas: [`OK agregado a ${clave} (${actual.length + 1} elementos)`] };
  }
  throw errorUso('Uso: qach config get [clave] | set <clave> <valor> | agregar <lista> <valor>');
}
