import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { ETIQUETAS_ESTADO } from '../../lib/plantillasDocumentales';
import { faltantesActa } from '../../lib/actaRecepcion';
import {
  actaDesdeLevantamiento, archivarActaEnDrive, datosLevantamiento, descargarArchivo, guardarActa, pdfActa
} from '../../lib/actaRecepcionGestor';

/* Acta de recepción en el Gestor documental. El contenido viene del
 * levantamiento: aquí se revisa, se descarga el PDF, se actualiza mientras es
 * borrador y se emite. Una vez emitida queda congelada. */
const plural = (n, uno, varios) => (n === 1 ? uno : varios);

export default function ActaRecepcionDocumento({ id }) {
  const [doc, setDoc] = useState(null);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [ocupado, setOcupado] = useState('');

  async function cargar() {
    const { data, error: e } = await supabase.from('documentos_gestion').select('*').eq('id', id).single();
    if (e) setError('No se pudo abrir el acta: ' + e.message); else setDoc(data);
  }
  useEffect(() => { cargar(); }, [id]);

  if (error && !doc) return <main className="doc-editor"><p role="alert" className="aviso aviso-critico">{error}</p><Link to="/documentos">Volver al gestor</Link></main>;
  if (!doc) return <p className="cargando">Cargando acta…</p>;

  const acta = doc.contenido ?? {};
  const congelada = ['emitido', 'archivado'].includes(doc.estado);
  const faltan = acta.condominio ? faltantesActa(acta) : ['El acta no tiene datos del levantamiento.'];

  async function accion(texto, fn) {
    setError(''); setAviso(''); setOcupado(texto);
    try { await fn(); } catch (e) { setError(e?.message || 'No se pudo completar la acción.'); }
    finally { setOcupado(''); }
  }

  const descargar = () => accion('Preparando el PDF con las fotos…', async () => descargarArchivo(await pdfActa(acta)));

  const actualizar = () => accion('Actualizando desde el levantamiento…', async () => {
    const datos = await datosLevantamiento(acta.control_id);
    const nueva = actaDesdeLevantamiento(datos);
    const guardado = await guardarActa({ acta: nueva, comunidadId: doc.comunidad_id, existente: doc });
    setDoc(guardado); setAviso('Acta actualizada con los datos del levantamiento (versión ' + guardado.version + ').');
  });

  const emitir = () => accion('Emitiendo el acta…', async () => {
    if (faltan.length) throw new Error('Antes de emitir: ' + faltan.join(' '));
    const guardado = await guardarActa({ acta, comunidadId: doc.comunidad_id, existente: doc, estado: 'emitido' });
    setDoc(guardado);
    try {
      await archivarActaEnDrive({ documento: guardado, archivo: await pdfActa(acta) });
      setAviso('Acta emitida y archivada en el Drive de la comunidad (01 Administración).');
    } catch (e) {
      setAviso('Acta emitida. No se pudo archivar el PDF en Drive: ' + (e?.message || 'error de conexión') + '. Puedes descargarlo y subirlo manualmente.');
    }
  });

  return (
    <main className="doc-editor acta-documento-vista">
      <Link to="/documentos" className="boton boton-texto">‹ Gestor documental</Link>
      <h1 className="h2">{doc.titulo}</h1>
      <p className="chico apagado">
        {ETIQUETAS_ESTADO[doc.estado] ?? doc.estado} · versión {doc.version}
        {acta.modalidad_texto ? ' · ' + acta.modalidad_texto : ''}
        {acta.fecha_inspeccion ? ' · inspección ' + acta.fecha_inspeccion : ''}
      </p>

      <section className="tarjeta">
        <h2 className="h3">Contenido</h2>
        <ul className="acta-resumen">
          <li><strong>{(acta.comparecientes ?? []).length}</strong> {plural((acta.comparecientes ?? []).length, 'compareciente', 'comparecientes')}</li>
          <li><strong>{(acta.instalaciones ?? []).length}</strong> {plural((acta.instalaciones ?? []).length, 'instalación registrada', 'instalaciones registradas')}</li>
          <li><strong>{(acta.observaciones ?? []).length}</strong> {plural((acta.observaciones ?? []).length, 'observación', 'observaciones')} con plazo de solución</li>
          <li><strong>{(acta.documentos ?? []).filter(d => d.estado === 'R').length} de {(acta.documentos ?? []).length}</strong> documentos recibidos</li>
          <li><strong>{(acta.fotos ?? []).length}</strong> {plural((acta.fotos ?? []).length, 'foto', 'fotos')} en el Anexo 2</li>
          <li><strong>{(acta.firmas ?? []).filter(f => f.firmada).length}</strong> {plural((acta.firmas ?? []).filter(f => f.firmada).length, 'firma', 'firmas')}</li>
        </ul>
        {faltan.length > 0 && !congelada && (
          <>
            <h3 className="h4">Pendiente para emitir</h3>
            <ul className="acta-faltantes">{faltan.map(f => <li key={f}>{f}</li>)}</ul>
          </>
        )}
      </section>

      {error && <p className="aviso aviso-critico" role="alert">{error}</p>}
      {aviso && <p className="aviso aviso-ok" role="status">{aviso}</p>}
      {ocupado && <p className="aviso" role="status">{ocupado}</p>}

      <div className="acta-acciones">
        <button type="button" className="boton" disabled={Boolean(ocupado)} onClick={descargar}>Descargar PDF</button>
        {acta.control_id && <Link className="boton boton-secundario" to={'/control/' + acta.control_id}>Abrir levantamiento</Link>}
        {!congelada && acta.control_id && (
          <button type="button" className="boton boton-secundario" disabled={Boolean(ocupado)} onClick={actualizar}>
            Actualizar desde el levantamiento
          </button>
        )}
        {!congelada && (
          <button type="button" className="boton boton-secundario" disabled={Boolean(ocupado) || faltan.length > 0} onClick={emitir}>
            Emitir acta
          </button>
        )}
      </div>
      {congelada && <p className="micro apagado">El acta está emitida: sus datos ya no cambian aunque se edite el levantamiento.</p>}
    </main>
  );
}
