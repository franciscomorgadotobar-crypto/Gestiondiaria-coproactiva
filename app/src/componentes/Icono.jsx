/** Iconos lineales comunes: cuadrícula de 24 px y trazo 1,8. */
export default function Icono({nombre='documento',size=20,activo=false,className=''}) {
 const trazos={
  buscar:<><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></>,
  documento:<><path d="M6 2.5h9l4 4V21H6zM15 2.5V7h4M9 11h7M9 15h7M9 18h5"/></>,
  plantilla:<><path d="M6 3h11l3 3v15H4V3zM14 3v5h6M8 12h8M8 16h8"/></>,
  carpeta:<path d="M3 6h7l2 2h9v12H3z"/>,
  nube:<path d="M6 18h12a4 4 0 0 0 .4-8A6.5 6.5 0 0 0 6 9a4.5 4.5 0 0 0 0 9Z"/>,
  check:<path d="m4 12 5 5L20 6"/>,
  'casilla-vacia':<rect x="4" y="4" width="16" height="16" rx="2"/>,
  'casilla-check':<><rect x="4" y="4" width="16" height="16" rx="2"/><path d="m8 12 3 3 5-6"/></>,
  editar:<><path d="m4 20 4.5-1 11-11a2 2 0 0 0-3-3l-11 11L4 20Z"/><path d="m15 6 3 3"/></>,
  telefono:<path d="M6 3h4l2 5-3 2c1 3 3 5 6 6l2-3 4 2v4c0 1-2 2-4 2C9 21 3 15 3 7c0-2 1-4 3-4Z"/>,
  correo:<><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 7 9-7"/></>,
  candado:<><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/></>,
  campana:<><path d="M18 9a6 6 0 0 0-12 0c0 6-2 7-3 9h18c-1-2-3-3-3-9M10 21h4"/></>,
  ajustes:<><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1"/></>,
  menu:<path d="M4 6h16M4 12h16M4 18h16"/>,
  actualizar:<><path d="M20 7V3l-4 4h4A8 8 0 1 0 20 14"/><path d="M4 17v4l4-4H4A8 8 0 0 0 4 10"/></>,
  mas:<path d="M12 5v14M5 12h14"/>,
  bloqueado:<><circle cx="12" cy="12" r="9"/><path d="M6 18 18 6"/></>,
  estado:<circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/>,
  idea:<><path d="M9 18h6m-6 3h6M8 15c-1.5-1.5-3-3.2-3-6a7 7 0 0 1 14 0c0 2.8-1.5 4.5-3 6l-1 2H9z"/></>,
  lista:<><path d="M9 6h12M9 12h12M9 18h12"/><path d="M4 6h1M4 12h1M4 18h1"/></>,
  compartir:<><circle cx="18" cy="5" r="2"/><circle cx="5" cy="12" r="2"/><circle cx="18" cy="19" r="2"/><path d="m7 11 9-5M7 13l9 5"/></>,
  alerta:<><path d="m12 3 10 18H2L12 3Z"/><path d="M12 9v5m0 3v.5"/></>,
  whatsapp:<><path d="M5.5 18.5 3 21l.8-4A9 9 0 1 1 7 20"/><path d="M8.5 9.5q3.3 5 7 5l1-2-2-1-1 1q-2-.6-3-3l1-1-1-2-2 1z"/></>,
  reloj:<><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>
 };
 return <svg className={className} width={size} height={size} viewBox="0 0 24 24"
   fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
   style={{display:'inline-block',verticalAlign:'middle',flexShrink:0,color:activo?'var(--naranja)':'var(--azul-pizarra)'}}
   aria-hidden="true" focusable="false">{trazos[nombre]||trazos.documento}</svg>;
}
