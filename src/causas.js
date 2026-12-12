// Causas conocidas: se aplican con regex sobre el mensaje de error, sin LLM.
// Van de lo más específico a lo más general. Cada repo agrega las suyas en .qach/config.json → causas.
export const CAUSAS_BASE = [
  { patron: 'session not created|could not start a new session|no (devices|device) available|queue (size|limit)|parallel.*limit', causa: 'No se pudo crear la sesión (dispositivo o infraestructura)' },
  { patron: 'ECONNREFUSED|ENOTFOUND|ETIMEDOUT|socket hang up|\\b50[234]\\b|network error', causa: 'Servicio o red no disponible' },
  { patron: 'crash|app (is )?not running|instrumentation process|application.*(terminated|stopped)', causa: 'La app se cerró o crasheó' },
  { patron: "no such element|still not (displayed|existing|clickable)|element .*(wasn't|was not|not) (found|displayed|existing)|unable to locate", causa: 'Elemento no encontrado (selector o espera)' },
  { patron: 'timeout|timed out|wait.*exceeded', causa: 'Tiempo de espera agotado' },
  { patron: 'AssertionError|expect(ed)?\\b.*\\b(to|toBe|toEqual|toHave|toContain)|assert', causa: 'Aserción falló (resultado distinto al esperado)' },
  { patron: 'undefined step|step .* (is )?undefined|ambiguous', causa: 'Step sin definir o ambiguo' },
];

export function clasificarCausa(mensaje, causasRepo = []) {
  const texto = String(mensaje ?? '');
  if (!texto.trim()) return { causa: 'Sin mensaje de error', conocida: false };
  for (const c of [...causasRepo, ...CAUSAS_BASE]) {
    let re;
    try {
      re = new RegExp(c.patron, 'i');
    } catch {
      continue;
    }
    if (re.test(texto)) return { causa: c.causa, accion: c.accion, conocida: true };
  }
  return { causa: 'Causa desconocida', conocida: false };
}

// Firma de una falla para detectar repeticiones: causa + primera línea normalizada del mensaje.
export const firmaFalla = (mensaje, causa) =>
  `${causa}|${String(mensaje ?? '')
    .split('\n')[0]
    .replace(/\d+/g, '#')
    .replace(/\s+/g, ' ')
    .slice(0, 120)}`;
