import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {areasDisponibles,enlacesAdministracion} from '../src/lib/selectorModulos.js';
import {grupoDeRuta} from '../src/lib/area.js';
const leer=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');

test('Home principal y lateral ocultan Jarvis y conservan las cinco áreas, sin duplicación',()=>{
  const areas=areasDisponibles({id:'admin-qa',rol:'superadmin',activo:true});
  assert.deepEqual(areas.map(x=>x.id),['comercial','operacion','finanzas','documental','aprendizaje']);
  assert.equal(new Set(areas.map(x=>x.id)).size,5);
  assert.ok(!areas.some(x=>x.id==='jarvis'),'Jarvis oculto en navegación');
  assert.equal(grupoDeRuta('/jarvis'),null,'Jarvis es transversal: conserva el área de contexto');
  const rutas=areas.flatMap(x=>x.enlaces.map(e=>e.ruta));
  assert.equal(new Set(rutas).size,rutas.length,'Una ruta pertenece a una sola área');
  assert.equal(areas.find(x=>x.id==='operacion').enlaces.find(x=>x.ruta==='/comunidades').etiqueta,'Comunidades');
  assert.equal(areas.find(x=>x.id==='documental').ruta,'/documentos');
  assert.equal(areas.find(x=>x.id==='aprendizaje').ruta,'/conocimientos');
  assert.equal(grupoDeRuta('/documentos/nuevo'),'documental');
  assert.equal(grupoDeRuta('/conocimientos'),'aprendizaje');
  assert.equal(grupoDeRuta('/pipeline'),'comercial');
});
test('Permisos: ninguna opción se eleva de rol en la navegación unificada',()=>{
  const areas=rol=>areasDisponibles({id:rol,rol,activo:true});
  const nombres=rol=>areas(rol).map(x=>x.id);
  assert.deepEqual(nombres('jefatura'),['comercial','operacion','documental','aprendizaje']);
  assert.deepEqual(nombres('terreno'),['operacion','aprendizaje']);
  assert.deepEqual(nombres('cliente'),[]);
  assert.deepEqual(areasDisponibles({rol:'superadmin',activo:false}),[]);
  assert.ok(!areas('jefatura').find(x=>x.id==='operacion').enlaces.some(x=>x.ruta==='/proveedores'));
  assert.ok(!areas('jefatura').find(x=>x.id==='comercial').enlaces.some(x=>x.ruta==='/seo'));
  assert.ok(areas('admin').some(x=>x.id==='finanzas'));
});
test('No existen Cambio de vista global ni Inicio redundante en Comercial',()=>{
  const home=leer('src/paginas/SeleccionArea.jsx');
  const panel=leer('src/componentes/PanelEscritorio.jsx');
  const pipeline=leer('src/paginas/panel/Pipeline.jsx');
  assert.match(home,/areasDisponibles\(perfil\)/);
  assert.match(panel,/areasDisponibles\(perfil\)/);
  assert.doesNotMatch(home,/Cambiar vista|Por módulos|Por áreas|mostrarOpcionesVista/);
  assert.doesNotMatch(pipeline,/‹ Inicio|inicioSegunArea/);
  assert.match(panel,/Home principal/);
  assert.match(panel,/alternarGrupo\(item\.id\)/);
  assert.doesNotMatch(panel,/mostrarPanelIzquierdo = esCliente \|\| enOperacion/);
  assert.match(pipeline,/cambiarModoCRM\('lista'\)/);
  assert.match(pipeline,/pipeline-lista-tabla/);
  assert.match(pipeline,/cambiarModoCRM\('embudo'\)/);
});
test('La biblioteca conserva 202 fichas con referencias y 160 cápsulas automáticas', async()=>{
  const { readFileSync } = await import('node:fs');
  const datos=JSON.parse(readFileSync(new URL('../src/datos/ley21442.contenidos.json',import.meta.url),'utf8'));
  assert.equal(datos.contenidos.length,202);
  assert.equal(datos.contenidos.filter(x=>x.automatico).length,160);
  assert.equal(new Set(datos.contenidos.map(x=>x.id)).size,202);
  for(const item of datos.contenidos) {
    assert.ok(item.referencia && item.texto && item.explicacion && item.categoria,'Cápsula incompleta: '+item.id);
  }
});

