import {createContext,useContext,useEffect,useState} from 'react';
import {useSesion} from '../lib/sesion';
import {supabase} from '../lib/supabase';
import {EVENTO_WA,aplicarBadge,limpiarPushOtraCuenta} from '../lib/whatsappPush';
const Contexto=createContext({lecturas:{},total:0});
export function useWhatsAppAlertas(){return useContext(Contexto);}
export default function WhatsAppAlertas({children}){
 const {perfil,cargando,sesion}=useSesion(),uid=sesion?.user?.id;
 const id=perfil?.activo&&['admin','superadmin'].includes(perfil.rol)&&perfil.id===uid?uid:null;
 const [estado,setEstado]=useState({id:null,lecturas:{}});
 const lecturas=estado.id===id?estado.lecturas:{};
 useEffect(()=>{
  if(cargando)return;
  limpiarPushOtraCuenta(id).catch(()=>{});
  if(!id){setEstado({id:null,lecturas:{}});aplicarBadge(null,{});return;}
  let vivo=true,secuencia=0;
  async function cargar(){
   const turno=++secuencia;
   const {data,error}=await supabase.rpc('whatsapp_no_leidos');
   if(!vivo||turno!==secuencia||error||!Array.isArray(data))return;
   const lecturas=Object.fromEntries(data.filter(x=>x.conversation_id&&Number(x.total)>0).map(x=>[x.conversation_id,Number(x.total)]));
   setEstado({id,lecturas});aplicarBadge(id,lecturas);
  }
  function mensaje(e){if(e.data?.tipo===EVENTO_WA)cargar();}
  cargar();const timer=setInterval(cargar,10000);
  window.addEventListener(EVENTO_WA,cargar);
  document.addEventListener('visibilitychange',cargar);
  navigator.serviceWorker?.addEventListener('message',mensaje);
  return()=>{vivo=false;clearInterval(timer);window.removeEventListener(EVENTO_WA,cargar);document.removeEventListener('visibilitychange',cargar);navigator.serviceWorker?.removeEventListener('message',mensaje);};
 },[id,cargando]);
 return <Contexto.Provider value={{lecturas,total:Object.values(lecturas).reduce((a,b)=>a+b,0)}}>{children}</Contexto.Provider>;
}
