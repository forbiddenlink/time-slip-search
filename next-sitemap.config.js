// Public, indexable pages. The home page is rendered dynamically, so
// next-sitemap cannot discover it from the build output; list pages explicitly.
const PAGES = ['/', '/about', '/contact', '/privacy-policy']

// Per-date pages at /date/YYYY-MM-DD. Every date page stays reachable, but the prev/next links are
// rel="nofollow" so a crawler cannot walk the whole archive from one listed date. Each first render costs about 5 Algolia
// operations, so listing all ~22,900 dates invited a crawl of ~115k operations. List only the curated
// famous dates (src/lib/famous-dates.json, the list the app already features). Do not pad this list
// with generated dates; MAX_SITEMAP_DATES is checked by a test.
const MAX_SITEMAP_DATES = 1000
const FAMOUS_DATES = require('./src/lib/famous-dates.json')

function dateSlugs() {
  const slugs = new Set(
    FAMOUS_DATES.map((fd) => `${fd.year}-${fd.date}`)
  )
  return [...slugs].sort()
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
  sitemapSize: 5000,
  // API routes and the PWA manifest are not pages.
  exclude: ['/api/*', '/manifest.webmanifest'],
  additionalPaths: async (config) => {
    const dates = dateSlugs()
    if (dates.length > MAX_SITEMAP_DATES) {
      throw new Error(`Sitemap lists ${dates.length} date URLs; cap is ${MAX_SITEMAP_DATES}`)
    }
    return Promise.all(
      [...PAGES, ...dates.map((slug) => `/date/${slug}`)].map((page) =>
        config.transform(config, page)
      )
    )
  },
}
