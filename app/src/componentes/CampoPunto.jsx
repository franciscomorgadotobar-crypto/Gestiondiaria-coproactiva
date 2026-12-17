import { useEffect, useRef, useState } from 'react';
import { opcionesDe } from '../lib/opciones';
import { ESTADOS_INSTALACION, FUNCIONAMIENTO, GARANTIA, SOPORTES, ESTADOS_DOCUMENTO_ACTA, CALIDADES, instalacionObservada } from '../lib/actaRecepcion';

/* Cómo se responde cada punto del levantamiento.
 *
 * El tipo lo define la plantilla y llega copiado en el propio punto. Cada tipo
 * escribe en `respuesta` con la forma que le corresponde; el componente no sabe
 * nada de guardado, solo avisa hacia arriba. Así la pantalla de levantamiento
 * mantiene un único camino de escritura hacia el teléfono y la cola de subida.
 */

const ESTADOS = [
  ['cumple', 'Conforme'],
  ['observacion', 'Observa'],
  ['critico', 'Crítico']
];

export default function CampoPunto({ item, cerrado, onEstado, onRespuesta }) {
  const r = item.respuesta ?? {};
  const cfg = item.config ?? {};

  switch (item.tipo_ingreso) {
    case 'texto':
      return (
        <div className="campo" style={{ marginBottom: 0 }}>
          <textarea
            rows={cfg.lineas ?? 3}
            defaultValue={r.texto ?? ''}
            placeholder={cfg.ejemplo ?? 'Escribe lo que observaste'}
            disabled={cerrado}
            onBlur={e => onRespuesta({ texto: e.target.value })}
          />
        </div>
      );

    case 'numero':
      return (
        <div className="campo campo-medida" style={{ marginBottom: 0 }}>
          <input
            type="number"
            inputMode="decimal"
            step={cfg.decimales ? Math.pow(10, -cfg.decimales) : 'any'}
            defaultValue={r.numero ?? ''}
            placeholder="0"
            disabled={cerrado}
            onBlur={e => onRespuesta(
              e.target.value === '' ? null : { numero: Number(e.target.value) }
            )}
          />
          {cfg.unidad && <span className="unidad">{cfg.unidad}</span>}
        </div>
      );

    case 'escala':
      return (
        <Escala
          valor={r.valor}
          min={cfg.min ?? 1}
          max={cfg.max ?? 10}
          etiquetaMin={cfg.etiqueta_min}
          etiquetaMax={cfg.etiqueta_max}
          cerrado={cerrado}
          onCambio={valor => onRespuesta(valor == null ? null : { valor })}
        />
      );

    case 'seleccion':
      return (
        <div className="opciones">
          {(cfg.opciones ?? []).map(op => (
            <button
              key={op} type="button" disabled={cerrado}
              aria-pressed={r.opcion === op}
              onClick={() => onRespuesta(r.opcion === op ? null : { opcion: op })}
            >
              {op}
            </button>
          ))}
        </div>
      );

    /* Opciones de la plantilla (Cumple, No cumple, No aplica…). Si la elegida
     * exige evidencia, el punto pide aparte comentario y foto. */
    case 'opciones':
      return (
        <div className="opciones">
          {opcionesDe(cfg).map(({ texto: op }) => (
            <button
              key={op} type="button" disabled={cerrado}
              aria-pressed={r.opcion === op}
              onClick={() => onRespuesta(r.opcion === op ? null : { opcion: op })}
            >
              {op}
            </button>
          ))}
        </div>
      );

    case 'checklist': {
      const marcadas = r.opciones ?? [];
      return (
        <div className="lista-marcas">
          {(cfg.opciones ?? []).map(op => {
            const activa = marcadas.includes(op);
            return (
              <label key={op} className={'marca' + (activa ? ' activa' : '')}>
                <input
                  type="checkbox" checked={activa} disabled={cerrado}
                  onChange={() => onRespuesta({
                    opciones: activa
                      ? marcadas.filter(x => x !== op)
                      : [...marcadas, op]
                  })}
                />
                <span>{op}</span>
              </label>
            );
          })}
        </div>
      );
    }

    case 'fecha':
      return (
        <div className="campo" style={{ marginBottom: 0 }}>
          <input type="date" defaultValue={r.fecha ?? ''} disabled={cerrado}
                 aria-label={item.texto}
                 onChange={e => onRespuesta(e.target.value ? { fecha: e.target.value } : null)} />
        </div>
      );

    case 'instalacion':
      return <Instalacion r={r} cfg={cfg} cerrado={cerrado} onRespuesta={onRespuesta} />;

    case 'personas':
      return <Personas r={r} cfg={cfg} cerrado={cerrado} onRespuesta={onRespuesta} />;

    case 'documento':
      return (
        <div className="acta-documento">
          <Botones titulo="Soporte" opciones={SOPORTES} valor={r.soporte} cerrado={cerrado}
                   onElegir={v => onRespuesta({ ...r, soporte: v })} />
          <Botones titulo="Estado" opciones={ESTADOS_DOCUMENTO_ACTA} valor={r.estado} cerrado={cerrado}
                   onElegir={v => onRespuesta({ ...r, estado: v })} />
        </div>
      );

    case 'firma':
      return (
        <Firma
          cerrado={cerrado}
          etiquetaNombre={cfg.etiqueta_nombre}
          nombre={r.firmante_nombre}
          rut={r.firmante_rut}
          hecha={r.firmada}
          pedirNombre={cfg.pedir_nombre !== false}
          pedirRut={cfg.pedir_rut === true}
          onFirmar={onRespuesta}
        />
      );

    // 'foto' no dibuja nada acá: las fotos las maneja la grilla del punto, que
    // ya sabe comprimir, guardar el blob y encolar la subida.
    case 'foto':
      return null;

    case 'estado':
    default:
      return (
        <div className="selector">
          {ESTADOS.map(([valor, etiqueta]) => (
            <button key={valor} type="button" className={valor}
                    aria-pressed={item.estado === valor} disabled={cerrado}
                    onClick={() => onEstado(valor)}>
              {etiqueta}
            </button>
          ))}
        </div>
      );
  }
}

