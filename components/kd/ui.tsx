'use client'
// Piezas visuales compartidas de los módulos nuevos, con los mismos colores de la app.
import type { CSSProperties, ReactNode } from 'react'
import Sidebar from '@/components/Sidebar'

export function Pagina({ titulo, subtitulo, acciones, children }: {
  titulo: string; subtitulo?: ReactNode; acciones?: ReactNode; children: ReactNode
}) {
  return (
    <div style={{ display: 'flex', height: '100vh', overflow: 'hidden' }}>
      <Sidebar />
      <main style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', minWidth: 0 }}>
        <div style={{ padding: '14px 24px', borderBottom: '1px solid var(--border)', background: 'var(--surface)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 16 }}>{titulo}</div>
            {subtitulo && <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 1 }}>{subtitulo}</div>}
          </div>
          {acciones && <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>{acciones}</div>}
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: '16px 24px' }}>{children}</div>
      </main>
    </div>
  )
}

export function Tarjeta({ titulo, derecha, children, style }: { titulo?: ReactNode; derecha?: ReactNode; children: ReactNode; style?: CSSProperties }) {
  return (
    <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, padding: 16, ...style }}>
      {(titulo || derecha) && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 8 }}>
          <div style={{ fontSize: 10, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: 1 }}>{titulo}</div>
          {derecha}
        </div>
      )}
      {children}
    </div>
  )
}

export function Dato({ valor, etiqueta, color, detalle }: { valor: ReactNode; etiqueta: string; color?: string; detalle?: ReactNode }) {
  return (
    <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10, padding: '12px 14px', minWidth: 0 }}>
      <div style={{ fontSize: 22, fontWeight: 700, color: color ?? 'var(--text)', lineHeight: 1.1 }}>{valor}</div>
      <div style={{ fontSize: 10, color: 'var(--text3)', marginTop: 4 }}>{etiqueta}</div>
      {detalle && <div style={{ fontSize: 11, color: 'var(--text2)', marginTop: 4 }}>{detalle}</div>}
    </div>
  )
}

export function Barra({ valor, meta, color }: { valor: number; meta: number; color?: string }) {
  const p = meta > 0 ? Math.min(valor / meta, 1) : 0
  const c = color ?? (valor >= meta && meta > 0 ? 'var(--green)' : p >= 0.6 ? 'var(--accent)' : 'var(--orange)')
  return (
    <div style={{ height: 6, background: 'var(--surface3)', borderRadius: 3, overflow: 'hidden' }}>
      <div style={{ width: `${p * 100}%`, height: '100%', background: c, borderRadius: 3, transition: 'width 0.3s' }} />
    </div>
  )
}

type BtnTipo = 'primario' | 'secundario' | 'peligro' | 'suave'
export function Btn({ children, onClick, tipo = 'secundario', disabled, style, title, type }: {
  children: ReactNode; onClick?: () => void; tipo?: BtnTipo; disabled?: boolean; style?: CSSProperties; title?: string; type?: 'button' | 'submit'
}) {
  const estilos: Record<BtnTipo, CSSProperties> = {
    primario:   { background: 'var(--accent)', color: '#0e0f0c', border: 'none', fontWeight: 700 },
    secundario: { background: 'var(--surface2)', color: 'var(--text2)', border: '1px solid var(--border)' },
    peligro:    { background: 'rgba(255,92,77,0.15)', color: 'var(--red)', border: '1px solid rgba(255,92,77,0.3)', fontWeight: 600 },
    suave:      { background: 'var(--accent-dim)', color: 'var(--accent)', border: '1px solid rgba(200,241,53,0.3)', fontWeight: 600 },
  }
  return (
    <button type={type ?? 'button'} onClick={onClick} disabled={disabled} title={title}
      style={{ padding: '8px 14px', borderRadius: 8, fontSize: 12, cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.5 : 1, ...estilos[tipo], ...style }}>
      {children}
    </button>
  )
}

export function Chip({ activo, children, onClick, color, disabled, title }: {
  activo?: boolean; children: ReactNode; onClick?: () => void; color?: string; disabled?: boolean; title?: string
}) {
  const c = color ?? 'var(--accent)'
  return (
    <button type="button" onClick={onClick} disabled={disabled} title={title}
      style={{
        padding: '5px 10px', borderRadius: 6, fontSize: 11, fontWeight: 500, cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.4 : 1,
        background: activo ? 'rgba(200,241,53,0.12)' : 'var(--surface2)',
        color: activo ? c : 'var(--text2)',
        border: activo ? `1px solid ${c}` : '1px solid var(--border)',
      }}>
      {children}
    </button>
  )
}

export function Modal({ titulo, onCerrar, children, ancho = 520 }: { titulo: ReactNode; onCerrar: () => void; children: ReactNode; ancho?: number }) {
  return (
    <div onClick={onCerrar} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 200, padding: 16 }}>
      <div onClick={e => e.stopPropagation()} style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 14, padding: 22, width: ancho, maxWidth: '100%', maxHeight: '90vh', overflowY: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>{titulo}</div>
          <button onClick={onCerrar} style={{ background: 'none', border: 'none', color: 'var(--text3)', cursor: 'pointer', fontSize: 16 }}>✕</button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function Pestanas<T extends string>({ valor, opciones, onCambio }: { valor: T; opciones: { id: T; label: string }[]; onCambio: (v: T) => void }) {
  return (
    <div style={{ display: 'flex', gap: 4, background: 'var(--surface2)', padding: 3, borderRadius: 8, width: 'fit-content', flexWrap: 'wrap' }}>
      {opciones.map(o => (
        <button key={o.id} onClick={() => onCambio(o.id)}
          style={{ padding: '6px 12px', borderRadius: 6, border: 'none', fontSize: 12, cursor: 'pointer',
            background: valor === o.id ? 'var(--surface)' : 'transparent',
            color: valor === o.id ? 'var(--accent)' : 'var(--text3)', fontWeight: valor === o.id ? 600 : 400 }}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export const inputStyle: CSSProperties = {
  background: 'var(--surface2)', border: '1px solid var(--border)', borderRadius: 6, padding: '7px 10px',
  color: 'var(--text)', fontSize: 12, outline: 'none',
}

export const th: CSSProperties = { textAlign: 'left', fontSize: 10, color: 'var(--text3)', textTransform: 'uppercase', letterSpacing: 0.8, padding: '6px 8px', fontWeight: 500, borderBottom: '1px solid var(--border)' }
export const td: CSSProperties = { padding: '7px 8px', fontSize: 12, borderBottom: '1px solid var(--border)', verticalAlign: 'middle' }

export function Aviso({ tipo = 'info', children }: { tipo?: 'info' | 'error' | 'ok'; children: ReactNode }) {
  const c = tipo === 'error' ? 'var(--red)' : tipo === 'ok' ? 'var(--green)' : 'var(--orange)'
  return (
    <div style={{ fontSize: 12, color: c, background: 'var(--surface2)', border: `1px solid ${c}`, borderRadius: 8, padding: '8px 12px' }}>
      {children}
    </div>
  )
}
