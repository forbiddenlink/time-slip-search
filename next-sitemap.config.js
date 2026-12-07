// Public, indexable pages. The home page is rendered dynamically, so
// next-sitemap cannot discover it from the build output; list pages explicitly.
const PAGES = ['/', '/about', '/contact', '/privacy-policy']

// Per-date pages at /date/YYYY-MM-DD. Keep the years in step with ARCHIVE_MIN_YEAR and
// ARCHIVE_MAX_YEAR in src/lib/archive.ts (a test checks this). About 22,900 URLs fits one
// sitemap file (limit 50,000 URLs), so sitemapSize is raised from the 5,000 default.
const DATE_MIN_YEAR = 1958
const DATE_MAX_YEAR = 2020

function dateSlugs() {
  const slugs = []
  for (let year = DATE_MIN_YEAR; year <= DATE_MAX_YEAR; year++) {
    for (let month = 1; month <= 12; month++) {
      const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
      for (let day = 1; day <= last; day++) {
        slugs.push(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`)
      }
    }
  }
  return slugs
}

/** @type {import('next-sitemap').IConfig} */
module.exports = {
  siteUrl: process.env.NEXT_PUBLIC_SITE_URL || 'https://timeslipsearch.vercel.app',
  generateRobotsTxt: true,
  // /date pages query Algolia on first render. Keep crawlers off the JSON/image endpoints and slow the
  // ones that honour Crawl-delay (Bing, Yandex; Google ignores it).
  robotsTxtOptions: {
    policies: [{ userAgent: '*', allow: '/', disallow: ['/api/'], crawlDelay: 5 }],
  },
  generateIndexSitemap: false,
  sitemapSize: 50000,
  // API routes and the PWA manifest are not pages.
  exclude: ['/api/*', '/manifest.webmanifest'],
  additionalPaths: async (config) =>
    Promise.all(
      [...PAGES, ...dateSlugs().map((slug) => `/date/${slug}`)].map((page) =>
        config.transform(config, page)
      )
    ),
}
