import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { hayConexion } from '../lib/sincronizacion';
import { DRIVE_ACCEPT, subirADrive, validarArchivoDrive } from '../lib/drive';

const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/* Documento del archivo del condominio (acta de recepción): se vincula un
 * archivo que ya está en el Drive de la comunidad o se sube en el momento.
 * Vincular marca el documento como digital y recibido. */
export default function DocumentoDriveActa({ comunidadId, controlId, item, cerrado, onRespuesta }) {
  const r = item.respuesta ?? {};
  const [archivos, setArchivos] = useState(null);
  const [error, setError] = useState('');
  const [subiendo, setSubiendo] = useState(false);

  useEffect(() => {
    let activo = true;
    if (!comunidadId || !hayConexion() || cerrado) return;
    supabase.from('drive_archivos_comunidad')
      .select('id, nombre, categoria, creado_en')
      .eq('comunidad_id', comunidadId).is('eliminado_en', null)
      .order('nombre').limit(400)
      .then(({ data, error: e }) => { if (activo) { if (e) setError('No se pudo leer el Drive de la comunidad.'); setArchivos(data ?? []); } });
    return () => { activo = false; };
  }, [comunidadId, cerrado]);

  // Sugerencias: archivos cuyo nombre contiene alguna palabra clave del documento.
  const sugeridos = useMemo(() => {
    const claves = (item.config?.palabras ?? []).map(norm).filter(Boolean);
    if (!claves.length || !archivos) return [];
    return archivos.filter(a => claves.some(k => norm(a.nombre).includes(k))).slice(0, 5);
  }, [archivos, item.config]);

  const vincular = a => onRespuesta({ ...r, soporte: 'D', estado: 'R', drive: { id: a.id, nombre: a.nombre } });

  async function subir(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const invalido = validarArchivoDrive(file);
    if (invalido) { setError(invalido); return; }
    setError(''); setSubiendo(true);
    try {
      // Origen "levantamiento": es el único que el rol terreno puede usar, y
      // el servidor lo guarda en 03 Operaciones › Levantamientos. Drive no
      // acepta un detalle por punto fuera de compromisos.
      const res = await subirADrive({
        comunidadId, origenTipo: 'levantamiento', origenId: controlId,
        archivo: file, descripcion: item.texto
      });
      if (res?.documento) { vincular(res.documento); setArchivos(xs => [res.documento, ...(xs ?? [])]); }
    } catch (err) { setError(err?.message || 'No se pudo subir el archivo a Drive.'); }
    finally { setSubiendo(false); }
  }

  if (r.drive?.nombre) {
    return (
      <div className="acta-drive">
        <p className="chico"><strong>Archivo vinculado:</strong> {r.drive.nombre}</p>
        {!cerrado && (
          <button type="button" className="boton boton-texto"
                  onClick={() => { const { drive, ...resto } = r; onRespuesta(resto); }}>
            Quitar vínculo
          </button>
        )}
      </div>
    );
  }
  if (cerrado || !comunidadId) return null;
  if (!hayConexion()) {
    return <p className="micro apagado acta-drive">Sin conexión: marca el estado ahora y vincula el archivo de Drive cuando vuelva la señal.</p>;
  }
  return (
    <div className="acta-drive">
      {sugeridos.length > 0 && (
        <div className="acta-drive-sugeridos">
          <span className="etiqueta-campo">Sugeridos desde el Drive de la comunidad</span>
          {sugeridos.map(a => (
            <button key={a.id} type="button" className="boton boton-secundario" onClick={() => vincular(a)}>
              Vincular «{a.nombre}»
            </button>
          ))}
        </div>
      )}
      {archivos && archivos.length > 0 && (
        <div className="campo">
          <label className="etiqueta-campo" htmlFor={'drive-' + item.id}>Vincular otro archivo de Drive</label>
          <select id={'drive-' + item.id} defaultValue=""
                  onChange={e => { const a = archivos.find(x => x.id === e.target.value); if (a) vincular(a); }}>
            <option value="" disabled>Elige un archivo…</option>
            {archivos.map(a => <option key={a.id} value={a.id}>{a.nombre}</option>)}
          </select>
        </div>
      )}
      <label className="boton boton-secundario acta-drive-subir">
        {subiendo ? 'Subiendo a Drive…' : 'Subir archivo o foto del documento'}
        <input type="file" accept={DRIVE_ACCEPT} hidden disabled={subiendo} onChange={subir} />
      </label>
      {error && <p className="micro exige-foto" role="alert">{error}</p>}
    </div>
  );
}
