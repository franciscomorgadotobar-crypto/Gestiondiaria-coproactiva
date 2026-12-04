export const CUPO_SERVICIO=1000;
export const TARIFA_CLP=17.6584;
export function calcularConsumoWA(datos){
 const entero=x=>Number.isSafeInteger(Number(x))&&Number(x)>=0?Number(x):0;
 const usados=entero(datos.bot_entregados)+entero(datos.administracion_entregados);
 const extra=Math.max(0,usados-CUPO_SERVICIO),porcentaje=usados/CUPO_SERVICIO*100;
 const costo=extra>0&&entero(datos.otros_mercados)>0?null:extra*TARIFA_CLP;
 return {usados,extra,porcentaje,disponibles:Math.max(0,CUPO_SERVICIO-usados),costo,alerta:porcentaje>=100?100:porcentaje>=90?90:porcentaje>=80?80:0};
}
