'use client'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Pagina, Tarjeta, Btn, Chip, Modal, Barra, Aviso, inputStyle } from '@/components/kd/ui'
import {
  supabase, CANALES, NIVELES_PICANTE, PAGO_LABEL, CANAL_LABEL, DIAS, esApp, hoyLocal, diaSemana, horaLocal,
  money, cargarConfig, resumir, mensajeError, sumarDias, fechaLarga, CONFIG_DEFAULT,
  type CanalKD, type MetodoPagoKD, type ProductoKD, type Promo, type Servicio, type VentaDetalle, type MetaDia, type Config,
} from '@/lib/kd'

type PanSabor = { id: string; nombre: string; stock_actual: number }
type Linea = {
  key: string; clave: string; nombre: string; tipo: ProductoKD['tipo']
  cantidad: number; precio_lista: number; precio_cobrado: number
  picante?: string; notas?: string; sabores?: { producto_id: string; nombre: string }[]
  promo?: string; grupo?: string
}
type PedidoHoy = { pedido_id: string; hora: string; canal: string; metodo: string | null; total: number; texto: string; numero: number | null }

// En ventas de días pasados se puede guardar un pan aunque no recuerdes el sabor
const PAN_SIN_SABOR: PanSabor = { id: '', nombre: 'No recuerdo el sabor', stock_actual: Infinity }

const uid = () => Math.random().toString(36).slice(2, 10)

