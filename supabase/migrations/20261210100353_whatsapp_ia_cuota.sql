-- Configuración y cuota persistente del clasificador de IA.
ALTER TABLE public.whatsapp_config ADD COLUMN IF NOT EXISTS ia_habilitada boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS public.whatsapp_ia_cuota (
  dia date PRIMARY KEY,
  solicitudes integer NOT NULL DEFAULT 0 CHECK(solicitudes BETWEEN 0 AND 100)
);
ALTER TABLE public.whatsapp_ia_cuota ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_ia_cuota FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.whatsapp_ia_cuota TO service_role;
CREATE OR REPLACE FUNCTION public.whatsapp_ia_reservar() RETURNS boolean
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  WITH reserva AS (
    INSERT INTO public.whatsapp_ia_cuota(dia,solicitudes)
    SELECT (now() AT TIME ZONE 'America/Santiago')::date,1
    WHERE EXISTS(SELECT 1 FROM public.whatsapp_config WHERE id AND habilitado AND ia_habilitada)
    ON CONFLICT(dia) DO UPDATE SET solicitudes=public.whatsapp_ia_cuota.solicitudes+1
    WHERE public.whatsapp_ia_cuota.solicitudes < 100
    RETURNING dia
  ) SELECT EXISTS(SELECT 1 FROM reserva);
$$;
REVOKE ALL ON FUNCTION public.whatsapp_ia_reservar() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.whatsapp_ia_reservar() TO service_role;