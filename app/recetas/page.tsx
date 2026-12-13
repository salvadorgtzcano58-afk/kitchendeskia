'use client'
import { useCallback, useEffect, useState } from 'react'
import { Pagina, Tarjeta, Btn, Chip, Pestanas, Aviso, inputStyle, th, td } from '@/components/kd/ui'
import {
  supabase, costoUnidad, money, pct, cargarConfig, netoVenta, mensajeError, DIAS_CORTO, CONFIG_DEFAULT,
  type Insumo, type ProductoKD, type Receta, type RecetaProduccion, type Servicio, type Promo, type Config,
} from '@/lib/kd'

type Vista = 'platos' | 'preparados' | 'precios'

export default function RecetasPage() {
  const [vista, setVista] = useState<Vista>('platos')
  const [productos, setProductos] = useState<ProductoKD[]>([])
  const [insumos, setInsumos] = useState<Insumo[]>([])
  const [recetas, setRecetas] = useState<Receta[]>([])
  const [recetasProd, setRecetasProd] = useState<RecetaProduccion[]>([])
  const [promos, setPromos] = useState<Promo[]>([])
  const [cfg, setCfg] = useState<Config>(CONFIG_DEFAULT)

  const cargar = useCallback(async () => {
    const [p, i, r, rp, pr] = await Promise.all([
      supabase.from('kd_productos').select('*').order('orden'),
      supabase.from('kd_insumos').select('*').order('nombre'),
      supabase.from('kd_recetas').select('*'),
      supabase.from('kd_produccion_recetas').select('*'),
      supabase.from('kd_promos').select('*').order('orden'),
    ])
    setProductos((p.data ?? []) as ProductoKD[])
    setInsumos(((i.data ?? []) as Insumo[]).map(x => ({ ...x, costo_unitario: Number(x.costo_unitario), stock: Number(x.stock), rinde: x.rinde == null ? null : Number(x.rinde) })))
    setRecetas(((r.data ?? []) as Receta[]).map(x => ({ ...x, cantidad: Number(x.cantidad) })))
    setRecetasProd(((rp.data ?? []) as RecetaProduccion[]).map(x => ({ ...x, cantidad: Number(x.cantidad) })))
    setPromos((pr.data ?? []) as Promo[])
  }, [])
  useEffect(() => { cargar(); cargarConfig().then(setCfg) }, [cargar])

  const recalcular = async () => {
    await supabase.rpc('kd_recalcular_preparados_teoricos')
    cargar()
  }

  return (
    <Pagina
      titulo="Recetas y costos"
      subtitulo="Gramos por plato, lo que te cuesta y lo que te deja"
      acciones={
        <>
          <Pestanas<Vista> valor={vista} onCambio={setVista} opciones={[{ id: 'platos', label: 'Platos' }, { id: 'preparados', label: 'Preparados' }, { id: 'precios', label: 'Precios y promos' }]} />
          <Btn onClick={recalcular} title="Actualiza el costo de los preparados que no tienen existencia con los precios actuales">Recalcular costos</Btn>
        </>
      }
    >
      {vista === 'platos' && <Platos productos={productos} insumos={insumos} recetas={recetas} cfg={cfg} onCambio={cargar} />}
      {vista === 'preparados' && <Preparados insumos={insumos} recetas={recetasProd} onCambio={cargar} />}
      {vista === 'precios' && <Precios productos={productos} promos={promos} insumos={insumos} recetas={recetas} cfg={cfg} onCambio={cargar} />}
    </Pagina>
  )
}

function costoDe(clave: string, servicio: Servicio, recetas: Receta[], insumos: Insumo[]) {
  return recetas.filter(r => r.producto_clave === clave && r.servicio === servicio)
    .reduce((a, r) => a + r.cantidad * (insumos.find(i => i.id === r.insumo_id)?.costo_unitario ?? 0), 0)
}

