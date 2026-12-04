# Reconstrucción SEO — Fase 1A (identidad y actualización)
- Respaldo: backup/seo-antes-reconstruccion-20261204, commit 26d7b70dd2f5579db988e9212a9adeed1eddc388.
- Cada decisión se vincula por ruta, consulta, título y descripción concretos. Una publicación previa no bloquea otro cambio ni una consulta nueva.
- Las señales de consultas históricas se pueden volver a diagnosticar. Una señal no equivale a una mejora aprobable.
- Actualizar diagnóstico vuelve a consultar la relación consulta/URL y HTML; no usa un caché de la sesión. La actualización general descarta auditorías adicionales previas.
- Si el historial no está disponible, no permitir aprobación. El historial se refresca tras las decisiones.
- Se conserva el control del servidor que evita cambios de metadatos concurrentes sobre una URL, y el flujo GitHub/Netlify.
- Sin migraciones ni escritura en producción. Pendiente fase 1B: persistencia de oportunidades detectadas (identidad estable, historial y deduplicación de versiones), paginación completa de decisiones, pruebas de extremo a extremo y despliegue. Fases posteriores: dashboard/navegación, análisis integral, contenidos, publicación ampliada y resultados comerciales.
- Reversión: revertir el commit de esta fase; la rama de respaldo preserva el estado inicial de develop. No hacer reset destructivo de cambios ajenos.

## Fase 1B — Registro persistente
Señales con clave estable, evidencias idempotentes por ventana/valor y eventos de decisión vinculados al ID de la propuesta. Los administradores activos pueden guardar detecciones y leer; las decisiones se originan exclusivamente en el flujo existente de propuestas. No se eliminan datos ni se cambia la decisión histórica. El registro muestra detecciones pasadas aunque desaparezcan del análisis actual. El rollback de la interfaz no requiere eliminar las tablas.

Validación: migración ensayada en transacción con rollback, prueba de idempotencia y RLS (admin puede detectar; anónimo no lee; admin no crea decisiones falsas). Migración aplicada en Supabase con versión 20261204212552. Se preservó la propuesta histórica y se recuperaron sus siete señales. 20 pruebas de lógica pasaron. La primera ejecución CI detectó únicamente rayas largas en la nueva vista en el tramo ejecutado; se corrigen sin modificar las pruebas.

## Fase 2 y primer alcance de fase 3
Cinco áreas de escritorio, selector móvil agrupado con herramientas y URL histórica conservada. Inventario dinámico sitemap + Search Console (incluye páginas sin métricas), análisis de hasta 100 URLs por ejecución, plan y resultados separados. No afirma que falta de métricas implique falta de indexación. Conserva las APIs y el nombre SEO y Analítica para compatibilidad con accesos existentes.

## Fase 3 - análisis ampliado y gestión
Nuevas señales de cobertura (consultas relevantes en posición 21-50), comparación de títulos de páginas con canonical propio, hipótesis editoriales a partir del inventario y consultas reales cuando las hay. Estados de gestión separados de las publicaciones verificadas, eventos append-only y acciones en plan de trabajo. Migración 20261204213228 probada en transacción: reapertura, repetición idempotente, rechazo de publicación falsa e identidad inmutable. No equivale todavía a análisis semántico completo ni investigación automatizada de competencia.

## Fase 4 - Editor editorial
Borradores persistentes, slug, metadatos, fuentes, imagen por ruta del sitio, CTA, vista previa, fecha planificada, revisión, aprobación de versión exacta, historial inmutable y control de concurrencia. La migración 20261204213803 fue probada con rollback, incluida protección de estado publicado y revisión. El esquema editorial es una guía de redacción, no un modelo IA ni un artículo listo para publicar. No se envían datos privados a un proveedor de IA. La publicación real de artículos se gestiona como siguiente etapa independiente.

## Fase 5 - Publicación de artículos
Paquete de tres archivos (artículo, índice y sitemap), escape HTML, metadatos y huella de contenido. El servidor comprueba versión, permisos, archivos y SHA del PR; exige confirmación explícita de superadmin. Edge Function con JWT desplegada. Pruebas de render contra las plantillas reales sin publicar artículos de prueba. No incluye subida de imágenes ni edición de artículos ya publicados.

## Fase 6 - Resultados
Captura agregada diaria de CRM y formularios con cobertura UTM, estado editorial, oportunidades y artículos publicados. Seguimiento a 7, 28 y 90 días y lectura compacta en Jarvis. No confunde tráfico web con orgánico ni reactiva avisos pausados. La primera captura es del 4 de diciembre de 2026; no se reconstruye historia inexistente.