test('Home aprobado: cinco tarjetas por área, ajustes superiores y destinos desplegables accesibles',()=>{
  const home=leer('src/paginas/SeleccionArea.jsx');
  const estilos=leer('src/paginas/SeleccionArea.css');
  // Los enlaces y permisos son los del mismo catálogo del menú lateral.
  assert.match(home,/areasDisponibles\(perfil\)/);
  assert.match(home,/area\.enlaces\.map\(enlace=>/);
  assert.match(home,/entrar\(area,enlace\.ruta\)/);
  assert.match(home,/guardarArea\(area\.area\)/);
  // Accesos plegables: uno abierto, estado y destino vinculados por ARIA.
  assert.match(home,/useState\(null\)/);
  assert.match(home,/setAreaAbierta\(v=>v===area\.id\?null:area\.id\)/);
  assert.match(home,/aria-expanded=\{abierta\}/);
  assert.match(home,/aria-controls=\{'home-area-'\+area\.id\}/);
  assert.match(home,/hidden=\{!abierta\}/);
  assert.match(estilos,/\.seleccion-home__submodulos\[hidden\]\{display:none\}/);
  // Administración se despliega en cabecera, con nombre accesible en móvil.
  assert.match(home,/className="seleccion-home__barra"/);
  assert.match(home,/aria-label="Administración y ajustes"/);
  assert.match(home,/enlacesAdministracion\(perfil\)/);
  assert.match(home,/setAdministracionAbierta\(v=>!v\)/);
  assert.match(home,/id="home-administracion"/);
  // Layout 3/2/1 y tamaño táctil compatible con teléfonos.
  assert.match(estilos,/grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(estilos,/grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(estilos,/grid-template-columns:minmax\(0,1fr\)/);
  assert.match(estilos,/min-height:44px/);
  assert.match(estilos,/button:focus-visible/);
  assert.match(home,/PRESENTACION\[area\.id\]/);
  // Jarvis: única tarjeta directa, con el mismo destino y permisos del catálogo.
  assert.match(home,/if\(area\.directo\)return/);
  assert.match(home,/onClick=\{\(\)=>entrar\(area,area\.ruta\)\}/);
  assert.match(home,/<IconoArea tipo=\{vista\.icono\}/);
  assert.doesNotMatch(home,/Cambiar vista|Por módulos|Por áreas|mostrarOpcionesVista/);
});

test('Cada área conserva opciones y Operaciones las agrupa por sección',()=>{
  const perfil={id:'qa',rol:'superadmin',activo:true};
  const areas=areasDisponibles(perfil);
  const operaciones=areas.find(g=>g.id==='operacion');
  assert.deepEqual(operaciones.enlaces.map(e=>e.etiqueta),[
    'Operaciones','Comunidades','Vista Cliente','Bitácora','Mapa',
    'Nuevo levantamiento','Plantillas de levantamiento','Mantenciones','Agenda','Recepción y atención'
  ]);
  const comercial=areas.find(g=>g.id==='comercial');
  assert.deepEqual(comercial.enlaces.map(e=>e.etiqueta),[
    'Comercial','Arriendos y ventas','SEO y analítica','Plantillas de correo'
  ]);
  assert.deepEqual([...new Set(operaciones.enlaces.map(e=>e.seccion).filter(Boolean))],['Comunidades','Terreno','Contactos']);
  assert.equal(operaciones.enlaces.filter(e=>e.ruta==='/whatsapp').length,1);
  assert.equal(operaciones.enlaces.filter(e=>e.ruta==='/vista-cliente').length,1);
  assert.ok(!comercial.enlaces.some(e=>e.ruta==='/propuestas'));
  assert.equal(new Set(operaciones.enlaces.map(e=>e.ruta)).size,operaciones.enlaces.length);
  assert.equal(grupoDeRuta('/vista-cliente'),'operacion');
  assert.ok(!enlacesAdministracion(perfil).some(e=>e.ruta==='/vista-cliente'));
  assert.ok(!enlacesAdministracion({rol:'jefatura',activo:true}).some(e=>e.ruta==='/vista-cliente'));
  assert.equal(areasDisponibles({rol:'jefatura',activo:true}).find(g=>g.id==='operacion').enlaces.some(e=>e.ruta==='/vista-cliente'),true);
  assert.equal(areasDisponibles({rol:'terreno',activo:true}).find(g=>g.id==='operacion').enlaces.some(e=>e.ruta==='/vista-cliente'),false);
  const jefatura=areasDisponibles({rol:'jefatura',activo:true}).find(g=>g.id==='operacion');
  assert.ok(!jefatura.enlaces.some(e=>e.ruta==='/proveedores'));
  assert.ok(!jefatura.enlaces.some(e=>e.ruta==='/whatsapp'));
  const terreno=areasDisponibles({rol:'terreno',activo:true}).find(g=>g.id==='operacion');
  assert.deepEqual(terreno.enlaces.map(e=>e.etiqueta),[
    'Operaciones','Comunidades','Bitácora','Mapa','Mantenciones'
  ]);
});

test('Home y lateral usan el catálogo común con subgrupos en Operaciones',()=>{
  const home=leer('src/paginas/SeleccionArea.jsx');
  const lateral=leer('src/componentes/PanelEscritorio.jsx');
  assert.match(home,/area.enlaces.map\(enlace=>/);
  assert.match(lateral,/agruparEnlaces\(item.enlaces\)/);
  assert.doesNotMatch(home,/area.secciones|alternarSubmenu|submenuAbierto/);
  assert.match(lateral,/className="navegacion-subgrupo"/);
  assert.match(home,/enlacesAdministracion\(perfil\)/);
  assert.match(lateral,/enlacesAdministracion\(perfil\)/);
});

import {barraInterna,agruparEnlaces} from '../src/lib/selectorModulos.js';
test('Barra fija por perfil, sin conceder acceso comercial a terreno',()=>{
 for(const rol of ['superadmin','admin','jefatura'])assert.deepEqual(barraInterna({rol,activo:true}).map(x=>x.etiqueta),['Inicio','Comercial','Comunidades','Avisos']);
 assert.deepEqual(barraInterna({rol:'terreno',activo:true}).map(x=>x.etiqueta),['Inicio','Levantamientos','Comunidades','Avisos']);
 assert.deepEqual(barraInterna({rol:'cliente',activo:true}),[]);
 assert.deepEqual(barraInterna({rol:'admin',activo:false}),[]);
 const op=areasDisponibles({rol:'admin',activo:true}).find(x=>x.id==='operacion');
 assert.deepEqual(agruparEnlaces(op.enlaces).map(x=>x.nombre),['','Comunidades','Terreno','Contactos']);
});
