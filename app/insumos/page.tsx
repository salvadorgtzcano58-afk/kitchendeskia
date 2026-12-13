'use client'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Pagina, Tarjeta, Btn, Chip, Pestanas, Aviso, inputStyle, th, td } from '@/components/kd/ui'
import {
  supabase, cantidad, costoUnidad, money, horaLocal, hoyLocal, mensajeError,
  type Insumo, type RecetaProduccion,
} from '@/lib/kd'

type Vista = 'existencias' | 'conteo' | 'produccion' | 'compras' | 'movimientos'
const CATEGORIAS: Insumo['categoria'][] = ['Preparados', 'Frescos', 'Abarrotes', 'Empaque', 'Pan']

export default function InsumosPage() {
  const [vista, setVista] = useState<Vista>('existencias')
  const [insumos, setInsumos] = useState<Insumo[]>([])
  const [recetasProd, setRecetasProd] = useState<RecetaProduccion[]>([])

  const cargar = useCallback(async () => {
    const [i, r] = await Promise.all([
      supabase.from('kd_insumos').select('*').eq('activo', true).order('nombre'),
      supabase.from('kd_produccion_recetas').select('*'),
    ])
    setInsumos(((i.data ?? []) as Insumo[]).map(x => ({ ...x, stock: Number(x.stock), minimo: Number(x.minimo), costo_unitario: Number(x.costo_unitario), rinde: x.rinde == null ? null : Number(x.rinde) })))
    setRecetasProd(((r.data ?? []) as RecetaProduccion[]).map(x => ({ ...x, cantidad: Number(x.cantidad) })))
  }, [])
  useEffect(() => { cargar() }, [cargar])

  const bajos = insumos.filter(i => i.controla_stock && i.stock <= i.minimo)

  return (
    <Pagina
      titulo="Insumos y producción"
      subtitulo={`${insumos.length} insumos · ${bajos.length} en el mínimo o abajo`}
      acciones={<Pestanas<Vista> valor={vista} onCambio={setVista} opciones={[
        { id: 'existencias', label: 'Existencias' }, { id: 'conteo', label: 'Conteo' },
        { id: 'produccion', label: 'Producción' }, { id: 'compras', label: 'Compras' }, { id: 'movimientos', label: 'Movimientos' },
      ]} />}
    >
      {vista === 'existencias' && <Existencias insumos={insumos} />}
      {vista === 'conteo' && <Conteo insumos={insumos} onListo={cargar} />}
      {vista === 'produccion' && <Produccion insumos={insumos} recetas={recetasProd} onListo={cargar} />}
      {vista === 'compras' && <Compras insumos={insumos} onListo={cargar} />}
      {vista === 'movimientos' && <Movimientos insumos={insumos} />}
    </Pagina>
  )
}

function estado(i: Insumo) {
  if (!i.controla_stock) return { color: 'var(--text3)', label: 'Por sabor' }
  if (i.stock <= 0) return { color: 'var(--red)', label: 'Sin existencia' }
  if (i.stock <= i.minimo) return { color: 'var(--orange)', label: 'Comprar / producir' }
  return { color: 'var(--green)', label: 'OK' }
}

function Existencias({ insumos }: { insumos: Insumo[] }) {
  const [soloBajos, setSoloBajos] = useState(false)
  const visibles = insumos.filter(i => !soloBajos || (i.controla_stock && i.stock <= i.minimo))
  const sinConfirmar = insumos.filter(i => !i.costo_confirmado).length
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <Chip activo={!soloBajos} onClick={() => setSoloBajos(false)}>Todos</Chip>
        <Chip activo={soloBajos} onClick={() => setSoloBajos(true)}>Lista de compras y producción</Chip>
        {sinConfirmar > 0 && <span style={{ fontSize: 11, color: 'var(--orange)' }}>{sinConfirmar} costos son estimados: se corrigen solos cuando registras la compra.</span>}
      </div>
      {CATEGORIAS.map(cat => {
        const filas = visibles.filter(i => i.categoria === cat)
        if (filas.length === 0) return null
        return (
          <Tarjeta key={cat} titulo={cat}>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead><tr><th style={th}>Insumo</th><th style={th}>Hay</th><th style={th}>Mínimo</th><th style={th}>Costo</th><th style={th}>Estado</th></tr></thead>
                <tbody>
                  {filas.map(i => {
                    const e = estado(i)
                    return (
                      <tr key={i.id}>
                        <td style={td}>{i.nombre}</td>
                        <td style={{ ...td, fontWeight: 700, color: i.stock < 0 ? 'var(--red)' : 'var(--text)' }}>{i.controla_stock ? cantidad(i.stock, i.unidad) : '—'}</td>
                        <td style={{ ...td, color: 'var(--text3)' }}>{i.controla_stock ? cantidad(i.minimo, i.unidad) : '—'}</td>
                        <td style={td}>
                          {costoUnidad(i.costo_unitario, i.unidad)}
                          {!i.costo_confirmado && <span style={{ fontSize: 9, color: 'var(--orange)', marginLeft: 6 }}>estimado</span>}
                        </td>
                        <td style={{ ...td, color: e.color, fontSize: 11 }}>{e.label}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {cat === 'Pan' && <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 8 }}>La existencia del pan se lleva sabor por sabor en Inventario › Panes. Aquí solo está su costo.</div>}
            {cat === 'Preparados' && <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 8 }}>Suben cuando registras una producción y bajan con cada venta.</div>}
          </Tarjeta>
        )
      })}
    </div>
  )
}

