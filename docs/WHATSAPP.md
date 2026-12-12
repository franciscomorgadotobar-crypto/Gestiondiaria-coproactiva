# Recepción WhatsApp de Coproactiva — versión 1

Implementado en la app, Supabase y las funciones. El canal queda deshabilitado hasta conectar el número a Meta: actualmente se usa solamente WhatsApp Business. No se enviaron mensajes reales durante las pruebas.

## Uso

- Área **WhatsApp** → Bandeja, para admin y superadmin activos. Superadmin también ve Automatizaciones y Configuración.
- El flujo rápido comprueba el teléfono antes del menú: si reconoce una unidad, abre directamente la recepción de solicitudes. Si hay varias, solicita elegir unidad; si no reconoce ninguna, muestra el menú general.
- Residentes: coincidencia de teléfono en residentes/copro­pietarios y relación con una unidad de comunidad activa; selección si hay varias casas. Se reciben solicitudes sin mostrar gastos, estados financieros ni datos privados. Desconocidos declaran nombre/comunidad/casa/relación; administración valida por un canal confiable antes de asociar la solicitud a Bitácora. RUT + casa no es una prueba de identidad.
- Menú de residentes: problema, gestión, reclamo, hablar con administración o finalizar. Problemas agrupados en accesos/seguridad, aseo/espacios comunes, agua/electricidad y otro. No hay ascensores ni categorías repetidas de mantención/desperfecto.
- La persona confirma el resumen antes del registro automático. Registro y vínculo con Bitácora se confirman en la misma transacción; el bot comunica éxito solamente después de esa transacción. Cada solicitud genera como máximo una Bitácora. Administración puede revisar la descripción y confirmar el registro después de validar un contacto desconocido.
- Riesgo para personas deriva inmediatamente e indica contactar a los servicios de emergencia. La solicitud queda sin registro automático hasta la revisión y confirmación administrativa. Este WhatsApp no sustituye emergencias.
- Cotizaciones confirmadas → `prospectos`, fuente **WhatsApp**. Misma comunidad y teléfono reutilizan el prospecto y agregan la nueva interacción a observaciones. No se ofrecen precios ni plazos automáticamente.
- Postulación: solo nombre, comuna y área. Respuesta: **“Para postular, envía tu currículum a contacto@coproactiva.cl.”** El registro en Postulantes se realiza después de recibir y clasificar el correo.
- Proveedor: **“Envía tu presentación de servicios a contacto@coproactiva.cl. Quedarás registrado en nuestra base de proveedores y te contactaremos.”**
- Otro: nombre, breve descripción y derivación humana.
- **Proveedores → Correos**: recepción desde Gmail y clasificación manual como postulante, proveedor u otro. Permite vincular registros existentes; también busca por remitente/hilo antes de crear uno. Administración puede asociar la conversación de WhatsApp, verificando el contacto; el registro conserva origen `whatsapp` y recupera teléfono, comuna y área cuando corresponden. Clasificación y vínculo se guardan en una sola transacción. **Proveedores → Postulantes** utiliza la tabla que ya existía en producción.

## Bot, personas y archivos

El bot se silencia desde la derivación. Tomar/reasignar/cerrar cancela respuestas pendientes. Si hay una petición de envío ya en curso, la acción pide esperar unos segundos antes de tomar control, para evitar que llegue una respuesta del bot después del cambio. Solo una persona tiene la asignación activa. El interruptor del bot en cada chat lo apaga (toma la conversación) o lo enciende (el bot contesta los mensajes que quedaron sin respuesta en las últimas 24 horas; si no hay, retoma con el siguiente mensaje). Una conversación cerrada se puede reabrir con el botón Reabrir, que la deja a nombre de quien la reabre.

Todos los envíos de texto, bot y humanos, requieren un mensaje entrante dentro de las últimas 24 horas; la comprobación se repite al despachar. Fuera de ese plazo se espera un nuevo mensaje. No se incorporaron plantillas de Meta para iniciar conversaciones.

La bandeja usa whatsapp-media para recuperar archivos por identificador de Meta, archivarlos en un bucket privado y emitir enlaces temporales de cinco minutos tras comprobar un perfil administrador activo. Límite del chat: 20 MB y formatos permitidos. El archivo de Bitácora conserva su límite de 10 MB (imagen/PDF) y requiere un registro vinculado y validado. La descarga histórica depende de que exista la referencia multimedia y de que Meta conserve el original. El archivado automático se ejecuta por lotes con autenticación interna, sin mensajes reales. No se sustituye la versión del webhook ni del worker de coexistencia desplegada.

