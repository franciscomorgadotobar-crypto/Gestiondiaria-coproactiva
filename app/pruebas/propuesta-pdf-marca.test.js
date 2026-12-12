import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {OPCIONES_PROPUESTA,pdfArchivadoVigente} from '../src/lib/propuestasProspectos.js';
const pdf=readFileSync(new URL('../src/lib/propuestaPdf.js',import.meta.url),'utf8');
test('exportador conserva imagen original y acentos corporativos',()=>{
 assert.match(pdf,/await logoDesdeImagen\(n\)/);
 assert.match(pdf,/naranja=\[213,134,59\]/);
 assert.match(pdf,/r\.total\?tinta/);
});
test('exportador conserva márgenes, agrupación de tablas y evita salto doble',()=>{
 assert.match(pdf,/const m=20/);
 assert.match(pdf,/alturaTabla<=lim-inicio/);
 assert.doesNotMatch(pdf,/if\(y>24\)pagina/);
 assert.match(pdf,/getNumberOfPages/);
});

test('si falla regenerar, el PDF anterior solo se mantiene para la misma propuesta',()=>{
 const archivo={id:'sintetico',nombre:'propuesta.pdf',versionGenerador:3};
 const anterior={nombre:'Propuesta de prueba',prospecto_id:'qa',
  datos:{montoFijo:'123456',comunidad:'Ñuñoa',pdfArchivado:archivo},
  opciones:{portada:true}};
 const payload={nombre:anterior.nombre,prospecto_id:'qa',
  datos:{comunidad:'Ñuñoa',montoFijo:'123456',pdfArchivado:null},opciones:OPCIONES_PROPUESTA};
 const normalizar=datos=>datos;
 assert.deepEqual(pdfArchivadoVigente(anterior,payload,normalizar),archivo);
 assert.equal(pdfArchivadoVigente(anterior,{...payload,datos:{...payload.datos,montoFijo:'200000'}},normalizar),null);
 assert.equal(pdfArchivadoVigente(anterior,{...payload,opciones:{...payload.opciones,portada:false}},normalizar),null);
 assert.equal(pdfArchivadoVigente(anterior,{...payload,prospecto_id:'otra'},normalizar),null);
 assert.equal(pdfArchivadoVigente(anterior,{...payload,nombre:'Otra propuesta'},normalizar),null);
 assert.equal(pdfArchivadoVigente(null,payload,normalizar),null);
});
