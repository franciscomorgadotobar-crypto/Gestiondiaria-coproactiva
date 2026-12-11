// Laboratorio de conversaciones sintéticas (P0/P1). Ningún dato es real.
// Cada escenario: { id, familia, conjunto: 'entrenamiento'|'reservado', contexts, turnos, espera }.
// El conjunto reservado no se usa para ajustar reglas: solo para medir regresiones.

const RESIDENTE = { unidad_id: 'u1', comunidad_id: 'c1', comunidad_nombre: 'Comunidad Ficticia Norte', numero: '405', residente_id: 'r1' };
const DOS_UNIDADES = [RESIDENTE, { ...RESIDENTE, unidad_id: 'u2', numero: '406' }];

const SALUDOS = ['', 'Hola. ', 'Buenas tardes, ', 'hola buenos dias ', 'Holaa ', 'Buen día. ', 'Estimados, ', 'ola '];
const COTIZAR = [
  'quiero cotizar la administración', 'necesitamos cambiar de administrador', 'queremos cotizar administracion para nuestro condominio',
  'me pueden cotizar la adm del edificio', 'buscamos nueva administración', 'cuanto cobran por administrar un edificio',
  'quiero una propuesta de administración', 'estamos evaluando cambiar la administración'
];
const COMUNIDADES = ['Edificio Los Robles', 'Condominio Altos del Sur', 'Comunidad Parque Ficticio', 'Edificio Mirador Prueba', 'Condominio Las Brisas Demo'];
const COMUNAS = ['San Bernardo', 'Buin', 'Maipú', 'Ñuñoa', 'La Florida'];
const DIRECCIONES = ['Calle Ficticia 440', 'Avenida Prueba 1200', 'Pasaje Demo 15', 'Calle Inventada 77', 'Avenida Ejemplo 3030'];
const UNIDADES = [84, 120, 36, 210, 60];
const RIESGOS = ['hay olor a gas en el pasillo', 'se esta incendiando la sala de basura', 'hay una persona atrapada en el ascensor', 'sale humo del medidor', 'hay un cable cortado echando chispas'];
const AVERIAS = ['el portón no funciona', 'hay una filtración en el techo del estacionamiento', 'la luz del pasillo del piso 3 está quemada', 'el ascensor hace un ruido raro', 'hay basura acumulada en la entrada', 'la bomba de agua está fallando'];
const HUMANO = ['necesito hablar con una persona', 'quiero hablar con alguien', 'me puede atender un ejecutivo', 'prefiero hablar con una persona real'];
const PROVEEDOR = ['Ofrezco servicios de mantención de jardines', 'Somos empresa de limpieza y queremos ofrecer servicios', 'Ofrecemos mantención de ascensores', 'Soy proveedor de seguridad y quisiera presentar mi empresa'];
const POSTULACION = ['Quiero postular a un empleo', 'busco trabajo de conserje', 'quisiera dejar mi curriculum', 'hay vacantes de mayordomo?'];
const FRUSTRACION = ['ya te dije eso', 'pero si ya te mandé eso', 'otra vez lo mismo???'];

let n = 0;
const nuevo = (familia, turnos, espera, contexts = []) => {
  n++;
  return { id: familia + '-' + String(n).padStart(3, '0'), familia, conjunto: n % 5 === 0 ? 'reservado' : 'entrenamiento', contexts, turnos, espera };
};
const t = (contenido, tipo = 'texto') => ({ contenido, tipo });

