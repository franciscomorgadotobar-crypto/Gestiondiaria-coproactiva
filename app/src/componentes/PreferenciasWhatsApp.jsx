import {useEffect,useState} from 'react';
import {activarPush,cambiarPush,desactivarPush,estadoPush,preferenciasLocales,probarPush,pushCompatible} from '../lib/whatsappPush';
const CAMPOS=[['mensajes','Todos los mensajes nuevos'],['archivos','Fotografías, documentos, audio y video'],['atencion','Solicitudes de atención humana'],['badge','Indicador en el ícono (si el dispositivo lo admite)'],['silencio','Recibir avisos sin sonido ni vibración']];
export default function PreferenciasWhatsApp({usuarioId}){
 const [preferencias,setPreferencias]=useState(()=>preferenciasLocales(usuarioId));
 const [activo,setActivo]=useState(false),[busy,setBusy]=useState(false),[aviso,setAviso]=useState(''),[error,setError]=useState('');
 const compatible=pushCompatible();
 useEffect(()=>{if(!compatible)return;let vivo=true;estadoPush(usuarioId).then(r=>{if(vivo){setActivo(r.activo);setPreferencias(r.preferencias);}}).catch(()=>{});return()=>{vivo=false;};},[usuarioId,compatible]);
 async function ejecutar(fn){setBusy(true);setError('');setAviso('');try{await fn();}catch(e){setError(e.message);}finally{setBusy(false);}}
 return <section className="tarjeta mi-cuenta-seccion" id="alertas-whatsapp">
  <h2>Notificaciones de WhatsApp</h2>
  <p className="chico apagado">Recibe avisos aunque la PWA esté cerrada. Se configuran por dispositivo. No mostramos nombres ni mensajes en la pantalla bloqueada.</p>
  <p role="status" className="chico">{activo?'Alertas activadas en este dispositivo':'Alertas desactivadas en este dispositivo'}</p>
  {!compatible&&<p className="aviso">Abre la aplicación en un navegador compatible con Web Push. En iPhone, añádela primero a la pantalla de inicio.</p>}
  <div className="mi-cuenta-form-grid">{CAMPOS.map(([k,t])=><label className="mi-cuenta-firma-check" key={k}><input type="checkbox" checked={preferencias[k]} disabled={busy} onChange={e=>{const p={...preferencias,[k]:e.target.checked};ejecutar(async()=>{await cambiarPush(usuarioId,p,activo);setPreferencias(p);});}}/>{t}</label>)}</div>
  <p className="micro apagado">Si seleccionas todos los mensajes, se incluyen también los archivos y las solicitudes de atención. El sonido y el indicador dependen del sistema operativo.</p>
  <div className="fila" style={{flexWrap:'wrap',gap:8}}>
   <button type="button" className="boton" disabled={!compatible||busy} onClick={()=>ejecutar(async()=>{if(activo){await desactivarPush();setActivo(false);setAviso('Alertas desactivadas.');}else{await activarPush(usuarioId,preferencias);setActivo(true);setAviso('Alertas activadas. Usa Enviar prueba para comprobarlas.');}})}>{activo?'Desactivar alertas':'Activar alertas en este dispositivo'}</button>
   {activo&&<button type="button" className="boton boton-secundario" disabled={busy} onClick={()=>ejecutar(async()=>{await probarPush();setAviso('Aviso de prueba enviado al servicio push. Comprueba las notificaciones del teléfono.');})}>Enviar prueba</button>}
  </div>
  {error&&<p className="aviso aviso-critico" role="alert">{error}</p>}
  {aviso&&<p className="aviso aviso-ok" role="status">{aviso}</p>}
 </section>;
}
