-- Migration: renombrar numero_gato -> numero_orden (si aplica), crear contador diario
-- y trigger para autogenerar numero_orden por día para pedidos canal = 'local'

-- 1) Renombrar columna si existe; si no existe, crear la columna numero_orden
DO $$
BEGIN
  IF EXISTS(
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'pedidos' AND column_name = 'numero_gato'
  ) THEN
    EXECUTE 'ALTER TABLE public.pedidos RENAME COLUMN numero_gato TO numero_orden';
  END IF;

  IF NOT EXISTS(
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'pedidos' AND column_name = 'numero_orden'
  ) THEN
    EXECUTE 'ALTER TABLE public.pedidos ADD COLUMN numero_orden integer';
  END IF;
END$$;

-- 2) Tabla de contadores diarios
CREATE TABLE IF NOT EXISTS public.pedido_contador_diario (
  fecha date PRIMARY KEY,
  last integer NOT NULL
);

-- 3) Función que devuelve el siguiente número para una fecha (atomically)
CREATE OR REPLACE FUNCTION public.next_numero_orden(p_fecha date)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE v_last integer;
BEGIN
  INSERT INTO public.pedido_contador_diario(fecha, last)
    VALUES (p_fecha, 1)
    ON CONFLICT (fecha) DO UPDATE SET last = public.pedido_contador_diario.last + 1
    RETURNING last INTO v_last;
  RETURN v_last;
END; $$;

-- 4) Trigger function que asigna numero_orden antes de insertar en pedidos
CREATE OR REPLACE FUNCTION public.pedidos_set_numero_orden()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Solo generar para canal 'local' cuando no se haya proporcionado
  IF NEW.canal = 'local' AND NEW.numero_orden IS NULL THEN
    NEW.numero_orden := public.next_numero_orden(COALESCE( (NEW.created_at::date), CURRENT_DATE ));
  END IF;
  RETURN NEW;
END; $$;

-- 5) Crear trigger BEFORE INSERT
DROP TRIGGER IF EXISTS trg_pedidos_set_numero_orden ON public.pedidos;
CREATE TRIGGER trg_pedidos_set_numero_orden
BEFORE INSERT ON public.pedidos
FOR EACH ROW
EXECUTE FUNCTION public.pedidos_set_numero_orden();

-- 6) Índice único por día para numero_orden
CREATE UNIQUE INDEX IF NOT EXISTS idx_pedidos_fecha_numero_orden
  ON public.pedidos ((created_at::date), numero_orden)
  WHERE numero_orden IS NOT NULL;
