// Textos y clases compartidos por el expediente del chat y el Centro de Inteligencia.
export const MODOS_AGENTE = {
  autonomo: { nombre: 'Autónomo', ayuda: 'El agente responde y avanza los flujos aprobados.' },
  copiloto: { nombre: 'Copiloto', ayuda: 'Una persona responde; el agente solo ordena datos y propone.' },
  observador: { nombre: 'Observador', ayuda: 'El agente prepara respuestas, pero no envía nada.' },
  suspendido: { nombre: 'Suspendido', ayuda: 'El agente no responde ni guarda memoria.' }
};
export const PASOS_AGENTE = [['propuesta', 'Propuesta comercial'], ['seguimiento', 'Seguimiento en el CRM'], ['carpeta', 'Carpeta en Drive'], ['borrador', 'Borrador de correo']];
export const ETAPAS_EJECUCION = {
  listo: { nombre: 'En cola', clase: '' }, en_ejecucion: { nombre: 'En curso', clase: '' },
  error_recuperable: { nombre: 'Reintentando', clase: 'ui-estado--alerta' }, bloqueado: { nombre: 'Requiere acción', clase: 'ui-estado--alerta' },
  pendiente_aprobacion: { nombre: 'Por aprobar', clase: 'ui-estado--alerta' }, completado: { nombre: 'Completado', clase: 'ui-estado--ok' },
  cancelado: { nombre: 'Cancelado', clase: '' }
};
export const SEVERIDADES = {
  critica: { nombre: 'Crítica', clase: 'ui-estado--critico' }, alta: { nombre: 'Alta', clase: 'ui-estado--alerta' },
  media: { nombre: 'Media', clase: '' }, baja: { nombre: 'Baja', clase: '' }
};
export const ESTADOS_PROPUESTA = {
  detectado: 'Detectado', propuesto: 'Propuesto', en_prueba: 'En prueba', aprobado: 'Aprobado', activo: 'Activo', revertido: 'Revertido', descartado: 'Descartado'
};
// Acciones posibles por estado; las marcadas como superadmin las valida también el backend.
export const ACCIONES_PROPUESTA = {
  detectado: [['proponer', 'Proponer'], ['probar', 'Probar en laboratorio'], ['descartar', 'Descartar']],
  propuesto: [['probar', 'Probar en laboratorio'], ['aprobar', 'Aprobar', true], ['descartar', 'Descartar']],
  en_prueba: [['aprobar', 'Aprobar', true], ['descartar', 'Descartar']],
  aprobado: [['activar', 'Activar', true], ['revertir', 'Revertir', true]],
  activo: [['revertir', 'Revertir', true]]
};
export const MODOS_AUDITOR = { apagado: 'Apagado', sombra: 'Sombra (registra, no bloquea)', bloqueo: 'Bloqueo (lo crítico pasa a una persona)' };
export const MODOS_MEMORIA = { apagada: 'Apagada', sombra: 'Sombra (guarda, no usa)', activa: 'Activa' };
