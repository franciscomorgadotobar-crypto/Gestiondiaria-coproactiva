import {useEffect,useRef,useState} from 'react';
import {useLocation,useNavigate} from 'react-router-dom';
import {useSesion} from '../lib/sesion';
import biblioteca from '../datos/ley21442.contenidos.json';
import {CLAVE_RECIENTES,EVENTO_PREFERENCIA,elegirCapsula,leerAutomaticas} from '../lib/conocimientos';
import Icono from './Icono';
import './BaseConocimientos.css';

export default function BaseConocimientos({onConocer}){
  const {sesion,perfil,cargando}=useSesion();
  const usuarioId=sesion?.user?.id;
  const activo = Boolean(usuarioId && !cargando && perfil?.activo);
  const {pathname,search}=useLocation();
  const navegar=useNavigate();
  const permitida=pathname === '/' || pathname === '/conocimientos' || pathname === '/portal/conocimientos' || pathname === '/vista-cliente/conocimientos';
  const [habilitado,setHabilitado]=useState(()=>leerAutomaticas(usuarioId));
  const [capsula,setCapsula]=useState(null);
  const recientes=useRef([]);
  function siguiente(){
    const elegida=elegirCapsula(biblioteca.contenidos, recientes.current);
    if(!elegida)return;
    recientes.current=[elegida.id,...recientes.current.filter(id=>id!==elegida.id)].slice(0,5);
    try{sessionStorage.setItem(CLAVE_RECIENTES+usuarioId,JSON.stringify(recientes.current));}catch{}
    setCapsula(elegida);
  }
  useEffect(()=>{
    setHabilitado(leerAutomaticas(usuarioId));
    setCapsula(null);
    try{const ids=JSON.parse(sessionStorage.getItem(CLAVE_RECIENTES+usuarioId)||'[]');recientes.current=Array.isArray(ids)?ids:[];}catch{recientes.current=[];}
    const recibir=e=>{if(e.detail?.usuarioId===usuarioId)setHabilitado(Boolean(e.detail.activas));};
    window.addEventListener(EVENTO_PREFERENCIA,recibir);
    return ()=>window.removeEventListener(EVENTO_PREFERENCIA,recibir);
  },[usuarioId]);
  useEffect(()=>{
    if(activo&&permitida&&habilitado)siguiente();
  },[activo,permitida,habilitado,usuarioId]);
  if(!activo||!permitida||!habilitado||!capsula)return null;
  return <aside className="conocimiento-en-pagina" aria-label="¿Sabías que…?">
    <div className="conocimiento-en-pagina__icono"><Icono nombre="idea" size={24}/></div>
    <div className="conocimiento-en-pagina__contenido">
      <h2>¿Sabías que…?</h2>
      <div aria-live="polite"><p>{capsula.texto}</p><small>{capsula.referencia} · Ley 21.442</small></div>
      <div className="conocimiento-en-pagina__acciones">
        <button type="button" className="boton boton-secundario" onClick={()=>{if(onConocer){onConocer(capsula);return;}if(pathname === '/vista-cliente/conocimientos'){const p=new URLSearchParams(search);const comunidad=p.get('comunidad'),cliente=p.get('cliente');if(comunidad&&cliente){navegar('/vista-cliente/conocimientos?comunidad='+encodeURIComponent(comunidad)+'&cliente='+encodeURIComponent(cliente)+'&capsula='+encodeURIComponent(capsula.id));return;}}navegar((perfil?.rol === 'cliente' ? '/portal/conocimientos' : '/conocimientos')+'?capsula='+encodeURIComponent(capsula.id));}}>Conoce más</button>
        <button type="button" className="boton boton-texto" onClick={siguiente}>Siguiente dato educativo</button>
      </div>
    </div>
  </aside>;
}
