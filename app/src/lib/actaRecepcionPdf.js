import { jsPDF } from 'jspdf';
import { LOGO_PNG } from './logoCoproactiva.js';
import { ESTADOS_INSTALACION, FUNCIONAMIENTO, MODALIDADES } from './actaRecepcion.js';

/* PDF del acta de recepción, con la estructura del modelo de Coproactiva
 * (secciones 01 a 11, Anexo 1 de inventario y Anexo 2 fotográfico).
 *
 * `imagenes` es un mapa { id_del_adjunto: { data, w, h, formato } } con las
 * fotos y firmas ya reducidas (data URL). Quien llama las obtiene: del teléfono
 * si están solo ahí, o del almacenamiento si ya se subieron. */
export function generarPdfActa(acta, imagenes = {}) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const ancho = 210, alto = 297, margen = 16, max = ancho - 2 * margen;
  const tinta = [43, 49, 56], gris = [105, 105, 105], naranja = [213, 134, 59], linea = [222, 217, 211], fondo = [247, 244, 240];
  let y = 0;

  const base = () => {
    doc.addImage('data:image/png;base64,' + LOGO_PNG, 'PNG', margen, 7.5, 44, 8.8);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...gris);
    doc.text('Acta de recepción del condominio', ancho - margen, 13.5, { align: 'right' });
    doc.setDrawColor(...linea); doc.setLineWidth(0.3); doc.line(margen, 19, ancho - margen, 19);
    doc.line(margen, alto - 16, ancho - margen, alto - 16);
    doc.setFontSize(7.5);
    doc.text(acta.condominio?.nombre || 'Condominio', margen, alto - 11);
    doc.text('Página ' + doc.getNumberOfPages(), ancho - margen, alto - 11, { align: 'right' });
    y = 27;
  };
  const nueva = () => { doc.addPage(); base(); };
  const asegurar = h => { if (y + h > alto - 22) nueva(); };
  const fuente = (size, estilo = 'normal', color = tinta) => { doc.setFont('helvetica', estilo); doc.setFontSize(size); doc.setTextColor(...color); };
  const lineas = (t, w, size) => { fuente(size); return doc.splitTextToSize(String(t ?? ''), w); };

  const parrafo = (t, { size = 9.5, estilo = 'normal', color = tinta, despues = 2.5 } = {}) => {
    const ls = lineas(t, max, size);
    for (const l of ls) { asegurar(size * 0.45 + 1); fuente(size, estilo, color); doc.text(l, margen, y); y += size * 0.45 + 1; }
    y += despues;
  };
  const seccion = (n, titulo, extra) => {
    asegurar(16);
    y += 2;
    fuente(10, 'bold', naranja); doc.text(n, margen, y);
    fuente(12.5, 'bold', tinta); doc.text(titulo, margen + 9, y);
    if (extra) { fuente(7.5, 'bold', gris); doc.text(extra.toUpperCase(), ancho - margen, y, { align: 'right' }); }
    y += 2.5; doc.setDrawColor(...tinta); doc.setLineWidth(0.4); doc.line(margen, y, ancho - margen, y); y += 5;
  };

  /* Tabla simple con ajuste de texto y encabezado repetido al cambiar de página. */
  const tabla = (columnas, filas, { size = 8.5, cabecera = true } = {}) => {
    const anchos = columnas.map(c => c.w * max);
    const dibujarCabecera = () => {
      if (!cabecera) return;
      const h = 7;
      doc.setFillColor(...tinta); doc.rect(margen, y, max, h, 'F');
      let x = margen;
      columnas.forEach((c, i) => { fuente(7, 'bold', [255, 255, 255]); doc.text(c.t.toUpperCase(), x + 2, y + 4.6); x += anchos[i]; });
      y += h;
    };
    asegurar(14); dibujarCabecera();
    filas.forEach((fila, k) => {
      const celdas = fila.map((v, i) => lineas(v, anchos[i] - 4, size));
      const h = Math.max(...celdas.map(c => c.length)) * (size * 0.42 + 0.6) + 3.4;
      if (y + h > alto - 22) { nueva(); dibujarCabecera(); }
      if (k % 2 === 1) { doc.setFillColor(...fondo); doc.rect(margen, y, max, h, 'F'); }
      let x = margen;
      celdas.forEach((c, i) => {
        fuente(size, columnas[i].bold ? 'bold' : 'normal', tinta);
        c.forEach((l, j) => doc.text(l, x + 2, y + 3.8 + j * (size * 0.42 + 0.6)));
        x += anchos[i];
      });
      doc.setDrawColor(...linea); doc.setLineWidth(0.2); doc.line(margen, y + h, ancho - margen, y + h);
      y += h;
    });
    y += 4;
  };
  const claveValor = filas => tabla([{ t: 'Campo', w: 0.36, bold: true }, { t: 'Dato', w: 0.64 }],
    filas.filter(([, v]) => v !== undefined).map(([k, v]) => [k, v || 'Por completar']));

  // ---------------------------------------------------------------- Portada
  base();
  fuente(8, 'bold', naranja); doc.text('LEY N.º 21.442 · DS N.º 7 MINVU', margen, y); y += 8;
  fuente(20, 'bold', tinta); doc.text('Acta de recepción del condominio', margen, y); y += 9;
  const c = acta.condominio ?? {};
  parrafo(`En ${c.comuna || '[comuna]'}, a ${acta.fecha_acta || '[fecha]'}, en el ${c.nombre || '[condominio]'}, ubicado en ${c.direccion || '[dirección]'}, comparecen las personas individualizadas en la sección 03, con el objeto de dejar constancia de la recepción del condominio por parte de ${acta.administrador}, en la modalidad que se indica a continuación.`, { size: 10 });

  seccion('01', 'Modalidad de la recepción');
  tabla([{ t: 'Modalidad', w: 0.28, bold: true }, { t: 'Descripción', w: 0.58 }, { t: 'Marcar', w: 0.14 }], [
    [MODALIDADES.inicial, 'Condominio nuevo. La persona natural o jurídica propietaria del condominio entrega al primer administrador, conforme a la Ley N.º 21.442 y al artículo 25 del DS N.º 7.', acta.modalidad === 'inicial' ? 'X' : ''],
    [MODALIDADES.cambio, 'Condominio en funcionamiento. El administrador saliente entrega al administrador entrante los bienes, documentos, fondos y antecedentes de la administración.', acta.modalidad === 'cambio' ? 'X' : '']
  ]);

  seccion('02', 'Individualización del condominio');
  claveValor([
    ['Nombre', c.nombre], ['RUT de la comunidad', c.rut], ['Dirección', [c.direccion, c.comuna, c.region].filter(Boolean).join(', ')],
    ['Tipo de condominio', c.tipo], ['Destino', c.destino], ['Número de unidades', c.unidades],
    ['Reglamento de copropiedad', c.reglamento], ['Certificado de copropiedad', c.certificado], ['Plano archivado', c.plano],
    ['Permiso de edificación', c.permiso], ['Recepción definitiva', c.recepcion_definitiva], ['Etapa o sector que se recibe', c.etapa]
  ]);

  seccion('03', 'Comparecientes');
  parrafo('Comparecen las siguientes personas, en la calidad que se indica:', { size: 9 });
  tabla([{ t: 'Calidad', w: 0.14, bold: true }, { t: 'Nombre o razón social', w: 0.3 }, { t: 'RUT', w: 0.15 }, { t: 'Representante', w: 0.26 }, { t: 'RUT', w: 0.15 }],
    acta.comparecientes.length ? acta.comparecientes.map(p => [p.calidad, p.nombre, p.rut, p.rep_nombre, p.rep_rut]) : [['', 'Sin comparecientes registrados', '', '', '']]);

  seccion('04', 'Antecedentes y plazo', acta.modalidad_texto);
  if (acta.antecedentes.length) claveValor(acta.antecedentes.map(a => [a.campo, [a.valor, a.nota].filter(Boolean).join('. ')]));
  if (acta.modalidad === 'cambio') parrafo('Conforme a la Ley N.º 21.442, concluido su mandato, el administrador saliente hace entrega de todos los documentos del condominio a quien le sucede en el cargo.', { size: 9 });

  seccion('05', 'Estado de los bienes comunes');
  parrafo(`Las partes recorrieron los bienes comunes correspondientes a ${c.etapa}. Cada instalación quedó registrada por tipología, con su cantidad, ubicación, estado de conservación y funcionamiento, y el estado de las garantías del fabricante cuando corresponde, en el Anexo 1, que forma parte integrante de esta acta. El registro fotográfico consta en el Anexo 2. La inspección se realizó el ${acta.fecha_inspeccion || acta.fecha_acta}.`, { size: 9 });
  tabla([{ t: 'Criterio', w: 0.3, bold: true }, { t: 'Escala', w: 0.7 }], [
    ['Estado (conservación)', ESTADOS_INSTALACION.map(([k, v]) => k + ': ' + v.toLowerCase()).join(' · ')],
    ['Func. (funcionamiento)', FUNCIONAMIENTO.map(([k, v]) => k + ': ' + v.toLowerCase()).join(' · ')],
    ['Garantía', 'V: vigente, con fecha de vencimiento · NV: no vigente · SI: sin información']
  ]);

  seccion('06', 'Observaciones');
  parrafo('Se identifican las siguientes instalaciones que presentan deterioro o mal funcionamiento, y los compromisos de solución acordados:', { size: 9 });
  tabla([{ t: 'N.º', w: 0.07, bold: true }, { t: 'Instalación (Anexo 1)', w: 0.25 }, { t: 'Observación', w: 0.36 }, { t: 'Responsable', w: 0.17 }, { t: 'Plazo', w: 0.15 }],
    acta.observaciones.length ? acta.observaciones.map(o => [String(o.n), o.instalacion, o.detalle, o.responsable, o.plazo]) : [['', 'Sin observaciones', '', '', '']]);
  parrafo('Otras circunstancias relevantes: ' + (acta.otras_circunstancias || 'no hay.'), { size: 9 });

  seccion('07', 'Archivo documental del condominio');
  parrafo('Quien entrega hace entrega de los siguientes documentos. Soporte: D, digital · M, material. Estado: R, recibido · P, pendiente · NA, no aplica.', { size: 9 });
  tabla([{ t: 'N.º', w: 0.07, bold: true }, { t: 'Documento', w: 0.47 }, { t: 'Base', w: 0.18 }, { t: 'Soporte', w: 0.13 }, { t: 'Estado', w: 0.15 }],
    acta.documentos.map(d => [d.n, d.documento + (d.drive?.nombre ? '\nArchivo: ' + d.drive.nombre : ''), d.base, d.soporte, d.estado]));

  if (acta.modalidad === 'cambio') {
    seccion('08', 'Traspaso financiero y administrativo', 'Solo cambio de administración');
    claveValor(acta.traspaso.map(a => [a.campo, [a.valor, a.nota].filter(Boolean).join('. ')]));
  }

  seccion(acta.modalidad === 'cambio' ? '09' : '08', 'Llaves, controles y medidores');
  tabla([{ t: 'Ítem', w: 0.36, bold: true }, { t: 'Cantidad o lectura', w: 0.26 }, { t: 'Observación', w: 0.38 }],
    acta.llaves.map(a => [a.campo, a.valor, a.nota]));

  seccion(acta.modalidad === 'cambio' ? '10' : '09', 'Reserva de derechos');
  parrafo('La firma de esta acta acredita el estado aparente de los bienes comunes a la fecha de la inspección y la entrega de los documentos indicados. No implica renuncia de la comunidad a las acciones que le correspondan por fallas o defectos que no fueran visibles a esa fecha, ni libera a quien entrega de su obligación respecto de los documentos y antecedentes pendientes.', { size: 9 });
  if (acta.modalidad === 'cambio') parrafo('En el cambio de administración, la recepción no constituye aprobación de las cuentas del administrador saliente, las que quedan sujetas a revisión del comité de administración y de la asamblea de copropietarios.', { size: 9 });

  seccion(acta.modalidad === 'cambio' ? '11' : '10', 'Firmas');
  parrafo(`Para constancia, firman los comparecientes en ${acta.n_ejemplares} ejemplares de igual tenor, quedando uno en poder de cada parte y otro en el archivo de documentos del condominio.`, { size: 9 });
  const firmas = acta.firmas.length ? acta.firmas : [{ calidad: 'Entrega' }, { calidad: 'Recibe' }];
  const colW = (max - 8) / 2;
  for (let i = 0; i < firmas.length; i += 2) {
    asegurar(42);
    [firmas[i], firmas[i + 1]].forEach((f, k) => {
      if (!f) return;
      const x = margen + k * (colW + 8);
      const img = f.foto_id ? imagenes[f.foto_id] : null;
      if (img?.data) {
        const h = 18, w = Math.min(colW, (img.w / img.h) * h || colW);
        try { doc.addImage(img.data, img.formato || 'PNG', x, y, w, h); } catch { /* firma ilegible: queda la línea */ }
      }
      doc.setDrawColor(...tinta); doc.setLineWidth(0.3); doc.line(x, y + 20, x + colW, y + 20);
      fuente(9, 'bold', tinta); doc.text(f.nombre || '______________________', x, y + 25);
      fuente(8, 'normal', gris); doc.text('RUT ' + (f.rut || '________________'), x, y + 29.5);
      doc.text(String(f.calidad || ''), x, y + 34);
    });
    y += 40;
  }

  // ---------------------------------------------------------------- Anexo 1
  nueva();
  seccion('A1', 'Anexo 1 · Inventario y estado por tipología');
  parrafo(`Registro de las instalaciones de bienes comunes de ${c.nombre || 'el condominio'}, ${c.etapa}. Se omiten las instalaciones marcadas como inexistentes en el condominio.`, { size: 9 });
  const grupos = [];
  for (const i of acta.instalaciones) {
    let g = grupos.find(x => x.nombre === i.tipologia);
    if (!g) { g = { nombre: i.tipologia, filas: [] }; grupos.push(g); }
    g.filas.push(i);
  }
  for (const g of grupos) {
    asegurar(20);
    fuente(9.5, 'bold', tinta); doc.text(g.nombre, margen, y); y += 3;
    tabla([{ t: 'Instalación', w: 0.27, bold: true }, { t: 'Cant.', w: 0.07 }, { t: 'Ubicación', w: 0.2 }, { t: 'Estado', w: 0.09 }, { t: 'Func.', w: 0.08 }, { t: 'Garantía', w: 0.16 }, { t: 'Foto N.º', w: 0.13 }],
      g.filas.map(i => [i.instalacion, String(i.cantidad ?? ''), i.ubicacion, i.estado, i.func,
        i.garantia ? i.garantia + (i.garantia === 'V' && i.garantia_vence ? ' ' + i.garantia_vence : '') : '', i.fotos.join(', ')]), { size: 8 });
  }
  if (!grupos.length) parrafo('No se registraron instalaciones.', { size: 9 });
  if (acta.instalaciones_sin_registrar?.length) parrafo('Instalaciones sin registrar en la inspección: ' + acta.instalaciones_sin_registrar.join(', ') + '.', { size: 8.5, color: gris });

  // ---------------------------------------------------------------- Anexo 2
  nueva();
  seccion('A2', 'Anexo 2 · Registro fotográfico');
  if (!acta.fotos.length) parrafo('No se registraron fotografías.', { size: 9 });
  const celdaW = (max - 6) / 2, celdaH = 98, imgH = 80;
  acta.fotos.forEach((f, k) => {
    const col = k % 2;
    if (col === 0 && y + celdaH > alto - 22) nueva();
    const x = margen + col * (celdaW + 6), y0 = y;
    const img = imagenes[f.foto_id];
    doc.setDrawColor(...linea); doc.setLineWidth(0.2); doc.rect(x, y0, celdaW, imgH);
    if (img?.data) {
      const escala = Math.min(celdaW / img.w, imgH / img.h);
      const w = img.w * escala, h = img.h * escala;
      try { doc.addImage(img.data, img.formato || 'JPEG', x + (celdaW - w) / 2, y0 + (imgH - h) / 2, w, h); }
      catch { fuente(8, 'normal', gris); doc.text('Imagen no disponible', x + 4, y0 + imgH / 2); }
    } else { fuente(8, 'normal', gris); doc.text('Imagen no disponible', x + 4, y0 + imgH / 2); }
    fuente(8.5, 'bold', tinta); doc.text(lineas('Foto ' + f.n + ' · ' + f.instalacion, celdaW, 8.5).slice(0, 1), x, y0 + imgH + 5);
    fuente(8, 'normal', gris); doc.text(lineas(f.descripcion || f.tipologia || '', celdaW, 8).slice(0, 2), x, y0 + imgH + 9.5);
    if (col === 1 || k === acta.fotos.length - 1) y += celdaH;
  });

  return doc.output('blob');
}

/* Sin tildes ni símbolos, como los demás PDF de la app: con un carácter no
 * ASCII, Chromium ignora el nombre y descarga el archivo como "download". */
export function nombrePdfActa(acta) {
  const nombre = String(acta?.condominio?.nombre || 'condominio').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9 _.-]+/g, ' ').replace(/\s+/g, ' ').trim() || 'condominio';
  return ('Acta de recepcion - ' + nombre).slice(0, 150) + '.pdf';
}

