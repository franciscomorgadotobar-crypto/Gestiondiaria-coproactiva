import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useSesion } from '../../lib/sesion';
import { inicioSegunArea } from '../../lib/area';
import { AvisoConexion } from '../../lib/estado';
import CampoPunto from '../../componentes/CampoPunto';
import GenerarActa from '../../componentes/GenerarActa';
import DocumentoDriveActa from '../../componentes/DocumentoDriveActa';
import { respondidoActa, visibleSegunCondicion } from '../../lib/actaRecepcion';
import { informeHtml, imprimirInforme } from '../../lib/informe';
import { comprimir, hayConexion, sincronizar } from '../../lib/sincronizacion';
import {
  nuevoId, leerControl, guardarControl, leerItems, fusionarItems, guardarItem,
  leerFotosDeControl, guardarFoto, borrarFoto, encolar
} from '../../lib/local';
import { opcionesDe, nivelPosible } from '../../lib/opciones';
import { criteriosDe, OPCIONES_CRITERIO, evidenciaDeCriterio, pendienteCriterio } from '../../lib/criterios';
import { useVolverGlobal } from '../../lib/navegacion';
import DialogoCampos from '../../componentes/DialogoCampos';
import DriveArchivos from '../../componentes/DriveArchivos';
import Campana from '../../componentes/Campana';
import Icono from '../../componentes/Icono';
import MotorAvances from '../../componentes/MotorAvances';
import {agruparAvances,ordenarAvances,resumenAvances,primerPendienteAvances,bloqueadoPorSecuencia} from '../../lib/motorAvances';

const ESTADOS = [
  ['cumple', 'Conforme'],
  ['observacion', 'Observa'],
  ['critico', 'Crítico']
];

/* Un punto está respondido según su tipo: los de estado por su estado, los de
 * foto por tener una fotografía adjunta, los de opciones por la opción elegida
 * y su evidencia si la exige, los demás por tener respuesta.
 *
 * El de foto es aparte porque no escribe en `respuesta` -la fotografía misma
 * es la respuesta-, y antes eso se leía como "siempre respondido" apenas
 * existía el punto, sin importar si alguien había sacado la foto o no: un
 * levantamiento podía marcarse completo con puntos de foto vacíos.
 *
 * Va fuera del componente a propósito: `categorias` la usa dentro de un useMemo,
 * que corre durante el render, así que una constante declarada más abajo estaría
 * en zona muerta y dejaría la pantalla en blanco. */
function respondido(i, tieneFoto) {
  const acta = respondidoActa(i);
  if (acta !== null) return acta;
  if (i.tipo_ingreso === 'foto') return tieneFoto(i.id);
  if (!i.tipo_ingreso || i.tipo_ingreso === 'estado') return i.estado !== 'sin_evaluar';
  if (i.tipo_ingreso === 'opciones') {
    if (criteriosDe(i.config).length && !i.respuesta?.opcion) {
      return !pendienteCriterio(i, criterioId => tieneFoto(i.id, criterioId));
    }
    return Boolean(i.respuesta?.opcion) && !evidenciaPendiente(i, tieneFoto);
  }
  return i.respuesta != null;
}

/* Qué evidencia pide la opción elegida en un punto de tipo opciones, según la
 * plantilla: 'ninguna', 'comentario' o 'comentario_foto'. En un punto sin
 * fotos, la foto no se puede pedir y queda en comentario. */
function evidenciaElegida(i) {
  const elegida = i.respuesta?.opcion;
  if (!elegida || i.tipo_ingreso !== 'opciones') return 'ninguna';
  const op = opcionesDe(i.config).find(o => o.texto === elegida);
  return nivelPosible(op?.evidencia ?? 'ninguna', (i.config?.origen ?? 'ambas') !== 'ninguna');
}

/* Si la opción elegida pide evidencia y todavía falta. Mientras falte, el
 * punto no cuenta como respondido y el levantamiento no se envía, aunque el
 * punto sea opcional: la respuesta ya se dio y sin su respaldo no vale. */
function evidenciaPendiente(i, tieneFoto) {
  if (criteriosDe(i.config).length && !i.respuesta?.opcion) {
    const tieneRespuestas = Object.values(i.respuesta?.criterios ?? {}).some(x => x?.opcion);
    return tieneRespuestas && pendienteCriterio(i, criterioId => tieneFoto(i.id, criterioId));
  }
  const evidencia = evidenciaElegida(i);
  if (evidencia === 'ninguna') return false;
  const sinComentario = !(i.nota ?? '').trim();
  const sinFoto = evidencia === 'comentario_foto' && !tieneFoto(i.id);
  return sinComentario || sinFoto;
}

