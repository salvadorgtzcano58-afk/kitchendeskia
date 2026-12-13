'use client'
import { useEffect, useMemo, useState } from 'react'
import { Pagina, Tarjeta, Dato, Barra, Btn, Pestanas, Aviso, inputStyle, th, td } from '@/components/kd/ui'
import {
  supabase, hoyLocal, diaSemana, inicioMes, finMes, sumarDias, fechaLarga, money, pct, resumir, cargarConfig,
  CANAL_LABEL, PAGO_LABEL, DIAS, DIAS_CORTO, CONFIG_DEFAULT,
  type VentaDetalle, type ProductoKD, type MetaDia, type Config, type ConfigFila, type Gasto,
} from '@/lib/kd'

type Vista = 'hoy' | 'mes' | 'ajustes'

export default function MetasPage() {
  const [vista, setVista] = useState<Vista>('hoy')
  const [fecha, setFecha] = useState(hoyLocal())
  const [ventas, setVentas] = useState<VentaDetalle[]>([])
  const [gastos, setGastos] = useState<Gasto[]>([])
  const [productos, setProductos] = useState<ProductoKD[]>([])
  const [metas, setMetas] = useState<MetaDia[]>([])
  const [cfg, setCfg] = useState<Config>(CONFIG_DEFAULT)
  const [cargando, setCargando] = useState(true)

  const desde = inicioMes(fecha)
  const hasta = finMes(fecha)

  useEffect(() => {
    supabase.from('kd_productos').select('*').then(({ data }) => setProductos((data ?? []) as ProductoKD[]))
    supabase.from('kd_metas_dia').select('*').order('dia_semana').then(({ data }) => setMetas((data ?? []) as MetaDia[]))
    cargarConfig().then(setCfg)
  }, [])

  useEffect(() => {
    setCargando(true)
    Promise.all([
      supabase.from('kd_ventas_detalle').select('*').gte('fecha', desde).lte('fecha', hasta).order('created_at'),
      supabase.from('kd_gastos').select('*').gte('fecha', desde).lte('fecha', hasta),
    ]).then(([v, g]) => {
      setVentas((v.data ?? []) as VentaDetalle[])
      setGastos((g.data ?? []) as Gasto[])
      setCargando(false)
    })
  }, [desde, hasta])

  const metaDe = (f: string) => metas.find(m => m.dia_semana === diaSemana(f))

  return (
    <Pagina
      titulo="Metas y resultados"
      subtitulo="Lo que vendes, lo que te queda y qué tan cerca vas de la meta"
      acciones={
        <>
          <Pestanas<Vista> valor={vista} onCambio={setVista} opciones={[{ id: 'hoy', label: 'Día' }, { id: 'mes', label: 'Mes' }, { id: 'ajustes', label: 'Metas y gastos' }]} />
          {vista !== 'ajustes' && <input type="date" value={fecha} onChange={e => e.target.value && setFecha(e.target.value)} style={inputStyle} />}
        </>
      }
    >
      {cargando && vista !== 'ajustes' ? <div style={{ color: 'var(--text3)', fontSize: 12 }}>Cargando…</div> : (
        vista === 'hoy' ? <VistaDia fecha={fecha} ventas={ventas.filter(v => v.fecha === fecha)} gastos={gastos.filter(g => g.fecha === fecha)} productos={productos} meta={metaDe(fecha)} cfg={cfg} />
        : vista === 'mes' ? <VistaMes fecha={fecha} ventas={ventas} gastos={gastos} productos={productos} metas={metas} cfg={cfg} />
        : <Ajustes metas={metas} setMetas={setMetas} onConfig={() => cargarConfig().then(setCfg)} />
      )}
    </Pagina>
  )
}