// Para g y ml se captura en kg y L, que es como se cuenta en la cocina
const factor = (u: string) => (u === 'g' || u === 'ml' ? 1000 : 1)
const unidadCaptura = (u: string) => (u === 'g' ? 'kg' : u === 'ml' ? 'L' : u === 'pza' ? 'pzas' : 'porciones')

function Conteo({ insumos, onListo }: { insumos: Insumo[]; onListo: () => void }) {
  const [valores, setValores] = useState<Record<string, string>>({})
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null)
  const [guardando, setGuardando] = useState(false)
  const contables = insumos.filter(i => i.controla_stock)

  const guardar = async () => {
    const lineas = Object.entries(valores).filter(([, v]) => v.trim() !== '' && !isNaN(Number(v))).map(([id, v]) => {
      const ins = insumos.find(i => i.id === id)!
      return { insumo_id: id, conteo: Number(v) * factor(ins.unidad) }
    })
    if (lineas.length === 0) { setAviso({ tipo: 'error', texto: 'Escribe al menos un conteo.' }); return }
    setGuardando(true)
    const { data, error } = await supabase.rpc('kd_registrar_conteo', { p: { nota: `Conteo ${hoyLocal()}`, lineas } })
    setGuardando(false)
    if (error) { setAviso({ tipo: 'error', texto: mensajeError(error) }); return }
    setAviso({ tipo: 'ok', texto: `Listo: ${data} insumo${data === 1 ? '' : 's'} ajustado${data === 1 ? '' : 's'}.` })
    setValores({}); onListo()
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Aviso>Al cierre, escribe lo que hay físicamente. Solo se cambia lo que llenes; la diferencia queda registrada como ajuste (merma o sobrante). El primer conteo te sirve como inventario inicial.</Aviso>
      {CATEGORIAS.filter(c => c !== 'Pan').map(cat => {
        const filas = contables.filter(i => i.categoria === cat)
        if (filas.length === 0) return null
        return (
          <Tarjeta key={cat} titulo={cat}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 8 }}>
              {filas.map(i => (
                <div key={i.id} style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'var(--surface2)', borderRadius: 8, padding: '6px 10px' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12 }}>{i.nombre}</div>
                    <div style={{ fontSize: 10, color: 'var(--text3)' }}>Sistema: {cantidad(i.stock, i.unidad)}</div>
                  </div>
                  <input type="number" step="any" inputMode="decimal" value={valores[i.id] ?? ''} placeholder="—"
                    onChange={e => setValores(prev => ({ ...prev, [i.id]: e.target.value }))}
                    style={{ ...inputStyle, width: 80, textAlign: 'right' }} />
                  <span style={{ fontSize: 10, color: 'var(--text3)', width: 52 }}>{unidadCaptura(i.unidad)}</span>
                </div>
              ))}
            </div>
          </Tarjeta>
        )
      })}
      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <Btn tipo="primario" disabled={guardando} onClick={guardar}>{guardando ? 'Guardando…' : 'Guardar conteo'}</Btn>
        {aviso && <Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso>}
      </div>
    </div>
  )
}

