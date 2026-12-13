import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import type { FastifyInstance, FastifyRequest } from "fastify"

const SITE_NAME = "TeachersVIP"
const SITE_HOST = "teachersvip.net"
const HOME_URL = `https://${SITE_HOST}/`
const SITEMAP_PATH = "/sitemap.xml"
const SITEMAP_URL = new URL(SITEMAP_PATH, HOME_URL).href

const siteNameData = JSON.stringify({
  "@context": "https://schema.org",
  "@type": "WebSite",
  name: SITE_NAME,
  url: HOME_URL,
})

const homeMetadata = `    <link rel="canonical" href="${HOME_URL}">
    <meta property="og:site_name" content="${SITE_NAME}">
    <meta property="og:type" content="website">
    <meta property="og:url" content="${HOME_URL}">
    <script type="application/ld+json">${siteNameData}</script>
  </head>`

const homepageFallback = `    <noscript>
      <main>
        <h1>TeachersVIP | Local and Online Deals for Educators</h1>
        <p>TeachersVIP is a free membership for educators. Browse deals and giveaways from local and online businesses that appreciate educators.</p>
        <a href="/deals">Browse offers</a>
        <a href="/create-account">Join free</a>
      </main>
    </noscript>
  </body>`

const robots = `User-agent: *
Disallow:
Sitemap: ${SITEMAP_URL}
`

const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${HOME_URL}</loc></url>
</urlset>
`

export function registerSiteSeo(app: FastifyInstance, root: string, production: boolean) {
  const indexPath = path.join(root, "index.html")
  // Vite's shared shell keeps Figma's noindex tag for previews and SPA routes.
  const publicHome = production && existsSync(indexPath)
    ? readFileSync(indexPath, "utf8")
        .replace(/<meta\s+name="robots"\s+content="noindex, nofollow"\s*\/?>/i, "")
        .replace("</head>", homeMetadata)
        .replace("</body>", homepageFallback)
    : null

  const isPublicSite = (request: FastifyRequest) =>
    publicHome !== null && request.hostname.toLowerCase() === SITE_HOST

  app.get("/", (request, reply) => {
    if (!isPublicSite(request)) return reply.sendFile("index.html")
    return reply.type("text/html; charset=utf-8").send(publicHome)
  })

  app.get("/robots.txt", (request, reply) => {
    if (!isPublicSite(request)) return reply.sendFile("robots.txt")
    return reply.type("text/plain; charset=utf-8").send(robots)
  })

  app.get(SITEMAP_PATH, (request, reply) => {
    if (!isPublicSite(request)) return reply.code(404).send({ error: "Not found." })
    return reply.type("application/xml; charset=utf-8").send(sitemap)
  })
}
