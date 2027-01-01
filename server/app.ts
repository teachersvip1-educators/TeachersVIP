import { randomUUID } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import Fastify, { type FastifyRequest } from "fastify"
import cookie from "@fastify/cookie"
import helmet from "@fastify/helmet"
import rateLimit from "@fastify/rate-limit"
import fastifyStatic from "@fastify/static"
import { registerSiteSeo } from "./site-seo.js"
import { Resend } from "resend"
import { z } from "zod"
import type { Config } from "./config.js"
import type { DbPool } from "./db/pool.js"
import {
  decrypt,
  encrypt,
  hashPassword,
  randomToken,
  tokenHash,
  verifyPassword,
} from "./security.js"
import { createPass2UClient } from "./integrations/pass2u.js"
import { createCitySearch, geocodeStreetAddress, resolveMapboxSuggestion } from "./city-search.js"
import {
  decideVerification,
  domainLookupCandidates,
  normalizeEmail,
  type DomainEvidence,
  type EducatorRole,
} from "./verification/index.js"
import { activateDeal } from "./deals/activation.js"
import { registerOfferInterestRoutes } from "./deals/interests.js"
import { registerCateringRoutes } from "./catering.js"
import { cateringRequestEmail } from "./emails/catering-request.js"
import { rsvpConfirmationEmail } from "./emails/rsvp-confirmation.js"
import { normalizeUsCity } from "../shared/us-city.js"
import { isValidTimezone, withOpeningStatus } from "../shared/business-hours.js"
import { DEFAULT_DISCOVER_MARKET } from "../shared/discover-markets.js"
import { discoverMarketSchema, requireDiscoverMarket } from "./discover-markets.js"
import { deleteCatalogEntry } from "./catalog-delete.js"
import { PUBLIC_OFFERS, publicOfferPreviews, publicOffersForMarket } from "./public-offers.js"
import {
  BUSINESS_PHOTO_DATA_URL_PREFIX,
  BUSINESS_PHOTO_MAX_BYTES,
  BUSINESS_PHOTO_MAX_DATA_URL_LENGTH,
} from "../shared/business-photo.js"

const hoursIntervalSchema = z.object({
  open: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  close: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
}).refine(value => value.open !== value.close, { message: 'Opening and closing times must differ. Use two intervals for a full day.' })
const dayHoursSchema = z.array(hoursIntervalSchema).max(4).optional()
const openingHoursSchema = z.strictObject({ mon: dayHoursSchema, tue: dayHoursSchema, wed: dayHoursSchema, thu: dayHoursSchema, fri: dayHoursSchema, sat: dayHoursSchema, sun: dayHoursSchema }).nullable().optional()
const timezoneSchema = z.string().trim().min(3).max(80).refine(isValidTimezone, { message: 'Enter a valid IANA timezone.' })
const businessPhotoSchema = z.string().max(BUSINESS_PHOTO_MAX_DATA_URL_LENGTH).transform((value, context) => {
  const encoded = value.slice(BUSINESS_PHOTO_DATA_URL_PREFIX.length)
  const bytes = Buffer.from(encoded, "base64")
  if (
    !value.startsWith(BUSINESS_PHOTO_DATA_URL_PREFIX) ||
    bytes.length < 4 || bytes.length > BUSINESS_PHOTO_MAX_BYTES ||
    bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff ||
    bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9 ||
    bytes.toString("base64") !== encoded
  ) {
    context.addIssue({ code: "custom", message: "Choose a valid business photo." })
    return z.NEVER
  }
  return bytes
}).optional()

const SESSION_COOKIE = "teachersvip_session"
const usCitySchema = z.string().trim().min(2).max(100).transform((value, ctx) => {
  const city = normalizeUsCity(value)
  if (city) return city
  ctx.addIssue({ code: 'custom', message: 'Enter a US city and state, for example Houston, Texas.' })
  return z.NEVER
})
const offersEmailSchema = z.email().max(254).transform(value => value.toLowerCase()).nullable().optional()
const feedbackLocationSchema = z.union([
  z.object({ market: discoverMarketSchema, city: z.undefined().optional() }),
  z.object({ market: z.undefined().optional(), city: usCitySchema }),
])
function safeMemberReturnTo(value: unknown) {
  if (typeof value !== 'string') return '/vip-card'
  if (value === '/vip-card' || /^\/deals\/[a-z0-9][a-z0-9-]*$/i.test(value) || /^\/rsvp\/[a-f0-9-]{36}$/i.test(value)) return value
  return '/vip-card'
}
const allowedAnalytics = new Set([
  "business_listing_view",
  "deal_view",
  "website_click",
  "directions_click",
])

type UserRow = {
  id: string
  personal_email: string
  offers_email: string | null
  is_demo: boolean
  first_name: string
  last_name: string
  mobile: string | null
  city: string
  sms_consent: boolean
  email_updates: boolean
  work_email: string | null
  educator_verified_at: string | null
  verification_status: string | null
  is_superadmin: boolean
}
type VerificationCaseRow = {
  id: string
  user_id: string
  work_email: string
  selected_role: EducatorRole
  normalized_domain: string
  status: string
}
type DomainRow = DomainEvidence & { id: string, institution_id: string | null }

declare module "fastify" {
  interface FastifyRequest {
    currentUser: UserRow | null
  }
}

function slugify(value: string, max: number) {
  return value
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/, "")
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value)
  if (!result.success) {
    const issue = result.error.issues[0]
    const field = String(issue?.path[0] ?? "")
    const labels: Record<string, string> = {
      firstName: "First name",
      lastName: "Last name",
      personalEmail: "Email address",
      schoolEmail: "Email address",
      workEmail: "Email address",
      offersEmail: "Personal email for offers",
      mobile: "Mobile number",
      city: "City and state",
      password: "Password",
      businessName: "Business name",
      businessEmail: "Business email",
      proposedDeal: "Proposed deal",
      fullName: "Full name",
      educatorEmail: "Educator email",
      contactInformation: "Contact information",
      socialHandles: "Social handles",
      followerRange: "Follower range",
      sampleContent: "Sample content",
      rating: "Rating",
      reviewText: "Review",
      email: "Email address",
      role: "Educator role",
      roleAttestation: "Eligibility confirmation",
      id: "URL slug or offer ID",
      name: "Business name",
      category: "Category",
      description: "Description",
      imageUrl: "Image URL",
      photo: "Business photo",
      websiteUrl: "Website URL",
      latitude: "Latitude",
      longitude: "Longitude",
      timezone: "Timezone",
      radiusMeters: "Radius",
      title: "Offer title",
      businessId: "Business",
      eventName: "Event name",
      eventDateTime: "Event date and time",
      eventLocation: "Event location",
      restrictions: "Restrictions",
      redemptionValue: "Redemption value",
    }
    const label = labels[field] ?? "This field"
    let message = `${label} is invalid.`
    if (issue?.code === "custom") message = issue.message
    else if (issue?.code === "too_small")
      message = `${label} must contain at least ${issue.minimum} characters.`
    else if (issue?.code === "too_big") message = `${label} is too long.`
    else if (issue?.code === "invalid_type") message = `${label} is required.`
    else if (issue?.code === "invalid_format" && issue.format === "email")
      message = `Enter a valid ${label.toLowerCase()}.`
    throw Object.assign(new Error(message), { statusCode: 400, field })
  }
  return result.data
}

function verificationEmailHtml(verificationUrl: string) {
  const emailUrl = verificationUrl.replaceAll('&', '&amp;')
  return `<!doctype html><html><body style="margin:0;padding:0;background:#eef2f7;font-family:Arial,sans-serif;color:#0f172a"><div style="display:none;max-height:0;overflow:hidden">Verify your email address for your TeachersVIP account.</div><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#eef2f7"><tr><td align="center" style="padding:32px 14px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;overflow:hidden;border-radius:24px;background:#ffffff;box-shadow:0 18px 48px rgba(6,16,30,.16)"><tr><td align="center" style="padding:30px 24px 25px;background:#06101e;border-bottom:4px solid #d4af37"><img src="cid:teachersvip-logo" width="92" alt="TeachersVIP" style="display:block;width:92px;max-width:100%;height:auto;margin:0 auto 13px"><div style="font-size:25px;font-weight:800;letter-spacing:-.5px;color:#ffffff">Teachers<span style="color:#d4af37">VIP</span></div><div style="margin-top:7px;font-size:11px;font-weight:700;letter-spacing:1.6px;color:#f5d061;text-transform:uppercase">Exclusive educator perks</div></td></tr><tr><td style="padding:38px 34px 32px"><div style="font-size:12px;font-weight:800;letter-spacing:1.4px;color:#8a6d1a;text-transform:uppercase">One quick step</div><h1 style="margin:8px 0 14px;font-size:30px;line-height:1.15;color:#06101e">Verify your email address</h1><p style="margin:0 0 24px;font-size:16px;line-height:1.65;color:#526174">Confirm email ownership. We’ll then verify educator eligibility. If your address needs manual review, access stays locked until an administrator approves you.</p><table role="presentation" cellspacing="0" cellpadding="0" width="100%"><tr><td align="center" bgcolor="#d4af37" style="border-radius:999px"><a href="${emailUrl}" style="display:block;padding:16px 24px;color:#06101e;font-size:16px;font-weight:800;text-decoration:none">Verify email address</a></td></tr></table><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:24px;border-radius:14px;background:#f8fafc"><tr><td style="padding:16px 18px;font-size:13px;line-height:1.55;color:#526174"><strong style="color:#06101e">This link expires in 30 minutes.</strong><br>Your email address is used to confirm account ownership.</td></tr></table><p style="margin:24px 0 7px;font-size:12px;line-height:1.5;color:#718096">If the button does not work, copy and paste this link into your browser:</p><p style="margin:0;word-break:break-all;font-size:11px;line-height:1.5;color:#8a6d1a"><a href="${emailUrl}" style="color:#8a6d1a">${emailUrl}</a></p></td></tr><tr><td align="center" style="padding:22px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:12px;line-height:1.6;color:#718096">If you did not request this email, you can safely ignore it.<br><strong style="color:#06101e">Free for educators. Always.</strong></td></tr></table></td></tr></table></body></html>`
}

function passwordResetEmailHtml(resetUrl: string) {
  return `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#0f172a;padding:28px"><h1>Reset your TeachersVIP password</h1><p>Use the secure link below to choose a new password. This link expires in 30 minutes.</p><p><a href="${resetUrl}">Reset password</a></p><p>If you did not request this, you can safely ignore this email.</p></body></html>`
}

function creatorNetworkVerificationEmailHtml(verificationUrl: string) {
  return `<!doctype html><html><body style="margin:0;padding:28px;background:#eef2f7;font-family:Arial,sans-serif;color:#0f172a"><main style="max-width:560px;margin:auto;padding:32px;border-radius:22px;background:#fff"><p style="margin:0;color:#8a6d1a;font-size:12px;font-weight:bold;letter-spacing:1.2px;text-transform:uppercase">TeachersVIP Creator Network</p><h1 style="margin:10px 0 14px;font-size:29px">Confirm your educator email</h1><p style="line-height:1.6">Confirm this email address to submit your private Creator Network interest form. This does not create an account, a campaign, or a creator commitment.</p><p><a href="${verificationUrl}" style="display:inline-block;padding:14px 20px;border-radius:999px;background:#d4af37;color:#06101e;font-weight:bold;text-decoration:none">Confirm educator email</a></p><p style="color:#526174;font-size:13px;line-height:1.6">This link expires in 30 minutes. If you did not submit this form, you can safely ignore this email.</p></main></body></html>`
}

function newUserEmailHtml(user: {
  firstName: string
  lastName: string
  schoolEmail: string
  offersEmail: string
  city: string
}) {
  const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!)
  return `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#0f172a;padding:28px"><h1>New TeachersVIP member</h1><p>A new educator account has been registered.</p><p><strong>Name:</strong> ${escapeHtml(user.firstName)} ${escapeHtml(user.lastName)}<br><strong>School email (used for educator verification):</strong> ${escapeHtml(user.schoolEmail)}<br><strong>Preferred offers and RSVP contact email:</strong> ${escapeHtml(user.offersEmail)}<br><strong>City:</strong> ${escapeHtml(user.city)}</p></body></html>`
}

