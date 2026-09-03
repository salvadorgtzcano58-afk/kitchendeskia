-- Migration: añadir columna numero_gato a pedidos y modificadores a pedido_items
-- Ejecutar en la base de datos de Supabase (psql, Supabase SQL editor o supabase CLI)

ALTER TABLE public.pedidos
  ADD COLUMN IF NOT EXISTS numero_gato integer;

ALTER TABLE public.pedido_items
  ADD COLUMN IF NOT EXISTS modificadores jsonb;

-- Opcional: indexar modificadores si se planea consultarlos por clave
-- CREATE INDEX IF NOT EXISTS idx_pedido_items_modificadores ON public.pedido_items USING gin (modificadores);
