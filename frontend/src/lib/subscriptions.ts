/**
 * Posibles URLs del logo de un sitio a partir de su dominio, en orden de preferencia.
 * DuckDuckGo responde para casi todos; Google queda de respaldo.
 */
export const iconUrls = (domain: string, size = 64) => {
  const d = encodeURIComponent(domain)
  return [`https://icons.duckduckgo.com/ip3/${d}.ico`, `https://www.google.com/s2/favicons?domain=${d}&sz=${size}`]
}

export type CatalogApp = { name: string; domain: string; group: string }

/**
 * Apps y servicios comunes en Colombia para escoger rápido.
 * El dominio sirve para traer el icono; si algo no está, se puede escribir a mano.
 */
export const APP_CATALOG: CatalogApp[] = [
  // Video
  { name: 'Netflix', domain: 'netflix.com', group: 'Video' },
  { name: 'Disney+', domain: 'disneyplus.com', group: 'Video' },
  { name: 'Max', domain: 'max.com', group: 'Video' },
  { name: 'Prime Video', domain: 'primevideo.com', group: 'Video' },
  { name: 'Apple TV+', domain: 'tv.apple.com', group: 'Video' },
  { name: 'YouTube Premium', domain: 'youtube.com', group: 'Video' },
  { name: 'Paramount+', domain: 'paramountplus.com', group: 'Video' },
  { name: 'Crunchyroll', domain: 'crunchyroll.com', group: 'Video' },
  { name: 'Twitch', domain: 'twitch.tv', group: 'Video' },
  // Música y lectura
  { name: 'Spotify', domain: 'spotify.com', group: 'Música' },
  { name: 'Apple Music', domain: 'music.apple.com', group: 'Música' },
  { name: 'YouTube Music', domain: 'music.youtube.com', group: 'Música' },
  { name: 'Deezer', domain: 'deezer.com', group: 'Música' },
  { name: 'Tidal', domain: 'tidal.com', group: 'Música' },
  { name: 'Audible', domain: 'audible.com', group: 'Música' },
  { name: 'Kindle Unlimited', domain: 'amazon.com', group: 'Música' },
  // Nube y Apple / Google
  { name: 'iCloud+', domain: 'icloud.com', group: 'Nube' },
  { name: 'Apple One', domain: 'apple.com', group: 'Nube' },
  { name: 'Google One', domain: 'one.google.com', group: 'Nube' },
  { name: 'Microsoft 365', domain: 'microsoft.com', group: 'Nube' },
  { name: 'Dropbox', domain: 'dropbox.com', group: 'Nube' },
  // IA
  { name: 'Claude', domain: 'claude.ai', group: 'IA' },
  { name: 'ChatGPT', domain: 'chatgpt.com', group: 'IA' },
  { name: 'Gemini', domain: 'gemini.google.com', group: 'IA' },
  { name: 'Perplexity', domain: 'perplexity.ai', group: 'IA' },
  { name: 'Midjourney', domain: 'midjourney.com', group: 'IA' },
  { name: 'Cursor', domain: 'cursor.com', group: 'IA' },
  { name: 'GitHub Copilot', domain: 'github.com', group: 'IA' },
  // Trabajo y diseño
  { name: 'Notion', domain: 'notion.so', group: 'Trabajo' },
  { name: 'Figma', domain: 'figma.com', group: 'Trabajo' },
  { name: 'Canva', domain: 'canva.com', group: 'Trabajo' },
  { name: 'Adobe', domain: 'adobe.com', group: 'Trabajo' },
  { name: 'LinkedIn Premium', domain: 'linkedin.com', group: 'Trabajo' },
  { name: 'Vercel', domain: 'vercel.com', group: 'Trabajo' },
  { name: 'Supabase', domain: 'supabase.com', group: 'Trabajo' },
  { name: 'Zoom', domain: 'zoom.us', group: 'Trabajo' },
  // Aprendizaje
  { name: 'Platzi', domain: 'platzi.com', group: 'Aprender' },
  { name: 'Duolingo', domain: 'duolingo.com', group: 'Aprender' },
  { name: 'Coursera', domain: 'coursera.org', group: 'Aprender' },
  { name: 'Udemy', domain: 'udemy.com', group: 'Aprender' },
  // Juegos
  { name: 'Xbox Game Pass', domain: 'xbox.com', group: 'Juegos' },
  { name: 'PlayStation Plus', domain: 'playstation.com', group: 'Juegos' },
  { name: 'Nintendo Switch Online', domain: 'nintendo.com', group: 'Juegos' },
  { name: 'Steam', domain: 'steampowered.com', group: 'Juegos' },
  // Compras y movilidad
  { name: 'Amazon Prime', domain: 'amazon.com', group: 'Compras' },
  { name: 'Rappi Prime', domain: 'rappi.com', group: 'Compras' },
  { name: 'Uber One', domain: 'uber.com', group: 'Compras' },
  { name: 'Mercado Libre', domain: 'mercadolibre.com.co', group: 'Compras' },
  // Hogar y servicios (sirven también para gastos mensuales)
  { name: 'Claro', domain: 'claro.com.co', group: 'Hogar' },
  { name: 'Movistar', domain: 'movistar.co', group: 'Hogar' },
  { name: 'Tigo', domain: 'tigo.com.co', group: 'Hogar' },
  { name: 'ETB', domain: 'etb.com', group: 'Hogar' },
  { name: 'EPM', domain: 'epm.com.co', group: 'Hogar' },
  { name: 'Smart Fit', domain: 'smartfit.com.co', group: 'Hogar' },
  { name: 'Bodytech', domain: 'bodytech.com.co', group: 'Hogar' },
]

/** Categorías sugeridas para gastos mensuales que no son suscripciones */
export const RECURRING_CATEGORIES = ['Arriendo', 'Servicios', 'Internet y celular', 'Administración', 'Transporte', 'Salud', 'Educación', 'Deudas', 'Seguros', 'Gimnasio']

/** Fecha (YYYY-MM-DD) del día de pago dentro de un mes; el 31 se ajusta a fin de mes */
export function dueDateKey(year: number, month: number, payDay: number) {
  const last = new Date(year, month, 0).getDate()
  const d = Math.min(payDay, last)
  return `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}