/* Escala numérica. Botones y no un deslizador: con guantes o con el teléfono en
 * una mano, arrastrar un control fino es impreciso, y un 7 marcado por error
 * pasa desapercibido. */
function Escala({ valor, min, max, etiquetaMin, etiquetaMax, cerrado, onCambio }) {
  const valores = Array.from({ length: max - min + 1 }, (_, i) => min + i);
  return (
    <div className="escala">
      <div className="escala-botones">
        {valores.map(n => (
          <button key={n} type="button" disabled={cerrado}
                  aria-pressed={valor === n}
                  onClick={() => onCambio(valor === n ? null : n)}>
            {n}
          </button>
        ))}
      </div>
      {(etiquetaMin || etiquetaMax) && (
        <div className="escala-extremos">
          <span>{etiquetaMin ?? ''}</span>
          <span>{etiquetaMax ?? ''}</span>
        </div>
      )}
    </div>
  );
}

/* Firma con el dedo sobre el teléfono.
 *
 * Se dibuja en un canvas y se entrega como blob PNG, que la pantalla guarda
 * como adjunto de clase 'firma'. Va aparte de las fotos: en el informe no entra
 * a la grilla, va al pie como constancia de quién recibió el levantamiento. */
function Firma({ cerrado, nombre, rut, hecha, pedirNombre, pedirRut, onFirmar, etiquetaNombre }) {
  const lienzo = useRef(null);
  const dibujando = useRef(false);
  const [conTrazo, setConTrazo] = useState(Boolean(hecha));
  const [datos, setDatos] = useState({ nombre: nombre ?? '', rut: rut ?? '' });

  useEffect(() => {
    const c = lienzo.current;
    if (!c) return;
    /* El canvas se dimensiona al ancho real en píxeles del dispositivo. Sin
     * esto el trazo sale borroso y desplazado respecto del dedo en pantallas
     * de alta densidad. */
    const escala = window.devicePixelRatio || 1;
    const caja = c.getBoundingClientRect();
    c.width = caja.width * escala;
    c.height = caja.height * escala;
    const ctx = c.getContext('2d');
    ctx.scale(escala, escala);
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#2b3138';
  }, []);

  function punto(e) {
    const caja = lienzo.current.getBoundingClientRect();
    const t = e.touches?.[0] ?? e;
    return { x: t.clientX - caja.left, y: t.clientY - caja.top };
  }

  function iniciar(e) {
    if (cerrado) return;
    e.preventDefault();
    dibujando.current = true;
    const ctx = lienzo.current.getContext('2d');
    const p = punto(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  }

  function mover(e) {
    if (!dibujando.current) return;
    e.preventDefault();
    const ctx = lienzo.current.getContext('2d');
    const p = punto(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    if (!conTrazo) setConTrazo(true);
  }

  function terminar() { dibujando.current = false; }

  function limpiar() {
    const c = lienzo.current;
    c.getContext('2d').clearRect(0, 0, c.width, c.height);
    setConTrazo(false);
    onFirmar(null);
  }

  function confirmar() {
    lienzo.current.toBlob(blob => {
      onFirmar({
        firmada: true,
        firmante_nombre: datos.nombre || null,
        firmante_rut: datos.rut || null,
        blob
      });
    }, 'image/png');
  }

  return (
    <div className="firma">
      {pedirNombre && (
        <div className="campo">
          <label className="etiqueta-campo">{etiquetaNombre || 'Nombre de quien recibe'}</label>
          <input type="text" value={datos.nombre} disabled={cerrado}
                 onChange={e => setDatos({ ...datos, nombre: e.target.value })} />
        </div>
      )}
      {pedirRut && (
        <div className="campo">
          <label className="etiqueta-campo">RUT</label>
          <input type="text" inputMode="text" value={datos.rut} disabled={cerrado}
                 onChange={e => setDatos({ ...datos, rut: e.target.value })} />
        </div>
      )}

      <canvas
        ref={lienzo} className="lienzo-firma"
        onMouseDown={iniciar} onMouseMove={mover} onMouseUp={terminar} onMouseLeave={terminar}
        onTouchStart={iniciar} onTouchMove={mover} onTouchEnd={terminar}
      />
      <p className="micro apagado" style={{ margin: '4px 0 8px' }}>
        Firme con el dedo dentro del recuadro
      </p>

      {!cerrado && (
        <div className="fila" style={{ gap: 8 }}>
          <button type="button" className="boton boton-secundario crece"
                  onClick={limpiar} disabled={!conTrazo}>
            Borrar
          </button>
          <button type="button" className="boton crece"
                  onClick={confirmar} disabled={!conTrazo}>
            Confirmar firma
          </button>
        </div>
      )}
    </div>
  );
}

/* Botones de una opción (acta de recepción): tocar la elegida la desmarca. */
function Botones({ titulo, opciones, valor, cerrado, onElegir }) {
  return (
    <div className="acta-grupo-opciones">
      {titulo && <span className="etiqueta-campo">{titulo}</span>}
      <div className="opciones" role="group" aria-label={titulo}>
        {opciones.map(([v, etiqueta]) => (
          <button key={v} type="button" disabled={cerrado} aria-pressed={valor === v}
                  onClick={() => onElegir(valor === v ? null : v)}>
            {etiqueta}
          </button>
        ))}
      </div>
    </div>
  );
}

/* Ficha de una instalación de bienes comunes (Anexo 1 del acta). Si queda en
 * mal estado, con falla o fuera de servicio, pide la observación, el
 * responsable y el plazo de solución, que pasan a la sección 06 del acta. */
function Instalacion({ r, cfg, cerrado, onRespuesta }) {
  const cambiar = cambio => onRespuesta({ ...r, ...cambio });
  if (r.no_existe) {
    return (
      <label className="marca activa acta-no-existe">
        <input type="checkbox" checked disabled={cerrado} onChange={() => onRespuesta(null)} />
        <span>No existe en el condominio</span>
      </label>
    );
  }
  return (
    <div className="acta-instalacion">
      <label className="marca acta-no-existe">
        <input type="checkbox" checked={false} disabled={cerrado} onChange={() => onRespuesta({ no_existe: true })} />
        <span>No existe en el condominio</span>
      </label>
      {cfg.nombre_libre && (
        <div className="campo">
          <label className="etiqueta-campo">Nombre de la instalación</label>
          <input type="text" defaultValue={r.nombre ?? ''} disabled={cerrado} placeholder="Ej.: sala de calderas"
                 onBlur={e => cambiar({ nombre: e.target.value })} />
        </div>
      )}
      <div className="fila acta-fila-campos">
        <div className="campo">
          <label className="etiqueta-campo">Cantidad</label>
          <input type="number" inputMode="numeric" min="0" defaultValue={r.cantidad ?? ''} disabled={cerrado}
                 onBlur={e => cambiar({ cantidad: e.target.value === '' ? null : Number(e.target.value) })} />
        </div>
        <div className="campo crece">
          <label className="etiqueta-campo">Ubicación</label>
          <input type="text" defaultValue={r.ubicacion ?? ''} disabled={cerrado} placeholder="Ej.: acceso norte"
                 onBlur={e => cambiar({ ubicacion: e.target.value })} />
        </div>
      </div>
      <Botones titulo="Estado" opciones={ESTADOS_INSTALACION} valor={r.estado} cerrado={cerrado}
               onElegir={v => cambiar({ estado: v })} />
      <Botones titulo="Funcionamiento" opciones={FUNCIONAMIENTO} valor={r.func} cerrado={cerrado}
               onElegir={v => cambiar({ func: v })} />
      <Botones titulo="Garantía del fabricante" opciones={GARANTIA} valor={r.garantia} cerrado={cerrado}
               onElegir={v => cambiar({ garantia: v })} />
      {r.garantia === 'V' && (
        <div className="campo">
          <label className="etiqueta-campo">Vence la garantía</label>
          <input type="date" defaultValue={r.garantia_vence ?? ''} disabled={cerrado}
                 onChange={e => cambiar({ garantia_vence: e.target.value || null })} />
        </div>
      )}
      {instalacionObservada(r) && (
        <div className="acta-observacion">
          <div className="campo">
            <label className="etiqueta-campo">Observación</label>
            <textarea rows={2} defaultValue={r.observacion ?? ''} disabled={cerrado}
                      placeholder="Qué deterioro o falla presenta"
                      onBlur={e => cambiar({ observacion: e.target.value })} />
          </div>
          <div className="fila acta-fila-campos">
            <div className="campo crece">
              <label className="etiqueta-campo">Responsable de la solución</label>
              <input type="text" defaultValue={r.responsable ?? ''} disabled={cerrado}
                     onBlur={e => cambiar({ responsable: e.target.value })} />
            </div>
            <div className="campo">
              <label className="etiqueta-campo">Plazo</label>
              <input type="date" defaultValue={r.plazo ?? ''} disabled={cerrado}
                     onChange={e => cambiar({ plazo: e.target.value || null })} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* Lista de personas (comparecientes del acta): calidad, nombre, RUT y, si
 * actúa por otra persona o empresa, su representante. */
function Personas({ r, cfg, cerrado, onRespuesta }) {
  const calidades = cfg.calidades ?? CALIDADES;
  const [lista, setLista] = useState(() => (r.personas?.length ? r.personas : [{ calidad: calidades[0], nombre: '' }]));
  const guardar = siguiente => {
    setLista(siguiente);
    const llenas = siguiente.filter(p => String(p.nombre ?? '').trim());
    onRespuesta(llenas.length ? { personas: siguiente } : null);
  };
  const editar = (k, cambio) => setLista(xs => xs.map((p, i) => (i === k ? { ...p, ...cambio } : p)));
  return (
    <div className="acta-personas">
      {lista.map((p, k) => (
        <fieldset key={k} className="acta-persona">
          <legend className="etiqueta-campo">Persona {k + 1}</legend>
          <div className="opciones" role="group" aria-label={'Calidad de la persona ' + (k + 1)}>
            {calidades.map(c => (
              <button key={c} type="button" disabled={cerrado} aria-pressed={p.calidad === c}
                      onClick={() => guardar(lista.map((x, i) => (i === k ? { ...x, calidad: c } : x)))}>
                {c}
              </button>
            ))}
          </div>
          {[['nombre', 'Nombre o razón social'], ['rut', 'RUT'], ['rep_nombre', 'Representante (si corresponde)'], ['rep_rut', 'RUT del representante']].map(([campo, rotulo]) => (
            <div className="campo" key={campo}>
              <label className="etiqueta-campo">{rotulo}</label>
              <input type="text" value={p[campo] ?? ''} disabled={cerrado}
                     onChange={e => editar(k, { [campo]: e.target.value })}
                     onBlur={() => guardar(lista)} />
            </div>
          ))}
          {!cerrado && lista.length > 1 && (
            <button type="button" className="boton boton-texto peligro"
                    onClick={() => guardar(lista.filter((_, i) => i !== k))}>
              Quitar persona
            </button>
          )}
        </fieldset>
      ))}
      {!cerrado && (
        <button type="button" className="boton boton-secundario"
                onClick={() => setLista([...lista, { calidad: calidades[Math.min(lista.length, calidades.length - 1)], nombre: '' }])}>
          + Agregar persona
        </button>
      )}
    </div>
  );
}