function Produccion({ insumos, recetas, onListo }: { insumos: Insumo[]; recetas: RecetaProduccion[]; onListo: () => void }) {
  const preparados = insumos.filter(i => i.es_preparado)
  const [selElegido, setSel] = useState<string>('')
  const [tandas, setTandas] = useState('1')
  const [nota, setNota] = useState('')
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null)
  const [hoyProd, setHoyProd] = useState<{ id: string; created_at: string; preparado_id: string; tandas: number; cantidad_producida: number; costo_total: number }[]>([])

  const cargarHoy = useCallback(() => {
    supabase.from('kd_producciones').select('*').eq('fecha', hoyLocal()).order('created_at', { ascending: false }).then(({ data }) => setHoyProd(data ?? []))
  }, [])
  useEffect(() => { cargarHoy() }, [cargarHoy])
  const sel = selElegido || preparados[0]?.id || ''

  const prep = insumos.find(i => i.id === sel)
  const t = Math.max(Number(tandas) || 0, 0)
  const lineas = recetas.filter(r => r.preparado_id === sel).map(r => {
    const ins = insumos.find(i => i.id === r.insumo_id)
    return { r, ins, usa: r.cantidad * t, costo: r.cantidad * t * (ins?.costo_unitario ?? 0) }
  })
  const costoTotal = lineas.reduce((a, l) => a + l.costo, 0)
  const sale = (prep?.rinde ?? 0) * t

  const registrar = async () => {
    if (!prep || t <= 0) return
    const { error } = await supabase.rpc('kd_registrar_produccion', { p_preparado: prep.id, p_tandas: t, p_nota: nota || null })
    if (error) { setAviso({ tipo: 'error', texto: mensajeError(error) }); return }
    setAviso({ tipo: 'ok', texto: `Registrado: +${cantidad(sale, prep.unidad)} de ${prep.nombre}.` })
    setNota(''); onListo(); cargarHoy()
  }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 340px', gap: 16, alignItems: 'start' }}>
      <Tarjeta titulo="Registrar producción del batch">
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
          {preparados.map(p => <Chip key={p.id} activo={sel === p.id} onClick={() => setSel(p.id)}>{p.nombre}</Chip>)}
        </div>
        {prep && (
          <>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
              <span style={{ fontSize: 12, color: 'var(--text2)' }}>Tandas</span>
              <input type="number" step="0.5" min="0" value={tandas} onChange={e => setTandas(e.target.value)} style={{ ...inputStyle, width: 80 }} />
              <span style={{ fontSize: 12, color: 'var(--text3)' }}>1 tanda rinde {cantidad(prep.rinde ?? 0, prep.unidad)} · salen <b style={{ color: 'var(--accent)' }}>{cantidad(sale, prep.unidad)}</b></span>
            </div>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr><th style={th}>Lleva</th><th style={th}>Cantidad</th><th style={th}>Hay</th><th style={th}>Costo</th></tr></thead>
              <tbody>
                {lineas.map(({ r, ins, usa, costo }) => (
                  <tr key={r.id}>
                    <td style={td}>{ins?.nombre ?? '—'}</td>
                    <td style={{ ...td, fontWeight: 600 }}>{ins ? cantidad(usa, ins.unidad) : usa}</td>
                    <td style={{ ...td, color: ins && ins.controla_stock && ins.stock < usa ? 'var(--red)' : 'var(--text3)' }}>{ins?.controla_stock ? cantidad(ins.stock, ins.unidad) : '—'}</td>
                    <td style={td}>{money(costo, 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 10, fontSize: 13 }}>
              <span style={{ color: 'var(--text2)' }}>Costo de la producción</span>
              <b>{money(costoTotal, 2)} · {sale > 0 ? costoUnidad(costoTotal / sale, prep.unidad) : '—'}</b>
            </div>
            <input value={nota} onChange={e => setNota(e.target.value)} placeholder="Nota (opcional)" style={{ ...inputStyle, width: '100%', marginTop: 12 }} />
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 12, flexWrap: 'wrap' }}>
              <Btn tipo="primario" disabled={t <= 0} onClick={registrar}>Registrar producción</Btn>
              {aviso && <Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso>}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 10 }}>Si la receta de una tanda cambió, edítala en Recetas y costos › Preparados.</div>
          </>
        )}
      </Tarjeta>
      <Tarjeta titulo="Producido hoy">
        {hoyProd.length === 0 ? <div style={{ fontSize: 12, color: 'var(--text3)' }}>Nada todavía.</div> : hoyProd.map(p => {
          const ins = insumos.find(i => i.id === p.preparado_id)
          return (
            <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
              <span>{horaLocal(p.created_at)} · {ins?.nombre}</span>
              <span>{ins ? cantidad(Number(p.cantidad_producida), ins.unidad) : p.cantidad_producida} · {money(Number(p.costo_total))}</span>
            </div>
          )
        })}
      </Tarjeta>
    </div>
  )
}

