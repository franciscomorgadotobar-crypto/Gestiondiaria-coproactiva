import {supabase} from './supabase';
export const PREFERENCIAS_WA={mensajes:true,archivos:true,atencion:true,badge:true,silencio:false};
export const EVENTO_WA='coproactiva:whatsapp-cambio';
const OWNER='coproactiva:push-wa:usuario';
const PREF='coproactiva:push-wa:preferencias:';
export function preferenciasLocales(id){try{return {...PREFERENCIAS_WA,...JSON.parse(localStorage.getItem(PREF+id)||'{}')};}catch{return {...PREFERENCIAS_WA};}}
export function guardarPreferenciasLocales(id,p){try{localStorage.setItem(PREF+id,JSON.stringify(p));}catch{}window.dispatchEvent(new Event(EVENTO_WA));}
export function pushCompatible(){return typeof window!=='undefined'&&window.isSecureContext&&'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;}
export async function registroPush(){
 if(!pushCompatible())throw Error('Este navegador no admite notificaciones push.');
 const r=await navigator.serviceWorker.getRegistration();
 if(!r?.active)throw Error('Actualiza o vuelve a abrir la PWA para activar las notificaciones.');
 return r;
}
export async function llamadaPush(action,datos={}){
 const {data,error}=await supabase.functions.invoke('whatsapp-push',{body:{action,...datos}});
 if(error||!data?.ok)throw Error('No se pudo completar la operación. Revisa tu conexión e inténtalo nuevamente.');
 return data;
}
function bytesClave(s){const b=atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4));return Uint8Array.from(b,x=>x.charCodeAt(0));}
export async function estadoPush(id){
 const reg=await registroPush(),s=await reg.pushManager.getSubscription();
 if(!s)return {activo:false,preferencias:preferenciasLocales(id)};
 const r=await llamadaPush('estado',{endpoint:s.endpoint});
 if(r.activo){try{localStorage.setItem(OWNER,id);}catch{}guardarPreferenciasLocales(id,r.preferencias);}
 return r;
}
export async function activarPush(id,p){
 if(!pushCompatible())throw Error('Este navegador no admite notificaciones push.');
 // El permiso se pide directamente desde el gesto del botón.
 const permiso=await Notification.requestPermission();
 if(permiso!=='granted')throw Error('Permite las notificaciones en los ajustes del navegador o del teléfono.');
 const reg=await registroPush(),key=await llamadaPush('clave');
 let s=await reg.pushManager.getSubscription();
 const clave=bytesClave(key.publicKey),actual=s?.options?.applicationServerKey?new Uint8Array(s.options.applicationServerKey):null;
 if(s&&actual&&String(actual)!==String(clave)){await s.unsubscribe();s=null;}
 if(!s)s=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:clave});
 await llamadaPush('activar',{suscripcion:s.toJSON(),preferencias:p});
 try{localStorage.setItem(OWNER,id);}catch{}
 guardarPreferenciasLocales(id,p);
}
export async function cambiarPush(id,p,activo){
 if(activo){const r=await registroPush(),s=await r.pushManager.getSubscription();if(!s)throw Error('Activa las notificaciones en este dispositivo.');await llamadaPush('preferencias',{endpoint:s.endpoint,preferencias:p});}
 guardarPreferenciasLocales(id,p);
}
export async function desactivarPush(){
 if(pushCompatible()){
  const r=await navigator.serviceWorker.getRegistration(),s=await r?.pushManager.getSubscription();
  if(s){try{await llamadaPush('desactivar',{endpoint:s.endpoint});}finally{await s.unsubscribe();}}
  const notificaciones=await r?.getNotifications?.()||[];notificaciones.filter(n=>n.data?.canal==='whatsapp').forEach(n=>n.close());
 }
 try{localStorage.removeItem(OWNER);}catch{}
 await navigator.clearAppBadge?.().catch(()=>{});
}
export async function limpiarPushOtraCuenta(id){
 let anterior=null;try{anterior=localStorage.getItem(OWNER);}catch{}
 if(anterior&&anterior!==id&&pushCompatible()){
  const r=await navigator.serviceWorker.getRegistration(),s=await r?.pushManager.getSubscription();
  if(s)await s.unsubscribe().catch(()=>{});
  const ns=await r?.getNotifications?.()||[];ns.filter(n=>n.data?.canal==='whatsapp').forEach(n=>n.close());
  try{localStorage.removeItem(OWNER);}catch{}
 }
}
export async function probarPush(){
 const r=await registroPush(),s=await r.pushManager.getSubscription();
 if(!s)throw Error('Activa primero las notificaciones.');
 await llamadaPush('prueba',{endpoint:s.endpoint});
}
export async function aplicarBadge(id,lecturas){
 const total=Object.values(lecturas).reduce((n,v)=>n+v,0);
 const badge=id&&preferenciasLocales(id).badge?total:0;
 try{if(badge)await navigator.setAppBadge?.(badge);else await navigator.clearAppBadge?.();}catch{}
 if(!('serviceWorker' in navigator))return;
 try{const r=await navigator.serviceWorker.getRegistration(),ns=await r?.getNotifications?.()||[];
  ns.filter(n=>n.data?.canal==='whatsapp'&&n.tag!=='wa-prueba'&&(!id||total===0||n.data.chat&&!lecturas[n.data.chat])).forEach(n=>n.close());
 }catch{}
}
