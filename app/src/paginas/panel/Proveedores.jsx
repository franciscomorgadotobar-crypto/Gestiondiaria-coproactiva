import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useSesion } from '../../lib/sesion';
import { useVolverGlobal } from '../../lib/navegacion';
import { validarBorradorCorreo, pendientesCorreo, rellenarVariablesCorreo } from '../../lib/plantillasCorreo';
import { prepararCopias } from '../../lib/copiasCorreo';
import CopiasCorreo from '../../componentes/CopiasCorreo';
import SelectorPlantillaCorreo from '../../componentes/SelectorPlantillaCorreo';
import AdjuntosCorreo from '../../componentes/AdjuntosCorreo';
import Confirmar from '../../componentes/Confirmar';
import ProveedoresNavegacion from '../../componentes/ProveedoresNavegacion';
import Icono from '../../componentes/Icono';
import { consultarBaseCompletaProveedores, generarCsvProveedores, nombreArchivoProveedores } from '../../lib/exportarProveedores';
import {esProveedorMarcado} from '../../lib/agendaProveedoresContables';
import './WhatsApp.css';

const MOTIVOS_LISTA_NEGRA = [
  'Mala experiencia',
  'Incumplimiento',
  'No responde',
  'Problema documental',
  'Reclamo de comunidad',
  'Fraude / información falsa',
  'Otro'
];

function normalizar(texto) {
  return (texto ?? '')
    .toString()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function soloDigitos(texto) {
  return (texto ?? '').replace(/[^0-9]/g, '');
}

function fechaCorta(valor) {
  if (!valor) return 'Sin fecha';
  return new Date(valor).toLocaleDateString('es-CL', {
    day: '2-digit', month: 'short', year: 'numeric'
  });
}

function fechaHora(valor) {
  if (!valor) return 'Sin registro';
  return new Date(valor).toLocaleString('es-CL', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit'
  });
}

function emailProveedor(p) {
  const principal = String(p?.email ?? '').trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(principal)) return principal;
  const alternativo = (Array.isArray(p?.contactos) ? p.contactos : [])
    .find(x => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(x?.email ?? '').trim()))?.email;
  return alternativo ? String(alternativo).trim() : '';
}

function saludoProveedor(p) {
  const nombre = String(p?.contacto_nombre ?? '').trim().split(/\s+/)[0];
  if (nombre) return `Hola ${nombre},`;
  if (p?.empresa) return `Hola, equipo de ${p.empresa},`;
  return 'Estimados,';
}

