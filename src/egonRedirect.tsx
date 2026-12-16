import { useEffect } from 'react'

/**
 * 손님 화면은 EGON HAUS 페이지(public/egon/index.html, 해시 라우팅)가 맡는다.
 * 예전 손님 주소(행거·상품 QR 등)는 그 페이지의 같은 화면으로 보낸다. 직원·정책 페이지는 그대로 둔다.
 */
export function egonTarget(pathname: string, hash: string): string | null {
  if (pathname === '/') return `/egon/index.html${hash}` // 개발 서버용. 운영은 vercel.json이 /를 이 페이지로 보낸다
  const hanger = pathname.match(/^\/hanger\/(.+)$/i)
  if (hanger) return `/#rail-${Number(hanger[1].replace(/\D/g, '')) || 1}`
  const product = pathname.match(/^\/p\/(.+)$/)
  if (product) return `/#product-${decodeURIComponent(product[1]).toLowerCase()}`
  if (/^\/order\//.test(pathname) || pathname === '/pickup') return '/#pickup'
  if (pathname === '/fitting') return '/#fitting'
  return null
}

export function EgonRedirect() {
  useEffect(() => {
    const to = egonTarget(window.location.pathname, window.location.hash)
    if (to) window.location.replace(to)
  }, [])
  return null
}
