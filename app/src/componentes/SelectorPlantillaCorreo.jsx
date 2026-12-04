import {useEffect,useId,useState} from 'react';
import {buscarPlantillasCorreo,categoriasCorreo,categoriaCorreo,esSeguimientoCorreo} from '../lib/plantillasCorreo';
import Icono from './Icono';
import './SelectorPlantillaCorreo.css';

export default function SelectorPlantillaCorreo({plantillas=[],value='',onChange,disabled=false}){
 const id=useId();
 const [consulta,setConsulta]=useState('');
 const [categoria,setCategoria]=useState('Todas');
 const [abierto,setAbierto]=useState(false);
 const actual=plantillas.find(p=>p.id===value);
 useEffect(()=>{setConsulta('');setCategoria('Todas');setAbierto(false);},[value]);
 const opciones=buscarPlantillasCorreo(plantillas,consulta,categoria);
 const categorias=categoriasCorreo(plantillas);
 const orden=categoriasCorreo(opciones);
 // Mostrar coincidencias con su categoría y no duplicar entradas.
 const elegir=p=>{onChange(p.id);setAbierto(false);setConsulta('');setCategoria('Todas');};
 return <section className="selector-plantilla-correo" aria-label="Elegir plantilla de correo">
   <label htmlFor={id} className="etiqueta-campo">Plantilla (opcional)</label>
   {actual&&<div className="selector-plantilla-correo-actual"><span><strong>{actual.nombre}</strong><small>{categoriaCorreo(actual)}</small></span>
     <button type="button" className="boton boton-texto" disabled={disabled} onClick={()=>{onChange('');setConsulta('');}}>Quitar selección</button></div>}
   <div className="selector-plantilla-correo-buscar">
     <input id={id} type="search" value={consulta} disabled={disabled}
       placeholder="Buscar plantilla…" autoComplete="off" aria-controls={id+'-resultados'} aria-expanded={abierto}
       onFocus={()=>setAbierto(true)}
       onChange={e=>{setConsulta(e.target.value);setAbierto(true);}}
       onKeyDown={e=>{if(e.key==='Escape'){setAbierto(false);}if(e.key==='Enter'){e.preventDefault();if(opciones.length===1)elegir(opciones[0]);else setAbierto(true);}}}/>
     <button type="button" className="boton boton-secundario" disabled={disabled} aria-expanded={abierto} aria-controls={id+'-resultados'}
       onClick={()=>setAbierto(v=>!v)}><Icono nombre="lista" size={18}/> {abierto?'Ocultar':'Ver listado'}</button>
   </div>
   {abierto&&!disabled&&<div className="selector-plantilla-correo-panel" id={id+'-resultados'}>
     <div className="selector-plantilla-correo-filtros">
       <button type="button" className="boton boton-secundario" aria-pressed={categoria==='Todas'} onClick={()=>setCategoria('Todas')}>Todas</button>
       {plantillas.some(esSeguimientoCorreo)&&<button type="button" className="boton boton-secundario" aria-pressed={categoria==='Seguimiento'} onClick={()=>setCategoria('Seguimiento')}>Seguimiento</button>}
       <label><span className="etiqueta-campo">Categoría</span><select aria-label="Categoría de plantilla" value={categoria} onChange={e=>setCategoria(e.target.value)}>
         <option value="Todas">Todas las categorías</option>{plantillas.some(esSeguimientoCorreo)&&<option value="Seguimiento">Seguimiento</option>}
         {categorias.filter(cat=>cat!=='Seguimiento').map(cat=><option key={cat}>{cat}</option>)}
       </select></label>
     </div>
     <small role="status">{opciones.length} plantilla{opciones.length===1?'':'s'}</small>
     <div className="selector-plantilla-correo-resultados">
       {orden.map(cat=><section key={cat} aria-label={cat}><h4>{cat}</h4>
        {opciones.filter(p=>categoriaCorreo(p)===cat).map(p=><button type="button" key={p.id} className="selector-plantilla-correo-opcion" aria-pressed={p.id===value} onClick={()=>elegir(p)}>
           <strong>{p.nombre}</strong>{p.uso&&<small>{p.uso}</small>}
         </button>)}</section>)}
       {!opciones.length&&<p className="chico apagado">No se encontraron plantillas. Prueba otra palabra o categoría.</p>}
     </div>
   </div>}
   {!actual&&<small className="apagado">También puedes redactar desde cero sin elegir una plantilla.</small>}
 </section>;
}
