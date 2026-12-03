import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useSesion } from '../lib/sesion';
import { supabase } from '../lib/supabase';
import { guardarArea, limpiarArea, inicioSegunArea, areaGuardada, grupoDeRuta } from '../lib/area';
import { useTutoriales } from '../lib/tutorialesContexto';
import { volverPorJerarquia } from '../lib/navegacion';
import { pasosHastaSelector } from '../lib/historialSelector';
import { areasDisponibles, enlacesAdministracion } from '../lib/selectorModulos';
import { leerAutomaticas, guardarAutomaticas } from '../lib/conocimientos';

import { usePestanaHistorial } from '../lib/pestanasHistorial';
import IconoNavegacion, { iconoRutaCoproactiva } from './IconoNavegacion';
import Campana from './Campana';
import Icono from './Icono';

const ESTADOS_MENU = ['cerrado', 'mas'];

function activa(pathname, ruta) {
  return pathname === ruta || pathname.startsWith(ruta + '/');
}

/* El listado de propiedades y la ficha de una cuelgan de /propiedades, igual
 * que "Nueva propiedad": sin esto las dos entradas se marcaban a la vez. */
function activaPropiedades(pathname) {
  return activa(pathname, '/propiedades') && !activa(pathname, '/propiedades/nueva');
}

/* La cápsula de la barra se mide en píxeles reales: funciona con 3, 4 o 5
 * accesos, etiquetas de dos líneas y cambios de orientación. La animación
 * elástica estira el ancho en el recorrido sin mover ni recrear los botones. */
function usePillCorredera(opcionActiva, firmaOpciones) {
  const barraRef = useRef(null);
  const pillRef = useRef(null);

  useLayoutEffect(() => {
    const barra = barraRef.current;
    const pill = pillRef.current;
    if (!barra || !pill) return undefined;

    function posicionar(animar = true) {
      const boton = [...barra.querySelectorAll('[data-pill-tab]')]
        .find(elemento => elemento.getAttribute('data-pill-tab') === opcionActiva);
      const barraRect = barra.getBoundingClientRect();
      const botonRect = boton?.getBoundingClientRect();

      if (!botonRect?.width || !barraRect.width) {
        pill.style.opacity = '0';
        pill.dataset.lista = '';
        return;
      }

      // Si hay una sola pestaña, evitar una cápsula gigante de lado a lado.
      const anchoPill = Math.min(132, Math.max(24, botonRect.width - 8));
      const destino = {
        left: botonRect.left - barraRect.left + (botonRect.width - anchoPill) / 2,
        top: botonRect.top - barraRect.top + 2,
        width: anchoPill,
        height: Math.max(38, botonRect.height - 4)
      };
      const pillRect = pill.getBoundingClientRect();
      const anterior = {
        left: pillRect.left - barraRect.left,
        top: pillRect.top - barraRect.top,
        width: pillRect.width,
        height: pillRect.height
      };
      const yaVisible = pill.dataset.lista === 'si';
      pill.getAnimations().forEach(animacion => animacion.cancel());
      for (const propiedad of ['left', 'top', 'width', 'height']) {
        pill.style[propiedad] = destino[propiedad] + 'px';
      }
      pill.style.opacity = '1';
      pill.dataset.lista = 'si';

      const menosMovimiento = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const dx = destino.left - anterior.left;
      if (!animar || !yaVisible || menosMovimiento || !pill.animate || Math.abs(dx) < 1) return;

      // La punta avanza y el cuerpo se estira, luego hay un rebote corto.
      const direccion = Math.sign(dx);
      const estiramiento = Math.min(22, Math.max(9, Math.abs(dx) * 0.15));
      const anchoMedio = (anterior.width + destino.width) / 2 + estiramiento;
      const rebote = direccion * Math.min(6, Math.abs(dx) * 0.04);
      pill.animate([
        { left: anterior.left + 'px', top: anterior.top + 'px',
          width: anterior.width + 'px', height: anterior.height + 'px', offset: 0 },
        { left: (anterior.left + dx * 0.55 - (direccion < 0 ? estiramiento * 0.7 : estiramiento * 0.3)) + 'px',
          top: destino.top + 'px', width: anchoMedio + 'px',
          height: destino.height + 'px', offset: 0.48 },
        { left: (destino.left + rebote) + 'px', top: destino.top + 'px',
          width: (destino.width * 0.94) + 'px', height: destino.height + 'px', offset: 0.82 },
        { left: destino.left + 'px', top: destino.top + 'px',
          width: destino.width + 'px', height: destino.height + 'px', offset: 1 }
      ], { duration: 470, easing: 'cubic-bezier(.22,.78,.24,1)' });
    }

    posicionar();
    let ancho = barra.clientWidth;
    let alto = barra.clientHeight;
    const alRedimensionar = () => {
      if (barra.clientWidth === ancho && barra.clientHeight === alto) return;
      ancho = barra.clientWidth;
      alto = barra.clientHeight;
      posicionar(false);
    };
    const observador = typeof ResizeObserver === 'function'
      ? new ResizeObserver(alRedimensionar) : null;
    observador?.observe(barra);
    const alCambiarVentana = () => posicionar(false);
    window.addEventListener('resize', alCambiarVentana);
    return () => {
      observador?.disconnect();
      window.removeEventListener('resize', alCambiarVentana);
    };
  }, [opcionActiva, firmaOpciones]);

  return { barraRef, pillRef };
}

