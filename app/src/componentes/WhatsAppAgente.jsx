import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import AgenteBorrador from './AgenteBorrador';
import { ETAPAS_EJECUCION, MODOS_AGENTE, PASOS_AGENTE, SEVERIDADES } from '../lib/agenteVista';

// Agente dentro de una conversación: modo, expediente comercial e incidentes del auditor.
export default function WhatsAppAgente({ conversacion, perfil }) {
  const ids = (conversacion?.atenciones ?? [{ id: conversacion?.id }]).map(a => a.id).filter(Boolean);
  const clave = ids.join(',');
  const [modo, setModo] = useState(null), [ejecuciones, setEjecuciones] = useState([]), [incidentes, setIncidentes] = useState([]);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const cargar = useCallback(async () => {
    if (!clave) return;
    const lista = clave.split(',');
    const [c, e, i] = await Promise.all([
      supabase.from('whatsapp_conversations').select('agente_modo').eq('id', conversacion.id).maybeSingle(),
      supabase.from('agente_ejecuciones').select('id,estado,pasos,bloqueo,borrador,intentos,creado_en,actualizado_en,conversation_id').in('conversation_id', lista).order('creado_en', { ascending: false }).limit(5),
      supabase.from('agente_incidentes').select('id,categoria,severidad,detalle,bloqueado,estado,creado_en').in('conversation_id', lista).order('creado_en', { ascending: false }).limit(10)
    ]);
    const err = c.error || e.error || i.error; if (err) setError(err.message);
    setModo(c.data?.agente_modo ?? null); setEjecuciones(e.data ?? []); setIncidentes(i.data ?? []);
  }, [clave, conversacion?.id]);
  useEffect(() => { cargar(); }, [cargar]);
  async function cambiarModo(valor) {
    setBusy(true); setError('');
    const r = await supabase.rpc('whatsapp_agente_modo', { p_conv: conversacion.id, p_modo: valor });
    setBusy(false); if (r.error) setError(r.error.message); else cargar();
  }
  async function accion(id, nombre) {
    if (nombre === 'cancelar' && !window.confirm('¿Cancelar esta automatización? Se conserva el expediente.')) return;
    setBusy(true); setError('');
    const r = await supabase.rpc('agente_ejecucion_accion', { p_id: id, p_accion: nombre, p_detalle: {} });
    setBusy(false); if (r.error) setError(r.error.message); else cargar();
  }
  return <details className="wa-box agente-chat"><summary>Agente y expediente</summary>
    {error && <p className="aviso aviso-critico" role="alert">{error}</p>}
    <label>Modo del agente en esta conversación
      <select value={modo ?? 'heredar'} disabled={busy} onChange={e => cambiarModo(e.target.value)}>
        <option value="heredar">Según configuración general</option>
        {Object.entries(MODOS_AGENTE).map(([k, v]) => <option key={k} value={k}>{v.nombre}</option>)}
      </select>
    </label>
    <p className="chico apagado">{MODOS_AGENTE[modo]?.ayuda ?? 'Usa el modo definido en el Centro de Inteligencia.'}</p>
    <h3 className="modulo-seccion-titulo">Expediente comercial</h3>
    {!ejecuciones.length ? <p className="chico apagado">Sin automatizaciones para esta conversación.</p> : ejecuciones.map(x => <div key={x.id} className="agente-expediente">
      <p><span className={'ui-estado ' + (ETAPAS_EJECUCION[x.estado]?.clase ?? '')}>{ETAPAS_EJECUCION[x.estado]?.nombre ?? x.estado}</span> <span className="chico apagado">{new Date(x.actualizado_en).toLocaleString('es-CL')}</span></p>
      <ol className="agente-pasos">{PASOS_AGENTE.map(([k, nombre]) => <li key={k} className={x.pasos?.[k]?.estado === 'ok' ? 'hecho' : ['error', 'bloqueado'].includes(x.pasos?.[k]?.estado) ? 'error' : ''}>{nombre}{{ ok: ' · listo', error: ' · con error', bloqueado: ' · requiere acción' }[x.pasos?.[k]?.estado] ?? ''}</li>)}</ol>
      {x.bloqueo && <p className="chico">{x.bloqueo}</p>}
      {x.borrador && <AgenteBorrador ejecucion={x} perfil={perfil} onListo={cargar} />}
      {!['completado', 'cancelado'].includes(x.estado) && <div className="wa-controls">
        {x.estado !== 'en_ejecucion' && <button type="button" className="boton boton-texto" disabled={busy} onClick={() => accion(x.id, 'reintentar')}>Reintentar ahora</button>}
        <button type="button" className="boton boton-texto" disabled={busy} onClick={() => accion(x.id, 'cancelar')}>Cancelar automatización</button>
      </div>}
    </div>)}
    <h3 className="modulo-seccion-titulo">Revisión automática</h3>
    {!incidentes.length ? <p className="chico apagado">Sin observaciones del auditor.</p> : <ul className="agente-incidentes">{incidentes.map(x => <li key={x.id}><span className={'ui-estado ' + (SEVERIDADES[x.severidad]?.clase ?? '')}>{SEVERIDADES[x.severidad]?.nombre}</span> {x.detalle}{x.bloqueado ? ' · respuesta bloqueada' : ''} <span className="chico apagado">{new Date(x.creado_en).toLocaleString('es-CL')}</span></li>)}</ul>}
  </details>;
}
