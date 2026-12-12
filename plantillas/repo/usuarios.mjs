// Hook de usuarios de qach (propio de este repo, no se versiona).
// Se llama por cada escenario OK al terminar una corrida. Devolvé un texto corto con el usuario de prueba
// usado (por ejemplo "DNI · id · nombre · mail") o null si no aplica. Puede ser async.
//
// Recibe:
//   escenario: { nombre, feature, estado, parametros: { clave: valor }, adjuntos: [{ nombre, ruta }], etiquetas: [] }
//   corrida:   { id, target, app, dir }
//
// Ejemplo genérico: toma el usuario de un parámetro del Outline o de una etiqueta @usuario:<id>.
export default async function usuarios({ escenario }) {
  const p = escenario.parametros ?? {};
  const desdeParametro = p.usuario ?? p.user ?? p.dni ?? null;
  if (desdeParametro) return String(desdeParametro);
  const tag = (escenario.etiquetas ?? []).find((t) => t.startsWith('@usuario:'));
  return tag ? tag.slice('@usuario:'.length) : null;
}