function VistaDia({ fecha, ventas, gastos, productos, meta, cfg }: {
  fecha: string; ventas: VentaDetalle[]; gastos: Gasto[]; productos: ProductoKD[]; meta?: MetaDia; cfg: Config
}) {
  const r = useMemo(() => resumir(ventas, productos, cfg), [ventas, productos, cfg])
  const gastosDia = gastos.reduce((a, g) => a + Number(g.monto), 0)
  const ramenes = productos.filter(p => p.tipo === 'ramen').sort((a, b) => a.orden - b.orden)
  const maxRamen = Math.max(1, ...ramenes.map(p => r.porProducto[p.clave]?.cantidad ?? 0))
  const conPromo = ventas.filter(v => v.promo).length

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ fontSize: 13, color: 'var(--text2)' }}>{fechaLarga(fecha)}{meta?.abierto === false ? ' · día de descanso' : ''}</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
        <Dato valor={<>{r.ramen}<span style={{ fontSize: 13, color: 'var(--text3)' }}> / {meta?.meta_ramen ?? 0}</span></>} etiqueta="Ramen vendidos / meta"
          color={meta && r.ramen >= meta.meta_ramen && meta.meta_ramen > 0 ? 'var(--green)' : 'var(--accent)'}
          detalle={<Barra valor={r.ramen} meta={meta?.meta_ramen ?? 0} />} />
        <Dato valor={money(r.venta)} etiqueta={`Venta / meta ${money(meta?.meta_venta ?? 0)}`} detalle={<Barra valor={r.venta} meta={meta?.meta_venta ?? 0} />} />
        <Dato valor={money(r.utilidad)} etiqueta="Te queda de las ventas" color="var(--green)" detalle={`Food cost ${pct(r.venta ? r.costo / r.venta : NaN)}`} />
        <Dato valor={money(r.utilidad - gastosDia)} etiqueta="Después de gastos del día" color={r.utilidad - gastosDia >= 0 ? 'var(--green)' : 'var(--red)'} detalle={`Gastos: ${money(gastosDia)}`} />
        <Dato valor={r.pedidos} etiqueta="Pedidos" detalle={`Ticket promedio ${money(r.pedidos ? r.venta / r.pedidos : 0)}`} />
        <Dato valor={r.panes} etiqueta="Panes vendidos" />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
        <Tarjeta titulo="Ramen por sabor">
          {ramenes.map(p => {
            const n = r.porProducto[p.clave]?.cantidad ?? 0
            return (
              <div key={p.clave} style={{ marginBottom: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}><span>{p.nombre}</span><b>{n}</b></div>
                <Barra valor={n} meta={maxRamen} color="var(--accent)" />
              </div>
            )
          })}
        </Tarjeta>
        <Tarjeta titulo="De dónde vino la venta">
          {Object.keys(r.porCanal).length === 0 && <div style={{ fontSize: 12, color: 'var(--text3)' }}>Sin ventas.</div>}
          {Object.entries(r.porCanal).map(([c, v]) => (
            <div key={c} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '4px 0' }}><span>{CANAL_LABEL[c] ?? c}</span><b>{money(v)}</b></div>
          ))}
          <div style={{ height: 1, background: 'var(--border)', margin: '8px 0' }} />
          {Object.entries(r.porPago).map(([m, v]) => (
            <div key={m} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '4px 0', color: 'var(--text2)' }}><span>{PAGO_LABEL[m] ?? m}</span><span>{money(v)}</span></div>
          ))}
          {conPromo > 0 && <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 8 }}>{conPromo} línea{conPromo > 1 ? 's' : ''} con promo</div>}
        </Tarjeta>
        <Tarjeta titulo="Cómo se reparte la venta">
          {[
            ['Venta', r.venta, 'var(--text)'],
            ['Insumos', -r.costo, 'var(--red)'],
            ['IVA', -r.iva, 'var(--text2)'],
            ['Comisiones (Clip y apps)', -r.comisiones, 'var(--text2)'],
            ['Te queda', r.utilidad, 'var(--green)'],
          ].map(([l, v, c]) => (
            <div key={l as string} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, padding: '5px 0', borderBottom: '1px solid var(--border)' }}>
              <span style={{ color: 'var(--text2)' }}>{l}</span><b style={{ color: c as string }}>{money(v as number)}</b>
            </div>
          ))}
        </Tarjeta>
      </div>
    </div>
  )
}