El sincronizador de Gmail deja de subir EML/adjuntos a Supabase, y no persiste HTML que pueda contener imágenes embebidas. Conserva texto y metadatos, con acceso al original en Gmail. Los archivos históricos existentes permanecen intactos.

Cerrar atención no finaliza la Bitácora. Un mensaje posterior inicia una nueva atención con el menú inicial; las atenciones humanas pendientes reciben los mensajes en la misma conversación. Un saludo durante un flujo incompleto ofrece continuar o volver al menú. Un saludo en una atención derivada o un mensaje después de 24 horas sin actividad permite escoger continuar, iniciar una nueva consulta o hablar con administración, sin interferir con respuestas humanas recientes. El comando Menú en una conversación derivada o humana inicia una sesión independiente y conserva los registros anteriores. El menú de reentrada se encola con la misma ventana de Meta, no abre conversaciones de forma proactiva. Una atención humana activa no recibe respuestas automáticas ordinarias.

## Activación del número — pendiente

1. Preparar WhatsApp Cloud API en Meta Business para el número. Comprobar si Meta permite **coexistencia** con WhatsApp Business para esa cuenta; si no, planificar la migración con el titular. La implementación no elimina, desregistra ni migra el número.
2. En secretos de Edge Functions de Supabase, configurar `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` y `WHATSAPP_GRAPH_VERSION` (formato `vXX.X`, versión soportada fijada explícitamente). No introducir claves en GitHub, el navegador ni el chat.
3. Registrar el webhook **https://vnjqzpbtcccpnxngoqfx.supabase.co/functions/v1/whatsapp-webhook** y el verify token. Suscribir `messages`. El POST valida la firma HMAC sobre el cuerpo original y comprueba el `phone_number_id` antes de guardar mensajes.
4. En **WhatsApp → Configuración**, verificar conexión y seleccionar un **responsable de recepción automática** activo. Se utiliza para el campo requerido `bitacora_registros.registrado_por`; descripción y auditoría distinguen claramente los registros automáticos de los realizados por personas. No se eligió arbitrariamente a un usuario.
5. Habilitar la recepción y realizar pruebas con el número de prueba/controlado: todos los motivos, confirmación, duplicados, varios domicilios, desconocidos, adjuntos, silencio al derivar y tomar control. Después verificar una entrega real con ese número.

La verificación de secretos indica solamente que están configurados; no prueba por sí sola que el token sea válido o que Meta haya suscrito el webhook. No se requiere un intermediario pagado. Los cargos de Meta, si corresponden al uso futuro, se gestionan directamente con Meta.

## Operación y seguridad

RLS y funciones revisan el perfil activo en servidor. Las tablas nuevas no permiten escritura directa desde el navegador; los RPCs autorizados registran actor y eventos. Credenciales de Meta y service role se utilizan exclusivamente en funciones. `whatsapp_config` es una tabla privada sin acceso directo del cliente.

El webhook se publica sin validación JWT para aceptar Meta, pero exige la firma; el worker exige un token interno de Vault o una sesión validada con Auth y perfil admin/superadmin. La verificación de GET solo acepta el verify token. Configuración/readiness son de superadmin. El cron privado despierta al worker cada minuto **solo si el canal está habilitado**.

Ingreso idempotente por ID de mensaje de Meta. Un lease serializa el worker y una revisión por conversación protege contra cambios de atención concurrentes. El registro de negocio y la intención de envío se guardan juntos. Un fallo de registro deriva sin afirmar que la solicitud se creó. Un envío de resultado incierto queda marcado como **incierto**, sin reintento automático que pueda duplicarlo. Una recepción caída responde 503 para permitir la redelivery de Meta. Los recibos de entrega no avanzan el flujo.

Los envíos en curso interrumpidos pasan a inciertos al recuperar el worker. Administración debe revisar su historial antes de responder nuevamente. Las filas en error muestran el código, sin guardar tokens ni respuestas completas de Meta. No se incluyen funciones para consultar gastos o datos privados; las respuestas humanas tienen una indicación permanente de esa restricción.

El correo usa un cursor de UID y deduplicación por ID Gmail/RFC para conservar la recepción pendiente entre tandas; no crea automáticamente proveedores a partir de correos nuevos. Mantiene el calendario ya existente de sincronización y permite sincronización manual desde Correos.

