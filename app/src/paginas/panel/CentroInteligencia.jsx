import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import AgenteBorrador from '../../componentes/AgenteBorrador';
import { ACCIONES_PROPUESTA, ESTADOS_PROPUESTA, ETAPAS_EJECUCION, MODOS_AGENTE, MODOS_AUDITOR, MODOS_MEMORIA, SEVERIDADES } from '../../lib/agenteVista';
import './CentroInteligencia.css';

const SECCIONES = [['resumen', 'Resumen'], ['aprobaciones', 'Aprobaciones'], ['aprendizaje', 'Aprendizaje'], ['automatizaciones', 'Automatizaciones'], ['pruebas', 'Pruebas e informes'], ['control', 'Control']];
const fecha = v => v ? new Date(v).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' }) : '';

// Centro de Inteligencia: estado del agente, aprobaciones, aprendizaje y control.
// Todo lo que cambia comportamiento pasa por funciones del backend que validan permisos.
export default function CentroInteligencia({ perfil }) {
  const [seccion, setSeccion] = useState('resumen');
  const [resumen, setResumen] = useState(null), [borradores, setBorradores] = useState([]), [propuestas, setPropuestas] = useState([]);
  const [incidentes, setIncidentes] = useState([]), [automatizaciones, setAutomatizaciones] = useState([]), [ejecuciones, setEjecuciones] = useState([]), [informes, setInformes] = useState([]);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [aviso, setAviso] = useState('');
  const superadmin = perfil?.rol === 'superadmin';
  const cargar = useCallback(async () => {
    setError('');
    const [r, b, p, i, a, e, inf] = await Promise.all([
      supabase.rpc('agente_resumen'),
      supabase.from('agente_ejecuciones').select('id,estado,borrador,conversation_id,prospecto_id,actualizado_en').eq('estado', 'pendiente_aprobacion').order('actualizado_en', { ascending: false }).limit(20),
      supabase.from('agente_propuestas_mejora').select('*').order('actualizado_en', { ascending: false }).limit(30),
      supabase.from('agente_incidentes').select('id,categoria,severidad,detalle,bloqueado,estado,origen,conversation_id,creado_en').eq('estado', 'abierto').order('creado_en', { ascending: false }).limit(30),
      supabase.from('agente_automatizaciones').select('*').order('codigo'),
      supabase.from('agente_ejecuciones').select('id,estado,bloqueo,conversation_id,actualizado_en,intentos').in('estado', ['bloqueado', 'error_recuperable', 'listo', 'en_ejecucion']).order('actualizado_en', { ascending: false }).limit(20),
      supabase.from('agente_informes').select('*').order('desde', { ascending: false }).limit(14)
    ]);
    const err = [r, b, p, i, a, e, inf].find(x => x.error)?.error; if (err) setError(err.message);
    setResumen(r.data ?? null); setBorradores(b.data ?? []); setPropuestas(p.data ?? []); setIncidentes(i.data ?? []);
    setAutomatizaciones(a.data ?? []); setEjecuciones(e.data ?? []); setInformes(inf.data ?? []);
  }, []);
  useEffect(() => { cargar(); }, [cargar]);
  async function ejecutar(fn, args, confirmar, ok) {
    if (confirmar && !window.confirm(confirmar)) return;
    setBusy(true); setError(''); setAviso('');
    const r = await supabase.rpc(fn, args);
    setBusy(false);
    if (r.error) return setError(r.error.message);
    if (ok) setAviso(ok);
    cargar();
  }
  const cfg = resumen?.config ?? {};
  const kpis = resumen ? [
    ['Conversaciones (7 días)', resumen.conversaciones], ['Mensajes recibidos', resumen.mensajes_entrantes],
    ['Derivaciones a persona', resumen.derivaciones], ['Incidentes críticos', resumen.incidentes_criticos],
    ['Borradores por aprobar', resumen.borradores_pendientes], ['Automatizaciones bloqueadas', resumen.ejecuciones_bloqueadas],
    ['Propuestas de mejora', resumen.propuestas_abiertas], ['Consultas de IA', resumen.ia_solicitudes + ' / ' + (resumen.ia_limite_diario * 7)]
  ] : [];
  return <div className="ci-centro">
    <nav className="ui-pestanas ci-secciones" aria-label="Centro de Inteligencia">
      {SECCIONES.filter(([k]) => k !== 'control' || superadmin).map(([k, nombre]) => <button type="button" key={k} aria-pressed={seccion === k} className={seccion === k ? 'active' : ''} onClick={() => setSeccion(k)}>{nombre}{k === 'aprobaciones' && borradores.length ? ' (' + borradores.length + ')' : ''}</button>)}
    </nav>
    {error && <p className="aviso aviso-critico" role="alert">{error}</p>}
    {aviso && <p className="aviso" role="status">{aviso}</p>}

    {seccion === 'resumen' && <section aria-label="Resumen">
      <div className="ci-kpis">{kpis.map(([t, v]) => <div key={t} className="tarjeta ci-kpi"><span className="chico apagado">{t}</span><strong>{v ?? 'Sin datos'}</strong></div>)}</div>
      <div className="tarjeta wa-box"><h2 className="modulo-seccion-titulo">Estado del agente</h2>
        <p>Modo general: <strong>{MODOS_AGENTE[cfg.agente_modo]?.nombre ?? 'Sin datos'}</strong> · Memoria: <strong>{MODOS_MEMORIA[cfg.memoria_modo] ?? 'Sin datos'}</strong> · Auditor: <strong>{MODOS_AUDITOR[cfg.auditor_modo] ?? 'Sin datos'}</strong></p>
        <p className="chico apagado">El agente no envía correos ni compromete montos. Las propuestas comerciales quedan como borrador hasta que el superadmin las aprueba.</p>
      </div>
      <div className="tarjeta wa-box"><h2 className="modulo-seccion-titulo">Observaciones abiertas</h2>
        {!incidentes.length ? <p className="chico apagado">Sin observaciones abiertas.</p> : <ul className="agente-incidentes">{incidentes.map(x => <li key={x.id}>
          <span className={'ui-estado ' + (SEVERIDADES[x.severidad]?.clase ?? '')}>{SEVERIDADES[x.severidad]?.nombre}</span> {x.detalle}{x.bloqueado ? ' · bloqueada' : ''} <span className="chico apagado">{fecha(x.creado_en)}</span>
          <span className="ci-acciones-linea">{x.conversation_id && <Link to={'/whatsapp?conversacion=' + x.conversation_id}>Ver conversación</Link>}
            <button type="button" className="boton boton-texto" disabled={busy} onClick={() => ejecutar('agente_incidente_revisar', { p_id: x.id, p_estado: 'revisado' })}>Revisado</button>
            <button type="button" className="boton boton-texto" disabled={busy} onClick={() => ejecutar('agente_incidente_revisar', { p_id: x.id, p_estado: 'descartado' })}>Descartar</button></span>
        </li>)}</ul>}
      </div>
    </section>}

    {seccion === 'aprobaciones' && <section aria-label="Aprobaciones">
      {!borradores.length ? <p className="tarjeta wa-box apagado">No hay propuestas esperando aprobación.</p> : borradores.map(x => <div key={x.id} className="tarjeta wa-box">
        <h2 className="modulo-seccion-titulo">{x.borrador?.asunto?.replace(/{{\s*\w+\s*}}/g, '').trim() || 'Propuesta de administración'}</h2>
        <AgenteBorrador ejecucion={x} perfil={perfil} onListo={cargar} />
        {x.conversation_id && <Link to={'/whatsapp?conversacion=' + x.conversation_id}>Ver conversación</Link>}
      </div>)}
    </section>}

    {seccion === 'aprendizaje' && <section aria-label="Aprendizaje">
      <p className="chico apagado">El entrenador agrupa observaciones repetidas y propone mejoras. Nada se activa sin aprobación; los cambios de código, seguridad o permisos se publican solo con una revisión de código.</p>
      {!propuestas.length ? <p className="tarjeta wa-box apagado">Aún no hay propuestas.</p> : propuestas.map(x => <div key={x.id} className="tarjeta wa-box">
        <p><span className="ui-estado">{ESTADOS_PROPUESTA[x.estado]}</span> <strong>{x.titulo}</strong></p>
        <p className="chico">{x.descripcion}</p>
        <p className="chico apagado">{x.evidencia?.casos ?? 0} casos · {x.evidencia?.conversaciones ?? 0} conversaciones · actualizado {fecha(x.actualizado_en)}</p>
        <div className="wa-controls">{(ACCIONES_PROPUESTA[x.estado] ?? []).filter(([, , soloSuper]) => !soloSuper || superadmin).map(([accion, nombre]) =>
          <button type="button" key={accion} className={accion === 'aprobar' || accion === 'activar' ? 'boton' : 'boton boton-texto'} disabled={busy}
            onClick={() => ejecutar('agente_propuesta_accion', { p_id: x.id, p_accion: accion, p_nota: null }, accion === 'activar' || accion === 'revertir' ? '¿Confirmas ' + nombre.toLowerCase() + ' esta mejora?' : null)}>{nombre}</button>)}</div>
      </div>)}
    </section>}

    {seccion === 'automatizaciones' && <section aria-label="Automatizaciones">
      {automatizaciones.map(a => <div key={a.codigo} className="tarjeta wa-box">
        <p><span className={'ui-estado ' + (a.activa ? 'ui-estado--ok' : '')}>{a.activa ? 'Activa' : 'Pausada'}</span> <strong>{a.nombre || a.codigo}</strong></p>
        <p className="chico apagado">{a.descripcion || 'Cotización por WhatsApp → propuesta → seguimiento en el CRM → carpeta en Drive → borrador de correo para aprobación.'} Versión {a.version}.</p>
        {superadmin && <div className="wa-controls"><button type="button" className="boton boton-texto" disabled={busy} onClick={() => ejecutar('agente_automatizacion_configurar', { p_codigo: a.codigo, p_activa: !a.activa }, a.activa ? '¿Pausar esta automatización? Las ejecuciones en curso esperan.' : null)}>{a.activa ? 'Pausar' : 'Activar'}</button></div>}
      </div>)}
      <div className="tarjeta wa-box"><h2 className="modulo-seccion-titulo">Ejecuciones en curso</h2>
        {!ejecuciones.length ? <p className="chico apagado">Sin ejecuciones pendientes.</p> : <ul className="agente-incidentes">{ejecuciones.map(x => <li key={x.id}>
          <span className={'ui-estado ' + (ETAPAS_EJECUCION[x.estado]?.clase ?? '')}>{ETAPAS_EJECUCION[x.estado]?.nombre}</span> {x.bloqueo || ''} <span className="chico apagado">{fecha(x.actualizado_en)}</span>
          <span className="ci-acciones-linea">{x.conversation_id && <Link to={'/whatsapp?conversacion=' + x.conversation_id}>Ver</Link>}
            {x.estado !== 'en_ejecucion' && <button type="button" className="boton boton-texto" disabled={busy} onClick={() => ejecutar('agente_ejecucion_accion', { p_id: x.id, p_accion: 'reintentar', p_detalle: {} })}>Reintentar</button>}</span>
        </li>)}</ul>}
      </div>
    </section>}

    {seccion === 'pruebas' && <section aria-label="Pruebas e informes">
      <div className="tarjeta wa-box"><h2 className="modulo-seccion-titulo">Laboratorio de conversaciones</h2>
        <p className="chico">Más de 300 conversaciones sintéticas (cotización, correcciones, reclamos por repetición, riesgos, proveedores, postulaciones, memoria y mensajes agrupados) se ejecutan contra el motor y el auditor en cada cambio y todas las noches. Un conjunto reservado no se usa para ajustar reglas, solo para medir regresiones.</p>
      </div>
      <div className="tarjeta wa-box"><h2 className="modulo-seccion-titulo">Informes</h2>
        {!informes.length ? <p className="chico apagado">El primer informe diario se genera a las 8:10.</p> : <div className="ui-tabla-scroll"><table className="wa-table"><thead><tr><th>Periodo</th><th>Conversaciones</th><th>Derivaciones</th><th>Críticos</th><th>Fallidos</th><th>IA</th></tr></thead>
          <tbody>{informes.map(x => <tr key={x.id}><td>{x.tipo === 'semanal' ? 'Semana al ' : ''}{new Date(x.hasta).toLocaleDateString('es-CL')}</td><td>{x.metricas.conversaciones}</td><td>{x.metricas.derivaciones}</td><td>{x.metricas.incidentes_criticos}</td><td>{x.metricas.envios_fallidos}</td><td>{x.metricas.ia_solicitudes}</td></tr>)}</tbody></table></div>}
      </div>
    </section>}

    {seccion === 'control' && superadmin && <section aria-label="Control">
      <div className="tarjeta wa-box">
        <label>Modo general del agente<select value={cfg.agente_modo ?? ''} disabled={busy} onChange={e => ejecutar('whatsapp_agente_modo_global', { p_modo: e.target.value }, e.target.value === 'autonomo' ? null : '¿Cambiar el modo general? Afecta a todas las conversaciones sin modo propio.', 'Modo actualizado.')}>
          {Object.entries(MODOS_AGENTE).filter(([k]) => k !== 'copiloto').map(([k, v]) => <option key={k} value={k}>{v.nombre}</option>)}</select></label>
        <p className="chico apagado">{MODOS_AGENTE[cfg.agente_modo]?.ayuda}</p>
        <label>Memoria por contacto<select value={cfg.memoria_modo ?? ''} disabled={busy} onChange={e => ejecutar('agente_memoria_modo', { p_modo: e.target.value }, null, 'Memoria actualizada.')}>
          {Object.entries(MODOS_MEMORIA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Auditor automático<select value={cfg.auditor_modo ?? ''} disabled={busy} onChange={e => ejecutar('agente_auditor_modo', { p_modo: e.target.value }, null, 'Auditor actualizado.')}>
          {Object.entries(MODOS_AUDITOR).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <div className="wa-controls"><button type="button" className="boton boton-texto" disabled={busy || cfg.agente_modo === 'suspendido'} onClick={() => ejecutar('whatsapp_agente_modo_global', { p_modo: 'suspendido' }, '¿Suspender el agente en todas las conversaciones? Nadie recibirá respuestas automáticas hasta reactivarlo.', 'Agente suspendido.')}>Suspender el agente ahora</button></div>
      </div>
    </section>}
  </div>;
}
