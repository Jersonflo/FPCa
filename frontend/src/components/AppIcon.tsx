import { useState } from 'react'
import { iconUrls } from '../lib/subscriptions'

/** Icono de una app por su dominio; si ninguna fuente responde, muestra la inicial. */
export default function AppIcon({ domain, name, size = 32, color }: { domain?: string | null; name: string; size?: number; color?: string }) {
  // Qué fuente se está probando para qué dominio (se reinicia sola si cambia el dominio)
  const [attempt, setAttempt] = useState<{ domain: string; index: number } | null>(null)
  const index = attempt && attempt.domain === domain ? attempt.index : 0
  const box = { width: size, height: size, borderRadius: Math.round(size * 0.28) }
  const urls = domain ? iconUrls(domain, size > 32 ? 128 : 64) : []

  if (domain && index < urls.length) {
    return (
      <span className="shrink-0 grid place-items-center bg-white overflow-hidden" style={box}>
        <img
          key={urls[index]}
          src={urls[index]}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setAttempt({ domain, index: index + 1 })}
          style={{ width: size * 0.72, height: size * 0.72 }}
        />
      </span>
    )
  }
  return (
    <span
      className="shrink-0 grid place-items-center font-semibold text-white"
      style={{ ...box, fontSize: size * 0.42, background: color || 'linear-gradient(135deg,#7fb2ff,#9aa5f0)' }}
      aria-hidden
    >
      {name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  )
}
