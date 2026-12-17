import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSesion } from '../lib/sesion';
import { hayConexion } from '../lib/sincronizacion';
import { construirActa, faltantesActa } from '../lib/actaRecepcion';
import { actaExistente, descargarArchivo, guardarActa, pdfActa } from '../lib/actaRecepcionGestor';

const GESTION = ['superadmin', 'admin', 'jefatura'];

/* Cierre del levantamiento "Acta de recepción": genera el acta en el Gestor
 * documental y su PDF con fotos y firmas, sin volver a escribir nada. */
export default function GenerarActa({ control, items, fotos }) {
  const { perfil } = useSesion();
  const [ocupado, setOcupado] = useState('');
  const [error, setError] = useState('');
  const [listo, setListo] = useState(null);

  const acta = useMemo(() => construirActa({
    control,
    comunidad: { nombre: control?.destino_nombre, direccion: control?.destino_direccion, comuna: control?.destino_comuna },
    items, fotos
  }), [control, items, fotos]);
  const faltan = faltantesActa(acta);
  const puedeGuardar = GESTION.includes(perfil?.rol);

  async function generar() {
    setError(''); setListo(null);
    if (!hayConexion()) { setError('Sin conexión: el acta se genera cuando vuelva la señal. Lo registrado queda guardado en el teléfono.'); return; }
    if (!control?.comunidad_id) { setError('El acta necesita una comunidad. Convierte el prospecto en comunidad antes de generarla.'); return; }
    try {
      setOcupado('Guardando el acta en el Gestor documental…');
      const existente = await actaExistente(control.id);
      const doc = await guardarActa({ acta, comunidadId: control.comunidad_id, existente });
      setOcupado('Preparando el PDF con las fotos…');
      descargarArchivo(await pdfActa(acta, fotos));
      setListo(doc);
    } catch (e) {
      setError(e?.message || 'No se pudo generar el acta.');
    } finally { setOcupado(''); }
  }

  async function soloPdf() {
    setError('');
    try { setOcupado('Preparando el PDF con las fotos…'); descargarArchivo(await pdfActa(acta, fotos)); }
    catch (e) { setError(e?.message || 'No se pudo preparar el PDF.'); }
    finally { setOcupado(''); }
  }

  return (
    <section className="tarjeta acta-generar" aria-labelledby="acta-generar-titulo">
      <h2 className="h3" id="acta-generar-titulo">Acta de recepción</h2>
      <p className="chico apagado">
        {[
          [acta.instalaciones.length, 'instalación', 'instalaciones'],
          [acta.observaciones.length, 'observación', 'observaciones'],
          [acta.fotos.length, 'foto', 'fotos'],
          [acta.firmas.filter(f => f.firmada).length, 'firma', 'firmas']
        ].map(([n, uno, varios]) => n + ' ' + (n === 1 ? uno : varios)).join(' · ')}
      </p>
      {faltan.length > 0 && (
        <ul className="acta-faltantes">
          {faltan.map(f => <li key={f}>{f}</li>)}
        </ul>
      )}
      {error && <p className="aviso aviso-critico" role="alert">{error}</p>}
      {ocupado && <p className="aviso" role="status">{ocupado}</p>}
      {listo && (
        <p className="aviso aviso-ok" role="status">
          Acta guardada como {listo.estado === 'borrador' ? 'borrador' : listo.estado} (versión {listo.version}).{' '}
          <Link to={'/documentos/' + listo.id}>Abrir en el Gestor documental</Link>
        </p>
      )}
      <div className="acta-acciones">
        {puedeGuardar ? (
          <button type="button" className="boton boton-movil" disabled={Boolean(ocupado)} onClick={generar}>
            Generar acta
          </button>
        ) : (
          <p className="micro apagado">Administración guarda el acta en el Gestor documental desde este levantamiento.</p>
        )}
        <button type="button" className="boton boton-secundario boton-movil" disabled={Boolean(ocupado)} onClick={soloPdf}>
          Ver PDF del acta
        </button>
      </div>
    </section>
  );
}