export default function Proveedores() {
  const { perfil } = useSesion();
  const { id } = useParams();
  const navegar = useNavigate();
  const [proveedores, setProveedores] = useState(null);
  const [busqueda, setBusqueda] = useState('');
  const [rubro, setRubro] = useState('');
  const [comuna, setComuna] = useState('');
  const [origen, setOrigen] = useState('');
  const [mostrarListaNegra, setMostrarListaNegra] = useState(false);
  const [soloProveedores, setSoloProveedores] = useState(false);
  const [marcandoProveedor, setMarcandoProveedor] = useState(false);
  const [orden, setOrden] = useState('reciente');
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false);
  const [formulario, setFormulario] = useState(null);
  const [blacklist, setBlacklist] = useState(null);
  const [porEliminar, setPorEliminar] = useState(null);
  const [sincronizando, setSincronizando] = useState(false);
  const [exportandoBD, setExportandoBD] = useState(false);
  const [resultadoSync, setResultadoSync] = useState(null);
  const [error, setError] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [correos, setCorreos] = useState([]);
  const [cargandoCorreos, setCargandoCorreos] = useState(false);
  const [syncEstado, setSyncEstado] = useState(null);
  const [correosPendientes, setCorreosPendientes] = useState(0);
  const [seleccionIds, setSeleccionIds] = useState([]);
  const [comunicacion, setComunicacion] = useState(null);
  const [enviandoComunicacion, setEnviandoComunicacion] = useState(false);
  const [resultadoComunicacion, setResultadoComunicacion] = useState(null);

  const puedeGestionar = ['superadmin', 'admin'].includes(perfil?.rol);
  const puedeEliminar = perfil?.rol === 'superadmin';

  useVolverGlobal(() => {
    if (id) {
      navegar('/proveedores');
      return;
    }
    // Proveedores es una sección de Operaciones: vuelve a su inicio.
    navegar('/inicio');
  });

  async function cargar({ mostrarResultado = false } = {}) {
    setSincronizando(true);
    setError(null);
    const [proveedoresResp, syncResp] = await Promise.all([
      supabase
        .from('proveedores')
        .select('*')
        .order('editado_en', { ascending: false }),
      supabase
        .from('proveedor_sync_estado')
        .select('ultima_revision,ultimo_exito,ultimo_error,en_ejecucion_desde,correos_procesados,proveedores_actualizados')
        .eq('clave', 'gmail_proveedores')
        .maybeSingle()
    ]);

    const { data, error } = proveedoresResp;
    if (!syncResp.error) setSyncEstado(syncResp.data ?? null);

    if (error) {
      setError(error.message);
      setSincronizando(false);
      return;
    }

    const lista = data ?? [];
    if (mostrarResultado) {
      let anterior = {};
      try {
        anterior = JSON.parse(localStorage.getItem('coproactiva_proveedores_snapshot') || '{}');
      } catch { anterior = {}; }

      const nuevos = lista.filter(p => !anterior[p.id]).length;
      const actualizados = lista.filter(p => anterior[p.id] && anterior[p.id] !== p.editado_en).length;
      const sinCambios = Math.max(0, lista.length - nuevos - actualizados);
      setResultadoSync({
        revisados: lista.length,
        nuevos,
        actualizados,
        sinCambios,
        excluidos: lista.filter(p => p.lista_negra).length
      });
    }

    setProveedores(lista);
    try {
      const snapshot = Object.fromEntries(lista.map(p => [p.id, p.editado_en]));
      localStorage.setItem('coproactiva_proveedores_snapshot', JSON.stringify(snapshot));
      localStorage.setItem('coproactiva_proveedores_ultima_carga', new Date().toISOString());
    } catch { /* navegador sin almacenamiento */ }
    setSincronizando(false);
  }

  useEffect(() => {
    cargar();
    const cadaDia = window.setInterval(() => cargar(), 24 * 60 * 60 * 1000);
    return () => window.clearInterval(cadaDia);
  }, []);

  const seleccionado = useMemo(
    () => id ? proveedores?.find(p => p.id === id) ?? null : null,
    [id, proveedores]
  );

  useEffect(() => {
    if (!seleccionado) {
      setCorreos([]);
      return;
    }

    let vigente = true;
    setCargandoCorreos(true);

    supabase
      .from('proveedor_correos')
      .select('id,asunto,fecha_correo,remitente_nombre,remitente_email,snippet,cuerpo_texto,adjuntos,storage_path_eml')
      .eq('proveedor_id', seleccionado.id)
      .order('fecha_correo', { ascending: false })
      .limit(50)
      .then(({ data, error }) => {
        if (!vigente) return;
        if (!error) setCorreos(data ?? []);
        setCargandoCorreos(false);
      });

    return () => { vigente = false; };
  }, [seleccionado?.id]);

  const rubros = useMemo(
    () => [...new Set((proveedores ?? []).map(p => p.rubro).filter(Boolean))].sort((a,b) => a.localeCompare(b, 'es')),
    [proveedores]
  );
  const comunas = useMemo(() => {
    const todas = [];
    for (const p of proveedores ?? []) {
      for (const c of (p.comunas ?? '').split(/[,;]+/).map(x => x.trim()).filter(Boolean)) todas.push(c);
    }
    return [...new Set(todas)].sort((a,b) => a.localeCompare(b, 'es'));
  }, [proveedores]);
  const origenes = useMemo(
    () => [...new Set((proveedores ?? []).map(p => p.origen).filter(Boolean))].sort(),
    [proveedores]
  );

  const resumen = useMemo(() => {
    const lista = proveedores ?? [];
    const especialidades = new Set();
    for (const p of lista) {
      if (p.rubro) especialidades.add(normalizar(p.rubro));
      for (const e of p.especialidades ?? []) {
        if (e) especialidades.add(normalizar(e));
      }
    }
    return {
      registros: lista.length,
      habilitados: lista.filter(esProveedorMarcado).length,
      listaNegra: lista.filter(p => p.lista_negra).length
    };
  }, [proveedores]);

  const listaFiltrada = useMemo(() => {
    const q = normalizar(busqueda);

    let lista = (proveedores ?? []).filter(p => {
      if (!mostrarListaNegra && p.lista_negra) return false;
      if (soloProveedores && !esProveedorMarcado(p)) return false;
      if (rubro && p.rubro !== rubro) return false;
      if (origen && p.origen !== origen) return false;
      if (comuna && !normalizar([p.comunas, ...(p.regiones ?? [])].filter(Boolean).join(' ')).includes(normalizar(comuna))) return false;

      if (!q) return true;
      const bolsa = [
        p.empresa, p.rut, p.contacto_nombre, p.contacto_cargo, p.email,
        p.telefono, p.sitio_web, p.rubro, p.servicios, p.comunas, p.notas,
        p.direccion, p.condiciones_comerciales, p.gmail_asunto_ultimo,
        ...(p.regiones ?? []), ...(p.especialidades ?? []),
        ...(p.palabras_clave ?? []), ...(p.certificaciones ?? []), ...(p.marcas ?? []),
        JSON.stringify(p.contactos ?? [])
      ].map(normalizar).join(' ');
      return bolsa.includes(q);
    });

    lista = [...lista].sort((a, b) => {
      if (orden === 'empresa') return (a.empresa ?? '').localeCompare(b.empresa ?? '', 'es');
      if (orden === 'especialidad') return (a.rubro ?? '').localeCompare(b.rubro ?? '', 'es');
      return new Date(b.editado_en ?? b.creado_en ?? 0) - new Date(a.editado_en ?? a.creado_en ?? 0);
    });
    return lista;
  }, [proveedores, busqueda, rubro, comuna, origen, mostrarListaNegra, soloProveedores, orden]);

  const seleccionados = useMemo(() => new Set(seleccionIds), [seleccionIds]);
  const seleccionablesFiltrados = useMemo(
    () => listaFiltrada.filter(p => !p.lista_negra),
    [listaFiltrada]
  );
  const seleccionablesTodos = useMemo(
    () => (proveedores ?? []).filter(p => !p.lista_negra),
    [proveedores]
  );

  function alternarSeleccion(idProveedor) {
    setSeleccionIds(xs => xs.includes(idProveedor)
      ? xs.filter(id => id !== idProveedor)
      : [...xs, idProveedor]);
  }

  function seleccionarFiltrados() {
    setSeleccionIds(seleccionablesFiltrados.map(p => p.id));
  }

  function abrirComunicacion(alcance = null, destinatarios = seleccionIds, soloDestinatario = false) {
    const sugerido = alcance || (destinatarios.length ? 'seleccionados' : 'filtrados');
    setComunicacion({ alcance: sugerido, destinatarios: [...destinatarios], soloDestinatario });
    setResultadoComunicacion(null);
  }

  async function enviarComunicacion(datos) {
    setEnviandoComunicacion(true);
    setError(null);
    setResultadoComunicacion(null);

    const { data, error: e } = await supabase.functions.invoke('enviar-comunicacion-proveedores', {
      body: datos
    });

    setEnviandoComunicacion(false);
    if (e || !data?.ok) {
      setError(data?.error || e?.message || 'No se pudo enviar la comunicación.');
      return false;
    }

    setResultadoComunicacion(data);
    setComunicacion(null);
    setSeleccionIds([]);
    setAviso(
      `Comunicación enviada: ${data.enviados} correo${data.enviados === 1 ? '' : 's'} enviado${data.enviados === 1 ? '' : 's'}`
      + (data.omitidos ? ` · ${data.omitidos} omitido${data.omitidos === 1 ? '' : 's'}` : '')
      + (data.fallidos ? ` · ${data.fallidos} con error` : '')
      + '.'
    );
    return true;
  }

  function limpiarFiltros() {
    setRubro('');
    setComuna('');
    setOrigen('');
    setMostrarListaNegra(false);
    setSoloProveedores(false);
  }

  async function guardarProveedor(datos) {
    setError(null);
    const ahora = new Date().toISOString();
    const payload = {
      empresa: datos.empresa.trim(),
      tipo_registro: datos.tipo_registro === 'contacto' ? 'contacto' : 'empresa',
      es_proveedor: Boolean(datos.es_proveedor),
      contacto_es_proveedor: datos.tipo_registro === 'contacto' ? false : Boolean(datos.contacto_es_proveedor),
      // No reescribir el JSON si solo se editaron otros campos: Gmail puede
      // incorporar nuevos contactos mientras la ficha permanece abierta.
      ...((datos.tipo_registro==='empresa'&&(datos.contactosEditados||!datos.id))
        ? {contactos:(datos.contactos||[])
          .filter(c=>String(c.nombre||c.email||c.telefono||'').trim())
          .map(c=>({...c,id:c.id||crypto.randomUUID(),es_proveedor:Boolean(c.es_proveedor)}))}
        : {}),
      rut: datos.rut.trim() || null,
      rubro: datos.rubro.trim(),
      servicios: datos.servicios.trim() || null,
      contacto_nombre: datos.tipo_registro==='contacto' ? null : datos.contacto_nombre.trim() || null,
      contacto_cargo: datos.contacto_cargo.trim() || null,
      telefono: datos.telefono.trim() || null,
      email: datos.email.trim() || null,
      sitio_web: datos.sitio_web.trim() || null,
      comunas: datos.comunas.trim() || null,
      notas: datos.notas.trim() || null,
      origen: datos.origen || 'manual',
      editado_en: ahora,
      editado_por: perfil.id
    };

    let respuesta;
    if (datos.id) {
      respuesta = await supabase.from('proveedores').update(payload).eq('id', datos.id).select().single();
    } else {
      respuesta = await supabase.from('proveedores').insert({
        ...payload,
        creado_por: perfil.id
      }).select().single();
    }

    if (respuesta.error) {
      setError(respuesta.error.message);
      return false;
    }

    setFormulario(null);
    await cargar();
    setAviso(datos.id ? 'Registro de Agenda actualizado.' : 'Registro agregado a Agenda.');
    if (!datos.id) navegar('/proveedores/' + respuesta.data.id);
    return true;
  }

  async function marcarComoProveedor(p,contactoId,marcar) {
    if(marcandoProveedor)return;
    setError(null);
    setMarcandoProveedor(true);
    const {error:e}=await supabase.rpc('agenda_marcar_proveedor',{
      p_registro_id:p.id,p_contacto_id:contactoId||null,p_marcar:marcar
    });
    setMarcandoProveedor(false);
    if(e){setError(e.message);return;}
    setAviso(marcar?'Marcado como proveedor. Disponible en asientos contables.':'Marca retirada. Los asientos anteriores se conservan.');
    await cargar();
  }

  async function cambiarListaNegra(p, datos = null) {
    setError(null);
    const ahora = new Date().toISOString();
    const activar = !p.lista_negra;
    const cambios = activar ? {
      lista_negra: true,
      lista_negra_en: ahora,
      lista_negra_por: perfil.id,
      lista_negra_motivo: datos.motivo,
      lista_negra_detalle: datos.detalle?.trim() || null,
      editado_en: ahora,
      editado_por: perfil.id
    } : {
      lista_negra: false,
      lista_negra_en: null,
      lista_negra_por: null,
      lista_negra_motivo: null,
      lista_negra_detalle: null,
      editado_en: ahora,
      editado_por: perfil.id
    };

    const { error } = await supabase.from('proveedores').update(cambios).eq('id', p.id);
    if (error) {
      setError(error.message);
      return;
    }
    setBlacklist(null);
    await cargar();
    setAviso(activar ? 'Proveedor agregado a lista negra.' : 'Proveedor retirado de lista negra.');
  }

  async function eliminarProveedor(p) {
    setPorEliminar(null);
    setError(null);
    const { error } = await supabase.from('proveedores').delete().eq('id', p.id);
    if (error) {
      setError(error.message);
      return;
    }
    navegar('/proveedores');
    await cargar();
    setAviso('Proveedor eliminado.');
  }

  function abrirContacto(p, canal) {
    if (canal === 'llamada' && p.telefono) {
      window.location.href = 'tel:' + p.telefono.replace(/\s+/g, '');
    } else if (canal === 'whatsapp' && p.telefono) {
      const digitos = soloDigitos(p.telefono);
      window.location.href = 'https://wa.me/' + digitos;
    } else if (canal === 'correo' && emailProveedor(p)) {
      // El envío se realiza dentro de Proveedores. El usuario no abandona la ficha.
      abrirComunicacion('seleccionados', [p.id], true);
    }
  }

  async function descargarBaseProveedores() {
    if (!puedeGestionar || exportandoBD) return;
    setExportandoBD(true);
    setError(null);
    setAviso(null);
    try {
      const datos = await consultarBaseCompletaProveedores(supabase);
      if (!datos.length) {
        setAviso('No hay proveedores registrados para descargar.');
        return;
      }
      const csv = generarCsvProveedores(datos);
      const archivo = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(archivo);
      const enlace = document.createElement('a');
      enlace.href = url;
      enlace.download = nombreArchivoProveedores();
      enlace.style.display = 'none';
      document.body.appendChild(enlace);
      try { enlace.click(); }
      finally {
        enlace.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
      setAviso('Descarga preparada: ' + datos.length + ' proveedores en CSV.');
    } catch (e) {
      setError(e?.message || 'No se pudo descargar la base de proveedores.');
    } finally {
      setExportandoBD(false);
    }
  }

  async function sincronizarGmail() {
    setSincronizando(true);
    setError(null);
    setResultadoSync(null);
    setAviso(null);

    const { data, error: e } = await supabase.functions.invoke('sincronizar-proveedores-gmail', {
      body: { origen: 'manual', limite_backfill: 6 }
    });

    if (e || !data?.ok) {
      let detalle = data?.error;
      try { if (!detalle && e?.context?.json) detalle = (await e.context.json())?.error; } catch {}
      const mensajeTecnico = String(detalle || e?.message || '');
      const falloConexion = /failed to send a request|fetch|network/i.test(mensajeTecnico);
      setError(falloConexion
        ? 'No se pudo conectar con la sincronización de Gmail. Intenta nuevamente en unos segundos.'
        : 'No se pudo completar la sincronización de Gmail. Los correos pendientes se conservan para reintentar.');
      setSincronizando(false);
      return;
    }

    await cargar({ mostrarResultado: true });
    if (data.omitida) { setAviso(data.motivo || 'Ya hay una sincronización en curso.'); setSincronizando(false); return; }
    const partes = [];
    if (data.correos_nuevos) partes.push(`${data.correos_nuevos} correo${data.correos_nuevos === 1 ? '' : 's'} nuevo${data.correos_nuevos === 1 ? '' : 's'}`);
    if (data.proveedores_nuevos_automaticos) partes.push(`${data.proveedores_nuevos_automaticos} proveedor${data.proveedores_nuevos_automaticos === 1 ? '' : 'es'} nuevo${data.proveedores_nuevos_automaticos === 1 ? '' : 's'} detectado${data.proveedores_nuevos_automaticos === 1 ? '' : 's'}`);
    if (data.correos_vinculados_automaticos) partes.push(`${data.correos_vinculados_automaticos} correo${data.correos_vinculados_automaticos === 1 ? '' : 's'} vinculado${data.correos_vinculados_automaticos === 1 ? '' : 's'} a proveedores`);
    if (data.adjuntos_guardados) partes.push(`${data.adjuntos_guardados} adjunto${data.adjuntos_guardados === 1 ? '' : 's'} guardado${data.adjuntos_guardados === 1 ? '' : 's'}`);
    if (data.proveedores_actualizados) partes.push(`${data.proveedores_actualizados} proveedor${data.proveedores_actualizados === 1 ? '' : 'es'} actualizado${data.proveedores_actualizados === 1 ? '' : 's'}`);
    if (Number.isFinite(data.correos_por_clasificar) && data.correos_por_clasificar > 0) {
      partes.push(`${data.correos_por_clasificar} correo${data.correos_por_clasificar === 1 ? '' : 's'} pendiente${data.correos_por_clasificar === 1 ? '' : 's'} de clasificar`);
      setCorreosPendientes(data.correos_por_clasificar);
    } else {
      setCorreosPendientes(0);
    }
    if (Number.isFinite(data.faltan_backfill) && data.faltan_backfill > 0) {
      partes.push(`${data.faltan_backfill} proveedor${data.faltan_backfill === 1 ? '' : 'es'} pendiente${data.faltan_backfill === 1 ? '' : 's'} de reprocesar`);
    }
    if (data.pendientes || data.errores?.length) {
      setAviso('Sincronización parcial: ' + (partes.length ? partes.join(' · ') + '. ' : '') + 'Quedan correos pendientes; vuelve a sincronizar para continuar.');
    } else {
      setAviso(partes.length ? 'Gmail actualizado: ' + partes.join(' · ') + '.' : 'Gmail revisado. Todo está al día.');
    }
    setSincronizando(false);
  }

  async function abrirArchivoCorreo(storagePath) {
    if (!storagePath) return;
    const { data, error: e } = await supabase.storage
      .from('proveedores-correo')
      .createSignedUrl(storagePath, 300);
    if (e || !data?.signedUrl) {
      setError(e?.message || 'No se pudo abrir el archivo.');
      return;
    }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  }

  if (!puedeGestionar) return <Navigate to="/inicio" replace />;

  if (id && proveedores && !seleccionado) {
    return (
      <div className="pantalla">
        <div className="cuerpo">
          <div className="aviso aviso-critico">Este registro de Agenda no existe o ya fue eliminado.</div>
          <button className="boton boton-secundario" onClick={() => navegar('/proveedores')}>Volver a Agenda</button>
        </div>
      </div>
    );
  }

  const modalComunicacion = comunicacion ? (
        <Modal>
          <ComunicacionProveedores
            perfil={perfil}
            proveedores={proveedores ?? []}
            filtrados={listaFiltrada}
            seleccionIds={comunicacion.destinatarios}
            alcanceInicial={comunicacion.alcance}
            soloDestinatario={comunicacion.soloDestinatario}
            filtros={{
              busqueda: busqueda || null,
              rubro: rubro || null,
              comuna: comuna || null,
              origen: origen || null
            }}
            enviando={enviandoComunicacion}
            onCancelar={() => setComunicacion(null)}
            onEnviar={enviarComunicacion}
          />
        </Modal>
  ) : null;

  if (seleccionado) {
    return (
      <FichaProveedor
        p={seleccionado}
        correos={correos}
        cargandoCorreos={cargandoCorreos}
        onAbrirArchivo={abrirArchivoCorreo}
        puedeEliminar={puedeEliminar}
        onVolver={() => navegar('/proveedores')}
        onEditar={() => setFormulario({ ...seleccionado })}
        onMarcarProveedor={(contactoId,marcar)=>marcarComoProveedor(seleccionado,contactoId,marcar)}
        marcandoProveedor={marcandoProveedor}
        onBlacklist={() => seleccionado.lista_negra ? cambiarListaNegra(seleccionado) : setBlacklist(seleccionado)}
        onEliminar={() => setPorEliminar(seleccionado)}
        onContacto={canal => abrirContacto(seleccionado, canal)}
        aviso={aviso}
        error={error}
        onCerrarAviso={() => setAviso(null)}
      >
        {modalComunicacion}
        {formulario && (
          <Modal>
            <FormularioProveedor inicial={formulario} onCancelar={() => setFormulario(null)} onGuardar={guardarProveedor} />
          </Modal>
        )}
        {blacklist && (
          <Modal>
            <FormularioBlacklist proveedor={blacklist} onCancelar={() => setBlacklist(null)}
                                onGuardar={datos => cambiarListaNegra(blacklist, datos)} />
          </Modal>
        )}
        {porEliminar && (
          <Confirmar
            titulo="Eliminar registro de Agenda"
            mensaje={`“${porEliminar.empresa}” y su información asociada se eliminarán definitivamente. Esta acción está reservada al superadministrador.`}
            textoConfirmar="Eliminar"
            textoCancelar="Cancelar"
            onConfirmar={() => eliminarProveedor(porEliminar)}
            onCancelar={() => setPorEliminar(null)}
          />
        )}
      </FichaProveedor>
    );
  }

  return (
    <div className="pantalla proveedores-pantalla modulo-unificado">
      <header className="encabezado modulo-cabecera">
        <div className="proveedores-intro">
          <span className="modulo-etiqueta-area">Operaciones de comunidades</span><h1 className="h3">Agenda</h1>
          <p className="chico apagado proveedores-descripcion">
            Directorio de empresas y contactos. Marca como proveedor solamente a quienes deban aparecer en los asientos contables.
          </p>
        </div>
        <div className="acciones-proveedores-cabecera ui-acciones">
          <button type="button" className="boton" onClick={() => abrirComunicacion()}>
            Nueva comunicación
          </button>
          <details className="agenda-acciones-adicionales">
            <summary className="boton boton-secundario">Más acciones</summary>
            <div className="agenda-acciones-lista" onClick={(event) => { if (event.target.closest("button")) event.currentTarget.closest("details").open = false; }}>
              <button type="button" className="boton boton-secundario" onClick={() => setFormulario({})}>
                + Empresa o contacto
              </button>
              <button type="button" className="boton boton-secundario"
                      disabled={sincronizando} onClick={() => cargar({ mostrarResultado: true })}>
                {sincronizando ? 'Actualizando…' : 'Actualizar datos'}
              </button>
              <button type="button" className="boton boton-secundario"
                      disabled={exportandoBD} onClick={descargarBaseProveedores}
                      title="Descargar todos los proveedores, incluidos los de lista negra"
                      aria-label="Descargar base completa de proveedores en CSV">
                {exportandoBD ? 'Preparando descarga…' : '↓ Descargar BD (CSV)'}
              </button>
              <button type="button" className="boton boton-secundario"
                      disabled={sincronizando} onClick={sincronizarGmail}>
                Sincronizar Gmail
              </button>
            </div>
          </details>
        </div>
        <p className="micro apagado proveedores-ultima">
          Gmail automático · Última sincronización: {syncEstado?.ultimo_exito ? fechaHora(syncEstado.ultimo_exito) : 'pendiente'}
        </p>
        {syncEstado?.ultimo_error && <p className="micro aviso-critico" role="alert">Gmail: {syncEstado.ultimo_error === '[object Object]' ? 'La última sincronización no se completó.' : syncEstado.ultimo_error}</p>}
      </header>

      <div className="cuerpo">
        <ProveedoresNavegacion />
        {error && <div className="aviso aviso-critico" style={{ marginBottom: 12 }}>{error}</div>}
        {aviso && (
          <div className="aviso aviso-ok proveedores-aviso-sync" style={{ marginBottom: 12 }}>
            <span className="crece">{aviso}</span>
            {correosPendientes > 0 && (
              <button className="boton boton-secundario" onClick={() => navegar('/proveedores/correos')}>
                Revisar correos
              </button>
            )}
            <button className="boton boton-texto" onClick={() => setAviso(null)}>Cerrar</button>
          </div>
        )}

        {proveedores && (
          <div className="tablero proveedores-resumen proveedores-resumen-tres">
            <div>
              <p className="n">{resumen.registros}</p>
              <p className="r">Registros en Agenda</p>
            </div>
            <div>
              <p className="n">{resumen.habilitados}</p>
              <p className="r">Fichas con proveedores</p>
            </div>
            <div className={resumen.listaNegra ? 'critico' : ''}>
              <p className="n">{resumen.listaNegra}</p>
              <p className="r">Lista negra</p>
            </div>
          </div>
        )}

        <div className="proveedores-busqueda-fila ui-toolbar">
          <label className="buscador-proveedores crece">
            <Icono nombre="buscar" size={20}/>
            <input value={busqueda} onChange={e => setBusqueda(e.target.value)}
                   placeholder="Buscar empresa, contacto, servicio, rubro, comuna, teléfono o correo…" />
          </label>
          <button type="button" className={'boton boton-secundario filtro-toggle' + (filtrosAbiertos ? ' activo' : '')}
                  onClick={() => setFiltrosAbiertos(x => !x)}>
            Filtros
          </button>
        </div>

        {filtrosAbiertos && (
          <div className="tarjeta proveedores-filtros ui-panel">
            <div className="campo">
              <label className="etiqueta-campo">Rubro</label>
              <select value={rubro} onChange={e => setRubro(e.target.value)}>
                <option value="">Todos los rubros</option>
                {rubros.map(x => <option key={x}>{x}</option>)}
              </select>
            </div>
            <div className="campo">
              <label className="etiqueta-campo">Comuna</label>
              <select value={comuna} onChange={e => setComuna(e.target.value)}>
                <option value="">Todas las comunas</option>
                {comunas.map(x => <option key={x}>{x}</option>)}
              </select>
            </div>
            <div className="campo">
              <label className="etiqueta-campo">Origen</label>
              <select value={origen} onChange={e => setOrigen(e.target.value)}>
                <option value="">Todos los orígenes</option>
                {origenes.map(x => <option key={x} value={x}>{x === 'correo' ? 'Correo' : 'Manual'}</option>)}
              </select>
            </div>
            <label className="marca proveedor-filtro-lista-negra">
              <input type="checkbox" checked={soloProveedores}
                     onChange={e => setSoloProveedores(e.target.checked)}/>
              <span>Solo proveedores habilitados</span>
            </label>
            <label className="marca proveedor-filtro-lista-negra">
              <input type="checkbox" checked={mostrarListaNegra}
                     onChange={e => setMostrarListaNegra(e.target.checked)} />
              <span>Incluir proveedores en lista negra</span>
            </label>
            <button type="button" className="boton boton-texto proveedores-limpiar" onClick={limpiarFiltros}>
              Limpiar filtros
            </button>
          </div>
        )}

        <div className="fila proveedores-resultado-cabecera">
          <div className="proveedores-seleccion-resumen crece">
            <span className="micro">{listaFiltrada.length} registro{listaFiltrada.length === 1 ? '' : 's'}</span>
            <span className="micro apagado">{seleccionIds.length} seleccionado{seleccionIds.length === 1 ? '' : 's'}</span>
          </div>
          <div className="proveedores-seleccion-acciones">
            <button type="button" className="boton boton-texto" disabled={!seleccionablesFiltrados.length}
                    onClick={seleccionarFiltrados}>
              Seleccionar filtrados
            </button>
            {seleccionIds.length > 0 && (
              <>
                <button type="button" className="boton boton-texto" onClick={() => setSeleccionIds([])}>
                  Limpiar selección
                </button>
                <button type="button" className="boton" onClick={() => abrirComunicacion('seleccionados')}>
                  Crear comunicación ({seleccionIds.length})
                </button>
              </>
            )}
          </div>
          <label className="micro proveedores-orden">
            Ordenar por{' '}
            <select value={orden} onChange={e => setOrden(e.target.value)} className="select-inline">
              <option value="reciente">Más reciente</option>
              <option value="empresa">Empresa</option>
              <option value="especialidad">Especialidad</option>
            </select>
          </label>
        </div>

        {proveedores === null && <p className="cargando">Cargando Agenda…</p>}
        {proveedores && listaFiltrada.length === 0 && (
          <p className="vacio">No hay registros de Agenda que coincidan con la búsqueda y filtros.</p>
        )}

        <div className="proveedores-lista-movil">
          {listaFiltrada.map(p => (
            <TarjetaProveedor key={p.id} p={p}
              seleccionado={seleccionados.has(p.id)}
              onSeleccionar={() => alternarSeleccion(p.id)}
              onAbrir={() => navegar('/proveedores/' + p.id)}
              onContacto={canal => abrirContacto(p, canal)}
              onMarcar={marcar=>marcarComoProveedor(p,null,marcar)}
              marcando={marcandoProveedor} />
          ))}
        </div>

        <div className="proveedores-tabla-wrap ui-tabla-scroll" role="region" aria-label="Tabla de proveedores, desplazamiento horizontal" tabIndex={0}>
          <table className="proveedores-tabla">
            <thead>
              <tr>
                <th className="proveedores-check-col">
                  <input type="checkbox"
                    aria-label="Seleccionar registros filtrados para comunicación"
                    checked={seleccionablesFiltrados.length > 0 && seleccionablesFiltrados.every(p => seleccionados.has(p.id))}
                    onChange={e => e.target.checked ? seleccionarFiltrados() : setSeleccionIds([])} />
                </th>
                <th>Empresa / Contacto</th>
                <th>Especialidad / Servicios</th>
                <th>Proveedor contable</th>
                <th>Cobertura</th>
                <th>Origen</th>
                <th aria-label="Acciones" />
              </tr>
            </thead>
            <tbody>
              {listaFiltrada.map(p => (
                <tr key={p.id} className={seleccionados.has(p.id) ? 'seleccionado' : ''}
                    onClick={() => navegar('/proveedores/' + p.id)}>
                  <td className="proveedores-check-col" onClick={e => e.stopPropagation()}>
                    <input type="checkbox"
                      aria-label={`Seleccionar ${p.empresa} para comunicación`}
                      disabled={p.lista_negra}
                      checked={seleccionados.has(p.id)}
                      onChange={() => alternarSeleccion(p.id)} />
                  </td>
                  <td>
                    <strong>{p.empresa}</strong>
                    <span>{p.tipo_registro==='contacto'?'Persona':(p.contacto_nombre || 'Empresa sin contacto principal')}</span>
                    {esProveedorMarcado(p)&&<span className="agenda-marcador">✓ Tiene proveedores habilitados</span>}
                    <span>{p.email || p.telefono || 'Sin datos de contacto'}</span>
                  </td>
                  <td><strong>{p.rubro || p.especialidades?.[0] || 'Sin especialidad'}</strong><span>{p.servicios || 'Sin servicios informados'}</span></td>
                  <td onClick={e=>e.stopPropagation()}>
                    <label className="agenda-marcacion-lista">
                      <input type="checkbox" checked={Boolean(p.es_proveedor)}
                        disabled={p.lista_negra||marcandoProveedor}
                        onChange={e=>marcarComoProveedor(p,null,e.target.checked)}/>
                      <span>{p.es_proveedor?'Sí':'No'}</span>
                    </label>
                  </td>
                  <td>{[p.comunas, ...(p.regiones ?? [])].filter(Boolean).join(', ') || 'Sin cobertura informada'}</td>
                  <td>
                    <span>{p.origen === 'correo' ? 'Gmail' : 'Manual'}</span>
                    {p.lista_negra && <span className="chip chip-critico">Lista negra</span>}
                  </td>
                  <td onClick={e => e.stopPropagation()}>
                    <div className="acciones-contacto-mini">
                      <button disabled={!p.telefono} onClick={() => abrirContacto(p, 'llamada')} title="Llamar" aria-label="Llamar"><Icono nombre="telefono" size={18}/></button>
                      <button disabled={!p.telefono} onClick={() => abrirContacto(p, 'whatsapp')} title="WhatsApp" aria-label="WhatsApp"><Icono nombre="whatsapp" size={18}/></button>
                      <button disabled={!emailProveedor(p)} onClick={() => abrirContacto(p, 'correo')} title="Correo" aria-label="Correo"><Icono nombre="correo" size={18}/></button>
                      <button onClick={() => navegar('/proveedores/' + p.id)} title="Ver ficha" aria-label="Ver ficha">›</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {modalComunicacion}

      {formulario && (
        <Modal>
          <FormularioProveedor inicial={formulario} onCancelar={() => setFormulario(null)} onGuardar={guardarProveedor} />
        </Modal>
      )}

      {resultadoSync && (
        <Modal>
          <div className="proveedor-modal">
            <button className="modal-cerrar" onClick={() => setResultadoSync(null)} aria-label="Cerrar">×</button>
            <div className="sync-ok">✓</div>
            <h2 className="h3" style={{ textAlign: 'center' }}>Actualización terminada</h2>
            <p className="chico apagado" style={{ textAlign: 'center', marginTop: 4 }}>
              Se actualizaron los datos disponibles del repositorio.
            </p>
            <div className="sync-resumen">
              <div><strong>{resultadoSync.revisados}</strong><span>Revisados</span></div>
              <div><strong>{resultadoSync.nuevos}</strong><span>Nuevos</span></div>
              <div><strong>{resultadoSync.actualizados}</strong><span>Actualizados</span></div>
              <div><strong>{resultadoSync.sinCambios}</strong><span>Sin cambios</span></div>
              <div><strong>{resultadoSync.excluidos}</strong><span>Lista negra</span></div>
            </div>
            <button className="boton boton-ancho" onClick={() => setResultadoSync(null)}>Aceptar</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function TarjetaProveedor({ p, seleccionado, onSeleccionar, onAbrir, onContacto, onMarcar, marcando }) {
  return (
    <article className={'tarjeta proveedor-tarjeta' + (seleccionado ? ' seleccionado' : '')}>
      <label className="proveedor-tarjeta-seleccion" onClick={e => e.stopPropagation()}>
        <input type="checkbox" disabled={p.lista_negra} checked={seleccionado}
               onChange={onSeleccionar} />
        <span>Seleccionar</span>
      </label>
      <button type="button" className="proveedor-tarjeta-principal" onClick={onAbrir}>
        <span className="crece proveedor-tarjeta-contenido">
          <strong>{p.empresa}</strong>
          {esProveedorMarcado(p)&&<small className="agenda-marcador">✓ Tiene proveedores habilitados</small>}
          <span className="proveedor-servicios-resumen">
            {p.servicios || p.notas || 'Sin descripción de servicios'}
          </span>
          <small>
            {p.rubro || 'Sin rubro'}
            {p.comunas ? ' · ' + p.comunas : ''}
            {p.contacto_nombre ? ' · ' + p.contacto_nombre : ''}
          </small>
          {p.origen === 'correo' && (
            <small className="proveedor-origen-resumen">
              Correo de origen · {fechaCorta(p.fecha_contacto)}
            </small>
          )}
        </span>
        {p.lista_negra && <span className="chip chip-critico">Lista negra</span>}
        <span className="flecha">›</span>
      </button>
      <div className="agenda-marcacion-rapida" onClick={e=>e.stopPropagation()}>
        <label>
          <input type="checkbox" checked={Boolean(p.es_proveedor)}
             disabled={p.lista_negra||marcando} onChange={e=>onMarcar(e.target.checked)}/>
          <span>Proveedor contable</span>
        </label>
      </div>
      <div className="proveedor-contactos">
        <button disabled={!p.telefono} onClick={() => onContacto('llamada')}><Icono nombre="telefono" size={18}/> Llamar</button>
        <button disabled={!p.telefono} onClick={() => onContacto('whatsapp')}>WhatsApp</button>
        <button disabled={!emailProveedor(p)} onClick={() => onContacto('correo')}><Icono nombre="correo" size={18}/> Correo</button>
      </div>
    </article>
  );
}

function FichaProveedor({ p, correos, cargandoCorreos, onAbrirArchivo, puedeEliminar, onVolver, onEditar, onMarcarProveedor, marcandoProveedor, onBlacklist, onEliminar, onContacto, aviso, error, onCerrarAviso, children }) {
  return (
    <div className="pantalla proveedor-ficha modulo-unificado">
      <header className="encabezado modulo-cabecera">
        <div className="fila" style={{ alignItems: 'flex-start', gap: 10 }}>
          <div className="crece">
            <div className="fila" style={{ gap: 8, justifyContent: 'flex-start' }}>
              <h1 className="h3" style={{ margin: 0 }}>{p.empresa}</h1>
              {p.lista_negra && <span className="chip chip-critico">Lista negra</span>}
            </div>
            <p className="chico apagado" style={{ margin: '4px 0 0' }}>
              {[p.tipo_registro==='contacto'?'Contacto':'Empresa', p.rut,p.rubro].filter(Boolean).join(' · ')}
            </p>
          </div>
          <button type="button" className="boton boton-secundario" onClick={onEditar}>Editar</button>
        </div>
        <div className="acciones-proveedor-ficha">
          <button disabled={!p.telefono} onClick={() => onContacto('llamada')}><Icono nombre="telefono" size={18}/> Llamar</button>
          <button disabled={!p.telefono} onClick={() => onContacto('whatsapp')}>WhatsApp</button>
          <button disabled={!emailProveedor(p)} onClick={() => onContacto('correo')}><Icono nombre="correo" size={18}/> Correo</button>
          {p.sitio_web && <a href={p.sitio_web.match(/^https?:/i) ? p.sitio_web : 'https://' + p.sitio_web} target="_blank" rel="noreferrer">Sitio web</a>}
        </div>
      </header>

      <div className="cuerpo">
        <ProveedoresNavegacion />
        {error && <div className="aviso aviso-critico" style={{ marginBottom: 12 }}>{error}</div>}
        {aviso && <div className="aviso aviso-ok" style={{ marginBottom: 12 }}>{aviso}<button className="boton boton-texto" onClick={onCerrarAviso}>Cerrar</button></div>}

        {p.lista_negra && (
          <div className="aviso aviso-critico proveedor-blacklist-aviso">
            <strong>Lista negra</strong>
            <span>{p.lista_negra_motivo || 'Sin motivo informado'}</span>
            {p.lista_negra_detalle && <span>{p.lista_negra_detalle}</span>}
          </div>
        )}

        <div className="proveedor-ficha-grid">
          <Seccion titulo="Clasificación de Agenda" ancho>
            <div className="agenda-roles">
              <label className={'agenda-rol'+(p.es_proveedor?' activo':'')}>
                <input type="checkbox" checked={Boolean(p.es_proveedor)}
                   disabled={marcandoProveedor||p.lista_negra}
                   onChange={e=>onMarcarProveedor(null,e.target.checked)}/>
                <span><strong>{p.tipo_registro==='contacto'?'Esta persona es proveedora':'Esta empresa es proveedora'}</strong>
                  <small>Disponible para asociar a asientos contables.</small></span>
              </label>
              {p.tipo_registro!=='contacto'&&Boolean(p.contacto_nombre?.trim())&&(
                <label className={'agenda-rol'+(p.contacto_es_proveedor?' activo':'')}>
                  <input type="checkbox" checked={Boolean(p.contacto_es_proveedor)}
                     disabled={marcandoProveedor||p.lista_negra}
                     onChange={e=>onMarcarProveedor(p.contacto_id,e.target.checked)}/>
                  <span><strong>{p.contacto_nombre} · Proveedor individual</strong>
                    <small>Se habilita independientemente de la empresa.</small></span>
                </label>
              )}
              {!p.es_proveedor && !p.contacto_es_proveedor && !(p.contactos||[]).some(c=>c.es_proveedor)&&
                <p className="micro apagado">Este registro está en Agenda, pero no aparecerá en contabilidad hasta marcar un proveedor.</p>}
            </div>
          </Seccion>
          {p.tipo_registro!=='contacto'&&<Seccion titulo="Contacto principal">
            <Dato etiqueta="Nombre" valor={p.contacto_nombre} />
            <Dato etiqueta="Cargo" valor={p.contacto_cargo} />
            <Dato etiqueta="Teléfono" valor={p.telefono} />
            <Dato etiqueta="Correo" valor={p.email} />
          </Seccion>}
          <Seccion titulo={p.tipo_registro==='contacto'?'Datos del contacto':'Datos de la empresa'}>
            <Dato etiqueta="RUT" valor={p.rut} />
            <Dato etiqueta="Especialidad" valor={p.rubro || p.especialidades?.[0]} />
            <Dato etiqueta="Origen" valor={p.origen === 'correo' ? 'Gmail' : 'Manual'} />
            <Dato etiqueta="Sitio web" valor={p.sitio_web} />
          </Seccion>

          <Seccion titulo="Servicios">
            <p className="chico proveedor-texto-largo">{p.servicios || 'Sin servicios informados.'}</p>
          </Seccion>

          <Seccion titulo="Cobertura">
            <p className="chico proveedor-texto-largo">
              {[p.comunas, ...(p.regiones ?? []), p.direccion].filter(Boolean).join(' · ') || 'Sin cobertura informada.'}
            </p>
          </Seccion>

          {(p.especialidades?.length > 0 || p.palabras_clave?.length > 0) && (
            <Seccion titulo="Especialidades y búsqueda" ancho>
              <p className="chico proveedor-texto-largo">
                {[...(p.especialidades ?? []), ...(p.palabras_clave ?? [])].join(' · ')}
              </p>
            </Seccion>
          )}

          {p.contactos?.length > 0 && (
            <Seccion titulo="Contactos adicionales" ancho>
              <div className="proveedor-historial">
                {p.contactos.map((contacto, i) => (
                  <div key={contacto.id||(contacto.email || contacto.telefono || contacto.nombre || '') + i} className="agenda-contacto-detalle">
                    <div className="agenda-contacto-descripcion">
                      <strong>{contacto.nombre || contacto.email || contacto.telefono || 'Contacto'}</strong>
                      {contacto.cargo && <p>{contacto.cargo}</p>}
                      <p>{[contacto.email, contacto.telefono].filter(Boolean).join(' · ')}</p>
                    </div>
                    <label className={'agenda-rol agenda-rol-compacto'+(contacto.es_proveedor?' activo':'')}>
                      <input type="checkbox" checked={Boolean(contacto.es_proveedor)}
                        disabled={marcandoProveedor||p.lista_negra||!contacto.id}
                        onChange={e=>onMarcarProveedor(contacto.id,e.target.checked)}/>
                      <span><strong>Proveedor</strong></span>
                    </label>
                  </div>
                ))}
              </div>
            </Seccion>
          )}

          {(p.certificaciones?.length > 0 || p.marcas?.length > 0 || p.condiciones_comerciales) && (
            <Seccion titulo="Información adicional" ancho>
              {p.certificaciones?.length > 0 && <Dato etiqueta="Certificaciones" valor={p.certificaciones.join(', ')} />}
              {p.marcas?.length > 0 && <Dato etiqueta="Marcas" valor={p.marcas.join(', ')} />}
              {p.condiciones_comerciales && <Dato etiqueta="Condiciones comerciales" valor={p.condiciones_comerciales} />}
            </Seccion>
          )}

          <Seccion titulo="Notas" ancho>
            <p className="chico proveedor-texto-largo">{p.notas || 'Sin notas.'}</p>
          </Seccion>

          <Seccion titulo="Correos y documentos" ancho>
            <Link className="boton boton-secundario" to={"/documentos?proveedor="+p.id}>Ver documentos en gestor</Link>
            {cargandoCorreos && <p className="micro apagado">Cargando correos…</p>}
            {!cargandoCorreos && correos.length === 0 && (
              <p className="micro apagado">No hay correos guardados todavía.</p>
            )}
            <div className="proveedor-correos">
              {correos.map(correo => (
                <article key={correo.id} className="proveedor-correo">
                  <div className="proveedor-correo-cabecera">
                    <strong>{correo.asunto || 'Correo sin asunto'}</strong>
                    <span className="micro apagado">{fechaHora(correo.fecha_correo)}</span>
                  </div>
                  <p className="micro apagado">
                    {[correo.remitente_nombre, correo.remitente_email].filter(Boolean).join(' · ') || 'Remitente no informado'}
                  </p>
                  {correo.snippet && <p className="chico proveedor-texto-largo">{correo.snippet}</p>}

                  <div className="proveedor-correo-archivos">
                    {correo.storage_path_eml && (
                      <button type="button" className="boton boton-secundario"
                              onClick={() => onAbrirArchivo(correo.storage_path_eml)}>
                        Correo original
                      </button>
                    )}
                    {(correo.adjuntos ?? []).filter(a => a.storage_path).map((a, i) => (
                      <button key={(a.storage_path || a.filename || '') + i} type="button"
                              className="boton boton-secundario"
                              onClick={() => onAbrirArchivo(a.storage_path)}>
                        {a.filename || 'Adjunto'}
                      </button>
                    ))}
                  </div>

                  {correo.cuerpo_texto && (
                    <details className="proveedor-correo-contenido">
                      <summary>Ver contenido del correo</summary>
                      <pre>{correo.cuerpo_texto}</pre>
                    </details>
                  )}
                </article>
              ))}
            </div>
          </Seccion>

          {p.origen === 'correo' && (
            <Seccion titulo="Origen del registro" ancho>
              <div className="proveedor-origen-correo">
                <div className="crece">
                  <strong>Creado desde correo</strong>
                  <p className="chico apagado">
                    La ficha conserva el origen del correo y los datos estructurados extraídos.
                    Los nuevos correos pueden complementar contactos, especialidades, cobertura y documentos.
                  </p>
                </div>
                {p.gmail_thread_id && (
                  <a
                    className="boton boton-secundario"
                    href={`https://mail.google.com/mail/u/0/#all/${p.gmail_thread_id}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Ver correo original
                  </a>
                )}
              </div>
            </Seccion>
          )}

        </div>

        <div className="proveedor-acciones-peligro">
          <button type="button" className={p.lista_negra ? 'boton boton-secundario' : 'boton boton-peligro'}
                  onClick={onBlacklist}>
            {p.lista_negra ? 'Quitar de lista negra' : 'Agregar a lista negra'}
          </button>
          {puedeEliminar && (
            <button type="button" className="boton boton-texto peligro" onClick={onEliminar}>
              Eliminar registro
            </button>
          )}
        </div>
      </div>
      {children}
    </div>
  );
}

function Seccion({ titulo, ancho = false, children }) {
  return (
    <section className={'tarjeta proveedor-seccion' + (ancho ? ' ancho' : '')}>
      <h2 className="etiqueta-grupo">{titulo}</h2>
      {children}
    </section>
  );
}

function Dato({ etiqueta, valor }) {
  return (
    <div className="proveedor-dato">
      <span>{etiqueta}</span>
      <strong>{valor || 'No informado'}</strong>
    </div>
  );
}

function FormularioProveedor({ inicial, onCancelar, onGuardar }) {
  const [datos, setDatos] = useState({
    id: inicial.id,
    empresa: inicial.empresa ?? '',
    tipo_registro: inicial.tipo_registro === 'contacto' ? 'contacto':'empresa',
    es_proveedor: Boolean(inicial.es_proveedor),
    contacto_es_proveedor: Boolean(inicial.contacto_es_proveedor),
    contactos: Array.isArray(inicial.contactos)?inicial.contactos:[],
    contactosEditados:false,
    lista_negra:Boolean(inicial.lista_negra),
    rut: inicial.rut ?? '',
    rubro: inicial.rubro ?? '',
    servicios: inicial.servicios ?? '',
    contacto_nombre: inicial.contacto_nombre ?? '',
    contacto_cargo: inicial.contacto_cargo ?? '',
    telefono: inicial.telefono ?? '',
    email: inicial.email ?? '',
    sitio_web: inicial.sitio_web ?? '',
    comunas: inicial.comunas ?? '',
    notas: inicial.notas ?? '',
    origen: inicial.origen ?? 'manual'
  });
  const [guardando, setGuardando] = useState(false);

  const cambiar = (campo, valor) => setDatos(d => ({ ...d, [campo]: valor }));
  const cambiarContacto=(indice,campo,valor)=>setDatos(d=>({
    ...d,contactosEditados:true,contactos:d.contactos.map((c,i)=>i===indice?{...c,[campo]:valor}:c)
  }));
  const agregarContacto=()=>setDatos(d=>({
    ...d,contactosEditados:true,contactos:[...d.contactos,{
      id:crypto.randomUUID(),nombre:'',cargo:'',email:'',telefono:'',es_proveedor:false,origen:'manual'
    }]
  }));
  const quitarContacto=indice=>setDatos(d=>({
    ...d,contactosEditados:true,contactos:d.contactos.filter((_,i)=>i!==indice)
  }));
  const valido = Boolean(datos.empresa.trim());

  async function guardar() {
    if (!valido || guardando) return;
    setGuardando(true);
    const ok = await onGuardar(datos);
    if (!ok) setGuardando(false);
  }

  return (
    <div className="proveedor-modal proveedor-formulario">
      <button className="modal-cerrar" onClick={onCancelar} aria-label="Cerrar">×</button>
      <h2 className="h3">{datos.id ? 'Editar registro de Agenda' : 'Nuevo registro de Agenda'}</h2>
      <div className="formulario-grid ui-formulario">
        <label className="campo ancho-total">
          <span className="etiqueta-campo">Tipo de registro</span>
          <select value={datos.tipo_registro}
            onChange={e=>cambiar('tipo_registro',e.target.value)}>
            <option value="empresa">Empresa</option>
            <option value="contacto">Contacto o persona</option>
          </select>
        </label>
        <div className="campo ancho-total">
          <label className="etiqueta-campo">{datos.tipo_registro==='contacto'?'Nombre del contacto *':'Nombre de la empresa *'}</label>
          <input value={datos.empresa} onChange={e => cambiar('empresa', e.target.value)}
            placeholder={datos.tipo_registro==='contacto'?'Nombre completo':'Razón social o nombre de empresa'} />
        </div>
        <label className="agenda-rol agenda-rol-formulario ancho-total">
          <input type="checkbox" checked={datos.es_proveedor}
            disabled={datos.lista_negra}
            onChange={e=>cambiar('es_proveedor',e.target.checked)}/>
          <span><strong>{datos.tipo_registro==='contacto'?'Marcar esta persona como proveedor':'Marcar esta empresa como proveedor'}</strong>
            <small>Solo los registros marcados aparecerán en asientos contables.</small></span>
        </label>
        <div className="campo">
          <label className="etiqueta-campo">RUT (opcional)</label>
          <input value={datos.rut} onChange={e => cambiar('rut', e.target.value)} placeholder="12.345.678-9" />
        </div>
        <div className="campo">
          <label className="etiqueta-campo">Rubro (opcional)</label>
          <input value={datos.rubro} onChange={e => cambiar('rubro', e.target.value)} placeholder="Mantención, aseo, ascensores…" />
        </div>
        <div className="campo ancho-total">
          <label className="etiqueta-campo">Servicios</label>
          <textarea value={datos.servicios} onChange={e => cambiar('servicios', e.target.value)} placeholder="Describe los servicios que ofrece" />
        </div>
        {datos.tipo_registro==='empresa'&&<>
        <div className="campo">
          <label className="etiqueta-campo">Contacto principal</label>
          <input value={datos.contacto_nombre} onChange={e => cambiar('contacto_nombre', e.target.value)} placeholder="Nombre del contacto" />
        </div>
        <div className="campo">
          <label className="etiqueta-campo">Cargo</label>
          <input value={datos.contacto_cargo} onChange={e => cambiar('contacto_cargo', e.target.value)} placeholder="Cargo" />
        </div>
        <label className="agenda-rol agenda-rol-formulario ancho-total">
          <input type="checkbox" checked={datos.contacto_es_proveedor}
            disabled={!datos.contacto_nombre.trim()||datos.lista_negra}
            onChange={e=>cambiar('contacto_es_proveedor',e.target.checked)}/>
          <span><strong>Marcar el contacto principal como proveedor individual</strong>
            <small>Puede ser proveedor aunque la empresa no esté marcada.</small></span>
        </label>
        </>}
        <div className="campo">
          <label className="etiqueta-campo">Teléfono</label>
          <input value={datos.telefono} onChange={e => cambiar('telefono', e.target.value)} placeholder="+56 9 1234 5678" />
        </div>
        <div className="campo">
          <label className="etiqueta-campo">Email</label>
          <input type="email" value={datos.email} onChange={e => cambiar('email', e.target.value)} placeholder="correo@empresa.cl" />
        </div>
        <div className="campo">
          <label className="etiqueta-campo">Sitio web</label>
          <input value={datos.sitio_web} onChange={e => cambiar('sitio_web', e.target.value)} placeholder="https://empresa.cl" />
        </div>
        <div className="campo">
          <label className="etiqueta-campo">Cobertura</label>
          <input value={datos.comunas} onChange={e => cambiar('comunas', e.target.value)} placeholder="Santiago, Ñuñoa, Providencia…" />
        </div>
        {datos.tipo_registro==='empresa'&&<section className="agenda-contactos-editar ancho-total">
          <div className="agenda-contactos-editar-cabecera">
            <div><strong>Contactos adicionales</strong>
              <p className="micro apagado">Cada contacto se puede habilitar como proveedor independientemente de la empresa.</p>
            </div>
            <button type="button" className="boton boton-secundario" onClick={agregarContacto}>+ Contacto</button>
          </div>
          {datos.contactos.map((contacto,i)=><div key={contacto.id||i} className="agenda-contacto-editar-fila">
            <label className="campo"><span className="etiqueta-campo">Nombre</span>
              <input value={contacto.nombre||''} onChange={e=>cambiarContacto(i,'nombre',e.target.value)}/></label>
            <label className="campo"><span className="etiqueta-campo">Correo</span>
              <input type="email" value={contacto.email||''} onChange={e=>cambiarContacto(i,'email',e.target.value)}/></label>
            <label className="campo"><span className="etiqueta-campo">Teléfono</span>
              <input value={contacto.telefono||''} onChange={e=>cambiarContacto(i,'telefono',e.target.value)}/></label>
            <label className="campo"><span className="etiqueta-campo">Cargo</span>
              <input value={contacto.cargo||''} onChange={e=>cambiarContacto(i,'cargo',e.target.value)}/></label>
            <label className="agenda-rol agenda-rol-compacto">
              <input type="checkbox" checked={Boolean(contacto.es_proveedor)} disabled={datos.lista_negra}
                onChange={e=>cambiarContacto(i,'es_proveedor',e.target.checked)}/>
              <span><strong>Proveedor</strong></span>
            </label>
            <button type="button" className="boton boton-texto" onClick={()=>quitarContacto(i)}
              aria-label={'Quitar contacto '+(contacto.nombre||String(i+1))}>Quitar</button>
          </div>)}
        </section>}
        <div className="campo ancho-total">
          <label className="etiqueta-campo">Notas</label>
          <textarea value={datos.notas} onChange={e => cambiar('notas', e.target.value)} placeholder="Información adicional…" />
        </div>
      </div>
      <div className="fila-botones">
        <button type="button" className="boton boton-secundario" onClick={onCancelar}>Cancelar</button>
        <button type="button" className="boton" disabled={!valido || guardando} onClick={guardar}>
          {guardando ? 'Guardando…' : 'Guardar en Agenda'}
        </button>
      </div>
    </div>
  );
}

function ComunicacionProveedores({
  perfil,
  proveedores,
  filtrados,
  seleccionIds,
  alcanceInicial,
  soloDestinatario = false,
  filtros,
  enviando,
  onCancelar,
  onEnviar
}) {
  const [alcance, setAlcance] = useState(soloDestinatario ? 'seleccionados' : (alcanceInicial || 'filtrados'));
  const [asunto, setAsunto] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [cc,setCc]=useState('');
  const [cco,setCco]=useState('');
  const [adjuntosCorreo,setAdjuntosCorreo]=useState([]);
  const [guardadosDriveCorreo,setGuardadosDriveCorreo]=useState({});
  const [plantillasCorreo,setPlantillasCorreo]=useState([]);
  const [plantillaElegida,setPlantillaElegida]=useState('');
  const [valoresPlantilla,setValoresPlantilla]=useState({});
  const [firmaPreview,setFirmaPreview]=useState(null);
  const [incluirTelefono, setIncluirTelefono] = useState(Boolean(perfil?.telefono));
  useEffect(()=>{
    let activo=true;
    Promise.all([
      supabase.from('plantillas_correo_crm')
        .select('id,nombre,asunto,cuerpo,categoria,uso,codigo,etapa_crm').eq('activa',true).eq('categoria','Proveedores').order('nombre'),
      supabase.from('firmas_correo').select('*').eq('usuario_id',perfil?.id).maybeSingle()
    ]).then(([plantillas,firma])=>{
      if(!activo)return;
      if(!plantillas.error)setPlantillasCorreo(plantillas.data||[]);
      if(!firma.error)setFirmaPreview(firma.data);
    });
    return ()=>{activo=false;};
  },[perfil?.id]);
  function elegirPlantilla(id){
    setPlantillaElegida(id);
    setValoresPlantilla({});
    const plantilla=plantillasCorreo.find(x=>x.id===id);
    if(!plantilla)return;
    // La personalización de contacto y saludo depende de cada proveedor.
    // El cuerpo ya recibe saludo y firma en el servidor: no duplicarlos.
    setAsunto(plantilla.asunto||'');
    setMensaje((plantilla.cuerpo||'').replace(/^\s*\{\{\s*saludo\s*\}\}\s*\{\{\s*nombre\s*\}\}\s*[:,]?\s*/i,'').trim());
  }
  const seleccion = useMemo(() => new Set(seleccionIds), [seleccionIds]);

  const candidatos = useMemo(() => {
    if (soloDestinatario) return proveedores.filter(p => seleccion.has(p.id));
    if (alcance === 'todos') return proveedores;
    if (alcance === 'seleccionados') return proveedores.filter(p => seleccion.has(p.id));
    return filtrados;
  }, [alcance, proveedores, filtrados, seleccion, soloDestinatario]);

  const resumen = useMemo(() => {
    const listaNegra = candidatos.filter(p => p.lista_negra).length;
    const sinCorreo = candidatos.filter(p => !p.lista_negra && !emailProveedor(p)).length;
    const enviables = candidatos.filter(p => !p.lista_negra && emailProveedor(p));
    return { listaNegra, sinCorreo, enviables, total: candidatos.length };
  }, [candidatos]);

  const ejemplo = resumen.enviables[0] || candidatos[0] || null;
  const erroresBorrador=validarBorradorCorreo(asunto,mensaje);
  const pendientesPlantilla=pendientesCorreo(asunto,mensaje).variables;
  const copias=prepararCopias(cc,cco);
  const puedeEnviar = asunto.trim() && mensaje.trim() && resumen.enviables.length > 0 &&
    !enviando && erroresBorrador.length===0 && copias.errores.length===0;

  async function confirmar() {
    if (!puedeEnviar) return;
    await onEnviar({
      proveedor_ids: candidatos.map(p => p.id),
      alcance,
      filtros: alcance === 'filtrados' ? filtros : {},
      asunto: asunto.trim(),
      mensaje: mensaje.trim(),
      incluir_telefono: incluirTelefono,
      cc:copias.cc,cco:copias.cco,
      adjuntos:adjuntosCorreo,
      guardar_drive:adjuntosCorreo.filter(ref=>guardadosDriveCorreo[ref]?.carpeta_id).map(ref=>({
        ref,carpeta_id:guardadosDriveCorreo[ref].carpeta_id,
        operacion_id:guardadosDriveCorreo[ref].operacion_id
      }))
    });
  }

  return (
    <div className="proveedor-modal proveedor-comunicacion-modal">
      <button className="modal-cerrar" onClick={onCancelar} aria-label="Cerrar">×</button>

      <div className="comunicacion-cabecera">
        <div>
          <span className="micro apagado">Proveedores</span>
          <h2 className="h3">Nueva comunicación</h2>
          <p className="chico apagado">
            Se enviará un correo individual a cada proveedor y el envío quedará registrado.
          </p>
        </div>
      </div>

      <section className="comunicacion-alcance">
        <span className="etiqueta-campo">Destinatarios</span>
        <div className="comunicacion-alcance-opciones">
          <button type="button" className={alcance === 'seleccionados' ? 'activo' : ''}
                  disabled={!seleccionIds.length}
                  onClick={() => setAlcance('seleccionados')}>
            <strong>{seleccionIds.length}</strong>
            <span>Seleccionados</span>
          </button>
          {!soloDestinatario && <button type="button" className={alcance === 'filtrados' ? 'activo' : ''}
                  onClick={() => setAlcance('filtrados')}>
            <strong>{filtrados.length}</strong>
            <span>Filtrados</span>
          </button>}
          {!soloDestinatario && <button type="button" className={alcance === 'todos' ? 'activo' : ''}
                  onClick={() => setAlcance('todos')}>
            <strong>{proveedores.length}</strong>
            <span>Todos</span>
          </button>}
        </div>

        <div className="comunicacion-resumen-destinatarios">
          <div><strong>{resumen.enviables.length}</strong><span>Con correo</span></div>
          <div><strong>{resumen.sinCorreo}</strong><span>Sin correo</span></div>
          <div><strong>{resumen.listaNegra}</strong><span>Lista negra</span></div>
        </div>
        {resumen.listaNegra > 0 && (
          <p className="micro apagado comunicacion-nota">
            Los proveedores en lista negra se registran como omitidos y nunca reciben la comunicación.
          </p>
        )}
      </section>

      <section className="comunicacion-editor">
        <CopiasCorreo cc={cc} cco={cco} onCC={setCc} onCCO={setCco} errores={copias.errores}/>
        {(copias.cc.length>0||copias.cco.length>0)&&resumen.enviables.length>1&&
          <p className="micro apagado" role="status">Atención: se enviará una copia a cada dirección CC/CCO por cada uno de los {resumen.enviables.length} correos independientes.</p>}
        <SelectorPlantillaCorreo plantillas={plantillasCorreo} value={plantillaElegida} onChange={elegirPlantilla} disabled={enviando}/>
        <p className="micro apagado">
          El mismo motor de CRM utiliza la firma y el seguimiento.{' '}
          <Link to="/plantillas-correo?categoria=Proveedores">Administrar plantillas de Proveedores</Link>.
          <span> También puedes <Link target="_blank" rel="noopener noreferrer" to="/documentos?origen=correo">abrir el gestor documental</Link> para consultar informes sin cerrar esta comunicación.</span>
        </p>
        <label className="campo">
          <span className="etiqueta-campo">Asunto</span>
          <input value={asunto} maxLength={200}
                 onChange={e => setAsunto(e.target.value)}
                 placeholder="Ej.: Solicitud de disponibilidad para mantención" />
        </label>

        <label className="campo">
          <span className="etiqueta-campo">Mensaje</span>
          <textarea rows={8} value={mensaje}
                    onChange={e => setMensaje(e.target.value)}
                    placeholder="Escribe la comunicación general. El saludo y la firma se agregan automáticamente." />
        </label>

        {pendientesPlantilla.length>0&&<section className="tarjeta selector-plantilla-correo" aria-label="Datos pendientes de la plantilla">
          <strong>Completar datos de la plantilla</strong>
          <p className="chico apagado">Completa solo los datos comunes a todos los destinatarios de esta comunicación.</p>
          {pendientesPlantilla.map(variable=><label key={variable} className="campo"><span className="etiqueta-campo">{variable.replaceAll('_',' ')}</span>
            <input value={valoresPlantilla[variable]||''} onChange={e=>setValoresPlantilla(v=>({...v,[variable]:e.target.value}))}/></label>)}
          <button type="button" className="boton boton-secundario" onClick={()=>{setAsunto(t=>rellenarVariablesCorreo(t,valoresPlantilla));setMensaje(t=>rellenarVariablesCorreo(t,valoresPlantilla));setValoresPlantilla({});}}>Aplicar datos al correo</button>
        </section>}
        <AdjuntosCorreo seleccion={adjuntosCorreo} onChange={setAdjuntosCorreo}
          usuarioId={perfil?.id} guardadosDrive={guardadosDriveCorreo}
          onGuardarChange={setGuardadosDriveCorreo}
          onInsertarEnlace={url=>setMensaje(m=>[m.trim(),'Documento para descarga segura: '+url].filter(Boolean).join('\n\n'))}/>
        {erroresBorrador.map((aviso,i)=><p className="chico pipeline-correo-error" role="alert" key={i}>{aviso}</p>)}
        <div className="comunicacion-ayuda">
          <strong>Personalización automática</strong>
          <p>
            Si existe contacto, el correo comienza por su nombre. Si no, utiliza el nombre de la empresa.
            La firma identifica al usuario que realiza el envío.
          </p>
        </div>

        {perfil?.telefono && (
          <label className="marca comunicacion-telefono">
            <input type="checkbox" checked={incluirTelefono}
                   onChange={e => setIncluirTelefono(e.target.checked)} />
            <span>Incluir mi teléfono en la firma</span>
          </label>
        )}
      </section>

      <section className="comunicacion-vista-previa">
        <span className="etiqueta-campo">Vista previa</span>
        <div className="tarjeta">
          <strong>{ejemplo ? saludoProveedor(ejemplo) : 'Estimados,'}</strong>
          <p>{mensaje.trim() || 'Tu mensaje aparecerá aquí.'}</p>
          {firmaPreview?.activa===false
            ? <p className="micro apagado">Firma desactivada desde Mi cuenta</p>
            : <div className="comunicacion-firma comunicacion-firma-horizontal">
                {firmaPreview?.logo_path&&<img alt="Logo de firma"
                  src={supabase.storage.from('firmas-correo').getPublicUrl(firmaPreview.logo_path).data.publicUrl}
                  style={{maxWidth:130,maxHeight:75,objectFit:'contain'}}/>}
                <div style={{display:'grid',gap:3}}>
                  <span>Saludos cordiales,</span>
                  <strong>{firmaPreview?.nombre||perfil?.nombre||'Equipo Coproactiva'}</strong>
                  {firmaPreview?.cargo&&<span>{firmaPreview.cargo}</span>}
                  <span>{firmaPreview?.empresa??'Coproactiva Administración SpA'}</span>
                  {incluirTelefono&&(firmaPreview?.telefono||perfil?.telefono)&&
                    <span>{firmaPreview?.telefono||perfil?.telefono}</span>}
                  <span>{firmaPreview?.correo??'contacto@coproactiva.cl'}</span>
                  <span>{firmaPreview?.web??'www.coproactiva.cl'}</span>
                </div>
              </div>}
        </div>
      </section>

      <div className="comunicacion-confirmacion">
        <div>
          <strong>{resumen.enviables.length} destinatario{resumen.enviables.length === 1 ? '' : 's'} efectivo{resumen.enviables.length === 1 ? '' : 's'}</strong>
          <span>Cada proveedor recibe un correo independiente{adjuntosCorreo.length ? ' con '+adjuntosCorreo.length+' adjunto(s) físico(s)' : ''}.</span>
        </div>
        <div className="fila-botones">
          <button type="button" className="boton boton-secundario" disabled={enviando} onClick={onCancelar}>
            Cancelar
          </button>
          <button type="button" className="boton" disabled={!puedeEnviar} onClick={confirmar}>
            {enviando ? 'Enviando…' : `Enviar ${resumen.enviables.length} correo${resumen.enviables.length === 1 ? '' : 's'}`}
          </button>
        </div>
      </div>
    </div>
  );
}

function FormularioBlacklist({ proveedor, onCancelar, onGuardar }) {
  const [motivo, setMotivo] = useState('');
  const [detalle, setDetalle] = useState('');
  return (
    <div className="proveedor-modal proveedor-blacklist-modal">
      <button className="modal-cerrar" onClick={onCancelar} aria-label="Cerrar">×</button>
      <span className="lista-negra-icono" aria-hidden="true"><Icono nombre="bloqueado" size={21}/></span>
      <h2 className="h3">Agregar a lista negra</h2>
      <p className="chico apagado">
        {proveedor.empresa} no aparecerá en las búsquedas normales. El motivo quedará registrado en su ficha.
      </p>
      <div className="campo">
        <label className="etiqueta-campo">Motivo *</label>
        <select value={motivo} onChange={e => setMotivo(e.target.value)}>
          <option value="">Seleccionar motivo</option>
          {MOTIVOS_LISTA_NEGRA.map(x => <option key={x}>{x}</option>)}
        </select>
      </div>
      <div className="campo">
        <label className="etiqueta-campo">Observaciones</label>
        <textarea value={detalle} onChange={e => setDetalle(e.target.value)} placeholder="Describe brevemente el motivo…" />
      </div>
      <div className="fila-botones">
        <button className="boton boton-secundario" onClick={onCancelar}>Cancelar</button>
        <button className="boton boton-peligro" disabled={!motivo}
                onClick={() => onGuardar({ motivo, detalle })}>
          Agregar a lista negra
        </button>
      </div>
    </div>
  );
}

function Modal({ children }) {
  return <div className="proveedor-modal-fondo" role="dialog" aria-modal="true">{children}</div>;
}

