import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { completarCorreo, validarBorradorCorreo } from '../lib/plantillasCorreo';

// Revisión y envío de un borrador preparado por el agente comercial.
// El envío lo hace el motor de correo existente; luego se registra en la ejecución.
// Solo el superadmin (CEO) envía: el agente nunca envía correos por sí mismo.
export default function AgenteBorrador({ ejecucion, perfil, onListo }) {
  const b = ejecucion?.borrador ?? {};
  const [prospecto, setProspecto] = useState(null);
  const [asunto, setAsunto] = useState(''), [mensaje, setMensaje] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [ok, setOk] = useState('');
  const puedeEnviar = perfil?.rol === 'superadmin' && ejecucion?.estado === 'pendiente_aprobacion' && b.estado === 'pendiente_aprobacion';
  useEffect(() => {
    let vivo = true;
    supabase.from('prospectos').select('id,nombre_contacto,nombre_condominio,email,direccion,comuna,unidades,telefono,cargo_contacto,empresa,tipo_servicio').eq('id', b.prospecto_id).maybeSingle()
      .then(r => { if (!vivo) return; if (r.error) setError(r.error.message); const p = r.data ?? {}; setProspecto(p);
        setAsunto(completarCorreo(b.asunto, p, perfil?.nombre || 'Equipo Coproactiva')); setMensaje(completarCorreo(b.mensaje, p, perfil?.nombre || 'Equipo Coproactiva')); });
    return () => { vivo = false; };
  }, [b.prospecto_id, b.asunto, b.mensaje, perfil?.nombre]);
  async function enviar() {
    const errores = validarBorradorCorreo(asunto, mensaje);
    if (errores.length) return setError(errores.join(' '));
    if (!window.confirm('¿Enviar la propuesta a ' + (prospecto?.email || b.destinatario) + ' con el PDF adjunto?')) return;
    setBusy(true); setError('');
    const { data, error: e } = await supabase.functions.invoke('correo-prospecto', { body: { prospecto_id: b.prospecto_id, asunto: asunto.trim(), mensaje: mensaje.trim(), plantilla_id: b.plantilla_id ?? null, adjuntos: b.adjuntos ?? [] } });
    if (e || !data?.enviado) { setBusy(false); return setError(data?.error || e?.message || 'No fue posible enviar el correo.'); }
    const r = await supabase.rpc('agente_ejecucion_accion', { p_id: ejecucion.id, p_accion: 'registrar_envio', p_detalle: { correo_id: data.id } });
    setBusy(false);
    if (r.error) return setError('El correo se envió, pero no se pudo registrar en el expediente: ' + r.error.message);
    setOk('Propuesta enviada. Seguimiento programado en 6 días.'); onListo?.();
  }
  if (!b.estado) return null;
  return <div className="agente-borrador">
    <p className="chico apagado">Para: {prospecto?.email || b.destinatario} · Adjunto: {b.adjunto_nombre || 'PDF de la propuesta'} · Versión {b.version}</p>
    {error && <p className="aviso aviso-critico" role="alert">{error}</p>}
    {ok && <p className="aviso" role="status">{ok}</p>}
    {b.estado === 'enviado' ? <p>Enviado el {new Date(b.aprobado_en).toLocaleString('es-CL')}.</p>
      : b.estado === 'obsoleto' ? <p className="apagado">Borrador reemplazado por una versión nueva.</p>
      : <>
        <label>Asunto<input value={asunto} maxLength={160} disabled={!puedeEnviar} onChange={e => setAsunto(e.target.value)} /></label>
        <label>Mensaje<textarea value={mensaje} rows={8} maxLength={6000} disabled={!puedeEnviar} onChange={e => setMensaje(e.target.value)} /></label>
        {puedeEnviar ? <div className="wa-controls"><button type="button" className="boton" disabled={busy || !prospecto} onClick={enviar}>{busy ? 'Enviando…' : 'Aprobar y enviar'}</button></div>
          : <p className="chico apagado">Pendiente de aprobación del superadmin.</p>}
      </>}
  </div>;
}
