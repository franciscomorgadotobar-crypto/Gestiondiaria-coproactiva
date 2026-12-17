import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  construirActa, faltantesActa, visibleSegunCondicion, respondidoActa, textoRespuestaActa, instalacionObservada, MODALIDADES
} from '../src/lib/actaRecepcion.js';
import { generarPdfActa, nombrePdfActa } from '../src/lib/actaRecepcionPdf.js';

const leer = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

// Datos sintéticos: ninguna comunidad, persona ni RUT real.
const item = (id, grupo, texto, tipo_ingreso, config = {}, respuesta = null, extra = {}) =>
  ({ id, grupo, texto, tipo_ingreso, config, respuesta, obligatorio: true, ...extra });
const CC = { clave: 'modalidad', valores: [MODALIDADES.cambio] };
const CI = { clave: 'modalidad', valores: [MODALIDADES.inicial] };

function levantamiento(modalidad = MODALIDADES.cambio) {
  return [
    item('m', 'Modalidad', 'Modalidad de la recepción', 'seleccion', { clave: 'modalidad', acta: true }, { opcion: modalidad }),
    item('u', 'Datos del condominio', 'Número de unidades', 'numero', { clave: 'n_unidades' }, { numero: 86 }),
    item('p', 'Comparecientes', 'Personas', 'personas', { clave: 'comparecientes', minimo: 2 }, { personas: [
      { calidad: 'Entrega', nombre: 'Administradora Saliente SpA', rut: '76.000.000-0', rep_nombre: 'Persona Uno', rep_rut: '11.111.111-1' },
      { calidad: 'Recibe', nombre: 'Coproactiva Administración SpA', rut: '77.000.000-0' },
      { calidad: 'Asiste', nombre: '' }
    ] }),
    item('ai', 'Antecedentes y plazo', 'Nombramiento del primer administrador', 'fecha', { clave: 'fecha_nombramiento', condicion: CI }, { fecha: '2026-10-01' }),
    item('ac', 'Antecedentes y plazo', 'Fecha de corte de la entrega', 'fecha', { clave: 'fecha_corte', condicion: CC }, { fecha: '2026-12-15' }),
    item('i1', '1. Accesos y seguridad', 'Portones vehiculares', 'instalacion', { origen: 'ambas' }, { cantidad: 2, ubicacion: 'Acceso norte', estado: 'R', func: 'CF', garantia: 'NV', observacion: 'Motor con ruido', responsable: 'Administración saliente', plazo: '2027-01-15' }),
    item('i2', '1. Accesos y seguridad', 'Citofonía', 'instalacion', { origen: 'ambas' }, { no_existe: true }),
    item('i3', '7. Protección contra incendios', 'Extintores', 'instalacion', { origen: 'ambas' }, { cantidad: 12, estado: 'B', func: 'OP', garantia: 'V', garantia_vence: '2027-06-30' }),
    item('i4', '12. Otras instalaciones', 'Otra instalación 1', 'instalacion', { origen: 'ambas', nombre_libre: true }, { nombre: 'Sala de calderas', estado: 'M', func: 'FS' }, { obligatorio: false }),
    item('i5', '12. Otras instalaciones', 'Otra instalación 2', 'instalacion', { origen: 'ambas', nombre_libre: true }, null, { obligatorio: false }),
    item('d1', 'Archivo documental', 'Reglamento de copropiedad', 'documento', { base: 'Ley 21.442' }, { soporte: 'D', estado: 'R', drive: { id: 'x', nombre: 'Reglamento.pdf' } }),
    item('d2', 'Archivo documental', 'Libro de actas', 'documento', { base: 'Art. 2 DS 7' }, { soporte: 'M', estado: 'P' }),
    item('t1', 'Traspaso financiero y administrativo', 'Cuenta corriente', 'texto', { clave: 'cuenta_corriente', condicion: CC }, { texto: 'Banco Ficticio, saldo $1.000.000' }),
    item('l1', 'Llaves, controles y medidores', 'Llaves de recintos comunes', 'texto', { clave: 'llaves' }, { texto: '14 llaves' }),
    item('f1', 'Firmas', 'Firma de quien entrega', 'firma', { calidad: 'Entrega' }, { firmada: true, firmante_nombre: 'Persona Uno', firmante_rut: '11.111.111-1' }),
    item('f2', 'Firmas', 'Firma de quien recibe', 'firma', { calidad: 'Recibe' }, { firmada: true, firmante_nombre: 'Persona Dos' })
  ];
}
const fotos = [
  { id: 'fa', control_item_id: 'i1', clase: 'foto', orden: 1, descripcion: 'Hoja izquierda', storage_path: 'c/fa.jpg' },
  { id: 'fb', control_item_id: 'i1', clase: 'foto', orden: 0, descripcion: '', storage_path: 'c/fb.jpg' },
  { id: 'fc', control_item_id: 'i3', clase: 'foto', orden: 0, descripcion: 'Pasillo piso 3', storage_path: 'c/fc.jpg' },
  { id: 'fd', control_item_id: 'i2', clase: 'foto', orden: 0, storage_path: 'c/fd.jpg' },
  { id: 'fe', control_item_id: 'f1', clase: 'firma', storage_path: 'c/fe.png' }
];
const control = { id: 'ctl-1', checkin_en: '2026-12-16T13:00:00Z' };
const comunidad = { nombre: 'Condominio Ficticio', direccion: 'Calle Falsa 123', comuna: 'Recoleta' };