export function buildApp({ config, db }: { config: Config, db: DbPool }) {
  const app = Fastify({
    bodyLimit: 4 * 1024 * 1024,
    logger: {
      redact: [
        "req.headers.cookie",
        "req.body.password",
        "req.body.pin",
        "req.body.promoCode",
        "req.body.imageUrl",
        "req.body.photo",
      ],
    },
    trustProxy: true,
  })
  const resend = config.RESEND_API_KEY
    ? new Resend(config.RESEND_API_KEY)
    : null
  const pass2u = createPass2UClient(config)
  const searchCities = createCitySearch(config)

  app.register(cookie, { secret: config.SESSION_SECRET })
  app.register(helmet, {
    contentSecurityPolicy:
      config.NODE_ENV === "production"
        ? {
            directives: {
              imgSrc: ["'self'", "data:", "https://images.unsplash.com"],
            },
          }
        : false,
  })
  app.register(rateLimit, { max: 180, timeWindow: "1 minute" })
  app.addHook('onSend', async (request, reply, payload) => {
    reply.header('Permissions-Policy', 'geolocation=(self)')
    if (request.routeOptions.url === '/api/deals/:id/activate') reply.header('Cache-Control', 'no-store')
    return payload
  })

  app.decorateRequest("currentUser", null)
  app.addHook("onRequest", async (request) => {
    if (
      config.NODE_ENV !== "production" ||
      ["GET", "HEAD", "OPTIONS"].includes(request.method)
    )
      return
    const origin = request.headers.origin
    if (!origin) return
    const forwardedHost = String(
      request.headers["x-forwarded-host"] ?? request.headers.host ?? "",
    )
      .split(",")[0]!
      .trim()
    const forwardedProto = String(
      request.headers["x-forwarded-proto"] ?? request.protocol,
    )
      .split(",")[0]!
      .trim()
    const configuredOrigin = new URL(config.APP_URL).origin
    const requestOrigin = forwardedHost
      ? new URL(`${forwardedProto}://${forwardedHost}`).origin
      : null
    if (origin !== configuredOrigin && origin !== requestOrigin)
      throw Object.assign(new Error("Request origin is not allowed."), {
        statusCode: 403,
      })
  })
  app.addHook("preHandler", async (request) => {
    const raw = request.cookies[SESSION_COOKIE]
    if (!raw) return
    const result = await db.query<UserRow>(
      `SELECT u.id,u.personal_email,u.offers_email,u.is_demo,u.first_name,u.last_name,u.mobile,u.city,u.sms_consent,u.email_updates,u.work_email,u.educator_verified_at,u.is_superadmin,
      (SELECT c.status FROM educator_verification_cases c WHERE c.user_id=u.id ORDER BY c.created_at DESC,c.id DESC LIMIT 1) verification_status
      FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>now()`,
      [tokenHash(raw)],
    )
    request.currentUser = result.rows[0] ?? null
    if (request.currentUser?.is_demo && !['GET', 'HEAD', 'OPTIONS'].includes(request.method)
      && !['/api/auth/sign-out', '/api/auth/sign-in', '/api/analytics/events'].includes(request.routeOptions.url ?? '')) {
      throw Object.assign(new Error('Demo preview is read-only. Educator membership is required to RSVP or use offers.'), { statusCode: 403 })
    }
  })

  const requireUser = (request: FastifyRequest) => {
    if (!request.currentUser)
      throw Object.assign(new Error("Authentication required"), {
        statusCode: 401,
      })
    return request.currentUser
  }
  const requireVerified = (request: FastifyRequest) => {
    const user = requireUser(request)
    if (user.is_demo || !user.educator_verified_at)
      throw Object.assign(new Error("Educator verification required"), {
        statusCode: 403,
      })
    return user
  }
  const blockManualReview = (request: FastifyRequest) => {
    if (request.currentUser?.verification_status === 'manual_review' && !request.currentUser.educator_verified_at)
      throw Object.assign(new Error('Educator verification is pending manual review.'), { statusCode: 403 })
  }
  const configuredSuperadmins = config.SUPERADMIN_EMAILS.split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean)
  const isSuperadmin = (user: UserRow | null) =>
    Boolean(
      user && !user.is_demo &&
        (user.is_superadmin ||
          configuredSuperadmins.includes(user.personal_email.toLowerCase())),
    )
  const requireSuperadmin = (request: FastifyRequest) => {
    const user = requireUser(request)
    if (!isSuperadmin(user))
      throw Object.assign(new Error("Superadmin access required."), {
        statusCode: 403,
      })
    return user
  }

  const sendCityDealAlerts = async (dealId: string) => {
    if (!resend || !config.MARKETING_POSTAL_ADDRESS) return
    const recipients = await db.query<{ user_id: string, email: string, city: string | null, market_id: string | null, title: string, unsubscribe_token: string }>(
      `WITH live_deal AS (
         SELECT d.id,d.title,d.market_id,d.channel FROM deals d
         JOIN businesses b ON b.id=d.business_id AND b.published
         WHERE d.id=$1 AND d.published AND NOT d.coming_soon AND (d.starts_at IS NULL OR d.starts_at<=now())
           AND (d.ends_at IS NULL OR d.ends_at>now())
       ), subscribers AS (
         SELECT a.user_id,a.unsubscribe_token,a.market_id,NULL::text AS city
         FROM market_deal_alerts a JOIN live_deal d ON a.market_id=d.market_id
         WHERE a.active
         UNION ALL
         SELECT a.user_id,a.unsubscribe_token,NULL,a.city FROM city_deal_alerts a
         CROSS JOIN live_deal d
         WHERE a.active AND d.channel='in_person' AND EXISTS (
           SELECT 1 FROM deal_locations dl JOIN business_locations l ON l.id=dl.business_location_id AND l.active
           WHERE dl.deal_id=d.id AND (
             lower(trim(l.city))=lower(trim(split_part(a.city, ',', 1)))
             OR lower(l.address) LIKE lower(trim(split_part(a.city, ',', 1))) || ',%'
             OR position(', ' || lower(trim(split_part(a.city, ',', 1))) || ',' in lower(l.address))>0
           )
         )
       )
       SELECT DISTINCT ON (a.user_id) a.user_id,COALESCE(u.offers_email,u.work_email,u.personal_email) email,
         COALESCE(m.label,a.city) AS city,a.market_id,a.unsubscribe_token,d.title
       FROM subscribers a JOIN users u ON u.id=a.user_id AND NOT u.is_demo
       CROSS JOIN live_deal d LEFT JOIN discover_markets m ON m.id=a.market_id
       WHERE NOT EXISTS (SELECT 1 FROM city_deal_alert_deliveries x WHERE x.user_id=a.user_id AND x.deal_id=d.id)
       ORDER BY a.user_id,a.market_id NULLS LAST`,
      [dealId],
    )
    for (const recipient of recipients.rows) {
      const city = recipient.city
      try {
        const sent = await resend.emails.send({
          from: config.RESEND_FROM_EMAIL,
          to: recipient.email,
          subject: `A TeachersVIP deal arrived in ${city}`,
          text: `Promotional email from TeachersVIP.\n\n${recipient.title} is now available in ${city}. View it at ${config.APP_URL}/deals/${encodeURIComponent(dealId)}.\n\nStop city alerts: ${config.APP_URL}/unsubscribe?token=${recipient.unsubscribe_token}\n\nTeachersVIP · ${config.MARKETING_POSTAL_ADDRESS}`,
        }, { idempotencyKey: `deal-alert/${dealId}/${recipient.user_id}` })
        if (sent.error) throw sent.error
        await db.query('INSERT INTO city_deal_alert_deliveries(user_id,deal_id) VALUES($1,$2) ON CONFLICT DO NOTHING', [recipient.user_id, dealId])
      } catch (error) {
        app.log.error({ error, dealId, userId: recipient.user_id }, 'City deal alert delivery failed')
      }
    }
  }

  async function createSession(reply: any, userId: string) {
    const token = randomToken()
    await db.query(
      "INSERT INTO sessions(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '30 days')",
      [randomUUID(), userId, tokenHash(token)],
    )
    reply.setCookie(SESSION_COOKIE, token, {
      httpOnly: true,
      secure: config.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    })
  }
  const publicOrigin = (request: FastifyRequest) => {
    const configured = new URL(config.APP_URL).origin
    if (config.NODE_ENV === "production" && configured.includes("localhost")) {
      const host = String(
        request.headers["x-forwarded-host"] ?? request.headers.host ?? "",
      )
        .split(",")[0]!
        .trim()
      const protocol = String(
        request.headers["x-forwarded-proto"] ?? request.protocol,
      )
        .split(",")[0]!
        .trim()
      if (host) return `${protocol}://${host}`
    }
    return configured
  }
  const requireVerificationEmailDelivery = () => {
    if (!resend && config.NODE_ENV === "production")
      throw Object.assign(
        new Error(
          "Email confirmation is temporarily unavailable. Please try again later.",
        ),
        { statusCode: 503 },
      )
  }
  const sendEducatorVerification = async (
    request: FastifyRequest,
    userId: string,
    schoolEmail: string,
    returnTo: unknown = '/vip-card',
  ) => {
    requireVerificationEmailDelivery()
    const token = randomToken()
    const activeCase = await db.query<{ id: string }>(
      `SELECT id FROM educator_verification_cases WHERE user_id=$1 AND work_email=$2 AND status IN ('email_pending','manual_review') ORDER BY created_at DESC LIMIT 1`,
      [userId, schoolEmail],
    )
    if (!activeCase.rows[0])
      throw Object.assign(
        new Error(
          "Start a new educator verification request before sending a link.",
        ),
        { statusCode: 409 },
      )
    await db.query(
      `UPDATE educator_verification_cases SET email_link_token_hash=$1,email_link_expires_at=now()+interval '30 minutes',email_link_consumed_at=NULL,updated_at=now() WHERE id=$2`,
      [tokenHash(token), activeCase.rows[0].id],
    )
    await db.query(
      `INSERT INTO educator_verification_audits(id,case_id,actor_user_id,event_type,previous_status,next_status) VALUES($1,$2,$3,'email_sent','email_pending','email_pending')`,
      [randomUUID(), activeCase.rows[0].id, userId],
    )
    const verificationUrl = `${publicOrigin(request)}/verify?token=${encodeURIComponent(token)}&returnTo=${encodeURIComponent(safeMemberReturnTo(returnTo))}`
    if (resend) {
      const emailLogo = readFileSync(
        path.resolve(
          path.dirname(fileURLToPath(import.meta.url)),
          "../public/teachersvip-logo.png",
        ),
      )
      const { error } = await resend.emails.send({
        from: config.RESEND_FROM_EMAIL,
        to: schoolEmail,
        subject: "Verify your TeachersVIP school email",
        html: verificationEmailHtml(verificationUrl),
        text: `Verify your TeachersVIP email\n\nConfirm email ownership. We’ll then verify educator eligibility. If your address needs manual review, access stays locked until an administrator approves you. This secure link expires in 30 minutes:\n\n${verificationUrl}\n\nIf you did not request this email, you can safely ignore it.\n\nFree for educators. Always.`,
        attachments: [
          {
            filename: "teachersvip-logo.png",
            content: emailLogo,
            contentType: "image/png",
            contentId: "teachersvip-logo",
          },
        ],
      })
      if (error) {
        app.log.error(
          { resendError: error },
          "Resend rejected the verification email",
        )
        throw Object.assign(
          new Error(
            "The verification email could not be sent. Please try again shortly.",
          ),
          { statusCode: 502 },
        )
      }
    } else
      app.log.warn(
        { verificationUrl },
        "Resend is not configured; returning a temporary verification URL for testing",
      )
    return verificationUrl
  }

  const sendCreatorNetworkVerification = async (
    request: FastifyRequest,
    submissionId: string,
    educatorEmail: string,
  ) => {
    requireVerificationEmailDelivery()
    const token = randomToken()
    await db.query(
      `INSERT INTO creator_network_email_verifications(id,submission_id,token_hash,expires_at)
       VALUES($1,$2,$3,now()+interval '30 minutes')`,
      [randomUUID(), submissionId, tokenHash(token)],
    )
    await db.query(
      `UPDATE creator_network_submissions
       SET email_verification_sent_at=now(),updated_at=now()
       WHERE id=$1`,
      [submissionId],
    )
    const verificationUrl = `${publicOrigin(request)}/creator-network?verify=${encodeURIComponent(token)}`
    if (resend) {
      const { error } = await resend.emails.send({
        from: config.RESEND_FROM_EMAIL,
        to: educatorEmail,
        subject: "Confirm your TeachersVIP Creator Network email",
        html: creatorNetworkVerificationEmailHtml(verificationUrl),
        text: `Confirm your educator email to submit your private TeachersVIP Creator Network interest form. This link expires in 30 minutes:\n\n${verificationUrl}`,
      })
      if (error) {
        app.log.error({ resendError: error }, "Resend rejected Creator Network confirmation")
        throw Object.assign(
          new Error("The confirmation email could not be sent. Please try again shortly."),
          { statusCode: 502 },
        )
      }
    } else
      app.log.warn(
        { verificationUrl },
        "Resend is not configured; returning a temporary Creator Network verification URL for testing",
      )
    return verificationUrl
  }

  const findDomainEvidence = async (
    queryable: Pick<DbPool, "query">,
    email: string,
  ) => {
    const parsedEmail = normalizeEmail(email)
    if (!parsedEmail)
      return { parsedEmail: null, evidence: null as DomainRow | null }
    const candidates = domainLookupCandidates(parsedEmail)
    const result = await queryable.query<DomainRow>(
      `SELECT id,institution_id,
      normalized_domain AS "normalizedDomain",registrable_domain AS "registrableDomain",classification,decision,
      eligible_role AS "eligibleRole",evidence,evidence_url AS "evidenceUrl",reviewed_at AS "reviewedAt"
      FROM educator_domains WHERE normalized_domain=ANY($1::text[])
      ORDER BY (normalized_domain=$2) DESC,(decision='auto_eligible') DESC,reviewed_at DESC NULLS LAST LIMIT 1`,
      [candidates, parsedEmail.hostname],
    )
    return { parsedEmail, evidence: result.rows[0] ?? null }
  }

  const ensureMemberCard = async (
    queryable: Pick<DbPool, "query">,
    userId: string,
  ) => {
    await queryable.query(
      `INSERT INTO member_cards(id,user_id,member_id,status) VALUES($1,$2,$3,'active') ON CONFLICT (user_id) DO UPDATE SET status='active'`,
      [
        randomUUID(),
        userId,
        `TVIP-${randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase()}`,
      ],
    )
  }

  const autoApproveListedDomain = async (userId: string) => {
    const client = await db.connect()
    try {
      await client.query("BEGIN")
      const pending = await client.query<{
        id: string
        work_email: string
        selected_role: EducatorRole
      }>(
        `SELECT c.id,c.work_email,c.selected_role
         FROM educator_verification_cases c JOIN users u ON u.id=c.user_id
         WHERE c.id=(
           SELECT latest.id FROM educator_verification_cases latest
           WHERE latest.user_id=$1 ORDER BY latest.created_at DESC,latest.id DESC LIMIT 1
         ) AND c.status='manual_review'
           AND c.email_verified_at IS NOT NULL AND u.educator_verified_at IS NULL
         FOR UPDATE OF c`,
        [userId],
      )
      const record = pending.rows[0]
      if (!record) {
        await client.query("COMMIT")
        return null
      }

      const { evidence } = await findDomainEvidence(client, record.work_email)
      const decision = decideVerification(record.work_email, record.selected_role, evidence)
      if (decision.status !== "verified") {
        await client.query("COMMIT")
        return null
      }

      const updated = await client.query<Pick<UserRow, "work_email" | "educator_verified_at">>(
        `UPDATE users SET work_email=$1,educator_verified_at=now(),updated_at=now() WHERE id=$2
           AND educator_verified_at IS NULL
         RETURNING work_email,educator_verified_at`,
        [record.work_email, userId],
      )
      const approved = updated.rows[0]
      if (!approved) {
        await client.query("COMMIT")
        return null
      }
      await client.query(
        `UPDATE educator_verification_cases SET status='verified',reason_codes=$1,domain_id=$2,
         institution_id=$3,normalized_domain=$4,updated_at=now() WHERE id=$5`,
        [decision.reasonCodes, evidence?.id ?? null, evidence?.institution_id ?? null, decision.normalizedDomain, record.id],
      )
      await ensureMemberCard(client, userId)
      await client.query(
        `INSERT INTO educator_verification_audits(id,case_id,actor_user_id,event_type,previous_status,next_status,reason_codes,metadata)
         VALUES($1,$2,$3,'auto_eligible','manual_review','verified',$4,$5)`,
        [randomUUID(), record.id, userId, decision.reasonCodes, JSON.stringify({ automatic: true, domain: decision.normalizedDomain, promotedAfterDomainReview: true })],
      )
      await client.query("COMMIT")
      return { ...approved, caseId: record.id }
    } catch (error) {
      await client.query("ROLLBACK")
      throw error
    } finally {
      client.release()
    }
  }

  const issuePass2UForUser = async (userId: string, caseId?: string) => {
    if (!pass2u.ready)
      return { status: "not_configured" as const, downloadUrl: null }
    const client = await db.connect()
    try {
      await client.query("BEGIN")
      const identity = await client.query<{
        first_name: string
        last_name: string
        member_id: string
      }>(
        `SELECT u.first_name,u.last_name,m.member_id FROM users u JOIN member_cards m ON m.user_id=u.id WHERE u.id=$1 AND u.educator_verified_at IS NOT NULL`,
        [userId],
      )
      if (!identity.rows[0])
        throw Object.assign(new Error("Verified educator card not found."), {
          statusCode: 404,
        })
      await client.query(
        `INSERT INTO wallet_passes(id,user_id,provider,status) VALUES($1,$2,'pass2u','pending') ON CONFLICT (user_id,provider) DO NOTHING`,
        [randomUUID(), userId],
      )
      const existing = await client.query<{
        provider_pass_id: string | null
        status: string
      }>(
        `SELECT provider_pass_id,status FROM wallet_passes WHERE user_id=$1 AND provider='pass2u' FOR UPDATE`,
        [userId],
      )
      if (
        existing.rows[0]?.provider_pass_id &&
        existing.rows[0].status === "active"
      ) {
        await client.query("COMMIT")
        return {
          status: "active" as const,
          downloadUrl: `https://www.pass2u.net/d/${encodeURIComponent(existing.rows[0].provider_pass_id)}`,
        }
      }
      if (caseId)
        await client.query(
          `INSERT INTO educator_verification_audits(id,case_id,actor_user_id,event_type,next_status) VALUES($1,$2,$3,'pass2u_pending','verified')`,
          [randomUUID(), caseId, userId],
        )
      try {
        const member = identity.rows[0]
        const created = await pass2u.createMembershipPass({
          teacherName: `${member.first_name} ${member.last_name}`,
          memberId: member.member_id,
        })
        await client.query(
          `UPDATE wallet_passes SET provider_pass_id=$1,status='active',last_error=NULL,updated_at=now() WHERE user_id=$2 AND provider='pass2u'`,
          [created.passId, userId],
        )
        if (caseId)
          await client.query(
            `INSERT INTO educator_verification_audits(id,case_id,actor_user_id,event_type,next_status,metadata) VALUES($1,$2,$3,'pass2u_active','verified',$4)`,
            [
              randomUUID(),
              caseId,
              userId,
              JSON.stringify({ provider: "pass2u" }),
            ],
          )
        await client.query("COMMIT")
        return { status: "active" as const, downloadUrl: created.downloadUrl }
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Pass2U request failed."
        await client.query(
          `UPDATE wallet_passes SET status='failed',last_error=$1,updated_at=now() WHERE user_id=$2 AND provider='pass2u'`,
          [message, userId],
        )
        if (caseId)
          await client.query(
            `INSERT INTO educator_verification_audits(id,case_id,actor_user_id,event_type,next_status,notes) VALUES($1,$2,$3,'pass2u_failed','verified',$4)`,
            [randomUUID(), caseId, userId, message],
          )
        await client.query("COMMIT")
        throw error
      }
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined)
      throw error
    } finally {
      client.release()
    }
  }

  app.get("/health/live", async () => ({ status: "ok" }))
  app.get("/health/ready", async (_request, reply) => {
    try {
      const schema = await db.query<{ ready: boolean }>(
        "SELECT to_regclass('public.city_deal_alerts') IS NOT NULL AND to_regclass('public.business_review_comments') IS NOT NULL AND to_regclass('public.offer_interest_submissions') IS NOT NULL AND to_regclass('public.catering_profiles') IS NOT NULL AND to_regclass('public.catering_requests') IS NOT NULL AND to_regclass('public.discover_markets') IS NOT NULL AS ready",
      )
      if (!schema.rows[0]?.ready) throw new Error('Launch schema is unavailable')
      return { status: "ready" }
    } catch {
      return reply.code(503).send({ status: "not_ready" })
    }
  })

  app.get(
    "/api/cities",
    { config: { rateLimit: { max: 45, timeWindow: "1 minute" } } },
    async (request) => {
      const { q, kind } = parse(
        z.object({
          q: z.string().trim().min(1).max(100),
          kind: z.enum(["city", "address"]).default("city"),
        }),
        request.query,
      )
      return { cities: await searchCities(q, kind), manualEntryAllowed: true }
    },
  )

  app.post(
    "/api/newsletter",
    { config: { rateLimit: { max: 8, timeWindow: "15 minutes" } } },
    async (request, reply) => {
      const { email } = parse(
        z.object({ email: z.email().transform((value) => value.toLowerCase()) }),
        request.body,
      )
      await db.query(
        `INSERT INTO newsletter_subscriptions(email,subscribed,subscribed_at,unsubscribed_at,updated_at)
         VALUES($1,true,now(),null,now())
         ON CONFLICT (email) DO UPDATE SET subscribed=true,subscribed_at=now(),unsubscribed_at=null,updated_at=now()`,
        [email],
      )
      await db.query("UPDATE users SET email_updates=true,updated_at=now() WHERE personal_email=$1 OR work_email=$1", [email])
      return reply.code(201).send({ ok: true })
    },
  )

  app.post(
    "/api/auth/register",
    { config: { rateLimit: { max: 8, timeWindow: "15 minutes" } } },
    async (request, reply) => {
      const body = parse(
        z.object({
          firstName: z.string().trim().min(2).max(80),
          lastName: z.string().trim().min(2).max(80),
          schoolEmail: z.email().transform((v) => v.toLowerCase()),
          returnTo: z.string().max(200).optional(),
          offersEmail: offersEmailSchema,
          mobile: z.string().trim().max(30).optional(),
          city: usCitySchema,
          password: z.string().min(8).max(128),
          smsConsent: z.boolean().default(false),
          role: z.enum(["K-12 educator", "College professor"]),
          roleAttestation: z.literal(true),
        }),
        request.body,
      )
      requireVerificationEmailDelivery()
      const id = randomUUID()
      const caseId = randomUUID()
      const normalized = normalizeEmail(body.schoolEmail)
      if (!normalized)
        throw Object.assign(new Error("Enter a valid email address."), {
          statusCode: 400,
        })
      const client = await db.connect()
      try {
        await client.query("BEGIN")
        await client.query(
          `INSERT INTO users(id,personal_email,password_hash,first_name,last_name,mobile,city,sms_consent,sms_consent_version,sms_consented_at,offers_email)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [
            id,
            body.schoolEmail,
            await hashPassword(body.password),
            body.firstName,
            body.lastName,
            body.mobile || null,
            body.city,
            body.smsConsent,
            body.smsConsent ? "v1-2026-08" : null,
            body.smsConsent ? new Date() : null,
            body.offersEmail ?? null,
          ],
        )
        await client.query(
          `INSERT INTO educator_verification_cases(id,user_id,work_email,selected_role,normalized_domain,status) VALUES($1,$2,$3,$4,$5,'email_pending')`,
          [caseId, id, normalized.email, body.role, normalized.hostname],
        )
        await client.query(
          `INSERT INTO educator_verification_audits(id,case_id,actor_user_id,event_type,next_status) VALUES($1,$2,$3,'created','email_pending')`,
          [randomUUID(), caseId, id],
        )
        await client.query("COMMIT")
      } catch (error: any) {
        await client.query("ROLLBACK")
        if (error.code === "23505")
          return reply
            .code(409)
            .send({
            error: "An account already exists for this email address.",
            })
        throw error
      } finally {
        client.release()
      }
      const verificationUrl = await sendEducatorVerification(
        request,
        id,
        body.schoolEmail,
        body.returnTo,
      )
      if (resend && config.RESEND_TO_EMAIL) {
        const { error } = await resend.emails.send({
          from: config.RESEND_FROM_EMAIL,
          to: config.RESEND_TO_EMAIL,
          subject: "New TeachersVIP member registration",
          html: newUserEmailHtml({
            firstName: body.firstName,
            lastName: body.lastName,
            schoolEmail: body.schoolEmail,
            offersEmail: body.offersEmail ?? body.schoolEmail,
            city: body.city,
          }),
          text: `New TeachersVIP member\n\nName: ${body.firstName} ${body.lastName}\nSchool email (used for educator verification): ${body.schoolEmail}\nPreferred offers and RSVP contact email: ${body.offersEmail ?? body.schoolEmail}\nCity: ${body.city}`,
        })
        if (error)
          app.log.error(
            { resendError: error },
            "Resend rejected the new-user notification",
          )
      }
      await createSession(reply, id)
      return reply
        .code(201)
        .send({
          ok: true,
          ...(config.NODE_ENV !== "production" && !resend
            ? { verificationUrl }
            : {}),
        })
    },
  )

  app.post(
    "/api/auth/sign-in",
    { config: { rateLimit: { max: 10, timeWindow: "15 minutes" } } },
    async (request, reply) => {
      const body = parse(
        z.object({
          email: z.email().transform((v) => v.toLowerCase()),
          password: z.string().min(1),
        }),
        request.body,
      )
      const result = await db.query<{ id: string, password_hash: string }>(
        "SELECT id,password_hash FROM users WHERE personal_email=$1",
        [body.email],
      )
      const user = result.rows[0]
      if (!user || !(await verifyPassword(body.password, user.password_hash)))
        return reply.code(401).send({ error: "Invalid email or password." })
      await createSession(reply, user.id)
      return { ok: true }
    },
  )

  app.post(
    "/api/auth/forgot-password",
    { config: { rateLimit: { max: 5, timeWindow: "1 hour" } } },
    async (request) => {
      const { email } = parse(
        z.object({ email: z.email().transform((v) => v.toLowerCase()) }),
        request.body,
      )
      const result = await db.query<{ id: string, personal_email: string }>(
        "SELECT id,personal_email FROM users WHERE personal_email=$1",
        [email],
      )
      const user = result.rows[0]
      if (!user) return { ok: true }
      const token = randomToken()
      await db.query(
        "INSERT INTO password_resets(id,user_id,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '30 minutes')",
        [randomUUID(), user.id, tokenHash(token)],
      )
      const resetUrl = `${config.APP_URL}/reset-password?token=${encodeURIComponent(token)}`
      if (resend) {
        const { error } = await resend.emails.send({
          from: config.RESEND_FROM_EMAIL,
          to: user.personal_email,
          subject: "Reset your TeachersVIP password",
          html: passwordResetEmailHtml(resetUrl),
          text: `Reset your TeachersVIP password\n\nThis secure link expires in 30 minutes:\n\n${resetUrl}`,
        })
        if (error)
          throw Object.assign(
            new Error(
              "The password reset email could not be sent. Please try again shortly.",
            ),
            { statusCode: 502 },
          )
      } else if (config.NODE_ENV === "development")
        app.log.info(
          { resetUrl },
          "Resend is not configured; development password reset URL",
        )
      return {
        ok: true,
        ...(config.NODE_ENV === "development" && !resend ? { resetUrl } : {}),
      }
    },
  )

  app.post("/api/auth/reset-password", async (request) => {
    const body = parse(
      z.object({
        token: z.string().min(20),
        password: z.string().min(8).max(128),
      }),
      request.body,
    )
    const client = await db.connect()
    try {
      await client.query("BEGIN")
      const result = await client.query<{ id: string, user_id: string }>(
        "SELECT id,user_id FROM password_resets WHERE token_hash=$1 AND consumed_at IS NULL AND expires_at>now() FOR UPDATE",
        [tokenHash(body.token)],
      )
      const reset = result.rows[0]
      if (!reset)
        throw Object.assign(
          new Error("This password reset link is invalid or expired."),
          { statusCode: 400 },
        )
      await client.query(
        "UPDATE users SET password_hash=$1,updated_at=now() WHERE id=$2",
        [await hashPassword(body.password), reset.user_id],
      )
      await client.query(
        "UPDATE password_resets SET consumed_at=now() WHERE id=$1",
        [reset.id],
      )
      await client.query(
        "UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL",
        [reset.user_id],
      )
      await client.query("COMMIT")
      return { ok: true }
    } catch (error) {
      await client.query("ROLLBACK")
      throw error
    } finally {
      client.release()
    }
  })

  app.post("/api/auth/sign-out", async (request, reply) => {
    const raw = request.cookies[SESSION_COOKIE]
    if (raw)
      await db.query(
        "UPDATE sessions SET revoked_at=now() WHERE token_hash=$1",
        [tokenHash(raw)],
      )
    reply.clearCookie(SESSION_COOKIE, { path: "/" })
    return { ok: true }
  })

  app.get("/api/auth/session", async (request, reply) => {
    reply.header("Cache-Control", "no-store")
    const user = request.currentUser
    if (user && !user.is_demo && !user.educator_verified_at && user.verification_status === "manual_review") {
      const promoted = await autoApproveListedDomain(user.id)
      if (promoted) {
        user.work_email = promoted.work_email
        user.educator_verified_at = promoted.educator_verified_at
        user.verification_status = "verified"
        try {
          await issuePass2UForUser(user.id, promoted.caseId)
        } catch (error) {
          app.log.error({ error, userId: user.id }, "Automatic Pass2U issuance failed after domain approval")
        }
      }
    }
    return {
      user: user
        ? {
            ...user,
            verified: Boolean(user.educator_verified_at),
            is_superadmin: isSuperadmin(user),
          }
        : null,
    }
  })

  app.get("/api/auth/admin-registration-status", async () => {
    const result = await db.query<{ available: boolean }>(
      `SELECT (completed_at IS NULL AND NOT EXISTS (SELECT 1 FROM users WHERE is_superadmin)) available FROM superadmin_bootstrap WHERE id=true`,
    )
    return { available: Boolean(result.rows[0]?.available) }
  })

  app.post(
    "/api/auth/admin-register",
    { config: { rateLimit: { max: 5, timeWindow: "1 hour" } } },
    async (request, reply) => {
      const body = parse(
        z.object({
          pin: z.string().regex(/^\d{4,12}$/),
          firstName: z.string().trim().min(2).max(80),
          lastName: z.string().trim().min(2).max(80),
          email: z.email().transform((value) => value.toLowerCase()),
          password: z.string().min(12).max(128),
          city: usCitySchema,
        }),
        request.body,
      )
      if (body.pin !== config.SUPERADMIN_REGISTRATION_PIN)
        return reply
          .code(403)
          .send({ error: "The registration PIN is incorrect." })
      const client = await db.connect()
      let userId: string = randomUUID()
      try {
        await client.query("BEGIN")
        const claim = await client.query<{ available: boolean }>(
          `SELECT (completed_at IS NULL AND NOT EXISTS (SELECT 1 FROM users WHERE is_superadmin)) available FROM superadmin_bootstrap WHERE id=true FOR UPDATE`,
        )
        if (!claim.rows[0]?.available) {
          await client.query("ROLLBACK")
          return reply
            .code(409)
            .send({
              error: "Superadmin registration has already been completed.",
            })
        }
        const existing = await client.query<{
          id: string
          password_hash: string
          is_demo: boolean
        }>(
          "SELECT id,password_hash,is_demo FROM users WHERE personal_email=$1 FOR UPDATE",
          [body.email],
        )
        if (existing.rows[0]) {
          if (existing.rows[0].is_demo) {
            await client.query('ROLLBACK')
            return reply.code(403).send({ error: 'The demo preview account cannot become an administrator.' })
          }
          if (
            !(await verifyPassword(
              body.password,
              existing.rows[0].password_hash,
            ))
          ) {
            await client.query("ROLLBACK")
            return reply
              .code(401)
              .send({
                error:
                  "That email already has an account. Enter its current password to continue.",
              })
          }
          userId = existing.rows[0].id
          await client.query(
            "UPDATE users SET first_name=$1,last_name=$2,city=$3,educator_verified_at=COALESCE(educator_verified_at,now()),is_superadmin=true,updated_at=now() WHERE id=$4",
            [body.firstName, body.lastName, body.city, userId],
          )
        } else {
          await client.query(
            `INSERT INTO users(id,personal_email,password_hash,first_name,last_name,city,educator_verified_at,is_superadmin) VALUES($1,$2,$3,$4,$5,$6,now(),true)`,
            [
              userId,
              body.email,
              await hashPassword(body.password),
              body.firstName,
              body.lastName,
              body.city,
            ],
          )
        }
        await client.query(
          "INSERT INTO member_cards(id,user_id,member_id) VALUES($1,$2,$3)",
          [
            randomUUID(),
            userId,
            `TVIP-${randomUUID().replaceAll("-", "").slice(0, 10).toUpperCase()}`,
          ],
        )
        await client.query(
          "UPDATE superadmin_bootstrap SET completed_at=now(),completed_by=$1 WHERE id=true",
          [userId],
        )
        await client.query("COMMIT")
      } catch (error: any) {
        await client.query("ROLLBACK")
        if (error.code === "23505")
          return reply
            .code(409)
            .send({ error: "An account already exists for this email." })
        throw error
      } finally {
        client.release()
      }
      await createSession(reply, userId)
      return reply.code(201).send({ ok: true })
    },
  )

  app.get("/api/admin/overview", async (request) => {
    const admin = requireSuperadmin(request)
    const optionalQuery = async <T,>(
      query: Promise<{ rows: T[] }>,
      fallback: { rows: T[] },
    ) => {
      try {
        return await query
      } catch (error) {
        app.log.warn({ error }, "Optional admin dashboard query failed")
        return fallback
      }
    }
    const [
      businesses,
      deals,
      members,
      uses,
      inquiries,
      audit,
      verificationQueue,
      activationMetrics,
    ] = await Promise.all([
      optionalQuery(
        db.query(`SELECT b.id,b.name,b.category,b.description,b.image_url,b.website_url,b.distance,b.hours,b.is_open,b.opening_hours,b.hours_timezone,b.address,b.latitude,b.longitude,b.published,b.market_id,
        COALESCE((SELECT json_agg(json_build_object('id',l.id,'name',l.location_name,'address',l.address,'timezone',l.timezone,'radiusMeters',l.geofence_radius_m,'latitude',l.latitude,'longitude',l.longitude) ORDER BY l.created_at) FROM business_locations l WHERE l.business_id=b.id AND l.active),'[]'::json) locations
        FROM businesses b ORDER BY b.display_order NULLS LAST,b.name,b.id`),
        { rows: [] } as { rows: unknown[] },
      ),
      optionalQuery(
        db.query(
          `SELECT d.id,d.business_id,d.title,d.description,d.channel,d.category,d.restrictions,d.estimated_savings_cents,d.featured,d.sponsored,d.giveaway,d.image_url,d.published,d.coming_soon,d.market_id,d.starts_at,d.ends_at,d.created_at,d.redemption_method,d.display_ttl_seconds,d.usage_limit_count,d.usage_limit_period,d.usage_limit_scope,d.tracking_mode,d.cta_type,d.event_name,b.name business_name FROM deals d JOIN businesses b ON b.id=d.business_id ORDER BY d.created_at DESC`,
        ),
        { rows: [] } as { rows: unknown[] },
      ),
      optionalQuery(db.query(`SELECT COUNT(*)::int count FROM users WHERE NOT is_demo`), {
        rows: [{ count: 0 }],
      } as { rows: { count: number }[] }),
      optionalQuery(
        db.query(
          `SELECT COUNT(*)::int count,COUNT(DISTINCT user_id)::int unique_educators,GREATEST(COUNT(*)-COUNT(DISTINCT user_id),0)::int repeat_usage FROM deal_activations WHERE outcome='successful' AND activation_type='verified_on_site'`,
        ),
        { rows: [{ count: 0, unique_educators: 0, repeat_usage: 0 }] } as {
          rows: {
            count: number
            unique_educators: number
            repeat_usage: number
          }[]
        },
      ),
      optionalQuery(
        db.query(`SELECT a.id,a.business_name,a.contact_name,a.contact_email business_email,a.proposed_offer proposed_deal,a.pos_system,a.redemption_method,a.display_ttl_seconds,a.usage_limit_count,a.usage_limit_period,a.usage_limit_scope,a.tracking_mode,a.status,a.created_at,
        COALESCE((SELECT json_agg(json_build_object('id',l.id,'name',l.location_name,'address',l.address,'timezone',l.timezone,'radiusMeters',l.geofence_radius_m,'latitude',l.latitude,'longitude',l.longitude) ORDER BY l.created_at) FROM business_application_locations l WHERE l.application_id=a.id),'[]'::json) locations
        FROM business_applications a ORDER BY a.created_at DESC LIMIT 50`),
        { rows: [] } as { rows: unknown[] },
      ),
      optionalQuery(
        db.query(
          `SELECT a.id,a.action,a.entity_type,a.entity_id,a.metadata,a.created_at,u.first_name,u.last_name FROM admin_audit_log a JOIN users u ON u.id=a.user_id ORDER BY a.created_at DESC LIMIT 50`,
        ),
        { rows: [] } as { rows: unknown[] },
      ),
      optionalQuery(
        db.query(
          `SELECT c.id,c.work_email email,c.selected_role role,c.normalized_domain domain,c.status,array_to_string(c.reason_codes,', ') reason,d.classification,i.source_code source FROM educator_verification_cases c LEFT JOIN educator_domains d ON d.id=c.domain_id LEFT JOIN education_institutions i ON i.id=c.institution_id WHERE c.status='manual_review' AND c.email_verified_at IS NOT NULL ORDER BY c.created_at ASC`,
        ),
        { rows: [] } as { rows: unknown[] },
      ),
      optionalQuery(
        db.query(
          `SELECT b.name business_name,COALESCE(bl.location_name,bl.address,'Unknown location') location_name,COUNT(*)::int activations,COUNT(DISTINCT a.user_id)::int unique_educators,GREATEST(COUNT(*)-COUNT(DISTINCT a.user_id),0)::int repeat_usage FROM deal_activations a JOIN businesses b ON b.id=a.business_id LEFT JOIN business_locations bl ON bl.id=a.business_location_id WHERE a.outcome='successful' AND a.activation_type='verified_on_site' GROUP BY b.id,b.name,bl.id,bl.location_name,bl.address ORDER BY activations DESC,b.name`,
        ),
        { rows: [] } as { rows: unknown[] },
      ),
    ])
    return {
      businesses: businesses.rows.map(row => withOpeningStatus(row as Parameters<typeof withOpeningStatus>[0])),
      deals: deals.rows,
      inquiries: inquiries.rows,
      audit: audit.rows,
      verificationQueue: verificationQueue.rows,
      activationMetrics: activationMetrics.rows,
      metrics: {
        members: members.rows[0].count,
        uses: uses.rows[0].count,
        verifiedOnSiteActivations: uses.rows[0].count,
        uniqueEducators: uses.rows[0].unique_educators,
        repeatUsage: uses.rows[0].repeat_usage,
      },
      adminEmail: admin.personal_email,
    }
  })

  app.get("/api/admin/creator-network", async (request) => {
    requireSuperadmin(request)
    const query = parse(
      z.object({
        city: z.string().trim().max(120).optional(),
        platform: z.string().trim().max(64).optional(),
        niche: z.string().trim().max(80).optional(),
        followerRange: z.string().trim().max(80).optional(),
        status: z.enum(["new", "contacted", "archived"]).optional(),
      }),
      request.query,
    )
    const [submissions, cities, platforms, niches, followerRanges] =
      await Promise.all([
        db.query(
          `SELECT id,full_name,city,educator_email,contact_information,
            social_handles,platforms,follower_range,content_niches,
            sample_content,opportunity_interests,contact_consent,status,
            email_verified_at,created_at,updated_at
           FROM creator_network_submissions
           WHERE email_verified_at IS NOT NULL
             AND ($1::text IS NULL OR lower(city)=lower($1))
             AND ($2::text IS NULL OR $2=ANY(platforms))
             AND ($3::text IS NULL OR $3=ANY(content_niches))
             AND ($4::text IS NULL OR follower_range=$4)
             AND ($5::text IS NULL OR status=$5)
           ORDER BY created_at DESC
           LIMIT 250`,
          [
            query.city ?? null,
            query.platform ?? null,
            query.niche ?? null,
            query.followerRange ?? null,
            query.status ?? null,
          ],
        ),
        db.query<{ value: string }>(
          `SELECT DISTINCT city AS value FROM creator_network_submissions WHERE email_verified_at IS NOT NULL ORDER BY value`,
        ),
        db.query<{ value: string }>(
          `SELECT DISTINCT platform AS value
           FROM creator_network_submissions
           CROSS JOIN LATERAL unnest(platforms) AS platform
           WHERE email_verified_at IS NOT NULL
           ORDER BY value`,
        ),
        db.query<{ value: string }>(
          `SELECT DISTINCT niche AS value
           FROM creator_network_submissions
           CROSS JOIN LATERAL unnest(content_niches) AS niche
           WHERE email_verified_at IS NOT NULL
           ORDER BY value`,
        ),
        db.query<{ value: string }>(
          `SELECT DISTINCT follower_range AS value FROM creator_network_submissions WHERE email_verified_at IS NOT NULL ORDER BY value`,
        ),
      ])
    return {
      submissions: submissions.rows,
      filters: {
        cities: cities.rows.map((row) => row.value),
        platforms: platforms.rows.map((row) => row.value),
        niches: niches.rows.map((row) => row.value),
        followerRanges: followerRanges.rows.map((row) => row.value),
      },
    }
  })

  app.patch("/api/admin/creator-network/:id", async (request) => {
    const admin = requireSuperadmin(request)
    const { id } = parse(z.object({ id: z.string().uuid() }), request.params)
    const body = parse(
      z.object({ status: z.enum(["new", "contacted", "archived"]) }),
      request.body,
    )
    const updated = await db.query<{ id: string }>(
       `UPDATE creator_network_submissions
       SET status=$1,updated_at=now()
       WHERE id=$2 AND email_verified_at IS NOT NULL
       RETURNING id`,
      [body.status, id],
    )
    if (!updated.rows[0])
      throw Object.assign(new Error("Creator submission not found."), {
        statusCode: 404,
      })
    await db.query(
      `INSERT INTO admin_audit_log(id,user_id,action,entity_type,entity_id,metadata)
       VALUES($1,$2,'updated','creator_network_submission',$3,$4)`,
      [randomUUID(), admin.id, id, JSON.stringify({ status: body.status })],
    )
    return { ok: true }
  })

  app.get("/api/admin/activation-analytics", async (request) => {
    requireSuperadmin(request)
    const query = parse(
      z.object({
        dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        businessId: z.string().trim().min(1).max(160).optional(),
        locationId: z.string().trim().min(1).max(160).optional(),
      }),
      request.query,
    )
    if (query.dateFrom && query.dateTo && query.dateFrom > query.dateTo)
      throw Object.assign(new Error("Start date must be on or before end date."), {
        statusCode: 400,
      })
    const values = [
      query.dateFrom ?? null,
      query.dateTo ?? null,
      query.businessId ?? null,
      query.locationId ?? null,
    ]
    const [metrics, activity, businesses, locations] = await Promise.all([
      db.query<{
        verified_on_site_activations: number
        unique_educators: number
        repeat_usage: number
        online_offer_accesses: number
        denied_on_site_attempts: number
      }>(
        `WITH filtered AS (
           SELECT a.* FROM deal_activations a
           WHERE ($1::date IS NULL OR a.created_at >= $1::date)
             AND ($2::date IS NULL OR a.created_at < ($2::date + interval '1 day'))
             AND ($3::text IS NULL OR a.business_id=$3)
             AND ($4::text IS NULL OR a.business_location_id=$4)
         ), ranked AS (
           SELECT *,row_number() OVER (PARTITION BY user_id,business_id,business_location_id ORDER BY created_at) AS visit_number
           FROM filtered
           WHERE outcome='successful' AND activation_type='verified_on_site'
         )
         SELECT
           (SELECT count(*)::int FROM ranked) AS verified_on_site_activations,
           (SELECT count(DISTINCT user_id)::int FROM ranked) AS unique_educators,
           (SELECT count(*)::int FROM ranked WHERE visit_number > 1) AS repeat_usage,
           (SELECT count(*)::int FROM filtered WHERE outcome='successful' AND activation_type='online_offer_access') AS online_offer_accesses,
           (SELECT count(*)::int FROM filtered WHERE outcome='denied' AND activation_type='verified_on_site') AS denied_on_site_attempts`,
        values,
      ),
      db.query<{
        business_name: string
        location_name: string | null
        activations: number
        unique_educators: number
        repeat_usage: number
      }>(
        `WITH ranked AS (
           SELECT a.*,row_number() OVER (PARTITION BY a.user_id,a.business_id,a.business_location_id ORDER BY a.created_at) AS visit_number
           FROM deal_activations a
           WHERE a.outcome='successful' AND a.activation_type='verified_on_site'
             AND ($1::date IS NULL OR a.created_at >= $1::date)
             AND ($2::date IS NULL OR a.created_at < ($2::date + interval '1 day'))
             AND ($3::text IS NULL OR a.business_id=$3)
             AND ($4::text IS NULL OR a.business_location_id=$4)
         )
         SELECT b.name AS business_name,COALESCE(bl.location_name,bl.address,'Unknown location') AS location_name,
           count(*)::int AS activations,count(DISTINCT ranked.user_id)::int AS unique_educators,
           count(*) FILTER (WHERE visit_number > 1)::int AS repeat_usage
         FROM ranked
         JOIN businesses b ON b.id=ranked.business_id
         LEFT JOIN business_locations bl ON bl.id=ranked.business_location_id
         GROUP BY b.id,b.name,bl.id,bl.location_name,bl.address
         ORDER BY activations DESC,b.name
         LIMIT 250`,
        values,
      ),
      db.query<{ id: string, name: string }>(
        "SELECT id,name FROM businesses ORDER BY name",
      ),
      db.query<{ id: string, business_id: string, name: string }>(
        `SELECT l.id,l.business_id,concat(b.name,' · ',COALESCE(l.location_name,l.address)) AS name
         FROM business_locations l JOIN businesses b ON b.id=l.business_id
         WHERE l.active ORDER BY b.name,l.location_name,l.address`,
      ),
    ])
    return {
      metrics: metrics.rows[0] ?? {
        verified_on_site_activations: 0,
        unique_educators: 0,
        repeat_usage: 0,
        online_offer_accesses: 0,
        denied_on_site_attempts: 0,
      },
      activity: activity.rows,
      filters: { businesses: businesses.rows, locations: locations.rows },
    }
  })

  app.get("/api/admin/business-reviews", async (request) => {
    requireSuperadmin(request)
    const query = parse(
      z.object({
        status: z.enum(["pending", "approved", "rejected"]).optional(),
        businessId: z.string().trim().min(1).max(160).optional(),
      }),
      request.query,
    )
    const result = await db.query(
      `SELECT r.id,r.business_id,r.rating,r.review_text,r.status,r.moderation_notes,r.created_at,r.updated_at,
        b.name AS business_name,u.first_name,u.last_name,a.activation_type,a.created_at AS activated_at
       FROM business_reviews r
       JOIN businesses b ON b.id=r.business_id
       JOIN users u ON u.id=r.user_id
       JOIN deal_activations a ON a.id=r.activation_id
       WHERE ($1::text IS NULL OR r.status=$1)
         AND ($2::text IS NULL OR r.business_id=$2)
       ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END,r.created_at DESC
       LIMIT 250`,
      [query.status ?? null, query.businessId ?? null],
    )
    return { reviews: result.rows }
  })

  app.patch("/api/admin/business-reviews/:id", async (request) => {
    const admin = requireSuperadmin(request)
    const { id } = parse(z.object({ id: z.string().uuid() }), request.params)
    const body = parse(
      z.object({
        status: z.enum(["approved", "rejected"]),
        moderationNotes: z.string().trim().max(1000).optional(),
      }),
      request.body,
    )
    const updated = await db.query<{ id: string }>(
      `UPDATE business_reviews
       SET status=$1,moderation_notes=$2,moderated_by_user_id=$3,moderated_at=now(),updated_at=now()
       WHERE id=$4 RETURNING id`,
      [body.status, body.moderationNotes || null, admin.id, id],
    )
    if (!updated.rows[0])
      throw Object.assign(new Error("Business review not found."), { statusCode: 404 })
    await db.query(
      `INSERT INTO admin_audit_log(id,user_id,action,entity_type,entity_id,metadata)
       VALUES($1,$2,'updated','business_review',$3,$4)`,
      [randomUUID(), admin.id, id, JSON.stringify({ status: body.status })],
    )
    return { ok: true }
  })

  app.get("/api/admin/verifications", async (request) => {
    requireSuperadmin(request)
    const result =
      await db.query(`SELECT c.id,c.user_id,c.work_email,c.selected_role,c.status,c.reason_codes,c.review_notes,c.created_at,c.email_verified_at,
      c.normalized_domain,i.name institution_name,d.classification domain_classification,d.decision domain_decision,d.evidence,d.evidence_url,
      u.first_name,u.last_name,w.status wallet_status,w.last_error wallet_error
      FROM educator_verification_cases c JOIN users u ON u.id=c.user_id
      LEFT JOIN education_institutions i ON i.id=c.institution_id LEFT JOIN educator_domains d ON d.id=c.domain_id
      LEFT JOIN wallet_passes w ON w.user_id=c.user_id AND w.provider='pass2u'
      WHERE c.status='manual_review' AND c.email_verified_at IS NOT NULL ORDER BY c.created_at ASC`)
    return { cases: result.rows }
  })

  app.get("/api/admin/educators", async (request, reply) => {
    requireSuperadmin(request)
    const query = parse(z.object({ search: z.string().trim().max(150).default(''), page: z.coerce.number().int().min(1).default(1) }), request.query)
    const where = `WHERE u.educator_verified_at IS NOT NULL AND NOT u.is_demo AND NOT u.is_superadmin
      AND ($1::text='' OR position(lower($1) in lower(concat_ws(' ',u.first_name,u.last_name,u.work_email,u.personal_email,m.member_id,u.city)))>0)`
    const [educators, totals] = await Promise.all([
      db.query(`SELECT u.id,concat_ws(' ',u.first_name,u.last_name) full_name,COALESCE(u.work_email,u.personal_email) email,m.member_id,u.city,u.educator_verified_at verified_at
        FROM users u LEFT JOIN member_cards m ON m.user_id=u.id ${where}
        ORDER BY u.educator_verified_at DESC,u.id LIMIT 50 OFFSET $2`, [query.search, (query.page - 1) * 50]),
      db.query(`SELECT count(*)::int educators FROM users u LEFT JOIN member_cards m ON m.user_id=u.id ${where}`, [query.search]),
    ])
    return reply.header('Cache-Control', 'no-store').send({ educators: educators.rows, totals: totals.rows[0], page: query.page, pageSize: 50 })
  })

  app.get("/api/admin/domains", async (request) => {
    requireSuperadmin(request)
    const result =
      await db.query(`SELECT d.id,d.normalized_domain,d.registrable_domain,d.classification,d.decision,d.eligible_role,d.evidence,d.evidence_url,d.reviewed_at,
      i.name institution_name,i.source_code,i.source_institution_id,i.website_url institution_website
      FROM educator_domains d LEFT JOIN education_institutions i ON i.id=d.institution_id
      ORDER BY CASE WHEN d.reviewed_at IS NULL THEN 0 ELSE 1 END,d.updated_at DESC LIMIT 250`)
    return { domains: result.rows }
  })

  app.patch("/api/admin/verifications/:id", async (request) => {
    const admin = requireSuperadmin(request)
    const { id } = parse(z.object({ id: z.string().uuid() }), request.params)
    const body = parse(
      z.object({
        action: z.enum(["approve", "reject", "request_information"]),
        notes: z.string().trim().min(2).max(2000),
      }),
      request.body,
    )
    const client = await db.connect()
    let userId = ""
    let approvalEmail = ""
    let nextStatus = "manual_review"
    try {
      await client.query("BEGIN")
      const selected = await client.query<{
        user_id: string
        work_email: string
        status: string
      }>(
        "SELECT user_id,work_email,status FROM educator_verification_cases WHERE id=$1 FOR UPDATE",
        [id],
      )
      const verificationCase = selected.rows[0]
      if (!verificationCase)
        throw Object.assign(new Error("Verification case not found."), {
          statusCode: 404,
        })
      if (verificationCase.status !== "manual_review")
        throw Object.assign(
          new Error("Confirm the educator email before reviewing eligibility."),
          { statusCode: 409 },
        )
      userId = verificationCase.user_id
      approvalEmail = verificationCase.work_email
      nextStatus =
        body.action === "approve"
          ? "verified"
          : body.action === "reject"
            ? "rejected"
            : "manual_review"
      await client.query(
        `UPDATE educator_verification_cases SET status=$1,review_notes=$2,reviewed_at=now(),reviewed_by=$3,updated_at=now() WHERE id=$4`,
        [nextStatus, body.notes, admin.id, id],
      )
      if (body.action === "approve") {
        await client.query(
          "UPDATE users SET work_email=$1,educator_verified_at=now(),updated_at=now() WHERE id=$2",
          [verificationCase.work_email, userId],
        )
        await ensureMemberCard(client, userId)
      } else if (body.action === "reject") {
        await client.query(
          "UPDATE users SET educator_verified_at=NULL,updated_at=now() WHERE id=$1",
          [userId],
        )
        await client.query(
          `UPDATE member_cards SET status='suspended' WHERE user_id=$1`,
          [userId],
        )
      }
      const eventType =
        body.action === "approve"
          ? "approved"
          : body.action === "reject"
            ? "rejected"
            : "request_information"
      await client.query(
        `INSERT INTO educator_verification_audits(id,case_id,actor_user_id,event_type,previous_status,next_status,notes) VALUES($1,$2,$3,$4,$5,$6,$7)`,
        [
          randomUUID(),
          id,
          admin.id,
          eventType,
          verificationCase.status,
          nextStatus,
          body.notes,
        ],
      )
      await client.query(
        `INSERT INTO admin_audit_log(id,user_id,action,entity_type,entity_id,metadata) VALUES($1,$2,$3,'educator_verification',$4,$5)`,
        [
          randomUUID(),
          admin.id,
          body.action,
          id,
          JSON.stringify({ nextStatus, notes: body.notes }),
        ],
      )
      await client.query("COMMIT")
    } catch (error) {
      await client.query("ROLLBACK")
      throw error
    } finally {
      client.release()
    }
    let walletStatus: string | null = null
    let approvalEmailAccepted = false
    if (nextStatus === "verified") {
      try {
        if (!resend) throw new Error("Resend is not configured")
        const signIn = new URL("/sign-in", config.NODE_ENV === "production" ? "https://teachersvip.net" : config.APP_URL)
        const { error } = await resend.emails.send({
          from: config.RESEND_FROM_EMAIL,
          to: approvalEmail,
          subject: "Your TeachersVIP educator eligibility has been approved",
          text: `You're approved! Your TeachersVIP educator membership is now active. Sign in to view your membership card and explore educator offers.\n\n${signIn}`,
        }, { idempotencyKey: `educator-approval-${id}` })
        if (error) throw error
        approvalEmailAccepted = true
      } catch (error) {
        app.log.error({ error, userId }, "Educator approval email failed")
      }
      try {
        walletStatus = (await issuePass2UForUser(userId, id)).status
      } catch (error) {
        app.log.error(
          { error, userId },
          "Pass2U issuance after manual approval failed",
        )
        walletStatus = "failed"
      }
    }
    return { ok: true, status: nextStatus, walletStatus, approvalEmailAccepted }
  })

  app.patch("/api/admin/domains/:id", async (request) => {
    const admin = requireSuperadmin(request)
    const { id } = parse(z.object({ id: z.string().uuid() }), request.params)
    const body = parse(
      z
        .object({
          classification: z.enum([
            "staff_only",
            "shared_staff_student",
            "personal_provider",
            "unknown",
          ]),
          decision: z.enum(["auto_eligible", "manual_review", "blocked"]),
          eligibleRole: z
            .enum(["K-12 educator", "College professor", "both"])
            .nullable(),
          evidence: z.string().trim().max(2000).nullable(),
          evidenceUrl: z.url().nullable(),
        })
        .superRefine((value, context) => {
          if (
            value.decision === "auto_eligible" &&
            (value.classification !== "staff_only" ||
              !value.eligibleRole ||
              !value.evidence)
          )
            context.addIssue({
              code: "custom",
              message:
                "Automatic eligibility requires a staff-only classification, eligible role, and evidence.",
            })
        }),
      request.body,
    )
    const client = await db.connect()
    try {
      await client.query("BEGIN")
      const previous = await client.query<{
        classification: string
        decision: string
      }>(
        "SELECT classification,decision FROM educator_domains WHERE id=$1 FOR UPDATE",
        [id],
      )
      if (!previous.rows[0])
        throw Object.assign(new Error("Educator domain not found."), {
          statusCode: 404,
        })
      await client.query(
        `UPDATE educator_domains SET classification=$1,decision=$2,eligible_role=$3,evidence=$4,evidence_url=$5,reviewed_at=now(),reviewed_by=$6,updated_at=now() WHERE id=$7`,
        [
          body.classification,
          body.decision,
          body.eligibleRole,
          body.evidence,
          body.evidenceUrl,
          admin.id,
          id,
        ],
      )
      await client.query(
        `INSERT INTO educator_domain_reviews(id,domain_id,previous_classification,previous_decision,classification,decision,eligible_role,evidence,evidence_url,action,reviewed_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'reviewed',$10)`,
        [
          randomUUID(),
          id,
          previous.rows[0].classification,
          previous.rows[0].decision,
          body.classification,
          body.decision,
          body.eligibleRole,
          body.evidence,
          body.evidenceUrl,
          admin.id,
        ],
      )
      await client.query(
        `INSERT INTO admin_audit_log(id,user_id,action,entity_type,entity_id,metadata) VALUES($1,$2,'reviewed','educator_domain',$3,$4)`,
        [
          randomUUID(),
          admin.id,
          id,
          JSON.stringify({
            classification: body.classification,
            decision: body.decision,
            eligibleRole: body.eligibleRole,
          }),
        ],
      )
      await client.query("COMMIT")
    } catch (error) {
      await client.query("ROLLBACK")
      throw error
    } finally {
      client.release()
    }
    return { ok: true }
  })

  app.patch("/api/admin/business-applications/:id", async (request) => {
    const admin = requireSuperadmin(request)
    const { id } = parse(z.object({ id: z.string().uuid() }), request.params)
    const body = parse(
      z
        .object({
          action: z.enum(["under_review", "reject", "approve"]),
          notes: z.string().trim().min(2).max(2000),
          businessId: z
            .string()
            .trim()
            .regex(/^[a-z0-9-]+$/)
            .max(80)
            .optional(),
          category: z.string().trim().min(2).max(60).optional(),
          description: z.string().trim().min(5).max(1000).optional(),
          imageUrl: z.string().trim().min(1).max(500).optional(),
          websiteUrl: z.url().nullable().optional(),
          dealId: z
            .string()
            .trim()
            .regex(/^[a-z0-9-]+$/)
            .max(100)
            .optional(),
          dealTitle: z.string().trim().min(2).max(160).optional(),
          dealCategory: z.string().trim().min(2).max(60).optional(),
          market: discoverMarketSchema.default(DEFAULT_DISCOVER_MARKET.id),
          restrictions: z.string().trim().min(2).max(1000).optional(),
          estimatedSavingsCents: z
            .number()
            .int()
            .min(0)
            .max(1000000)
            .optional(),
          startsAt: z.string().datetime().nullable().optional(),
          endsAt: z.string().datetime().nullable().optional(),
          publish: z.boolean().default(false),
          locations: z
            .array(
              z.object({
                applicationLocationId: z.string().uuid(),
                latitude: z.number().min(-90).max(90),
                longitude: z.number().min(-180).max(180),
                radiusMeters: z.number().int().min(25).max(5000),
              }),
            )
            .max(100)
            .optional(),
        })
        .superRefine((value, context) => {
          if (value.action !== "approve") return
          for (const field of [
            "businessId",
            "category",
            "description",
            "imageUrl",
            "dealId",
            "dealTitle",
            "dealCategory",
            "restrictions",
          ] as const)
            if (!value[field])
              context.addIssue({
                code: "custom",
                path: [field],
                message: `${field} is required for approval.`,
              })
          if (!value.locations?.length)
            context.addIssue({
              code: "custom",
              path: ["locations"],
              message:
                "Every participating location requires reviewed coordinates.",
            })
          if (
            value.startsAt &&
            value.endsAt &&
            new Date(value.endsAt) <= new Date(value.startsAt)
          )
            context.addIssue({
              code: "custom",
              path: ["endsAt"],
              message: "The offer end must be after its start.",
            })
        }),
      request.body,
    )
    const client = await db.connect()
    try {
      await client.query("BEGIN")
      const selected = await client.query<any>(
        "SELECT * FROM business_applications WHERE id=$1 FOR UPDATE",
        [id],
      )
      const application = selected.rows[0]
      if (!application)
        throw Object.assign(new Error("Business application not found."), {
          statusCode: 404,
        })
      if (["approved", "rejected"].includes(application.status))
        throw Object.assign(
          new Error("This business application has already been decided."),
          { statusCode: 409 },
        )
      if (body.action !== "approve") {
        const status = body.action === "reject" ? "rejected" : "under_review"
        await client.query(
          "UPDATE business_applications SET status=$1,review_notes=$2,reviewed_by=$3,reviewed_at=now(),updated_at=now() WHERE id=$4",
          [status, body.notes, admin.id, id],
        )
        await client.query(
          `INSERT INTO admin_audit_log(id,user_id,action,entity_type,entity_id,metadata) VALUES($1,$2,$3,'business_application',$4,$5)`,
          [
            randomUUID(),
            admin.id,
            body.action,
            id,
            JSON.stringify({ notes: body.notes }),
          ],
        )
        await client.query("COMMIT")
        return { ok: true, status }
      }
      const applicationLocations = await client.query<any>(
        "SELECT * FROM business_application_locations WHERE application_id=$1 ORDER BY created_at",
        [id],
      )
      const coordinateMap = new Map(
        body.locations!.map((location) => [
          location.applicationLocationId,
          location,
        ]),
      )
      if (
        applicationLocations.rows.length !== coordinateMap.size ||
        applicationLocations.rows.some(
          (location) => !coordinateMap.has(location.id),
        )
      )
        throw Object.assign(
          new Error(
            "Reviewed coordinates are required for every submitted business location.",
          ),
          { statusCode: 400 },
        )
      if (
        application.usage_limit_period === "promo" &&
        (!body.startsAt || !body.endsAt)
      )
        throw Object.assign(
          new Error(
            "Promotional-period limits require offer start and end dates.",
          ),
          { statusCode: 400 },
        )
      if (!application.redemption_payload_encrypted)
        throw Object.assign(
          new Error(
            "A redemption value or cashier instruction is required before approval.",
          ),
          { statusCode: 400 },
        )
      const first = applicationLocations.rows[0]
      const firstCoordinates = coordinateMap.get(first.id)!
      await requireDiscoverMarket(client, body.market)
      await client.query(
        `INSERT INTO businesses(id,name,category,description,image_url,website_url,address,latitude,longitude,published,market_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          body.businessId,
          application.business_name,
          body.category,
          body.description,
          body.imageUrl,
          body.websiteUrl ?? null,
          first.address,
          firstCoordinates.latitude,
          firstCoordinates.longitude,
          body.publish,
          body.market,
        ],
      )
      const operationalLocationIds: string[] = []
      for (
        let index = 0;
        index < applicationLocations.rows.length;
        index += 1
      ) {
        const location = applicationLocations.rows[index]
        const coordinates = coordinateMap.get(location.id)!
        const locationId = `${body.businessId}-location-${index + 1}`
        operationalLocationIds.push(locationId)
        await client.query(
          `INSERT INTO business_locations(id,business_id,location_name,address,city,region,postal_code,country_code,timezone,latitude,longitude,geofence_radius_m,source_application_location_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
          [
            locationId,
            body.businessId,
            location.location_name,
            location.address,
            location.city,
            location.region,
            location.postal_code,
            location.country_code,
            location.timezone,
            coordinates.latitude,
            coordinates.longitude,
            coordinates.radiusMeters,
            location.id,
          ],
        )
      }
      await client.query(
        `INSERT INTO deals(id,business_id,title,description,channel,category,restrictions,estimated_savings_cents,redemption_method,redemption_payload_encrypted,display_ttl_seconds,usage_limit_count,usage_limit_period,usage_limit_scope,tracking_mode,starts_at,ends_at,published,market_id) VALUES($1,$2,$3,$4,'in_person',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
        [
          body.dealId,
          body.businessId,
          body.dealTitle,
          application.proposed_offer,
          body.dealCategory,
          body.restrictions,
          body.estimatedSavingsCents ?? 0,
          application.redemption_method,
          application.redemption_payload_encrypted,
          application.display_ttl_seconds,
          application.usage_limit_count,
          application.usage_limit_period,
          application.usage_limit_scope,
          application.tracking_mode,
          body.startsAt ?? null,
          body.endsAt ?? null,
          body.publish,
          body.market,
        ],
      )
      for (const locationId of operationalLocationIds)
        await client.query(
          "INSERT INTO deal_locations(deal_id,business_location_id) VALUES($1,$2)",
          [body.dealId, locationId],
        )
      await client.query(
        `UPDATE business_applications SET status='approved',review_notes=$1,reviewed_by=$2,reviewed_at=now(),updated_at=now() WHERE id=$3`,
        [body.notes, admin.id, id],
      )
      await client.query(
        `INSERT INTO admin_audit_log(id,user_id,action,entity_type,entity_id,metadata) VALUES($1,$2,'approved','business_application',$3,$4)`,
        [
          randomUUID(),
          admin.id,
          id,
          JSON.stringify({
            businessId: body.businessId,
            dealId: body.dealId,
            locations: operationalLocationIds.length,
            published: body.publish,
          }),
        ],
      )
      await client.query("COMMIT")
      if (body.publish && body.dealId) await sendCityDealAlerts(body.dealId).catch(error => app.log.error({ error }, 'City alert delivery failed'))
      return {
        ok: true,
        status: "approved",
        businessId: body.businessId,
        dealId: body.dealId,
      }
    } catch (error) {
      await client.query("ROLLBACK")
      throw error
    } finally {
      client.release()
    }
  })

  app.get("/api/discover-markets", async (_request, reply) => {
    const { rows } = await db.query("SELECT id,name,label FROM discover_markets WHERE selectable ORDER BY display_order NULLS LAST,label,id")
    return reply.header("Cache-Control", "no-store").send({ markets: rows })
  })

  app.post("/api/admin/discover-markets", async (request, reply) => {
    const admin = requireSuperadmin(request)
    const { name, region } = parse(z.object({
      name: z.string().trim().min(2).max(80),
      region: z.string().trim().min(2).max(40),
    }), request.body)
    const label = `${name}, ${region}`
    const id = slugify(label, 100)
    if (!id) return reply.code(400).send({ error: "Enter a city and state or region." })
    const result = await db.query(
      `WITH inserted AS (
        INSERT INTO discover_markets(id,name,label) VALUES($1,$2,$3)
        ON CONFLICT DO NOTHING RETURNING id,name,label
      ), audited AS (
        INSERT INTO admin_audit_log(id,user_id,action,entity_type,entity_id,metadata)
        SELECT $4,$5,'created','discover_market',id,jsonb_build_object('label',label) FROM inserted
      )
      SELECT id,name,label FROM inserted`, [id,name,label,randomUUID(),admin.id],
    )
    if (!result.rows.length) return reply.code(409).send({ error: "This city is already in Discover." })
    return reply.code(201).send({ market: result.rows[0] })
  })

  const availableId = async (
    table: "businesses" | "deals",
    base: string,
    max: number,
  ) => {
    const root = base || (table === "deals" ? "offer" : "business")
    for (let attempt = 1; ; attempt++) {
      const suffix = attempt === 1 ? "" : `-${attempt}`
      const id =
        root.slice(0, max - suffix.length).replace(/-+$/, "") + suffix
      const taken = await db.query(`SELECT 1 FROM ${table} WHERE id=$1`, [id])
      if (!taken.rows.length) return id
    }
  }

  app.put("/api/admin/businesses/order", async (request, reply) => {
    const admin = requireSuperadmin(request)
    const order = z.array(z.string().min(1)).min(2)
    const { businessIds, previousBusinessIds } = parse(
      z.object({ businessIds: order, previousBusinessIds: order }),
      request.body,
    )
    const requestedIds = new Set(businessIds)
    const client = await db.connect()
    try {
      await client.query("BEGIN")
      await client.query("SELECT pg_advisory_xact_lock(900017, 2)")
      const current = await client.query<{ id: string }>(
        "SELECT id FROM businesses ORDER BY display_order NULLS LAST,name,id",
      )
      const currentIds = current.rows.map(({ id }) => id)
      if (currentIds.length !== previousBusinessIds.length ||
          currentIds.some((id, index) => id !== previousBusinessIds[index])) {
        await client.query("ROLLBACK")
        return reply.code(409).send({ error: "The business list changed. Review the latest order and try again." })
      }
      if (businessIds.length !== currentIds.length || currentIds.some(id => !requestedIds.has(id))) {
        await client.query("ROLLBACK")
        return reply.code(400).send({ error: "Include every business exactly once." })
      }
      await client.query(
        `UPDATE businesses b SET display_order=ordered.position::int
         FROM unnest($1::text[]) WITH ORDINALITY AS ordered(id, position)
         WHERE b.id=ordered.id AND b.display_order IS DISTINCT FROM ordered.position`,
        [businessIds],
      )
      await client.query(
        `INSERT INTO admin_audit_log(id,user_id,action,entity_type,entity_id,metadata)
         VALUES($1,$2,'reordered','business','display-order',$3)`,
        [randomUUID(), admin.id, JSON.stringify({ businessIds })],
      )
      await client.query("COMMIT")
      return { ok: true }
    } catch (error) {
      await client.query("ROLLBACK")
      throw error
    } finally {
      client.release()
    }
  })

  app.post("/api/admin/businesses", async (request) => {
    requireSuperadmin(request)
    const input = parse(
      z
        .object({
          id: z
            .string()
            .trim()
            .regex(/^[a-z0-9-]+$/)
            .max(80)
            .nullable()
            .optional(),
          name: z.string().trim().min(2).max(140),
          category: z.string().trim().min(2).max(60),
          description: z.string().trim().min(5).max(1000),
          imageUrl: z.string().trim().min(1).max(500),
          photo: businessPhotoSchema,
          market: discoverMarketSchema.optional(),
          websiteUrl: z.url().nullable().optional(),
          distance: z.string().trim().max(120).nullable().optional(),
          hours: z.string().trim().max(120).nullable().optional(),
          openingHours: openingHoursSchema,
          isOpen: z.boolean().nullable().optional(),
          address: z.string().trim().max(200).nullable().optional(),
          latitude: z.number().min(-90).max(90).nullable().optional(),
          longitude: z.number().min(-180).max(180).nullable().optional(),
          locationName: z.string().trim().max(140).default("Primary location"),
          timezone: timezoneSchema.default("UTC"),
          radiusMeters: z.number().int().min(25).max(5000).default(150),
        })
        .refine(
          (value) => (value.latitude == null) === (value.longitude == null),
          { path: ['latitude'], message: "Latitude and longitude must be supplied together." },
        ),
      request.body,
    )
    const body = {
      ...input,
      id: input.id || (await availableId("businesses", slugify(input.name, 80), 80)),
    }
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: body.timezone }).format(
        new Date(),
      )
    } catch {
      throw Object.assign(new Error("Enter a valid IANA timezone."), {
        statusCode: 400,
      })
    }
    if (body.market) await requireDiscoverMarket(db, body.market)
    const located =
      body.address && body.latitude == null
        ? await geocodeStreetAddress(config, body.address)
        : null
    const latitude = body.latitude ?? located?.latitude ?? null
    const longitude = body.longitude ?? located?.longitude ?? null
    const client = await db.connect()
    let businessId = body.id
    try {
      await client.query("BEGIN")
      const result = await client.query(
        `INSERT INTO businesses(id,name,category,description,image_url,website_url,distance,hours,is_open,address,latitude,longitude,opening_hours,hours_timezone,market_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
        [
          body.id,
          body.name,
          body.category,
          body.description,
          body.photo ? `/api/businesses/${encodeURIComponent(body.id)}/photo` : body.imageUrl,
          body.websiteUrl || null,
          body.distance || null,
          body.hours || null,
          body.isOpen ?? null,
          body.address || null,
          latitude,
          longitude,
          body.openingHours == null ? null : JSON.stringify(body.openingHours),
          body.timezone,
          body.market ?? null,
        ],
      )
      businessId = result.rows[0].id
      if (body.photo)
        await client.query(
          "INSERT INTO business_photos(business_id,image_data) VALUES($1,$2)",
          [businessId, body.photo],
        )
      if (body.address || latitude != null)
        await client.query(
          `INSERT INTO business_locations(id,business_id,location_name,address,timezone,latitude,longitude,geofence_radius_m) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            `${body.id}:primary`,
            body.id,
            body.locationName,
            body.address ?? null,
            body.timezone,
            latitude,
            longitude,
            body.radiusMeters,
          ],
        )
      await client.query(
        `INSERT INTO admin_audit_log(id,user_id,action,entity_type,entity_id,metadata) VALUES($1,$2,'created','business',$3,$4)`,
        [
          randomUUID(),
          request.currentUser!.id,
          businessId,
          JSON.stringify({ name: body.name }),
        ],
      )
      await client.query("COMMIT")
    } catch (error) {
      await client.query("ROLLBACK")
      throw error
    } finally {
      client.release()
    }
    return { ok: true, businessId, locationVerified: latitude != null }
  })

  app.get("/api/businesses/:id/photo", async (request, reply) => {
    const { id } = parse(z.object({ id: z.string().min(1).max(80) }), request.params)
    const result = await db.query<{ image_data: Uint8Array }>(
      `SELECT photo.image_data FROM business_photos photo
       JOIN businesses business ON business.id=photo.business_id
       WHERE business.id=$1 AND (business.published OR $2::boolean)
         AND business.image_url=$3`,
      [id, isSuperadmin(request.currentUser), `/api/businesses/${encodeURIComponent(id)}/photo`],
    )
    const photo = result.rows[0]?.image_data
    reply.header("Cache-Control", "no-store")
    if (!photo) return reply.code(404).send({ error: "Business photo not found." })
    return reply.type("image/jpeg").send(Buffer.from(photo))
  })

  app.get('/api/admin/businesses/:id/locations', async (request, reply) => {
    requireSuperadmin(request)
    const { id } = parse(z.object({ id: z.string().min(1).max(80) }), request.params)
    const business = await db.query('SELECT id FROM businesses WHERE id=$1', [id])
    if (!business.rows.length) return reply.code(404).send({ error: 'Business not found.' })
    const result = await db.query('SELECT id,location_name AS name,address,timezone,geofence_radius_m AS "radiusMeters",latitude,longitude,active FROM business_locations WHERE business_id=$1 ORDER BY created_at,id', [id])
    return { locations: result.rows }
  })

  app.post('/api/admin/businesses/:id/locations', async (request, reply) => {
    requireSuperadmin(request)
    const { id } = parse(z.object({ id: z.string().min(1).max(80) }), request.params)
    const body = parse(z.object({
      name: z.string().trim().min(2).max(140),
      address: z.string().trim().max(200).nullable().optional(),
      timezone: timezoneSchema.default('UTC'),
      radiusMeters: z.number().int().min(25).max(5000).default(150),
      latitude: z.number().min(-90).max(90).nullable().optional(),
      longitude: z.number().min(-180).max(180).nullable().optional(),
    }).refine(value => (value.latitude == null) === (value.longitude == null), { path: ['latitude'], message: 'Latitude and longitude must be supplied together.' }), request.body)
    const located = body.address && body.latitude == null ? await geocodeStreetAddress(config, body.address) : null
    const latitude = body.latitude ?? located?.latitude ?? null
    const longitude = body.longitude ?? located?.longitude ?? null
    const client = await db.connect()
    try {
      await client.query('BEGIN')
      const business = await client.query('SELECT id FROM businesses WHERE id=$1 FOR KEY SHARE', [id])
      if (!business.rows.length) {
        await client.query('ROLLBACK')
        return reply.code(404).send({ error: 'Business not found.' })
      }
      const result = await client.query('INSERT INTO business_locations(id,business_id,location_name,address,timezone,latitude,longitude,geofence_radius_m) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,location_name AS name,address,timezone,latitude,longitude,geofence_radius_m AS "radiusMeters",active', [`${id}:${randomUUID()}`,id,body.name,body.address || null,body.timezone,latitude,longitude,body.radiusMeters])
      await client.query("INSERT INTO admin_audit_log(id,user_id,action,entity_type,entity_id,metadata) VALUES($1,$2,'created','business_location',$3,$4)", [randomUUID(),request.currentUser!.id,result.rows[0].id,JSON.stringify({businessId:id,name:body.name})])
      await client.query('COMMIT')
      return reply.code(201).send({ location: result.rows[0] })
    } catch (error) { await client.query('ROLLBACK'); throw error }
    finally { client.release() }
  })

  app.patch("/api/admin/businesses/:id", async (request) => {
    requireSuperadmin(request)
    const { id } = parse(z.object({ id: z.string().min(1) }), request.params)
    const body = parse(
      z
        .object({
          name: z.string().trim().min(2).max(140).optional(),
          category: z.string().trim().min(2).max(60).optional(),
          description: z.string().trim().min(5).max(1000).optional(),
          imageUrl: z.string().trim().min(1).max(500).optional(),
          websiteUrl: z.url().nullable().optional(),
          distance: z.string().trim().max(120).nullable().optional(),
          hours: z.string().trim().max(120).nullable().optional(),
          openingHours: openingHoursSchema,
          market: discoverMarketSchema.nullable().optional(),
          timezone: timezoneSchema.optional(),
          isOpen: z.boolean().nullable().optional(),
          address: z.string().trim().max(200).nullable().optional(),
          published: z.boolean().optional(),
        })
        .refine((value) => Object.keys(value).length > 0),
      request.body,
    )
    const mappings: Record<string, string> = {
      name: "name",
      category: "category",
      description: "description",
      imageUrl: "image_url",
      websiteUrl: "website_url",
      distance: "distance",
      hours: "hours",
      openingHours: "opening_hours",
      market: "market_id",
      timezone: "hours_timezone",
      isOpen: "is_open",
      address: "address",
      published: "published",
    }
    const fields = Object.entries(body).filter(
      ([, value]) => value !== undefined,
    )
    if (body.market) await requireDiscoverMarket(db, body.market)
    const updated = await db.query(
      `UPDATE businesses SET ${fields.map(([field], index) => `${mappings[field]}=$${index + 1}`).join(",")} WHERE id=$${fields.length + 1} RETURNING id`,
      [...fields.map(([field, value]) => field === 'openingHours' && value != null ? JSON.stringify(value) : value), id],
    )
    if (!updated.rows.length) throw Object.assign(new Error("Business not found."), { statusCode: 404 })
    await db.query(
      `INSERT INTO admin_audit_log(id,user_id,action,entity_type,entity_id,metadata) VALUES($1,$2,'updated','business',$3,$4)`,
      [
        randomUUID(),
        request.currentUser!.id,
        id,
        JSON.stringify(Object.fromEntries(fields)),
      ],
    )
    return { ok: true }
  })

  for (const kind of ["business", "deal"] as const) {
    const collection = kind === "business" ? "businesses" : "deals"
    app.delete(`/api/admin/${collection}/:id`, async (request) => {
      const admin = requireSuperadmin(request)
      const { id } = parse(z.object({ id: z.string().min(1).max(100) }), request.params)
      parse(z.object({ confirmation: z.literal("DELETE") }), request.body)
      await deleteCatalogEntry(db, kind, id, admin.id)
      return { ok: true }
    })
  }

  app.post("/api/admin/deals", async (request) => {
    requireSuperadmin(request)
    const input = parse(
      z
        .object({
          id: z
            .string()
            .trim()
            .regex(/^[a-z0-9-]+$/)
            .max(100)
            .nullable()
            .optional(),
          businessId: z.string().trim().min(1).max(80),
          market: discoverMarketSchema.optional(),
          comingSoon: z.boolean().default(false),
          published: z.boolean().default(true),
          ctaType: z.enum(['use_deal','join_waitlist','rsvp','get_launch_invite']).default('use_deal'),
          eventName: z.string().trim().min(2).max(160).nullable().optional(),
          eventDateTime: z.string().trim().max(200).nullable().optional(),
          eventLocation: z.string().trim().max(500).nullable().optional(),
          title: z.string().trim().min(2).max(160),
          description: z.string().trim().min(5).max(1000),
          channel: z.enum(["in_person", "online"]),
          category: z.string().trim().min(2).max(60),
          restrictions: z.string().trim().min(2).max(1000),
          promoCode: z.string().trim().max(200).optional(),
          redemptionMethod: z
            .enum([
              "pos_button",
              "coupon_code",
              "barcode",
              "cashier_instruction",
            ])
            .optional(),
          redemptionValue: z.string().trim().max(2000).nullable().optional(),
          displayTtlSeconds: z.number().int().min(30).max(3600).default(300),
          usageLimitCount: z
            .number()
            .int()
            .min(1)
            .max(1000)
            .nullable()
            .default(1),
          usageLimitPeriod: z
            .enum(["none", "day", "month", "promo", "lifetime"])
            .default("day"),
          usageLimitScope: z.enum(["offer", "location"]).default("offer"),
          trackingMode: z
            .enum(["standard_geolocation", "enhanced_pos", "online"])
            .optional(),
          locationIds: z.array(z.string().min(1).max(160)).max(100).default([]),
          imageUrl: z.string().trim().max(2500000).nullable().optional(),
          estimatedSavingsCents: z.number().int().min(0).max(1000000),
          featured: z.boolean().default(false),
          sponsored: z.boolean().default(false),
          giveaway: z.boolean().default(false),
          startsAt: z.string().datetime().nullable().optional(),
          endsAt: z.string().datetime().nullable().optional(),
        })
        .superRefine((value, context) => {
          if (value.endsAt && value.startsAt && value.endsAt <= value.startsAt)
            context.addIssue({ code: 'custom', path: ['endsAt'], message: 'End date must be after the start date.' })
          if (value.ctaType !== 'use_deal') return
          if (
            value.usageLimitPeriod === "none" &&
            value.usageLimitCount !== null
          )
            context.addIssue({
              code: "custom",
              path: ["usageLimitCount"],
              message: "Unlimited offers must not include a usage count.",
            })
          if (
            value.usageLimitPeriod === "promo" &&
            (!value.startsAt || !value.endsAt)
          )
            context.addIssue({
              code: "custom",
              path: ["startsAt"],
              message: "Promotional limits require start and end dates.",
            })
          if (
            ["coupon_code", "barcode"].includes(value.redemptionMethod ?? "") &&
            !value.redemptionValue &&
            !value.promoCode
          )
            context.addIssue({
              code: "custom",
              path: ["redemptionValue"],
              message: "A coupon code or barcode value is required.",
            })
        }),
      request.body,
    )
    const body = {
      ...input,
      id:
        input.id ||
        (await availableId(
          "deals",
          slugify(`${input.businessId} ${input.title}`, 100),
          100,
        )),
    }
    const method =
      body.redemptionMethod ??
      (body.channel === "online" ? "coupon_code" : "cashier_instruction")
    const redemptionValue =
      body.redemptionValue ||
      body.promoCode ||
      (method === "pos_button"
        ? "Tap the TeachersVIP discount button in the normal POS."
        : method === "cashier_instruction"
          ? "Apply the TeachersVIP educator offer in the normal POS."
          : null)
    const client = await db.connect()
    try {
      await client.query("BEGIN")
      const business = await client.query<{ market_id: string | null }>("SELECT market_id FROM businesses WHERE id=$1 FOR KEY SHARE", [body.businessId])
      if (!business.rows.length) throw Object.assign(new Error("Business not found."), { statusCode: 404, field: "businessId" })
      const market = body.market ?? business.rows[0].market_id ?? DEFAULT_DISCOVER_MARKET.id
      await requireDiscoverMarket(client, market)
      await client.query(
        `INSERT INTO deals(id,business_id,title,description,channel,category,restrictions,promo_code_encrypted,estimated_savings_cents,featured,sponsored,giveaway,image_url,published,starts_at,ends_at,redemption_method,redemption_payload_encrypted,display_ttl_seconds,usage_limit_count,usage_limit_period,usage_limit_scope,tracking_mode,cta_type,event_name,event_date_time,event_location,market_id,coming_soon) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$28,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$29)`,
        [
          body.id,
          body.businessId,
          body.title,
          body.description,
          body.channel,
          body.category,
          body.restrictions,
          body.promoCode
            ? encrypt(body.promoCode, config.DATA_ENCRYPTION_KEY)
            : null,
          body.ctaType === 'use_deal' ? body.estimatedSavingsCents : 0,
          body.featured,
          body.sponsored,
          body.giveaway,
          body.imageUrl || null,
          body.startsAt || null,
          body.endsAt || null,
          method,
          redemptionValue
            ? encrypt(redemptionValue, config.DATA_ENCRYPTION_KEY)
            : null,
          body.displayTtlSeconds,
          body.ctaType === 'use_deal' ? body.usageLimitCount : null,
          body.ctaType === 'use_deal' ? body.usageLimitPeriod : 'none',
          body.usageLimitScope,
          body.trackingMode ??
            (body.channel === "online" ? "online" : "standard_geolocation"),
          body.ctaType,
          body.eventName || body.title,
          body.eventDateTime || null,
          body.eventLocation || null,
          market,
          body.published,
          body.comingSoon,
        ],
      )
      if (body.channel === "in_person" && body.ctaType === 'use_deal') {
        const locations = body.locationIds.length
          ? await client.query<{ id: string }>(
              "SELECT id FROM business_locations WHERE business_id=$1 AND active AND latitude IS NOT NULL AND longitude IS NOT NULL AND id=ANY($2::text[])",
              [body.businessId, body.locationIds],
            )
          : await client.query<{ id: string }>(
              "SELECT id FROM business_locations WHERE business_id=$1 AND active AND latitude IS NOT NULL AND longitude IS NOT NULL ORDER BY created_at",
              [body.businessId],
            )
        if (
          (body.published && !body.comingSoon && !locations.rows.length) ||
          (body.locationIds.length &&
            locations.rows.length !== new Set(body.locationIds).size)
        )
          throw Object.assign(
            new Error(
              "Add coordinates to at least one participating location for this in-person Use Deal offer. Every selected location needs both latitude and longitude.",
            ),
            { statusCode: 400, field: 'locationIds' },
          )
        for (const location of locations.rows)
          await client.query(
            "INSERT INTO deal_locations(deal_id,business_location_id) VALUES($1,$2)",
            [body.id, location.id],
          )
      }
      await client.query(
        `INSERT INTO admin_audit_log(id,user_id,action,entity_type,entity_id,metadata) VALUES($1,$2,'created','deal',$3,$4)`,
        [
          randomUUID(),
          request.currentUser!.id,
          body.id,
          JSON.stringify({
            businessId: body.businessId,
            title: body.title,
            method,
            usageLimitPeriod: body.usageLimitPeriod,
          }),
        ],
      )
      await client.query("COMMIT")
    } catch (error) {
      await client.query("ROLLBACK")
      throw error
    } finally {
      client.release()
    }
    await sendCityDealAlerts(body.id).catch(error => app.log.error({ error }, 'City alert delivery failed'))
    return { ok: true, dealId: body.id }
  })

  app.get("/api/admin/deals/:id", async (request, reply) => {
    requireSuperadmin(request)
    const { id } = parse(z.object({ id: z.string().min(1) }), request.params)
    const result = await db.query('SELECT * FROM deals WHERE id=$1', [id])
    const row = result.rows[0]
    if (!row) return reply.code(404).send({ error: 'Offer not found.' })
    const { redemption_payload_encrypted, promo_code_encrypted, ...deal } = row
    const locations = await db.query('SELECT business_location_id FROM deal_locations WHERE deal_id=$1', [id])
    reply.header("Cache-Control", "no-store")
    return { deal: { ...deal, locationIds: locations.rows.map(row => row.business_location_id),
      redemptionValue: redemption_payload_encrypted ? decrypt(redemption_payload_encrypted, config.DATA_ENCRYPTION_KEY) : '',
      promoCode: promo_code_encrypted ? decrypt(promo_code_encrypted, config.DATA_ENCRYPTION_KEY) : '' } }
  })

  app.patch("/api/admin/deals/:id", async (request) => {
    requireSuperadmin(request)
    const { id } = parse(z.object({ id: z.string().min(1) }), request.params)
    const body = parse(
      z
        .object({
          market: discoverMarketSchema.optional(),
          comingSoon: z.boolean().optional(),
          ctaType: z.enum(['use_deal', 'join_waitlist', 'rsvp', 'get_launch_invite']).optional(),
          eventName: z.string().trim().max(160).nullable().optional(),
          eventDateTime: z.string().trim().max(200).nullable().optional(),
          eventLocation: z.string().trim().max(500).nullable().optional(),
          category: z.string().trim().min(2).max(60).optional(),
          channel: z.enum(['in_person', 'online']).optional(),
          giveaway: z.boolean().optional(),
          promoCode: z.string().trim().max(2000).nullable().optional(),
          locationIds: z.array(z.string().min(1)).max(100).optional(),
          published: z.boolean().optional(),
          featured: z.boolean().optional(),
          sponsored: z.boolean().optional(),
          title: z.string().trim().min(2).max(160).optional(),
          description: z.string().trim().min(5).max(1000).optional(),
          restrictions: z.string().trim().min(2).max(1000).optional(),
          imageUrl: z.string().trim().max(2500000).nullable().optional(),
          estimatedSavingsCents: z
            .number()
            .int()
            .min(0)
            .max(1000000)
            .optional(),
          startsAt: z.string().datetime().nullable().optional(),
          endsAt: z.string().datetime().nullable().optional(),
          redemptionMethod: z
            .enum([
              "pos_button",
              "coupon_code",
              "barcode",
              "cashier_instruction",
            ])
            .optional(),
          redemptionValue: z.string().trim().max(2000).nullable().optional(),
          displayTtlSeconds: z.number().int().min(30).max(3600).optional(),
          usageLimitCount: z
            .number()
            .int()
            .min(1)
            .max(1000)
            .nullable()
            .optional(),
          usageLimitPeriod: z
            .enum(["none", "day", "month", "promo", "lifetime"])
            .optional(),
          usageLimitScope: z.enum(["offer", "location"]).optional(),
          trackingMode: z
            .enum(["standard_geolocation", "enhanced_pos", "online"])
            .optional(),
        })
        .refine((value) => Object.keys(value).length > 0),
      request.body,
    )
    const mappings: Record<string, string> = {
      market: "market_id",
      comingSoon: "coming_soon",
      ctaType: "cta_type", eventName: "event_name", eventDateTime: "event_date_time", eventLocation: "event_location", category: "category", channel: "channel",
      giveaway: "giveaway", promoCode: "promo_code_encrypted",
      published: "published",
      featured: "featured",
      sponsored: "sponsored",
      title: "title",
      description: "description",
      restrictions: "restrictions",
      imageUrl: "image_url",
      estimatedSavingsCents: "estimated_savings_cents",
      startsAt: "starts_at",
      endsAt: "ends_at",
      redemptionMethod: "redemption_method",
      redemptionValue: "redemption_payload_encrypted",
      displayTtlSeconds: "display_ttl_seconds",
      usageLimitCount: "usage_limit_count",
      usageLimitPeriod: "usage_limit_period",
      usageLimitScope: "usage_limit_scope",
      trackingMode: "tracking_mode",
    }
    if (body.market) await requireDiscoverMarket(db, body.market)
    const client = await db.connect()
    let shouldSendAlerts = false
    try {
      await client.query('BEGIN')
      const existing = await client.query('SELECT * FROM deals WHERE id=$1 FOR UPDATE', [id])
      const prior = existing.rows[0]
      if (!prior) throw Object.assign(new Error('Offer not found.'), { statusCode: 404 })
      shouldSendAlerts = (body.published ?? prior.published) && !(body.comingSoon ?? prior.coming_soon) &&
        (!prior.published || prior.coming_soon || (body.market !== undefined && body.market !== prior.market_id))
      const cta = body.ctaType ?? prior.cta_type
      const channel = body.channel ?? prior.channel
      const period = body.usageLimitPeriod ?? prior.usage_limit_period
      const start = body.startsAt === undefined ? prior.starts_at : body.startsAt
      const end = body.endsAt === undefined ? prior.ends_at : body.endsAt
      if (start && end && new Date(start) >= new Date(end))
        throw Object.assign(new Error('End date must be after the start date.'), { statusCode: 400, field: 'endsAt' })
      if (cta === 'use_deal' && period === 'promo' && (!start || !end))
        throw Object.assign(new Error('Promotional limits require start and end dates.'), { statusCode: 400, field: 'startsAt' })
      if (cta !== 'use_deal') {
        body.usageLimitCount = null; body.usageLimitPeriod = 'none'; body.estimatedSavingsCents = 0
      }
      let locations = body.locationIds
      const changesRedemption = ['ctaType', 'channel', 'locationIds', 'redemptionMethod', 'redemptionValue'].some(key => key in body)
      const available = (body.published ?? prior.published) && !(body.comingSoon ?? prior.coming_soon)
      const needsLocation = cta === 'use_deal' && channel === 'in_person'
      const goingLive = available && (!prior.published || prior.coming_soon)
      if (needsLocation && (changesRedemption || goingLive)) {
        if (locations === undefined) {
          const result = await client.query('SELECT business_location_id FROM deal_locations WHERE deal_id=$1', [id])
          locations = result.rows.map(row => row.business_location_id)
        }
        const valid = await client.query('SELECT id FROM business_locations WHERE business_id=$1 AND active AND latitude IS NOT NULL AND longitude IS NOT NULL AND id=ANY($2::text[])', [prior.business_id, locations])
        if ((available && !locations?.length) || valid.rows.length !== new Set(locations).size)
          throw Object.assign(new Error('Select participating locations with coordinates for an in-person Use Deal offer.'), { statusCode: 400, field: 'locationIds' })
      } else if (changesRedemption) { locations = [] }
      const fields = Object.entries(body).filter(([field, value]) => field !== 'locationIds' && value !== undefined)
        .map(([field, value]) => [field, ['redemptionValue', 'promoCode'].includes(field) && value ? encrypt(String(value), config.DATA_ENCRYPTION_KEY) : value] as const)
      if (fields.length) await client.query(
        `UPDATE deals SET ${fields.map(([field], index) => `${mappings[field]}=$${index + 1}`).join(',')} WHERE id=$${fields.length + 1}`,
        [...fields.map(([, value]) => value), id])
      if (locations !== undefined) {
        await client.query('DELETE FROM deal_locations WHERE deal_id=$1', [id])
        for (const location of new Set(locations)) await client.query('INSERT INTO deal_locations(deal_id,business_location_id) VALUES($1,$2)', [id, location])
      }
      await client.query("INSERT INTO admin_audit_log(id,user_id,action,entity_type,entity_id,metadata) VALUES($1,$2,'updated','deal',$3,$4)",
        [randomUUID(), request.currentUser!.id, id, JSON.stringify({ fields: Object.keys(body) })])
      await client.query('COMMIT')
    } catch (error) { await client.query('ROLLBACK'); throw error }
    finally { client.release() }
    if (shouldSendAlerts)
      await sendCityDealAlerts(id).catch(error => app.log.error({ error }, 'City alert delivery failed'))
    return { ok: true }
  })

  app.post(
    "/api/verification/send",
    { config: { rateLimit: { max: 4, timeWindow: "15 minutes" } } },
    async (request) => {
      const user = requireUser(request)
      const body = parse(z.object({ returnTo: z.string().max(200).optional() }).default({}), request.body)
      const verificationUrl = await sendEducatorVerification(
        request,
        user.id,
        user.personal_email,
        body.returnTo,
      )
      return { ok: true, ...(!resend ? { verificationUrl } : {}) }
    },
  )

  app.post("/api/verification/confirm", async (request, reply) => {
    const { token } = parse(
      z.object({ token: z.string().min(20) }),
      request.body,
    )
    const client = await db.connect()
    let verifiedUserId = ""
    let verificationStatus: "verified" | "manual_review" = "manual_review"
    let verifiedCaseId = ""
    try {
      await client.query("BEGIN")
      const result = await client.query<VerificationCaseRow>(
        `SELECT id,user_id,work_email,selected_role,normalized_domain,status FROM educator_verification_cases WHERE email_link_token_hash=$1 AND email_link_consumed_at IS NULL AND email_link_expires_at>now() FOR UPDATE`,
        [tokenHash(token)],
      )
      const record = result.rows[0]
      if (!record)
        throw Object.assign(
          new Error("This verification link is invalid or expired."),
          { statusCode: 400 },
        )
      const { parsedEmail, evidence } = await findDomainEvidence(
        client,
        record.work_email,
      )
      const decision = decideVerification(
        record.work_email,
        record.selected_role,
        evidence,
      )
      verificationStatus = decision.status
      verifiedCaseId = record.id
      await client.query(
        `UPDATE educator_verification_cases SET email_verified_at=now(),email_link_consumed_at=now(),email_link_token_hash=NULL,
        status=$1,reason_codes=$2,domain_id=$3,institution_id=$4,normalized_domain=$5,updated_at=now() WHERE id=$6`,
        [
          decision.status,
          decision.reasonCodes,
          evidence?.id ?? null,
          evidence?.institution_id ?? null,
          parsedEmail?.hostname ?? record.normalized_domain,
          record.id,
        ],
      )
      await client.query(
        `INSERT INTO educator_verification_audits(id,case_id,actor_user_id,event_type,previous_status,next_status,reason_codes,metadata)
        VALUES($1,$2,$3,'email_verified',$4,$5,$6,$7)`,
        [
          randomUUID(),
          record.id,
          record.user_id,
          record.status,
          decision.status,
          decision.reasonCodes,
          JSON.stringify({
            automatic: decision.automatic,
            domain: decision.normalizedDomain,
            educatorOnlyVerification: true,
          }),
        ],
      )
      await client.query(
        `INSERT INTO educator_verification_audits(id,case_id,actor_user_id,event_type,previous_status,next_status,reason_codes)
        VALUES($1,$2,$3,$4,$5,$6,$7)`,
        [
          randomUUID(),
          record.id,
          record.user_id,
          decision.automatic ? "auto_eligible" : "manual_review",
          record.status,
          decision.status,
          decision.reasonCodes,
        ],
      )
      await client.query(
        `UPDATE users SET work_email=$1,educator_verified_at=CASE WHEN $2='verified' THEN now() ELSE NULL END,updated_at=now() WHERE id=$3`,
        [record.work_email, decision.status, record.user_id],
      )
      if (decision.status === "verified")
        await ensureMemberCard(client, record.user_id)
      await client.query("COMMIT")
      verifiedUserId = record.user_id
    } catch (error) {
      await client.query("ROLLBACK")
      throw error
    } finally {
      client.release()
    }
    await createSession(reply, verifiedUserId)
    let walletStatus: "not_requested" | "not_configured" | "active" | "failed" =
      "not_requested"
    if (verificationStatus === "verified") {
      try {
        walletStatus = (
          await issuePass2UForUser(verifiedUserId, verifiedCaseId)
        ).status
      } catch (error) {
        app.log.error(
          { error, userId: verifiedUserId },
          "Automatic Pass2U issuance failed",
        )
        walletStatus = "failed"
      }
    }
    return {
      ok: true,
      status: verificationStatus,
      caseId: verifiedCaseId,
      walletStatus,
    }
  })

  app.get("/api/me", async (request) => {
    const user = requireUser(request)
    const result = await db.query(
      `SELECT u.id,u.personal_email,u.offers_email,u.is_demo,u.first_name,u.last_name,u.mobile,u.city,u.sms_consent,u.email_updates,u.work_email,u.educator_verified_at,m.member_id,
      COALESCE((SELECT sum(d.estimated_savings_cents) FROM deal_activations a JOIN deals d ON d.id=a.deal_id WHERE a.user_id=u.id AND a.outcome='successful'),0)::int estimated_savings_cents,
      COALESCE((SELECT count(*) FROM deal_activations a WHERE a.user_id=u.id AND a.outcome='successful'),0)::int activation_count
      FROM users u LEFT JOIN member_cards m ON m.user_id=u.id WHERE u.id=$1`,
      [user.id],
    )
    return { profile: result.rows[0] }
  })

  app.patch("/api/me", async (request) => {
    const user = requireUser(request)
    const body = parse(
      z.object({
        firstName: z.string().trim().min(2).max(80),
        lastName: z.string().trim().min(2).max(80),
        mobile: z.string().trim().max(30).nullable(),
        city: usCitySchema,
        offersEmail: offersEmailSchema,
        smsConsent: z.boolean(),
        emailUpdates: z.boolean(),
      }),
      request.body,
    )
    await db.query(
      `UPDATE users SET first_name=$1,last_name=$2,mobile=$3,city=$4,sms_consent=$5,email_updates=$6,offers_email=$8,
      sms_consent_version=CASE WHEN $5 THEN 'v1-2026-08' ELSE sms_consent_version END,
      sms_consented_at=CASE WHEN $5 AND NOT sms_consent THEN now() ELSE sms_consented_at END,updated_at=now() WHERE id=$7`,
      [
        body.firstName,
        body.lastName,
        body.mobile,
        body.city,
        body.smsConsent,
        body.emailUpdates,
        user.id,
        body.offersEmail === undefined ? user.offers_email : body.offersEmail,
      ],
    )
    return { ok: true }
  })

  app.patch("/api/me/email-updates", async (request) => {
    const user = requireUser(request)
    const body = parse(z.object({ emailUpdates: z.boolean() }), request.body)
    await db.query("UPDATE users SET email_updates=$1,updated_at=now() WHERE id=$2", [body.emailUpdates, user.id])
    return { ok: true }
  })

  app.post("/api/me/unsubscribe", async (request) => {
    const user = requireUser(request)
    await db.query("UPDATE users SET email_updates=false,updated_at=now() WHERE id=$1", [user.id])
    await db.query(
      `INSERT INTO newsletter_subscriptions(email,subscribed,unsubscribed_at,updated_at)
       VALUES($1,false,now(),now())
       ON CONFLICT (email) DO UPDATE SET subscribed=false,unsubscribed_at=now(),updated_at=now()`,
      [user.personal_email],
    )
    return { ok: true }
  })

  app.get("/api/me/vip-card", async (request) => {
    const user = requireVerified(request)
    const result = await db.query(
      "SELECT member_id,status,issued_at FROM member_cards WHERE user_id=$1",
      [user.id],
    )
    const wallet = await db.query<{
      status: string
      provider_pass_id: string | null
    }>(
      "SELECT status,provider_pass_id FROM wallet_passes WHERE user_id=$1 AND provider=$2",
      [user.id, "pass2u"],
    )
    return {
      card: {
        ...result.rows[0],
        teacherName: `${user.first_name} ${user.last_name}`,
        verified: true,
        walletStatus:
          wallet.rows[0]?.status ??
          (pass2u.ready ? "available" : "not_configured"),
        walletDownloadUrl: wallet.rows[0]?.provider_pass_id
          ? `https://www.pass2u.net/d/${encodeURIComponent(wallet.rows[0].provider_pass_id!)}`
          : null,
      },
    }
  })

  app.post(
    "/api/me/wallet-pass",
    { config: { rateLimit: { max: 5, timeWindow: "1 hour" } } },
    async (request) => {
      const user = requireVerified(request)
      if (!pass2u.ready)
        throw Object.assign(new Error("Pass2U automation is not configured."), {
          statusCode: 503,
        })
      return issuePass2UForUser(user.id)
    },
  )

  // The Batters & Brunch public count starts at 56 at the cutoff below.
  const confirmedRsvpCount = `CASE WHEN d.cta_type='rsvp' THEN
    (CASE WHEN d.id='batters-brunch-grand-opening' THEN 56 ELSE 0 END) + (
    SELECT count(*)::int FROM offer_interest_submissions s
    WHERE s.deal_id=d.id AND s.cta_type='rsvp'
      AND (d.id<>'batters-brunch-grand-opening' OR s.submitted_at >= TIMESTAMPTZ '2026-11-06 07:58:07+00')
  ) END AS confirmed_rsvp_count`

  const canReadOfferDetails = (user: UserRow | null | undefined) =>
    Boolean(user && (user.educator_verified_at || user.is_demo || isSuperadmin(user)))

  app.get("/api/deals", async (request, reply) => {
    const query = parse(
      z.object({
        q: z.string().optional(),
        category: z.string().optional(),
        channel: z.enum(["in_person", "online"]).optional(),
        saved: z.coerce.boolean().optional(),
        featured: z.enum(["true", "false"]).transform(value => value === "true").optional(),
        market: discoverMarketSchema.optional(),
      }),
      request.query,
    )
    if (query.market) await requireDiscoverMarket(db, query.market)
    const showDetails = canReadOfferDetails(request.currentUser)
    const details = showDetails ? `,
      d.description,d.restrictions,d.estimated_savings_cents,d.featured,d.starts_at,d.ends_at,d.usage_limit_count,d.usage_limit_period,d.redemption_method AS "redemptionMethod",d.cta_type,d.event_name,
      b.description business_description,b.website_url,b.distance,b.hours,b.is_open,b.opening_hours,b.hours_timezone,b.address,b.latitude,b.longitude,
      EXISTS(SELECT 1 FROM saved_deals s WHERE s.deal_id=d.id AND s.user_id=$6) saved,
      EXISTS(SELECT 1 FROM deal_activations a WHERE a.deal_id=d.id AND a.user_id=$6 AND a.outcome='successful') used` : ""
    const result = await db.query(
      `SELECT d.id,d.title,d.channel,d.category,d.market_id,d.sponsored,d.giveaway,d.coming_soon,${confirmedRsvpCount},
      b.id business_id,b.name business_name,b.display_order business_display_order,COALESCE(d.image_url,b.image_url) image_url${details}
      FROM deals d JOIN businesses b ON b.id=d.business_id
      WHERE d.published AND b.published AND (d.coming_soon OR d.starts_at IS NULL OR d.starts_at<=now()) AND (d.ends_at IS NULL OR d.ends_at>now())
      AND ($1::text IS NULL OR d.category=$1) AND ($2::text IS NULL OR d.channel=$2)
      AND ($3::text IS NULL OR d.title ILIKE '%'||$3||'%' OR b.name ILIKE '%'||$3||'%')
      AND ($4::text IS NULL OR d.market_id=$4)
      AND (NOT $5::boolean${showDetails ? " OR EXISTS(SELECT 1 FROM saved_deals s WHERE s.deal_id=d.id AND s.user_id=$6)" : ""})
      ${query.featured ? "AND d.featured AND NOT d.coming_soon" : ""}
      ORDER BY ${query.saved ? "" : "b.display_order NULLS LAST,"} d.featured DESC,d.sponsored DESC,b.name,d.id`,
      [
        query.category ?? null,
        query.channel ?? null,
        query.q ?? null,
        query.market ?? null,
        query.saved ?? false,
        ...(showDetails ? [request.currentUser!.id] : []),
      ],
    )
    const publicOffers = query.saved ? [] : showDetails
      ? publicOffersForMarket(query.market, query.featured)
      : publicOfferPreviews(query.market, query.featured)
    return reply.header("Cache-Control", "no-store").send({
      deals: showDetails ? result.rows.map(withOpeningStatus) : result.rows,
      publicOffers,
    })
  })

  app.get("/api/deals/:id", async (request, reply) => {
    reply.header("Cache-Control", "no-store")
    const user = requireUser(request)
    if (!canReadOfferDetails(user))
      return reply.code(403).send({ error: "Educator verification required" })

    const { id } = parse(z.object({ id: z.string() }), request.params)
    const publicOffer = PUBLIC_OFFERS.find((offer) => `public-${offer.id}` === id)
    if (publicOffer) return { publicOffer }

    const result = await db.query(
      `SELECT d.id,d.title,d.description,d.channel,d.category,d.restrictions,d.estimated_savings_cents,d.featured,d.sponsored,d.giveaway,d.starts_at,d.ends_at,d.usage_limit_count,d.usage_limit_period,d.redemption_method AS "redemptionMethod",
      d.cta_type,d.coming_soon,d.event_name,d.event_date_time,d.event_location,${confirmedRsvpCount},
      EXISTS(SELECT 1 FROM offer_interest_submissions s WHERE s.deal_id=d.id AND s.user_id=$2 AND s.cta_type=d.cta_type) interest_submitted,
      (SELECT s.id FROM offer_interest_submissions s WHERE s.deal_id=d.id AND s.user_id=$2 AND s.cta_type='rsvp') rsvp_id,
      b.id business_id,b.name business_name,b.description business_description,COALESCE(d.image_url,b.image_url) image_url,b.website_url,b.distance,b.hours,b.is_open,b.opening_hours,b.hours_timezone,b.address,b.latitude,b.longitude,
      COALESCE((SELECT json_agg(json_build_object('id',bl.id,'name',bl.location_name,'address',COALESCE(bl.address,b.address),'latitude',bl.latitude,'longitude',bl.longitude,'radiusMeters',bl.geofence_radius_m,'timezone',bl.timezone) ORDER BY bl.location_name,bl.id)
        FROM deal_locations dl JOIN business_locations bl ON bl.id=dl.business_location_id WHERE dl.deal_id=d.id AND bl.active),'[]'::json) locations
      FROM deals d JOIN businesses b ON b.id=d.business_id WHERE d.id=$1 AND d.published AND b.published AND (d.coming_soon OR d.starts_at IS NULL OR d.starts_at<=now()) AND (d.ends_at IS NULL OR d.ends_at>now())`,
      [id, user.id],
    )
    if (!result.rows[0])
      return reply.code(404).send({ error: "Deal not found." })
    return { deal: withOpeningStatus(result.rows[0]) }
  })

  app.post(
    "/api/deals/:id/activate",
    { config: { rateLimit: { max: 12, timeWindow: "15 minutes" } } },
    async (request, reply) => {
      const user = requireVerified(request)
      const { id } = parse(
        z.object({ id: z.string().min(1).max(100) }),
        request.params,
      )
      const body = parse(
        z.object({
          locationId: z.string().min(1).max(160).optional(),
          lat: z.number().min(-90).max(90).optional(),
          lng: z.number().min(-180).max(180).optional(),
          accuracy: z.number().positive().max(100000).optional(),
          locationTimestamp: z.string().datetime().optional(),
          idempotencyKey: z.string().uuid(),
        }),
        request.body,
      )
      const offer = await db.query('SELECT cta_type FROM deals WHERE id=$1', [id])
      if (offer.rows[0] && offer.rows[0].cta_type !== 'use_deal')
        return reply.code(400).send({ error: 'This offer collects educator interest. Use its signup action instead.' })
      const client = await db.connect()
      try {
        await client.query("BEGIN")
        const result = await activateDeal({
          db: client,
          userId: user.id,
          dealId: id,
          request: {
            locationId: body.locationId,
            latitude: body.lat,
            longitude: body.lng,
            accuracyM: body.accuracy,
            observedAt: body.locationTimestamp,
            idempotencyKey: body.idempotencyKey,
          },
          encryptCoordinate: (value) =>
            encrypt(String(value), config.DATA_ENCRYPTION_KEY),
          decryptPayload: (value) => decrypt(value, config.DATA_ENCRYPTION_KEY),
        })
        await client.query(
          `UPDATE deal_activations SET exact_location_expires_at=now()+($1::text || ' days')::interval WHERE id=$2`,
          [config.ACTIVATION_LOCATION_RETENTION_DAYS, result.activationId],
        )
        if (!result.ok) {
          await client.query("COMMIT")
          const statusCode =
            result.reason === "limit_reached" ||
            result.reason === "activation_expired"
              ? 409
              : result.reason === "deal_unavailable"
                ? 404
                : 422
          return reply
            .code(statusCode)
            .send({ ...result, error: result.message })
        }
        const display = await client.query<{
          title: string
          business_name: string
          location_name: string | null
          location_address: string | null
        }>(
          `SELECT d.title,b.name business_name,bl.location_name,bl.address location_address FROM deals d JOIN businesses b ON b.id=d.business_id LEFT JOIN business_locations bl ON bl.id=$2 WHERE d.id=$1`,
          [id, result.locationId],
        )
        await client.query("COMMIT")
        const details = display.rows[0]
        const instruction = ["pos_button", "cashier_instruction"].includes(
          result.redemptionMethod,
        )
          ? result.redemptionPayload
          : null
        return {
          id: result.activationId,
          activationType: result.activationType,
          status: result.status,
          businessName: details?.business_name,
          locationName: details?.location_name,
          locationAddress: details?.location_address,
          offer: details?.title,
          redemptionMethod: result.redemptionMethod,
          redemptionValue: ["coupon_code", "barcode"].includes(
            result.redemptionMethod,
          )
            ? result.redemptionPayload
            : null,
          barcodeValue:
            result.redemptionMethod === "barcode"
              ? result.redemptionPayload
              : null,
          cashierInstruction: instruction,
          expiresAt: result.expiresAt,
          serverTime: new Date().toISOString(),
          note: result.note,
        }
      } catch (error) {
        await client.query("ROLLBACK")
        throw error
      } finally {
        client.release()
      }
    },
  )

  app.post("/api/deals/:id/save", async (request) => {
    blockManualReview(request)
    const user = requireUser(request)
    const { id } = parse(z.object({ id: z.string() }), request.params)
    await db.query(
      "INSERT INTO saved_deals(user_id,deal_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
      [user.id, id],
    )
    return { saved: true }
  })
  app.delete("/api/deals/:id/save", async (request) => {
    blockManualReview(request)
    const user = requireUser(request)
    const { id } = parse(z.object({ id: z.string() }), request.params)
    await db.query("DELETE FROM saved_deals WHERE user_id=$1 AND deal_id=$2", [
      user.id,
      id,
    ])
    return { saved: false }
  })

  app.post("/api/deals/:id/reveal-code", async (_request, reply) =>
    reply
      .code(410)
      .send({
        error:
          "Direct code reveal has been retired. Use the deal activation flow.",
      }),
  )

  app.post("/api/deals/:id/report-use", async (_request, reply) =>
    reply
      .code(410)
      .send({
        error:
          "Self-reported deal use has been retired. Use the location-verified activation flow.",
      }),
  )

  app.get("/api/me/reported-uses", async (request) => {
    requireUser(request)
    throw Object.assign(
      new Error("Self-reported deal use has been retired. Use activation history instead."),
      { statusCode: 410 },
    )
  })

  app.get("/api/me/activations", async (request) => {
    const user = requireUser(request)
    const result = await db.query(
      `SELECT a.id,a.deal_id,a.activation_type,a.created_at activated_at,a.payload_expires_at,a.distance_m,a.reported_accuracy_m,
      d.title,b.name business_name,bl.location_name,bl.address location_address
      FROM deal_activations a JOIN deals d ON d.id=a.deal_id JOIN businesses b ON b.id=a.business_id
      LEFT JOIN business_locations bl ON bl.id=a.business_location_id
      WHERE a.user_id=$1 AND a.outcome='successful' ORDER BY a.created_at DESC`,
      [user.id],
    )
    return { activations: result.rows }
  })

  app.post("/api/analytics/events", async (request) => {
    // Preview browsing must not inflate real member activity or reject the
    // client's background telemetry requests. Acknowledge without recording.
    if (request.currentUser?.is_demo) return { ok: true }
    const body = parse(
      z.object({
        eventType: z.string(),
        businessId: z.string().nullable().optional(),
        dealId: z.string().nullable().optional(),
        idempotencyKey: z.string().max(100).optional(),
        metadata: z.record(z.string(), z.unknown()).default({}),
      }),
      request.body,
    )
    if (!allowedAnalytics.has(body.eventType))
      throw Object.assign(new Error("Unsupported analytics event."), {
        statusCode: 400,
      })
    await db.query(
      `INSERT INTO analytics_events(id,event_type,user_id,session_key,business_id,deal_id,idempotency_key,metadata) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
      ON CONFLICT DO NOTHING`,
      [
        randomUUID(),
        body.eventType,
        request.currentUser?.id ?? null,
        request.ip,
        body.businessId ?? null,
        body.dealId ?? null,
        body.idempotencyKey ?? null,
        JSON.stringify(body.metadata),
      ],
    )
    return { ok: true }
  })

  app.post(
    "/api/creator-network",
    { config: { rateLimit: { max: 5, timeWindow: "1 hour" } } },
    async (request, reply) => {
      blockManualReview(request)
      const body = parse(
        z.object({
          fullName: z.string().trim().min(2).max(140),
          city: usCitySchema,
          educatorEmail: z.email().transform((value) => value.toLowerCase()),
          contactInformation: z.string().trim().min(5).max(500),
          socialHandles: z.string().trim().min(2).max(1000),
          platforms: z.array(z.string().trim().min(2).max(64)).min(1).max(8),
          followerRange: z.string().trim().min(2).max(80),
          contentNiches: z
            .array(z.string().trim().min(2).max(80))
            .min(1)
            .max(8),
          sampleContent: z.string().trim().min(5).max(1500),
          opportunityInterests: z
            .array(z.string().trim().min(2).max(100))
            .min(1)
            .max(8),
          contactConsent: z.literal(true),
        }),
        request.body,
      )
      const verifiedMember =
        request.currentUser?.educator_verified_at && request.currentUser.work_email
          ? request.currentUser
          : null
      if (
        verifiedMember?.work_email &&
        verifiedMember.work_email.toLowerCase() !== body.educatorEmail
      )
        throw Object.assign(
          new Error(
            "Use the verified educator email on your TeachersVIP membership for this submission.",
          ),
          { statusCode: 400 },
        )
      if (!verifiedMember) {
        requireVerificationEmailDelivery()
        const recentlyRequested = await db.query<{ id: string }>(
          `SELECT id FROM creator_network_submissions
           WHERE educator_email=$1 AND email_verified_at IS NULL
             AND email_verification_sent_at > now()-interval '15 minutes'
           ORDER BY email_verification_sent_at DESC LIMIT 1`,
          [body.educatorEmail],
        )
        if (recentlyRequested.rows[0])
          throw Object.assign(
            new Error(
              "A confirmation email was recently sent. Check that inbox before requesting another one.",
            ),
            { statusCode: 429 },
          )
      }
      const id = randomUUID()
      await db.query(
        `INSERT INTO creator_network_submissions(
          id,full_name,city,educator_email,contact_information,social_handles,
          platforms,follower_range,content_niches,sample_content,
          opportunity_interests,contact_consent,submitted_by_user_id,email_verified_at
        ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
        [
          id,
          body.fullName,
          body.city,
          body.educatorEmail,
          body.contactInformation,
          body.socialHandles,
          body.platforms,
          body.followerRange,
          body.contentNiches,
          body.sampleContent,
          body.opportunityInterests,
          body.contactConsent,
          verifiedMember?.id ?? null,
          verifiedMember ? new Date() : null,
        ],
      )
      if (verifiedMember)
        return reply.code(201).send({
          ok: true,
          submissionId: id,
          accepted: true,
          emailVerificationRequired: false,
        })
      try {
        const verificationUrl = await sendCreatorNetworkVerification(
          request,
          id,
          body.educatorEmail,
        )
        return reply.code(202).send({
          ok: true,
          submissionId: id,
          accepted: false,
          emailVerificationRequired: true,
          ...(config.NODE_ENV !== "production" && !resend
            ? { verificationUrl }
            : {}),
        })
      } catch (error) {
        await db.query("DELETE FROM creator_network_submissions WHERE id=$1", [id])
        throw error
      }
    },
  )

  app.post(
    "/api/creator-network/verify",
    { config: { rateLimit: { max: 10, timeWindow: "1 hour" } } },
    async (request) => {
      const body = parse(z.object({ token: z.string().min(20).max(500) }), request.body)
      const client = await db.connect()
      try {
        await client.query("BEGIN")
        const verification = await client.query<{
          id: string
          submission_id: string
          expires_at: Date
          consumed_at: Date | null
        }>(
          `SELECT id,submission_id,expires_at,consumed_at
           FROM creator_network_email_verifications
           WHERE token_hash=$1 FOR UPDATE`,
          [tokenHash(body.token)],
        )
        const record = verification.rows[0]
        if (!record || record.consumed_at || record.expires_at <= new Date())
          throw Object.assign(
            new Error("This Creator Network email confirmation link is invalid or has expired."),
            { statusCode: 400 },
          )
        await client.query(
          `UPDATE creator_network_email_verifications SET consumed_at=now() WHERE id=$1`,
          [record.id],
        )
        await client.query(
          `UPDATE creator_network_submissions
           SET email_verified_at=now(),updated_at=now()
           WHERE id=$1 AND email_verified_at IS NULL`,
          [record.submission_id],
        )
        await client.query("COMMIT")
        return { ok: true }
      } catch (error) {
        await client.query("ROLLBACK")
        throw error
      } finally {
        client.release()
      }
    },
  )

  app.get("/api/business-reviews", async () => {
    const result = await db.query<{
      id: string
      business_id: string
      business_name: string
      rating: number
      review_text: string
      created_at: string
    }>(
      `SELECT r.id,r.business_id,b.name AS business_name,r.rating,r.review_text,r.created_at,
        COALESCE((SELECT json_agg(json_build_object('id',c.id,'body',c.body,'created_at',c.created_at,'author',u.first_name) ORDER BY c.created_at)
          FROM business_review_comments c JOIN users u ON u.id=c.user_id WHERE c.review_id=r.id AND c.status='approved'),'[]'::json) comments
       FROM business_reviews r JOIN businesses b ON b.id=r.business_id
       WHERE r.status='approved' AND b.published
       ORDER BY r.created_at DESC LIMIT 6`,
    )
    return { reviews: result.rows }
  })

  app.get("/api/businesses/:id/reviews", async (request) => {
    const { id: businessId } = parse(z.object({ id: z.string().min(1).max(160) }), request.params)
    const business = await db.query<{ id: string }>(
      "SELECT id FROM businesses WHERE id=$1 AND published",
      [businessId],
    )
    if (!business.rows[0])
      throw Object.assign(new Error("Business not found."), { statusCode: 404 })
    const result = await db.query<{
      id: string
      business_id: string
      business_name: string
      rating: number
      review_text: string
      created_at: string
    }>(
      `SELECT r.id,r.business_id,b.name AS business_name,r.rating,r.review_text,r.created_at,
        COALESCE((SELECT json_agg(json_build_object('id',c.id,'body',c.body,'created_at',c.created_at,'author',u.first_name) ORDER BY c.created_at)
          FROM business_review_comments c JOIN users u ON u.id=c.user_id WHERE c.review_id=r.id AND c.status='approved'),'[]'::json) comments
       FROM business_reviews r JOIN businesses b ON b.id=r.business_id
       WHERE r.business_id=$1 AND r.status='approved' AND b.published
       ORDER BY r.created_at DESC LIMIT 100`,
      [businessId],
    )
    return { reviews: result.rows }
  })

  app.post("/api/businesses/:id/reviews", async (request, reply) => {
    const user = requireVerified(request)
    const { id: businessId } = parse(z.object({ id: z.string().min(1).max(160) }), request.params)
    const body = parse(
      z.object({
        rating: z.coerce.number().int().min(1).max(5),
        reviewText: z.string().trim().min(10).max(1500),
        dealId: z.string().trim().min(1).max(160),
      }),
      request.body,
    )
    const business = await db.query<{ id: string }>(
      "SELECT id FROM businesses WHERE id=$1 AND published",
      [businessId],
    )
    if (!business.rows[0])
      throw Object.assign(new Error("Business not found."), { statusCode: 404 })
    const activation = await db.query<{ id: string }>(
      `SELECT id FROM deal_activations
       WHERE user_id=$1 AND business_id=$2 AND deal_id=$3 AND outcome='successful'
         AND activation_type IN ('verified_on_site','online_offer_access')
       ORDER BY created_at DESC LIMIT 1`,
      [user.id, businessId, body.dealId],
    )
    if (!activation.rows[0])
      throw Object.assign(
        new Error("Activate this offer before sharing feedback."),
        { statusCode: 403 },
      )
    const saved = await db.query<{ id: string }>(
      `INSERT INTO business_reviews(id,business_id,user_id,activation_id,rating,review_text,status)
       VALUES($1,$2,$3,$4,$5,$6,'pending')
       ON CONFLICT (user_id,business_id) DO UPDATE
       SET activation_id=EXCLUDED.activation_id,rating=EXCLUDED.rating,review_text=EXCLUDED.review_text,
           status='pending',moderation_notes=NULL,moderated_by_user_id=NULL,moderated_at=NULL,updated_at=now()
       RETURNING id`,
      [randomUUID(), businessId, user.id, activation.rows[0].id, body.rating, body.reviewText],
    )
    return reply.code(201).send({ ok: true, reviewId: saved.rows[0]?.id })
  })

  app.post(
    "/api/partner-inquiries",
    { config: { rateLimit: { max: 5, timeWindow: "1 hour" } } },
    async (request, reply) => {
      const body = parse(
        z
          .object({
            businessName: z.string().trim().min(2).max(140),
            businessEmail: z.email().transform((v) => v.toLowerCase()),
            contactName: z.string().trim().min(2).max(140),
            proposedDeal: z.string().trim().min(5).max(2000),
            posSystem: z.string().trim().min(1).max(160),
            redemptionMethod: z.enum([
              "pos_button",
              "coupon_code",
              "barcode",
              "cashier_instruction",
            ]),
            redemptionValue: z.string().trim().max(2000).nullable().optional(),
            displayLifetimeMinutes: z.coerce.number().int().min(1).max(60),
            usageLimit: z.coerce.number().int().min(1).max(1000).optional(),
            usageLimitWindow: z.enum(["every_visit", "day", "month", "lifetime"]),
            trackingMode: z.enum(["standard_geolocation", "enhanced_pos"]),
            locations: z
              .array(
                z.object({
                  name: z.string().trim().min(1).max(140),
                  address: z.string().trim().min(5).max(300),
                  mapboxId: z.string().trim().min(1).max(200).optional(),
                  timezone: z.preprocess(
                    (value) =>
                      typeof value === "string" && !value.trim()
                        ? "UTC"
                        : value,
                    z.string().trim().min(3).max(80).default("UTC"),
                  ),
                  radiusMeters: z.coerce.number().int().min(25).max(5000),
                }),
              )
              .min(1)
              .max(100),
          })
          .superRefine((value, context) => {
            if (
              ["coupon_code", "barcode"].includes(value.redemptionMethod) &&
              !value.redemptionValue
            )
              context.addIssue({
                code: "custom",
                path: ["redemptionValue"],
                message: "Enter the code or barcode value.",
              })
          }),
        request.body,
      )
      const resolvedLocations = await Promise.all(
        body.locations.map(async (location) => ({
          location,
          geocode: location.mapboxId
            ? await resolveMapboxSuggestion(config, location.mapboxId)
            : null,
        })),
      )
      for (const { location, geocode } of resolvedLocations) {
        try {
          new Intl.DateTimeFormat("en-US", {
            timeZone: geocode?.timezone || location.timezone,
          }).format(new Date())
        } catch {
          throw Object.assign(
            new Error(`Enter a valid IANA timezone for ${location.name}.`),
            { statusCode: 400 },
          )
        }
      }
      const applicationId = randomUUID()
      const redemptionPayload =
        body.redemptionValue ||
        (body.redemptionMethod === "pos_button"
          ? "Tap the TeachersVIP discount button in the normal POS."
          : body.redemptionMethod === "cashier_instruction"
            ? "Apply the TeachersVIP educator offer in the normal POS."
            : null)
      const client = await db.connect()
      try {
        await client.query("BEGIN")
        await client.query(
          `INSERT INTO business_applications(id,submitted_by,business_name,contact_name,contact_email,proposed_offer,pos_system,redemption_method,redemption_payload_encrypted,display_ttl_seconds,usage_limit_count,usage_limit_period,usage_limit_scope,tracking_mode)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'offer',$13)`,
          [
            applicationId,
            request.currentUser?.id ?? null,
            body.businessName,
            body.contactName,
            body.businessEmail,
            body.proposedDeal,
            body.posSystem,
            body.redemptionMethod,
            redemptionPayload
              ? encrypt(redemptionPayload, config.DATA_ENCRYPTION_KEY)
              : null,
            body.displayLifetimeMinutes * 60,
            body.usageLimitWindow === "every_visit" ? null : (body.usageLimit ?? 1),
            body.usageLimitWindow === "every_visit" ? "none" : body.usageLimitWindow,
            body.trackingMode,
          ],
        )
        for (const { location, geocode } of resolvedLocations)
          await client.query(
            `INSERT INTO business_application_locations(id,application_id,location_name,address,timezone,latitude,longitude,geocoded_at,geocode_provider,geofence_radius_m)
             VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
            [
              randomUUID(),
              applicationId,
              location.name,
              geocode?.label || location.address,
              geocode?.timezone || location.timezone,
              geocode?.latitude ?? null,
              geocode?.longitude ?? null,
              geocode ? new Date() : null,
              geocode ? "mapbox" : null,
              location.radiusMeters,
            ],
          )
        await client.query("COMMIT")
      } catch (error) {
        await client.query("ROLLBACK")
        throw error
      } finally {
        client.release()
      }
      return reply.code(201).send({ ok: true, applicationId })
    },
  )

  app.post('/api/contact', { config: { rateLimit: { max: 3, timeWindow: '1 hour' } } }, async (request, reply) => {
    const body = parse(z.object({ name: z.string().trim().min(2).max(140), email: z.email(), message: z.string().trim().min(10).max(2000) }), request.body)
    await db.query('INSERT INTO contact_messages(id,name,email,message) VALUES($1,$2,$3,$4)', [randomUUID(),body.name,body.email,body.message])
    return reply.code(201).send({ ok: true })
  })

  app.post('/api/business-reviews/:id/comments', { config: { rateLimit: { max: 5, timeWindow: '1 hour' } } }, async (request, reply) => {
    const user = requireVerified(request)
    const { id } = parse(z.object({ id: z.string().uuid() }), request.params)
    const body = parse(z.object({ body: z.string().trim().min(2).max(1000) }), request.body)
    const review = await db.query('SELECT id FROM business_reviews WHERE id=$1 AND status=$2', [id,'approved'])
    if (!review.rows.length) throw Object.assign(new Error('Review not found.'), { statusCode: 404 })
    await db.query('INSERT INTO business_review_comments(id,review_id,user_id,body) VALUES($1,$2,$3,$4)', [randomUUID(),id,user.id,body.body])
    return reply.code(201).send({ ok: true })
  })

  app.get('/api/me/city-alert', async (request, reply) => {
    const user = requireVerified(request)
    const { market } = parse(z.object({ market: discoverMarketSchema.optional() }), request.query)
    reply.header('Cache-Control', 'no-store')
    if (market) {
      const selected = await requireDiscoverMarket(db, market)
      const result = await db.query<{ active: boolean }>('SELECT active FROM market_deal_alerts WHERE user_id=$1 AND market_id=$2', [user.id, market])
      const row = result.rows[0]
      return { alert: row ? { city: selected.label, active: row.active } : null }
    }
    const result = await db.query('SELECT city,email,active FROM city_deal_alerts WHERE user_id=$1', [user.id])
    return { alert: result.rows[0] ?? null }
  })

  app.put('/api/me/city-alert', async (request) => {
    const user = requireVerified(request)
    const body = parse(feedbackLocationSchema.and(z.object({ active: z.boolean() })), request.body)
    if (body.market !== undefined) {
      await requireDiscoverMarket(db, body.market)
      await db.query(`INSERT INTO market_deal_alerts(user_id,market_id,active,unsubscribe_token) VALUES($1,$2,$3,$4)
        ON CONFLICT(user_id,market_id) DO UPDATE SET active=EXCLUDED.active,updated_at=now()`,
        [user.id, body.market, body.active, randomUUID()])
    } else {
      await db.query(`INSERT INTO city_deal_alerts(user_id,city,email,active,unsubscribe_token) VALUES($1,$2,$3,$4,$5)
        ON CONFLICT(user_id) DO UPDATE SET city=EXCLUDED.city,email=EXCLUDED.email,active=EXCLUDED.active,updated_at=now()`,
        [user.id, body.city, user.offers_email || user.work_email || user.personal_email, body.active, randomUUID()])
    }
    return { ok: true, deliveryReady: Boolean(resend && config.MARKETING_POSTAL_ADDRESS) }
  })

  app.post('/api/city-alerts/unsubscribe', { config: { rateLimit: { max: 10, timeWindow: '1 hour' } } }, async (request) => {
    const { token } = parse(z.object({ token: z.string().uuid() }), request.body)
    await db.query(`WITH legacy AS (
        UPDATE city_deal_alerts SET active=false,updated_at=now() WHERE unsubscribe_token=$1
      )
      UPDATE market_deal_alerts SET active=false,updated_at=now() WHERE unsubscribe_token=$1`, [token])
    return { ok: true }
  })

  app.post('/api/business-suggestions', { config: { rateLimit: { max: 5, timeWindow: '1 hour' } } }, async (request, reply) => {
    const user = requireVerified(request)
    const body = parse(feedbackLocationSchema.and(z.object({
      businessName: z.string().trim().min(2).max(140),
      locationHint: z.string().trim().max(300).optional(),
      reason: z.string().trim().max(1000).optional(),
    })), request.body)
    const city = body.market !== undefined ? (await requireDiscoverMarket(db, body.market)).label : body.city
    const id = randomUUID()
    await db.query('INSERT INTO business_suggestions(id,user_id,business_name,city,location_hint,reason) VALUES($1,$2,$3,$4,$5,$6)', [id,user.id,body.businessName,city,body.locationHint || null,body.reason || null])
    return reply.code(201).send({ ok: true, id })
  })

  app.post('/api/deals/:id/issue-reports', { config: { rateLimit: { max: 5, timeWindow: '1 hour' } } }, async (request, reply) => {
    const user = requireVerified(request)
    const { id: dealId } = parse(z.object({ id: z.string().min(1).max(160) }), request.params)
    const body = parse(z.object({ reason: z.enum(['expired','not_honored','incorrect_information']), details: z.string().trim().max(1500).optional() }), request.body)
    const deal = await db.query('SELECT id FROM deals WHERE id=$1 AND published', [dealId])
    if (!deal.rows.length) throw Object.assign(new Error('Offer not found.'), { statusCode: 404 })
    const id = randomUUID()
    await db.query('INSERT INTO offer_reports(id,user_id,deal_id,reason,details) VALUES($1,$2,$3,$4,$5)', [id,user.id,dealId,body.reason,body.details || null])
    return reply.code(201).send({ ok: true, id })
  })

  app.post('/api/business-reviews/:id/reports', { config: { rateLimit: { max: 5, timeWindow: '1 hour' } } }, async (request, reply) => {
    const user = requireVerified(request)
    const { id: reviewId } = parse(z.object({ id: z.string().uuid() }), request.params)
    const body = parse(z.object({ reason: z.enum(['spam','abusive','inaccurate','other']), details: z.string().trim().max(1500).optional() }), request.body)
    const review = await db.query('SELECT id FROM business_reviews WHERE id=$1 AND status=$2', [reviewId,'approved'])
    if (!review.rows.length) throw Object.assign(new Error('Review not found.'), { statusCode: 404 })
    const id = randomUUID()
    await db.query(`INSERT INTO business_review_reports(id,review_id,user_id,reason,details) VALUES($1,$2,$3,$4,$5)
      ON CONFLICT(review_id,user_id) DO UPDATE SET reason=EXCLUDED.reason,details=EXCLUDED.details,status='open',updated_at=now()`, [id,reviewId,user.id,body.reason,body.details || null])
    return reply.code(201).send({ ok: true })
  })

  app.get('/api/admin/launch-feedback', async (request) => {
    requireSuperadmin(request)
    const [suggestions, offers, reviews, comments, contacts] = await Promise.all([
      db.query(`SELECT s.id,s.business_name,s.city,s.location_hint,s.reason,s.status,s.created_at,u.personal_email AS educator_email FROM business_suggestions s JOIN users u ON u.id=s.user_id ORDER BY s.created_at DESC LIMIT 200`),
      db.query(`SELECT r.id,r.deal_id,d.title,r.reason,r.details,r.status,r.created_at FROM offer_reports r JOIN deals d ON d.id=r.deal_id ORDER BY r.created_at DESC LIMIT 200`),
      db.query(`SELECT f.id,f.review_id,b.name AS business_name,r.review_text,f.reason,f.details,f.status,f.created_at FROM business_review_reports f JOIN business_reviews r ON r.id=f.review_id JOIN businesses b ON b.id=r.business_id ORDER BY f.created_at DESC LIMIT 200`),
      db.query(`SELECT c.id,c.review_id,c.body,c.status,c.created_at FROM business_review_comments c ORDER BY c.created_at DESC LIMIT 200`),
      db.query(`SELECT id,name,email,message,created_at FROM contact_messages ORDER BY created_at DESC LIMIT 200`),
    ])
    return { suggestions: suggestions.rows, offerReports: offers.rows, reviewReports: reviews.rows, comments: comments.rows, contacts: contacts.rows }
  })

  app.patch('/api/admin/review-comments/:id', async (request) => {
    const admin = requireSuperadmin(request)
    const { id } = parse(z.object({ id: z.string().uuid() }), request.params)
    const { status } = parse(z.object({ status: z.enum(['approved','rejected']) }), request.body)
    const result = await db.query('UPDATE business_review_comments SET status=$1 WHERE id=$2 RETURNING id', [status,id])
    if (!result.rows.length) throw Object.assign(new Error('Comment not found.'), { statusCode: 404 })
    await db.query(`INSERT INTO admin_audit_log(id,user_id,action,entity_type,entity_id,metadata) VALUES($1,$2,'updated','review_comment',$3,$4)`, [randomUUID(),admin.id,id,JSON.stringify({ status })])
    return { ok: true }
  })

  app.patch('/api/admin/launch-feedback/:kind/:id', async (request) => {
    const admin = requireSuperadmin(request)
    const { kind, id } = parse(z.object({ kind: z.enum(['suggestion','offer','review']), id: z.string().uuid() }), request.params)
    const status = parse(z.object({ status: z.enum(['new','contacted','archived','open','resolved','dismissed']) }), request.body).status
    const table = kind === 'suggestion' ? 'business_suggestions' : kind === 'offer' ? 'offer_reports' : 'business_review_reports'
    const allowed = kind === 'suggestion' ? ['new','contacted','archived'] : ['open','resolved','dismissed']
    if (!allowed.includes(status)) throw Object.assign(new Error('Invalid status.'), { statusCode: 400 })
    const result = await db.query(`UPDATE ${table} SET status=$1,updated_at=now() WHERE id=$2 RETURNING id`, [status,id])
    if (!result.rows.length) throw Object.assign(new Error('Report not found.'), { statusCode: 404 })
    await db.query(`INSERT INTO admin_audit_log(id,user_id,action,entity_type,entity_id,metadata) VALUES($1,$2,'updated',$3,$4,$5)`, [randomUUID(),admin.id,kind,id,JSON.stringify({ status })])
    return { ok: true }
  })

  app.get('/api/admin/launch-analytics', async (request) => {
    requireSuperadmin(request)
    const [totals, cities, viewed, saved] = await Promise.all([
      db.query(`SELECT (SELECT count(*)::int FROM users WHERE NOT is_demo) registrations,
        (SELECT count(*)::int FROM users WHERE educator_verified_at IS NOT NULL AND NOT is_demo) verified_educators,
        (SELECT count(*)::int FROM deal_activations WHERE outcome='successful' AND activation_type='verified_on_site') verified_on_site_activations,
        (SELECT count(*)::int FROM deal_activations WHERE outcome='successful' AND activation_type='online_offer_access') online_code_reveals,
        (SELECT count(*)::int FROM business_reviews) reviews_submitted,
        (SELECT count(*)::int FROM creator_network_submissions WHERE email_verified_at IS NOT NULL) creator_applications,
        (SELECT count(*)::int FROM business_applications) business_inquiries`),
      db.query(`SELECT city,count(*)::int signups FROM users WHERE NOT is_demo GROUP BY city ORDER BY signups DESC LIMIT 30`),
      db.query(`SELECT d.id,d.title,count(*)::int views FROM analytics_events a JOIN deals d ON d.id=a.deal_id WHERE a.event_type='deal_view' GROUP BY d.id,d.title ORDER BY views DESC LIMIT 10`),
      db.query(`SELECT d.id,d.title,count(*)::int saves FROM saved_deals s JOIN deals d ON d.id=s.deal_id GROUP BY d.id,d.title ORDER BY saves DESC LIMIT 10`),
    ])
    return { totals: totals.rows[0], cities: cities.rows, viewed: viewed.rows, saved: saved.rows }
  })

  registerCateringRoutes(app, db, requireVerified, requireSuperadmin, async (request) => {
    if (!resend) return false
    const { error } = await resend.emails.send({
      from: config.RESEND_FROM_EMAIL,
      to: request.quote_email,
      replyTo: request.contact_email,
      ...cateringRequestEmail(request),
    }, { idempotencyKey: `catering-request/${request.id}` })
    if (error) throw error
    return true
  })

  registerOfferInterestRoutes(app, db, requireVerified, requireSuperadmin, async (submission, idempotencyKey) => {
    if (!resend) return false
    const rsvpAppUrl = config.NODE_ENV === "production" ? "https://teachersvip.net" : config.APP_URL
    const { error } = await resend.emails.send({
      from: config.RESEND_FROM_EMAIL,
      to: submission.email,
      ...rsvpConfirmationEmail(submission, rsvpAppUrl),
    }, { idempotencyKey })
    if (error) throw error
    return true
  })

  app.setErrorHandler((error: any, request, reply) => {
    app.log.error(error)
    if (error.code === '23505' && ['/api/admin/businesses', '/api/admin/deals'].includes(request.url))
      return reply.code(409).send({ error: 'That business or offer was just saved under the same ID. Please try again.', field: 'id' })
    reply
      .code(error.statusCode ?? 500)
      .send({
        error: error.statusCode ? error.message : "Something went wrong.",
        ...(error.field && request.url.startsWith('/api/admin/') ? { field: error.field } : {}),
      })
  })

  const root = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../dist",
  )
  if (config.NODE_ENV === "production" || existsSync(root)) {
    app.register(fastifyStatic, {
      root,
      wildcard: false,
      index: false,
      globIgnore: ["robots.txt"],
    })
    registerSiteSeo(app, root, config.NODE_ENV === "production")
    app.setNotFoundHandler((request, reply) =>
      request.url.startsWith("/api/")
        ? reply.code(404).send({ error: "Not found." })
        : reply.sendFile("index.html"),
    )
  }
  return app
}
