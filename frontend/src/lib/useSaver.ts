import { useState } from 'react'

/** Ejecuta un guardado mostrando "guardando…" y avisa si falla */
export function useSaver(onDone: () => void) {
  const [saving, setSaving] = useState(false)
  const run = async (fn: () => Promise<unknown>) => {
    setSaving(true)
    try {
      await fn()
      onDone()
    } catch (err) {
      alert(`Error: ${(err as Error).message}`)
    } finally {
      setSaving(false)
    }
  }
  return { saving, run }
}