export default function Levantamiento() {
  const { id } = useParams();
  const navegar = useNavigate();
  const { perfil } = useSesion();
  useVolverGlobal(() => navegar(inicioSegunArea()));

  const [control, setControl] = useState(null);
  const [items, setItems] = useState([]);
  const [fotos, setFotos] = useState([]);
  const [error, setError] = useState(null);
  const [ubicando, setUbicando] = useState(false);
  const [finalizando, setFinalizando] = useState(false);
  const [excepcionCheckIn, setExcepcionCheckIn] = useState(null);
  const [pedirExcepcionCheckIn, setPedirExcepcionCheckIn] = useState(false);
  const [autorizandoExcepcion, setAutorizandoExcepcion] = useState(false);
  const [abierta, setAbierta] = useState(null);   // categoría desplegada
  // null = índice de preguntas; número = pregunta individual abierta.
  // Así cada categoría siempre entra primero por su lista y nunca salta
  // directamente a una pregunta.
  const [paso, setPaso] = useState(null);
  const [pausas, setPausas] = useState([]);
  const [pedirMotivoPausa, setPedirMotivoPausa] = useState(false);

  /* Primero el teléfono, después el servidor. Al revés, entrar a un
   * levantamiento en un subterráneo mostraría una pantalla vacía mientras la
   * petición agoniza contra una red que no está. */
  useEffect(() => {
    let vigente = true;
    setExcepcionCheckIn(null);

    (async () => {
      const [c, i, f] = await Promise.all([
        leerControl(id), leerItems(id), leerFotosDeControl(id)
      ]);
      if (!vigente) return;
      if (c) {
        setControl(c);
        if (c.checkin_excepcion) setExcepcionCheckIn(c.checkin_excepcion);
      }
      if (i.length) setItems(ordenarAvances(i));
      setFotos(f);

      if (!hayConexion()) {
        if (!c) setError('Este levantamiento no está descargado y no hay señal.');
        return;
      }

      const [rc, ri, rp, ra, re] = await Promise.all([
        supabase
          .from('controles_con_avance')
          .select('id, comunidad_id, prospecto_id, estado, periodo, programado_para, checkin_en, checkin_precision, creado_en, reabierto_en, motivo_reapertura, destino_nombre, destino_direccion, destino_comuna, destino_tipo, secuencial, plantilla_nombre, responsable_nombre')
          .eq('id', id)
          .maybeSingle(),
        supabase
          .from('control_items')
          .select('id, grupo, texto, ayuda, orden, estado, nota, respuesta, tipo_ingreso, config, requiere_foto, es_critico, obligatorio, plantilla_item_id')
          .eq('control_id', id)
          .order('orden'),
        supabase
          .from('control_pausas')
          .select('*')
          .eq('control_id', id)
          .order('pausado_en', { ascending: false }),
        supabase
          .from('adjuntos')
          .select('id, control_item_id, criterio_id, clase, storage_path, firmante_nombre, firmante_rut, descripcion, orden, tomada_en')
          .eq('control_id', id),
        supabase
          .from('control_checkin_excepciones')
          .select('control_id,autorizado_por,autorizado_en,motivo')
          .eq('control_id', id)
          .maybeSingle()
      ]);
      if (!vigente) return;
      if (rp.data) setPausas(rp.data);

      if (rc.error) { if (!c) setError(rc.error.message); return; }
      if (!rc.data) { if (!c) setError('Este levantamiento no existe o no tienes acceso.'); return; }

      if (re.error) console.warn('No se pudo consultar la excepción de check-in', re.error);
      const excepcionActual = re.error ? c?.checkin_excepcion ?? null : re.data ?? null;
      setExcepcionCheckIn(excepcionActual);
      const controlActual = { ...rc.data, checkin_excepcion: excepcionActual };
      setControl(controlActual);
      await guardarControl(controlActual);

      if (ri.data) {
        await fusionarItems(id, ri.data);
        const frescos = await leerItems(id);
        if (vigente) setItems(ordenarAvances(frescos));
      }

      /* Las fotos que este teléfono no tomó no están en su IndexedDB: viven
       * solo en el bucket. Sin esto, revisar un levantamiento desde otro
       * teléfono -o el mismo, después de un tiempo- mostraba el punto
       * marcado como evaluado pero sin ninguna fotografía que mostrar, como
       * si se hubiera perdido evidencia que en realidad sí estaba subida. */
      const idsLocales = new Set(f.map(x => x.id));
      const remotas = (ra.data ?? []).filter(a => !idsLocales.has(a.id));
      if (remotas.length) {
        const { data: firmadas } = await supabase.storage
          .from('evidencia')
          .createSignedUrls(remotas.map(a => a.storage_path), 3600);

        const porRuta = new Map((firmadas ?? []).map(u => [u.path, u.signedUrl]));
        const reconstruidas = remotas
          .filter(a => porRuta.has(a.storage_path))
          .map(a => ({
            id: a.id,
            control_id: id,
            control_item_id: a.control_item_id,
            criterio_id: a.criterio_id ?? null,
            clase: a.clase,
            url: porRuta.get(a.storage_path),
            descripcion: a.descripcion,
            firmante_nombre: a.firmante_nombre,
            firmante_rut: a.firmante_rut,
            orden: a.orden ?? 0,
            tomada_en: a.tomada_en,
            pendiente: 0
          }));
        if (vigente && reconstruidas.length) {
          setFotos(xs => {
            const ids = new Set(xs.map(x => x.id));
            const nuevas = reconstruidas.filter(r => !ids.has(r.id));
            return nuevas.length ? [...xs, ...nuevas] : xs;
          });
        }
      }
    })().catch(e => vigente && setError(e.message));

    return () => { vigente = false; };
  }, [id]);

  const fotosDe = itemId => fotos
    .filter(f => f.control_item_id === itemId && f.clase !== 'firma')
    .sort((a, b) => a.orden - b.orden);

  /* Si un punto de tipo foto está respondido: su respuesta no vive en
   * `respuesta` como los demás tipos, es la fotografía misma. Sin esto, un
   * punto foto se contaba como evaluado por el solo hecho de existir, aunque
   * nadie hubiera tomado la foto. */
  const tieneFoto = (itemId, criterioId = null) => fotosDe(itemId)
    .some(f => criterioId == null || String(f.criterio_id ?? '') === String(criterioId));

  /* El recorrido tiene una secuencia -se entra por el acceso y se termina en la
   * azotea- y el orden de las categorías la refleja.
   *
   * Depende también de `fotos`: un punto tipo foto cambia de evaluado a no
   * evaluado según haya o no una fotografía, y sin esa dependencia el avance
   * no se movía al sacar la foto hasta que algo más disparara el recálculo. */
  const visibles = useMemo(() => items.filter(i => visibleSegunCondicion(i, items)), [items]);
  const esActa = items.some(i => i.config?.clave === 'modalidad' && i.config?.acta === true);

  // Solo cuentan los puntos visibles: una pregunta condicionada a otra
  // modalidad del acta no queda pendiente ni suma al avance.
  const categorias = useMemo(() => agruparAvances(items.filter(i => visibleSegunCondicion(i, items)), {
    grupo: i => i.grupo,
    completado: i => respondido(i, tieneFoto),
    critico: i => i.estado === 'critico'
  }), [items, fotos]);

  const {completados: evaluados, porcentaje: pct} = resumenAvances(visibles, {
    completado: i => respondido(i, tieneFoto),
    avance: () => 0
  });

  /* Con la plantilla en modo secuencial no basta con impedir saltar puntos
   * dentro de una categoría: hay que impedir abrir una categoría posterior
   * mientras quede algo pendiente en una anterior. Esta es esa primera
   * categoría con algo por responder -o -1 si ya está todo evaluado-. */
  const primeraCategoriaPendiente = useMemo(
    () => primerPendienteAvances(categorias, cat => cat.evaluados === cat.items.length),
    [categorias]
  );

  // Al entrar a un levantamiento secuencial, abrir la primera categoría
  // pendiente, pero mostrando su índice. La pregunta se abre solo cuando la
  // persona la elige explícitamente desde la lista.
  const partioSecuencial = useRef(false);
  useEffect(() => {
    if (partioSecuencial.current) return;
    if (!control?.secuencial || categorias.length === 0) return;
    partioSecuencial.current = true;
    const i = primeraCategoriaPendiente === -1 ? 0 : primeraCategoriaPendiente;
    const cat = categorias[i];
    setAbierta(cat.nombre);
    setPaso(null);
  }, [control, categorias, primeraCategoriaPendiente, fotos]);
  const faltantes = visibles.length - evaluados;

  /* Lo que de verdad impide enviar. `faltantes` cuenta todo -incluye lo
   * opcional- porque el avance de arriba tiene que mostrar cuánto se
   * contestó de verdad. Enviar es otra pregunta: solo lo obligatorio puede
   * trabar el botón; un punto marcado como opcional en la plantilla se puede
   * dejar en blanco y el levantamiento igual se manda. */
  const pendientesObligatorios = visibles.filter(
    i => i.obligatorio !== false && !respondido(i, tieneFoto) && !evidenciaPendiente(i, tieneFoto)
  );

  // Respondidos con una opción que exige evidencia, pero sin ella todavía.
  const sinEvidencia = visibles.filter(i => evidenciaPendiente(i, tieneFoto));

  /* La plantilla puede exigir fotografía en un punto. Esa exigencia se copió al
   * levantamiento, así que acá se puede hacer cumplir: sin la foto no se envía.
   * Una exigencia declarada que nadie aplica es peor que no tenerla. */
  const sinFoto = visibles.filter(i => i.requiere_foto && !tieneFoto(i.id));

  // ------------------------------------------------------------- Check-in

  async function autorizarSinCheckIn({ motivo }) {
    const razon = String(motivo ?? '').trim();
    if (razon.length < 12 || razon.length > 500) {
      setError('El motivo debe contener entre 12 y 500 caracteres.');
      return;
    }
    if (!hayConexion()) {
      setError('Conéctate a Internet para autorizar esta excepción administrativa.');
      return;
    }
    if (perfil?.rol !== 'superadmin' || !control || control.checkin_en) {
      setError('Esta autorización solo puede realizarla un superadministrador.');
      return;
    }
    setAutorizandoExcepcion(true);
    setError(null);
    try {
      const { data, error: errorAutorizacion } = await supabase.rpc('autorizar_control_sin_checkin', {
        p_control_id: id,
        p_motivo: razon
      });
      if (errorAutorizacion) throw errorAutorizacion;
      const autorizacion = Array.isArray(data) ? data[0] : null;
      if (!autorizacion?.autorizado_en) throw new Error('No se recibió confirmación de la autorización.');
      const actualizado = { ...control, checkin_excepcion: autorizacion };
      setExcepcionCheckIn(autorizacion);
      setControl(actualizado);
      await guardarControl(actualizado);
      setPedirExcepcionCheckIn(false);
    } catch (e) {
      setError(e.message || 'No se pudo autorizar la excepción de check-in.');
    } finally {
      setAutorizandoExcepcion(false);
    }
  }

  function hacerCheckIn() {
    if (!navigator.geolocation) {
      setError('Este teléfono no permite obtener la ubicación.');
      return;
    }
    setUbicando(true);
    navigator.geolocation.getCurrentPosition(
      async pos => {
        const { latitude, longitude, accuracy } = pos.coords;
        const cambios = {
          estado: 'en_curso',
          checkin_en: new Date().toISOString(),
          checkin_lat: latitude,
          checkin_lng: longitude,
          checkin_precision: accuracy
        };
        const actualizado = { ...control, ...cambios };
        setControl(actualizado);
        setUbicando(false);
        await guardarControl(actualizado);
        await encolar({ tipo: 'control', id, cambios });
        sincronizar();
      },
      err => {
        setUbicando(false);
        setError(
          err.code === err.PERMISSION_DENIED
            ? 'Falta permiso de ubicación. Actívalo para poder registrar el check-in.'
            : 'No se pudo obtener la ubicación. Inténtalo de nuevo.'
        );
      },
      // El GPS bajo losa demora. 25 segundos da margen sin que la espera se
      // vuelva eterna; una posición de red imprecisa sirve más que ninguna.
      { enableHighAccuracy: true, timeout: 25000, maximumAge: 0 }
    );
  }

  // ----------------------------------------------------------- Pausar

  /* Pausar deja el levantamiento donde está y registra por qué. Lo evaluado no
   * se toca: al volver, el recorrido sigue desde donde iba. El motivo no es
   * burocracia - tres levantamientos pausados porque nadie tenía la llave del
   * subterráneo son un hallazgo de la administración. */
  async function pausar(motivo) {
    setPedirMotivoPausa(false);
    const pos = await posicionActual();
    const fila = {
      id: nuevoId(),
      control_id: id,
      pausado_en: new Date().toISOString(),
      pausado_por: perfil?.id ?? null,
      motivo: motivo?.trim() || null,
      lat: pos?.lat ?? null,
      lng: pos?.lng ?? null,
      reanudado_en: null
    };

    const actualizado = { ...control, estado: 'pausado' };
    setControl(actualizado);
    setPausas(xs => [fila, ...xs]);
    await guardarControl(actualizado);
    await encolar({ tipo: 'pausa', fila });
    await encolar({ tipo: 'control', id, cambios: { estado: 'pausado' } });
    sincronizar();
    navegar(inicioSegunArea());
  }

  async function reanudar() {
    const abiertaAhora = pausas.find(p => !p.reanudado_en);
    const actualizado = { ...control, estado: 'en_curso' };
    setControl(actualizado);
    await guardarControl(actualizado);

    if (abiertaAhora) {
      const cerrada = { ...abiertaAhora, reanudado_en: new Date().toISOString() };
      setPausas(xs => xs.map(p => (p.id === cerrada.id ? cerrada : p)));
      await encolar({ tipo: 'pausa', fila: cerrada });
    }
    await encolar({ tipo: 'control', id, cambios: { estado: 'en_curso' } });
    sincronizar();
  }

  // ----------------------------------------------------- Evaluar y anotar

  async function marcar(item, estado) {
    const nuevo = item.estado === estado ? 'sin_evaluar' : estado;
    const cambios = {
      estado: nuevo,
      evaluado_en: nuevo === 'sin_evaluar' ? null : new Date().toISOString()
    };
    const actualizado = { ...item, ...cambios, pendiente: true };

    setItems(xs => xs.map(x => (x.id === item.id ? actualizado : x)));
    await guardarItem(actualizado);
    await encolar({ tipo: 'item', id: item.id, cambios });
    sincronizar();
  }

  async function guardarNota(item, nota) {
    const actualizado = { ...item, nota, pendiente: true };
    setItems(xs => xs.map(x => (x.id === item.id ? actualizado : x)));
    await guardarItem(actualizado);
    await encolar({ tipo: 'item', id: item.id, cambios: { nota } });
    sincronizar();
  }

  /* Las respuestas de los demás tipos viajan por el mismo camino que el estado:
   * al teléfono primero, a la cola después. La firma trae además un blob, que
   * se guarda como adjunto de clase 'firma'. */
  async function guardarRespuesta(item, respuesta) {
    if (respuesta?.blob) {
      const { blob, ...resto } = respuesta;
      // Si ya había una firma para este punto, se reemplaza en el mismo
      // registro en vez de crear uno nuevo. Con un id nuevo cada vez, firmar
      // de nuevo por un error de trazo dejaba la firma anterior huérfana,
      // subida igual y visible dos veces en el informe.
      const anterior = fotos.find(f => f.control_item_id === item.id && f.clase === 'firma');
      const firma = {
        id: anterior?.id ?? nuevoId(),
        control_id: id,
        control_item_id: item.id,
        comunidad_id: control.comunidad_id,
        clase: 'firma',
        blob,
        firmante_nombre: resto.firmante_nombre ?? null,
        firmante_rut: resto.firmante_rut ?? null,
        tomada_en: new Date().toISOString(),
        orden: 0,
        subida_por: perfil?.id ?? null,
        pendiente: 1
      };
      await guardarFoto(firma);
      setFotos(xs => [...xs.filter(f => !(f.control_item_id === item.id && f.clase === 'firma')), firma]);
      await encolar({ tipo: 'foto', id: firma.id, control_id: id });
      respuesta = resto;
    }

    const actualizado = { ...item, respuesta, pendiente: true };
    setItems(xs => xs.map(x => (x.id === item.id ? actualizado : x)));
    await guardarItem(actualizado);
    await encolar({ tipo: 'item', id: item.id, cambios: { respuesta } });
    sincronizar();
  }

  // ---------------------------------------------------------------- Fotos

  /* `archivos` llega ya copiado a un array por quien llama. La FileList de un
   * <input type=file> es una vista viva: al limpiar el input para poder volver
   * a fotografiar lo mismo, la lista se vacía, y cualquier lectura posterior no
   * encuentra nada. Copiarla antes de tocar el input es obligatorio.
   *
   * La foto se guarda de inmediato y las coordenadas se agregan después. Al
   * revés -esperando primero al GPS- la interfaz queda muda varios segundos
   * después de disparar la cámara, y da la impresión de que no guardó. */
  async function agregarFotos(item, archivos, criterioId = null) {
    if (!archivos.length) return;
    const yaHay = fotosDe(item.id).length;
    const nuevas = [];

    for (const [n, archivo] of archivos.entries()) {
      let blob;
      try {
        ({ blob } = await comprimir(archivo));
      } catch (e) {
        /* Algunos teléfonos entregan HEIC, que el navegador no siempre sabe
         * decodificar. Antes que perder la foto, se guarda el original tal
         * cual: pesa más, pero es la evidencia y no puede perderse. */
        console.warn('No se pudo comprimir, se guarda el original', e);
        blob = archivo;
      }

      const foto = {
        id: nuevoId(),
        control_id: id,
        control_item_id: item.id,
        criterio_id: criterioId,
        comunidad_id: control.comunidad_id,
        clase: 'foto',
        blob,
        nombre_original: archivo.name,
        lat: null,
        lng: null,
        // La hora de captura la pone el teléfono: los metadatos EXIF se
        // pierden al recomprimir, así que el dato se guarda aparte.
        tomada_en: new Date().toISOString(),
        descripcion: '',
        orden: yaHay + n,
        subida_por: perfil?.id ?? null,
        pendiente: 1
      };

      await guardarFoto(foto);
      nuevas.push(foto);
      setFotos(xs => [...xs, foto]);
      await encolar({ tipo: 'foto', id: foto.id, control_id: id });
    }

    sincronizar();

    // Las coordenadas llegan cuando lleguen y se agregan a lo ya guardado.
    const pos = await posicionActual();
    if (!pos) return;
    for (const foto of nuevas) {
      const conPos = { ...foto, lat: pos.lat, lng: pos.lng };
      await guardarFoto(conPos);
      setFotos(xs => xs.map(f => (f.id === foto.id ? conPos : f)));
    }
  }

  async function describirFoto(foto, descripcion) {
    const actualizada = { ...foto, descripcion, pendiente: 1 };
    setFotos(xs => xs.map(f => (f.id === foto.id ? actualizada : f)));
    await guardarFoto(actualizada);
    await encolar({ tipo: 'foto', id: foto.id, control_id: id });
  }

  async function quitarFoto(foto) {
    setFotos(xs => xs.filter(f => f.id !== foto.id));
    await borrarFoto(foto.id);
    // Solo se borra localmente: una foto ya subida es evidencia y su
    // eliminación en el servidor la decide administración.
  }

  function posicionActual() {
    if (!navigator.geolocation) return Promise.resolve(null);
    return new Promise(resolver => {
      navigator.geolocation.getCurrentPosition(
        p => resolver({ lat: p.coords.latitude, lng: p.coords.longitude }),
        () => resolver(null),
        { enableHighAccuracy: false, timeout: 4000, maximumAge: 60000 }
      );
    });
  }

  // -------------------------------------------------------------- Informe

  async function verInforme() {
    // Se abre inmediatamente desde el clic; si se espera al servidor,
    // Android y los navegadores de escritorio bloquean la ventana emergente.
    const ventanaInforme = window.open('', '_blank');
    if (!ventanaInforme) {
      setError('El navegador bloqueó el informe. Autoriza ventanas emergentes para este sitio.');
      return;
    }
    ventanaInforme.document.write('<!doctype html><html lang="es"><head><meta charset="utf-8"></head><body><p>Preparando informe…</p></body></html>');
    ventanaInforme.document.close();
    // Para informes históricos no dependemos solo de la copia local del
    // teléfono: una versión antigua podía tener respuestas/fotos pero no el
    // campo `ayuda`. Si hay conexión, recuperamos la descripción vigente de
    // cada punto directamente desde Supabase antes de construir el informe.
    let ayudaPorId = new Map();
    let descripcionPorGrupo = new Map();
    if (hayConexion()) {
      const { data: descripciones, error: errorDescripciones } = await supabase
        .from('control_items')
        .select('id, ayuda')
        .eq('control_id', id);

      if (!errorDescripciones) {
        ayudaPorId = new Map(
          (descripciones ?? []).map(x => [x.id, x.ayuda])
        );
      }
      // Los controles anteriores no guardaban descripción propia de categoría:
      // recuperarla de la plantilla, manteniendo inalteradas las evaluaciones.
      const { data: origen } = await supabase.from('controles')
        .select('plantilla_id').eq('id', id).maybeSingle();
      if (origen?.plantilla_id) {
        const { data: grupos } = await supabase.from('plantilla_items')
          .select('grupo, config').eq('plantilla_id', origen.plantilla_id);
        descripcionPorGrupo = new Map(
          (grupos ?? []).filter(x => x.config?.descripcion_categoria)
            .map(x => [x.grupo, x.config.descripcion_categoria])
        );
      }
    }

    const html = informeHtml({
      comunidad: {
        nombre: control.destino_nombre ?? 'Sin identificar',
        direccion: control.destino_direccion,
        comuna: control.destino_comuna
      },
      // Quien hizo el levantamiento, no quien genera el informe (puede ser
      // administración revisando el de otra persona).
      control: { ...control, checkin_excepcion: excepcionCheckIn, responsable: control.responsable_nombre ?? perfil?.nombre },
      logo: import.meta.env.BASE_URL + 'logo-coproactiva.svg',
      categorias: categorias.map(c => ({
        nombre: c.nombre,
        descripcion: c.items.find(i => i.config?.descripcion_categoria)?.config?.descripcion_categoria ?? descripcionPorGrupo.get(c.nombre) ?? '',
        items: c.items.map(i => ({
          texto: i.texto,
          descripcion: ayudaPorId.get(i.id) ?? i.ayuda ?? null,
          estado: i.estado,
          nota: i.nota,
          tipo_ingreso: i.tipo_ingreso,
          config: i.config,
          respuesta: i.respuesta,
          fotos: fotosDe(i.id).map(f => ({
            criterio_id: f.criterio_id ?? null,
            url: f.blob ? URL.createObjectURL(f.blob) : f.url,
            descripcion: f.descripcion
          }))
        }))
      })),
      pausas: pausas.map(p => ({
        pausado_en: p.pausado_en,
        reanudado_en: p.reanudado_en,
        motivo: p.motivo
      })),
      firmas: fotos
        .filter(f => f.clase === 'firma')
        .map(f => ({
          url: f.blob ? URL.createObjectURL(f.blob) : f.url,
          nombre: f.firmante_nombre,
          rut: f.firmante_rut
        }))
    });
    if (!imprimirInforme(html, ventanaInforme)) {
      setError('El navegador bloqueó la ventana del informe. Permite las ventanas emergentes para este sitio.');
    }
  }

  async function finalizar() {
    if (!control?.checkin_en && !excepcionCheckIn) {
      setError('Falta el check-in o una excepción autorizada por un superadministrador.');
      return;
    }
    setFinalizando(true);
    const cambios = { estado: 'enviado', enviado_en: new Date().toISOString() };
    const actualizado = { ...control, ...cambios };
    await guardarControl(actualizado);
    await encolar({ tipo: 'control', id, cambios });
    await sincronizar();
    setFinalizando(false);
    navegar(inicioSegunArea());
  }

  // --------------------------------------------------------------- Vistas

  if (error && !control) {
    return (
      <div className="cuerpo">
        <div className="aviso aviso-critico">{error}</div>
        <button className="boton boton-secundario boton-movil boton-ancho"
                style={{ marginTop: 14 }} onClick={() => navegar(inicioSegunArea())}>
          Volver
        </button>
      </div>
    );
  }
  if (!control) return <p className="cargando">Cargando…</p>;

  const cerrado = control.estado === 'enviado' || control.estado === 'anulado';

  return (
    <div className="pantalla pantalla-angosta modulo-unificado">
      {pedirExcepcionCheckIn && (
        <DialogoCampos
          titulo="Registrar check-in administrativo (sin GPS)"
          mensaje="Acción exclusiva de superadministradores. Registra la autorización, fecha y motivo, incluso después de enviar el levantamiento. No acredita presencia física ni inventa coordenadas. El cliente verá esta anotación si tiene el levantamiento habilitado."
          campos={[{
            id: 'motivo',
            label: 'Motivo del registro administrativo',
            obligatorio: true,
            multiline: true,
            filas: 3,
            placeholder: 'Ej.: visita realizada, pero no fue posible registrar el check-in por falta de señal.',
            ayuda: 'Entre 12 y 500 caracteres. Este motivo será visible para el cliente con acceso al levantamiento.'
          }]}
          textoConfirmar={autorizandoExcepcion ? 'Registrando…' : 'Registrar check-in administrativo'}
          textoCancelar="Cancelar"
          onConfirmar={autorizarSinCheckIn}
          onCancelar={() => { if (!autorizandoExcepcion) setPedirExcepcionCheckIn(false); }}
        />
      )}
      {pedirMotivoPausa && (
        <DialogoCampos
          titulo="Pausar levantamiento"
          mensaje="El avance queda guardado y podrás continuar después."
          campos={[{
            id: 'motivo',
            label: 'Motivo de la pausa',
            multiline: true,
            filas: 3,
            placeholder: 'Ej.: sin acceso a sala de máquinas, fin de turno, conserje no disponible'
          }]}
          textoConfirmar="Pausar levantamiento"
          textoCancelar="Cancelar"
          onConfirmar={({ motivo }) => pausar(motivo)}
          onCancelar={() => setPedirMotivoPausa(false)}
        />
      )}

      <AvisoConexion />

      <header className="encabezado encabezado-levantamiento modulo-cabecera">
        <div className="fila navegacion-interna" style={{ marginBottom: 6 }}>
          <button className="boton boton-texto" style={{ padding: '4px 8px 4px 0' }}
                  onClick={() => navegar(inicioSegunArea())} aria-label="Volver">
            ‹ Volver
          </button>
          <span className="crece" />
          {control.periodo && <span className="micro">{control.periodo}</span>}
          <Campana miId={perfil?.id} />
        </div>

        <h1 className="h3">{control.destino_nombre ?? control.comunidades?.nombre}</h1>
        <p className="chico apagado" style={{ margin: '2px 0 4px' }}>
          {[control.destino_direccion, control.destino_comuna].filter(Boolean).join(', ')}
          {control.destino_tipo === 'prospecto' && ' · Diagnóstico comercial'}
        </p>

        {/* Qué tipo de levantamiento es y para cuándo estaba pensado: lo
            primero que hay que confirmar al entrar, antes de ponerse a
            responder puntos. */}
        {(control.plantilla_nombre || control.programado_para) && (
          <p className="chico apagado" style={{ margin: '0 0 8px' }}>
            {control.plantilla_nombre}
            {control.plantilla_nombre && control.programado_para && ' · '}
            {control.programado_para && new Date(control.programado_para).toLocaleDateString('es-CL', {
              day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'
            })}
          </p>
        )}

        {control.checkin_en ? (
          <p className="micro" style={{ color: 'var(--ok-texto)', margin: '0 0 10px' }}>
            Check-in {new Date(control.checkin_en).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}
            {control.checkin_precision != null && ` · precisión ${Math.round(control.checkin_precision)} m`}
          </p>
        ) : excepcionCheckIn ? (
          <div className="aviso" style={{ marginBottom: 10 }}>
            <strong>Check-in administrativo (sin GPS)</strong>
            <p className="chico" style={{ margin: '5px 0 0' }}>
              Registro administrativo del {new Date(excepcionCheckIn.autorizado_en).toLocaleString('es-CL')}. No acredita presencia ni registra coordenadas GPS.
            </p>
            <p className="micro" style={{ margin: '5px 0 0' }}>Motivo: {excepcionCheckIn.motivo}</p>
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 8, marginBottom: 10 }}>
            <button className="boton boton-movil boton-ancho"
                    onClick={hacerCheckIn} disabled={ubicando || cerrado}>
              {ubicando ? 'Obteniendo ubicación…' : 'Hacer check-in'}
            </button>
            {perfil?.rol === 'superadmin' && control.estado !== 'anulado' && control.destino_tipo !== 'prospecto' && (
              <button className="boton boton-secundario boton-movil boton-ancho"
                      onClick={() => { setError(null); setPedirExcepcionCheckIn(true); }}>
                Registrar check-in administrativo (sin GPS)
              </button>
            )}
          </div>
        )}

        {control.estado === 'pausado' && (
          <div className="aviso" style={{ marginBottom: 10 }}>
            <p style={{ margin: 0 }}>
              Levantamiento en pausa
              {pausas[0]?.motivo ? `: ${pausas[0].motivo}` : '.'}
            </p>
            <button className="boton boton-texto" style={{ padding: '6px 0 0' }}
                    onClick={reanudar}>
              Reanudar
            </button>
          </div>
        )}

        {items.length > 0 && (
          <>
            <MotorAvances valor={pct} completados={evaluados}
              total={visibles.length} etiqueta="Avance del levantamiento" />
          </>
        )}
      </header>

      <div className="cuerpo">
        {error && <div className="aviso aviso-critico" style={{ marginBottom: 12 }}>{error}</div>}

        {items.length === 0 && (
          <p className="vacio">Este levantamiento todavía no tiene puntos que revisar.</p>
        )}

        {/* Categorías plegadas: con veinte o treinta puntos, una lista corrida
            obliga a desplazarse a ciegas buscando dónde se quedó uno. */}
        {categorias.map((cat, indiceCategoria) => {
          const desplegada = abierta === cat.nombre;
          // Bloqueada: hay una categoría anterior sin terminar y la plantilla
          // exige orden. Volver a una ya vista para corregirla sigue libre.
          const bloqueada = bloqueadoPorSecuencia({
            secuencial: control.secuencial, indice: indiceCategoria,
            primerPendiente: primeraCategoriaPendiente
          });
          const enPregunta = desplegada && paso !== null;
          const completa = cat.evaluados === cat.items.length;
          return (
            <section key={cat.nombre} className="categoria">
              <button
                type="button"
                className={
                  'categoria-titulo'
                  + (desplegada ? ' abierta' : '')
                  + (bloqueada ? ' bloqueada' : '')
                  + (completa ? ' completa' : '')
                  + (enPregunta ? ' en-pregunta' : '')
                }
                aria-expanded={desplegada}
                disabled={bloqueada}
                title={bloqueada ? 'Termina las categorías anteriores primero' : undefined}
                onClick={() => {
                  if (bloqueada) return;
                  if (desplegada) return setAbierta(null);
                  setAbierta(cat.nombre);
                  setPaso(null);
                }}
              >
                <span className="crece categoria-contexto">
                  {enPregunta ? (
                    <>
                      <span className="categoria-pregunta">Pregunta {paso + 1} de {cat.items.length}</span>
                      <span className="categoria-nombre">{cat.nombre}</span>
                    </>
                  ) : (
                    <span className="categoria-nombre">{cat.nombre}</span>
                  )}
                </span>
                {cat.criticos > 0 && <span className="punto-critico" aria-label="Tiene críticos" />}
                {completa && <span className="categoria-ok" aria-label="Categoría completa">✓</span>}
                {!enPregunta && <span className="micro">{cat.evaluados}/{cat.items.length}</span>}
                <span className="flecha" aria-hidden="true">{bloqueada ? <Icono nombre="candado" size={17}/> : desplegada ? '−' : '+'}</span>
              </button>

              {/* Primero se muestra el índice numerado de la categoría. Recién
                  al elegir una fila se entra a la pregunta individual. */}
              {desplegada && paso === null && (
                <ol className="indice-preguntas" aria-label={`Preguntas de ${cat.nombre}`}>
                  {(() => {
                    const primerPendiente = primerPendienteAvances(cat.items, it => respondido(it, tieneFoto));
                    return cat.items.map((it, i) => {
                      const hecho = respondido(it, tieneFoto);
                      const bloqueado = bloqueadoPorSecuencia({
                        secuencial: control.secuencial, indice: i, primerPendiente
                      });
                      return (
                        <li key={it.id}>
                          <button
                            type="button"
                            className={
                              'pregunta-indice'
                              + (hecho ? ' respondida' : '')
                              + (it.estado === 'critico' ? ' critica' : '')
                            }
                            disabled={bloqueado}
                            onClick={() => setPaso(i)}
                          >
                            <span className="numero-pregunta" aria-hidden="true">{i + 1}</span>
                            <span className="texto-pregunta">
                              <span>{it.texto}</span>
                              <small>
                                {bloqueado
                                  ? 'Completa la pregunta anterior para continuar'
                                  : it.estado === 'critico'
                                    ? 'Crítico'
                                    : hecho ? 'Respondida' : 'Pendiente'}
                              </small>
                            </span>
                            <span className="estado-pregunta" aria-hidden="true">
                              {bloqueado ? <Icono nombre="candado" size={17}/> : hecho ? '✓' : '›'}
                            </span>
                          </button>
                        </li>
                      );
                    });
                  })()}
                </ol>
              )}

              {/* Pregunta individual: conserva exactamente el formulario y el
                  recorrido anterior/siguiente que ya usa el levantamiento. */}
              {desplegada && paso !== null && cat.items[paso] && (
                <>
                  <button
                    type="button"
                    className="volver-indice"
                    onClick={() => setPaso(null)}
                  >
                    ‹ Volver a la lista
                  </button>

                  <Punto
                    key={cat.items[paso].id}
                    item={cat.items[paso]}
                    fotos={fotosDe(cat.items[paso].id)}
                    cerrado={cerrado}
                    onMarcar={marcar}
                    onNota={guardarNota}
                    onRespuesta={guardarRespuesta}
                    onFotos={agregarFotos}
                    onDescribir={describirFoto}
                    onQuitar={quitarFoto}
                    comunidadId={control?.comunidad_id}
                    controlId={id}
                  />

                  <nav className="pasos" aria-label={`Punto ${paso + 1} de ${cat.items.length}`}>
                    <button type="button" className="boton boton-secundario"
                            disabled={paso === 0}
                            onClick={() => setPaso(p => p - 1)}>
                      ‹ Anterior
                    </button>

                    <div className="conteo">
                      <span>
                        {paso + 1} de {cat.items.length} · {cat.evaluados} {cat.evaluados === 1 ? 'completada' : 'completadas'}
                      </span>
                      <div className="marcadores">
                        {(() => {
                          const primerPendiente = primerPendienteAvances(cat.items, it => respondido(it, tieneFoto));
                          return cat.items.map((it, i) => {
                            const bloqueado = bloqueadoPorSecuencia({
                              secuencial: control.secuencial, indice: i, primerPendiente
                            });
                            return (
                              <button key={it.id} type="button"
                                      className={
                                        'marcador'
                                        + (i === paso ? ' aqui' : '')
                                        + (respondido(it, tieneFoto) ? ' hecho' : '')
                                        + (it.estado === 'critico' ? ' critico' : '')
                                      }
                                      disabled={bloqueado}
                                      aria-label={`Ir al punto ${i + 1}`}
                                      onClick={() => setPaso(i)} />
                            );
                          });
                        })()}
                      </div>
                    </div>

                    {paso < cat.items.length - 1 ? (
                      <button type="button" className="boton"
                              disabled={control.secuencial && !respondido(cat.items[paso], tieneFoto)}
                              onClick={() => setPaso(p => p + 1)}>
                        Siguiente ›
                      </button>
                    ) : (
                      /* La categoría siguiente también entra por su índice,
                         nunca directamente por una pregunta. */
                      <button type="button" className="boton"
                              disabled={control.secuencial && !respondido(cat.items[paso], tieneFoto)}
                              onClick={() => {
                                const i = categorias.findIndex(c => c.nombre === cat.nombre);
                                const siguiente = categorias[i + 1];
                                if (siguiente) {
                                  setAbierta(siguiente.nombre);
                                  setPaso(null);
                                } else {
                                  setAbierta(null);
                                  setPaso(null);
                                }
                              }}>
                        {categorias.findIndex(c => c.nombre === cat.nombre) < categorias.length - 1
                          ? 'Categoría siguiente ›'
                          : 'Volver a categorías'}
                      </button>
                    )}
                  </nav>
                </>
              )}
            </section>
          );
        })}

        {items.length > 0 && (
          <button className="boton boton-secundario boton-movil boton-ancho"
                  style={{ marginTop: 8 }} onClick={verInforme}>
            Ver informe / Guardar PDF
          </button>
        )}
        {esActa && control && <GenerarActa control={control} items={items} fotos={fotos} />}
        {control?.comunidad_id && <DriveArchivos comunidadId={control.comunidad_id} origenId={control.id} origenTipo="levantamiento" titulo="Archivos del levantamiento · Google Drive" ayuda="Se guardan en 03 Operaciones / Levantamientos / [ID del levantamiento] de la comunidad." />}
      </div>

      {!cerrado && items.length > 0 && (
        <footer className="pie-fijo">
          <button className="boton boton-secundario boton-movil crece"
                  onClick={() => setPedirMotivoPausa(true)}>
            Pausar
          </button>
          <button className="boton boton-movil crece"
                  onClick={finalizar}
                  disabled={finalizando || pendientesObligatorios.length > 0 || sinFoto.length > 0
                            || sinEvidencia.length > 0 || (!control.checkin_en && !excepcionCheckIn)}
                  title={
                    !control.checkin_en && !excepcionCheckIn ? 'Falta el check-in o una excepción administrativa'
                    : pendientesObligatorios.length > 0
                      ? (pendientesObligatorios.length === 1
                          ? 'Falta 1 pregunta obligatoria por responder'
                          : `Faltan ${pendientesObligatorios.length} preguntas obligatorias por responder`)
                    : sinFoto.length > 0
                      ? `Faltan fotos en: ${sinFoto.map(i => i.texto).join(', ')}`
                    : sinEvidencia.length > 0
                      ? `Falta evidencia en: ${sinEvidencia.map(i => i.texto).join(', ')}`
                      : undefined
                  }>
            {finalizando ? 'Finalizando…'
             : pendientesObligatorios.length > 0
               ? (pendientesObligatorios.length === 1 ? 'Falta 1 pregunta' : `Faltan ${pendientesObligatorios.length} preguntas`)
             : sinFoto.length > 0
               ? (sinFoto.length === 1 ? 'Falta 1 foto' : `Faltan ${sinFoto.length} fotos`)
             : sinEvidencia.length > 0
               ? (sinEvidencia.length === 1 ? 'Falta evidencia' : `Falta evidencia en ${sinEvidencia.length}`)
             : 'Finalizar levantamiento'}
          </button>
        </footer>
      )}
    </div>
  );
}