// Editor de cantidades compartido por platos y preparados
function EditorLineas<T extends { id: string; insumo_id: string; cantidad: number }>({ filas, insumos, tabla, onCambio, multiplicador = 1, nuevo }: {
  filas: T[]; insumos: Insumo[]; tabla: 'kd_recetas' | 'kd_produccion_recetas'; onCambio: () => void; multiplicador?: number
  nuevo: Record<string, string>
}) {
  const [edit, setEdit] = useState<Record<string, string>>({})
  const [agregar, setAgregar] = useState({ insumo_id: '', cantidad: '' })
  const [error, setError] = useState('')
  const guardar = async (f: T) => {
    const v = Number(edit[f.id])
    if (isNaN(v) || v < 0) return
    const { error: e } = await supabase.from(tabla).update({ cantidad: v }).eq('id', f.id)
    if (e) setError(mensajeError(e))
    setEdit(prev => { const n = { ...prev }; delete n[f.id]; return n })
    onCambio()
  }
  const quitar = async (f: T) => { await supabase.from(tabla).delete().eq('id', f.id); onCambio() }
  const anadir = async () => {
    const v = Number(agregar.cantidad)
    if (!agregar.insumo_id || !(v > 0)) return
    const { error: e } = await supabase.from(tabla).insert({ ...nuevo, insumo_id: agregar.insumo_id, cantidad: v })
    if (e) { setError(mensajeError(e)); return }
    setAgregar({ insumo_id: '', cantidad: '' }); onCambio()
  }
  const usados = new Set(filas.map(f => f.insumo_id))
  return (
    <>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr><th style={th}>Insumo</th><th style={th}>Cantidad</th><th style={th}>Precio del insumo</th><th style={th}>Costo</th><th style={th}></th></tr></thead>
        <tbody>
          {filas.map(f => {
            const ins = insumos.find(i => i.id === f.insumo_id)
            const enEdicion = edit[f.id] !== undefined
            return (
              <tr key={f.id}>
                <td style={td}>{ins?.nombre ?? '—'}{ins && !ins.costo_confirmado && <span style={{ fontSize: 9, color: 'var(--orange)', marginLeft: 6 }}>estimado</span>}</td>
                <td style={td}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <input type="number" step="any" value={enEdicion ? edit[f.id] : f.cantidad}
                      onChange={e => setEdit(prev => ({ ...prev, [f.id]: e.target.value }))}
                      onBlur={() => enEdicion && guardar(f)} onKeyDown={e => e.key === 'Enter' && guardar(f)}
                      style={enEdicion ? { ...inputStyle, width: 80, border: '1px solid var(--accent)' } : { ...inputStyle, width: 80 }} />
                    <span style={{ fontSize: 10, color: 'var(--text3)' }}>{ins?.unidad}</span>
                  </div>
                </td>
                <td style={{ ...td, color: 'var(--text3)', fontSize: 11 }}>{ins ? costoUnidad(ins.costo_unitario, ins.unidad) : ''}</td>
                <td style={td}>{money(f.cantidad * multiplicador * (ins?.costo_unitario ?? 0), 2)}</td>
                <td style={td}><button onClick={() => quitar(f)} title="Quitar de la receta" style={{ background: 'none', border: 'none', color: 'var(--text3)', cursor: 'pointer' }}>✕</button></td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <div style={{ display: 'flex', gap: 6, marginTop: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <select value={agregar.insumo_id} onChange={e => setAgregar(a => ({ ...a, insumo_id: e.target.value }))} style={{ ...inputStyle, minWidth: 200 }}>
          <option value="">+ Agregar insumo…</option>
          {insumos.filter(i => !usados.has(i.id)).map(i => <option key={i.id} value={i.id}>{i.nombre} ({i.unidad})</option>)}
        </select>
        <input type="number" step="any" placeholder="Cantidad" value={agregar.cantidad} onChange={e => setAgregar(a => ({ ...a, cantidad: e.target.value }))} style={{ ...inputStyle, width: 90 }} />
        <Btn onClick={anadir} disabled={!agregar.insumo_id || !(Number(agregar.cantidad) > 0)}>Agregar</Btn>
      </div>
      {error && <div style={{ marginTop: 8 }}><Aviso tipo="error">{error}</Aviso></div>}
    </>
  )
}

function Platos({ productos, insumos, recetas, cfg, onCambio }: { productos: ProductoKD[]; insumos: Insumo[]; recetas: Receta[]; cfg: Config; onCambio: () => void }) {
  const [clave, setClave] = useState('cheesy')
  const [servicio, setServicio] = useState<Servicio>('mesa')
  const p = productos.find(x => x.clave === clave)
  const filas = recetas.filter(r => r.producto_clave === clave && r.servicio === servicio)
    .sort((a, b) => (insumos.find(i => i.id === a.insumo_id)?.nombre ?? '').localeCompare(insumos.find(i => i.id === b.insumo_id)?.nombre ?? ''))
  const costo = costoDe(clave, servicio, recetas, insumos)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Tarjeta titulo="Resumen por plato">
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr>
              <th style={th}>Plato</th><th style={th}>Precio local</th><th style={th}>Costo mesa</th><th style={th}>Food cost</th>
              <th style={th}>Te queda en local*</th><th style={th}>Precio app</th><th style={th}>Te queda en app</th>
            </tr></thead>
            <tbody>
              {productos.map(x => {
                const cm = costoDe(x.clave, 'mesa', recetas, insumos), cd = costoDe(x.clave, 'delivery', recetas, insumos)
                const fc = cm / (Number(x.precio_local) / (1 + (cfg.iva ?? 0)))
                return (
                  <tr key={x.clave} onClick={() => setClave(x.clave)} style={{ cursor: 'pointer', background: x.clave === clave ? 'var(--surface2)' : undefined }}>
                    <td style={{ ...td, fontWeight: 600 }}>{x.nombre}</td>
                    <td style={td}>{money(x.precio_local)}</td>
                    <td style={td}>{money(cm, 2)}</td>
                    <td style={{ ...td, color: fc > (x.tipo === 'ramen' ? 0.4 : 0.5) ? 'var(--red)' : fc > (x.tipo === 'ramen' ? 0.35 : 0.45) ? 'var(--orange)' : 'var(--green)' }}>{pct(fc)}</td>
                    <td style={{ ...td, color: 'var(--green)' }}>{money(netoVenta(Number(x.precio_local), 'local', 'efectivo', cfg) - cm, 2)}</td>
                    <td style={td}>{money(x.precio_app)}</td>
                    <td style={td}>{money(netoVenta(Number(x.precio_app), 'uber_eats', 'tarjeta', cfg) - cd, 2)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 8 }}>*Ya sin IVA ({pct(cfg.iva ?? 0)}) y sin insumos, pagando en efectivo. Food cost sobre el precio sin IVA; sano: ramen hasta 35%, pan hasta 45%.</div>
      </Tarjeta>

      <Tarjeta titulo={`Receta · ${p?.nombre ?? ''}`} derecha={
        <div style={{ display: 'flex', gap: 6 }}>
          <Chip activo={servicio === 'mesa'} onClick={() => setServicio('mesa')}>Mesa</Chip>
          <Chip activo={servicio === 'delivery'} onClick={() => setServicio('delivery')}>Delivery / para llevar</Chip>
        </div>
      }>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
          {productos.map(x => <Chip key={x.clave} activo={clave === x.clave} onClick={() => setClave(x.clave)}>{x.nombre}</Chip>)}
        </div>
        <EditorLineas filas={filas} insumos={insumos} tabla="kd_recetas" onCambio={onCambio} nuevo={{ producto_clave: clave, servicio }} />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 24, marginTop: 12, fontSize: 13, flexWrap: 'wrap' }}>
          <span>Costo: <b>{money(costo, 2)}</b></span>
          {p && <span>Precio: <b>{money(servicio === 'mesa' ? p.precio_local : p.precio_app)}</b></span>}
        </div>
        <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 8 }}>Al cambiar una cantidad, los pedidos que registres de aquí en adelante usan la nueva receta. Las ventas pasadas conservan su costo.</div>
      </Tarjeta>
    </div>
  )
}

function Preparados({ insumos, recetas, onCambio }: { insumos: Insumo[]; recetas: RecetaProduccion[]; onCambio: () => void }) {
  const preparados = insumos.filter(i => i.es_preparado)
  const [sel, setSel] = useState('')
  const prep = insumos.find(i => i.id === sel) ?? preparados[0]
  if (!prep) return <Aviso>No hay preparados.</Aviso>
  const filas = recetas.filter(r => r.preparado_id === prep.id)
  const costoTanda = filas.reduce((a, r) => a + r.cantidad * (insumos.find(i => i.id === r.insumo_id)?.costo_unitario ?? 0), 0)
  const guardarRinde = async (valor: string) => {
    const v = Number(valor)
    if (!(v > 0) || v === prep.rinde) return
    await supabase.from('kd_insumos').update({ rinde: v }).eq('id', prep.id)
    onCambio()
  }
  return (
    <Tarjeta titulo={`Una tanda de ${prep.nombre}`}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
        {preparados.map(x => <Chip key={x.id} activo={prep.id === x.id} onClick={() => setSel(x.id)}>{x.nombre}</Chip>)}
      </div>
      <EditorLineas filas={filas} insumos={insumos.filter(i => i.id !== prep.id)} tabla="kd_produccion_recetas" onCambio={onCambio} nuevo={{ preparado_id: prep.id }} />
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 14, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, color: 'var(--text2)' }}>Una tanda rinde</span>
        <input key={`${prep.id}-${prep.rinde}`} type="number" step="any" defaultValue={prep.rinde ?? ''} onBlur={e => guardarRinde(e.target.value)} style={{ ...inputStyle, width: 90 }} />
        <span style={{ fontSize: 12, color: 'var(--text3)' }}>{prep.unidad}</span>
        <span style={{ marginLeft: 'auto', fontSize: 13 }}>
          Tanda: <b>{money(costoTanda, 2)}</b> · {prep.rinde ? <b>{costoUnidad(costoTanda / prep.rinde, prep.unidad)}</b> : '—'}
        </span>
      </div>
      <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 8 }}>
        Rinde real medido: costilla 690 g crudos → 391 g cocidos (57%); pollo 650 g → 508 g ya empanizado. Si en tus pruebas cambia, ajústalo aquí.
      </div>
    </Tarjeta>
  )
}

