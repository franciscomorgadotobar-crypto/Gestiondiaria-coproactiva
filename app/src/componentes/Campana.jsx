import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { supabase } from '../lib/supabase';
import { useSesion } from '../lib/sesion';
import Icono from './Icono';
import './Campana.css';

/* Campana transversal: un acceso por pantalla en Home y encabezados de módulos.
 * El panel se monta sobre document.body para no sufrir recortes por contenedores
 * ni desbordarse cuando el disparador está junto al borde de la pantalla. */
function destino(n) {
  if(n.tipo==='correo_apertura'){
    if(n.correo_origen==='proveedores') return '/proveedores/comunicaciones'+
      (n.correo_registro_id?'?destinatario='+encodeURIComponent(n.correo_registro_id):'');
    return n.prospecto_id
      ? '/pipeline?prospecto='+encodeURIComponent(n.prospecto_id)+
        (n.correo_registro_id?'&correo='+encodeURIComponent(n.correo_registro_id):'')
      : '/pipeline';
  }
  if(n.tipo==='lead_web')return n.prospecto_id
    ? '/pipeline?prospecto='+encodeURIComponent(n.prospecto_id)
    : '/pipeline?etapa=nuevo';
  if(n.tipo==='correo_prospecto_recibido')return n.prospecto_id
    ? '/pipeline?prospecto='+encodeURIComponent(n.prospecto_id)+(n.correo_registro_id?'&correo='+encodeURIComponent(n.correo_registro_id):'') : '/pipeline';
  if(n.tipo==='jarvis_resumen')return '/jarvis';
  if(n.tabla==='notificaciones_mantenimiento')return '/mantenciones';
  if(n.bitacora_id)return '/bitacora/'+encodeURIComponent(n.bitacora_id);
  return '/notificaciones';
}
function fecha(valor) {
  if(!valor)return '';
  return new Date(valor).toLocaleString('es-CL',{
    day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'
  });
}
export default function Campana({ miId }) {
  const navegar=useNavigate();
  const {perfil}=useSesion();
  const puedeWhatsApp=Boolean(perfil?.activo&&['admin','superadmin'].includes(perfil.rol));
  const [pendientesWA,setPendientesWA]=useState(null);
  const [guardando,setGuardando]=useState(false);
  const [error,setError]=useState('');
  const { pathname }=useLocation();
  const [abierta,setAbierta]=useState(false);
  const [total,setTotal]=useState(0);
  const [urgentes,setUrgentes]=useState(0);
  const [ultimas,setUltimas]=useState([]);
  const contenedor=useRef(null);
  const panelRef=useRef(null);
  const [posicion,setPosicion]=useState(null);
  // Calcular con coordenadas del viewport: nunca usar right:0 relativo
  // a la campana, pues en teléfonos el panel se sale por la izquierda.
  function ubicarPanel(){
    if(!contenedor.current)return;
    const rect=contenedor.current.getBoundingClientRect();
    const anchoViewport=document.documentElement.clientWidth || window.innerWidth;
    const altoViewport=window.visualViewport?.height || window.innerHeight;
    const margen=12;
    const ancho=Math.min(390,Math.max(0,anchoViewport-2*margen));
    const left=Math.max(margen,Math.min(rect.right-ancho,anchoViewport-ancho-margen));
    const top=Math.max(margen,Math.min(rect.bottom+8,altoViewport-140));
    setPosicion({left,top,width:ancho,maxHeight:Math.max(100,altoViewport-top-margen)});
  }


  useEffect(()=>{
    if(!miId)return;
    let vigente=true;
    async function cargar(){
      const [g,m,u,gn,mn]=await Promise.all([
        supabase.from('notificaciones').select('id',{count:'exact',head:true})
          .eq('destinatario_id',miId).eq('leida',false).not('tipo','in','(jarvis_resumen,jarvis_correo_sin_asociar)'),
        supabase.from('notificaciones_mantenimiento').select('id',{count:'exact',head:true})
          .eq('destinatario_id',miId).eq('leida',false),
        supabase.from('notificaciones').select('id',{count:'exact',head:true})
          .eq('destinatario_id',miId).eq('leida',false).eq('tipo','bitacora_urgente'),
        supabase.from('notificaciones')
          .select('id,tipo,titulo,mensaje,prospecto_id,proveedor_id,correo_origen,correo_registro_id,bitacora_id,creado_en,leida')
          .eq('destinatario_id',miId).not('tipo','in','(jarvis_resumen,jarvis_correo_sin_asociar)').order('creado_en',{ascending:false}).limit(5),
        supabase.from('notificaciones_mantenimiento')
          .select('id,tipo,titulo,mensaje,actividad_id,creado_en,leida')
          .eq('destinatario_id',miId).order('creado_en',{ascending:false}).limit(5)
      ]);
      if(!vigente)return;
      setTotal((g.count||0)+(m.count||0));
      setUrgentes(u.count||0);
      const comunes=(gn.data||[]).filter(n=>!['jarvis_resumen','jarvis_correo_sin_asociar'].includes(n.tipo)).map(n=>({...n,tabla:'notificaciones'}));
      const mantenimiento=(mn.data||[]).map(n=>({...n,tabla:'notificaciones_mantenimiento'}));
      setUltimas([...comunes,...mantenimiento]
        .sort((a,b)=>String(b.creado_en).localeCompare(String(a.creado_en))).slice(0,5));
    }
    cargar();
    const intervalo=window.setInterval(cargar,60000);
    const escuchar=()=>cargar();
    window.addEventListener('coproactiva:notificaciones-cambio',escuchar);
    return ()=>{
      vigente=false;window.clearInterval(intervalo);
      window.removeEventListener('coproactiva:notificaciones-cambio',escuchar);
    };
  },[miId]);

  useEffect(()=>{
    if(!puedeWhatsApp||!miId){setPendientesWA(null);return;}
    let vigente=true;
    async function cargarWA(){
      const {count,error}=await supabase.from('whatsapp_conversations').select('id',{count:'exact',head:true}).eq('estado','derivada');
      if(vigente)setPendientesWA(error?null:count??0);
    }
    cargarWA();
    const timer=window.setInterval(cargarWA,10000);
    window.addEventListener('coproactiva:whatsapp-cambio',cargarWA);
    return ()=>{vigente=false;window.clearInterval(timer);window.removeEventListener('coproactiva:whatsapp-cambio',cargarWA);};
  },[miId,puedeWhatsApp,pathname]);

  useEffect(()=>{
    if(!abierta)return;
    ubicarPanel();
    const actualizar=()=>ubicarPanel();
    const cerrar=e=>{
      if(e.type==='keydown'){
        if(e.key!=='Escape')return;
        e.preventDefault();
        setAbierta(false);
        contenedor.current?.querySelector('button')?.focus();
        return;
      }
      if(contenedor.current?.contains(e.target)||panelRef.current?.contains(e.target))return;
      setAbierta(false);
    };
    window.addEventListener('resize',actualizar);
    window.addEventListener('scroll',actualizar,true);
    window.visualViewport?.addEventListener('resize',actualizar);
    document.addEventListener('pointerdown',cerrar);
    document.addEventListener('keydown',cerrar);
    return ()=>{
      window.removeEventListener('resize',actualizar);
      window.removeEventListener('scroll',actualizar,true);
      window.visualViewport?.removeEventListener('resize',actualizar);
      document.removeEventListener('pointerdown',cerrar);
      document.removeEventListener('keydown',cerrar);
    };
  },[abierta]);
  // La campana no permanece abierta al saltar de un módulo a otro.
  useEffect(()=>{setAbierta(false);},[pathname]);

  async function marcarLeidas(n=null){
    if(!miId||guardando)return false;
    setGuardando(true);setError('');
    try {
      const tablas=n?[n.tabla]:['notificaciones','notificaciones_mantenimiento'];
      const resultados=await Promise.all(tablas.map(tabla=>{
        let consulta=supabase.from(tabla).update({leida:true,leida_en:new Date().toISOString()})
          .eq('destinatario_id',miId).eq('leida',false);
        if(tabla==='notificaciones')consulta=consulta.not('tipo','in','(jarvis_resumen,jarvis_correo_sin_asociar)');
        return n?consulta.eq('id',n.id):consulta;
      }));
      const fallo=resultados.find(r=>r.error);
      if(fallo)setError('No se pudieron marcar todas las notificaciones. Intenta nuevamente.');
      window.dispatchEvent(new CustomEvent('coproactiva:notificaciones-cambio'));
      return !fallo;
    } catch {
      setError('No se pudo guardar la lectura. Intenta nuevamente.');
      return false;
    } finally {setGuardando(false);}
  }

  async function abrirNotificacion(n){
    if(!n.leida&&!(await marcarLeidas(n)))return;
    setAbierta(false);
    navegar(destino(n));
  }

  return <div className="campana-accesos"><div className="campana-contenedor" ref={contenedor}>
    <button type="button"
      className={'campana'+(total===0?' sin-pendientes':'')}
      onClick={()=>{if(!abierta)ubicarPanel();setAbierta(a=>!a);}}
      aria-expanded={abierta}
      aria-haspopup="true"
      aria-label={total===0?'Ver notificaciones':total+' notificaciones sin leer'}
      title="Notificaciones"><Icono nombre="campana" size={20}/>
      {total>0&&<span className={'globo'+(urgentes>0?' critico':'')}>
        {total>99?'99+':total}
      </span>}
    </button>
    {abierta&&createPortal(<section ref={panelRef} className="campana-panel"
      role="dialog" aria-modal="false" aria-label="Notificaciones recientes"
      style={posicion || {left:12,top:75,width:'calc(100vw - 24px)'}}>
      <div className="campana-panel-encabezado">
        <strong>Notificaciones</strong>
        <button type="button" onClick={()=>{setAbierta(false);navegar('/notificaciones');}}>
          Ver todas
        </button>
      </div>
      <div className="campana-acciones"><button type="button" disabled={!total||guardando} onClick={()=>marcarLeidas()}>✓ Marcar todas como leídas</button></div>
      {error&&<p role="alert" className="campana-error">{error}</p>}
      <div className="campana-panel-lista">
        {!ultimas.length&&<p className="campana-vacio">Sin notificaciones recientes.</p>}
        {ultimas.map(n=><div key={n.tabla+n.id} className="campana-fila"><button type="button"
            className={'campana-entrada'+(!n.leida?' nueva':'')}
            onClick={()=>abrirNotificacion(n)}>
          <span className={'campana-simbolo'+(n.tipo==='correo_apertura'?' correo':'')}>
            {n.tabla==='notificaciones_mantenimiento'?<Icono nombre="reloj" size={18}/>:<span className={'indicador-estado'+(n.tipo==='correo_apertura'?' activo':'')} aria-hidden="true"/>}
          </span>
          <span className="campana-entrada-texto">
            <strong>{n.titulo||'Notificación'}</strong>
            <span>{n.mensaje||''}</span>
            <small>{fecha(n.creado_en)}</small>
          </span>
        </button>
        {!n.leida&&<button type="button" className="campana-marcar" disabled={guardando} aria-label={'Marcar como leída: '+n.titulo} title="Marcar como leída" onClick={()=>marcarLeidas(n)}>✓</button>}
        </div>)}
      </div>
    </section>,document.body)}
  </div>
  {puedeWhatsApp&&<div className="campana-contenedor campana-wa-contenedor">
    <button type="button" className="campana campana-wa" title="WhatsApp · conversaciones pendientes" aria-label={pendientesWA===null?'Abrir WhatsApp':pendientesWA+' conversaciones pendientes de WhatsApp'} onClick={()=>{setAbierta(false);navegar('/whatsapp?estado=derivada');}}>
      <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20.8 11.7a8.8 8.8 0 0 1-13 7.8L3 21l1.5-4.7A8.8 8.8 0 1 1 20.8 11.7Z"/><path d="M9 7.5c-.7-.5-1.5.2-1.5 1.3 0 2.7 4 6.7 6.7 6.7 1.1 0 1.9-.8 1.3-1.5l-1.7-1.2-.9.8a8.3 8.3 0 0 1-3-3l.8-.9Z"/></svg>
      {pendientesWA>0&&<span className="globo wa-globo">{pendientesWA>99?'99+':pendientesWA}</span>}
    </button>
  </div>}
  </div>;
}