## Comprobaciones

`node --test supabase/tests/whatsapp-*.test.mjs` con Node 24 ejecuta 21 pruebas de flujos, firma, metadatos, ventana de atención y fallos del worker. El workflow Verificar recepción WhatsApp lo ejecuta sin mensajes reales. En el entorno de trabajo restringido: añadir `--test-isolation=none`.

`supabase/tests/whatsapp-reception.sql` verifica mediante rollback: reconocimiento, deduplicación, Bitácora/correlativo, rol cliente/terreno/jefatura/admin/superadmin, admin inactivo, takeover, bloqueo de envíos fuera de ventana, cierre independiente, reingreso, fuente de prospecto y reutilización de postulantes. No deja fixtures ni cambia perfiles de forma permanente.

Migraciones 0081–0086. Funciones: `whatsapp-webhook`, `whatsapp-worker`, `sincronizar-proveedores-gmail` (actualización de la versión que estaba desplegada). La compilación de la app se verifica en el workflow de publicación.

## Alertas de WhatsApp en PWA

Lecturas independientes por administrador (orden del último mensaje entrante efectivamente cargado). El indicador del Home y cada chat muestra los mensajes sin leer; se actualiza al abrir el chat y entre dispositivos. Al activar la migración se inicializa el historial existente de los administradores activos, para no enviar alertas antiguas. La campana general conserva su lógica.

Mi cuenta → Notificaciones de WhatsApp → Activar alertas en este dispositivo → Permitir → Enviar prueba. Configuración por dispositivo: todos los mensajes, archivos, atención humana, indicador compatible y modo silencioso. Con todos los mensajes activados se incluyen archivos y atención. El permiso es explícito. El sistema operativo decide el sonido, la vibración y el punto/número del ícono; Android muestra el indicador del lanzador mediante notificaciones activas, no mediante Badging API. iOS requiere PWA instalada y soporte Web Push. No se muestran nombres, contenido ni archivos en pantalla bloqueada. Los avisos agrupados abren la bandeja; los de un solo chat abren ese chat mediante un enlace interno. Si la sesión caducó, se exige ingreso.

El cron usa el token interno existente, cada minuto si el canal está habilitado y hay suscripciones. Las claves VAPID y suscripciones se conservan en tablas privadas con RLS sin acceso cliente; la función whatsapp-push comprueba Auth y perfil activo. Solo usa endpoints HTTPS de proveedores reconocidos. No se envían avisos históricos al suscribir un dispositivo. Las suscripciones caducadas se eliminan y los fallos se reintentan; se agrupan avisos por conversación para evitar ruido. El precache y la navegación offline de Workbox se conservan. No se modificó el bot, el flujo de mensajes, ni el efecto visual de la barra inferior.


## Flujo rápido de residentes (v1.2)

El flujo rápido es independiente de Groq. Tras seleccionar Residente/copropietario, un número conocido pasa directamente a descripción libre; uno no reconocido indica nombre, comunidad y unidad separados por comas, sin que ello valide su identidad. Luego confirma expresamente que no hay riesgo inmediato o deriva a administración. Los mensajes de otros motivos, adjuntos, registros e integración con coexistencia se mantienen. Se conserva la descripción íntegra y el resumen se limita a la capacidad del botón de Meta.

El clasificador local es el respaldo permanente. Groq (`qwen/qwen3.8-27b`) recibe únicamente palabras de un vocabulario técnico cerrado, sin texto original ni identificadores. El resultado solo puede ser una categoría permitida. La reserva SQL restringe a 100 solicitudes diarias en zona America/Santiago y está limitada a service_role. No se reintenta cuando falla. No se activó Groq en producción: las dos verificaciones devolvieron HTTP 401, incluso tras eliminar espacios alrededor del secreto. El flujo rápido quedó activo con clasificador local. No se garantizan costos nulos si la cuenta Groq se cambia a un plan de pago.

Estado/configuración: `whatsapp_config.flujo_rapido=true`, `ia_habilitada=false`. Configurar `GROQ_API_KEY` en los secretos de Edge Functions sin copiarlo en el repositorio. Solo habilitar IA tras verificar credencial y condiciones de cuenta gratuita con la acción interna `ia_check`. Desactivar ambos campos para volver al flujo clásico sin interrumpir los pasos rápidos en curso. Los archivos de reversión conservan las versiones anteriores exactas de worker y webhook; no restaurarlas mientras existan conversaciones en pasos rápidos sin resolver. No se realizaron envíos reales de prueba a residentes.

