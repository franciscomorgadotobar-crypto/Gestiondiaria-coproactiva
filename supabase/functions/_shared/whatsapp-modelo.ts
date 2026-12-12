// Elige el modelo para la capa de comprensión. Con ANTHROPIC_API_KEY usa Claude
// Haiku 5.5; si no, la clave de Groq que el bot ya tiene. Sin ninguna, no hay modelo
// y el flujo sigue solo con sus reglas.
import { llamadorGroq, MODELO_ANTHROPIC } from './whatsapp-comprension.mjs';
export async function crearLlamador():Promise<((sistema:string,consulta:string,esquema:any)=>Promise<string>)|null> {
  const anthropicKey=Deno.env.get('ANTHROPIC_API_KEY')?.trim();
  if(anthropicKey) {
    // Import dinámico: solo se carga cuando existe la clave.
    const {default:Anthropic}=await import('npm:@anthropic-ai/sdk');
    const client=new Anthropic({apiKey:anthropicKey,timeout:8000,maxRetries:0});
    return async(sistema,consulta,esquema)=>{
      const r:any=await client.messages.create({
        model:MODELO_ANTHROPIC,max_tokens:400,system:sistema,
        thinking:{type:'disabled'},
        output_config:{effort:'low',format:{type:'json_schema',schema:esquema}},
        messages:[{role:'user',content:consulta}]
      } as any);
      if(r.stop_reason!=='end_turn')throw new Error('stop_'+r.stop_reason);
      return r.content.filter((b:any)=>b.type==='text').map((b:any)=>b.text).join('');
    };
  }
  return llamadorGroq(Deno.env.get('GROQ_API_KEY')?.trim());
}
// Quién recibe las mejoras: 'apagado' (por defecto, nadie), 'numeros' (solo los
// números de WHATSAPP_MEJORAS_NUMEROS, para probar) o 'todos'. Los secretos de
// Supabase mandan; si no existen, se usa globalThis.WHATSAPP_MEJORAS, que la entrada
// publicada puede fijar ({modo,numeros}) sin dejar números en el repositorio.
export function mejorasActivas(waId:string):boolean {
  const respaldo=(globalThis as any).WHATSAPP_MEJORAS??{};
  const modo=String(Deno.env.get('WHATSAPP_MEJORAS_MODO')??respaldo.modo??'apagado').trim();
  if(modo==='todos')return true;
  if(modo!=='numeros')return false;
  const lista=String(Deno.env.get('WHATSAPP_MEJORAS_NUMEROS')??respaldo.numeros??'').split(',').map(x=>x.replace(/\D/g,'')).filter(Boolean);
  return lista.includes(String(waId??'').replace(/\D/g,''));
}
