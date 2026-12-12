// Punto de entrada interno: qach __supervisar <loteId> (lo lanza qach run --plan, desacoplado).
import { contextoRepo } from '../config.js';
import { supervisar } from './supervisor.js';
import { errorUso } from '../salida.js';

export default async function main(ctx) {
  const loteId = ctx.args[0];
  if (!loteId) throw errorUso('Uso interno: qach __supervisar <loteId>');
  const repo = contextoRepo(ctx.cwd);
  await supervisar(repo, loteId, { env: ctx.env });
  return { codigo: 0, lineas: [] };
}