export default function CajaPage() {
  const [productos, setProductos] = useState<ProductoKD[]>([])
  const [promos, setPromos] = useState<Promo[]>([])
  const [panes, setPanes] = useState<PanSabor[]>([])
  const [cfg, setCfg] = useState<Config>(CONFIG_DEFAULT)
  const [metas, setMetas] = useState<MetaDia[]>([])
  const [ventasHoy, setVentasHoy] = useState<VentaDetalle[]>([])
  const [numeros, setNumeros] = useState<Record<string, number | null>>({})

  const [canal, setCanal] = useState<CanalKD>('local')
  const [servicio, setServicio] = useState<Servicio>('mesa')
  const [metodo, setMetodo] = useState<MetodoPagoKD>('efectivo')
  const [recibido, setRecibido] = useState('')
  const [notasPedido, setNotasPedido] = useState('')
  const [lineas, setLineas] = useState<Linea[]>([])

  const [selectorPan, setSelectorPan] = useState<ProductoKD | null>(null)
  const [promoAbierto, setPromoAbierto] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  const [exito, setExito] = useState<{ numero: number | null; total: number; cambio: number | null; canal: CanalKD } | null>(null)
  const [cancelando, setCancelando] = useState<PedidoHoy | null>(null)
  const [faltaPicante, setFaltaPicante] = useState(false)

  // Al agregar algo al pedido, se muestra completo para elegir picante y notas
  const columnaTicket = useRef<HTMLDivElement>(null)
  const ultimaLinea = lineas.length ? lineas[lineas.length - 1].key : null
  useEffect(() => {
    if (ultimaLinea) document.getElementById(`linea-${ultimaLinea}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [ultimaLinea])

  // Día que se está registrando: null = hoy
  const [fechaPasada, setFechaPasada] = useState<string | null>(null)
  const [descontar, setDescontar] = useState(false)
  const [tieneCorte, setTieneCorte] = useState(false)
  const hoy = hoyLocal()
  const pasada = fechaPasada !== null && fechaPasada < hoy
  const fecha = pasada ? fechaPasada : hoy
  const dia = diaSemana(fecha)

  // Al cambiar de día se vacía el pedido, para no guardarlo en el día equivocado
  const cambiarFecha = useCallback((f: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f)) return
    setFechaPasada(f < hoyLocal() ? f : null)
    setDescontar(false)
    setLineas([]); setRecibido(''); setNotasPedido(''); setError(''); setFaltaPicante(false)
  }, [])

  // Desde el corte de un día se llega con /caja?fecha=AAAA-MM-DD
  useEffect(() => {
    const f = new URLSearchParams(location.search).get('fecha')
    if (f) cambiarFecha(f)
  }, [cambiarFecha])

  const cargarPanes = useCallback(async () => {
    const { data } = await supabase.from('productos').select('id, nombre, categoria, stock_actual').eq('activo', true).order('nombre')
    setPanes((data ?? []).filter(p =>
      String(p.categoria ?? '').toLowerCase().includes('pan') &&
      !p.nombre.toLowerCase().includes('amigos') && !p.nombre.toLowerCase().includes('familiar')
    ).map(p => ({ id: p.id, nombre: p.nombre, stock_actual: Number(p.stock_actual) })))
  }, [])

  const cargarVentas = useCallback(async () => {
    const { data } = await supabase.from('kd_ventas_detalle').select('*').eq('fecha', fecha).order('created_at')
    const { data: corte } = await supabase.from('kd_cortes').select('id').eq('fecha', fecha).maybeSingle()
    setTieneCorte(!!corte)
    const filas = (data ?? []) as VentaDetalle[]
    setVentasHoy(filas)
    const ids = [...new Set(filas.map(f => f.pedido_id))]
    if (ids.length) {
      const { data: ps } = await supabase.from('pedidos').select('id, numero_orden').in('id', ids)
      const m: Record<string, number | null> = {}
      for (const p of (ps ?? []) as { id: string; numero_orden?: number | null }[]) m[String(p.id)] = p.numero_orden ?? null
      setNumeros(m)
    }
  }, [fecha])

  useEffect(() => {
    supabase.from('kd_productos').select('*').eq('activo', true).order('orden').then(({ data }) => setProductos((data ?? []) as ProductoKD[]))
    supabase.from('kd_promos').select('*').eq('activo', true).order('orden').then(({ data }) => setPromos((data ?? []) as Promo[]))
    supabase.from('kd_metas_dia').select('*').then(({ data }) => setMetas((data ?? []) as MetaDia[]))
    cargarConfig().then(setCfg)
    cargarPanes()
  }, [cargarPanes])

  useEffect(() => { cargarVentas() }, [cargarVentas])

  const precioDe = useCallback((p: ProductoKD, c: CanalKD) => Number(esApp(c) ? p.precio_app : p.precio_local), [])

  // Cambiar de canal recalcula los precios; las promos son solo del local
  const cambiarCanal = (c: CanalKD) => {
    setCanal(c)
    if (esApp(c)) { setServicio('delivery'); setMetodo('tarjeta') }
    else { setServicio('mesa'); setMetodo('efectivo') }
    setLineas(prev => prev.filter(l => !(esApp(c) && l.promo)).map(l => {
      if (l.promo) return l
      const p = productos.find(x => x.clave === l.clave)
      if (!p) return l
      const unit = precioDe(p, c)
      return { ...l, precio_lista: unit, precio_cobrado: unit * l.cantidad }
    }))
  }

  // Panes que ya están en el pedido, para no vender más de los que hay
  const usadosPorSabor = useMemo(() => {
    const m: Record<string, number> = {}
    for (const l of lineas) for (const s of l.sabores ?? []) m[s.producto_id] = (m[s.producto_id] ?? 0) + 1
    return m
  }, [lineas])

  const agregarRamen = (p: ProductoKD) => {
    const unit = precioDe(p, canal)
    setLineas(prev => [...prev, { key: uid(), clave: p.clave, nombre: p.nombre, tipo: p.tipo, cantidad: 1, precio_lista: unit, precio_cobrado: unit }])
  }

  const agregarPan = (p: ProductoKD, sabores: PanSabor[]) => {
    const unit = precioDe(p, canal)
    const cant = p.tipo === 'pan' ? sabores.length : 1
    setLineas(prev => [...prev, {
      key: uid(), clave: p.clave, nombre: p.nombre, tipo: p.tipo, cantidad: cant,
      precio_lista: unit, precio_cobrado: unit * cant,
      sabores: sabores.map(s => ({ producto_id: s.id, nombre: s.nombre })),
    }])
  }

  const quitarLinea = (l: Linea) => setLineas(prev => prev.filter(x => l.grupo ? x.grupo !== l.grupo : x.key !== l.key))
  const editarLinea = (key: string, cambios: Partial<Linea>) => {
    setLineas(prev => prev.map(l => l.key === key ? { ...l, ...cambios } : l))
    if (cambios.picante) setError('')
  }

  const total = lineas.reduce((a, l) => a + l.precio_cobrado, 0)
  const valorMenu = lineas.reduce((a, l) => a + l.precio_lista * l.cantidad, 0)
  const recibidoNum = parseFloat(recibido)
  const cambio = metodo === 'efectivo' && !isNaN(recibidoNum) ? recibidoNum - total : null

  const cobrar = async () => {
    setError('')
    if (lineas.length === 0) return
    if (!pasada && lineas.some(l => l.tipo === 'ramen' && !l.picante)) { setFaltaPicante(true); setError('Elige el nivel de picante de cada ramen.'); return }
    if (!pasada && metodo === 'efectivo' && recibido && cambio !== null && cambio < 0) { setError('El efectivo recibido no alcanza para el total.'); return }
    setGuardando(true)
    const payload = {
      canal, servicio, metodo_pago: metodo, notas: notasPedido,
      ...(pasada ? { fecha, descontar_inventario: descontar } : {}),
      lineas: lineas.map(l => ({
        clave: l.clave, nombre: l.nombre, cantidad: l.cantidad, precio_lista: l.precio_lista,
        precio_cobrado: Math.round(l.precio_cobrado * 100) / 100,
        picante: l.picante ?? '', notas: l.notas ?? '', promo: l.promo ?? '', sabores: l.sabores ?? [],
      })),
    }
    const { data, error: err } = await supabase.rpc(pasada ? 'kd_registrar_venta_pasada' : 'kd_registrar_pedido', { p: payload })
    setGuardando(false)
    if (err) { setError(mensajeError(err)); return }
    const r = data as { numero_orden: number | null; total: number }
    setExito({ numero: r?.numero_orden ?? null, total, cambio: pasada ? null : cambio, canal })
    setLineas([]); setRecibido(''); setNotasPedido(''); setFaltaPicante(false)
    cambiarCanal('local')
    cargarVentas(); cargarPanes()
  }

  const confirmarCancelacion = async () => {
    if (!cancelando) return
    const { error: err } = await supabase.rpc('kd_cancelar_pedido', { p_pedido_id: cancelando.pedido_id })
    if (err) setError(mensajeError(err))
    setCancelando(null)
    cargarVentas(); cargarPanes()
  }

  // ── Resumen del día ──
  const ventasDia = useMemo(() => ventasHoy.filter(v => v.fecha === fecha), [ventasHoy, fecha])
  const resumen = useMemo(() => resumir(ventasDia, productos, cfg), [ventasDia, productos, cfg])
  const metaHoy = metas.find(m => m.dia_semana === dia)
  const pedidosHoy: PedidoHoy[] = useMemo(() => {
    const m = new Map<string, PedidoHoy>()
    for (const f of ventasDia) {
      const p = m.get(f.pedido_id) ?? { pedido_id: f.pedido_id, hora: f.capturada_despues ? '—' : horaLocal(f.created_at), canal: f.canal, metodo: f.metodo_pago, total: 0, texto: '', numero: numeros[f.pedido_id] ?? null }
      p.total += Number(f.precio_cobrado)
      const extra = f.picante ? ` (${f.picante})` : f.sabores?.length ? ` (${f.sabores.join(', ')})` : ''
      p.texto += (p.texto ? ' · ' : '') + `${f.cantidad > 1 ? f.cantidad + '× ' : ''}${f.nombre}${extra}`
      m.set(f.pedido_id, p)
    }
    return [...m.values()].reverse()
  }, [ventasDia, numeros])

  const ramenes = productos.filter(p => p.tipo === 'ramen')
  const productosPan = productos.filter(p => p.tipo !== 'ramen')
  // Sin descontar inventario, la existencia de hoy no limita lo que se vendió otro día
  const panesCaja = !pasada ? panes : [PAN_SIN_SABOR, ...(descontar ? panes : panes.map(p => ({ ...p, stock_actual: Infinity })))]
  const promosHoy = promos.filter(p => p.dias.includes(dia))

  return (
    <Pagina
      titulo="Caja del local"
      subtitulo={`${DIAS[dia]} · ${metaHoy?.abierto === false ? `${pasada ? 'ese día' : 'hoy'} no abre el local` : `meta: ${metaHoy?.meta_ramen ?? '—'} ramen y ${money(metaHoy?.meta_venta ?? 0)}`}`}
      acciones={
        <>
          <label style={{ fontSize: 11, color: 'var(--text3)', display: 'flex', alignItems: 'center', gap: 6 }}>
            Día de la venta
            <input type="date" value={fecha} max={hoy} onChange={e => cambiarFecha(e.target.value)}
              style={{ ...inputStyle, border: pasada ? '1px solid var(--orange)' : '1px solid var(--border)' }} />
          </label>
          <Btn tipo="suave" onClick={() => location.assign('/cortes')}>Cerrar el día →</Btn>
        </>
      }
    >
      {pasada && (
        <div style={{ marginBottom: 16, padding: '12px 14px', borderRadius: 10, background: 'var(--surface2)', border: '1px solid var(--orange)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--orange)' }}>Registrando ventas del {fechaLarga(fecha).toLowerCase()}</div>
            <div style={{ display: 'flex', gap: 6 }}>
              <Btn onClick={() => cambiarFecha(sumarDias(fecha, -1))}>← Día anterior</Btn>
              <Btn onClick={() => cambiarFecha(sumarDias(fecha, 1))}>Día siguiente →</Btn>
              <Btn tipo="primario" onClick={() => cambiarFecha(hoy)}>Volver a hoy</Btn>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginTop: 10, fontSize: 12, color: 'var(--text2)' }}>
            ¿Descontar del inventario?
            <Chip activo={!descontar} onClick={() => setDescontar(false)}>No</Chip>
            <Chip activo={descontar} onClick={() => setDescontar(true)}>Sí</Chip>
            <span style={{ fontSize: 11, color: 'var(--text3)' }}>Deja «No» si contaste tu inventario después de ese día: el conteo ya incluye lo que se vendió.</span>
          </div>
          {tieneCorte && <div style={{ fontSize: 12, color: 'var(--orange)', marginTop: 10 }}>Este día ya tiene corte guardado. Al terminar, ábrelo en Corte del día y toca «Actualizar corte».</div>}
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 380px', gap: 16, alignItems: 'start' }}>
        {/* Columna izquierda: productos */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <Tarjeta titulo="Canal">
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              {CANALES.map(c => <Chip key={c.id} activo={canal === c.id} color={c.color} onClick={() => cambiarCanal(c.id)}>{c.label}</Chip>)}
              {canal === 'local' && (
                <>
                  <span style={{ width: 1, height: 18, background: 'var(--border)', margin: '0 6px' }} />
                  <Chip activo={servicio === 'mesa'} onClick={() => setServicio('mesa')}>Comer aquí</Chip>
                  <Chip activo={servicio === 'delivery'} onClick={() => setServicio('delivery')}>Para llevar</Chip>
                </>
              )}
            </div>
            {esApp(canal) && <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 8 }}>Precios de app y porción de delivery con empaque.</div>}
          </Tarjeta>

          <Tarjeta titulo="Ramen">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 10 }}>
              {ramenes.map(p => (
                <button key={p.clave} onClick={() => agregarRamen(p)}
                  style={{ textAlign: 'left', padding: '16px 14px', borderRadius: 10, background: 'var(--surface2)', border: '1px solid var(--border)', color: 'var(--text)', cursor: 'pointer' }}>
                  <div style={{ fontSize: 14, fontWeight: 700 }}>{p.nombre}</div>
                  <div style={{ fontSize: 18, fontWeight: 700, color: 'var(--accent)', marginTop: 8 }}>{money(precioDe(p, canal))}</div>
                </button>
              ))}
            </div>
          </Tarjeta>

          <Tarjeta titulo="Pan al vapor">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 10 }}>
              {productosPan.map(p => (
                <button key={p.clave} onClick={() => setSelectorPan(p)}
                  style={{ textAlign: 'left', padding: '14px', borderRadius: 10, background: 'var(--surface2)', border: '1px solid var(--border)', color: 'var(--text)', cursor: 'pointer' }}>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{p.nombre}</div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--accent)', marginTop: 6 }}>{money(precioDe(p, canal))}</div>
                </button>
              ))}
            </div>
          </Tarjeta>

          <Tarjeta titulo="Promociones" derecha={esApp(canal) ? <span style={{ fontSize: 11, color: 'var(--text3)' }}>Solo en el local</span> : null}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <Btn tipo="suave" disabled={esApp(canal)} onClick={() => setPromoAbierto(true)}>🎁 Aplicar promo</Btn>
              <span style={{ fontSize: 12, color: 'var(--text3)' }}>
                {promosHoy.length ? `${pasada ? 'Ese día tocaba' : 'Hoy toca'}: ${promosHoy.map(p => p.nombre).join(' · ')}` : `${pasada ? 'Ese día no había' : 'Hoy no hay'} promo del día.`} Se aplica solo si el cliente la pide.
              </span>
            </div>
          </Tarjeta>

          {/* Hoy */}
          <Tarjeta titulo={`${pasada ? fechaLarga(fecha) : 'Hoy'} · ${pedidosHoy.length} pedido${pedidosHoy.length === 1 ? '' : 's'}`}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 14, marginBottom: 14 }}>
              <div>
                <div style={{ fontSize: 11, color: 'var(--text3)' }}>Ramen</div>
                <div style={{ fontSize: 20, fontWeight: 700 }}>{resumen.ramen}<span style={{ fontSize: 12, color: 'var(--text3)' }}> / {metaHoy?.meta_ramen ?? 0}</span></div>
                <Barra valor={resumen.ramen} meta={metaHoy?.meta_ramen ?? 0} />
              </div>
              <div>
                <div style={{ fontSize: 11, color: 'var(--text3)' }}>Venta</div>
                <div style={{ fontSize: 20, fontWeight: 700 }}>{money(resumen.venta)}<span style={{ fontSize: 12, color: 'var(--text3)' }}> / {money(metaHoy?.meta_venta ?? 0)}</span></div>
                <Barra valor={resumen.venta} meta={metaHoy?.meta_venta ?? 0} />
              </div>
              <div>
                <div style={{ fontSize: 11, color: 'var(--text3)' }}>Te queda (sin insumos, IVA ni comisiones)</div>
                <div style={{ fontSize: 20, fontWeight: 700, color: 'var(--green)' }}>{money(resumen.utilidad)}</div>
              </div>
            </div>
            {pedidosHoy.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text3)', textAlign: 'center', padding: '12px 0' }}>{pasada ? 'Todavía no hay pedidos registrados ese día.' : 'Todavía no hay pedidos hoy.'}</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {pedidosHoy.map(p => (
                  <div key={p.pedido_id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', background: 'var(--surface2)', borderRadius: 8 }}>
                    <span style={{ fontSize: 10, color: 'var(--text3)', fontFamily: 'monospace', minWidth: 40 }}>{p.hora}</span>
                    <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--accent)', minWidth: 30 }}>{p.numero != null ? `#${p.numero}` : ''}</span>
                    <span style={{ fontSize: 10, color: 'var(--text2)', minWidth: 62 }}>{CANAL_LABEL[p.canal] ?? p.canal}</span>
                    <span style={{ fontSize: 12, flex: 1 }}>{p.texto}</span>
                    <span style={{ fontSize: 11, color: 'var(--text3)' }}>{PAGO_LABEL[p.metodo ?? 'efectivo']}</span>
                    <span style={{ fontSize: 13, fontWeight: 600, minWidth: 56, textAlign: 'right' }}>{money(p.total)}</span>
                    <button title="Cancelar pedido" onClick={() => setCancelando(p)} style={{ background: 'none', border: 'none', color: 'var(--text3)', cursor: 'pointer' }}>✕</button>
                  </div>
                ))}
              </div>
            )}
          </Tarjeta>
        </div>

        {/* Columna derecha: ticket */}
        <div ref={columnaTicket} style={{ position: 'sticky', top: 0, maxHeight: 'calc(100vh - 110px)', overflowY: 'auto', borderRadius: 10 }}>
          <Tarjeta titulo="Pedido" derecha={lineas.length > 0 ? <button onClick={() => setLineas([])} style={{ background: 'none', border: 'none', color: 'var(--text3)', fontSize: 11, cursor: 'pointer' }}>Vaciar</button> : null}>
            {lineas.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text3)', textAlign: 'center', padding: '24px 0' }}>Toca un ramen o un pan para empezar.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {lineas.map((l, i) => {
                  const primeroDelGrupo = l.grupo && lineas.findIndex(x => x.grupo === l.grupo) === i
                  return (
                    <div key={l.key} id={`linea-${l.key}`}>
                      {primeroDelGrupo && <div style={{ fontSize: 10, color: 'var(--accent)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 4 }}>🎁 {l.promo}</div>}
                      <div style={{ background: 'var(--surface2)', borderRadius: 8, padding: 10, borderLeft: l.grupo ? '2px solid var(--accent)' : '2px solid transparent' }}>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                          <div style={{ flex: 1 }}>
                            <div style={{ fontSize: 13, fontWeight: 600 }}>{l.tipo === 'pan' && l.cantidad > 1 ? `${l.cantidad}× ` : ''}{l.nombre}</div>
                            {l.sabores && <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 2 }}>{l.sabores.map(s => s.nombre).join(', ')}</div>}
                          </div>
                          <div style={{ textAlign: 'right' }}>
                            <div style={{ fontSize: 13, fontWeight: 600 }}>{money(l.precio_cobrado, l.precio_cobrado % 1 ? 2 : 0)}</div>
                            {l.precio_cobrado < l.precio_lista * l.cantidad - 0.01 && <div style={{ fontSize: 10, color: 'var(--text3)', textDecoration: 'line-through' }}>{money(l.precio_lista * l.cantidad)}</div>}
                          </div>
                          {(!l.grupo || primeroDelGrupo) && (
                            <button title={l.grupo ? 'Quitar la promo completa' : 'Quitar'} onClick={() => quitarLinea(l)} style={{ background: 'none', border: 'none', color: 'var(--text3)', cursor: 'pointer' }}>✕</button>
                          )}
                        </div>
                        {l.tipo === 'ramen' && (
                          <div style={{ display: 'flex', gap: 4, marginTop: 8, flexWrap: 'wrap' }}>
                            {NIVELES_PICANTE.map(n => (
                              <Chip key={n} activo={l.picante === n} onClick={() => editarLinea(l.key, { picante: n })}
                                color={faltaPicante && !l.picante ? 'var(--red)' : undefined}>{n}</Chip>
                            ))}
                          </div>
                        )}
                        {faltaPicante && l.tipo === 'ramen' && !l.picante && <div style={{ fontSize: 10, color: 'var(--red)', marginTop: 4 }}>Falta el picante</div>}
                        <input value={l.notas ?? ''} onChange={e => editarLinea(l.key, { notas: e.target.value })}
                          placeholder={l.tipo === 'ramen' ? 'Notas (ej. sin cebolla)' : 'Notas (ej. con lechera)'}
                          style={{ ...inputStyle, width: '100%', marginTop: 8, padding: '5px 8px', fontSize: 11 }} />
                      </div>
                    </div>
                  )
                })}
              </div>
            )}

            <div style={{ marginTop: 14, padding: '10px 12px', background: 'var(--surface2)', borderRadius: 8 }}>
              {valorMenu > total + 0.01 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text3)', marginBottom: 4 }}>
                  <span>Ahorro del cliente</span><span>{money(valorMenu - total)}</span>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 12, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: 1 }}>Total</span>
                <span style={{ fontSize: 24, fontWeight: 800, color: 'var(--accent)' }}>{money(total)}</span>
              </div>
            </div>

            <div style={{ marginTop: 14 }}>
              <div style={{ fontSize: 10, color: 'var(--text3)', marginBottom: 6, textTransform: 'uppercase', letterSpacing: 1 }}>Pago</div>
              {esApp(canal) ? (
                <div style={{ fontSize: 12, color: 'var(--text2)' }}>Pagado en la app</div>
              ) : (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {(['efectivo', 'terminal', 'transferencia'] as MetodoPagoKD[]).map(m => (
                    <Chip key={m} activo={metodo === m} onClick={() => setMetodo(m)}>{PAGO_LABEL[m]}</Chip>
                  ))}
                </div>
              )}
              {metodo === 'efectivo' && !esApp(canal) && !pasada && (
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 10 }}>
                  <input value={recibido} onChange={e => setRecibido(e.target.value)} placeholder="Recibido $" type="number" inputMode="decimal"
                    style={{ ...inputStyle, width: 120 }} />
                  {cambio !== null && <span style={{ fontSize: 13, fontWeight: 700, color: cambio < 0 ? 'var(--red)' : 'var(--green)' }}>{cambio < 0 ? `Faltan ${money(-cambio)}` : `Cambio: ${money(cambio)}`}</span>}
                </div>
              )}
              <input value={notasPedido} onChange={e => setNotasPedido(e.target.value)} placeholder="Nota del pedido (opcional)"
                style={{ ...inputStyle, width: '100%', marginTop: 10 }} />
            </div>

            {error && <div style={{ marginTop: 10 }}><Aviso tipo="error">{error}</Aviso></div>}

            <Btn tipo="primario" disabled={guardando || lineas.length === 0} onClick={cobrar}
              style={{ width: '100%', marginTop: 14, padding: '14px', fontSize: 15, position: 'sticky', bottom: 0, boxShadow: '0 -10px 16px var(--surface)' }}>
              {guardando ? 'Guardando…' : pasada ? `Guardar ${money(total)} · ${DIAS[dia].toLowerCase()} ${Number(fecha.slice(8))}` : `Cobrar ${money(total)}`}
            </Btn>
          </Tarjeta>
        </div>
      </div>

      {selectorPan && (
        <SelectorSabores
          titulo={selectorPan.nombre}
          piezas={selectorPan.tipo === 'pan' ? null : selectorPan.piezas_pan}
          panes={panesCaja} usados={usadosPorSabor}
          onCerrar={() => setSelectorPan(null)}
          onListo={s => { agregarPan(selectorPan, s); setSelectorPan(null) }}
        />
      )}

      {promoAbierto && (
        <ConfiguradorPromo
          promos={promos} dia={dia} ramenes={ramenes} productos={productos} panes={panesCaja} usados={usadosPorSabor} pasada={pasada}
          onCerrar={() => setPromoAbierto(false)}
          onAgregar={nuevas => { setLineas(prev => [...prev, ...nuevas]); setPromoAbierto(false) }}
        />
      )}

      {exito && (
        <Modal titulo="Pedido registrado" onCerrar={() => setExito(null)} ancho={380}>
          <div style={{ textAlign: 'center', padding: '8px 0 4px' }}>
            {exito.numero != null && exito.canal === 'local' && (
              <>
                <div style={{ fontSize: 12, color: 'var(--text3)' }}>Orden</div>
                <div style={{ fontSize: 64, fontWeight: 800, color: 'var(--accent)', lineHeight: 1 }}>#{exito.numero}</div>
              </>
            )}
            <div style={{ fontSize: 18, fontWeight: 700, marginTop: 12 }}>{money(exito.total)}</div>
            {exito.cambio != null && exito.cambio > 0 && <div style={{ fontSize: 16, color: 'var(--green)', marginTop: 6 }}>Cambio: {money(exito.cambio)}</div>}
            <Btn tipo="primario" onClick={() => setExito(null)} style={{ width: '100%', marginTop: 18, padding: 12 }}>Siguiente pedido</Btn>
          </div>
        </Modal>
      )}

      {cancelando && (
        <Modal titulo="¿Cancelar este pedido?" onCerrar={() => setCancelando(null)} ancho={400}>
          <div style={{ fontSize: 13, color: 'var(--text2)', lineHeight: 1.5 }}>
            {cancelando.numero != null ? `#${cancelando.numero} · ` : ''}{cancelando.texto} · {money(cancelando.total)}
          </div>
          <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 8 }}>Se borra de las ventas. Si descontó inventario, regresan los insumos y los panes.</div>
          <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
            <Btn onClick={() => setCancelando(null)} style={{ flex: 1 }}>No</Btn>
            <Btn tipo="peligro" onClick={confirmarCancelacion} style={{ flex: 1 }}>Sí, cancelar</Btn>
          </div>
        </Modal>
      )}
    </Pagina>
  )
}

