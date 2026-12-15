// qach upgrade → genera el documento de mejora con todo lo registrado (atajo de `mejoras documento`).
import mejoras from './mejoras.js';

export default (ctx) => mejoras({ ...ctx, args: ['documento'] });
