import {useId,useState} from 'react';
import {fechaCalendarioCorreo} from '../lib/plantillasCorreo';
import './CampoVariableCorreo.css';
const MODALIDADES=['por videollamada','de manera presencial','por teléfono'];
const DISPONIBILIDADES=['durante esta semana','durante la próxima semana','en horario de mañana','en horario de tarde','en un horario que podamos coordinar'];
const etiquetas={fecha_envio:'Fecha de envío de la propuesta',fecha:'Fecha',hora:'Hora',modalidad:'Modalidad',disponibilidad:'Disponibilidad',disponibilidad_online:'Disponibilidad para videollamada',disponibilidad_presencial:'Disponibilidad presencial',fecha_inicio:'Fecha de inicio'};
export default function CampoVariableCorreo({variable,value='',onChange}){
 const id=useId();
 const [modo,setModo]=useState('');
 const [dia,setDia]=useState('');
 const [hora,setHora]=useState('');
 const esFecha=/^fecha(?:_|$)/.test(variable)&&variable!=='fecha_contexto';
 const esHora=variable==='hora'||/^hora_/.test(variable);
 const esModalidad=variable==='modalidad';
 const esDisponibilidad=/^disponibilidad(?:_|$)/.test(variable);
 const opciones=esModalidad?MODALIDADES:DISPONIBILIDADES;
 const nombre=etiquetas[variable]||variable.replaceAll('_',' ');
 const elegir=e=>{
  const v=e.target.value;
  if(v==='__otro'||v==='__fecha'){setModo(v);onChange('');return;}
  setModo('');onChange(v);
 };
 const fechaHora=(d,h)=>{const fecha=fechaCalendarioCorreo(d);onChange(fecha&&h?'el '+fecha+' a las '+h:fecha?'el '+fecha:'');};
 return <div className="campo campo-variable-correo">
  <label htmlFor={id} className="etiqueta-campo">{nombre}</label>
  {esFecha?<input id={id} type="date" value={value} onChange={e=>onChange(e.target.value)}/>
   :esHora?<input id={id} type="time" value={value} onChange={e=>onChange(e.target.value)}/>
   :esModalidad||esDisponibilidad?<><select id={id} value={modo||value||''} onChange={elegir}>
      <option value="">Seleccionar…</option>{opciones.map(x=><option key={x} value={x}>{x}</option>)}
      {esDisponibilidad&&<option value="__fecha">Elegir fecha y hora</option>}
      <option value="__otro">Otra opción…</option>
     </select>
     {modo==='__otro'&&<input aria-label={nombre+' personalizada'} value={value} onChange={e=>onChange(e.target.value)} placeholder="Otra opción"/>}
     {modo==='__fecha'&&<div className="campo-variable-fecha-hora">
       <label>Fecha<input type="date" value={dia} onChange={e=>{setDia(e.target.value);fechaHora(e.target.value,hora);}}/></label>
       <label>Hora (opcional)<input type="time" value={hora} onChange={e=>{setHora(e.target.value);fechaHora(dia,e.target.value);}}/></label>
     </div>}
    </>:<input id={id} value={value} onChange={e=>onChange(e.target.value)} placeholder="Completar dato"/>}
 </div>;
}