/* Agrega fotos a un punto. `camara` abre la cámara directo (`capture`); sin
 * eso se abre la galería. El input va escondido y lo dispara el botón. */
function BotonFoto({ camara = false, etiqueta, onArchivos }) {
  const entrada = useRef(null);

  return (
    <>
      <input ref={entrada} type="file" accept="image/*" hidden
             {...(camara ? { capture: 'environment' } : { multiple: true })}
             onChange={e => {
               // Se copia antes de limpiar el input: la FileList es una
               // vista viva y al vaciar el campo se pierde el contenido.
               const archivos = Array.from(e.target.files);
               e.target.value = '';
               onArchivos(archivos);
             }} />
      <button type="button" className="agregar-foto" onClick={() => entrada.current?.click()}>
        <Icono nombre="mas" size={20}/>
        {etiqueta}
      </button>
    </>
  );
}

/* Un punto del levantamiento: estado, nota y fotos. */
function Punto({ item, fotos, cerrado, onMarcar, onNota, onRespuesta, onFotos, onDescribir, onQuitar, comunidadId, controlId }) {
  const origen = item.config?.origen ?? 'ambas';
  const necesitaNota = item.estado === 'observacion' || item.estado === 'critico';
  const evidencia = evidenciaElegida(item);
  const exigeEvidencia = evidencia !== 'ninguna';
  const faltaComentario = exigeEvidencia && !(item.nota ?? '').trim();
  const faltaFotoEvidencia = evidencia === 'comentario_foto' && fotos.length === 0;

  return (
    <article className="tarjeta punto">
      <p style={{ margin: item.ayuda ? '0 0 4px' : '0 0 12px' }}>{item.texto}</p>
      {item.ayuda && <p className="chico apagado ayuda-punto">{item.ayuda}</p>}

      {criteriosDe(item.config).length && !item.respuesta?.opcion ? (
        <div className="criterios-inspeccion">
          {criteriosDe(item.config).map((criterio, idx) => {
            const valor = item.respuesta?.criterios?.[criterio.id] ?? {};
            const nivel = evidenciaDeCriterio(item.config, valor.opcion);
            const evidenciaFotos = fotos.filter(f => String(f.criterio_id ?? '') === criterio.id);
            const actualizar = cambio => onRespuesta(item, {
              ...item.respuesta,
              criterios: {
                ...(item.respuesta?.criterios ?? {}),
                [criterio.id]: { ...valor, ...cambio }
              }
            });
            return (
              <section key={criterio.id} className="criterio-inspeccion">
                <strong className="criterio-inspeccion-titulo">{idx + 1}. {criterio.texto}</strong>
                <div className="criterio-opciones" role="group" aria-label={'Evaluación: ' + criterio.texto}>
                  {OPCIONES_CRITERIO.map(opcion => (
                    <button type="button" key={opcion} disabled={cerrado}
                      aria-pressed={valor.opcion === opcion}
                      className={'criterio-opcion ' + (valor.opcion === opcion ? 'seleccionada' : '')}
                      onClick={() => actualizar({ opcion: valor.opcion === opcion ? null : opcion })}>
                      <Icono nombre={valor.opcion === opcion ? 'casilla-check' : 'casilla-vacia'} size={19}/> {opcion}
                    </button>
                  ))}
                </div>
                {valor.opcion && nivel !== 'ninguna' && (
                  <div className="campo criterio-comentario">
                    <label className="etiqueta-campo">Comentario requerido</label>
                    <textarea key={criterio.id + '-' + valor.opcion} rows={2}
                      defaultValue={valor.comentario ?? ''} disabled={cerrado}
                      placeholder="Describe la observación o incumplimiento"
                      onBlur={e => actualizar({ comentario: e.target.value })} />
                  </div>
                )}
                {evidenciaFotos.length > 0 && (
                  <div className="fotos-punto">
                    {evidenciaFotos.map(f => (
                      <figure key={f.id}>
                        <img src={f.blob ? URL.createObjectURL(f.blob) : f.url} alt={f.descripcion || 'Fotografía del criterio'} />
                        <input type="text" defaultValue={f.descripcion ?? ''} disabled={cerrado}
                          placeholder="Pie de foto" onBlur={e => onDescribir(f, e.target.value)} />
                        {!cerrado && <button type="button" className="quitar"
                          aria-label="Quitar foto" onClick={() => onQuitar(f)}>×</button>}
                      </figure>
                    ))}
                  </div>
                )}
                {!cerrado && valor.opcion && origen !== 'ninguna' && (
                  <div className="fotos-punto">
                    {origen !== 'galeria' && <BotonFoto camara etiqueta="Cámara"
                      onArchivos={archivos => onFotos(item, archivos, criterio.id)} />}
                    {origen !== 'camara' && <BotonFoto etiqueta="Galería"
                      onArchivos={archivos => onFotos(item, archivos, criterio.id)} />}
                  </div>
                )}
                {valor.opcion && nivel !== 'ninguna' && !cerrado && (
                  <p className="micro exige-foto">
                    {nivel === 'comentario_foto' ? 'Requiere comentario y fotografía.' : 'Requiere comentario.'}
                  </p>
                )}
              </section>
            );
          })}
        </div>
      ) : (
        <CampoPunto
          item={item}
          cerrado={cerrado}
          onEstado={valor => onMarcar(item, valor)}
          onRespuesta={respuesta => onRespuesta(item, respuesta)}
        />
      )}
      {item.tipo_ingreso === 'documento' && (
        <DocumentoDriveActa comunidadId={comunidadId} controlId={controlId} item={item}
                            cerrado={cerrado} onRespuesta={respuesta => onRespuesta(item, respuesta)} />
      )}

      {/* La nota aparece solo cuando hay algo que explicar: un "conforme" no
          necesita justificación, una observación sí. */}
      {item.tipo_ingreso === 'estado' && necesitaNota && (
        <div className="campo" style={{ marginTop: 12, marginBottom: 0 }}>
          <label className="etiqueta-campo" htmlFor={'nota-' + item.id}>Qué se observó</label>
          <textarea id={'nota-' + item.id} defaultValue={item.nota ?? ''}
                    placeholder="Describe el hallazgo y dónde está" disabled={cerrado}
                    onBlur={e => onNota(item, e.target.value)} />
        </div>
      )}

      {/* La opción elegida pide respaldo: un comentario y, si así está en la
          plantilla, al menos una foto (la grilla de abajo). */}
      {exigeEvidencia && (
        <div className="campo" style={{ marginTop: 12, marginBottom: 0 }}>
          <label className="etiqueta-campo" htmlFor={'nota-' + item.id}>Comentario</label>
          <textarea id={'nota-' + item.id} defaultValue={item.nota ?? ''}
                    placeholder="Qué respalda esta respuesta" disabled={cerrado}
                    onBlur={e => onNota(item, e.target.value)} />
        </div>
      )}
      {(faltaComentario || faltaFotoEvidencia) && !cerrado && (
        <p className="micro exige-foto">
          {faltaComentario && faltaFotoEvidencia
            ? 'Esta respuesta exige un comentario y al menos una fotografía'
            : faltaComentario ? 'Esta respuesta exige un comentario'
            : 'Esta respuesta exige al menos una fotografía'}
        </p>
      )}

      {item.requiere_foto && fotos.length === 0 && !cerrado && !faltaFotoEvidencia && (
        <p className="micro exige-foto">Este punto exige al menos una fotografía</p>
      )}

      {/* La plantilla puede decidir que este punto no lleva fotografía. Sin
          esto, el botón de agregar aparecía igual en todos los puntos, sin
          forma de quitarlo donde no correspondía. */}
      {origen !== 'ninguna' && !(criteriosDe(item.config).length && !item.respuesta?.opcion) && (
        <div className="fotos-punto">
          {fotos.map(f => (
            <figure key={f.id}>
              <img src={f.blob ? URL.createObjectURL(f.blob) : f.url} alt={f.descripcion || 'Fotografía'} />
              {!f.pendiente && <span className="subida" title="Subida" />}
              <input
                type="text" defaultValue={f.descripcion ?? ''} placeholder="Pie de foto"
                disabled={cerrado} onBlur={e => onDescribir(f, e.target.value)}
              />
              {!cerrado && (
                <button type="button" className="quitar" aria-label="Quitar foto"
                        onClick={() => onQuitar(f)}>×</button>
              )}
            </figure>
          ))}

          {/* Sin `capture` no se puede contar con que el teléfono ofrezca la
              cámara: iPhone muestra cámara y fototeca, pero Android abre
              directo la galería. Por eso "Cámara o galería" lleva un botón
              para cada origen en vez de dejarlo al selector del teléfono. */}
          {!cerrado && origen !== 'galeria' && (
            <BotonFoto camara etiqueta={origen === 'camara' ? 'Foto' : 'Cámara'}
                       onArchivos={archivos => onFotos(item, archivos)} />
          )}
          {!cerrado && origen !== 'camara' && (
            <BotonFoto etiqueta={origen === 'galeria' ? 'Foto' : 'Galería'}
                       onArchivos={archivos => onFotos(item, archivos)} />
          )}
        </div>
      )}
    </article>
  );
}