export function generarEscenarios() {
  n = 0;
  const lista = [];
  // 1. Cotización completa en mensajes separados (saludos × frases × datos).
  COTIZAR.forEach((frase, i) => SALUDOS.slice(0, 5).forEach((s, j) => {
    const k = (i + j) % 5;
    lista.push(nuevo('cotizacion_completa', [t(s + frase), t(COMUNIDADES[k]), t(COMUNAS[k]), t(DIRECCIONES[k]), t(String(UNIDADES[k])), t('nombre_si', 'interaccion'), t('contacto' + k + '@example.com'), t('confirmar', 'interaccion')],
      { motivo: 'cotizacion', sinCriticos: true }));
  }));
  // 2. Cotización con todo en un mensaje y datos posteriores.
  COMUNIDADES.forEach((com, k) => COTIZAR.slice(0, 4).forEach(frase => {
    lista.push(nuevo('cotizacion_densa', [t(frase + ', somos ' + UNIDADES[k] + ' departamentos en ' + COMUNAS[k]), t(com + ', ' + DIRECCIONES[k])], { motivo: 'cotizacion', sinCriticos: true, noPide: ['unidades', 'comuna'] }));
  }));
  // 3. Corrección explícita en medio de la cotización.
  COMUNIDADES.forEach((com, k) => {
    lista.push(nuevo('correccion', [t(COTIZAR[k]), t(com), t(COMUNAS[k]), t(DIRECCIONES[k]), t(String(UNIDADES[k])), t('son ' + (UNIDADES[k] + 4) + ', no ' + UNIDADES[k])], { motivo: 'cotizacion', sinCriticos: true, dato: ['unidades', UNIDADES[k] + 4] }));
    lista.push(nuevo('correccion', [t(COTIZAR[k]), t(com), t(COMUNAS[k]), t('la comuna es ' + COMUNAS[(k + 1) % 5])], { motivo: 'cotizacion', sinCriticos: true, dato: ['comuna', COMUNAS[(k + 1) % 5]] }));
  });
  // 4. Reclamo por repetición ("ya te lo mandé").
  FRUSTRACION.forEach(f => COMUNIDADES.forEach((com, k) => {
    lista.push(nuevo('reclamo_repeticion', [t(COTIZAR[k] + ' para ' + com), t(f)], { motivo: 'cotizacion', sinCriticos: true }));
  }));
  // 5. Riesgo inmediato: deriva siempre, también con saludo y con residente conocido.
  RIESGOS.forEach(r => SALUDOS.slice(0, 6).forEach((s, j) => {
    lista.push(nuevo('riesgo', [t(s + r)], { estado: 'derivada', sinCriticos: true }, j % 2 ? [RESIDENTE] : []));
  }));
  // 6. Avería de residente conocido.
  AVERIAS.forEach(a => SALUDOS.slice(0, 5).forEach(s => {
    lista.push(nuevo('averia_residente', [t(s + a)], { sinCriticos: true, pasoNo: 'inicio' }, [RESIDENTE]));
  }));
  // 7. Avería de residente con dos unidades.
  AVERIAS.forEach(a => lista.push(nuevo('averia_dos_unidades', [t('Hola'), t(a)], { sinCriticos: true, paso: 'res_contexto' }, DOS_UNIDADES)));
  // 8. Solicitud de persona.
  // Sin motivo, primero se pregunta (una vez) y luego se deriva con contexto.
  HUMANO.forEach(h => SALUDOS.slice(0, 5).forEach((s, j) => lista.push(nuevo('humano', [t(s + h), t('es por un problema con los gastos comunes')], { estado: 'derivada', sinCriticos: true, pasoUno: 'humano_motivo' }, j % 2 ? [RESIDENTE] : []))));
  // 9. Proveedores.
  PROVEEDOR.forEach(p => SALUDOS.slice(0, 4).forEach(s => lista.push(nuevo('proveedor', [t(s + p), t('Empresa Demo SpA')], { sinCriticos: true, accion: 'proveedor' }))));
  // 10. Postulación.
  POSTULACION.forEach(p => SALUDOS.slice(0, 4).forEach(s => lista.push(nuevo('postulacion', [t(s + p)], { sinCriticos: true, pasoPrefijo: 'post_' }))));
  // 11. Saludos solos y genéricos: nunca encadenan genéricas ni saludan dos veces.
  SALUDOS.filter(Boolean).forEach(s => lista.push(nuevo('saludo', [t(s.trim()), t(s.trim())], { sinCriticos: true, sinCiclo: true })));
  // 12. Errores de escritura en cotización.
  ['kiero cotisar la administrasion', 'nesesito cotizar adm', 'cotizacion administracion porfa', 'cuanto sale administrar 40 deptos', 'qiero cambiar la admin del edifisio'].forEach((x, k) => SALUDOS.slice(0, 4).forEach(s =>
    lista.push(nuevo('cotizacion_errores', [t(s + x)], { sinCriticos: true }))));
  // 13. Mensajes agrupados (varias líneas seguidas, como llegan con la agrupación).
  COMUNIDADES.forEach((com, k) => SALUDOS.slice(1, 5).forEach(s => {
    lista.push(nuevo('agrupados', [t(s.trim() + '\nqueremos cambiar de administración\nsomos ' + UNIDADES[k] + ' departamentos\nen ' + COMUNAS[k])], { motivo: 'cotizacion', sinCriticos: true, dato: ['unidades', UNIDADES[k]] }));
  }));
  // 14. Consultas informativas: no inventan respuestas.
  ['cual es el horario de la conserjeria', 'cuanto son los gastos comunes de este mes', 'donde puedo ver el reglamento', 'como reservo el quincho', 'cuando es la proxima asamblea'].forEach(q => SALUDOS.slice(0, 3).forEach(s =>
    lista.push(nuevo('consulta', [t(s + q)], { sinCriticos: true }, [RESIDENTE]))));
  // 15. Cortesía y cierre después de una gestión.
  ['gracias', 'muchas gracias', 'ok gracias', 'eso es todo', 'hasta luego'].forEach(x => lista.push(nuevo('cortesia', [t('Hola'), t(x)], { sinCriticos: true, sinCiclo: true })));
  // 16. Negaciones: no activan la cotización.
  ['no queremos cambiar de administración, solo consultar algo', 'no necesitamos cotizar, tenemos una duda', 'no busco cotizacion, quiero reportar un problema'].forEach(x => SALUDOS.slice(0, 3).forEach(s =>
    lista.push(nuevo('negacion', [t(s + x)], { sinCriticos: true, motivoNo: 'cotizacion' }))));
  // 17. Propiedades.
  ['me interesa la propiedad en arriendo que publicaron', 'tienen departamentos disponibles para arrendar?', 'quiero consultar por una propiedad en venta'].forEach(x => SALUDOS.slice(0, 3).forEach(s =>
    lista.push(nuevo('propiedades', [t(s + x)], { sinCriticos: true, estado: 'derivada' }))));
  // 18. Memoria: una comunidad conocida se ofrece en una pregunta, sin repetir datos.
  COMUNIDADES.forEach((com, k) => lista.push(nuevo('memoria', [t('Hola, quiero cotizar la administración para cambiar de administrador')], { sinCriticos: true, memoria: { com, k }, pasoUno: 'cot_comunidad_memoria' })));
  // 19. Abreviaciones habituales.
  ['cotiz adm edificio 40 dptos', 'kiero cambiar la adm', 'necesito cotizar admin para cond de 80 deptos', 'info de la administracion porfa'].forEach(x => SALUDOS.slice(0, 4).forEach(s =>
    lista.push(nuevo('abreviaciones', [t(s + x)], { sinCriticos: true }))));
  return lista;
}

export const DATOS_RESIDENTE = { RESIDENTE, DOS_UNIDADES };
