import test from 'node:test';
import assert from 'node:assert/strict';
import {prepararHallazgosSEO,guardarHallazgosSEO} from '../src/lib/seoRegistroOportunidades.js';
const signal={id:'consulta:Administración',clase:'consulta',consulta:'Administración',titulo:'Revisar',fuente:'Google',metricas:{clicks:3,impresiones:100}};
test('identidad normalizada y período real de consulta',()=>{const [h]=prepararHallazgosSEO([signal],{desde:'2026-10-01',hasta:'2026-10-28'});assert.equal(h.clave,'consulta:administracion');assert.equal(h.evidencia.hasta,'2026-10-28');assert.deepEqual(h.evidencia.metricas,signal.metricas)});
test('no guarda alertas de conexión como hallazgos',()=>assert.equal(prepararHallazgosSEO([{id:'conexiones',titulo:'Conectar',clase:'conexiones',fuente:'Google'}],null).length,0));
test('evidencia técnica fechada sin inventar datos de Google',()=>{const [h]=prepararHallazgosSEO([{id:'tecnico:/blog:canonical',clase:'tecnico',titulo:'Canonical',fuente:'HTML',ruta:'/blog/'}],null,'2026-12-04');assert.equal(h.evidencia.fecha,'2026-12-04');assert.equal(h.evidencia.metricas,null)});
test('envía lotes acotados y acumula escrituras',async()=>{let llamadas=[];const s={rpc:async(n,p)=>{llamadas.push([n,p.p_hallazgos.length]);return {data:p.p_hallazgos.length}}};assert.equal(await guardarHallazgosSEO(s,Array(201).fill(signal)),201);assert.deepEqual(llamadas.map(x=>x[1]),[100,100,1])});
test('no oculta error de persistencia',async()=>{await assert.rejects(guardarHallazgosSEO({rpc:async()=>({error:Error('sin permiso')})},[signal]),/sin permiso/)});