function VistaMes({ fecha, ventas, gastos, productos, metas, cfg }: {
  fecha: string; ventas: VentaDetalle[]; gastos: Gasto[]; productos: ProductoKD[]; metas: MetaDia[]; cfg: Config
}) {
  const hoy = hoyLocal()
  const desde = inicioMes(fecha), hasta = finMes(fecha)
  const r = useMemo(() => resumir(ventas, productos, cfg), [ventas, productos, cfg])
  const gastosVar = gastos.reduce((a, g) => a + Number(g.monto), 0)
  const necesita = (cfg.gastos_negocio_mes ?? 0) + (cfg.gastos_personales_mes ?? 0) + (cfg.margen_minimo_mes ?? 0)
  const lleva = r.utilidad - gastosVar
  const falta = Math.max(necesita - lleva, 0)

  const dias: string[] = []
  for (let d = desde; d <= hasta; d = sumarDias(d, 1)) dias.push(d)
  const abierto = (d: string) => metas.find(m => m.dia_semana === diaSemana(d))?.abierto !== false
  const restantes = dias.filter(d => d >= hoy && abierto(d)).length
  const utilPorRamen = r.ramen > 0 ? r.utilidad / r.ramen : 128
  const ramenPorDia = restantes > 0 ? Math.ceil(falta / utilPorRamen / restantes) : 0

  const filas = dias.filter(d => d <= hoy || ventas.some(v => v.fecha === d)).map(d => {
    const rd = resumir(ventas.filter(v => v.fecha === d), productos, cfg)
    const m = metas.find(x => x.dia_semana === diaSemana(d))
    return { d, rd, m }
  }).reverse()

  const metaMesRamen = dias.reduce((a, d) => a + (metas.find(m => m.dia_semana === diaSemana(d))?.meta_ramen ?? 0), 0)
  const metaMesVenta = dias.reduce((a, d) => a + Number(metas.find(m => m.dia_semana === diaSemana(d))?.meta_venta ?? 0), 0)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
        <Dato valor={money(r.venta)} etiqueta={`Venta del mes / meta ${money(metaMesVenta)}`} detalle={<Barra valor={r.venta} meta={metaMesVenta} />} />
        <Dato valor={<>{r.ramen}<span style={{ fontSize: 13, color: 'var(--text3)' }}> / {metaMesRamen}</span></>} etiqueta="Ramen del mes / meta" detalle={<Barra valor={r.ramen} meta={metaMesRamen} />} />
        <Dato valor={money(lleva)} etiqueta="Te queda (ya con gastos registrados)" color="var(--green)" detalle={`Gastos registrados: ${money(gastosVar)}`} />
        <Dato valor={money(necesita)} etiqueta="Lo que necesitan al mes" detalle="Gastos del negocio + personales + margen mínimo" />
      </div>

      <Tarjeta titulo="¿Vamos a llegar?">
        <div style={{ marginBottom: 10 }}><Barra valor={lleva} meta={necesita} /></div>
        {falta <= 0 ? (
          <Aviso tipo="ok">Ya cubrieron gastos, sueldos y el margen mínimo de este mes. Todo lo que venga es margen libre.</Aviso>
        ) : restantes > 0 ? (
          <div style={{ fontSize: 13, color: 'var(--text2)', lineHeight: 1.6 }}>
            Faltan <b style={{ color: 'var(--text)' }}>{money(falta)}</b> y quedan <b style={{ color: 'var(--text)' }}>{restantes}</b> días de servicio.
            Necesitan unos <b style={{ color: 'var(--accent)', fontSize: 15 }}>{ramenPorDia} ramen al día</b> (cada ramen les está dejando {money(utilPorRamen)} con todo y su pan).
          </div>
        ) : (
          <Aviso tipo="error">Este mes quedó {money(falta)} abajo de lo que necesitan.</Aviso>
        )}
        <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 8 }}>
          Lo que te queda no cuenta todavía la renta ni los sueldos: esos van en &quot;lo que necesitan al mes&quot;. Los gastos que anotas en el corte sí se restan.
        </div>
      </Tarjeta>

      <Tarjeta titulo="Día por día">
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr>
              <th style={th}>Día</th><th style={th}>Ramen</th><th style={th}>Meta</th><th style={th}>Panes</th>
              <th style={th}>Venta</th><th style={th}>Te queda</th><th style={th}></th>
            </tr></thead>
            <tbody>
              {filas.map(({ d, rd, m }) => (
                <tr key={d}>
                  <td style={td}>{DIAS_CORTO[diaSemana(d)]} {Number(d.slice(8))}</td>
                  <td style={{ ...td, fontWeight: 700 }}>{rd.ramen}</td>
                  <td style={{ ...td, color: 'var(--text3)' }}>{m?.abierto === false ? 'cerrado' : m?.meta_ramen ?? '—'}</td>
                  <td style={td}>{rd.panes}</td>
                  <td style={td}>{money(rd.venta)}</td>
                  <td style={{ ...td, color: 'var(--green)' }}>{money(rd.utilidad)}</td>
                  <td style={td}>{m && m.abierto && m.meta_ramen > 0 ? (rd.ramen >= m.meta_ramen ? '✅' : d < hoy ? '—' : '') : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Tarjeta>
    </div>
  )
}

function Ajustes({ metas, setMetas, onConfig }: { metas: MetaDia[]; setMetas: (m: MetaDia[]) => void; onConfig: () => void }) {
  const [filas, setFilas] = useState<ConfigFila[]>([])
  const [borrador, setBorrador] = useState<MetaDia[]>(metas)
  const [aviso, setAviso] = useState('')

  useEffect(() => { setBorrador(metas) }, [metas])
  useEffect(() => { supabase.from('kd_config').select('*').order('clave').then(({ data }) => setFilas((data ?? []) as ConfigFila[])) }, [])

  const guardar = async () => {
    const { error: e1 } = await supabase.from('kd_metas_dia').upsert(borrador.map(m => ({ ...m, meta_ramen: Number(m.meta_ramen), meta_venta: Number(m.meta_venta) })))
    const { error: e2 } = await supabase.from('kd_config').upsert(filas.map(f => ({ ...f, valor: Number(f.valor) })))
    if (e1 || e2) { setAviso('No se guardó: ' + (e1?.message ?? e2?.message)); return }
    setMetas(borrador); onConfig(); setAviso('Guardado.')
  }

  const esPorcentaje = (clave: string) => ['iva', 'comision_terminal', 'comision_apps'].includes(clave)

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16, alignItems: 'start' }}>
      <Tarjeta titulo="Meta por día de la semana">
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>Día</th><th style={th}>Abre</th><th style={th}>Ramen</th><th style={th}>Venta</th></tr></thead>
          <tbody>
            {[2, 3, 4, 5, 6, 0, 1].map(d => {
              const m = borrador.find(x => x.dia_semana === d) ?? { dia_semana: d, abierto: false, meta_ramen: 0, meta_venta: 0 }
              const set = (c: Partial<MetaDia>) => setBorrador(prev => {
                const otros = prev.filter(x => x.dia_semana !== d)
                return [...otros, { ...m, ...c }]
              })
              return (
                <tr key={d}>
                  <td style={td}>{DIAS[d]}</td>
                  <td style={td}><input type="checkbox" checked={m.abierto} onChange={e => set({ abierto: e.target.checked })} /></td>
                  <td style={td}><input type="number" value={m.meta_ramen} onChange={e => set({ meta_ramen: Number(e.target.value) })} style={{ ...inputStyle, width: 70 }} /></td>
                  <td style={td}><input type="number" value={m.meta_venta} onChange={e => set({ meta_venta: Number(e.target.value) })} style={{ ...inputStyle, width: 100 }} /></td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 8 }}>Vienen de tu plan diario (meses 1–3, cubrir gastos + margen mínimo).</div>
      </Tarjeta>
      <Tarjeta titulo="Gastos y comisiones">
        {filas.map(f => (
          <div key={f.clave} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 12 }}>{f.etiqueta}</div>
              {f.nota && <div style={{ fontSize: 10, color: 'var(--text3)' }}>{f.nota}</div>}
            </div>
            <input type="number" step="any"
              value={esPorcentaje(f.clave) ? +(Number(f.valor) * 100).toFixed(3) : f.valor}
              onChange={e => { const v = Number(e.target.value); setFilas(prev => prev.map(x => x.clave === f.clave ? { ...x, valor: esPorcentaje(f.clave) ? v / 100 : v } : x)) }}
              style={{ ...inputStyle, width: 100, textAlign: 'right' }} />
            <span style={{ fontSize: 11, color: 'var(--text3)', width: 14 }}>{esPorcentaje(f.clave) ? '%' : '$'}</span>
          </div>
        ))}
      </Tarjeta>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <Btn tipo="primario" onClick={guardar}>Guardar cambios</Btn>
        {aviso && <span style={{ fontSize: 12, color: 'var(--text2)' }}>{aviso}</span>}
      </div>
    </div>
  )
}
