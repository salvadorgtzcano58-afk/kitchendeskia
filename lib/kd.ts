// Utilidades compartidas de los módulos nuevos: Caja, Metas, Insumos, Recetas y Cortes.
import { createBrowserClient } from '@supabase/ssr'

export const supabase = createBrowserClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)

export const TZ = 'America/Mexico_City'

// ── Tipos ────────────────────────────────────────────────────────────────
export type TipoProducto = 'ramen' | 'pan' | 'paquete'
export type Servicio = 'mesa' | 'delivery'
export type CanalKD = 'local' | 'uber_eats' | 'rappi' | 'didi_food'
export type MetodoPagoKD = 'efectivo' | 'terminal' | 'transferencia' | 'tarjeta'

export type ProductoKD = {
  clave: string; nombre: string; tipo: TipoProducto
  precio_local: number; precio_app: number; piezas_pan: number; orden: number; activo: boolean
}
export type Insumo = {
  id: string; clave: string; nombre: string
  categoria: 'Frescos' | 'Abarrotes' | 'Preparados' | 'Pan' | 'Empaque'
  unidad: 'g' | 'ml' | 'pza' | 'porción'
  stock: number; minimo: number; costo_unitario: number; costo_confirmado: boolean
  es_preparado: boolean; rinde: number | null; controla_stock: boolean; activo: boolean
}
export type Receta = { id: string; producto_clave: string; servicio: Servicio; insumo_id: string; cantidad: number }
export type RecetaProduccion = { id: string; preparado_id: string; insumo_id: string; cantidad: number }
export type Promo = {
  id: number; nombre: string; descripcion: string | null; dias: number[]
  ramen_cantidad: number; panes_cantidad: number; tipo_precio: 'fijo' | 'ramen_mas'
  precio: number; orden: number; activo: boolean
}
export type VentaDetalle = {
  id: string; pedido_id: string; created_at: string; fecha: string
  canal: CanalKD; servicio: Servicio; metodo_pago: MetodoPagoKD | null
  producto_clave: string; nombre: string; cantidad: number
  precio_lista: number; precio_cobrado: number; costo: number
  picante: string | null; notas: string | null; promo: string | null; sabores: string[] | null
  capturada_despues?: boolean
}
export type MetaDia = { dia_semana: number; abierto: boolean; meta_ramen: number; meta_venta: number }
export type Config = Record<string, number>
export type ConfigFila = { clave: string; valor: number; etiqueta: string; nota: string | null }
export type Gasto = { id: string; fecha: string; concepto: string; monto: number; pagado_con: 'efectivo' | 'otro' }
export type Corte = {
  id: string; fecha: string; fondo_caja: number; efectivo_contado: number; efectivo_esperado: number
  diferencia: number; venta_total: number; venta_efectivo: number; venta_terminal: number
  venta_transferencia: number; venta_apps: number; comisiones: number; costo_insumos: number
  gastos_dia: number; utilidad: number; pedidos: number; ramen: number; panes: number
  meta_ramen: number; meta_venta: number; notas: string | null
}

// ── Catálogos de la caja ─────────────────────────────────────────────────
export const CANALES: { id: CanalKD; label: string; color: string }[] = [
  { id: 'local',     label: 'Local',     color: '#ffb84d' },
  { id: 'uber_eats', label: 'Uber Eats', color: '#06C167' },
  { id: 'rappi',     label: 'Rappi',     color: '#ff441f' },
  { id: 'didi_food', label: 'DiDi Food', color: '#ff6b00' },
]
export const CANAL_LABEL: Record<string, string> = {
  local: 'Local', uber_eats: 'Uber Eats', rappi: 'Rappi', didi_food: 'DiDi Food', whatsapp: 'WhatsApp', tianguis: 'Tianguis',
}
export const PAGO_LABEL: Record<string, string> = {
  efectivo: 'Efectivo', terminal: 'Terminal (Clip)', transferencia: 'Transferencia', tarjeta: 'Pagado en la app',
}
export const NIVELES_PICANTE = ['Ligero', 'Medio', 'Picante', 'Extra picante'] as const
export const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']
export const DIAS_CORTO = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']

export const esApp = (c: string) => c === 'uber_eats' || c === 'rappi' || c === 'didi_food'

// ── Fechas en hora de Querétaro ──────────────────────────────────────────
export function hoyLocal(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}
export function diaSemana(fecha: string): number {
  const [y, m, d] = fecha.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}
export function sumarDias(fecha: string, n: number): string {
  const [y, m, d] = fecha.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + n))
  return dt.toISOString().slice(0, 10)
}
export function inicioMes(fecha: string): string { return fecha.slice(0, 8) + '01' }
export function finMes(fecha: string): string {
  const [y, m] = fecha.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
}
export function fechaLarga(fecha: string): string {
  const [y, m, d] = fecha.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
  return t.charAt(0).toUpperCase() + t.slice(1)
}
export function horaLocal(iso: string): string {
  return new Date(iso).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', timeZone: TZ })
}