type LineaCompra = { insumo_id: string; cantidad: string; monto: string }

function Compras({ insumos, onListo }: { insumos: Insumo[]; onListo: () => void }) {
  const [proveedor, setProveedor] = useState('')
  const [pagadoCon, setPagadoCon] = useState<'efectivo' | 'otro'>('efectivo')
  const [lineas, setLineas] = useState<LineaCompra[]>([{ insumo_id: '', cantidad: '', monto: '' }])
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null)
  const [historial, setHistorial] = useState<{ id: string; fecha: string; proveedor: string | null; total: number }[]>([])
  const comprables = useMemo(() => insumos.filter(i => !i.es_preparado).sort((a, b) => a.nombre.localeCompare(b.nombre)), [insumos])

  const cargarHist = useCallback(() => {
    supabase.from('kd_compras').select('id, fecha, proveedor, total').order('created_at', { ascending: false }).limit(20).then(({ data }) => setHistorial(data ?? []))
  }, [])
  useEffect(() => { cargarHist() }, [cargarHist])

  const set = (i: number, c: Partial<LineaCompra>) => setLineas(prev => prev.map((l, j) => j === i ? { ...l, ...c } : l))
  const total = lineas.reduce((a, l) => a + (Number(l.monto) || 0), 0)

  const registrar = async () => {
    const validas = lineas.filter(l => l.insumo_id && Number(l.cantidad) > 0).map(l => {
      const ins = insumos.find(i => i.id === l.insumo_id)!
      return { insumo_id: l.insumo_id, cantidad: Number(l.cantidad) * factor(ins.unidad), monto: Number(l.monto) || 0 }
    })
    if (validas.length === 0) { setAviso({ tipo: 'error', texto: 'Agrega al menos un insumo con cantidad.' }); return }
    const { error } = await supabase.rpc('kd_registrar_compra', { p: { proveedor, pagado_con: pagadoCon, lineas: validas } })
    if (error) { setAviso({ tipo: 'error', texto: mensajeError(error) }); return }
    // La compra pagada con efectivo de la caja también cuenta como gasto del día
    if (pagadoCon === 'efectivo' && total > 0) {
      await supabase.from('kd_gastos').insert({ concepto: `Compra${proveedor ? ' · ' + proveedor : ''}`, monto: total, pagado_con: 'efectivo' })
    }
    setAviso({ tipo: 'ok', texto: `Compra registrada por ${money(total, 2)}. Existencias y costos actualizados.` })
    setLineas([{ insumo_id: '', cantidad: '', monto: '' }]); setProveedor('')
    onListo(); cargarHist()
  }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 320px', gap: 16, alignItems: 'start' }}>
      <Tarjeta titulo="Registrar surtido">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
          <input value={proveedor} onChange={e => setProveedor(e.target.value)} placeholder="Proveedor (ej. Cristina, Costco)" style={{ ...inputStyle, flex: 1, minWidth: 180 }} />
          <Chip activo={pagadoCon === 'efectivo'} onClick={() => setPagadoCon('efectivo')}>Con efectivo de la caja</Chip>
          <Chip activo={pagadoCon === 'otro'} onClick={() => setPagadoCon('otro')}>Otro pago</Chip>
        </div>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Insumo</th><th style={th}>Cantidad</th><th style={th}>Pagaste</th><th style={th}>Sale a</th><th style={th}></th></tr></thead>
          <tbody>
            {lineas.map((l, i) => {
              const ins = insumos.find(x => x.id === l.insumo_id)
              const c = Number(l.cantidad), m = Number(l.monto)
              return (
                <tr key={i}>
                  <td style={td}>
                    <select value={l.insumo_id} onChange={e => set(i, { insumo_id: e.target.value })} style={{ ...inputStyle, width: '100%' }}>
                      <option value="">Elige…</option>
                      {comprables.map(x => <option key={x.id} value={x.id}>{x.nombre}</option>)}
                    </select>
                  </td>
                  <td style={td}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <input type="number" step="any" value={l.cantidad} onChange={e => set(i, { cantidad: e.target.value })} style={{ ...inputStyle, width: 80 }} />
                      <span style={{ fontSize: 10, color: 'var(--text3)' }}>{ins ? unidadCaptura(ins.unidad) : ''}</span>
                    </div>
                  </td>
                  <td style={td}><input type="number" step="any" value={l.monto} onChange={e => set(i, { monto: e.target.value })} placeholder="$" style={{ ...inputStyle, width: 90 }} /></td>
                  <td style={{ ...td, fontSize: 11, color: 'var(--text2)' }}>
                    {ins && c > 0 && m > 0 ? costoUnidad(m / (c * factor(ins.unidad)), ins.unidad) : '—'}
                    {ins && c > 0 && m > 0 && (() => {
                      const nuevo = m / (c * factor(ins.unidad)), antes = ins.costo_unitario
                      if (!antes) return null
                      const dif = nuevo / antes - 1
                      return Math.abs(dif) >= 0.05 ? <div style={{ fontSize: 10, color: dif > 0 ? 'var(--red)' : 'var(--green)' }}>{dif > 0 ? '▲' : '▼'} {Math.abs(dif * 100).toFixed(0)}% vs. antes</div> : null
                    })()}
                  </td>
                  <td style={td}>{lineas.length > 1 && <button onClick={() => setLineas(prev => prev.filter((_, j) => j !== i))} style={{ background: 'none', border: 'none', color: 'var(--text3)', cursor: 'pointer' }}>✕</button>}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12, flexWrap: 'wrap', gap: 10 }}>
          <Btn onClick={() => setLineas(prev => [...prev, { insumo_id: '', cantidad: '', monto: '' }])}>+ Otro insumo</Btn>
          <span style={{ fontSize: 14, fontWeight: 700 }}>Total {money(total, 2)}</span>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 14, flexWrap: 'wrap' }}>
          <Btn tipo="primario" onClick={registrar}>Registrar compra</Btn>
          {aviso && <Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso>}
        </div>
        <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 10 }}>
          El precio que pagaste se vuelve el costo del insumo, y con eso se recalcula lo que te cuesta cada ramen. Si pagaste con el efectivo de la caja, se anota también como gasto del día para el corte.
        </div>
      </Tarjeta>
      <Tarjeta titulo="Últimas compras">
        {historial.length === 0 ? <div style={{ fontSize: 12, color: 'var(--text3)' }}>Sin compras registradas.</div> : historial.map(h => (
          <div key={h.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
            <span>{h.fecha.slice(8)}/{h.fecha.slice(5, 7)} · {h.proveedor ?? 'Sin proveedor'}</span><b>{money(Number(h.total))}</b>
          </div>
        ))}
      </Tarjeta>
    </div>
  )
}