## Botones directos y pruebas aisladas (v1.3)

El menú rápido tiene tres botones: Soy residente, Cotizar admin. y Otras consultas (postulantes, proveedores y atención humana). Si el teléfono no está asociado, se muestran hasta nueve comunidades activas o en marcha blanca y Otra comunidad; con dos comunidades se usan botones nativos de Meta. Se aprovecha el nombre del perfil de WhatsApp, de forma declarativa y corregible, y se solicita únicamente la unidad. La identidad permanece pendiente, sin autorizar acceso ni registro automático en Bitácora. El caso se deriva para revisión.

Un administrador de base de datos puede activar un contacto individual en `public.whatsapp_contactos_prueba`, protegido por RLS y sin acceso de usuarios del cliente. No crear residentes ficticios. El contacto recibe un menú especial: Informar problema, Solicitar gestión, Probar sin registro. Puede escribir libremente. Menú vuelve a residente reconocido. El modo sin registro prueba el menú público y el caso no identificado. La función de persistencia suprime acciones de negocio y derivación real para todo contacto activo de prueba y conserva el chat marcado como modo_prueba. Para desactivar, establecer activo=false y cerrar primero las atenciones de prueba abiertas. Los avisos normales de recepción de WhatsApp pueden seguir apareciendo. No se incluyen identificadores ni datos del contacto de prueba en el repositorio.

Publicados worker v22 y webhook v23, comprobación interna 200, pruebas del flujo y aislamiento SQL aprobadas. IA externa sigue desactivada. Las copias de reversión corresponden a worker v21 y webhook v22; no restaurar mientras existan pasos nuevos abiertos.

## Reconocimiento al inicio (v1.4)

En flujo rápido se consulta la asociación telefónica al iniciar o reiniciar con Menú, y al saludar desde el menú público pendiente. Una unidad reconocida abre directamente la descripción libre, con botones Hablar con admin., Menú general y Finalizar. Varias unidades requieren selección. El menú general conserva las opciones públicas. Las atenciones humanas mantienen su silencio y las solicitudes requieren confirmación explícita. La validación de la unidad permanece en el servidor. Groq está habilitado tras una prueba HTTP 200 de clasificación; se conserva la cuota interna y el respaldo local. Worker v24 y webhook v25 publicados, comprobación de cola HTTP 200. Pendiente prueba real desde el teléfono.

## Recepción conversacional (v1.5)

El saludo inicial para cualquier contacto es «Bienvenido a Coproactiva. ¿En qué podemos ayudarte?», sin botones ni datos de identidad. La identificación telefónica sigue siendo interna. El primer mensaje puede incluir una solicitud. Las reglas de intención locales derivan a cotización, proveedor, postulación, atención humana o recepción de residentes. Groq continúa clasificando mediante vocabulario técnico filtrado; no genera respuestas libres. Si falta la identidad, se conserva el problema mientras se completa la identificación. La confirmación permite añadir detalles y exige confirmación explícita de ausencia de riesgo. Las consultas de estado o información no verificada ofrecen revisión humana; no se inventan respuestas ni se consulta historial. Menú general conserva los botones. El modo aislado conserva su comportamiento. Se mantiene la atención humana y su silencio; los saludos en conversaciones con solicitudes pendientes pueden ofrecer retomar. Worker v25 y webhook v26 publicados. Respaldo de worker v24 y webhook v25.

## Proveedores y avisos externos (v1.7)

Los contactos no identificados que informan una incidencia indican comunidad y relación (residente, proveedor o visitante). Solo residentes declaran unidad; externos se derivan con descripción y comunidad sin registro automático en Bitácora. El proveedor que declara su rol sin motivo recibe opciones de oferta, aviso y consulta. Las facturas y consultas se derivan sin alta comercial. Las ofertas conservan el servicio si ya fue descrito, solicitan la empresa y registran o vinculan el proveedor mediante la transacción existente; se indica enviar presentación a contacto@coproactiva.cl. No se crean cuentas de residente para externos. Worker v27 y webhook v28 publicados, respaldo v25/v26. Pendiente prueba real en WhatsApp.

## Homologación conversacional (v1.8)

