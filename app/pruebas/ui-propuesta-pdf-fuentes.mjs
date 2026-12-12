import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {inflateSync} from 'node:zlib';
import {mkdir,writeFile} from 'node:fs/promises';
const url='http://127.0.0.1:5173';
for(let i=0;i<60;i++){
 try{if((await fetch(url)).ok)break;}catch{}
 if(i===59)throw new Error('Vite no disponible');
 await new Promise(r=>setTimeout(r,1000));
}
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||undefined});
try{
 const page=await browser.newPage();
 await page.goto(url);
 const result=await page.evaluate(async ()=>{
  const {generarPdfPropuesta}=await import('/src/lib/propuestaPdf.js');
  const vista=document.createElement('div');
  vista.innerHTML='<div class="propuesta-portada"><div class="propuesta-etiqueta-portada">Propuesta comercial</div><h1>Administración integral de edificios y condominios.</h1><p>Gestión profesional basada en la Ley N°21.442.</p></div><section class="propuesta-presentacion"><div><span>01</span><h2>Presentación</h2></div><p>Prueba de Ñuñoa: información, gestión y atención.</p><ul><li>Viñeta de prueba</li></ul><p>Total $123.456</p><table><thead><tr><th>Área</th><th>Descripción</th></tr></thead><tbody><tr><td>Administración</td><td>Gestión y control</td></tr></tbody></table></section>';
  const file=await generarPdfPropuesta(vista,'Comunidad de prueba');
  const bytes=new Uint8Array(await file.arrayBuffer());
  return {mime:file.type,bytes:Array.from(bytes)};
 });
 const pdf=Buffer.from(result.bytes);
 const archivo='artifacts/ui/propuesta-tipografias.pdf';
 await mkdir('artifacts/ui',{recursive:true});
 await writeFile(archivo,pdf);
 assert.equal(result.mime,'application/pdf');
 assert.equal(pdf.subarray(0,4).toString(),'%PDF');

 // pdffonts examina los descriptores y flujos reales, no los nombres de los TTF.
 const fuentes=execFileSync('pdffonts',[archivo],{encoding:'utf8'});
 for (const [alias,cantidad] of [['MontserratLight',1],['MontserratSemibold',1],['MontserratBold',1],['SourceSansPro',2]]) {
  const filas=fuentes.split('\n').filter(fila=>fila.trim().split(/\s+/)[0]===alias);
  assert.equal(filas.length,cantidad,alias);
  for(const fila of filas)assert.match(fila,/Identity-H\s+yes\s+(?:no|yes)\s+yes/);
 }

 const texto=execFileSync('pdftotext',['-layout',archivo,'-'],{encoding:'utf8'});
 assert.ok(texto.includes('Prueba de Ñuñoa: información, gestión y atención.'));
 assert.match(texto,/•\s+Viñeta de prueba/);
 assert.ok(texto.includes('Total $123.456'));

 // Verifica el tracking de portada en el stream que realmente dibuja el PDF.
 const raw=pdf.toString('latin1');
 const streams=[...raw.matchAll(/<<[^<>]*\/Filter \/FlateDecode[^<>]*>>\s*stream\r?\n([\s\S]*?)\r?\nendstream/g)];
 const portada=streams.map(([,binario])=>inflateSync(Buffer.from(binario,'latin1')).toString('latin1'))
   .find(contenido=>contenido.includes(' Tc')&&contenido.includes(' Tj'));
 assert.ok(portada,'Falta el stream de texto de portada');
 const espaciados=[...portada.matchAll(/(-?\d+(?:\.\d+)?) Tc/g)].map(registro=>Number(registro[1]));
 assert.ok(espaciados.some(valor=>Math.abs(valor-3.24)<.001),'Falta el tracking del rótulo');
 assert.ok(espaciados.some(valor=>Math.abs(valor+.58)<.001),'Falta el tracking del título');
 console.log('PDF generado en Chromium con familias y pesos corporativos');
}finally{await browser.close();}