// ── Selector de sabores de pan ───────────────────────────────────────────
function SelectorSabores({ titulo, piezas, panes, usados, onCerrar, onListo }: {
  titulo: string; piezas: number | null; panes: PanSabor[]; usados: Record<string, number>
  onCerrar: () => void; onListo: (s: PanSabor[]) => void
}) {
  const [elegidos, setElegidos] = useState<PanSabor[]>([])
  const lleno = piezas != null && elegidos.length >= piezas
  const disponibles = (p: PanSabor) => p.stock_actual - (usados[p.id] ?? 0) - elegidos.filter(e => e.id === p.id).length
  return (
    <Modal titulo={piezas ? `${titulo}: elige ${piezas} sabores (${elegidos.length}/${piezas})` : `${titulo}: toca un sabor por cada pan`} onCerrar={onCerrar}>
      <SaboresGrid panes={panes} elegidos={elegidos} disponibles={disponibles} bloqueado={lleno}
        onElegir={p => setElegidos(prev => [...prev, p])}
        onQuitar={p => setElegidos(prev => { const i = prev.findIndex(x => x.id === p.id); return i < 0 ? prev : [...prev.slice(0, i), ...prev.slice(i + 1)] })} />
      <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
        <Btn onClick={onCerrar} style={{ flex: 1 }}>Cancelar</Btn>
        <Btn tipo="primario" style={{ flex: 1 }} disabled={piezas ? elegidos.length !== piezas : elegidos.length === 0} onClick={() => onListo(elegidos)}>
          Agregar{!piezas && elegidos.length > 0 ? ` ${elegidos.length} pan${elegidos.length > 1 ? 'es' : ''}` : ''}
        </Btn>
      </div>
    </Modal>
  )
}