El renderizador común nunca emite listas desplegables: hasta tres botones nativos válidos; si las opciones no caben, texto numerado con todas las alternativas y sus descripciones. Esto incluye respuestas previamente encoladas. Los servicios comerciales se reconocen desde el mensaje y solo se pregunta lo que falta; si no está claro se usan dos grupos de tres botones. Se reutiliza el nombre de WhatsApp, se permite indicar datos explícitos de comunidad, comuna, unidades y correo en un solo mensaje, y el resumen permite corregir un solo dato. El correo queda opcional sin pregunta obligatoria. Las postulaciones reconocen el área o permiten texto libre; las ofertas de proveedor reutilizan servicio y empresa cuando se declaran explícitamente. Los avisos reutilizan una comunidad reconocible y casa declarada sin convertirla en identidad validada. La petición expresa de atención humana interrumpe los formularios. Se conservan los registros transaccionales y las validaciones de riesgo y asociación de unidad. Worker v28 y webhook v29 publicados. Respaldo v27/v28. Pendiente prueba real de extremo a extremo.

## Datos de contacto comercial (v1.9)

Toda nueva solicitud de cotización solicita comunidad, comuna, dirección, nombre confirmado y correo de contacto; el teléfono se captura del remitente real de WhatsApp. La dirección y correo pueden quedar explícitamente pendientes si el contacto no los conoce o no tiene correo, sin perder el prospecto. Se reutilizan los datos ya entregados y el resumen antiguo exige completar los datos pendientes antes de registrar. El CRM usa las columnas existentes direccion, nombre_contacto, telefono y email. Al vincular prospectos existentes por teléfono y comunidad se actualizan los datos no vacíos confirmados, sin borrar los anteriores cuando se omiten. No se envían propuestas automáticamente. Worker v29 y webhook v30 publicados; persistencia de prospecto probada en transacción revertida, sin datos ficticios permanentes. Respaldo v28/v29.

### v1.9.1
La cantidad de unidades se solicita inmediatamente después de la dirección, antes del nombre y correo. Si ya se indicó, no se repite. Se mantiene la respuesta explícita «No sé» y se verifica que este dato fue tratado antes de confirmar.

## Recepción inteligente y mensajes de la web (v2.0)

La revisión del sitio web-coproactiva (main, revisión 145b7a5add8fe44039a4fe4a438e7fcd8592ffed) confirmó que los botones genéricos de contacto, flotante y servicios precargan «¡Hola! Necesito comunicarme con ustedes.». Se reconoce esa entrada y variantes genéricas antes de consultar la IA y se responde con el saludo fijo sin botones. Los mensajes de propiedades en arriendo, venta, disponibilidad y fichas se derivan a atención humana conservando la consulta, sin afirmar disponibilidad ni registrar incidencias de residentes. El texto precargado no demuestra que se originó efectivamente en la web.

Groq interpreta intención y categoría en una sola llamada en la recepción libre (inicio, motivo, res_libre), con respuesta JSON validada, confianza alta/baja, vocabulario permitido y filtrado de correos, números y URL. No se transmite el mensaje íntegro, ni identidad, teléfono, archivos o historial como campos. Las solicitudes de aclaración no activan un formulario. Los saludos y comandos deterministas, los mensajes web reconocidos y las señales de riesgo tienen prioridad. El modelo no ejecuta acciones de negocio directamente; se mantienen las validaciones existentes y la derivación humana. Respaldo local conservador ante fallas, cuota compartida de 100 llamadas diarias. Las consultas de propiedades se derivan sin consulta automática de inventario. No se modificó la web ni las conversaciones humanas en curso. Worker v31 y webhook v32 publicados. Prueba interna con tres ejemplos sintéticos obtuvo HTTP 200 y las tres intenciones esperadas; respaldo worker v30 y webhook v31.

## Atención manual y automatización comercial desde el chat

La bandeja móvil abre una pantalla dedicada al chat con historial desplazable, regreso a conversaciones y composición inferior. Se conserva la vista doble en escritorio. La acción «Automatizar · Solicitar datos de cotización» requiere que el administrador tenga tomada la conversación, ventana de 24h abierta, canal habilitado y ningún registro de negocio vinculado. Permite escoger servicio, precargar comuna conocida y editar introducción. Una confirmación explícita inicia el bot en la misma conversación, conservando historial y responsable. La función SQL verifica permisos, estado, cola y datos; impide doble activación. El flujo existente solicita nombre de comunidad, comuna si falta, dirección, unidades, contacto y correo, y registra prospecto tras confirmación. Retomar atención cancela automatización pendiente. La prueba SQL se revierte; no se envió mensaje a un contacto real. Para revertir la función: DROP FUNCTION public.whatsapp_iniciar_cotizacion(uuid,text,text,text). No se modificó el motor de IA.

