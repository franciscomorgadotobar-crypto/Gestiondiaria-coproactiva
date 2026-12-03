import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,statSync} from 'node:fs';
import {join} from 'node:path';

/* Paleta, tipografía y botones de marca (manual KV - coproactiva.pdf).
 * Evita que vuelvan los naranjos sueltos, los grosores intermedios y los
 * botones grises en mayúsculas espaciadas de 11 px. */
const leer=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const tokens=leer('src/estilos/tokens.css');
const base=leer('src/estilos/base.css');
const identidad=leer('src/estilos/identidad-app.css');
const home=leer('src/paginas/SeleccionArea.css');

function archivos(dir,ext){
  const raiz=new URL('../'+dir+'/',import.meta.url).pathname;
  const salida=[];
  (function recorrer(d){
    for(const n of readdirSync(d)){
      const r=join(d,n);
      if(statSync(r).isDirectory())recorrer(r);
      else if(ext.some(e=>n.endsWith(e)))salida.push(r);
    }
  })(raiz);
  return salida;
}

test('tokens con la paleta oficial del manual y acción en azul pizarra',()=>{
  for(const [token,valor] of [['--azul-pizarra','#516576'],['--verde-marca','#73a882'],
    ['--beige-marca','#dad4c8'],['--base-clara','#fcfcfb'],['--base-oscura','#1e1a13']])
    assert.match(tokens,new RegExp(token+':\\s*'+valor+';'),token);
  assert.match(tokens,/--accion:\s*var\(--azul-pizarra\);/);
  assert.match(tokens,/--t-titulo:\s*clamp\(24px, 2\.2vw, 28px\);/);
  assert.match(tokens,/--t-boton:\s*15px;/);
  assert.match(tokens,/--t-minimo:\s*13px;/);
});

test('botón principal legible: azul de marca, frase normal y 15 px',()=>{
  const boton=base.match(/\n\.boton \{[^}]*\}/)[0];
  assert.match(boton,/background: var\(--accion\)/);
  assert.match(boton,/font: 600 var\(--t-boton\)/);
  assert.match(boton,/text-transform: none/);
  assert.match(boton,/letter-spacing: 0;/);
  assert.match(identidad,/\.modulo-unificado \.boton:not\(\.boton-secundario\):not\(\.boton-texto\) \{\s*background:var\(--accion\)/);
  assert.doesNotMatch(identidad,/letter-spacing:\.09em/);
});

test('íconos del Home sin azules, verdes ni morados ajenos a la marca',()=>{
  for(const ajeno of ['#2365b0','#28793d','#654097','#1d6595','#e6f0ff','#eee7fc'])
    assert.ok(!home.includes(ajeno),ajeno);
  assert.match(home,/\.seleccion-home__icono\{[^}]*color:var\(--azul-pizarra\);background:var\(--beige-suave\)/);
});

test('solo tres grosores de letra en las hojas de estilo',()=>{
  const raros=[];
  for(const archivo of archivos('src',['.css'])){
    const css=readFileSync(archivo,'utf8');
    for(const m of css.matchAll(/font(?:-weight)?\s*:\s*(450|500|650|750|760|780|800)\b/g))
      raros.push(archivo.split('/src/')[1]+': '+m[0]);
  }
  assert.deepEqual(raros,[]);
});

test('sin naranjos sueltos que reemplacen el naranja de marca',()=>{
  const sueltos=['#ed7130','#bc672c','#c46020','#bd5e25','#a7531f','#9c4c1c','#a44c18'];
  const hallados=[];
  for(const archivo of archivos('src',['.css','.jsx'])){
    if(archivo.endsWith('PropuestaDocumento.jsx'))continue;
    const texto=readFileSync(archivo,'utf8').toLowerCase();
    for(const c of sueltos)if(texto.includes(c))hallados.push(archivo.split('/src/')[1]+' '+c);
  }
  assert.deepEqual(hallados,[]);
});

test('pictogramas compartidos con geometría lineal y accesibilidad',()=>{
  const iconos=leer('src/componentes/Icono.jsx');
  assert.match(iconos,/strokeWidth="1\.8"/);
  assert.match(iconos,/aria-hidden="true"/);
  for(const nombre of ['buscar','documento','plantilla','carpeta','nube','check','casilla-vacia',
    'casilla-check','editar','telefono','correo','candado','campana','ajustes','menu',
    'actualizar','mas','bloqueado','estado','idea','lista','compartir'])
    assert.ok(iconos.includes(nombre),'Falta icono '+nombre);
});

test('sin símbolos tipográficos ni emojis antiguos en el código de la app',()=>{
  const prohibidos=['♧','☷','▱','⌕','☰','⚙','☁','💡','📁','🔒','👋'];
  const hallados=[];
  for(const archivo of archivos('src',['.jsx','.js','.css'])){
    const codigo=readFileSync(archivo,'utf8');
    for(const simbolo of prohibidos)if(codigo.includes(simbolo))
      hallados.push(archivo.split('/src/')[1]+' '+simbolo);
  }
  assert.deepEqual(hallados,[]);
});
