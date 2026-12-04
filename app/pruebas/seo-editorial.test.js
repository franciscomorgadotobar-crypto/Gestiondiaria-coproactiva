import test from 'node:test';
import assert from 'node:assert/strict';
import {slugSEO,bloquesEditoriales,nuevoEditorialSEO,validarEditorialSEO,datosEditorialSEO} from '../src/lib/seoEditorial.js';
test('slug estable en español',()=>assert.equal(slugSEO('¿Cómo cambiar de administración?'),'como-cambiar-de-administracion'));
test('bloques de artículo preservan texto no ejecutable',()=>assert.deepEqual(bloquesEditoriales('## Título\n\nPárrafo <script>alert(1)</script>\n\n- uno\n- dos'),[{tipo:'h2',texto:'Título'},{tipo:'p',texto:'Párrafo <script>alert(1)</script>'},{tipo:'ul',items:['uno','dos']}]));
test('borrador vinculado y revisión sin datos incompletos',()=>{const d=nuevoEditorialSEO('Cambio de administrador','contenido:tema:cambio-administrador');assert.equal(d.oportunidad_clave,'contenido:tema:cambio-administrador');assert.equal(validarEditorialSEO(d).length,0);assert.ok(validarEditorialSEO(d,'revision').length>0);assert.equal(datosEditorialSEO(d,'borrador').estado,'borrador')});
test('rechaza rutas de imagen ajenas y fuentes inseguras',()=>{const d={...nuevoEditorialSEO('Cambio de administración'),imagen_url:'https://externo.cl/a.png',fuentes:['javascript:alert(1)']};assert.equal(validarEditorialSEO(d).length,2)});