### Selector de mensajes desde el clip
El clip de la barra inferior abre el selector de cuatro mensajes comerciales (cambio de administración, primera administración, auditoría y asesoría). Elegir una opción únicamente precarga el servicio y la introducción editable. El operador puede cambiar la selección y añadir comuna antes de confirmar «Enviar e iniciar bot». No envía al abrir ni al seleccionar. El clip se deshabilita cuando no se puede automatizar (sin control humano propio, fuera de ventana o registro vinculado). No representa un envío de archivos.

## Captura comercial por contenido (v2.1)

El flujo conserva datos aunque lleguen fuera de orden. Reconoce localmente direcciones plausibles (calle y número), comunas de la RM, unidades con etiqueta, correos y campos explícitos, sin enviar información identificable a Groq. Una dirección recibida como nombre de comunidad se conserva y se pide confirmar el nombre o usar la dirección como identificador. Las sesiones antiguas que guardaron una dirección en comunidad sin una dirección separada se recuperan al siguiente mensaje. No se presume un nombre oficial ni se verifica geográficamente una dirección. Mantiene unidades después de dirección y antes de contacto, salvo dato ya entregado. Los mensajes de información comercial reconocen variantes ortográficas y muestran los tres servicios verificados de la web, con botones y consentimiento antes de iniciar cotización. Tras dos aclaraciones fallidas se ofrecen rutas concretas y a la tercera se deriva a una persona; se conserva el contexto ambiguo localmente. No es un asistente con memoria semántica libre ni extracción universal. Worker v33 y webhook v34 desplegados. Respaldo worker v31/webhook v32. No se reenvían mensajes a clientes ni se cambia directamente su historial.

## v2.2: proveedores y contexto de recepción

Se amplía el vocabulario permitido de Groq (ofertas, rubros, inscripción, colaboración y cotizaciones plurales). Se usa contexto previo filtrado de aclaraciones de la atención, no historial completo ni texto íntegro. Las señales explícitas de inscripción/presentación de proveedor prevalecen sobre palabras comerciales genéricas. Extracción local de empresa y rubro; si están disponibles se registra mediante la transacción existente y se solicita enviar presentación a contacto@coproactiva.cl. Si faltan datos se indica el correo desde la primera respuesta y se pregunta solo lo pendiente. No es validación de proveedor ni confirmación de una reunión. Facturas e incidencias siguen rutas separadas. Worker v34 y webhook v35 activos. Pruebas locales y transacción revertida verificadas; Groq respondió HTTP 200. No se modificaron las conversaciones humanas ni se enviaron mensajes reales. Respaldo worker v33/webhook v34.

## Memoria por contacto (motor 2.4, P0)

- Identidad: el número (`whatsapp_contacts`). El nombre es un atributo.
- `whatsapp_contacts.memoria`: datos de la persona (nombre, correo, rol) y, por separado, de cada comunidad (nombre, dirección, comuna, unidades). Cada dato tiene estado (`confirmado`, `inferido`, `corregido`), fuente, mensaje, conversación, fecha y versión.
- `whatsapp_memoria_cambios`: auditoría de cada cambio (valor anterior y nuevo). Solo lectura para administradores.
- Se guarda en la misma transacción que confirma el lote (`whatsapp_process_commit_lote`), con control de versión. Requiere `agrupacion_activa=true`. Los contactos de prueba no generan memoria.
- Interruptor `whatsapp_config.memoria_modo`:
  - `apagada`: sin memoria.
  - `sombra`: registra memoria y auditoría; el bot no la usa al responder.
  - `activa`: no vuelve a pedir nombre ni correo confirmados; con una comunidad conocida pregunta una vez «¿La cotización es para X?»; con varias, solo usa los datos de la que la persona nombre. Los datos inferidos o aproximados no se reutilizan.
- Siempre activo en 2.4 (independiente del interruptor): correcciones explícitas en cualquier paso de la cotización («son 84, no 80», «mi correo correcto es…», «la dirección es…») y respuesta a «ya te lo mandé» (con `activa`, además revisa los mensajes anteriores de la atención).
- Pendiente (P1): marcar como desactualizados cotización y borrador cuando una corrección afecta un prospecto ya creado.

