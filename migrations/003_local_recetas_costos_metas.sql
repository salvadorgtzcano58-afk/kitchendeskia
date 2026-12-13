-- =====================================================================
-- KitchenDeskia · Migración 003
-- Caja del local, recetas con costo, insumos y producción, compras,
-- gastos, cortes de caja guardados y metas de venta.
--
-- Cómo correrla: Supabase → SQL Editor → pega todo el archivo → Run.
-- Se puede correr más de una vez: no borra ni duplica nada.
--
-- No toca tus tablas productos, recetas, precios_canal ni el trigger
-- que descuenta panes. Todo lo nuevo vive en tablas que empiezan con kd_.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0) Fecha de hoy en hora de Querétaro (el servidor de Supabase está en UTC)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.kd_hoy()
RETURNS date LANGUAGE sql STABLE AS $$
  SELECT (now() AT TIME ZONE 'America/Mexico_City')::date
$$;

-- ---------------------------------------------------------------------
-- 1) Corrección: el número de orden del local se reiniciaba a las 6 pm
--    (medianoche en UTC). Ahora se reinicia a medianoche de Querétaro.
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.pedido_contador_diario (
  fecha date PRIMARY KEY,
  last integer NOT NULL
);

CREATE OR REPLACE FUNCTION public.next_numero_orden(p_fecha date)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_last integer;
BEGIN
  INSERT INTO public.pedido_contador_diario(fecha, last)
    VALUES (p_fecha, 1)
    ON CONFLICT (fecha) DO UPDATE SET last = public.pedido_contador_diario.last + 1
    RETURNING last INTO v_last;
  RETURN v_last;
END; $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema='public' AND table_name='pedidos' AND column_name='numero_orden') THEN
    EXECUTE $f$
      CREATE OR REPLACE FUNCTION public.pedidos_set_numero_orden()
      RETURNS trigger LANGUAGE plpgsql AS $t$
      BEGIN
        IF NEW.canal = 'local' AND NEW.numero_orden IS NULL THEN
          NEW.numero_orden := public.next_numero_orden(
            (COALESCE(NEW.created_at, now()) AT TIME ZONE 'America/Mexico_City')::date);
        END IF;
        RETURN NEW;
      END; $t$;
    $f$;
    EXECUTE 'DROP TRIGGER IF EXISTS trg_pedidos_set_numero_orden ON public.pedidos';
    EXECUTE 'CREATE TRIGGER trg_pedidos_set_numero_orden BEFORE INSERT ON public.pedidos
             FOR EACH ROW EXECUTE FUNCTION public.pedidos_set_numero_orden()';
    BEGIN
      EXECUTE 'DROP INDEX IF EXISTS public.idx_pedidos_fecha_numero_orden';
      EXECUTE $i$CREATE UNIQUE INDEX IF NOT EXISTS idx_pedidos_fecha_local_numero_orden
               ON public.pedidos (((created_at AT TIME ZONE 'America/Mexico_City')::date), numero_orden)
               WHERE numero_orden IS NOT NULL$i$;
    EXCEPTION WHEN others THEN
      RAISE NOTICE 'No se creó el índice único de numero_orden (hay pedidos de prueba repetidos): %', SQLERRM;
    END;
  END IF;
END $$;

-- ---------------------------------------------------------------------
-- 2) Tablas nuevas
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.kd_config (
  clave    text PRIMARY KEY,
  valor    numeric NOT NULL,
  etiqueta text NOT NULL,
  nota     text
);

