import { randomUUID } from "node:crypto"
import { readdir, readFile } from "node:fs/promises"
import { PGlite } from "@electric-sql/pglite"
import { citext } from "@electric-sql/pglite/contrib/citext"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { buildApp } from "./app"
import { getConfig } from "./config"
import type { DbPool } from "./db/pool"
import { seed } from "./db/seed"
import { tokenHash } from "./security"

const { sendEmail } = vi.hoisted(() => ({
  sendEmail: vi.fn().mockResolvedValue({ data: { id: "test-email" }, error: null }),
}))
vi.mock("resend", () => ({ Resend: class { emails = { send: sendEmail } } }))

const db = new PGlite({ extensions: { citext } })
const query = db.query.bind(db)
const pool = { query, connect: async () => ({ query, release() {} }) } as unknown as DbPool
const config = getConfig({
  NODE_ENV: "test",
  DATABASE_URL: "postgresql://test:test@localhost/test",
  SESSION_SECRET: "test-session-secret-that-is-long-enough",
  DATA_ENCRYPTION_KEY: "11".repeat(32),
  RESEND_API_KEY: "test",
  MARKETING_POSTAL_ADDRESS: "Test postal address",
})
const app = buildApp({ config, db: pool })
const adminId = randomUUID()
const educatorId = randomUUID()
const adminToken = randomUUID()
const educatorToken = randomUUID()
const request = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object, token = educatorToken) =>
  app.inject({ method, url, payload, headers: { cookie: `teachersvip_session=${token}` } })

beforeAll(async () => {
  const migrations = new URL("./db/migrations/", import.meta.url)
  for (const name of (await readdir(migrations)).filter(name => name.endsWith(".sql")).sort()) {
    if (name === "029_discover_markets.sql") {
      await db.exec(`
        INSERT INTO businesses(id,name,category,description,image_url)
        VALUES ('market-test','Market Test Café','Dining','A test partner','/teachersvip-logo.png');
        INSERT INTO deals(id,business_id,title,description,channel,category,restrictions,estimated_savings_cents,cta_type,event_name)
        VALUES ('houston-test-event','market-test','Houston event','Local educator event','in_person','Dining','Educators only',0,'rsvp','Houston event');
      `)
    }
    await db.exec(await readFile(new URL(name, migrations), "utf8"))
  }
  for (const [id, token, email, admin] of [
    [adminId, adminToken, "admin-market@example.test", true],
    [educatorId, educatorToken, "educator-market@example.test", false],
  ] as const) {
    await query(
      `INSERT INTO users(id,personal_email,password_hash,first_name,last_name,city,is_superadmin,educator_verified_at)
       VALUES($1,$2,'test-only','Test','Educator','Houston, Texas',$3,now())`,
      [id, email, admin],
    )
    await query("INSERT INTO sessions(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 day')",
      [randomUUID(), id, tokenHash(token)])
  }
  await query("INSERT INTO member_cards(id,user_id,member_id) VALUES($1,$2,$3)", [randomUUID(), educatorId, "TVIP-MARKET-TEST"])
  await app.ready()
}, 60_000)

afterAll(async () => {
  await app.close()
  await db.close()
})