function SaboresGrid({ panes, elegidos, disponibles, bloqueado, onElegir, onQuitar }: {
  panes: PanSabor[]; elegidos: PanSabor[]; disponibles: (p: PanSabor) => number; bloqueado: boolean
  onElegir: (p: PanSabor) => void; onQuitar: (p: PanSabor) => void
}) {
  if (panes.length === 0) return <Aviso>No encontré sabores de pan en Inventario › Panes.</Aviso>
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
      {panes.map(p => {
        const n = elegidos.filter(e => e.id === p.id).length
        const quedan = disponibles(p)
        return (
          <div key={p.id} style={{ display: 'flex', alignItems: 'stretch' }}>
            <button onClick={() => onElegir(p)} disabled={bloqueado || quedan <= 0}
              style={{
                padding: '7px 10px', borderRadius: n ? '6px 0 0 6px' : 6, fontSize: 12, cursor: bloqueado || quedan <= 0 ? 'not-allowed' : 'pointer',
                background: n ? 'rgba(200,241,53,0.15)' : 'var(--surface2)', color: n ? 'var(--accent)' : quedan <= 3 ? 'var(--red)' : 'var(--text2)',
                border: n ? '1px solid rgba(200,241,53,0.4)' : '1px solid var(--border)', opacity: quedan <= 0 && !n ? 0.35 : 1,
              }}>
              {p.nombre}{n ? <b> ×{n}</b> : null}
              <span style={{ fontSize: 9, color: 'var(--text3)', marginLeft: 4 }}>{quedan <= 0 ? 'agotado' : Number.isFinite(quedan) ? quedan : ''}</span>
            </button>
            {n > 0 && (
              <button onClick={() => onQuitar(p)} title="Quitar uno"
                style={{ padding: '0 7px', borderRadius: '0 6px 6px 0', background: 'rgba(200,241,53,0.15)', border: '1px solid rgba(200,241,53,0.4)', borderLeft: 'none', color: 'var(--accent)', cursor: 'pointer' }}>−</button>
            )}
          </div>
        )
      })}
    </div>
  )
}

