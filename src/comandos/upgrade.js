// qach upgrade → genera el documento de mejora con todo lo registrado (atajo de `improvements document`).
import mejoras from './improvements.js';

export default (ctx) => mejoras({ ...ctx, args: ['document'] });
