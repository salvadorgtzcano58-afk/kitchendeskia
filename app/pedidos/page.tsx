'use client'
import { useEffect, useState } from 'react'
import Sidebar from '@/components/Sidebar'
import { createBrowserClient } from '@supabase/ssr'

const supabase = createBrowserClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)

type Producto = { id: string; nombre: string; categoria: string; stock_actual: number; activo?: boolean }
type Item = { producto: Producto; cantidad: number; modificadores?: string[] }

export default function PedidosPage() {
  const [productos, setProductos] = useState<Producto[]>([])
  const [preciosCanal, setPreciosCanal] = useState<{producto_id:string; canal:string; precio:number}[]>([])
  const [categoriaSel, setCategoriaSel] = useState<string | null>(null)
  const [items, setItems] = useState<Item[]>([])
  // numero_orden se genera en la base de datos automáticamente para canal 'local'
  const [numeroGato, setNumeroGato] = useState<number | undefined>(undefined) // kept for backward-compat UI, not sent to DB
  const [metodoPago, setMetodoPago] = useState<'efectivo'|'tarjeta'|'transferencia'|'terminal'>('efectivo')
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    supabase.from('productos').select('id, nombre, categoria, stock_actual, activo').eq('activo', true).order('nombre')
      .then(({ data }) => { if (data) setProductos(data) })
    supabase.from('precios_canal').select('producto_id, canal, precio').then(({ data }) => { if (data) setPreciosCanal(data) })
  }, [])

  const categorias = Array.from(new Set(productos.map(p => p.categoria))).sort()

  const getPrecio = (prod: Producto) => {
    const pc = preciosCanal.find(p => p.producto_id === prod.id && p.canal === 'whatsapp')
    return pc?.precio ?? 0
  }

  const agregar = (prod: Producto) => {
    setItems(prev => {
      const ex = prev.find(i => i.producto.id === prod.id && (!i.modificadores || i.modificadores.length===0))
      if (ex) return prev.map(i => i.producto.id === prod.id && (!i.modificadores || i.modificadores.length===0) ? { ...i, cantidad: i.cantidad + 1 } : i)
      return [...prev, { producto: prod, cantidad: 1 }]
    })
  }

  const quitar = (idx: number) => setItems(prev => prev.filter((_, i) => i !== idx))
  const cambiarCantidad = (idx:number, delta:number) => setItems(prev => prev.map((it,i) => i===idx ? { ...it, cantidad: Math.max(1, it.cantidad + delta) } : it))

  const total = items.reduce((a,i) => a + getPrecio(i.producto) * i.cantidad, 0)

  const agregarModificadores = (idx:number, texto:string) => {
    const mods = texto.split(',').map(s => s.trim()).filter(Boolean)
    setItems(prev => prev.map((it,i) => i===idx ? { ...it, modificadores: mods } : it))
  }

  const confirmar = async () => {
    if (items.length === 0) return
    setGuardando(true)
    const { data: pedido, error: pedidoErr } = await supabase.from('pedidos').insert({
      canal: 'local', cliente_nombre: 'Mostrador', total, estado: 'entregado', metodo_pago: metodoPago,
    }).select().single()
    if (pedidoErr || !pedido) {
      console.error('Error insertando pedido', pedidoErr)
      setGuardando(false)
      return
    }

    const itemsToInsert = items.flatMap(it => {
      return [{
        pedido_id: pedido.id,
        producto_id: it.producto.id,
        producto_nombre: it.producto.nombre,
        cantidad: it.cantidad,
        precio_unitario: getPrecio(it.producto),
        modificadores: it.modificadores ?? null,
      }]
    })

    const { error: itemsErr } = await supabase.from('pedido_items').insert(itemsToInsert)
    if (itemsErr) console.error('Error insertando items', itemsErr)

    // refrescar
    const { data: productosAct } = await supabase.from('productos').select('id, nombre, categoria, stock_actual, activo').eq('activo', true).order('nombre')
    if (productosAct) setProductos(productosAct)

    setItems([])
    setNumeroGato(undefined)
    setGuardando(false)
  }

  return (
    <div style={{ display:'flex', height:'100vh', overflow:'hidden' }}>
      <Sidebar />
      <main style={{ flex:1, display:'flex', flexDirection:'column' }}>
        <div style={{ padding:16, borderBottom:'1px solid var(--border)', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
          <div style={{ fontWeight:700 }}>Pedidos (Local)</div>
          <div style={{ display:'flex', gap:8, alignItems:'center' }}>
            <select value={metodoPago} onChange={e => setMetodoPago(e.target.value as any)} style={{ padding:8, borderRadius:8, border:'1px solid var(--border)' }}>
              <option value='efectivo'>Efectivo</option>
              <option value='tarjeta'>Tarjeta</option>
              <option value='transferencia'>Transferencia</option>
              <option value='terminal'>Terminal</option>
            </select>
            <button onClick={confirmar} disabled={guardando} style={{ padding:'8px 14px', borderRadius:8, background:'var(--accent)', border:'none', cursor:'pointer', fontWeight:700 }}>Confirmar ${total}</button>
          </div>
        </div>

        <div style={{ display:'grid', gridTemplateColumns:'220px 1fr 360px', gap:12, padding:16, alignItems:'start', overflow:'hidden' }}>
          {/* Categorías */}
          <div style={{ overflowY:'auto', height:'calc(100vh - 90px)' }}>
            <div style={{ fontSize:11, color:'var(--text3)', marginBottom:8 }}>Categorías</div>
            <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
              <button onClick={() => setCategoriaSel(null)} style={{ textAlign:'left', padding:8, borderRadius:8, border:'1px solid var(--border)', background: categoriaSel===null ? 'var(--accent-dim)' : 'transparent' }}>Todas</button>
              {categorias.map(c => (
                <button key={c} onClick={() => setCategoriaSel(c)} style={{ textAlign:'left', padding:8, borderRadius:8, border:'1px solid var(--border)', background: categoriaSel===c ? 'var(--accent-dim)' : 'transparent' }}>{c}</button>
              ))}
            </div>
          </div>

          {/* Grid de productos */}
          <div style={{ overflowY:'auto', height:'calc(100vh - 90px)' }}>
            <div style={{ fontSize:11, color:'var(--text3)', marginBottom:8 }}>Productos</div>
            <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill, minmax(160px, 1fr))', gap:10 }}>
              {productos.filter(p => categoriaSel ? p.categoria === categoriaSel : true).map(p => (
                <div key={p.id} style={{ background:'var(--surface)', border:'1px solid var(--border)', borderRadius:10, padding:10, display:'flex', flexDirection:'column', justifyContent:'space-between' }}>
                  <div>
                    <div style={{ fontSize:13, fontWeight:600 }}>{p.nombre}</div>
                    <div style={{ fontSize:11, color:'var(--text3)', marginTop:6 }}>{p.stock_actual} pzas</div>
                  </div>
                  <div style={{ display:'flex', gap:8, marginTop:8, alignItems:'center' }}>
                    <div style={{ fontWeight:700 }}>${getPrecio(p)}</div>
                    <button onClick={() => agregar(p)} style={{ marginLeft:'auto', padding:'6px 10px', borderRadius:8, background:'var(--accent-dim)', border:'1px solid rgba(200,241,53,0.3)', cursor:'pointer' }}>Agregar</button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Orden en construcción */}
          <div style={{ overflowY:'auto', height:'calc(100vh - 90px)', background:'var(--surface)', border:'1px solid var(--border)', borderRadius:10, padding:12, display:'flex', flexDirection:'column', gap:8 }}>
            <div style={{ fontSize:12, fontWeight:700 }}>Orden</div>
            <div style={{ display:'flex', gap:8, flexDirection:'column' }}>
              {items.length === 0 && <div style={{ color:'var(--text3)' }}>No hay items</div>}
              {items.map((it, idx) => (
                <div key={idx} style={{ display:'flex', gap:8, alignItems:'center', borderBottom:'1px dashed var(--border)', paddingBottom:8 }}>
                  <div style={{ flex:1 }}>
                    <div style={{ fontWeight:600 }}>{it.producto.nombre}</div>
                    {it.modificadores && it.modificadores.length > 0 && <div style={{ fontSize:12, color:'var(--text3)' }}>{it.modificadores.join(', ')}</div>}
                  </div>
                  <div style={{ display:'flex', gap:6, alignItems:'center' }}>
                    <button onClick={() => cambiarCantidad(idx, -1)} style={{ padding:6 }}>−</button>
                    <div>{it.cantidad}</div>
                    <button onClick={() => cambiarCantidad(idx, +1)} style={{ padding:6 }}>+</button>
                    <button onClick={() => quitar(idx)} style={{ padding:6 }}>🗑</button>
                  </div>
                  <div style={{ width:120 }}>
                    <input placeholder='Modificadores (a,b)' defaultValue={(it.modificadores || []).join(', ')} onBlur={e => agregarModificadores(idx, e.target.value)} style={{ width:'100%', padding:6, borderRadius:6, border:'1px solid var(--border)' }} />
                  </div>
                </div>
              ))}
            </div>

            <div style={{ marginTop:'auto', display:'flex', flexDirection:'column', gap:8 }}>
              <div style={{ display:'flex', justifyContent:'space-between', fontWeight:700 }}>
                <div>Total</div>
                <div>${total}</div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}