CREATE TABLE IF NOT EXISTS public.kd_productos (
  clave        text PRIMARY KEY,
  nombre       text NOT NULL,
  tipo         text NOT NULL CHECK (tipo IN ('ramen','pan','paquete')),
  precio_local numeric NOT NULL DEFAULT 0,
  precio_app   numeric NOT NULL DEFAULT 0,
  piezas_pan   integer NOT NULL DEFAULT 0,
  orden        integer NOT NULL DEFAULT 0,
  activo       boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS public.kd_insumos (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  clave            text UNIQUE NOT NULL,
  nombre           text NOT NULL,
  categoria        text NOT NULL CHECK (categoria IN ('Frescos','Abarrotes','Preparados','Pan','Empaque')),
  unidad           text NOT NULL CHECK (unidad IN ('g','ml','pza','porción')),
  stock            numeric NOT NULL DEFAULT 0,
  minimo           numeric NOT NULL DEFAULT 0,
  costo_unitario   numeric NOT NULL DEFAULT 0,
  costo_confirmado boolean NOT NULL DEFAULT false,
  es_preparado     boolean NOT NULL DEFAULT false,
  rinde            numeric,            -- solo preparados: cuánto sale de una tanda
  controla_stock   boolean NOT NULL DEFAULT true,
  activo           boolean NOT NULL DEFAULT true,
  updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.kd_recetas (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  producto_clave text NOT NULL REFERENCES public.kd_productos(clave) ON DELETE CASCADE,
  servicio       text NOT NULL CHECK (servicio IN ('mesa','delivery')),
  insumo_id      uuid NOT NULL REFERENCES public.kd_insumos(id) ON DELETE CASCADE,
  cantidad       numeric NOT NULL CHECK (cantidad >= 0),
  UNIQUE (producto_clave, servicio, insumo_id)
);

CREATE TABLE IF NOT EXISTS public.kd_produccion_recetas (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  preparado_id uuid NOT NULL REFERENCES public.kd_insumos(id) ON DELETE CASCADE,
  insumo_id    uuid NOT NULL REFERENCES public.kd_insumos(id) ON DELETE CASCADE,
  cantidad     numeric NOT NULL CHECK (cantidad >= 0),
  UNIQUE (preparado_id, insumo_id)
);

CREATE TABLE IF NOT EXISTS public.kd_promos (
  id             serial PRIMARY KEY,
  nombre         text NOT NULL UNIQUE,
  descripcion    text,
  dias           integer[] NOT NULL DEFAULT '{}',   -- 0=domingo … 6=sábado (solo sugerencia)
  ramen_cantidad integer NOT NULL DEFAULT 0,
  panes_cantidad integer NOT NULL DEFAULT 0,
  tipo_precio    text NOT NULL CHECK (tipo_precio IN ('fijo','ramen_mas')),
  precio         numeric NOT NULL DEFAULT 0,      -- fijo: precio del combo · ramen_mas: lo que se suma a los ramen
  orden          integer NOT NULL DEFAULT 0,
  activo         boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS public.kd_ventas_detalle (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pedido_id      text NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  fecha          date NOT NULL DEFAULT public.kd_hoy(),
  canal          text NOT NULL,
  servicio       text NOT NULL,
  metodo_pago    text,
  producto_clave text NOT NULL,
  nombre         text NOT NULL,
  cantidad       integer NOT NULL,
  precio_lista   numeric NOT NULL,     -- precio de menú por unidad
  precio_cobrado numeric NOT NULL,     -- lo que se cobró por toda la línea
  costo          numeric NOT NULL,     -- costo de insumos de toda la línea
  picante        text,
  notas          text,
  promo          text,
  sabores        text[]
);
CREATE INDEX IF NOT EXISTS idx_kd_ventas_fecha ON public.kd_ventas_detalle(fecha);
CREATE INDEX IF NOT EXISTS idx_kd_ventas_pedido ON public.kd_ventas_detalle(pedido_id);

CREATE TABLE IF NOT EXISTS public.kd_movimientos (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at     timestamptz NOT NULL DEFAULT now(),
  fecha          date NOT NULL DEFAULT public.kd_hoy(),
  insumo_id      uuid NOT NULL REFERENCES public.kd_insumos(id) ON DELETE CASCADE,
  tipo           text NOT NULL CHECK (tipo IN ('venta','cancelacion','produccion_salida','produccion_entrada','compra','ajuste')),
  cantidad       numeric NOT NULL,     -- + entra, − sale
  costo_unitario numeric NOT NULL DEFAULT 0,
  referencia     text,
  nota           text
);
CREATE INDEX IF NOT EXISTS idx_kd_mov_fecha ON public.kd_movimientos(fecha);

CREATE TABLE IF NOT EXISTS public.kd_compras (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  fecha      date NOT NULL DEFAULT public.kd_hoy(),
  proveedor  text,
  total      numeric NOT NULL DEFAULT 0,
  pagado_con text NOT NULL DEFAULT 'efectivo',
  nota       text
);

CREATE TABLE IF NOT EXISTS public.kd_producciones (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at         timestamptz NOT NULL DEFAULT now(),
  fecha              date NOT NULL DEFAULT public.kd_hoy(),
  preparado_id       uuid NOT NULL REFERENCES public.kd_insumos(id),
  tandas             numeric NOT NULL,
  cantidad_producida numeric NOT NULL,
  costo_total        numeric NOT NULL,
  nota               text
);

CREATE TABLE IF NOT EXISTS public.kd_gastos (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  fecha      date NOT NULL DEFAULT public.kd_hoy(),
  concepto   text NOT NULL,
  monto      numeric NOT NULL CHECK (monto >= 0),
  pagado_con text NOT NULL DEFAULT 'efectivo' CHECK (pagado_con IN ('efectivo','otro'))
);

CREATE TABLE IF NOT EXISTS public.kd_cortes (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fecha               date NOT NULL UNIQUE,
  created_at          timestamptz NOT NULL DEFAULT now(),
  fondo_caja          numeric NOT NULL DEFAULT 0,
  efectivo_contado    numeric NOT NULL DEFAULT 0,
  efectivo_esperado   numeric NOT NULL DEFAULT 0,
  diferencia          numeric NOT NULL DEFAULT 0,
  venta_total         numeric NOT NULL DEFAULT 0,
  venta_efectivo      numeric NOT NULL DEFAULT 0,
  venta_terminal      numeric NOT NULL DEFAULT 0,
  venta_transferencia numeric NOT NULL DEFAULT 0,
  venta_apps          numeric NOT NULL DEFAULT 0,
  comisiones          numeric NOT NULL DEFAULT 0,
  costo_insumos       numeric NOT NULL DEFAULT 0,
  gastos_dia          numeric NOT NULL DEFAULT 0,
  utilidad            numeric NOT NULL DEFAULT 0,
  pedidos             integer NOT NULL DEFAULT 0,
  ramen               integer NOT NULL DEFAULT 0,
  panes               integer NOT NULL DEFAULT 0,
  meta_ramen          integer NOT NULL DEFAULT 0,
  meta_venta          numeric NOT NULL DEFAULT 0,
  notas               text
);

CREATE TABLE IF NOT EXISTS public.kd_metas_dia (
  dia_semana integer PRIMARY KEY CHECK (dia_semana BETWEEN 0 AND 6),
  abierto    boolean NOT NULL DEFAULT true,
  meta_ramen integer NOT NULL DEFAULT 0,
  meta_venta numeric NOT NULL DEFAULT 0
);

-- ---------------------------------------------------------------------
-- 3) Seguridad: solo usuarios con sesión iniciada leen y escriben
-- ---------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['kd_config','kd_productos','kd_insumos','kd_recetas','kd_produccion_recetas',
    'kd_promos','kd_ventas_detalle','kd_movimientos','kd_compras','kd_producciones','kd_gastos','kd_cortes','kd_metas_dia']
  LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS kd_autenticados ON public.%I', t);
    EXECUTE format('CREATE POLICY kd_autenticados ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true)', t);
  END LOOP;
  EXECUTE 'GRANT USAGE ON SEQUENCE public.kd_promos_id_seq TO authenticated';
END $$;

-- ---------------------------------------------------------------------
-- 4) Datos reales de Paneki Neko (dic 2026)
-- ---------------------------------------------------------------------
INSERT INTO public.kd_config (clave, valor, etiqueta, nota) VALUES
  ('iva',                    0.16,    'IVA',                               'Pon 0 si no cobran ni declaran IVA'),
  ('comision_terminal',      0.04176, 'Comisión de la terminal (Clip)',    '3.6% + IVA por cobro con tarjeta'),
  ('comision_apps',          0.44,    'Comisión de Uber, Rappi y DiDi',    'Comisión + IVA + retenciones'),
  ('gastos_negocio_mes',     9900,    'Gastos del negocio al mes',         'Renta $6,000 · gas · limpieza · luz · agua · publicidad'),
  ('gastos_personales_mes',  32078,   'Gastos personales al mes',          'Meses 1–3. Desde el mes 4 bajan a $23,778'),
  ('margen_minimo_mes',      5000,    'Margen mínimo al mes',              'Lo mínimo que quieren que les sobre'),
  ('fondo_caja',             500,     'Fondo de caja',                     'Efectivo con el que abre la caja cada día')
ON CONFLICT (clave) DO NOTHING;

INSERT INTO public.kd_productos (clave, nombre, tipo, precio_local, precio_app, piezas_pan, orden) VALUES
  ('cheesy',   'Extra Creamy N Cheesy', 'ramen',   229, 250, 0, 1),
  ('haimiko',  'Hai Miko Lita',         'ramen',   219, 240, 0, 2),
  ('sweet',    'Sweet Ramen',           'ramen',   199, 230, 0, 3),
  ('pan',      'Pan chino (pieza)',     'pan',      40,  70, 1, 4),
  ('amigos',   'Paneki amigos (4)',     'paquete', 135, 195, 4, 5),
  ('familiar', 'Paneki familiar (6)',   'paquete', 198, 295, 6, 6)
ON CONFLICT (clave) DO NOTHING;

INSERT INTO public.kd_promos (nombre, descripcion, dias, ramen_cantidad, panes_cantidad, tipo_precio, precio, orden) VALUES
  ('Ramen + pan gratis',              'Con cualquier ramen, 1 pan de regalo',            '{2}',   1, 1, 'ramen_mas', 0,   1),
  ('2 ramen + Paneki amigos a mitad', 'En la compra de 2 ramen, el paquete de 4 a $68', '{3}',   2, 4, 'ramen_mas', 68,  2),
  ('Combo Monchis',                   '2 ramen a elegir + 6 panes',                      '{5,6}', 2, 6, 'fijo',      559, 3)
ON CONFLICT (nombre) DO NOTHING;

-- Meta por día: plan diario "Meses 1–3 · cubrir gastos + margen mínimo"
INSERT INTO public.kd_metas_dia (dia_semana, abierto, meta_ramen, meta_venta) VALUES
  (0, true, 12, 3018),  -- domingo
  (1, false, 0, 0),     -- lunes: cerrado
  (2, true,  9, 2036),  -- martes
  (3, true, 14, 3271),  -- miércoles
  (4, true, 12, 3018),  -- jueves
  (5, true, 21, 5353),  -- viernes
  (6, true, 21, 5353)   -- sábado
ON CONFLICT (dia_semana) DO NOTHING;

-- Insumos. costo_confirmado = true solo donde el precio es tuyo;
-- el resto es estimado y se corrige solo con tu primera compra registrada.
INSERT INTO public.kd_insumos (clave, nombre, categoria, unidad, minimo, costo_unitario, costo_confirmado, es_preparado, rinde, controla_stock) VALUES
  -- Frescos
  ('pechuga',        'Pechuga de pollo',            'Frescos',    'g',    2000, 0.066, true,  false, NULL, true),
  ('costilla',       'Costilla de cerdo',           'Frescos',    'g',    2000, 0.084, true,  false, NULL, true),
  ('tocino',         'Tocino',                      'Frescos',    'g',     500, 0.16,  false, false, NULL, true),
  ('huevo',          'Huevo',                       'Frescos',    'pza',     6, 3,     false, false, NULL, true),
  ('leche',          'Leche',                       'Frescos',    'ml',   3000, 0.026, false, false, NULL, true),
  ('queso',          'Mezcla de quesos',            'Frescos',    'g',     500, 0.13,  true,  false, NULL, true),
  ('cebolla_morada', 'Cebolla morada',              'Frescos',    'g',    1000, 0.04,  false, false, NULL, true),
  ('cebollin',       'Cebollín',                    'Frescos',    'g',     150, 0.08,  false, false, NULL, true),
  ('zanahoria',      'Zanahoria',                   'Frescos',    'pza',     4, 3,     false, false, NULL, true),
  ('calabaza',       'Calabaza',                    'Frescos',    'pza',     4, 4,     false, false, NULL, true),
  ('elote',          'Elote amarillo',              'Frescos',    'g',     300, 0.06,  false, false, NULL, true),
  ('apio',           'Apio',                        'Frescos',    'g',     300, 0.04,  false, false, NULL, true),
  ('habanero',       'Habanero',                    'Frescos',    'pza',     6, 1.5,   false, false, NULL, true),
  ('jugo_pina',      'Jugo de piña',                'Frescos',    'ml',    500, 0.03,  false, false, NULL, true),
  ('jengibre',       'Jengibre',                    'Frescos',    'g',      50, 0.1,   false, false, NULL, true),
  ('ajo',            'Ajo (diente)',                'Frescos',    'pza',    10, 0.8,   false, false, NULL, true),
  -- Abarrotes
  ('buldak',         'Buldak (paquete Samyang)',    'Abarrotes',  'pza',    20, 27,    true,  false, NULL, true),
  ('sobre_buldak',   'Sobre extra de salsa buldak', 'Abarrotes',  'pza',    10, 4,     false, false, NULL, true),
  ('soya',           'Salsa de soya',               'Abarrotes',  'ml',   1000, 0.05,  false, false, NULL, true),
  ('azucar',         'Azúcar',                      'Abarrotes',  'g',    1000, 0.03,  false, false, NULL, true),
  ('vinagre',        'Vinagre blanco',              'Abarrotes',  'ml',   1000, 0.02,  false, false, NULL, true),
  ('catsup',         'Catsup',                      'Abarrotes',  'ml',    500, 0.05,  false, false, NULL, true),
  ('humo',           'Salsa de humo',               'Abarrotes',  'ml',     50, 0.2,   false, false, NULL, true),
  ('harina',         'Harina',                      'Abarrotes',  'g',    1000, 0.02,  false, false, NULL, true),
  ('maicena',        'Maicena',                     'Abarrotes',  'g',     200, 0.06,  false, false, NULL, true),
  ('aceite',         'Aceite vegetal',              'Abarrotes',  'ml',   2000, 0.04,  false, false, NULL, true),
  ('glutamato',      'Glutamato monosódico',        'Abarrotes',  'g',      50, 0.15,  false, false, NULL, true),
  ('sal',            'Sal',                         'Abarrotes',  'g',     500, 0.01,  false, false, NULL, true),
  -- Pan: su existencia sigue en Inventario › Panes, sabor por sabor
  ('pan',            'Pan chino al vapor',          'Pan',        'pza',     0, 14.6,  true,  false, NULL, false),
  -- Empaque de delivery y para llevar
  ('plato_kraft',    'Plato kraft 26 oz',           'Empaque',    'pza',    30, 4,     false, false, NULL, true),
  ('tapa_kraft',     'Tapa para plato kraft',       'Empaque',    'pza',    30, 2,     false, false, NULL, true),
  ('charola_pan',    'Charola para pan',            'Empaque',    'pza',    30, 2,     false, false, NULL, true),
  ('ramiki',         'Ramiki 1 oz con tapa',        'Empaque',    'pza',    30, 1,     false, false, NULL, true),
  ('bolsa_envio',    'Bolsa de cartón para envío',  'Empaque',    'pza',    30, 4,     false, false, NULL, true),
  ('palillos',       'Palillos desechables',        'Empaque',    'pza',    30, 0.5,   false, false, NULL, true),
  ('sticker',        'Sticker grande',              'Empaque',    'pza',    30, 0.5,   false, false, NULL, true),
  -- Preparados (se producen en el batch)
  ('pollo_emp',      'Pollo empanizado',            'Preparados', 'g',    1000, 0,     true,  true,  508,  true),
  ('costilla_coc',   'Costilla cocida',             'Preparados', 'g',     750, 0,     true,  true,  391,  true),
  ('caldo',          'Caldo de huesos',             'Preparados', 'ml',   1600, 0,     true,  true,  1500, true),
  ('cebolla_car',    'Cebolla caramelizada',        'Preparados', 'g',     300, 0,     true,  true,  158,  true),
  ('teriyaki',       'Salsa teriyaki',              'Preparados', 'ml',    300, 0,     true,  true,  300,  true),
  ('agridulce',      'Salsa agridulce',             'Preparados', 'ml',    500, 0,     true,  true,  300,  true),
  ('habanera',       'Salsa habanera',              'Preparados', 'porción', 5, 0,     true,  true,  10,   true)
ON CONFLICT (clave) DO NOTHING;

-- Recetas de producción (por tanda), sacadas de EM-06 y EM-07
INSERT INTO public.kd_produccion_recetas (preparado_id, insumo_id, cantidad)
SELECT p.id, i.id, x.cantidad
FROM (VALUES
  ('pollo_emp','pechuga',650), ('pollo_emp','huevo',1), ('pollo_emp','leche',60), ('pollo_emp','soya',15),
  ('pollo_emp','harina',120), ('pollo_emp','maicena',10), ('pollo_emp','sal',3), ('pollo_emp','aceite',100),
  ('costilla_coc','costilla',690), ('costilla_coc','aceite',15), ('costilla_coc','teriyaki',80),
  ('costilla_coc','ajo',3), ('costilla_coc','cebollin',15), ('costilla_coc','jengibre',10), ('costilla_coc','sal',3),
  ('caldo','ajo',2), ('caldo','cebollin',10), ('caldo','jengibre',10), ('caldo','sal',5),
  ('cebolla_car','cebolla_morada',150), ('cebolla_car','soya',30), ('cebolla_car','azucar',25),
  ('cebolla_car','glutamato',0.5), ('cebolla_car','aceite',15),
  ('teriyaki','soya',300), ('teriyaki','azucar',120), ('teriyaki','vinagre',50), ('teriyaki','humo',6),
  ('teriyaki','maicena',10), ('teriyaki','ajo',2), ('teriyaki','jengibre',5),
  ('agridulce','azucar',200), ('agridulce','vinagre',240), ('agridulce','catsup',120),
  ('agridulce','jugo_pina',180), ('agridulce','maicena',5),
  ('habanera','agridulce',300), ('habanera','teriyaki',300), ('habanera','habanero',4), ('habanera','sobre_buldak',10)
) AS x(prep, ins, cantidad)
JOIN public.kd_insumos p ON p.clave = x.prep
JOIN public.kd_insumos i ON i.clave = x.ins
ON CONFLICT (preparado_id, insumo_id) DO NOTHING;

-- Recetas de venta por plato, sacadas de EM-01, EM-02, EM-03 y EM-04
INSERT INTO public.kd_recetas (producto_clave, servicio, insumo_id, cantidad)
SELECT x.prod, x.serv, i.id, x.cantidad
FROM (VALUES
  -- Extra Creamy N Cheesy
  ('cheesy','mesa','buldak',1), ('cheesy','mesa','leche',160), ('cheesy','mesa','caldo',160), ('cheesy','mesa','sal',1),
  ('cheesy','mesa','glutamato',0.5), ('cheesy','mesa','queso',55), ('cheesy','mesa','pollo_emp',130),
  ('cheesy','mesa','agridulce',30), ('cheesy','mesa','tocino',50), ('cheesy','mesa','aceite',15),
  ('cheesy','mesa','cebolla_car',60), ('cheesy','mesa','cebollin',7),
  ('cheesy','delivery','buldak',1), ('cheesy','delivery','leche',160), ('cheesy','delivery','caldo',160), ('cheesy','delivery','sal',1),
  ('cheesy','delivery','glutamato',0.5), ('cheesy','delivery','queso',30), ('cheesy','delivery','pollo_emp',100),
  ('cheesy','delivery','agridulce',30), ('cheesy','delivery','tocino',50), ('cheesy','delivery','aceite',15),
  ('cheesy','delivery','cebolla_car',35), ('cheesy','delivery','cebollin',7),
  ('cheesy','delivery','plato_kraft',1), ('cheesy','delivery','tapa_kraft',1), ('cheesy','delivery','sticker',1),
  ('cheesy','delivery','palillos',1), ('cheesy','delivery','bolsa_envio',1),
  -- Hai Miko Lita
  ('haimiko','mesa','buldak',1), ('haimiko','mesa','leche',160), ('haimiko','mesa','caldo',160), ('haimiko','mesa','sal',1),
  ('haimiko','mesa','glutamato',0.5), ('haimiko','mesa','costilla_coc',150), ('haimiko','mesa','teriyaki',40),
  ('haimiko','mesa','cebolla_car',60), ('haimiko','mesa','apio',60), ('haimiko','mesa','azucar',12), ('haimiko','mesa','soya',15),
  ('haimiko','mesa','cebollin',7), ('haimiko','mesa','habanero',0.5), ('haimiko','mesa','habanera',1),
  ('haimiko','delivery','buldak',1), ('haimiko','delivery','leche',160), ('haimiko','delivery','caldo',160), ('haimiko','delivery','sal',1),
  ('haimiko','delivery','glutamato',0.5), ('haimiko','delivery','costilla_coc',120), ('haimiko','delivery','teriyaki',40),
  ('haimiko','delivery','cebolla_car',35), ('haimiko','delivery','apio',40), ('haimiko','delivery','azucar',8), ('haimiko','delivery','soya',10),
  ('haimiko','delivery','cebollin',7), ('haimiko','delivery','habanero',0.5), ('haimiko','delivery','habanera',0.36),
  ('haimiko','delivery','ramiki',1), ('haimiko','delivery','plato_kraft',1), ('haimiko','delivery','tapa_kraft',1),
  ('haimiko','delivery','sticker',1), ('haimiko','delivery','palillos',1), ('haimiko','delivery','bolsa_envio',1),
  -- Sweet Ramen
  ('sweet','mesa','buldak',1), ('sweet','mesa','leche',160), ('sweet','mesa','caldo',160), ('sweet','mesa','sal',1),
  ('sweet','mesa','glutamato',1), ('sweet','mesa','pollo_emp',150), ('sweet','mesa','agridulce',60),
  ('sweet','mesa','zanahoria',0.5), ('sweet','mesa','calabaza',0.5), ('sweet','mesa','elote',15), ('sweet','mesa','cebollin',7),
  ('sweet','delivery','buldak',1), ('sweet','delivery','leche',160), ('sweet','delivery','caldo',160), ('sweet','delivery','sal',1),
  ('sweet','delivery','glutamato',1), ('sweet','delivery','pollo_emp',120), ('sweet','delivery','agridulce',60),
  ('sweet','delivery','zanahoria',0.5), ('sweet','delivery','calabaza',0.5), ('sweet','delivery','elote',15), ('sweet','delivery','cebollin',7),
  ('sweet','delivery','plato_kraft',1), ('sweet','delivery','tapa_kraft',1), ('sweet','delivery','sticker',1),
  ('sweet','delivery','palillos',1), ('sweet','delivery','bolsa_envio',1),
  -- Pan
  ('pan','mesa','pan',1), ('pan','delivery','pan',1), ('pan','delivery','charola_pan',1),
  ('amigos','mesa','pan',4), ('amigos','delivery','pan',4), ('amigos','delivery','charola_pan',1),
  ('familiar','mesa','pan',6), ('familiar','delivery','pan',6), ('familiar','delivery','charola_pan',1)
) AS x(prod, serv, ins, cantidad)
JOIN public.kd_insumos i ON i.clave = x.ins
ON CONFLICT (producto_clave, servicio, insumo_id) DO NOTHING;

-- ---------------------------------------------------------------------
-- 5) Funciones
-- ---------------------------------------------------------------------