// ── Formatos ─────────────────────────────────────────────────────────────
export function money(n: number, dec = 0): string {
  const v = Number.isFinite(n) ? n : 0
  return (v < 0 ? '-$' : '$') + Math.abs(v).toLocaleString('es-MX', { minimumFractionDigits: dec, maximumFractionDigits: dec })
}
export function pct(n: number): string {
  return Number.isFinite(n) ? `${(n * 100).toFixed(0)}%` : '—'
}
export function cantidad(n: number, unidad: string): string {
  const abs = Math.abs(n)
  if (unidad === 'g' && abs >= 1000) return `${+(n / 1000).toFixed(2)} kg`
  if (unidad === 'ml' && abs >= 1000) return `${+(n / 1000).toFixed(2)} L`
  const u = unidad === 'pza' ? (abs === 1 ? 'pza' : 'pzas') : unidad === 'porción' ? (abs === 1 ? 'porción' : 'porciones') : unidad
  return `${+n.toFixed(unidad === 'pza' || unidad === 'porción' ? 2 : 0)} ${u}`
}
export function costoUnidad(costo: number, unidad: string): string {
  if (unidad === 'g') return `${money(costo * 1000, 2)}/kg`
  if (unidad === 'ml') return `${money(costo * 1000, 2)}/L`
  return `${money(costo, 2)}/${unidad === 'pza' ? 'pza' : 'porción'}`
}

// ── Configuración ────────────────────────────────────────────────────────
export const CONFIG_DEFAULT: Config = {
  iva: 0.16, comision_terminal: 0.04176, comision_apps: 0.44,
  gastos_negocio_mes: 9900, gastos_personales_mes: 32078, margen_minimo_mes: 5000, fondo_caja: 500,
}
export async function cargarConfig(): Promise<Config> {
  const { data } = await supabase.from('kd_config').select('clave, valor')
  const cfg: Config = { ...CONFIG_DEFAULT }
  for (const r of data ?? []) cfg[r.clave] = Number(r.valor)
  return cfg
}

// Lo que realmente te queda de una venta: sin IVA, sin comisión y sin insumos.
export function netoVenta(precio: number, canal: string, metodo: string | null, cfg: Config): number {
  if (esApp(canal)) return precio * (1 - (cfg.comision_apps ?? 0))
  const sinIva = precio / (1 + (cfg.iva ?? 0))
  const comision = metodo === 'terminal' ? precio * (cfg.comision_terminal ?? 0) : 0
  return sinIva - comision
}

export type Resumen = {
  venta: number; costo: number; comisiones: number; iva: number; utilidad: number
  pedidos: number; ramen: number; panes: number
  porProducto: Record<string, { nombre: string; cantidad: number; venta: number }>
  porCanal: Record<string, number>
  porPago: Record<string, number>
}
export function resumir(filas: VentaDetalle[], productos: ProductoKD[], cfg: Config): Resumen {
  const tipo = new Map(productos.map(p => [p.clave, p]))
  const r: Resumen = { venta: 0, costo: 0, comisiones: 0, iva: 0, utilidad: 0, pedidos: 0, ramen: 0, panes: 0, porProducto: {}, porCanal: {}, porPago: {} }
  const pedidos = new Set<string>()
  for (const f of filas) {
    const precio = Number(f.precio_cobrado)
    pedidos.add(f.pedido_id)
    r.venta += precio
    r.costo += Number(f.costo)
    if (esApp(f.canal)) {
      r.comisiones += precio * (cfg.comision_apps ?? 0)
    } else {
      r.iva += precio - precio / (1 + (cfg.iva ?? 0))
      if (f.metodo_pago === 'terminal') r.comisiones += precio * (cfg.comision_terminal ?? 0)
    }
    const p = tipo.get(f.producto_clave)
    if (p?.tipo === 'ramen') r.ramen += f.cantidad
    else if (p) r.panes += f.cantidad * Math.max(p.piezas_pan, 1)
    const k = r.porProducto[f.producto_clave] ?? { nombre: p?.nombre ?? f.nombre, cantidad: 0, venta: 0 }
    k.cantidad += f.cantidad; k.venta += precio
    r.porProducto[f.producto_clave] = k
    r.porCanal[f.canal] = (r.porCanal[f.canal] ?? 0) + precio
    const pago = f.metodo_pago ?? 'efectivo'
    r.porPago[pago] = (r.porPago[pago] ?? 0) + precio
  }
  r.pedidos = pedidos.size
  r.utilidad = r.venta - r.iva - r.comisiones - r.costo
  return r
}

export function mensajeError(e: unknown): string {
  const m = (e as { message?: string })?.message ?? String(e)
  if (m.includes('kd_registrar_venta_pasada')) return 'Falta correr la migración 004 en Supabase para registrar ventas de días pasados. No se guardó nada.'
  if (m.includes('stock_no_negativo')) return 'Uno de los sabores de pan ya no tiene existencia. Revisa Inventario › Panes.'
  return m
}