test('Preguntas condicionales: solo se muestran con la modalidad que corresponde', () => {
  const items = levantamiento(MODALIDADES.cambio);
  const visibles = items.filter(i => visibleSegunCondicion(i, items)).map(i => i.id);
  assert.ok(visibles.includes('ac') && visibles.includes('t1'));
  assert.ok(!visibles.includes('ai'));
  const sinModalidad = items.map(i => (i.id === 'm' ? { ...i, respuesta: null } : i));
  assert.ok(!sinModalidad.filter(i => visibleSegunCondicion(i, sinModalidad)).some(i => i.id === 'ac'), 'sin modalidad no aparece ninguna condicional');
});

test('El acta se arma del levantamiento: anexos, fotos numeradas y observaciones', () => {
  const acta = construirActa({ control, comunidad, items: levantamiento(), fotos });
  assert.equal(acta.modalidad, 'cambio');
  assert.equal(acta.condominio.nombre, 'Condominio Ficticio');
  assert.equal(acta.condominio.unidades, '86');
  assert.equal(acta.comparecientes.length, 2, 'una fila vacía no es compareciente');
  // Citofonía no existe: no entra al anexo ni a la numeración de fotos.
  assert.deepEqual(acta.instalaciones.map(i => i.instalacion), ['Portones vehiculares', 'Extintores', 'Sala de calderas']);
  assert.deepEqual(acta.fotos.map(f => [f.n, f.foto_id]), [[1, 'fb'], [2, 'fa'], [3, 'fc']]);
  assert.deepEqual(acta.instalaciones[0].fotos, [1, 2]);
  assert.deepEqual(acta.instalaciones[1].fotos, [3]);
  assert.equal(acta.fotos[0].descripcion, 'Acceso norte', 'sin pie de foto usa la ubicación');
  assert.deepEqual(acta.observaciones.map(o => o.instalacion), ['Portones vehiculares', 'Sala de calderas']);
  assert.equal(acta.observaciones[0].detalle, 'Motor con ruido');
  assert.equal(acta.observaciones[0].plazo, '15 de enero de 2027');
  assert.equal(acta.observaciones[1].detalle, 'Malo, Fuera de servicio');
  assert.deepEqual(acta.instalaciones_sin_registrar, [], 'una "otra instalación" opcional sin datos no es faltante');
  assert.equal(acta.documentos[0].drive.nombre, 'Reglamento.pdf');
  assert.equal(acta.documentos[1].n, '02');
  assert.deepEqual(acta.antecedentes.map(a => a.clave), ['fecha_corte']);
  assert.equal(acta.traspaso[0].valor, 'Banco Ficticio, saldo $1.000.000');
  assert.equal(acta.firmas[0].foto_id, 'fe');
  assert.equal(acta.fecha_inspeccion, '16 de diciembre de 2026');
});

test('Recepción inicial no lleva traspaso financiero', () => {
  const acta = construirActa({ control, comunidad, items: levantamiento(MODALIDADES.inicial), fotos });
  assert.equal(acta.modalidad, 'inicial');
  assert.deepEqual(acta.traspaso, []);
  assert.deepEqual(acta.antecedentes.map(a => a.clave), ['fecha_nombramiento']);
});

test('Faltantes para emitir', () => {
  const completa = construirActa({ control, comunidad, items: levantamiento(), fotos });
  assert.deepEqual(faltantesActa(completa).filter(f => !f.includes('documentos')), []);
  const items = levantamiento().map(i => (i.id === 'f2' ? { ...i, respuesta: null } : i.id === 'i3' ? { ...i, respuesta: null } : i));
  const f = faltantesActa(construirActa({ control, comunidad, items, fotos }));
  assert.ok(f.some(x => x.includes('dos firmas')));
  assert.ok(f.some(x => x.includes('1 instalaciones sin registrar')));
});

