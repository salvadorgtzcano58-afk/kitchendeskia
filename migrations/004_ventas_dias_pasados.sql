-- =====================================================================
-- KitchenDeskia · Migración 004
-- Registrar en la Caja ventas de días pasados.
--
-- Cómo correrla: Supabase → SQL Editor → pega todo el archivo → Run.
-- Córrela ANTES de hacer el merge. Se puede correr más de una vez y no
-- cambia ni borra ninguna venta guardada.
-- =====================================================================
BEGIN;

-- Marca las ventas capturadas después (no se conoce su hora real)
ALTER TABLE public.kd_ventas_detalle
  ADD COLUMN IF NOT EXISTS capturada_despues boolean NOT NULL DEFAULT false;

-- Igual que en la 003, más dos datos opcionales:
--   fecha                 día de la venta (si no viene, es hoy)
--   descontar_inventario  si no viene, sí descuenta
-- Una venta de hoy desde la Caja se guarda exactamente como antes.
CREATE OR REPLACE FUNCTION public.kd_registrar_pedido(p jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_canal    text := COALESCE(p->>'canal', 'local');
  v_servicio text := COALESCE(p->>'servicio', 'mesa');
  v_pago     text := COALESCE(p->>'metodo_pago', 'efectivo');
  v_fecha    date := COALESCE(NULLIF(p->>'fecha','')::date, public.kd_hoy());
  v_pasada   boolean := COALESCE(NULLIF(p->>'fecha','')::date, public.kd_hoy()) < public.kd_hoy();
  v_descontar boolean := COALESCE((p->>'descontar_inventario')::boolean, true);
  v_momento  timestamptz := now();
  v_total    numeric := 0;
  v_costo    numeric := 0;
  v_ped      jsonb;
  v_ped_id   text;
  l          jsonb;
  s          jsonb;
  r          record;
  v_n_sab    integer;
  v_costo_l  numeric;
  v_qty      numeric;
BEGIN
  IF jsonb_typeof(p->'lineas') <> 'array' OR jsonb_array_length(p->'lineas') = 0 THEN
    RAISE EXCEPTION 'El pedido no tiene productos';
  END IF;
  IF v_servicio NOT IN ('mesa','delivery') THEN
    RAISE EXCEPTION 'Servicio inválido: %', v_servicio;
  END IF;

  IF v_fecha > public.kd_hoy() THEN
    RAISE EXCEPTION 'La fecha no puede ser futura';
  END IF;
  -- Un pedido de otro día se guarda al mediodía de esa fecha: la hora real no se conoce,
  -- y a esa hora el día es el mismo en Querétaro y en UTC.
  IF v_pasada THEN
    v_momento := (v_fecha + time '12:00') AT TIME ZONE 'America/Mexico_City';
  END IF;

  SELECT COALESCE(SUM((x->>'precio_cobrado')::numeric), 0) INTO v_total
  FROM jsonb_array_elements(p->'lineas') x;

  INSERT INTO public.pedidos (canal, cliente_nombre, total, estado, metodo_pago, notas, created_at)
  VALUES (v_canal, COALESCE(p->>'cliente', 'Mostrador'), v_total, 'entregado', v_pago, NULLIF(p->>'notas',''), v_momento)
  RETURNING to_jsonb(pedidos.*) INTO v_ped;
  v_ped_id := v_ped->>'id';

  FOR l IN SELECT * FROM jsonb_array_elements(p->'lineas') LOOP
    -- pedido_items: los panes van sabor por sabor con su producto_id
    -- para que tu trigger de siempre descuente su existencia.
    -- Sin producto_id no se descuenta (ni se regresa al cancelar).
    v_n_sab := COALESCE(jsonb_array_length(l->'sabores'), 0);
    IF v_n_sab > 0 THEN
      FOR s IN SELECT * FROM jsonb_array_elements(l->'sabores') LOOP
        EXECUTE format(
          'INSERT INTO public.pedido_items (pedido_id, producto_id, producto_nombre, cantidad, precio_unitario) VALUES (%L, %L, %L, 1, %s)',
          v_ped_id, CASE WHEN v_descontar THEN NULLIF(s->>'producto_id','') END, s->>'nombre', round((l->>'precio_cobrado')::numeric / v_n_sab, 2));
      END LOOP;
    ELSE
      EXECUTE format(
        'INSERT INTO public.pedido_items (pedido_id, producto_id, producto_nombre, cantidad, precio_unitario) VALUES (%L, NULL, %L, %s, %s)',
        v_ped_id,
        (l->>'nombre') || CASE WHEN COALESCE(l->>'picante','') <> '' THEN ' · ' || (l->>'picante') ELSE '' END,
        (l->>'cantidad')::integer,
        round((l->>'precio_cobrado')::numeric / GREATEST((l->>'cantidad')::integer, 1), 2));
    END IF;

    -- Descuento de insumos según la receta del plato
    v_costo_l := 0;
    FOR r IN
      SELECT i.id, i.costo_unitario, i.controla_stock, rc.cantidad
      FROM public.kd_recetas rc JOIN public.kd_insumos i ON i.id = rc.insumo_id
      WHERE rc.producto_clave = l->>'clave' AND rc.servicio = v_servicio
    LOOP
      v_qty := r.cantidad * (l->>'cantidad')::numeric;
      v_costo_l := v_costo_l + v_qty * r.costo_unitario;
      CONTINUE WHEN NOT v_descontar;
      IF r.controla_stock THEN
        UPDATE public.kd_insumos SET stock = stock - v_qty, updated_at = now() WHERE id = r.id;
      END IF;
      INSERT INTO public.kd_movimientos (fecha, insumo_id, tipo, cantidad, costo_unitario, referencia)
      VALUES (v_fecha, r.id, 'venta', -v_qty, r.costo_unitario, v_ped_id);
    END LOOP;
    v_costo := v_costo + v_costo_l;

    INSERT INTO public.kd_ventas_detalle
      (created_at, fecha, capturada_despues, pedido_id, canal, servicio, metodo_pago, producto_clave, nombre, cantidad, precio_lista, precio_cobrado,
       costo, picante, notas, promo, sabores)
    VALUES
      (v_momento, v_fecha, v_pasada, v_ped_id, v_canal, v_servicio, v_pago, l->>'clave', l->>'nombre', (l->>'cantidad')::integer,
       COALESCE((l->>'precio_lista')::numeric, 0), (l->>'precio_cobrado')::numeric, round(v_costo_l, 2),
       NULLIF(l->>'picante',''), NULLIF(l->>'notas',''), NULLIF(l->>'promo',''),
       CASE WHEN v_n_sab > 0 THEN ARRAY(SELECT x->>'nombre' FROM jsonb_array_elements(l->'sabores') x) END);
  END LOOP;

  RETURN jsonb_build_object(
    'pedido_id', v_ped_id,
    'numero_orden', v_ped->'numero_orden',
    'total', v_total,
    'costo', round(v_costo, 2));
END; $$;

-- La Caja usa esta función para los días pasados. Va aparte para que, si falta
-- correr esta migración, marque error en vez de guardar la venta con fecha de hoy.
CREATE OR REPLACE FUNCTION public.kd_registrar_venta_pasada(p jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN
  IF NULLIF(p->>'fecha','') IS NULL OR (p->>'fecha')::date >= public.kd_hoy() THEN
    RAISE EXCEPTION 'Elige un día anterior a hoy';
  END IF;
  RETURN public.kd_registrar_pedido(p);
END; $$;

GRANT EXECUTE ON FUNCTION
  public.kd_registrar_pedido(jsonb),
  public.kd_registrar_venta_pasada(jsonb)
TO authenticated;

COMMIT;

-- Para que la app vea la función nueva de inmediato
NOTIFY pgrst, 'reload schema';