// ── Configurador de promo ────────────────────────────────────────────────
function ConfiguradorPromo({ promos, dia, ramenes, productos, panes, usados, pasada, onCerrar, onAgregar }: {
  promos: Promo[]; dia: number; ramenes: ProductoKD[]; productos: ProductoKD[]; panes: PanSabor[]; usados: Record<string, number>; pasada: boolean
  onCerrar: () => void; onAgregar: (l: Linea[]) => void
}) {
  const [promo, setPromo] = useState<Promo | null>(null)
  const [slots, setSlots] = useState<{ clave: string | null; picante: string | null }[]>([])
  const [sabores, setSabores] = useState<PanSabor[]>([])

  const elegir = (p: Promo) => {
    setPromo(p)
    setSlots(Array.from({ length: p.ramen_cantidad }, () => ({ clave: null, picante: null })))
    setSabores([])
  }

  // El paquete de pan que corresponde según cuántos panes trae la promo
  const panProducto = useMemo(() => {
    if (!promo || promo.panes_cantidad === 0) return null
    return productos.find(p => p.tipo === 'paquete' && p.piezas_pan === promo.panes_cantidad) ?? productos.find(p => p.tipo === 'pan') ?? null
  }, [promo, productos])

  const ramenElegidos = slots.map(s => ramenes.find(r => r.clave === s.clave)).filter(Boolean) as ProductoKD[]
  const listaRamen = ramenElegidos.reduce((a, r) => a + Number(r.precio_local), 0)
  const listaPan = panProducto ? (panProducto.tipo === 'pan' ? Number(panProducto.precio_local) * (promo?.panes_cantidad ?? 0) : Number(panProducto.precio_local)) : 0
  const valorMenu = listaRamen + listaPan
  const cobra = !promo ? 0 : promo.tipo_precio === 'fijo' ? Number(promo.precio) : listaRamen + Number(promo.precio)
  const completo = !!promo && slots.every(s => s.clave && (s.picante || pasada)) && sabores.length === promo.panes_cantidad

  const agregar = () => {
    if (!promo || !completo) return
    const grupo = uid()
    const lineas: Linea[] = slots.map(s => {
      const r = ramenes.find(x => x.clave === s.clave)!
      return { key: uid(), clave: r.clave, nombre: r.nombre, tipo: 'ramen', cantidad: 1, precio_lista: Number(r.precio_local), precio_cobrado: Number(r.precio_local), picante: s.picante ?? undefined, promo: promo.nombre, grupo }
    })
    if (panProducto && promo.panes_cantidad > 0) {
      const esPieza = panProducto.tipo === 'pan'
      lineas.push({
        key: uid(), clave: panProducto.clave, nombre: panProducto.nombre, tipo: panProducto.tipo,
        cantidad: esPieza ? promo.panes_cantidad : 1, precio_lista: Number(panProducto.precio_local),
        precio_cobrado: promo.tipo_precio === 'fijo' ? listaPan : Number(promo.precio),
        sabores: sabores.map(s => ({ producto_id: s.id, nombre: s.nombre })), promo: promo.nombre, grupo,
      })
    }
    if (promo.tipo_precio === 'fijo') {
      // Reparte el precio del combo entre las líneas, en proporción a su precio de menú
      const base = lineas.reduce((a, l) => a + l.precio_cobrado, 0) || 1
      let resto = Number(promo.precio)
      lineas.forEach((l, i) => {
        if (i === lineas.length - 1) { l.precio_cobrado = Math.round(resto * 100) / 100; return }
        const v = Math.round(Number(promo.precio) * (l.precio_cobrado / base) * 100) / 100
        l.precio_cobrado = v; resto -= v
      })
    }
    onAgregar(lineas)
  }

  const disponibles = (p: PanSabor) => p.stock_actual - (usados[p.id] ?? 0) - sabores.filter(e => e.id === p.id).length

  return (
    <Modal titulo={promo ? `🎁 ${promo.nombre}` : '🎁 Elige la promo'} onCerrar={onCerrar} ancho={600}>
      {!promo ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {promos.length === 0 && <Aviso>No hay promos activas. Puedes crearlas en Recetas y costos › Promos.</Aviso>}
          {promos.map(p => (
            <button key={p.id} onClick={() => elegir(p)}
              style={{ textAlign: 'left', padding: 14, borderRadius: 10, background: 'var(--surface2)', border: p.dias.includes(dia) ? '1px solid var(--accent)' : '1px solid var(--border)', color: 'var(--text)', cursor: 'pointer' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ fontSize: 14, fontWeight: 700 }}>{p.nombre}</span>
                {p.dias.includes(dia) && <span style={{ fontSize: 10, color: 'var(--accent)', fontWeight: 700 }}>{pasada ? 'ESE DÍA' : 'HOY'}</span>}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 4 }}>
                {p.descripcion} · {p.tipo_precio === 'fijo' ? `${money(p.precio)} el combo` : p.precio > 0 ? `ramen a precio normal + ${money(p.precio)}` : 'ramen a precio normal, pan de regalo'}
                {p.dias.length ? ` · ${p.dias.map(d => DIAS[d]).join(', ')}` : ''}
              </div>
            </button>
          ))}
        </div>
      ) : (
        <div>
          {slots.map((s, i) => (
            <div key={i} style={{ marginBottom: 12, background: 'var(--surface2)', borderRadius: 8, padding: 10 }}>
              <div style={{ fontSize: 10, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 6 }}>Ramen {slots.length > 1 ? i + 1 : ''}</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {ramenes.map(r => (
                  <Chip key={r.clave} activo={s.clave === r.clave} onClick={() => setSlots(prev => prev.map((x, j) => j === i ? { ...x, clave: r.clave } : x))}>
                    {r.nombre} · {money(r.precio_local)}
                  </Chip>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 6 }}>
                {NIVELES_PICANTE.map(n => (
                  <Chip key={n} activo={s.picante === n} onClick={() => setSlots(prev => prev.map((x, j) => j === i ? { ...x, picante: n } : x))}>{n}</Chip>
                ))}
              </div>
            </div>
          ))}
          {promo.panes_cantidad > 0 && (
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 10, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 6 }}>
                Panes: elige {promo.panes_cantidad} ({sabores.length}/{promo.panes_cantidad})
              </div>
              <SaboresGrid panes={panes} elegidos={sabores} disponibles={disponibles} bloqueado={sabores.length >= promo.panes_cantidad}
                onElegir={p => setSabores(prev => [...prev, p])}
                onQuitar={p => setSabores(prev => { const i = prev.findIndex(x => x.id === p.id); return i < 0 ? prev : [...prev.slice(0, i), ...prev.slice(i + 1)] })} />
            </div>
          )}
          <div style={{ background: 'var(--surface2)', borderRadius: 8, padding: '10px 12px', display: 'flex', justifyContent: 'space-between', fontSize: 12, flexWrap: 'wrap', gap: 8 }}>
            <span style={{ color: 'var(--text3)' }}>Valor en menú: {money(valorMenu)}</span>
            <span style={{ color: 'var(--text3)' }}>Ahorro: {money(Math.max(valorMenu - cobra, 0))}</span>
            <span style={{ fontWeight: 700, color: 'var(--accent)', fontSize: 14 }}>Cobras: {money(cobra)}</span>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
            <Btn onClick={() => setPromo(null)} style={{ flex: 1 }}>← Otra promo</Btn>
            <Btn tipo="primario" disabled={!completo} onClick={agregar} style={{ flex: 2 }}>
              {completo ? 'Agregar al pedido' : pasada ? 'Elige ramen y panes' : 'Elige ramen, picante y panes'}
            </Btn>
          </div>
        </div>
      )}
    </Modal>
  )
}
