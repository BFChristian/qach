// Códigos de salida que guían al agente. Son parte del contrato con las skills.
export const EXIT = Object.freeze({
  OK: 0, // todo bien
  FALLA: 1, // corrió y falló, o hay errores
  PREGUNTAR: 2, // falta un dato: el agente pregunta al usuario
  CEREMONIA: 3, // falló la ceremonia previa (VPN, ambiente): no corrió nada
  PRESUPUESTO: 4, // presupuesto agotado o falla repetida: frenar y diagnosticar
  USO: 64, // error de uso del CLI
});

export class QachError extends Error {
  constructor(codigo, mensaje, lineas = []) {
    super(mensaje);
    this.codigo = codigo;
    this.lineas = lineas;
  }
}

export const errorUso = (mensaje, lineas = []) => new QachError(EXIT.USO, mensaje, lineas);

export const errorPreguntar = (preguntas, mensaje = 'Falta información') =>
  new QachError(EXIT.PREGUNTAR, mensaje, preguntas.map((p) => `PREGUNTA: ${p}`));

export const MAX_LINEAS = 30;

export function recortar(lineas, max = MAX_LINEAS) {
  if (!Number.isFinite(max) || lineas.length <= max) return lineas;
  const resto = lineas.length - (max - 1);
  return [...lineas.slice(0, max - 1), `… (+${resto} líneas; usá --all para ver todo)`];
}

export const resultado = (codigo, lineas = []) => ({ codigo, lineas });
