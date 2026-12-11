import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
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