-- Costo de una receta de venta con los costos actuales
CREATE OR REPLACE FUNCTION public.kd_costo_receta(p_clave text, p_servicio text)
RETURNS numeric LANGUAGE sql STABLE AS $$
  SELECT COALESCE(SUM(r.cantidad * i.costo_unitario), 0)
  FROM public.kd_recetas r JOIN public.kd_insumos i ON i.id = r.insumo_id
  WHERE r.producto_clave = p_clave AND r.servicio = p_servicio
$$;

-- Recalcula el costo por unidad de cada preparado con los precios de sus insumos.
-- Varias vueltas porque unos preparados llevan otros (la habanera lleva teriyaki).
CREATE OR REPLACE FUNCTION public.kd_recalcular_preparados()
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  FOR n IN 1..4 LOOP
    UPDATE public.kd_insumos p
    SET costo_unitario = sub.costo / NULLIF(p.rinde, 0), updated_at = now()
    FROM (
      SELECT r.preparado_id, SUM(r.cantidad * i.costo_unitario) AS costo
      FROM public.kd_produccion_recetas r JOIN public.kd_insumos i ON i.id = r.insumo_id
      GROUP BY r.preparado_id
    ) sub
    WHERE p.id = sub.preparado_id AND p.es_preparado AND p.rinde > 0;
  END LOOP;
