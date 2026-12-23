'use client'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Pagina, Tarjeta, Dato, Btn, Chip, Barra, Aviso, inputStyle, th, td } from '@/components/kd/ui'
import {
  supabase, hoyLocal, diaSemana, fechaLarga, sumarDias, money, resumir, cargarConfig, PAGO_LABEL, CANAL_LABEL, DIAS_CORTO, CONFIG_DEFAULT,
  type VentaDetalle, type ProductoKD, type MetaDia, type Config, type Gasto, type Corte,
} from '@/lib/kd'

export default function CortesPage() {
  const [fecha, setFecha] = useState(hoyLocal())
  const [ventas, setVentas] = useState<VentaDetalle[]>([])
  const [gastos, setGastos] = useState<Gasto[]>([])
  const [productos, setProductos] = useState<ProductoKD[]>([])
  const [metas, setMetas] = useState<MetaDia[]>([])
  const [cfg, setCfg] = useState<Config>(CONFIG_DEFAULT)
  const [guardado, setGuardado] = useState<Corte | null>(null)
  const [historial, setHistorial] = useState<Corte[]>([])
  const [otras, setOtras] = useState<{ canal: string; total: number }[]>([])

  const [fondo, setFondo] = useState('')
  const [contado, setContado] = useState('')
  const [notas, setNotas] = useState('')
  const [nuevoGasto, setNuevoGasto] = useState({ concepto: '', monto: '', pagado_con: 'efectivo' as 'efectivo' | 'otro' })
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null)

  useEffect(() => {
    supabase.from('kd_productos').select('*').then(({ data }) => setProductos((data ?? []) as ProductoKD[]))
    supabase.from('kd_metas_dia').select('*').then(({ data }) => setMetas((data ?? []) as MetaDia[]))
    cargarConfig().then(setCfg)
  }, [])

  const cargarHistorial = useCallback(() => {
    supabase.from('kd_cortes').select('*').order('fecha', { ascending: false }).limit(31).then(({ data }) => setHistorial((data ?? []) as Corte[]))
  }, [])

  const cargar = useCallback(async () => {
    setAviso(null)
    const [v, g, c, p] = await Promise.all([
      supabase.from('kd_ventas_detalle').select('*').eq('fecha', fecha),
      supabase.from('kd_gastos').select('*').eq('fecha', fecha).order('created_at'),
      supabase.from('kd_cortes').select('*').eq('fecha', fecha).maybeSingle(),
      // Pedidos del día registrados fuera de la caja (corte de turno de siempre, tianguis, WhatsApp)
      supabase.from('pedidos').select('id, canal, total').gte('created_at', `${fecha}T00:00:00-06:00`).lt('created_at', `${sumarDias(fecha, 1)}T00:00:00-06:00`),
    ])
    const filas = (v.data ?? []) as VentaDetalle[]
    setVentas(filas)
    setGastos((g.data ?? []) as Gasto[])
    const corte = (c.data ?? null) as Corte | null
    setGuardado(corte)
    setFondo(corte ? String(corte.fondo_caja) : '')
    setContado(corte ? String(corte.efectivo_contado) : '')
    setNotas(corte?.notas ?? '')
    const enCaja = new Set(filas.map(f => f.pedido_id))
    const m: Record<string, number> = {}
    for (const pd of (p.data ?? []) as { id: string; canal: string; total: number }[]) {
      if (enCaja.has(String(pd.id))) continue
      m[pd.canal] = (m[pd.canal] ?? 0) + Number(pd.total)
    }
    setOtras(Object.entries(m).map(([canal, total]) => ({ canal, total })))
  }, [fecha])

  useEffect(() => { cargar(); cargarHistorial() }, [cargar, cargarHistorial])

  const r = useMemo(() => resumir(ventas, productos, cfg), [ventas, productos, cfg])
  const meta = metas.find(m => m.dia_semana === diaSemana(fecha))
  const gastosTotal = gastos.reduce((a, g) => a + Number(g.monto), 0)
  const gastosEfectivo = gastos.filter(g => g.pagado_con === 'efectivo').reduce((a, g) => a + Number(g.monto), 0)
  const fondoNum = fondo === '' ? (cfg.fondo_caja ?? 0) : Number(fondo)
  const ventaEfectivo = r.porPago['efectivo'] ?? 0
  const esperado = fondoNum + ventaEfectivo - gastosEfectivo
  const contadoNum = contado === '' ? NaN : Number(contado)
  const diferencia = isNaN(contadoNum) ? null : contadoNum - esperado
  const ventaApps = ['uber_eats', 'rappi', 'didi_food'].reduce((a, c) => a + (r.porCanal[c] ?? 0), 0)

  const agregarGasto = async () => {
    const monto = Number(nuevoGasto.monto)
    if (!nuevoGasto.concepto.trim() || !(monto > 0)) return
    const { error } = await supabase.from('kd_gastos').insert({ fecha, concepto: nuevoGasto.concepto.trim(), monto, pagado_con: nuevoGasto.pagado_con })
    if (error) { setAviso({ tipo: 'error', texto: error.message }); return }
    setNuevoGasto({ concepto: '', monto: '', pagado_con: 'efectivo' })
    cargar()
  }
  const quitarGasto = async (id: string) => { await supabase.from('kd_gastos').delete().eq('id', id); cargar() }

  const guardar = async () => {
    if (isNaN(contadoNum)) { setAviso({ tipo: 'error', texto: 'Cuenta el efectivo de la caja y escríbelo antes de guardar.' }); return }
    const fila = {
      fecha, fondo_caja: fondoNum, efectivo_contado: contadoNum, efectivo_esperado: round2(esperado), diferencia: round2(contadoNum - esperado),
      venta_total: round2(r.venta), venta_efectivo: round2(ventaEfectivo), venta_terminal: round2(r.porPago['terminal'] ?? 0),
      venta_transferencia: round2(r.porPago['transferencia'] ?? 0), venta_apps: round2(ventaApps),
      comisiones: round2(r.comisiones), costo_insumos: round2(r.costo), gastos_dia: round2(gastosTotal),
      utilidad: round2(r.utilidad - gastosTotal), pedidos: r.pedidos, ramen: r.ramen, panes: r.panes,
      meta_ramen: meta?.meta_ramen ?? 0, meta_venta: meta?.meta_venta ?? 0, notas: notas || null,
    }
    const { error } = await supabase.from('kd_cortes').upsert(fila, { onConflict: 'fecha' })
    if (error) { setAviso({ tipo: 'error', texto: error.message }); return }
    setAviso({ tipo: 'ok', texto: guardado ? 'Corte actualizado.' : 'Corte guardado.' })
    cargar(); cargarHistorial()
  }

  return (
    <Pagina
      titulo="Corte de caja del día"
      subtitulo={<span>{fechaLarga(fecha)}{guardado ? ' · ya tiene corte guardado' : ''}</span>}
      acciones={
        <>
          <Btn onClick={() => setFecha(sumarDias(fecha, -1))}>←</Btn>
          <input type="date" value={fecha} onChange={e => e.target.value && setFecha(e.target.value)} style={inputStyle} />
          <Btn onClick={() => setFecha(sumarDias(fecha, 1))} disabled={fecha >= hoyLocal()}>→</Btn>
          {fecha < hoyLocal() && <Btn tipo="suave" onClick={() => location.assign(`/caja?fecha=${fecha}`)}>+ Ventas de este día</Btn>}
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
          <Dato valor={money(r.venta)} etiqueta={`Venta / meta ${money(meta?.meta_venta ?? 0)}`} detalle={<Barra valor={r.venta} meta={meta?.meta_venta ?? 0} />} />
          <Dato valor={<>{r.ramen}<span style={{ fontSize: 13, color: 'var(--text3)' }}> / {meta?.meta_ramen ?? 0}</span></>} etiqueta="Ramen / meta" detalle={<Barra valor={r.ramen} meta={meta?.meta_ramen ?? 0} />} />
          <Dato valor={r.panes} etiqueta="Panes" />
          <Dato valor={r.pedidos} etiqueta="Pedidos" />
          <Dato valor={money(r.utilidad - gastosTotal)} etiqueta="Te queda hoy (con gastos)" color={r.utilidad - gastosTotal >= 0 ? 'var(--green)' : 'var(--red)'} />
        </div>

        {otras.length > 0 && (
          <Aviso>
            Además hubo ventas registradas fuera de la caja: {otras.map(o => `${CANAL_LABEL[o.canal] ?? o.canal} ${money(o.total)}`).join(' · ')}. No entran en este corte porque no tienen receta ni costo.
          </Aviso>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16, alignItems: 'start' }}>
          <Tarjeta titulo="Ventas por forma de pago">
            {(['efectivo', 'terminal', 'transferencia', 'tarjeta'] as const).map(m => (
              <div key={m} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)', fontSize: 13 }}>
                <span style={{ color: 'var(--text2)' }}>{PAGO_LABEL[m]}</span><b>{money(r.porPago[m] ?? 0, 2)}</b>
              </div>
            ))}
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0 0', fontSize: 13 }}>
              <span style={{ color: 'var(--text2)' }}>Insumos usados</span><span style={{ color: 'var(--red)' }}>-{money(r.costo, 2)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', fontSize: 13 }}>
              <span style={{ color: 'var(--text2)' }}>Comisiones (Clip y apps)</span><span style={{ color: 'var(--red)' }}>-{money(r.comisiones, 2)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 0', fontSize: 13 }}>
              <span style={{ color: 'var(--text2)' }}>IVA</span><span style={{ color: 'var(--red)' }}>-{money(r.iva, 2)}</span>
            </div>
          </Tarjeta>

          <Tarjeta titulo="Gastos del día">
            <div style={{ display: 'flex', gap: 6, marginBottom: 10, flexWrap: 'wrap' }}>
              <input value={nuevoGasto.concepto} onChange={e => setNuevoGasto(g => ({ ...g, concepto: e.target.value }))} placeholder="Concepto (ej. hielo, gas)" style={{ ...inputStyle, flex: 1, minWidth: 120 }} />
              <input value={nuevoGasto.monto} onChange={e => setNuevoGasto(g => ({ ...g, monto: e.target.value }))} placeholder="$" type="number" style={{ ...inputStyle, width: 80 }}
                onKeyDown={e => e.key === 'Enter' && agregarGasto()} />
              <Btn tipo="primario" onClick={agregarGasto}>+</Btn>
            </div>
            <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
              <Chip activo={nuevoGasto.pagado_con === 'efectivo'} onClick={() => setNuevoGasto(g => ({ ...g, pagado_con: 'efectivo' }))}>Salió de la caja</Chip>
              <Chip activo={nuevoGasto.pagado_con === 'otro'} onClick={() => setNuevoGasto(g => ({ ...g, pagado_con: 'otro' }))}>Pagado con otra cosa</Chip>
            </div>
            {gastos.length === 0 ? <div style={{ fontSize: 12, color: 'var(--text3)' }}>Sin gastos.</div> : gastos.map(g => (
              <div key={g.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, padding: '5px 0', borderBottom: '1px solid var(--border)' }}>
                <span>{g.concepto}{g.pagado_con === 'otro' && <span style={{ color: 'var(--text3)' }}> · no salió de caja</span>}</span>
                <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <span style={{ color: 'var(--red)' }}>-{money(Number(g.monto), 2)}</span>
                  <button onClick={() => quitarGasto(g.id)} style={{ background: 'none', border: 'none', color: 'var(--text3)', cursor: 'pointer' }}>✕</button>
                </span>
              </div>
            ))}
            {gastos.length > 0 && <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, fontWeight: 700, marginTop: 8 }}><span>Total</span><span style={{ color: 'var(--red)' }}>-{money(gastosTotal, 2)}</span></div>}
          </Tarjeta>

          <Tarjeta titulo="Arqueo de efectivo">
            <Fila etiqueta="Fondo de caja">
              <input type="number" value={fondo} placeholder={String(cfg.fondo_caja ?? 0)} onChange={e => setFondo(e.target.value)} style={{ ...inputStyle, width: 110, textAlign: 'right' }} />
            </Fila>
            <Fila etiqueta="+ Ventas en efectivo"><b>{money(ventaEfectivo, 2)}</b></Fila>
            <Fila etiqueta="− Gastos que salieron de la caja"><b style={{ color: 'var(--red)' }}>{money(gastosEfectivo, 2)}</b></Fila>
            <Fila etiqueta="= Debe haber"><b style={{ fontSize: 16 }}>{money(esperado, 2)}</b></Fila>
            <Fila etiqueta="Efectivo contado">
              <input type="number" value={contado} onChange={e => setContado(e.target.value)} placeholder="$" style={{ ...inputStyle, width: 110, textAlign: 'right', border: '1px solid var(--accent)' }} />
            </Fila>
            {diferencia !== null && (
              <div style={{ marginTop: 10 }}>
                <Aviso tipo={Math.abs(diferencia) < 1 ? 'ok' : 'error'}>
                  {Math.abs(diferencia) < 1 ? 'Cuadra la caja.' : diferencia > 0 ? `Sobran ${money(diferencia, 2)}.` : `Faltan ${money(-diferencia, 2)}.`}
                </Aviso>
              </div>
            )}
            <textarea value={notas} onChange={e => setNotas(e.target.value)} placeholder="Notas del día (fallas, lo que se acabó, qué ajustar)" rows={3}
              style={{ ...inputStyle, width: '100%', marginTop: 12, resize: 'vertical' }} />
            <Btn tipo="primario" onClick={guardar} style={{ width: '100%', marginTop: 12, padding: 12 }}>{guardado ? 'Actualizar corte' : 'Guardar corte del día'}</Btn>
            {aviso && <div style={{ marginTop: 10 }}><Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso></div>}
          </Tarjeta>
        </div>

        <Tarjeta titulo="Cortes anteriores">
          {historial.length === 0 ? <div style={{ fontSize: 12, color: 'var(--text3)' }}>Todavía no hay cortes guardados.</div> : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead><tr>
                  <th style={th}>Día</th><th style={th}>Ramen</th><th style={th}>Panes</th><th style={th}>Venta</th>
                  <th style={th}>Te quedó</th><th style={th}>Caja</th><th style={th}>Notas</th>
                </tr></thead>
                <tbody>
                  {historial.map(h => (
                    <tr key={h.id} onClick={() => setFecha(h.fecha)} style={{ cursor: 'pointer' }}>
                      <td style={td}>{DIAS_CORTO[diaSemana(h.fecha)]} {h.fecha.slice(8)}/{h.fecha.slice(5, 7)}</td>
                      <td style={{ ...td, fontWeight: 700, color: h.meta_ramen && h.ramen >= h.meta_ramen ? 'var(--green)' : 'var(--text)' }}>{h.ramen}<span style={{ color: 'var(--text3)', fontWeight: 400 }}> / {h.meta_ramen}</span></td>
                      <td style={td}>{h.panes}</td>
                      <td style={td}>{money(Number(h.venta_total))}</td>
                      <td style={{ ...td, color: Number(h.utilidad) >= 0 ? 'var(--green)' : 'var(--red)' }}>{money(Number(h.utilidad))}</td>
                      <td style={{ ...td, color: Math.abs(Number(h.diferencia)) < 1 ? 'var(--text3)' : 'var(--red)' }}>{Math.abs(Number(h.diferencia)) < 1 ? 'Cuadró' : money(Number(h.diferencia))}</td>
                      <td style={{ ...td, color: 'var(--text3)', maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h.notas}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Tarjeta>
      </div>
    </Pagina>
  )
}

const round2 = (n: number) => Math.round(n * 100) / 100

function Fila({ etiqueta, children }: { etiqueta: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '7px 0', borderBottom: '1px solid var(--border)', fontSize: 13 }}>
      <span style={{ color: 'var(--text2)' }}>{etiqueta}</span>{children}
    </div>
  )
}