describe("Discover market catalog and interest", () => {
  it("lets guests browse published previews and protects full offer details", async () => {
    const eventPath = "/api/deals/houston-test-event"
    const providerPath = "/api/deals/public-childrens-museum-houston"
    const guest = await app.inject({ method: "GET", url: "/api/deals?market=houston" })
    expect(guest.statusCode).toBe(200)
    expect(guest.headers["cache-control"]).toBe("no-store")
    const { deals, publicOffers } = guest.json()
    expect(deals.find((deal: { id: string }) => deal.id === "houston-test-event")).toEqual({
      id: "houston-test-event", title: "Houston event", channel: "in_person", category: "Dining",
      market_id: "houston", sponsored: false, giveaway: false, coming_soon: false, confirmed_rsvp_count: 0,
      business_id: "market-test", business_name: "Market Test Café", business_display_order: null, image_url: "/teachersvip-logo.png",
    })
    expect(publicOffers).toContainEqual({
      id: "childrens-museum-houston", businessName: "Children’s Museum Houston",
      title: "$15 off any membership", category: "Sports & Events", location: "Houston, TX",
    })
    for (const url of [eventPath, providerPath]) {
      expect((await app.inject({ method: "GET", url })).statusCode).toBe(401)
    }
    expect((await request("GET", eventPath)).json().deal).toMatchObject({
      description: "Local educator event", restrictions: "Educators only",
    })
    expect((await request("GET", providerPath)).json().publicOffer).toHaveProperty("providerUrl")
  })

  it("serves only active featured offers to guests and reflects admin feature changes", async () => {
    const id = "houston-test-event"
    const featuredCatalog = async () => {
      const response = await app.inject("/api/deals?featured=true")
      expect(response.statusCode).toBe(200)
      expect(response.json().publicOffers).toEqual([{
        id: "norwegian-cruise-line", businessName: "Norwegian Cruise Line",
        title: "Up to 15% off select staterooms", category: "Travel & Hotels", location: "Nationwide",
        featured: true,
      }])
      return response.json().deals.map((deal: { id: string }) => deal.id)
    }

    expect(await featuredCatalog()).not.toContain(id)
    expect((await request("PATCH", `/api/admin/deals/${id}`, { featured: true }, adminToken)).statusCode).toBe(200)
    expect(await featuredCatalog()).toContain(id)

    await query("UPDATE deals SET ends_at=now()-interval '1 day' WHERE id=$1", [id])
    expect(await featuredCatalog()).not.toContain(id)
    await query("UPDATE deals SET ends_at=NULL WHERE id=$1", [id])

    expect((await request("PATCH", `/api/admin/deals/${id}`, { featured: false }, adminToken)).statusCode).toBe(200)
    expect(await featuredCatalog()).not.toContain(id)
    const discover = (await app.inject("/api/deals?market=houston")).json()
    expect(discover.deals).toContainEqual(expect.objectContaining({ id }))
  })

  it("stores separate market waitlist opt-ins and scopes unsubscribe to one market", async () => {
    for (const market of ["atlanta", "washington-dc-maryland"]) {
      expect((await request("GET", `/api/me/city-alert?market=${market}`)).json()).toEqual({ alert: null })
      expect((await request("PUT", "/api/me/city-alert", { market, active: true })).statusCode).toBe(200)
    }
    expect((await request("GET", "/api/me/city-alert?market=washington-dc-maryland")).json())
      .toEqual({ alert: { city: "Washington, DC / Maryland", active: true } })
    const { rows: [dc] } = await db.query<{ unsubscribe_token: string }>(
      "SELECT unsubscribe_token FROM market_deal_alerts WHERE user_id=$1 AND market_id='washington-dc-maryland'", [educatorId],
    )
    expect((await app.inject({ method: "POST", url: "/api/city-alerts/unsubscribe", payload: { token: dc.unsubscribe_token } })).statusCode).toBe(200)
    expect((await request("GET", "/api/me/city-alert?market=washington-dc-maryland")).json().alert.active).toBe(false)
    expect((await request("GET", "/api/me/city-alert?market=atlanta")).json().alert.active).toBe(true)
  })

  it("shows events in their assigned markets and notifies only the matching waitlist", async () => {
    expect((await request("PUT", "/api/me/city-alert", { market: "atlanta", active: true })).statusCode).toBe(200)
    expect((await request("PUT", "/api/me/city-alert", { market: "houston", active: true }, adminToken)).statusCode).toBe(200)
    expect((await request("GET", "/api/deals?market=houston")).json().deals)
      .toEqual(expect.arrayContaining([expect.objectContaining({ id: "houston-test-event", cta_type: "rsvp" })]))
    expect((await request("GET", "/api/deals?market=atlanta")).json().deals).toEqual([])
    expect((await request("GET", "/api/deals?market=unknown")).statusCode).toBe(400)

    const created = await request("POST", "/api/admin/deals", {
      id: "atlanta-test-event", businessId: "market-test", market: "atlanta",
      title: "Atlanta educator event", ctaType: "rsvp", channel: "in_person", category: "Dining",
      description: "An event for educators.", restrictions: "Educators only", estimatedSavingsCents: 0,
    }, adminToken)
    expect(created.statusCode, created.body).toBe(200)
    expect(sendEmail).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ to: "educator-market@example.test", subject: expect.stringContaining("Atlanta, GA") }),
      expect.objectContaining({ idempotencyKey: expect.stringContaining("atlanta-test-event") }),
    )
    const atlantaOffer = expect.objectContaining({ id: "atlanta-test-event", cta_type: "rsvp" })
    expect((await request("GET", "/api/deals?market=atlanta")).json().deals).toEqual([atlantaOffer])
    expect((await request("GET", "/api/deals?market=houston")).json().deals).not.toContainEqual(atlantaOffer)
    expect((await request("GET", "/api/deals")).json().deals).toContainEqual(atlantaOffer)

    const moved = await request("PATCH", "/api/admin/deals/atlanta-test-event", { market: "miami" }, adminToken)
    expect(moved.statusCode, moved.body).toBe(200)
    expect((await request("GET", "/api/deals?market=atlanta")).json().deals).toEqual([])
    expect((await request("GET", "/api/deals?market=miami")).json().deals).toEqual([atlantaOffer])
    expect(sendEmail).toHaveBeenCalledTimes(1)
  })

  it("records a business suggestion against the selected metro label", async () => {
    const suggested = await request("POST", "/api/business-suggestions", {
      businessName: "Local Bookshop", market: "dallas-fort-worth",
    })
    expect(suggested.statusCode, suggested.body).toBe(201)
    const { rows } = await query("SELECT business_name,city FROM business_suggestions WHERE id=$1", [suggested.json().id])
    expect(rows).toEqual([{ business_name: "Local Bookshop", city: "Dallas–Fort Worth, TX" }])
  })

  it("lists the Pickle Mania offer in Houston with a verified location", async () => {
    expect((await request("GET", "/api/deals?market=houston")).json().deals).toContainEqual(
      expect.objectContaining({ id: "pickle-mania-15-off", business_name: "Pickle Mania", image_url: "/PickleMania.webp" }),
    )
    const { rows } = await query(
      `SELECT b.published,l.latitude,l.longitude FROM deal_locations dl
       JOIN business_locations l ON l.id=dl.business_location_id JOIN businesses b ON b.id=l.business_id
       WHERE dl.deal_id='pickle-mania-15-off'`,
    )
    expect(rows).toEqual([{ published: true, latitude: 29.7630899, longitude: -95.3645518 }])
  })

  it("stores a business photo with the listing and serves it under the business's visibility rules", async () => {
    const image = await readFile(new URL("../public/BattersAndBrunch.jpeg", import.meta.url))
    const business = {
      name: "Business Photo Test", category: "Dining", description: "A partner with an uploaded photo.",
      imageUrl: "/teachersvip-logo.png",
    }
    const invalid = await request("POST", "/api/admin/businesses", {
      ...business, photo: "data:image/jpeg;base64,Zm9v",
    }, adminToken)
    expect(invalid.statusCode).toBe(400)
    expect(invalid.json().field).toBe("photo")

    const created = await request("POST", "/api/admin/businesses", {
      ...business, photo: `data:image/jpeg;base64,${image.toString("base64")}`,
    }, adminToken)
    expect(created.statusCode, created.body).toBe(200)
    const { businessId } = created.json()
    expect(businessId).toBe("business-photo-test")
    const photoPath = `/api/businesses/${businessId}/photo`

    const overview = (await request("GET", "/api/admin/overview", undefined, adminToken)).json()
    expect(overview.businesses).toContainEqual(expect.objectContaining({ id: businessId, image_url: photoPath }))
    const publicPhoto = await app.inject({ method: "GET", url: photoPath })
    expect(publicPhoto.statusCode).toBe(200)
    expect(publicPhoto.headers["content-type"]).toBe("image/jpeg")
    expect(Buffer.compare(publicPhoto.rawPayload, image)).toBe(0)

    expect((await request("PATCH", `/api/admin/businesses/${businessId}`, { published: false }, adminToken)).statusCode).toBe(200)
    expect((await app.inject({ method: "GET", url: photoPath })).statusCode).toBe(404)
    expect((await request("GET", photoPath, undefined, adminToken)).statusCode).toBe(200)
  })

  it("generates business and offer IDs when the admin does not supply them", async () => {
    const business = {
      name: "Pickle Mania & Café", category: "Sports & Events", description: "Downtown pickleball facility.",
      imageUrl: "/teachersvip-logo.png", timezone: "America/Chicago",
    }
    const first = await request("POST", "/api/admin/businesses", business, adminToken)
    expect(first.statusCode, first.body).toBe(200)
    expect(first.json().businessId).toBe("pickle-mania-and-cafe")
    const second = await request("POST", "/api/admin/businesses", business, adminToken)
    expect(second.json().businessId).toBe("pickle-mania-and-cafe-2")

    const deal = {
      businessId: "pickle-mania-and-cafe", title: "15% OFF for All Educators", ctaType: "rsvp", channel: "in_person",
      category: "Sports & Events", description: "Show your teacher ID.", restrictions: "Educators only",
      estimatedSavingsCents: 0, market: "miami",
    }
    const created = await request("POST", "/api/admin/deals", deal, adminToken)
    expect(created.statusCode, created.body).toBe(200)
    expect(created.json().dealId).toBe("pickle-mania-and-cafe-15-off-for-all-educators")
    expect((await request("POST", "/api/admin/deals", deal, adminToken)).json().dealId)
      .toBe("pickle-mania-and-cafe-15-off-for-all-educators-2")
    const rejected = await request("POST", "/api/admin/deals", { ...deal, id: "Pickle-ball-26" }, adminToken)
    expect(rejected.statusCode).toBe(400)
  })

  it("adds a city and assigns new offers to the business city by default", async () => {
    const city = { name: "Portland", region: "OR" }
    const cities = "/api/admin/discover-markets"
    const market = "portland-or"
    expect((await request("POST", cities, city)).statusCode).toBe(403)
    expect((await request("POST", cities, city, adminToken)).statusCode).toBe(201)
    expect((await request("POST", cities, city, adminToken)).statusCode).toBe(409)
    expect((await app.inject("/api/discover-markets")).json().markets).toContainEqual({
      id: market, name: "Portland", label: "Portland, OR",
    })
    expect((await request("PUT", "/api/me/city-alert", { market, active: true })).statusCode).toBe(200)
    expect((await request("GET", `/api/me/city-alert?market=${market}`)).json().alert.city).toBe("Portland, OR")
    const business = await request("POST", "/api/admin/businesses", {
      name: "Portland Test Partner", market, category: "Dining", description: "A new Oregon partner.",
      imageUrl: "/teachersvip-logo.png",
    }, adminToken)
    expect(business.statusCode, business.body).toBe(200)
    const deal = await request("POST", "/api/admin/deals", {
      id: "portland-preview", businessId: business.json().businessId, title: "First access",
      ctaType: "get_launch_invite", description: "A preview for local educators.", channel: "in_person",
      category: "Dining", restrictions: "Educators only", estimatedSavingsCents: 0, comingSoon: true,
      startsAt: "2099-01-01T00:00:00.000Z", featured: true,
    }, adminToken)
    expect(deal.statusCode, deal.body).toBe(200)
    const preview = { id: "portland-preview", market_id: market, coming_soon: true }
    expect((await app.inject(`/api/deals?market=${market}`)).json().deals).toEqual([expect.objectContaining(preview)])
    expect((await app.inject("/api/deals")).json().deals).toContainEqual(expect.objectContaining(preview))
    expect((await app.inject("/api/deals?market=houston")).json().deals).not.toContainEqual(expect.objectContaining(preview))
    expect((await app.inject("/api/deals?featured=true")).json().deals).not.toContainEqual(expect.objectContaining(preview))
    expect((await request("POST", "/api/deals/portland-preview/interest")).statusCode).toBe(201)

    const coordinatesPending = await request("POST", "/api/admin/deals", {
      id: "portland-perks", businessId: business.json().businessId, title: "Educator perks",
      description: "Local educator savings.", channel: "in_person", category: "Dining",
      restrictions: "Educators only", estimatedSavingsCents: 100, comingSoon: true,
    }, adminToken)
    expect(coordinatesPending.statusCode, coordinatesPending.body).toBe(200)
    expect((await request("POST", "/api/deals/portland-perks/activate", { idempotencyKey: randomUUID() })).statusCode).toBe(404)
    expect((await request("PATCH", "/api/admin/deals/portland-perks", { comingSoon: false }, adminToken)).statusCode).toBe(400)
  })

  it("places Batters & Brunch Location 1 in Coming Soon and edits each offer independently", async () => {
    const newer = "batters-brunch-location-1"
    const rsvp = "batters-brunch-grand-opening"
    const getOffer = async (id: string) => (await request("GET", `/api/admin/deals/${id}`, undefined, adminToken)).json().deal
    expect(await getOffer(newer)).toMatchObject({ published: true, coming_soon: true })
    expect(await getOffer(rsvp)).toMatchObject({ published: true, coming_soon: false })
    expect((await getOffer(newer)).business_id).toBe((await getOffer(rsvp)).business_id)
    expect((await request("PATCH", `/api/admin/deals/${newer}`, { published: false }, adminToken)).statusCode).toBe(200)
    expect((await request("GET", `/api/deals/${rsvp}`)).statusCode).toBe(200)
    expect((await request("GET", `/api/deals/${newer}`)).statusCode).toBe(404)
    expect((await request("PATCH", `/api/admin/deals/${newer}`, { published: true }, adminToken)).statusCode).toBe(200)
  })

  it("requires superadmin and explicit confirmation for ID-scoped permanent deletion", async () => {
    const businessId = "delete-test-partner"
    await request("POST", "/api/admin/businesses", {
      id: businessId, name: "Delete Test Partner", category: "Services",
      description: "A temporary test business.", imageUrl: "/teachersvip-logo.png",
    }, adminToken)
    const sibling = "keep-this-offer"
    const old = "remove-this-offer"
    for (const id of [old, sibling]) {
      const created = await request("POST", "/api/admin/deals", {
        id, businessId, title: "Duplicate title", ctaType: "get_launch_invite", channel: "in_person",
        category: "Services", description: "Local offer for educators.", restrictions: "Educators only", estimatedSavingsCents: 0,
      }, adminToken)
      expect(created.statusCode, created.body).toBe(200)
    }
    expect((await request("POST", `/api/deals/${old}/interest`)).statusCode).toBe(201)
    const path = `/api/admin/deals/${old}`
    const confirm = { confirmation: "DELETE" }
    expect((await request("DELETE", path, confirm)).statusCode).toBe(403)
    expect((await request("DELETE", path, { confirmation: "cancel" }, adminToken)).statusCode).toBe(400)
    expect((await request("DELETE", path, confirm, adminToken)).statusCode).toBe(200)
    expect((await request("GET", `/api/deals/${old}`)).statusCode).toBe(404)
    expect((await request("GET", `/api/deals/${sibling}`)).statusCode).toBe(200)
    expect((await request("DELETE", `/api/admin/businesses/${businessId}`, confirm, adminToken)).statusCode).toBe(200)
    expect((await request("GET", `/api/deals/${sibling}`)).statusCode).toBe(404)
    expect((await query("SELECT id FROM businesses WHERE id=$1", [businessId])).rows).toEqual([])
  })

  it("saves the business order for Discover and featured offers, with new partners appended", async () => {
    const mo = "mo-brunch-brews"
    const pincho = "pincho-conroe"
    const newPartner = "aardvark-new-partner"
    const orderPath = "/api/admin/businesses/order"
    const adminOrder = async () => {
      const response = await request("GET", "/api/admin/overview", undefined, adminToken)
      expect(response.statusCode).toBe(200)
      return response.json().businesses.map(({ id }: { id: string }) => id) as string[]
    }
    const catalogOrder = async (url: string, token?: string) => {
      const response = token ? await request("GET", url, undefined, token) : await app.inject(url)
      expect(response.statusCode).toBe(200)
      return response.json().deals.map(({ business_id }: { business_id: string }) => business_id) as string[]
    }
    const previousBusinessIds = await adminOrder()
    expect(previousBusinessIds).toEqual(expect.arrayContaining([mo, pincho]))
    const businessIds = [pincho, mo, ...previousBusinessIds.filter(id => id !== mo && id !== pincho)]
    const payload = { businessIds, previousBusinessIds }

    expect((await app.inject({ method: "PUT", url: orderPath, payload })).statusCode).toBe(401)
    expect((await request("PUT", orderPath, payload)).statusCode).toBe(403)
    const duplicates = [pincho, pincho, ...businessIds.slice(2)]
    expect((await request("PUT", orderPath, { ...payload, businessIds: duplicates }, adminToken)).statusCode).toBe(400)
    expect(await adminOrder()).toEqual(previousBusinessIds)

    const saved = await request("PUT", orderPath, payload, adminToken)
    expect(saved.statusCode, saved.body).toBe(200)
    expect(await adminOrder()).toEqual(businessIds)
    expect((await request("PUT", orderPath, payload, adminToken)).statusCode).toBe(409)

    for (const token of [undefined, educatorToken]) {
      expect((await catalogOrder("/api/deals?market=houston", token)).slice(0, 2)).toEqual([pincho, mo])
    }
    expect((await catalogOrder("/api/deals?featured=true")).slice(0, 2)).toEqual([pincho, mo])

    const created = await request("POST", "/api/admin/businesses", {
      id: newPartner, name: "Aardvark New Partner", category: "Dining",
      description: "A new business for educators.", imageUrl: "/teachersvip-logo.png",
    }, adminToken)
    expect(created.statusCode, created.body).toBe(200)
    expect(await adminOrder()).toEqual([...businessIds, newPartner])

    const revised = [mo, pincho, ...businessIds.slice(2), newPartner]
    const savedAgain = await request("PUT", orderPath, {
      businessIds: revised, previousBusinessIds: [...businessIds, newPartner],
    }, adminToken)
    expect(savedAgain.statusCode, savedAgain.body).toBe(200)
    expect((await catalogOrder("/api/deals?featured=true")).slice(0, 2)).toEqual([mo, pincho])
  })

  it("keeps deleted starter listings out of the catalog when deploy seeding runs again", async () => {
    const seedPool = { ...pool, end: async () => {} } as DbPool
    const confirm = { confirmation: "DELETE" }
    await seed(config, seedPool)
    expect((await request("DELETE", "/api/admin/businesses/island-spice", confirm, adminToken)).statusCode).toBe(200)
    expect((await request("DELETE", "/api/admin/deals/cafe-101-2", confirm, adminToken)).statusCode).toBe(200)
    await seed(config, seedPool)
    expect((await query("SELECT id FROM businesses WHERE id='island-spice'")).rows).toEqual([])
    expect((await query("SELECT id FROM deals WHERE id='cafe-101-2'")).rows).toEqual([])
  })
})