function Precios({ productos, promos, insumos, recetas, cfg, onCambio }: {
  productos: ProductoKD[]; promos: Promo[]; insumos: Insumo[]; recetas: Receta[]; cfg: Config; onCambio: () => void
}) {
  const [aviso, setAviso] = useState('')
  const guardarProducto = async (clave: string, campo: 'precio_local' | 'precio_app', valor: string) => {
    const v = Number(valor); if (!(v >= 0)) return
    await supabase.from('kd_productos').update({ [campo]: v }).eq('clave', clave)
    setAviso('Precio guardado.'); onCambio()
  }
  const guardarPromo = async (id: number, cambios: Partial<Promo>) => {
    await supabase.from('kd_promos').update(cambios).eq('id', id)
    setAviso('Promo guardada.'); onCambio()
  }
  const nuevaPromo = async () => {
    await supabase.from('kd_promos').insert({ nombre: `Promo nueva ${promos.length + 1}`, descripcion: '', dias: [], ramen_cantidad: 1, panes_cantidad: 0, tipo_precio: 'fijo', precio: 0, orden: promos.length + 1, activo: false })
    onCambio()
  }

  // Lo que te deja cada promo, con 1 de cada ramen como promedio
  const ramen = productos.filter(p => p.tipo === 'ramen')
  const precioProm = ramen.reduce((a, p) => a + Number(p.precio_local), 0) / Math.max(ramen.length, 1)
  const costoProm = ramen.reduce((a, p) => a + costoDe(p.clave, 'mesa', recetas, insumos), 0) / Math.max(ramen.length, 1)
  const costoPan = insumos.find(i => i.clave === 'pan')?.costo_unitario ?? 14.6
  const analisis = (pr: Promo) => {
    const cobra = pr.tipo_precio === 'fijo' ? Number(pr.precio) : pr.ramen_cantidad * precioProm + Number(pr.precio)
    const costo = pr.ramen_cantidad * costoProm + pr.panes_cantidad * costoPan
    const queda = netoVenta(cobra, 'local', 'efectivo', cfg) - costo
    const sinPromo = pr.ramen_cantidad * (netoVenta(precioProm, 'local', 'efectivo', cfg) - costoProm)
    return { cobra, queda, sinPromo }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Tarjeta titulo="Precios">
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Producto</th><th style={th}>Local</th><th style={th}>Uber · Rappi · DiDi</th></tr></thead>
          <tbody>
            {productos.map(p => (
              <tr key={p.clave}>
                <td style={td}>{p.nombre}</td>
                <td style={td}><input type="number" defaultValue={p.precio_local} onBlur={e => Number(e.target.value) !== Number(p.precio_local) && guardarProducto(p.clave, 'precio_local', e.target.value)} style={{ ...inputStyle, width: 90 }} /></td>
                <td style={td}><input type="number" defaultValue={p.precio_app} onBlur={e => Number(e.target.value) !== Number(p.precio_app) && guardarProducto(p.clave, 'precio_app', e.target.value)} style={{ ...inputStyle, width: 90 }} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 8 }}>Estos precios son los de la Caja del local. El Corte de turno de siempre sigue usando sus precios por canal.</div>
      </Tarjeta>

      <Tarjeta titulo="Promos (se aplican solo con el botón de la caja)" derecha={<Btn onClick={nuevaPromo}>+ Nueva promo</Btn>}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {promos.map(pr => {
            const a = analisis(pr)
            return (
              <div key={pr.id} style={{ background: 'var(--surface2)', borderRadius: 8, padding: 12, opacity: pr.activo ? 1 : 0.6 }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <input defaultValue={pr.nombre} onBlur={e => e.target.value !== pr.nombre && guardarPromo(pr.id, { nombre: e.target.value })} style={{ ...inputStyle, flex: 1, minWidth: 180, fontWeight: 600 }} />
                  <label style={{ fontSize: 12, display: 'flex', gap: 4, alignItems: 'center' }}>
                    <input type="checkbox" checked={pr.activo} onChange={e => guardarPromo(pr.id, { activo: e.target.checked })} /> Activa
                  </label>
                </div>
                <input defaultValue={pr.descripcion ?? ''} placeholder="Descripción" onBlur={e => guardarPromo(pr.id, { descripcion: e.target.value })} style={{ ...inputStyle, width: '100%', marginTop: 6 }} />
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginTop: 8, fontSize: 12 }}>
                  <span>Ramen</span>
                  <input type="number" min={0} defaultValue={pr.ramen_cantidad} onBlur={e => guardarPromo(pr.id, { ramen_cantidad: Number(e.target.value) })} style={{ ...inputStyle, width: 56 }} />
                  <span>Panes</span>
                  <input type="number" min={0} defaultValue={pr.panes_cantidad} onBlur={e => guardarPromo(pr.id, { panes_cantidad: Number(e.target.value) })} style={{ ...inputStyle, width: 56 }} />
                  <select value={pr.tipo_precio} onChange={e => guardarPromo(pr.id, { tipo_precio: e.target.value as Promo['tipo_precio'] })} style={inputStyle}>
                    <option value="fijo">Precio fijo del combo</option>
                    <option value="ramen_mas">Ramen a precio normal + panes en</option>
                  </select>
                  <input type="number" defaultValue={pr.precio} onBlur={e => guardarPromo(pr.id, { precio: Number(e.target.value) })} style={{ ...inputStyle, width: 80 }} />
                </div>
                <div style={{ display: 'flex', gap: 4, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <span style={{ fontSize: 11, color: 'var(--text3)', marginRight: 4 }}>Se sugiere en:</span>
                  {[2, 3, 4, 5, 6, 0].map(d => (
                    <Chip key={d} activo={pr.dias.includes(d)} onClick={() => guardarPromo(pr.id, { dias: pr.dias.includes(d) ? pr.dias.filter(x => x !== d) : [...pr.dias, d].sort() })}>{DIAS_CORTO[d]}</Chip>
                  ))}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text2)', marginTop: 8 }}>
                  Cobras ~{money(a.cobra)} · te queda ~{money(a.queda)} vs. {money(a.sinPromo)} vendiendo solo {pr.ramen_cantidad} ramen a precio normal
                  {a.sinPromo > 0 && <span style={{ color: a.queda >= a.sinPromo * 0.85 ? 'var(--green)' : 'var(--orange)' }}> ({a.queda >= a.sinPromo ? '+' : ''}{pct(a.queda / a.sinPromo - 1)})</span>}
                </div>
              </div>
            )
          })}
        </div>
        {aviso && <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 8 }}>{aviso}</div>}
      </Tarjeta>
    </div>
  )
}