Reversión: `update whatsapp_config set memoria_modo='apagada' where id;`. Código: volver a publicar worker v35 y webhook v36 (commit `a92e0587`).

## Modos del agente (motor 2.5)

- Global (`whatsapp_config.agente_modo`): `autonomo`, `observador` (prepara respuestas y no envía) o `suspendido` (no responde ni guarda memoria).
- Por conversación (`whatsapp_conversations.agente_modo`): además `copiloto` (una persona responde; el agente solo ordena datos en la memoria). `heredar` vuelve al modo global.
- Se aplican en el backend: `whatsapp_process_commit_lote` no deja respuestas en esos modos y `whatsapp_preparar_envio` cancela cualquier respuesta del bot pendiente (`envio_cancelado_por_modo`).
- Funciones: `whatsapp_agente_modo(conv, modo)` (administradores) y `whatsapp_agente_modo_global(modo)` (superadmin).

## Agente comercial: cotización de administración (P1)

Al vincular un prospecto desde WhatsApp se encola una ejecución (`agente_ejecuciones`) con pasos idempotentes: propuesta en Propuestas (sin montos), seguimiento en el CRM, carpeta del prospecto en Drive y borrador de correo con la plantilla 10 y el PDF archivado. El borrador se bloquea mientras falten honorarios, PDF, carpeta o correo. Proceso: función `agente-comercial` cada minuto (solo si hay trabajo), con reintentos y bloqueo tras 6 intentos.

El agente nunca envía correos: el superadmin revisa el borrador en el chat o en el Centro de Inteligencia y lo envía con el motor de correo existente; luego queda registrado en el expediente y se agenda el seguimiento a 6 días. Pausa: `agente_automatizacion_configurar('cotizacion_administracion', false)` o desde Automatizaciones.

## Auditor, laboratorio y entrenador (P2)

- Auditor (`whatsapp-auditor.mjs`): revisa cada respuesta antes de enviarla, sin enviar contenido a terceros. Críticos: montos, promesas no confirmadas por el sistema y detalles internos. También detecta datos ya conocidos que se vuelven a pedir, varias respuestas en un turno, saludo repetido, pregunta repetida, respuestas genéricas encadenadas y señales de frustración o corrección del interlocutor.
- Interruptor `whatsapp_config.auditor_modo`: `apagado`, `sombra` (registra incidentes; por defecto) o `bloqueo` (lo crítico no se envía y la conversación pasa a una persona).
- Incidentes en `agente_incidentes`. El entrenador (cada hora) agrupa los que se repiten (3 o más en 7 días) en `agente_propuestas_mejora`: detectado, propuesto, en prueba, aprobado, activo, revertido o descartado. Solo propone. Aprobar, activar y revertir exigen superadmin; los cambios de código, seguridad o permisos no se activan desde la app.
- Laboratorio: `supabase/tests/laboratorio`, más de 300 conversaciones sintéticas con un conjunto reservado (1 de cada 5) que no se usa para ajustar reglas. Corre en cada PR y todas las noches (GitHub Actions).

## Vigilancia e informes (P3)

- `agente-vigilancia` (cada 15 min): mensajes sin procesar o respuestas sin despachar por más de 10 minutos y automatizaciones bloqueadas por más de 24 horas generan un incidente, sin duplicar.
- `agente-informe-diario` (8:10 en Chile) y `agente-informe-semanal` (lunes): métricas sin datos personales en `agente_informes` y aviso en la campana para los superadmin. Incluye consultas de IA frente al límite diario de 100 (`whatsapp_ia_cuota`).

## Centro de Inteligencia

Pestaña «Inteligencia» de WhatsApp (administradores): Resumen, Aprobaciones, Aprendizaje, Automatizaciones, Pruebas e informes y Control (superadmin: modo general, memoria, auditor y suspensión inmediata). En cada chat, «Validación, registros y trazabilidad › Agente y expediente» muestra el modo de la conversación, el expediente comercial y las observaciones del auditor.

Reversión: `update whatsapp_config set auditor_modo='apagado' where id;`, `agente_modo='autonomo'`, `update agente_automatizaciones set activa=false`. Tareas: `select cron.unschedule('agente-vigilancia')` (ídem `agente-entrenador`, `agente-informe-diario`, `agente-informe-semanal`, `agente-comercial`). Código: worker v37 y webhook v38 (commit `ffdc00ca`).
