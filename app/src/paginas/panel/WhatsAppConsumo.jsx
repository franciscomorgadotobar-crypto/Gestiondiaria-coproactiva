import {useCallback,useEffect,useState} from 'react';
import {supabase} from '../../lib/supabase';
import {calcularConsumoWA,CUPO_SERVICIO,TARIFA_CLP} from '../../lib/whatsappConsumo';
import './WhatsAppConsumo.css';
const n=x=>Number(x).toLocaleString('es-CL');
const clp=x=>'$'+Math.round(x).toLocaleString('es-CL');
const mesActual=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Santiago',year:'numeric',month:'2-digit'}).format(new Date()).replace(/^(\d{2})\/(\d{4})$/,'$2-$1');
export default function WhatsAppConsumo({usuarioId}){
 const [mes,setMes]=useState(mesActual),[datos,setDatos]=useState(null),[error,setError]=useState(''),[cargando,setCargando]=useState(true);
 const clave='coproactiva:wa-presupuesto:'+usuarioId;
 const [presupuesto,setPresupuesto]=useState(()=>{try{return localStorage.getItem(clave)||'';}catch{return '';}});
 const [guardado,setGuardado]=useState(presupuesto);
 const cargar=useCallback(async()=>{
  setCargando(true);setError('');setDatos(null);
  try{const r=await supabase.rpc('whatsapp_consumo_mensual',{p_mes:mes+'-01'});
   if(r.error||!r.data||r.data.mes!==mes+'-01')throw Error(r.error?.message||'Respuesta incompleta');
   setDatos(r.data);
  }catch{setError('No fue posible consultar el consumo. Vuelve a actualizar.');}finally{setCargando(false);}
 },[mes]);
 useEffect(()=>{cargar();},[cargar]);
 const d=datos?.mes===mes+'-01'?datos:null,c=d?calcularConsumoWA(d):null;
 const filas=d?[
 ['Mensajes recibidos',d.recibidos],['Bot · entregados por API',d.bot_entregados],
 ['Administración · entregados por API',d.administracion_entregados],['Desde el teléfono · registrados',d.telefono],
 ['API · pendientes o sin confirmación',d.api_sin_confirmar],['API · fallidos o cancelados',d.api_fallidos],
 ['API · sin categoría reconocida',d.api_no_clasificados],['API · otros mercados',d.otros_mercados]]:[];
 function guardar(e){e.preventDefault();if(presupuesto!==''&&(!Number.isSafeInteger(Number(presupuesto))||Number(presupuesto)<0))return;try{localStorage.setItem(clave,presupuesto);setGuardado(presupuesto);}catch{setError('No se pudo guardar la preferencia local.');}}
 return <section className="tarjeta wa-consumo" aria-label="Consumo mensual de WhatsApp">
  <div className="wa-consumo-cabecera"><div><h2>Consumo mensual</h2><p className="chico apagado">Mensajería de servicio · estimación interna</p></div><button type="button" className="boton boton-secundario" disabled={cargando} onClick={cargar}>Actualizar</button></div>
  <label className="campo">Mes de consumo<input type="month" min="2026-10" max={mesActual()} value={mes} disabled={cargando} onChange={e=>{if(e.target.value)setMes(e.target.value);}}/></label>
  {error&&<p role="alert" className="aviso aviso-critico">{error}</p>}
  {cargando&&<p role="status">Consultando registros…</p>}
  {c&&<><div className="wa-consumo-cupo"><span>Mensajes de servicio entregados</span><strong data-testid="consumo-usados">{n(c.usados)} / {n(CUPO_SERVICIO)}</strong><span>{n(Math.round(c.porcentaje*10)/10)}% del cupo estimado</span><progress value={Math.min(c.usados,CUPO_SERVICIO)} max={CUPO_SERVICIO} aria-label="Cupo mensual utilizado"/></div>
    <div className="wa-consumo-kpis"><div><small>Disponibles estimados</small><strong>{n(c.disponibles)}</strong></div><div><small>Costo estimado CLP</small><strong>{c.costo===null?'Por verificar':clp(c.costo)}</strong></div></div>
    {c.alerta>0&&<p className="aviso" role="status">Alerta de consumo: {c.alerta}% del cupo alcanzado. {c.alerta===100?'Se pueden generar cobros por mensajes adicionales.':'Revisa el uso antes de superar el cupo.'}</p>}
    {guardado!==''&&c.costo!==null&&c.costo>Number(guardado)&&<p className="aviso aviso-critico">El costo estimado supera tu presupuesto de referencia.</p>}
    <dl className="wa-consumo-detalle">{filas.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{n(v)}</dd></div>)}</dl>
    <p className="chico apagado">Actualizado: {new Date(d.actualizado_en).toLocaleString('es-CL',{timeZone:'America/Santiago'})}. Período según creación del mensaje en Santiago; no es el ciclo de facturación confirmado por Meta.</p>
  </>}
  <form className="wa-consumo-presupuesto" onSubmit={guardar}><label className="campo">Presupuesto mensual de referencia (CLP)<input type="number" min="0" step="1" placeholder="Sin presupuesto definido" value={presupuesto} onChange={e=>setPresupuesto(e.target.value)}/></label><button className="boton boton-secundario" type="submit">Guardar referencia</button></form>
  <p className="chico apagado">La referencia se guarda solo en este dispositivo y no bloquea envíos. Alertas visibles al consultar el panel; no son notificaciones push.</p>
  <details><summary>Cómo se estima el consumo</summary><p>Desde el 1 de octubre de 2026: 1.000 mensajes de servicio gratuitos por número al mes y tarifa de referencia Chile de {n(TARIFA_CLP)} CLP por mensaje adicional, sin impuestos. Se cuentan entregados o leídos del bot y de administración desde la API, no mensajes entrantes ni ecos del teléfono. No se dispone de la categoría de facturación ni de exenciones promocionales de Meta; los registros pueden diferir de la factura, por zona horaria, fecha de entrega, números o uso externo.</p><a href="https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/" target="_blank" rel="noreferrer">Tarifas y condiciones de Meta</a></details>
  <a href="https://business.facebook.com/latest/billing_hub/" target="_blank" rel="noreferrer">Consultar facturación real en Meta</a>
 </section>;
}
