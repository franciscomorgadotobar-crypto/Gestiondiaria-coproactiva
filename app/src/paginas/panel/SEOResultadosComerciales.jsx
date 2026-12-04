import {useEffect,useState} from 'react';
import {Link} from 'react-router-dom';
import {supabase} from '../../lib/supabase';
import {resumenSEO} from '../../lib/seoResultados';
export default function SEOResultadosComerciales({compacto=false}){
 const [filas,setFilas]=useState(null),[error,setError]=useState('');
 useEffect(()=>{let vivo=true;async function cargar(){try{const {data,error}=await supabase.from('seo_resultados_diarios').select('fecha,capturado_en,datos').order('fecha',{ascending:false}).limit(90);if(error)throw error;if(vivo)setFilas(data||[])}catch(e){if(vivo)setError(e.message||'Sin datos')}}void cargar();return()=>{vivo=false}},[]);
 const r=resumenSEO(filas?.[0]);
 return <section className="tarjeta seo-mini-card" style={{marginBottom:16}}>
 <h2 className="h4">{compacto?'SEO y contenidos pendientes':'Impacto comercial y gestión SEO'}</h2>
 {error?<p role="alert">{error}</p>:!r?<p>{filas?'Todavía no hay capturas.':'Consultando captura diaria…'}</p>:<>
 <p className="micro">Última captura: {new Date(r.capturadoEn).toLocaleString('es-CL',{timeZone:'America/Santiago'})} (Chile). Datos acumulados, salvo donde se indica período.</p>
 {compacto?<><p><strong>{r.pendientes}</strong> oportunidades pendientes · {r.planificadas} planificadas · {r.revision} contenidos en revisión.</p><p>{r.programados} contenidos programados en próximos 7 días · {r.atrasados} atrasados.</p><Link to="/seo?vista=oportunidades">Revisar oportunidades SEO</Link></>:<>
 <div className="seo-kpis">{[['Prospectos web',r.web],['Nuevos web, últimos 28 días',r.nuevos],['En propuesta',r.propuestas],['Ganados web',r.ganados],['Perdidos web',r.perdidos],['Artículos publicados',r.publicados]].map(([k,v])=><div className="seo-kpi" key={k}><span className="seo-kpi-titulo">{k}</span><strong className="seo-kpi-dato">{v}</strong></div>)}</div>
 <p><strong>Trazabilidad:</strong> {r.utm} de {r.formularios} formularios tienen algún dato UTM{r.cobertura===null?'':' ('+(100*r.cobertura).toFixed(0)+'%)'}. {r.organicoDeclarado} formularios declaran medio organic.</p>
 <p className="micro">Un prospecto de origen web no equivale a un prospecto atribuido a SEO. Sin atribución suficiente, no se calcula retorno comercial del tráfico orgánico.</p>
 <details><summary>Histórico de capturas diarias</summary><div className="seo-tabla-scroll"><table className="seo-tabla"><thead><tr><th>Fecha</th><th>Web</th><th>Propuestas</th><th>Ganados</th><th>UTM</th></tr></thead><tbody>{filas.map(f=>{const x=resumenSEO(f);return <tr key={f.fecha}><td>{x.fecha}</td><td>{x.web}</td><td>{x.propuestas}</td><td>{x.ganados}</td><td>{x.utm}/{x.formularios}</td></tr>})}</tbody></table></div></details>
 </>}
 </>}
 </section>;
}
