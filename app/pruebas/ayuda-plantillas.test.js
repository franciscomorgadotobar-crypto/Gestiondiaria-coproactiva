import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const leer=p=>readFileSync(new URL('../src/paginas/panel/'+p,import.meta.url),'utf8');
test('Ayuda de plantillas de correo conserva convenciones y variables, plegadas',()=>{
 const ui=leer('PlantillasCorreo.jsx');
 assert.match(ui,/<details className="plantillas-correo-ayuda">\s*<summary[^>]*>Ayuda<\/summary>[\s\S]*?Variables frecuentes:[\s\S]*?Convenciones del catálogo[\s\S]*?<\/details>/);
 assert.match(ui,/<details key=\{actual\} className="plantillas-correo-ayuda plantillas-correo-ayuda-editor">[\s\S]*?VARIABLES_CORREO\.map[\s\S]*?<\/details>/);
 assert.match(ui,/cuerpo:x\.cuerpo\+v/);
 assert.match(ui,/cuerpo:variante\.cuerpo\+v/);
});
test('Crear documento usa acciones claras y conserva manejador y ruta originales',()=>{
 const ui=leer('DocumentoEditor.jsx');
 assert.match(ui,/onClick=\{restaurarTextoBase\}>Volver al texto original<\/button>/);
 assert.match(ui,/to=\{'\/documentos\/plantillas\/'\+tipo\}>Editar el modelo<\/Link>/);
 assert.match(ui,/function restaurarTextoBase\(\)\{\s*if\(!window\.confirm/);
});
