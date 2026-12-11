import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
const url='http://127.0.0.1:5173';
for(let i=0;i<60;i++){
 try{if((await fetch(url)).ok)break;}catch{}
 if(i===59)throw new Error('Vite no disponible');
 await new Promise(r=>setTimeout(r,1000));
}
const browser=await chromium.launch({headless:true});
try{
 const page=await browser.newPage();
 await page.goto(url);
 const result=await page.evaluate(async ()=>{
  const {generarPdfPropuesta}=await import('/src/lib/propuestaPdf.js');
  const vista=document.createElement('div');
  vista.innerHTML='<div class="propuesta-portada"><div class="propuesta-etiqueta-portada">Propuesta comercial</div><h1>Administración integral de edificios y condominios.</h1><p>Gestión profesional basada en la Ley N°21.442.</p></div><section class="propuesta-presentacion"><div><span>01</span><h2>Presentación</h2></div><p>Prueba de Ñuñoa: información, gestión y atención.</p><table><thead><tr><th>Área</th><th>Descripción</th></tr></thead><tbody><tr><td>Administración</td><td>Gestión y control</td></tr></tbody></table></section>';
  const file=await generarPdfPropuesta(vista,'Comunidad de prueba');
  const bytes=new Uint8Array(await file.arrayBuffer());
  return {mime:file.type,bytes:Array.from(bytes)};
 });
 assert.equal(result.mime,'application/pdf');
 const pdf=Buffer.from(result.bytes);
 assert.equal(pdf.subarray(0,4).toString(),'%PDF');
 const raw=pdf.toString('latin1');
 assert.match(raw,/\/BaseFont\s*\/[^\s]*Montserrat-(?:Light|300)/);
 assert.match(raw,/\/BaseFont\s*\/[^\s]*Montserrat-(?:SemiBold|600)/);
 assert.match(raw,/\/BaseFont\s*\/[^\s]*Montserrat-(?:Bold|700)/);
 assert.match(raw,/\/BaseFont\s*\/[^\s]*SourceSansPro-(?:Regular|400)/);
 assert.ok((raw.match(/\/FontFile2\b/g)||[]).length>=4,'Fuentes TrueType realmente incrustadas');
 await mkdir('artifacts/ui',{recursive:true});
 await writeFile('artifacts/ui/propuesta-tipografias.pdf',pdf);
 console.log('PDF generado en Chromium con familias y pesos corporativos');
}finally{await browser.close();}