test('Respuestas de los tipos nuevos: respondido y resumen', () => {
  assert.equal(respondidoActa({ tipo_ingreso: 'instalacion', respuesta: { estado: 'B' } }), false);
  assert.equal(respondidoActa({ tipo_ingreso: 'instalacion', respuesta: { estado: 'B', func: 'OP' } }), true);
  assert.equal(respondidoActa({ tipo_ingreso: 'instalacion', respuesta: { no_existe: true } }), true);
  assert.equal(respondidoActa({ tipo_ingreso: 'personas', config: { minimo: 2 }, respuesta: { personas: [{ nombre: 'A' }] } }), false);
  assert.equal(respondidoActa({ tipo_ingreso: 'documento', respuesta: { estado: 'NA' } }), true);
  assert.equal(respondidoActa({ tipo_ingreso: 'texto', respuesta: null }), null);
  assert.equal(instalacionObservada({ estado: 'B', func: 'CF' }), true);
  assert.match(textoRespuestaActa({ tipo_ingreso: 'documento', respuesta: { estado: 'R', soporte: 'D', drive: { nombre: 'x.pdf' } } }), /Recibido · Digital · Drive: x.pdf/);
});

test('El PDF del acta se genera con fotos incrustadas y anexos', async () => {
  const acta = construirActa({ control, comunidad, items: levantamiento(), fotos });
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const imagenes = { fa: { data: png, w: 4, h: 3, formato: 'PNG' }, fc: { data: png, w: 3, h: 4, formato: 'PNG' }, fe: { data: png, w: 8, h: 3, formato: 'PNG' } };
  const blob = generarPdfActa(acta, imagenes);
  assert.ok(blob.size > 5000);
  const texto = Buffer.from(await blob.arrayBuffer()).toString('latin1');
  assert.match(texto, /%PDF-/);
  assert.equal(nombrePdfActa(acta), 'Acta de recepcion - Condominio Ficticio.pdf');
  assert.equal(nombrePdfActa({ condominio: { nombre: 'Edificio Peñalolén / Torre Ñ' } }), 'Acta de recepcion - Edificio Penalolen Torre N.pdf');
});

test('La plantilla sembrada reproduce el modelo de Osmar', () => {
  const sql = leer('../supabase/migrations/20261217120100_acta_recepcion_plantilla.sql');
  for (let n = 1; n <= 12; n++) assert.match(sql, new RegExp("'" + n + "\\. "), 'tipología ' + n);
  assert.equal((sql.match(/'documento'::public\.tipo_ingreso/g) ?? []).length, 14, '14 documentos del archivo');
  assert.match(sql, /"clave": "modalidad", "acta": true/);
  assert.match(sql, /'firma'::public\.tipo_ingreso/);
  assert.match(sql, /codigo = 'acta_recepcion'/);
  const tipos = leer('../supabase/migrations/20261217120000_acta_recepcion_tipos.sql');
  for (const t of ['fecha', 'instalacion', 'personas', 'documento']) assert.match(tipos, new RegExp("add value if not exists '" + t + "'"));
  assert.match(tipos, /'acta_recepcion'\]\)\)/);
});

test('El levantamiento usa los tipos nuevos, las condiciones y genera el acta', () => {
  const control = leer('src/paginas/terreno/Control.jsx');
  assert.match(control, /visibleSegunCondicion\(i, items\)/);
  assert.match(control, /const pendientesObligatorios = visibles\.filter/);
  assert.match(control, /<GenerarActa control=\{control\} items=\{items\} fotos=\{fotos\} \/>/);
  assert.match(control, /<DocumentoDriveActa comunidadId=\{comunidadId\}/);
  const campo = leer('src/componentes/CampoPunto.jsx');
  for (const t of ["case 'fecha'", "case 'instalacion'", "case 'personas'", "case 'documento'"]) assert.ok(campo.includes(t), t);
  const gestor = leer('src/lib/plantillasDocumentales.js');
  assert.match(gestor, /id:'acta_recepcion'/);
});

test('Drive: subida en terreno y archivo del acta emitida usan orígenes que el servidor acepta', () => {
  const drive = leer('../supabase/functions/_compartido/google-drive.ts');
  const servidor = leer('../supabase/functions/drive-comunidad/index.ts');
  // El servidor solo acepta detalle_id en compromisos y fija la categoría por origen.
  assert.match(servidor, /tipo !== 'compromiso'/);
  assert.match(drive, /administrativo: \{ categoria: 'administracion'/);
  const subida = leer('src/componentes/DocumentoDriveActa.jsx');
  assert.match(subida, /origenTipo: 'levantamiento', origenId: controlId,/);
  assert.doesNotMatch(subida, /detalleId/);
  const gestor = leer('src/lib/actaRecepcionGestor.js');
  assert.match(gestor, /origenTipo: 'administrativo'/);
});
