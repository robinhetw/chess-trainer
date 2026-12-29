const CHESS_COM = /^https:\/\/www\.chess\.com\/game\/([a-z]+)\/(\d+)$/
const SHORT_ID = /^([a-z]+)-(\d+)$/
const ENCODED = 'url_'

/** 對局網址換成能放進路由的代號。Chess.com 的網址會變成 daily-123，其他的整段編碼。 */
export function gameId(url: string): string {
  const match = CHESS_COM.exec(url)
  if (match) return `${match[1]}-${match[2]}`
  const binary = String.fromCharCode(...new TextEncoder().encode(url))
  return ENCODED + btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

/** gameId 的反向。看不懂的代號回傳 null。 */
export function gameUrl(id: string): string | null {
  const match = SHORT_ID.exec(id)
  if (match) return `https://www.chess.com/game/${match[1]}/${match[2]}`
  if (!id.startsWith(ENCODED)) return null
  try {
    const binary = atob(id.slice(ENCODED.length).replaceAll('-', '+').replaceAll('_', '/'))
    return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)))
  } catch {
    return null
  }
}

export const reviewPath = (url: string) => `/review/${gameId(url)}`
