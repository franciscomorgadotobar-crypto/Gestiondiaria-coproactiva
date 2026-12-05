import test from 'node:test';
import assert from 'node:assert/strict';
import {calcularConsumoWA} from '../../app/src/lib/whatsappConsumo.js';
test('cuenta entregados API, no recibidos, teléfono ni fallidos',()=>{const c=calcularConsumoWA({bot_entregados:43,administracion_entregados:7,recibidos:500,telefono:200,api_fallidos:3});assert.equal(c.usados,50);assert.equal(c.disponibles,950);assert.equal(c.costo,0);});
test('cupo, umbrales y excedente en Chile',()=>{for(const [usados,alerta] of [[799,0],[800,80],[900,90],[1000,100]])assert.equal(calcularConsumoWA({bot_entregados:usados}).alerta,alerta);assert.equal(Math.round(calcularConsumoWA({bot_entregados:1100}).costo*100),176584);assert.equal(calcularConsumoWA({bot_entregados:1100,otros_mercados:1}).costo,null);});
