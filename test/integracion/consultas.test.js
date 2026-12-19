import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { repoTemporal, homeTemporal, qach, texto, gitStatus } from '../helpers.js';
import { EXIT } from '../../src/salida.js';

// Datos inventados: ninguna colección, host ni credencial de un proyecto real.
const COLECCION = {
  info: { name: 'Tienda · 01 Pedidos', description: 'Pedidos de la tienda de prueba. Docs: [Pedidos](https://docs.ejemplo.test/pedidos)', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
  auth: { type: 'bearer', bearer: [{ key: 'token', value: 'tok-literal-123456' }] },
  variable: [
    { key: 'version', value: 'v1' },
    { key: 'clave_secreta', value: 'sec-987654321' },
  ],
  event: [{ listen: 'prerequest', script: { exec: ["pm.environment.set('x', 1)"] } }],
  item: [
    {
      name: 'Consultas',
      item: [
        {
          name: 'Pedido por id',
          request: {
            method: 'GET',
            url: { raw: 'HOST_REAL/{{version}}/pedidos/:pedidoId?expand=items&debug=1', query: [{ key: 'expand', value: 'items' }, { key: 'debug', value: '1', disabled: true }] },
            header: [
              { key: 'x-api-key', value: 'key-literal-555555' },
              { key: 'Accept', value: 'application/json' },
            ],
          },
          response: [{ code: 200, body: JSON.stringify({ id: 7, estado: 'ABIERTO', cliente: { nombre: 'Ana', doc: 1 }, items: [{ sku: 'A' }], token: 'x' }) }],
        },
        { name: 'Listado', request: { method: 'GET', url: '{{baseUrl}}/{{version}}/pedidos', auth: { type: 'noauth' } }, response: [{ code: 200, body: JSON.stringify({ data: [{ id: 1, estado: 'X' }], total: 1 }) }] },
      ],
    },
    {
      name: 'Altas',
      auth: { type: 'basic', basic: [{ key: 'username', value: 'usuario-prueba' }, { key: 'password', value: 'pw-literal-777777' }] },
      item: [
        { name: 'Crear pedido', request: { method: 'POST', url: 'HOST_REAL/v1/pedidos' } },
        { name: 'Estado alta', request: { method: 'GET', url: 'HOST_REAL/v1/estado/:id' } },
      ],
    },
  ],
};
const ENTORNO = { name: 'Tienda · UAT', _postman_variable_scope: 'environment', values: [{ key: 'baseUrl', value: 'HOST_REAL/uat', enabled: true }, { key: 'vacia', value: '', enabled: true }, { key: 'apagada', value: 'z', enabled: false }] };
const SWAGGER = {
  openapi: '3.0.1',
  info: { title: 'Avisos', version: '2.1', description: 'Avisos a clientes' },
  servers: [{ url: '/avisos-api' }],
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer' } },
    schemas: {
      Aviso: { type: 'object', properties: { id: { type: 'string' }, canal: { type: 'string' }, estado: { type: 'string' }, destino: { $ref: '#/components/schemas/Destino' } } },
      Destino: { type: 'object', properties: { tipo: { type: 'string' } } },
    },
  },
  security: [{ bearerAuth: [] }],
  paths: {
    '/v1/avisos/{avisoId}': {
      parameters: [{ name: 'avisoId', in: 'path', required: true }],
      get: { operationId: 'getAvisoById', summary: 'Un aviso por id', responses: { 200: { description: 'ok', content: { 'application/json': { schema: { $ref: '#/components/schemas/Aviso' } } } } } },
      delete: { operationId: 'borrarAviso' },
    },
    '/v1/avisos': {
      get: {
        operationId: 'listarAvisos',
        parameters: [{ name: 'clienteId', in: 'query', required: true }, { name: 'pagina', in: 'query' }],
        responses: { 200: { description: 'ok', content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Aviso' } } } } } },
      },
      post: { operationId: 'crearAviso' },
    },
  },
};

const carpetaDe = (home) => path.join(home, '.config', 'qach', 'consultas');
const leer = (home, f) => fs.readFileSync(path.join(carpetaDe(home), f), 'utf8');

function servidor(manejar) {
  return new Promise((resolve) => {
    const s = http.createServer(manejar);
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
}

test('query import: colección y environment de Postman exportados → .http sin secretos, solo GET, y sync que conserva lo propio', async () => {
  const dir = repoTemporal('mobile');
  const home = homeTemporal();
  const env = { QACH_HOME: home };
  const vistos = [];
  const s = await servidor((req, res) => {
    vistos.push({ url: req.url, auth: req.headers.authorization, key: req.headers['x-api-key'] });
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ id: 7, estado: 'ABIERTO', cliente: { nombre: 'Ana' }, items: [{ sku: 'A' }, { sku: 'B' }] }));
  });
  const host = `http://127.0.0.1:${s.address().port}`;
  const archivo = path.join(home, 'pedidos.postman_collection.json');
  const archivoEnv = path.join(home, 'uat.postman_environment.json');
  fs.writeFileSync(archivo, JSON.stringify(COLECCION).replaceAll('HOST_REAL', host));
  fs.writeFileSync(archivoEnv, JSON.stringify(ENTORNO).replaceAll('HOST_REAL', host));
  try {
    let r = await qach(dir, ['query', 'import', archivo, '--environment', archivoEnv], { env });
    let t = texto(r);
    assert.equal(r.codigo, EXIT.OK, t);
    assert.match(t, /✔ Tienda · 01 Pedidos → tienda-01-pedidos\.http: 3 consultas \(3 nuevas, 0 actualizadas\)/);
    assert.match(t, /Fuera, porque cambian datos: 1 POST/);
    assert.match(t, /1 sin "# campos:"/);
    assert.match(t, /\.env: 6 valores guardados/);
    assert.match(t, /⚠ 1 pedido\(s\) o carpeta\(s\) usan scripts de Postman/);
    assert.match(t, /✔ Environment "Tienda · UAT" → uat\.env: 2 variables \(1 guardadas, 0 ya tenían valor\)[\s\S]*Vacías \(1; completalas vos si las usás\): vacia/);
    assert.doesNotMatch(t, /tok-literal|key-literal|pw-literal|sec-9876|127\.0\.0\.1/);

    const col = leer(home, 'tienda-01-pedidos.http');
    assert.match(col, /^# servicio: tienda-01-pedidos\n# descripcion: Pedidos de la tienda de prueba\. Docs: Pedidos\n# origen: postman-archivo .*\n# docs: https:\/\/docs\.ejemplo\.test\/pedidos\n/);
    assert.match(col, /### pedido-por-id\n# descripcion: Consultas › Pedido por id\n# campos: id, estado, cliente\.nombre\n# fuente: postman\nGET \{\{\$dotenv TIENDA_01_PEDIDOS_HOST\}\}\/\{\{version\}\}\/pedidos\/\{\{pedidoId\}\}\?expand=items\nAuthorization: Bearer \{\{\$dotenv TIENDA_01_PEDIDOS_TOKEN\}\}\nx-api-key: \{\{\$dotenv TIENDA_01_PEDIDOS_X_API_KEY\}\}/);
    assert.match(col, /Authorization: Basic \{\{\$dotenv TIENDA_01_PEDIDOS_USUARIO\}\}:\{\{\$dotenv TIENDA_01_PEDIDOS_CLAVE\}\}/);
    assert.doesNotMatch(col, /tok-literal|key-literal|pw-literal|sec-9876|127\.0\.0\.1|Crear pedido|debug/);
    const dotenv = leer(home, '.env');
    assert.match(dotenv, /TIENDA_01_PEDIDOS_TOKEN=tok-literal-123456/);
    assert.match(dotenv, /TIENDA_01_PEDIDOS_CLAVE_SECRETA=sec-987654321/);
    assert.equal(fs.statSync(path.join(carpetaDe(home), '.env')).mode & 0o777, 0o600);
    assert.match(leer(home, 'uat.env'), /^baseUrl=http:\/\/127\.0\.0\.1:\d+\/uat\nvacia=\n$/);

    // Lista agrupada por servicio, con filtro y ambiente.
    t = texto(await qach(dir, ['query', '--list'], { env }));
    assert.match(t, /Consultas \(3, solo lectura\) · ambientes: uat \(con --env\):\n\[tienda-01-pedidos\] Pedidos de la tienda de prueba\. Docs: Pedidos\n {2}pedido-por-id <pedidoId> · Consultas › Pedido por id\n {2}listado <baseUrl> · Consultas › Listado\n {2}estado-alta <id> · Altas › Estado alta/);
    t = texto(await qach(dir, ['query', '--list', 'altas', '--env', 'uat'], { env }));
    assert.match(t, /Consultas \(1 de 3, solo lectura\) · ambiente uat:\n\[tienda-01-pedidos\][^\n]*\n {2}estado-alta <id> · Altas › Estado alta\nUso/);
    assert.match(texto(await qach(dir, ['query', '--list', 'nada-que-ver'], { env })), /Ninguna consulta ni servicio coincide con "nada-que-ver"/);
    assert.equal((await qach(dir, ['query', 'listado', '--env', 'prod'], { env })).codigo, EXIT.USO);
    assert.match(texto(await qach(dir, ['query', 'listado'], { env })), /Faltan valores para listado: baseUrl[\s\S]*¿Falta el ambiente\? --env uat/);

    // Correrlas: auth de la colección, Basic codificado y ambiente.
    r = await qach(dir, ['query', 'pedido-por-id', '7'], { env });
    t = texto(r);
    assert.equal(r.codigo, EXIT.OK, t);
    assert.match(t, /pedido-por-id \[tienda-01-pedidos\] · HTTP 200 · \d+ ms\n {2}id: 7\n {2}estado: ABIERTO\n {2}cliente\.nombre: Ana/);
    assert.deepEqual(vistos.at(-1), { url: '/v1/pedidos/7?expand=items', auth: 'Bearer tok-literal-123456', key: 'key-literal-555555' });
    await qach(dir, ['query', 'estado-alta', '9'], { env });
    assert.equal(vistos.at(-1).auth, `Basic ${Buffer.from('usuario-prueba:pw-literal-777777').toString('base64')}`);
    r = await qach(dir, ['query', 'listado', '--env', 'uat'], { env });
    assert.match(texto(r), /listado \[tienda-01-pedidos\] · uat · HTTP 200/);
    assert.equal(vistos.at(-1).url, '/uat/v1/pedidos');

    // Lo propio se conserva: campos cambiados, un pedido a mano y los valores del .env.
    assert.match(texto(await qach(dir, ['query', 'fields', 'pedido-por-id', 'id, items[].sku'], { env })), /✔ pedido-por-id \[tienda-01-pedidos\]: # campos: id, items\[\]\.sku/);
    fs.appendFileSync(path.join(carpetaDe(home), 'tienda-01-pedidos.http'), '\n### mio\n# descripcion: hecho a mano\nGET {{$dotenv TIENDA_01_PEDIDOS_HOST}}/v1/mio\n');
    fs.writeFileSync(path.join(carpetaDe(home), '.env'), leer(home, '.env').replace('tok-literal-123456', 'token-nuevo-del-usuario'));
    r = await qach(dir, ['query', 'sync'], { env });
    t = texto(r);
    assert.equal(r.codigo, EXIT.OK, t);
    assert.match(t, /3 consultas \(0 nuevas, 3 actualizadas, 1 tuyas conservadas\)[\s\S]*6 claves del \.env ya tenían valor y no se tocaron/);
    const despues = leer(home, 'tienda-01-pedidos.http');
    assert.match(despues, /# campos: id, items\[\]\.sku\n# fuente: postman/);
    assert.match(despues, /### mio\n# descripcion: hecho a mano/);
    assert.match(leer(home, '.env'), /TIENDA_01_PEDIDOS_TOKEN=token-nuevo-del-usuario/);
    t = texto(await qach(dir, ['query', 'pedido-por-id', '7'], { env }));
    assert.match(t, /items\[\]\.sku: \[A, B\]/);
    assert.equal(gitStatus(dir), '');
  } finally {
    s.close();
  }
});

test('query import: Swagger por URL (host relativo, auth, parámetros y campos del esquema), YAML rechazado y sync', async () => {
  const dir = repoTemporal('mobile');
  const home = homeTemporal();
  const env = { QACH_HOME: home };
  let spec = SWAGGER;
  const vistos = [];
  const s = await servidor((req, res) => {
    vistos.push({ url: req.url, auth: req.headers.authorization });
    if (req.url === '/v3/api-docs') return res.end(JSON.stringify(spec));
    if (req.url === '/v3/api-docs.yaml') return res.end('openapi: 3.0.1\ninfo:\n  title: x\n');
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify([{ id: 'a1', canal: 'SMS', estado: 'ENVIADO', destino: { tipo: 'CEL' } }]));
  });
  const base = `http://127.0.0.1:${s.address().port}`;
  try {
    let r = await qach(dir, ['query', 'import', `${base}/v3/api-docs`, '--as', 'Avisos'], { env });
    let t = texto(r);
    assert.equal(r.codigo, EXIT.OK, t);
    assert.match(t, /✔ Avisos 2\.1 → avisos\.http: 2 consultas \(2 nuevas, 0 actualizadas\)\.\n {2}Fuera, porque cambian datos: 1 DELETE, 1 POST\.\n {2}\.env: 1 valores guardados[\s\S]*Completá vos en .*\.env: AVISOS_TOKEN\./);
    const col = leer(home, 'avisos.http');
    assert.match(col, /# servicio: avisos\n# descripcion: Avisos 2\.1 · Avisos a clientes\n# origen: openapi http:\/\/127\.0\.0\.1:\d+\/v3\/api-docs\n/);
    assert.match(col, /### get-aviso-by-id\n# descripcion: Un aviso por id\n# campos: id, canal, estado, destino\.tipo\n# fuente: openapi\nGET \{\{\$dotenv AVISOS_HOST\}\}\/v1\/avisos\/\{\{avisoId\}\}\nAuthorization: Bearer \{\{\$dotenv AVISOS_TOKEN\}\}/);
    assert.match(col, /### listar-avisos\n# descripcion: GET \/v1\/avisos\n# campos: \[\]\.id, \[\]\.canal, \[\]\.estado, \[\]\.destino\.tipo\n# fuente: openapi\nGET \{\{\$dotenv AVISOS_HOST\}\}\/v1\/avisos\?clienteId=\{\{clienteId\}\}\n/);
    assert.match(leer(home, '.env'), /^AVISOS_HOST=http:\/\/127\.0\.0\.1:\d+\/avisos-api\nAVISOS_TOKEN=\n$/);

    fs.writeFileSync(path.join(carpetaDe(home), '.env'), leer(home, '.env').replace('AVISOS_TOKEN=', 'AVISOS_TOKEN=bearer-de-prueba-42'));
    r = await qach(dir, ['query', 'listar-avisos', '77'], { env });
    t = texto(r);
    assert.equal(r.codigo, EXIT.OK, t);
    assert.match(t, /listar-avisos \[avisos\] · HTTP 200 · \d+ ms\n {2}\[\]\.id: \[a1\]\n {2}\[\]\.canal: \[SMS\]\n {2}\[\]\.estado: \[ENVIADO\]\n {2}\[\]\.destino\.tipo: \[CEL\]/);
    assert.deepEqual(vistos.at(-1), { url: '/avisos-api/v1/avisos?clienteId=77', auth: 'Bearer bearer-de-prueba-42' });

    r = await qach(dir, ['query', 'import', `${base}/v3/api-docs.yaml`], { env });
    assert.equal(r.codigo, EXIT.USO);
    assert.match(texto(r), /está en YAML: qach importa solo JSON/);
    r = await qach(dir, ['query', 'import', path.join(home, 'no-existe.json')], { env });
    assert.equal(r.codigo, EXIT.USO);

    // El servicio suma un endpoint: sync lo trae y conserva el que agregó el usuario.
    assert.match(texto(await qach(dir, ['query', 'add', 'avisos', 'aviso-legacy', `GET ${base}/avisos-api/v0/avisos/{id}`, '--desc', 'La versión vieja'], { env })), /✔ aviso-legacy sumada a avisos\.http\. Parámetros: <id>\./);
    spec = { ...SWAGGER, paths: { ...SWAGGER.paths, '/v1/canales': { get: { operationId: 'listarCanales', summary: 'Canales' } } } };
    t = texto(await qach(dir, ['query', 'sync', 'avisos'], { env }));
    assert.match(t, /3 consultas \(1 nuevas, 2 actualizadas, 1 tuyas conservadas\)/);
    assert.match(texto(await qach(dir, ['query', '--list', 'avisos'], { env })), /listar-canales · Canales[\s\S]*aviso-legacy <id> · La versión vieja/);
    assert.equal((await qach(dir, ['query', 'sync', 'no-esta'], { env })).codigo, EXIT.USO);
  } finally {
    s.close();
  }
});

test('query import --postman: lista, importa por nombre y environment con la API de Postman, sin mostrar la key', async () => {
  const dir = repoTemporal('mobile');
  const home = homeTemporal();
  const colApi = { ...COLECCION, info: { ...COLECCION.info, name: 'Tienda · 01 Pedidos' } };
  const keys = [];
  const s = await servidor((req, res) => {
    keys.push(req.headers['x-api-key']);
    if (req.headers['x-api-key'] !== 'pmak-de-prueba-123') {
      res.statusCode = 401;
      return res.end('{}');
    }
    const rutas = {
      '/workspaces': { workspaces: [{ id: 'w1', name: 'Equipo' }] },
      '/workspaces/w1': { workspace: { collections: [{ name: 'Tienda · 01 Pedidos' }, { name: 'Tienda · 02 Pagos' }], environments: [{ name: 'Tienda · UAT' }] } },
      '/collections': { collections: [{ name: 'Tienda · 01 Pedidos', uid: '11-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' }, { name: 'Tienda · 02 Pagos', uid: '11-bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' }] },
      '/collections/11-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa': { collection: colApi },
      '/environments': { environments: [{ name: 'Tienda · UAT', uid: '11-cccccccc-cccc-cccc-cccc-cccccccccccc' }] },
      '/environments/11-cccccccc-cccc-cccc-cccc-cccccccccccc': { environment: ENTORNO },
    };
    if (!rutas[req.url]) {
      res.statusCode = 404;
      return res.end('{}');
    }
    res.end(JSON.stringify(rutas[req.url]).replaceAll('HOST_REAL', 'https://pedidos.ejemplo.test'));
  });
  const env = { QACH_HOME: home, QACH_POSTMAN_API: `http://127.0.0.1:${s.address().port}`, POSTMAN_API_KEY: '' };
  try {
    let r = await qach(dir, ['query', 'import', '--postman'], { env });
    assert.equal(r.codigo, EXIT.USO);
    assert.match(texto(r), /Falta POSTMAN_API_KEY\.\nCreala en Postman \(Settings → API keys\)/);

    fs.mkdirSync(carpetaDe(home), { recursive: true });
    fs.writeFileSync(path.join(carpetaDe(home), '.env'), 'POSTMAN_API_KEY=pmak-de-prueba-123\n');
    r = await qach(dir, ['query', 'import', '--postman'], { env });
    let t = texto(r);
    assert.equal(r.codigo, EXIT.OK, t);
    assert.match(t, /Tu Postman \(solo nombres\):\n\[Equipo\]\n {2}colección: Tienda · 01 Pedidos\n {2}colección: Tienda · 02 Pagos\n {2}environment: Tienda · UAT/);

    r = await qach(dir, ['query', 'import', '--postman', 'tienda'], { env });
    assert.equal(r.codigo, EXIT.USO);
    assert.match(texto(r), /Hay 2 colecciones que coinciden con "tienda"/);

    r = await qach(dir, ['query', 'import', '--postman', 'pedidos', '--postman-env', 'uat', '--as', 'pedidos'], { env });
    t = texto(r);
    assert.equal(r.codigo, EXIT.OK, t);
    assert.match(t, /✔ Tienda · 01 Pedidos → pedidos\.http: 3 consultas[\s\S]*✔ Environment "Tienda · UAT" → uat\.env/);
    assert.match(leer(home, 'pedidos.http'), /# origen: postman 11-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa\n/);
    assert.match(leer(home, '.env'), /PEDIDOS_TOKEN=tok-literal-123456/);
    assert.doesNotMatch(t, /pmak-de-prueba|tok-literal/);
    assert.ok(keys.every((k) => k === 'pmak-de-prueba-123'));

    assert.match(texto(await qach(dir, ['query', 'sync', 'pedidos'], { env })), /3 consultas \(0 nuevas, 3 actualizadas\)/);
    fs.writeFileSync(path.join(carpetaDe(home), '.env'), 'POSTMAN_API_KEY=otra-key-vencida\n');
    r = await qach(dir, ['query', 'sync', 'pedidos'], { env });
    assert.equal(r.codigo, EXIT.FALLA);
    assert.match(texto(r), /✖ pedidos: Postman rechazó la API key \(HTTP 401\)/);
  } finally {
    s.close();
  }
});

test('query add y fields: host al .env, sin credenciales, solo GET y nombres únicos', async () => {
  const dir = repoTemporal('mobile');
  const home = homeTemporal();
  const env = { QACH_HOME: home };
  let r = await qach(dir, ['query', 'add', 'Pagos', 'saldo', 'https://pagos.ejemplo.test/v2/saldos/:cuenta?moneda={moneda}', '--about', 'Pagos y saldos', '--docs', 'https://docs.ejemplo.test/pagos'], { env });
  let t = texto(r);
  assert.equal(r.codigo, EXIT.OK, t);
  assert.match(t, /✔ saldo sumada a pagos\.http \(servicio nuevo\)\. Parámetros: <cuenta> <moneda>\.\n {2}Host guardado en el \.env como PAGOS_HOST/);
  assert.equal(leer(home, 'pagos.http'), '# servicio: pagos\n# descripcion: Pagos y saldos\n# origen: manual\n# docs: https://docs.ejemplo.test/pagos\n\n### saldo\nGET {{$dotenv PAGOS_HOST}}/v2/saldos/{{cuenta}}?moneda={{moneda}}\n');
  assert.equal(leer(home, '.env'), 'PAGOS_HOST=https://pagos.ejemplo.test\n');

  r = await qach(dir, ['query', 'add', 'pagos', 'movimientos', 'GET https://pagos.ejemplo.test/v2/movimientos', '--header', 'Authorization: Bearer abcdefgh123'], { env });
  assert.equal(r.codigo, EXIT.USO);
  assert.match(texto(r), /No escribo credenciales en la colección\.\nGuardala vos en .*PAGOS_TOKEN=…/);
  assert.doesNotMatch(texto(r), /abcdefgh123/);
  assert.equal((await qach(dir, ['query', 'add', 'pagos', 'otro', 'GET https://pagos.ejemplo.test/x?api_key=zzzzzzzz'], { env })).codigo, EXIT.USO);
  assert.match(texto(await qach(dir, ['query', 'add', 'pagos', 'crear', 'POST https://pagos.ejemplo.test/x'], { env })), /un POST cambia datos/);
  assert.match(texto(await qach(dir, ['query', 'add', 'otra', 'saldo', 'GET https://otra.ejemplo.test/x'], { env })), /Ya hay una consulta "saldo" en pagos/);

  r = await qach(dir, ['query', 'add', 'pagos', 'movimientos', 'GET https://pagos.ejemplo.test/v2/movimientos', '--header', 'Authorization: Bearer {{$dotenv PAGOS_TOKEN}}', '--fields', 'total, items[].monto', '--desc', 'Últimos movimientos'], { env });
  assert.equal(r.codigo, EXIT.OK, texto(r));
  assert.doesNotMatch(texto(r), /Host guardado/);
  assert.match(leer(home, 'pagos.http'), /### movimientos\n# descripcion: Últimos movimientos\n# campos: total, items\[\]\.monto\nGET \{\{\$dotenv PAGOS_HOST\}\}\/v2\/movimientos\nAuthorization: Bearer \{\{\$dotenv PAGOS_TOKEN\}\}\n$/);

  assert.match(texto(await qach(dir, ['query', 'fields', 'saldo', 'saldo, moneda'], { env })), /✔ saldo \[pagos\]: # campos: saldo, moneda/);
  assert.match(leer(home, 'pagos.http'), /### saldo\n# campos: saldo, moneda\nGET/);
  await qach(dir, ['query', 'fields', 'movimientos', 'total'], { env });
  assert.match(leer(home, 'pagos.http'), /# descripcion: Últimos movimientos\n# campos: total\nGET/);
  assert.equal((await qach(dir, ['query', 'fields', 'no-esta', 'x'], { env })).codigo, EXIT.USO);
  assert.match(texto(await qach(dir, ['query', '--list', 'saldos'], { env })), /\[pagos\] Pagos y saldos\n {2}saldo <cuenta> <moneda> · GET\n {2}movimientos · Últimos movimientos/);
  assert.match(texto(await qach(dir, ['query', 'sync', 'pagos'], { env })), /"pagos" se armó a mano/);
  assert.equal(gitStatus(dir), '');
});
