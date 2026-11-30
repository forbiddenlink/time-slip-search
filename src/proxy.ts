import { NextResponse, type NextRequest } from 'next/server'
import { parseDateSlug } from '@/lib/date-pages'

function createNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  let binary = ''
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte)
  })
  return btoa(binary)
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return ''
  }
}

const DATE_PATH = /^\/date\/([^/]+)\/?$/

export function proxy(request: NextRequest) {
  // The root loading.tsx streams a shell, so notFound() inside the date page would still send
  // status 200 (and ISR would cache it). Reject bad slugs here so crawlers get a real 404.
  const dateMatch = DATE_PATH.exec(request.nextUrl.pathname)
  if (dateMatch && !parseDateSlug(safeDecode(dateMatch[1] as string))) {
    return NextResponse.rewrite(new URL('/date-not-found', request.url))
  }

  const nonce = createNonce()
  const isProduction = process.env.NODE_ENV === 'production'

  // /date/* pages are cached (ISR). A per-request nonce cannot match cached HTML, so those
  // pages allow inline scripts instead. They render only archive data, escaped by React.
  const isCachedPage = request.nextUrl.pathname.startsWith('/date/')
  const scriptSources = isCachedPage
    ? ["'self'", "'unsafe-inline'", 'https://vercel.live']
    : ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", 'https://vercel.live']

  if (!isProduction) {
    scriptSources.push("'unsafe-eval'")
  }

  const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN
  const sentryOrigin = dsn && URL.canParse(dsn) ? new URL(dsn).origin : ''

  const csp = [
    "default-src 'self'",
    `script-src ${scriptSources.join(' ')}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https:",
    "font-src 'self' data:",
    `connect-src 'self' https://*.algolia.net https://*.algolianet.com https://vercel.live ${sentryOrigin}`.trimEnd(),
    "frame-src 'self' https://vercel.live",
    "base-uri 'self'",
    "object-src 'none'",
    "form-action 'self'",
    'upgrade-insecure-requests',
  ].join('; ')

  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('x-nonce', nonce)

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  })

  response.headers.set('Content-Security-Policy', csp)
  return response
}

export const config = {
  matcher: [
    '/((?!api|_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt).*)',
  ],
}