END; $$;

SELECT public.kd_recalcular_preparados();

-- Registra un pedido completo: pedidos + pedido_items (para que el corte,
-- reportes y el descuento de panes sigan igual) + detalle con costo +
-- descuento de insumos. Todo o nada.
CREATE OR REPLACE FUNCTION public.kd_registrar_pedido(p jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_canal    text := COALESCE(p->>'canal', 'local');
  v_servicio text := COALESCE(p->>'servicio', 'mesa');
  v_pago     text := COALESCE(p->>'metodo_pago', 'efectivo');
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

  SELECT COALESCE(SUM((x->>'precio_cobrado')::numeric), 0) INTO v_total
  FROM jsonb_array_elements(p->'lineas') x;

  INSERT INTO public.pedidos (canal, cliente_nombre, total, estado, metodo_pago, notas)
  VALUES (v_canal, COALESCE(p->>'cliente', 'Mostrador'), v_total, 'entregado', v_pago, NULLIF(p->>'notas',''))
  RETURNING to_jsonb(pedidos.*) INTO v_ped;
  v_ped_id := v_ped->>'id';

  FOR l IN SELECT * FROM jsonb_array_elements(p->'lineas') LOOP
    -- pedido_items: los panes van sabor por sabor con su producto_id
    -- para que tu trigger de siempre descuente su existencia
    v_n_sab := COALESCE(jsonb_array_length(l->'sabores'), 0);
    IF v_n_sab > 0 THEN
      FOR s IN SELECT * FROM jsonb_array_elements(l->'sabores') LOOP
        EXECUTE format(
          'INSERT INTO public.pedido_items (pedido_id, producto_id, producto_nombre, cantidad, precio_unitario) VALUES (%L, %L, %L, 1, %s)',
          v_ped_id, NULLIF(s->>'producto_id',''), s->>'nombre', round((l->>'precio_cobrado')::numeric / v_n_sab, 2));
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
      IF r.controla_stock THEN
        UPDATE public.kd_insumos SET stock = stock - v_qty, updated_at = now() WHERE id = r.id;
      END IF;
      INSERT INTO public.kd_movimientos (insumo_id, tipo, cantidad, costo_unitario, referencia)
      VALUES (r.id, 'venta', -v_qty, r.costo_unitario, v_ped_id);
    END LOOP;
    v_costo := v_costo + v_costo_l;

    INSERT INTO public.kd_ventas_detalle
      (pedido_id, canal, servicio, metodo_pago, producto_clave, nombre, cantidad, precio_lista, precio_cobrado,
       costo, picante, notas, promo, sabores)
    VALUES
      (v_ped_id, v_canal, v_servicio, v_pago, l->>'clave', l->>'nombre', (l->>'cantidad')::integer,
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

-- Cancela un pedido: regresa insumos y panes, y lo borra
CREATE OR REPLACE FUNCTION public.kd_cancelar_pedido(p_pedido_id text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE m record;
BEGIN
  FOR m IN SELECT insumo_id, cantidad, costo_unitario FROM public.kd_movimientos
           WHERE referencia = p_pedido_id AND tipo = 'venta' LOOP
    UPDATE public.kd_insumos SET stock = stock - m.cantidad, updated_at = now()
    WHERE id = m.insumo_id AND controla_stock;
    INSERT INTO public.kd_movimientos (insumo_id, tipo, cantidad, costo_unitario, referencia, nota)
    VALUES (m.insumo_id, 'cancelacion', -m.cantidad, m.costo_unitario, p_pedido_id, 'Pedido cancelado');
  END LOOP;

  -- Regresa los panes que descontó el trigger de pedido_items
  EXECUTE format(
    'UPDATE public.productos pr SET stock_actual = pr.stock_actual + it.cantidad
       FROM public.pedido_items it
      WHERE it.pedido_id::text = %L AND it.producto_id IS NOT NULL AND pr.id = it.producto_id', p_pedido_id);
  EXECUTE format('DELETE FROM public.pedido_items WHERE pedido_id::text = %L', p_pedido_id);
  DELETE FROM public.kd_ventas_detalle WHERE pedido_id = p_pedido_id;
  EXECUTE format('DELETE FROM public.pedidos WHERE id::text = %L', p_pedido_id);
END; $$;

-- Registra una producción del batch: descuenta lo crudo y suma el preparado
CREATE OR REPLACE FUNCTION public.kd_registrar_produccion(p_preparado uuid, p_tandas numeric, p_nota text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_prep  public.kd_insumos%ROWTYPE;
  v_costo numeric := 0;
  v_cant  numeric;
  v_prod  uuid;
  r       record;
BEGIN
  SELECT * INTO v_prep FROM public.kd_insumos WHERE id = p_preparado AND es_preparado;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ese insumo no es un preparado'; END IF;
  IF p_tandas IS NULL OR p_tandas <= 0 THEN RAISE EXCEPTION 'Las tandas deben ser más de 0'; END IF;

  v_cant := v_prep.rinde * p_tandas;
  INSERT INTO public.kd_producciones (preparado_id, tandas, cantidad_producida, costo_total, nota)
  VALUES (p_preparado, p_tandas, v_cant, 0, p_nota) RETURNING id INTO v_prod;

  FOR r IN
    SELECT i.id, i.costo_unitario, i.controla_stock, pr.cantidad
    FROM public.kd_produccion_recetas pr JOIN public.kd_insumos i ON i.id = pr.insumo_id
    WHERE pr.preparado_id = p_preparado
  LOOP
    v_costo := v_costo + r.cantidad * p_tandas * r.costo_unitario;
    IF r.controla_stock THEN
      UPDATE public.kd_insumos SET stock = stock - r.cantidad * p_tandas, updated_at = now() WHERE id = r.id;
    END IF;
    INSERT INTO public.kd_movimientos (insumo_id, tipo, cantidad, costo_unitario, referencia)
    VALUES (r.id, 'produccion_salida', -(r.cantidad * p_tandas), r.costo_unitario, v_prod::text);
  END LOOP;

  UPDATE public.kd_insumos
     SET stock = stock + v_cant,
         costo_unitario = CASE WHEN v_cant > 0 THEN v_costo / v_cant ELSE costo_unitario END,
         updated_at = now()
   WHERE id = p_preparado;
  INSERT INTO public.kd_movimientos (insumo_id, tipo, cantidad, costo_unitario, referencia)
  VALUES (p_preparado, 'produccion_entrada', v_cant, CASE WHEN v_cant > 0 THEN v_costo / v_cant ELSE 0 END, v_prod::text);
  UPDATE public.kd_producciones SET costo_total = round(v_costo, 2) WHERE id = v_prod;

  RETURN jsonb_build_object('produccion_id', v_prod, 'cantidad', v_cant, 'costo_total', round(v_costo, 2));
END; $$;

-- Igual que kd_recalcular_preparados, pero solo para preparados sin existencia:
-- los que ya tienen existencia conservan el costo con el que se produjeron.
CREATE OR REPLACE FUNCTION public.kd_recalcular_preparados_teoricos()
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  FOR n IN 1..4 LOOP
    UPDATE public.kd_insumos p
    SET costo_unitario = sub.costo / NULLIF(p.rinde, 0), updated_at = now()
    FROM (
      SELECT r.preparado_id, SUM(r.cantidad * i.costo_unitario) AS costo
      FROM public.kd_produccion_recetas r JOIN public.kd_insumos i ON i.id = r.insumo_id
      GROUP BY r.preparado_id
    ) sub
    WHERE p.id = sub.preparado_id AND p.es_preparado AND p.rinde > 0 AND p.stock <= 0;
  END LOOP;
END; $$;

-- Conteo físico: pones lo que hay y registra la diferencia como ajuste
CREATE OR REPLACE FUNCTION public.kd_registrar_conteo(p jsonb)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  l jsonb;
  v_actual numeric;
  v_costo numeric;
  v_dif numeric;
  v_n integer := 0;
BEGIN
  FOR l IN SELECT * FROM jsonb_array_elements(p->'lineas') LOOP
    SELECT stock, costo_unitario INTO v_actual, v_costo FROM public.kd_insumos WHERE id = (l->>'insumo_id')::uuid;
    IF NOT FOUND THEN CONTINUE; END IF;
    v_dif := (l->>'conteo')::numeric - v_actual;
    IF v_dif = 0 THEN CONTINUE; END IF;
    UPDATE public.kd_insumos SET stock = (l->>'conteo')::numeric, updated_at = now() WHERE id = (l->>'insumo_id')::uuid;
    INSERT INTO public.kd_movimientos (insumo_id, tipo, cantidad, costo_unitario, nota)
    VALUES ((l->>'insumo_id')::uuid, 'ajuste', v_dif, v_costo, NULLIF(p->>'nota',''));
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END; $$;

-- Registra una compra: suma existencia y actualiza el costo con el precio real
CREATE OR REPLACE FUNCTION public.kd_registrar_compra(p jsonb)
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  v_id    uuid;
  v_total numeric := 0;
  l       jsonb;
  v_cant  numeric;
  v_monto numeric;
BEGIN
  IF jsonb_typeof(p->'lineas') <> 'array' OR jsonb_array_length(p->'lineas') = 0 THEN
    RAISE EXCEPTION 'La compra no tiene productos';
  END IF;
  INSERT INTO public.kd_compras (proveedor, pagado_con, nota, fecha)
  VALUES (NULLIF(p->>'proveedor',''), COALESCE(p->>'pagado_con','efectivo'), NULLIF(p->>'nota',''),
          COALESCE(NULLIF(p->>'fecha','')::date, public.kd_hoy()))
  RETURNING id INTO v_id;

  FOR l IN SELECT * FROM jsonb_array_elements(p->'lineas') LOOP
    v_cant  := (l->>'cantidad')::numeric;
    v_monto := COALESCE((l->>'monto')::numeric, 0);
    IF v_cant IS NULL OR v_cant <= 0 THEN CONTINUE; END IF;
    v_total := v_total + v_monto;
    UPDATE public.kd_insumos
       SET stock = stock + v_cant,
           costo_unitario = CASE WHEN v_monto > 0 THEN v_monto / v_cant ELSE costo_unitario END,
           costo_confirmado = costo_confirmado OR v_monto > 0,
           updated_at = now()
     WHERE id = (l->>'insumo_id')::uuid;
    INSERT INTO public.kd_movimientos (insumo_id, tipo, cantidad, costo_unitario, referencia)
    VALUES ((l->>'insumo_id')::uuid, 'compra', v_cant, CASE WHEN v_monto > 0 THEN v_monto / v_cant ELSE 0 END, v_id::text);
  END LOOP;

  UPDATE public.kd_compras SET total = v_total WHERE id = v_id;
  PERFORM public.kd_recalcular_preparados_teoricos();
  RETURN v_id;
END; $$;

GRANT EXECUTE ON FUNCTION
  public.kd_hoy(),
  public.kd_costo_receta(text, text),
  public.kd_recalcular_preparados(),
  public.kd_recalcular_preparados_teoricos(),
  public.kd_registrar_pedido(jsonb),
  public.kd_cancelar_pedido(text),
  public.kd_registrar_produccion(uuid, numeric, text),
  public.kd_registrar_compra(jsonb),
  public.kd_registrar_conteo(jsonb)
TO authenticated;