export default function PanelEscritorio({ children, anchoCompleto = false, vistaCliente = null }) {
  const { perfil, salir } = useSesion();
  const { pathname, hash, search } = useLocation();
  const navegar = useNavigate();
  // El Home único es el nivel superior; las pantallas funcionales no apilan
  // selectores en el historial al volver.
  function cambiarArea() {
    limpiarArea();
    navegar('/', { replace:true });
  }
  const { iniciar } = useTutoriales();
  const [alertasMantencion, setAlertasMantencion] = useState(0);
  const [alertasGenerales, setAlertasGenerales] = useState(0);
  const [menu, cambiarMenu] = usePestanaHistorial('menu', 'cerrado', ESTADOS_MENU);
  const [buscarAprendizaje, setBuscarAprendizaje] = useState(false);
  const [avisosActivos, setAvisosActivos] = useState(() => leerAutomaticas(perfil?.id));
  useEffect(() => {
    setAvisosActivos(leerAutomaticas(perfil?.id));
  }, [perfil?.id]);
  useEffect(() => {
    const estadoBusqueda = e => setBuscarAprendizaje(Boolean(e.detail?.visible));
    window.addEventListener('coproactiva:conocimientos:estado-busqueda', estadoBusqueda);
    return () => window.removeEventListener('coproactiva:conocimientos:estado-busqueda', estadoBusqueda);
  }, []);
  const masAbierto = menu === 'mas';
  const botonMasRef = useRef(null);
  const cerrarMasRef = useRef(null);

  // El diálogo «Más» se comporta igual en Comercial, Operaciones, Finanzas
  // y Configuración: foco inicial, Escape y tabulación confinada al diálogo.
  useEffect(() => {
    // Operaciones y Configuración no tienen menú «Más», incluso si
    // alguna pestaña histórica conserva un estado anterior.
    const grupoActual = grupoDeRuta(pathname) ?? areaGuardada() ?? 'operacion';
    if (!masAbierto || (perfil?.rol !== 'cliente' && !vistaCliente && (grupoActual === 'operacion' || grupoActual === 'configuracion'))) return undefined;
    // El menú se monta fuera de la aplicación y bloquea la interacción
    // con el mapa Leaflet, los chips y la navegación inferior.
    const raizAplicacion = document.getElementById('raiz');
    const estabaInerte = Boolean(raizAplicacion?.inert);
    const scrollBodyAnterior = document.body.style.overflow;
    const scrollHtmlAnterior = document.documentElement.style.overflow;
    if (raizAplicacion) raizAplicacion.inert = true;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    cerrarMasRef.current?.focus({ preventScroll: true });
    const alPulsarTecla = evento => {
      if (evento.key === 'Escape') {
        evento.preventDefault();
        navegar(-1);
        return;
      }
      if (evento.key !== 'Tab') return;
      const elementos = Array.from(document.querySelectorAll(
        '.menu-mas [href]:not([tabindex="-1"]), .menu-mas button:not([disabled])'
      ));
      if (!elementos.length) return;
      const primero = elementos[0], ultimo = elementos[elementos.length - 1];
      if (evento.shiftKey && document.activeElement === primero) {
        evento.preventDefault();
        ultimo.focus();
      } else if (!evento.shiftKey && document.activeElement === ultimo) {
        evento.preventDefault();
        primero.focus();
      }
    };
    window.addEventListener('keydown', alPulsarTecla);
    return () => {
      window.removeEventListener('keydown', alPulsarTecla);
      if (raizAplicacion) raizAplicacion.inert = estabaInerte;
      document.body.style.overflow = scrollBodyAnterior;
      document.documentElement.style.overflow = scrollHtmlAnterior;
      botonMasRef.current?.focus({ preventScroll: true });
    };
  }, [masAbierto, navegar, pathname, perfil?.rol, Boolean(vistaCliente)]);
  function setMasAbierto(proximo, { alNavegar = false } = {}) {
    const abrir = typeof proximo === 'function' ? proximo(masAbierto) : proximo;
    if (abrir === masAbierto) return;
    if (abrir) cambiarMenu('mas');
    else if (alNavegar) cambiarMenu('cerrado', { replace: true });
    else navegar(-1); // Volver quita la entrada que abrió el menú.
  }

  useEffect(() => {
    if (!perfil?.id) return;
    let vigente = true;

    async function actualizarAlertas() {
      const [m, g] = await Promise.all([
        supabase.from('notificaciones_mantenimiento')
          .select('id', { count: 'exact', head: true })
          .eq('destinatario_id', perfil.id)
          .eq('leida', false),
        supabase.from('notificaciones')
          .select('id', { count: 'exact', head: true })
          .eq('destinatario_id', perfil.id)
          .eq('leida', false)
          .not('tipo','in','(jarvis_resumen,jarvis_correo_sin_asociar)')
      ]);
      if (!vigente) return;
      setAlertasMantencion(m.count ?? 0);
      setAlertasGenerales(g.count ?? 0);
    }

    actualizarAlertas();
    // Nuevas aperturas se registran en el servidor; la campana las consulta
    // periódicamente, incluso sin que se abra la página de notificaciones.
    const intervalo=window.setInterval(actualizarAlertas,60000);
    const escuchar = () => actualizarAlertas();
    window.addEventListener('coproactiva:notificaciones-cambio', escuchar);
    return () => {
      vigente = false;
      window.clearInterval(intervalo);
      window.removeEventListener('coproactiva:notificaciones-cambio', escuchar);
    };
  }, [perfil?.id, pathname]);

  const esCliente = perfil?.rol === 'cliente' || Boolean(vistaCliente);
  const puedeConfigurar = perfil && ['superadmin', 'admin', 'jefatura'].includes(perfil.rol);
  const puedeCambiarArea = Boolean(puedeConfigurar);
  const esAdministracion = perfil && ['superadmin', 'admin'].includes(perfil.rol);
  const esSuperadmin = perfil?.rol === 'superadmin';
  // El Home principal y el lateral comparten un catálogo único por áreas.
  const gruposLaterales = esCliente ? [] : areasDisponibles(perfil);
  const opcionesAdministracion = enlacesAdministracion(perfil);
  // El lateral y el Home comparten las áreas; en Operaciones se agrupan
  // el seguimiento diario y las herramientas de terreno.
  // La ruta manda sobre el grupo guardado: el Pipeline es Comercial aunque se
  // llegue por un enlace directo. Las rutas compartidas (/nuevo,
  // /notificaciones, /mi-cuenta) usan el grupo elegido.
  // Configuración no se guarda como grupo (es una visita), así que se
  // reconoce solo por la ruta.
  let grupo = esCliente ? null : (pathname.startsWith('/conocimientos') ? 'aprendizaje' : (grupoDeRuta(pathname) ?? areaGuardada() ?? 'operacion'));
  if (grupo === 'comercial' && !puedeConfigurar) grupo = 'operacion';
  if (grupo === 'finanzas' && !esAdministracion) grupo = 'operacion';
  const enConfiguracion = grupo === 'configuracion';
  const enComercial = grupo === 'comercial';
  const enFinanzas = grupo === 'finanzas';
  const enOperacion = grupo === 'operacion';
  // Restaurar la navegación lateral de escritorio en Operaciones sin
  // cambiar el portal cliente ni las pantallas de Comercial/Finanzas.
  const mostrarPanelIzquierdo = true;
  const enAprendizaje = grupo === 'aprendizaje';
  const enDocumental = grupo === 'documental';
  // Cada área se expande de forma independiente. Cambiar el acordeón no navega.
  const [gruposAbiertos,setGruposAbiertos]=useState(()=>new Set([grupo]));
  useEffect(()=>{
    if(!grupo)return;
    setGruposAbiertos(prev=>{
      if(prev.has(grupo))return prev;
      const next=new Set(prev);next.add(grupo);return next;
    });
  },[grupo]);
  function alternarGrupo(id){
    setGruposAbiertos(prev=>{
      const next=new Set(prev);
      if(next.has(id))next.delete(id);
      else next.add(id);
      return next;
    });
  }
  const alertasTotales = alertasMantencion + alertasGenerales;
  const levantamientosActivo = pathname === '/nuevo'
    || pathname.startsWith('/control/')
    || (pathname === '/inicio' && hash === '#por-hacer');

  const nombreArea = esCliente ? null
    : enConfiguracion ? 'Configuración'
    : enComercial ? 'Comercial'
    : enFinanzas ? 'Finanzas'
    : enAprendizaje ? 'Base de conocimientos'
    : enDocumental ? 'Gestión documental'
    : puedeConfigurar ? 'Operaciones' : null;

  // La comunidad seleccionada es el contexto del menú cliente.
  // Los enlaces usan la misma URL de pestañas, sin crear pantallas duplicadas.
  const comunidadPortalId = vistaCliente?.comunidadId ||
    (pathname.startsWith('/portal/comunidades/') ? pathname.split('/')[3] : null);
  const tabPortal = new URLSearchParams(search).get('seccion') || 'compromisos';
  const vistaBase = vistaCliente
    ? '/vista-cliente/portal?comunidad='+encodeURIComponent(vistaCliente.comunidadId)
      +'&cliente='+encodeURIComponent(vistaCliente.clienteId)
    : '/portal/comunidades/'+comunidadPortalId;
  const urlConSeccion = seccion => vistaBase
    + (seccion === 'compromisos' ? '' : (vistaCliente ? '&' : '?') + 'seccion=' + seccion);
  const enlacePortal = (seccion, etiqueta) => ({
    id: `cliente-${seccion}`,
    ruta: urlConSeccion(seccion),
    etiqueta,
    etiquetaMovil: seccion === 'compromisos' ? 'Avances' : etiqueta,
    mostrar: true,
    activo: () => (vistaCliente
      ? pathname === '/vista-cliente/portal'
      : pathname === '/portal/comunidades/'+comunidadPortalId) && tabPortal === seccion
  });
  const rutaBibliotecaCliente = vistaCliente
    ? '/vista-cliente/conocimientos?comunidad='+encodeURIComponent(vistaCliente.comunidadId)
       +'&cliente='+encodeURIComponent(vistaCliente.clienteId)
    : '/portal/conocimientos';
  const accesoBibliotecaCliente = {
    id: 'cliente-conocimientos', ruta: rutaBibliotecaCliente,
    etiqueta: 'Base de conocimientos', etiquetaMovil: 'Ley 21.442',
    mostrar: true, activo: ruta => ruta === (vistaCliente ? '/vista-cliente/conocimientos' : '/portal/conocimientos')
  };
  const accesos = esCliente
    ? (comunidadPortalId ? [
        enlacePortal('resumen', 'Resumen'),
        enlacePortal('compromisos', 'Compromisos y avances'),
        enlacePortal('incidencias', 'Incidencias'),
        enlacePortal('levantamientos', 'Levantamientos'),
        enlacePortal('mantencion', 'Mantenciones'),
        enlacePortal('documentos', 'Documentos'),
        accesoBibliotecaCliente
      ] : [
        { id: 'cliente-comunidades', ruta: '/portal', etiqueta: 'Comunidades', mostrar: true, activo: ruta => ruta === '/portal' },
        accesoBibliotecaCliente
      ])
    : enConfiguracion
    ? [
        { ruta: '/mi-cuenta', etiqueta: 'Mi cuenta', mostrar: true },
        { ruta: '/equipo', etiqueta: 'Equipo y permisos', mostrar: esAdministracion },
        { ruta: '/clientes', etiqueta: 'Clientes y accesos', mostrar: esSuperadmin }
      ]
    : enFinanzas
    ? [
        { ruta: '/contabilidad', etiqueta: 'Resumen', mostrar: true },
        { ruta: '/contabilidad/asientos', etiqueta: 'Asientos', mostrar: true },
        { ruta: '/contabilidad/plan', etiqueta: 'Plan de cuentas', mostrar: true },
        { ruta: '/contabilidad/reportes', etiqueta: 'Reportes', mostrar: true },
        { ruta: '/contabilidad/configuracion', etiqueta: 'Configuración', mostrar: true },
        { ruta: '/contabilidad/entidades', etiqueta: 'Entidades', mostrar: true }
      ]
    : enComercial
    ? [
        // "Inicio" del grupo Comercial es el Pipeline.
        { ruta: '/pipeline', etiqueta: 'Pipeline', mostrar: true },
        { ruta: '/documentos', etiqueta: 'Gestor documental', mostrar: true },
        { ruta: '/propiedades', etiqueta: 'Arriendos y ventas', mostrar: true, activo: activaPropiedades },
        { ruta: '/propiedades/nueva', etiqueta: 'Nueva propiedad', mostrar: true, hijo: true },
        { ruta: '/seo', etiqueta: 'SEO y analítica', mostrar: esAdministracion },
        { ruta: '/plantillas-correo', etiqueta: 'Plantillas de correo', mostrar: puedeConfigurar }
      ]
    : [
        { ruta: '/inicio', etiqueta: 'Inicio', mostrar: true },
        { ruta: '/nuevo', etiqueta: 'Nuevo levantamiento', mostrar: puedeConfigurar },
        { ruta: '/plantillas', etiqueta: 'Plantillas', mostrar: puedeConfigurar },
        { ruta: '/bitacora', etiqueta: 'Bitácora', mostrar: true },
        { ruta: '/comunidades', etiqueta: 'Comunidades', mostrar: true },
        { ruta: '/mantenciones', etiqueta: alertasMantencion > 0 ? `Mantenciones (${alertasMantencion})` : 'Mantenciones', mostrar: true },
        { ruta: '/mapa', etiqueta: 'Mapa', mostrar: true },
        // Herramientas de Proveedores, sólo cuando se utiliza esa pantalla.
        { ruta: '/proveedores', etiqueta: 'Agenda', mostrar: esAdministracion, activo: p => p === '/proveedores' || (/^\/proveedores\/[0-9a-f-]{20,}$/i.test(p)) },
        { ruta: '/proveedores/postulantes', etiqueta: 'Postulantes', mostrar: esAdministracion && activa(pathname, '/proveedores'), hijo: true },
        { ruta: '/proveedores/correos', etiqueta: 'Correos', mostrar: esAdministracion && activa(pathname, '/proveedores'), hijo: true },
        { ruta: '/proveedores/comunicaciones', etiqueta: 'Comunicaciones', mostrar: esAdministracion && activa(pathname, '/proveedores'), hijo: true },
      ];

  const inicio = esCliente ? '/portal' : '/';

  function volverGlobal() {
    // La biblioteca está dentro del portal, no del selector interno.
    if (vistaCliente) {
      navegar('/vista-cliente?comunidad='+encodeURIComponent(vistaCliente.comunidadId)
        +'&cliente='+encodeURIComponent(vistaCliente.clienteId));
      return;
    }
    if (esCliente && pathname === '/portal/conocimientos') {
      navegar('/portal');
      return;
    }
    const evento = new CustomEvent('coproactiva:volver', { cancelable: true });
    window.dispatchEvent(evento);
    if (!evento.defaultPrevented) volverPorJerarquia(navegar, pathname, puedeCambiarArea);
  }

  const tutorialContextual =
    pathname === '/inicio' ? 'primeros_pasos'
    : pathname === '/ayuda/practica-levantamiento' ? 'ejecutar_levantamiento'
    : null;

  function IconoMovil({ tipo }) {
    const comun = { width: 21, height: 21, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };
    if (tipo === 'cliente-comunidades') return <IconoNavegacion tipo="comunidades" size={21} />;
    if (tipo === 'cliente-resumen') return <svg {...comun}><path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10.5V20h13v-9.5"/><path d="M9.5 20v-6h5v6"/></svg>;
    if (tipo === 'cliente-compromisos') return <svg {...comun}><path d="M5 4h14v16H5z"/><path d="m8 12 2 2 5-5M8 17h8"/></svg>;
    if (tipo === 'cliente-incidencias') return <svg {...comun}><path d="M12 3 2.5 20h19L12 3Z"/><path d="M12 9v5M12 17h.01"/></svg>;
    if (tipo === 'cliente-documentos') return <svg {...comun}><path d="M6 3h9l4 4v14H6zM15 3v5h4M9 12h7M9 16h7"/></svg>;
    if (tipo === 'cliente-levantamientos') return <IconoNavegacion tipo="levantamientos" size={21} />;
    if (tipo === 'cliente-mantencion') return <IconoNavegacion tipo="mantenciones" size={21} />;
    if (tipo === 'cliente-conocimientos') return <IconoNavegacion tipo="conocimientos" size={21} />;
    if (tipo === 'conocimientos') return <IconoNavegacion tipo="conocimientos" size={21} />;
    if (tipo === 'buscar-conocimientos') return <svg {...comun}><circle cx="10.7" cy="10.7" r="7.2"/><path d="m16 16 5 5"/></svg>;
    if (tipo === 'inicio') return <svg {...comun}><path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10.5V20h13v-9.5"/><path d="M9.5 20v-6h5v6"/></svg>;
    if (tipo === 'comunidades') return <svg {...comun}><path d="M4 20h16"/><path d="M6 20V7h12v13"/><path d="M9 10h2M13 10h2M9 14h2M13 14h2"/></svg>;
    if (tipo === 'levantamientos') return <svg {...comun}><path d="M8 4h8"/><path d="M9 3h6v3H9z"/><rect x="5" y="5" width="14" height="16" rx="2"/><path d="m8 11 1.5 1.5L12 10M14 11h2M8 16l1.5 1.5L12 15M14 16h2"/></svg>;
    if (tipo === 'notificaciones') return <svg {...comun}><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></svg>;
    if (tipo === 'plantillas') return <svg {...comun}><path d="M6 3h12v18H6z"/><path d="M9 7h6M9 11h6M9 15h4"/></svg>;
    if (tipo === 'bitacora') return <svg {...comun}><path d="M5 4h14v16H5z"/><path d="M8 8h8M8 12h8M8 16h5"/></svg>;
    if (tipo === 'mantenciones') return <svg {...comun}><path d="m14 6 4-4 4 4-4 4"/><path d="M18 2v6a6 6 0 0 1-6 6H6"/><path d="m10 18-4 4-4-4 4-4"/><path d="M6 22v-6"/></svg>;
    if (tipo === 'mapa') return <svg {...comun}><path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3z"/><path d="M9 3v15M15 6v15"/></svg>;
    if (tipo === 'proveedores' || tipo === 'whatsapp' || tipo === 'propiedades' || tipo === 'seo') return <IconoNavegacion tipo={tipo} size={21} />;
    if (tipo === 'pipeline') return <IconoNavegacion tipo="comercial" size={21} />;
    if (tipo === 'conta-resumen') return <svg {...comun}><rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="5" rx="1.5"/><rect x="13" y="10" width="8" height="11" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/></svg>;
    if (tipo === 'conta-asientos') return <svg {...comun}><path d="M5 4h14v16H5z"/><path d="M8 8h8M8 12h8M8 16h5"/><path d="M12 4v16"/></svg>;
    if (tipo === 'conta-reportes') return <svg {...comun}><path d="M4 19V5M4 19h17M7 15l4-4 3 2 6-7"/></svg>;
    if (tipo === 'conta-plan') return <svg {...comun}><path d="M6 4v16M6 8h6M6 14h6"/><rect x="12" y="5.5" width="8" height="5" rx="1"/><rect x="12" y="11.5" width="8" height="5" rx="1"/></svg>;
    if (tipo === 'conta-entidades') return <svg {...comun}><path d="M4 20h16"/><path d="M6 20V7h12v13"/><path d="M9 10h2M13 10h2M9 14h2M13 14h2"/></svg>;
    if (tipo === 'mi-cuenta') return <svg {...comun}><circle cx="12" cy="8" r="4"/><path d="M4.5 21c0-4.5 3-7 7.5-7s7.5 2.5 7.5 7"/></svg>;
    if (tipo === 'conta-configuracion' || tipo === 'ajustes') return <svg {...comun}><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>;
    if (tipo === 'equipo') return <svg {...comun}><circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M17 5a3 3 0 0 1 0 6M17 14a5 5 0 0 1 4 5v1"/></svg>;
    if (tipo === 'clientes') return <svg {...comun}><circle cx="12" cy="8" r="3.5"/><path d="M5 20v-1a7 7 0 0 1 14 0v1"/></svg>;
    if (tipo === 'nueva-propiedad') return <svg {...comun}><path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10.5V20h13v-9.5"/><path d="M12 11v6M9 14h6"/></svg>;
    return <svg {...comun}><path d="M4 7h16M4 12h16M4 17h16"/></svg>;
  }

  function irLevantamientos() {
    if (pathname === '/inicio') {
      document.getElementById('por-hacer')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      // React Router conserva el state/índice del historial usado por Atrás Android.
      navegar('/inicio#por-hacer', { replace: true, preventScrollReset: true });
      return;
    }
    navegar('/inicio#por-hacer');
  }

  const opcionesOperacion = [
    { id: 'inicio', etiqueta: 'Inicio', ruta: '/inicio' },
    { id: 'comunidades', etiqueta: 'Comunidades', ruta: '/comunidades' },
    { id: 'levantamientos', etiqueta: 'Levantamientos', accion: irLevantamientos },
    { id: 'plantillas', etiqueta: 'Plantillas', ruta: '/plantillas', mostrar: puedeConfigurar },
    { id: 'bitacora', etiqueta: 'Bitácora', ruta: '/bitacora' },
    { id: 'mantenciones', etiqueta: 'Mantenciones', ruta: '/mantenciones' },
    { id: 'mapa', etiqueta: 'Mapa', ruta: '/mapa' },
    { id: 'proveedores', etiqueta: 'Agenda', ruta: '/proveedores', mostrar: esAdministracion },
  ].filter(x => x.mostrar !== false);

  // Comercial conserva el mismo menú principal también al entrar en SEO.
  // Las secciones de SEO son navegación interna, no reemplazan esta barra.
  const opcionesComercial = [
    { id: 'pipeline', etiqueta: 'Pipeline', ruta: '/pipeline' },
    { id: 'propiedades', etiqueta: 'Arriendos', ruta: '/propiedades', activo: activaPropiedades },
    { id: 'seo', etiqueta: 'SEO', ruta: '/seo', mostrar: esAdministracion },
    { id: 'plantillas-correo', etiqueta: 'Plantillas de correo', ruta: '/plantillas-correo', mostrar: puedeConfigurar },
    { id: 'notificaciones', etiqueta: 'Notificaciones', ruta: '/notificaciones', badge: alertasTotales },
    // Mantener el acceso comercial existente (incluida Jefatura), salvo
    // dentro de SEO donde las acciones de propiedades no corresponden.
    { id: 'nueva-propiedad', etiqueta: 'Nueva propiedad', ruta: '/propiedades/nueva',
      mostrar: !activa(pathname, '/seo') }
  ].filter(x => x.mostrar !== false);

  // Finanzas y Configuración: también barra inferior en el teléfono (en
  // escritorio, la barra lateral). Contabilidad oculta sus pestañas
  // superiores en el teléfono para no repetir el menú.
  const opcionesFinanzas = [
    { id: 'conta-resumen', etiqueta: 'Resumen', ruta: '/contabilidad', activo: p => p === '/contabilidad' },
    { id: 'conta-asientos', etiqueta: 'Asientos', ruta: '/contabilidad/asientos' },
    { id: 'conta-reportes', etiqueta: 'Reportes', ruta: '/contabilidad/reportes' },
    { id: 'conta-plan', etiqueta: 'Plan de cuentas', ruta: '/contabilidad/plan' },
    { id: 'conta-entidades', etiqueta: 'Entidades', ruta: '/contabilidad/entidades' },
    { id: 'conta-configuracion', etiqueta: 'Configuración', ruta: '/contabilidad/configuracion' }
  ];
  const opcionesDocumental = [
    {id:'documentos',etiqueta:'Documentos',ruta:'/documentos'},
    {id:'nuevo-doc',etiqueta:'Nuevo documento',ruta:'/documentos/nuevo'}
  ];
  const opcionesConfiguracion = [
    { id: 'ajustes', etiqueta: 'Configuración', ruta: '/configuracion' },
    { id: 'mi-cuenta', etiqueta: 'Mi cuenta', ruta: '/mi-cuenta' },
    { id: 'equipo', etiqueta: 'Equipo', ruta: '/equipo', mostrar: esAdministracion },
    { id: 'clientes', etiqueta: 'Clientes', ruta: '/clientes', mostrar: esSuperadmin }
  ].filter(x => x.mostrar !== false);

  const opcionesBarra = esCliente ? accesos
    : enAprendizaje ? [
    { id: 'conocimientos', etiqueta: 'Aprendizaje', ruta: '/conocimientos' },
    { id: 'buscar-conocimientos', etiqueta: 'Buscar', accion: () =>
      window.dispatchEvent(new CustomEvent('coproactiva:conocimientos:buscar', { detail: { accion: 'alternar' } })) }
  ]
    : enComercial ? opcionesComercial
    : enDocumental ? opcionesDocumental
    : enFinanzas ? opcionesFinanzas
    : enConfiguracion ? opcionesConfiguracion
    : opcionesOperacion;
  // Tres rutas fijas para Operaciones: los chips y Preferencias guardadas no
  // pueden reintroducir Notificaciones ni duplicar enlaces secundarios.
  const barraIds = esCliente
    ? (comunidadPortalId
      ? ['cliente-resumen', 'cliente-compromisos', 'cliente-documentos', 'cliente-conocimientos']
      : ['cliente-comunidades', 'cliente-conocimientos'])
    : enOperacion ? ['inicio', 'comunidades', 'levantamientos'] : [];
  if (!enOperacion && !esCliente) for (const item of opcionesBarra) {
    if (barraIds.length >= 4) break;
    if (!barraIds.includes(item.id)) barraIds.push(item.id);
  }
  const barraMovil = barraIds.slice(0, 4)
    .map(id => opcionesBarra.find(x => x.id === id))
    .filter(Boolean);
  // En Operaciones, las rutas ya aparecen en la barra inferior y en las
  // tarjetas/chips del Home: «Más» no debe convertirse en un tercer menú.
  const menuMasOperacion = enOperacion ? [] : opcionesBarra.filter(x => !barraIds.slice(0, 4).includes(x.id));
  const alertasEnMas = menuMasOperacion.reduce((total, item) => total + Number(item.badge || 0), 0);
  const mostrarBarraMovil = esCliente || enOperacion || enFinanzas || enConfiguracion || enComercial || enDocumental || enAprendizaje;
  // Operaciones se navega por cuatro accesos; Configuración contiene Mi cuenta.
  // «Más» permanece solo en áreas con navegación secundaria real.
  const mostrarMasMovil = esCliente ? menuMasOperacion.length > 0 : mostrarBarraMovil && !enOperacion && !enConfiguracion;

  // Una sección secundaria se representa en «Más» y mantiene la pastilla ahí.
  const activoPrincipal = barraMovil.find(item => itemMovilActivo(item))?.id;
  const masSeleccionado = mostrarMasMovil &&
    (masAbierto || (!activoPrincipal && menuMasOperacion.some(item => itemMovilActivo(item))));
  const activoPill = masSeleccionado ? 'mas' : activoPrincipal || null;
  const { barraRef, pillRef } = usePillCorredera(
    activoPill, barraIds.join('|') + '|mas:' + mostrarMasMovil
  );

  function itemMovilActivo(item) {
    if (item.id === 'cliente-comunidades') return pathname === '/portal';
    if (item.id === 'buscar-conocimientos') return buscarAprendizaje;
    if (item.id === 'conocimientos') return !buscarAprendizaje && activa(pathname, '/conocimientos');
    if (item.id === 'inicio') return pathname === '/inicio' && hash !== '#por-hacer';
    if (item.id === 'levantamientos') return levantamientosActivo;
    if (item.activo) return item.activo(pathname);
    return item.ruta ? activa(pathname, item.ruta) : false;
  }

  function ejecutarItemMovil(item) {
    // En la barra principal, navegar crea historial (Atrás recupera el módulo
    // anterior). Desde «Más» se sustituye solo la entrada temporal del diálogo.
    const desdeMas = masAbierto;
    setMasAbierto(false, { alNavegar: true });
    if (item.id === 'conocimientos' && pathname === '/conocimientos') {
      window.dispatchEvent(new CustomEvent('coproactiva:conocimientos:buscar', { detail: { accion: 'inicio' } }));
      return;
    }
    if (item.accion) return item.accion();
    // El portal usa la misma ruta para cada pestaña, cambiando ?seccion=.
    // Comparar solo pathname impedía volver a Avances/Resumen/Documentos.
    const ubicacionActual = pathname + search + hash;
    if (item.ruta && ubicacionActual !== item.ruta) navegar(item.ruta, { replace: desdeMas, preventScrollReset: false });
  }

  function enlacesDelGrupo() {
    return accesos.filter(item => item.mostrar).map(item => (
      <Link key={item.ruta} to={item.ruta} replace
            aria-current={(item.activo ? item.activo(pathname) : activa(pathname, item.ruta)) ? 'page' : undefined}
            className={'enlace-lateral' + (item.hijo ? ' enlace-lateral-hijo' : '') +
              ((item.activo ? item.activo(pathname) : activa(pathname, item.ruta)) ? ' activo' : '')}>
        <span className="enlace-lateral-icono"><IconoNavegacion tipo={iconoRutaCoproactiva(item.ruta)} /></span>
        <span>{item.etiqueta}</span>
      </Link>
    ));
  }

  return (
    <div className="layout-escritorio">
      {mostrarPanelIzquierdo && <nav className="barra-lateral" aria-label="Navegación">
        <Link to={inicio} className="marca-lateral" aria-label="CoproActiva">
          <img src={import.meta.env.BASE_URL + 'brand/imagologo-horizontal-naranja.svg'} alt="CoproActiva"/>
        </Link>
        {!esCliente&&<Link to="/" className="enlace-lateral home-principal-lateral"
          onClick={()=>limpiarArea()}>
          <span className="enlace-lateral-icono"><IconoNavegacion tipo="inicio" /></span>
          <span>Home principal</span>
        </Link>}
        <div className="enlaces-lateral">
          {esCliente ? enlacesDelGrupo() : <>
            <span className="micro apagado etiqueta-lateral">Áreas de trabajo</span>
            {gruposLaterales.map(item=>(
              <div key={item.id} className="grupo-navegacion-lateral">
                <button type="button" onClick={()=>alternarGrupo(item.id)}
                  className={'grupo-navegacion-boton'+(grupo===item.id?' activo':'')}
                  aria-expanded={gruposAbiertos.has(item.id)}
                  aria-controls={'menu-area-'+item.id}
                  aria-label={'Desplegar '+item.titulo}>
                  <span className="enlace-lateral-icono"><IconoNavegacion tipo={item.icono}/></span>
                  <span>{item.titulo}</span>
                  <span className="grupo-navegacion-flecha" aria-hidden="true">
                    {gruposAbiertos.has(item.id)?'⌄':'›'}
                  </span>
                </button>
                <div id={'menu-area-'+item.id} className="grupo-navegacion-enlaces"
                  aria-label={'Opciones de '+item.titulo}
                  hidden={!gruposAbiertos.has(item.id)}>
                  {item.enlaces.map(enlace=>{
                    const activo=activa(pathname,enlace.ruta);
                    return <Link key={enlace.ruta} to={enlace.ruta}
                      onClick={()=>guardarArea(item.id)}
                      aria-current={activo?'page':undefined}
                      className={'enlace-lateral enlace-lateral-hijo'+(activo?' activo':'')}>
                      <span className="enlace-lateral-icono">
                        <IconoNavegacion tipo={iconoRutaCoproactiva(enlace.ruta)}/>
                      </span>
                      <span>{enlace.etiqueta}</span>
                    </Link>;
                  })}
                </div>
              </div>
            ))}
            <div className="grupo-navegacion-lateral grupo-navegacion-administracion">
              <button type="button" onClick={()=>alternarGrupo('configuracion')}
                className={'grupo-navegacion-boton'+(enConfiguracion?' activo':'')}
                aria-expanded={gruposAbiertos.has('configuracion')}
                aria-controls="menu-area-configuracion"
                aria-label="Desplegar Administración y ajustes">
                <span className="enlace-lateral-icono"><IconoNavegacion tipo="configuracion"/></span>
                <span>Administración y ajustes</span>
                <span className="grupo-navegacion-flecha" aria-hidden="true">
                  {gruposAbiertos.has('configuracion')?'⌄':'›'}
                </span>
              </button>
              <div id="menu-area-configuracion" className="grupo-navegacion-enlaces"
                aria-label="Opciones de administración y ajustes"
                hidden={!gruposAbiertos.has('configuracion')}>
                {opcionesAdministracion.map(enlace=>{
                  const activo=activa(pathname,enlace.ruta);
                  return <Link key={enlace.ruta} to={enlace.ruta}
                    aria-current={activo?'page':undefined}
                    className={'enlace-lateral enlace-lateral-hijo'+(activo?' activo':'')}>
                    <span className="enlace-lateral-icono">
                      <IconoNavegacion tipo={iconoRutaCoproactiva(enlace.ruta)}/>
                    </span>
                    <span>{enlace.etiqueta}</span>
                  </Link>;
                })}
              </div>
            </div>
          </>}
        </div>
        <div className="crece" />
        <div className="usuario-lateral">
          <div className="usuario-lateral-identidad">
            <span className="usuario-lateral-avatar" aria-hidden="true">
              {(vistaCliente?.clienteNombre || perfil?.nombre || 'U').trim().charAt(0).toUpperCase()}
            </span>
            <span className="usuario-lateral-datos">
              <strong>{vistaCliente?.clienteNombre || perfil?.nombre || 'Usuario'}</strong>
              <small>
                {esCliente ? 'Cliente'
                  : perfil?.rol === 'superadmin' ? 'Superadministrador'
                  : perfil?.rol === 'admin' ? 'Administrador'
                  : perfil?.rol === 'jefatura' ? 'Jefatura'
                  : perfil?.rol === 'terreno' ? 'Terreno'
                  : perfil?.rol || ''}
              </small>
            </span>
          </div>
          <div className="usuario-lateral-acciones">
            {!esCliente && tutorialContextual && (
              <button
                type="button"
                className="ayuda-contextual-escritorio"
                data-tutorial="ayuda-menu"
                aria-label="Abrir tutorial de esta pantalla"
                title="Tutorial de esta pantalla"
                onClick={() => iniciar(tutorialContextual, { continuar: false })}
              >
                Tutorial
              </button>
            )}
            {!vistaCliente&&<button type="button" className="usuario-lateral-salir" onClick={salir}>Salir</button>}
            {vistaCliente&&<Link to="/vista-cliente" className="usuario-lateral-salir">Volver a administración</Link>}
          </div>
        </div>
      </nav>}

      <div className={'area-escritorio' + (anchoCompleto ? ' ancho-completo' : '')}>
        {/* En escritorio con menú lateral, las alertas también están disponibles
            sin depender del Home ni de una pantalla funcional específica. */}
        {mostrarPanelIzquierdo && !vistaCliente && (
          <div className="barra-campana-escritorio" aria-label="Notificaciones globales">
            <Campana miId={perfil?.id} />
          </div>
        )}
        {/* En el teléfono la barra lateral no existe (se oculta con CSS), así
            que sin esto "Cambiar de área" no tenía dónde vivir y quedaba
            fijo en la que se eligió la primera vez, sin salida. */}
        {pathname !== '/' && (
          <div className="barra-area-movil">
            {!esCliente ? (
              <button type="button" className="barra-area-volver" onClick={cambiarArea}>
                ‹ Home principal
              </button>
            ) : (
              <button type="button" className="barra-area-volver" onClick={volverGlobal}>
                ‹ Volver
              </button>
            )}
            <div className="barra-area-derecha">
              {tutorialContextual && (
                <button
                  type="button"
                  className="barra-area-tutorial"
                  data-tutorial="ayuda-menu"
                  aria-label="Abrir tutorial de esta pantalla"
                  title="Tutorial"
                  onClick={() => iniciar(tutorialContextual, { continuar: false })}
                >
                  ?
                </button>
              )}
              {nombreArea && !esCliente && (
                <span className="barra-area-nombre" aria-label={'Área actual: ' + nombreArea}>
                  {nombreArea}
                </span>
              )}
              {vistaCliente
                ? <span className="vista-cliente-campana" title="Las notificaciones personales se consultan en la sesión del cliente" aria-label="Notificaciones personales disponibles solo en la cuenta cliente"><Icono nombre="campana" size={20}/></span>
                : <Campana miId={perfil?.id} />}
              {esCliente && !vistaCliente && (
                <button type="button" className="barra-area-salir-cliente"
                  onClick={salir} aria-label="Cerrar sesión">
                  Cerrar sesión
                </button>
              )}
            </div>
          </div>
        )}
        {children}
      </div>

      {mostrarBarraMovil && (
        <>
          <nav ref={barraRef}
               className={'barra-inferior-movil barra-inferior-pill' + (enAprendizaje ? ' barra-inferior-aprendizaje' : '')}
               style={{ '--columnas-nav-movil': mostrarMasMovil ? 5 : barraMovil.length }}
               aria-label="Navegación principal">
            <span ref={pillRef} className="barra-pill-indicador" aria-hidden="true" />
            {barraMovil.map(item => (
              <button
                key={item.id}
                type="button"
                data-pill-tab={item.id}
                className={'nav-movil-item' + (activoPill === item.id ? ' activo' : '')}
                aria-current={itemMovilActivo(item) ? 'page' : undefined}
                onClick={() => ejecutarItemMovil(item)}
              >
                <span className="nav-movil-icono-wrap">
                  <IconoMovil tipo={item.id} />
                  {item.badge > 0 && (
                    <span className="nav-movil-badge">{item.badge > 99 ? '99+' : item.badge}</span>
                  )}
                </span>
                <span>{item.etiquetaMovil || item.etiqueta}</span>
              </button>
            ))}

            {mostrarMasMovil && <button type="button" ref={botonMasRef}
                    data-pill-tab="mas"
                    className={'nav-movil-item' + (masSeleccionado ? ' activo' : '')}
                    onClick={() => setMasAbierto(v => !v)}
                    aria-haspopup="dialog"
                    aria-expanded={masAbierto}>
              <span className="nav-movil-icono-wrap">
                <IconoMovil tipo="mas" />
                {alertasEnMas > 0 && (
                  <span className="nav-movil-badge">{alertasEnMas > 99 ? '99+' : alertasEnMas}</span>
                )}
              </span>
              <span>Más</span>
            </button>}
          </nav>

          {mostrarMasMovil && masAbierto && createPortal(
            <div className="menu-mas-fondo" role="presentation" onClick={() => setMasAbierto(false)}>
              <div className="menu-mas" role="dialog" aria-modal="true" aria-label="Más opciones"
                   onClick={e => e.stopPropagation()}>
                <div className="menu-mas-cabecera">
                  <strong>Más</strong>
                  <button ref={cerrarMasRef} type="button" onClick={() => setMasAbierto(false)} aria-label="Cerrar menú">×</button>
                </div>
                <div className="menu-mas-secciones">
                  {!enOperacion && menuMasOperacion.length>0 && (
                    <div className="menu-mas-grupo" role="group" aria-label={esCliente ? 'Secciones de la comunidad' : 'Opciones de '+nombreArea}>
                      <p className="menu-mas-grupo-titulo">{esCliente ? 'Secciones de la comunidad' : 'Opciones · '+nombreArea}</p>
                      <div className="menu-mas-enlaces">
                        {menuMasOperacion.map(item=>(
                          <button key={item.id} type="button" onClick={()=>ejecutarItemMovil(item)}>
                            <span>{item.etiqueta}{item.badge>0?` (${item.badge})`:''}</span>
                            <span aria-hidden="true">›</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {!esCliente&&<div className="menu-mas-grupo" role="group" aria-label="Navegación principal">
                    <p className="menu-mas-grupo-titulo">Navegación principal</p>
                    <div className="menu-mas-enlaces">
                      <button type="button" onClick={()=>{
                        setMasAbierto(false,{alNavegar:true});cambiarArea();
                      }}>Home principal <span aria-hidden="true">›</span></button>
                      {gruposLaterales.filter(x=>x.id!==grupo).map(x=>(
                        <button type="button" key={x.id} onClick={()=>{
                          setMasAbierto(false,{alNavegar:true});
                          guardarArea(x.id);navegar(x.ruta);
                        }}>{x.titulo}<span aria-hidden="true">›</span></button>
                      ))}
                    </div>
                  </div>}
                  {enAprendizaje && (
                    <div className="menu-mas-grupo" role="group" aria-label="Preferencias de aprendizaje">
                      <p className="menu-mas-grupo-titulo">Preferencias de aprendizaje</p>
                      <div className="menu-mas-enlaces">
                        <button type="button" role="switch" aria-label="Mostrar avisos educativos automáticos" aria-checked={avisosActivos}
                          onClick={() => {
                            const proximo = !avisosActivos;
                            setAvisosActivos(proximo);
                            guardarAutomaticas(perfil?.id, proximo);
                          }}>
                          <span>Avisos «¿Sabías que…?»</span>
                          <span>{avisosActivos ? 'Activados' : 'Desactivados'}</span>
                        </button>
                      </div>
                    </div>
                  )}
                  {!vistaCliente&&<div className="menu-mas-grupo menu-mas-grupo-cuenta" role="group" aria-label="Cuenta y navegación">
                    <p className="menu-mas-grupo-titulo">{enOperacion ? 'Cuenta' : 'Cuenta y navegación'}</p>
                    <div className="menu-mas-enlaces">
                      <Link to="/mi-cuenta" onClick={() => setMasAbierto(false, { alNavegar: true })}>
                        Mi cuenta <span aria-hidden="true">›</span>
                      </Link>
                    </div>
                  </div>}
                </div>
              </div>
            </div>, document.body
          )}

        </>
      )}
    </div>
  );
}