const TIPO_MOV: Record<string, string> = {
  venta: 'Venta', cancelacion: 'Cancelación', produccion_salida: 'Usado en producción',
  produccion_entrada: 'Producido', compra: 'Compra', ajuste: 'Ajuste de conteo',
}

function Movimientos({ insumos }: { insumos: Insumo[] }) {
  const [filas, setFilas] = useState<{ id: string; created_at: string; insumo_id: string; tipo: string; cantidad: number; costo_unitario: number; nota: string | null }[]>([])
  const [filtro, setFiltro] = useState('')
  useEffect(() => {
    let q = supabase.from('kd_movimientos').select('*').order('created_at', { ascending: false }).limit(200)
    if (filtro) q = q.eq('insumo_id', filtro)
    q.then(({ data }) => setFilas(data ?? []))
  }, [filtro])
  return (
    <Tarjeta titulo="Últimos 200 movimientos" derecha={
      <select value={filtro} onChange={e => setFiltro(e.target.value)} style={inputStyle}>
        <option value="">Todos los insumos</option>
        {insumos.map(i => <option key={i.id} value={i.id}>{i.nombre}</option>)}
      </select>
    }>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Fecha</th><th style={th}>Insumo</th><th style={th}>Movimiento</th><th style={th}>Cantidad</th><th style={th}>Valor</th></tr></thead>
          <tbody>
            {filas.map(f => {
              const ins = insumos.find(i => i.id === f.insumo_id)
              const n = Number(f.cantidad)
              return (
                <tr key={f.id}>
                  <td style={{ ...td, color: 'var(--text3)' }}>{new Date(f.created_at).toLocaleString('es-MX', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Mexico_City' })}</td>
                  <td style={td}>{ins?.nombre ?? '—'}</td>
                  <td style={td}>{TIPO_MOV[f.tipo] ?? f.tipo}{f.nota ? <span style={{ color: 'var(--text3)' }}> · {f.nota}</span> : null}</td>
                  <td style={{ ...td, color: n < 0 ? 'var(--red)' : 'var(--green)', fontWeight: 600 }}>{n > 0 ? '+' : ''}{ins ? cantidad(n, ins.unidad) : n}</td>
                  <td style={td}>{money(Math.abs(n) * Number(f.costo_unitario), 2)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Tarjeta>
  )
}
