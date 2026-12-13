import { AdminBusiness } from "./AdminBusiness"
import AdminDiscoverCities, { DiscoverCitiesProvider, useDiscoverCities } from "./DiscoverCities"
import { OfferSectionSelect, offerPlacement, offerSection } from "./AdminCatalogControls"
import { AdminOfferEditor } from "./AdminOfferEditor"
import { AdminApprovedEducators } from "./AdminEducators"
import Catering, { AdminCatering } from "./Catering"
import UpcomingPartners, { upcomingPartnersFor } from "./UpcomingPartners"
import PublicOfferCard, { PublicOfferArtwork, PublicOfferDetails, publicOfferPath } from "./PublicOffer"
import { TRAVEL_AND_HOTELS, type PublicOffer, type PublicOfferPreview } from "../shared/public-offer"
import { BUSINESS_PHOTO_DATA_URL_PREFIX, BUSINESS_PHOTO_MAX_DATA_URL_LENGTH } from "../shared/business-photo"
import {
  useCallback,
  useEffect,
  useState,
  useRef,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from "react"

import {
  BrowserRouter,
  Link,
  Navigate,
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom"

import {
  ArrowRight,
  BookmarkSimple,
  Buildings,
  CaretDown,
  CaretLeft,
  CaretRight,
  CheckCircle,
  Clock,
  Compass,
  Copy,
  Heart,
  Check,
  Crown,
  InstagramLogo,
  IdentificationCard,
  MagnifyingGlass,
  MapPin,
  Question,
  ShieldCheck,
  Star,
  Storefront,
  Tag,
  UserCircle,
} from "@phosphor-icons/react"

import { api, ApiError, del, patch, post } from "./lib/api"
import { acquireDealLocation, DealLocationError, LOCATION_PERMISSION_HELP, locationDenialMessage } from "./lib/deal-location"

import {
  AnimatedSurface,
  AboutPage,
  AdminLaunchPanel,
  CityAlert,
  ContactPage,
  InformationPage,
  OfferReport,
  ReviewTools,
  SiteFooter,
  SuggestBusiness,
  UnsubscribePage,
} from "./LaunchFeatures"

import SpotlightCard from "./reactbits/SpotlightCard"

import StarBorder from "./reactbits/StarBorder"

import {
  OFFER_CTA_LABELS,
  isInterestCta,
  type OfferCtaType,
} from "../shared/offer-cta"

import {
  AdminOfferInterests,
  AdminUnassignedRegistrations,
  OfferInterestDetail,
  ManageRsvp,
  pendingOfferDestination,
  RsvpCountBadge,
} from "./OfferInterests"

import {
  focusApiError,
  useBusinessDraft,
  validateAdminForm,
} from "./lib/admin-form"

import {
  AdminNavigation,
  ADMIN_SECTIONS,
  AddLocationContent,
  CategorySelect,
  OfferMarketSelect,
  WeeklyHoursEditor,
  readDraft,
} from "./AdminWorkspace"

import { withOpeningStatus, type WeeklyHours } from "../shared/business-hours"
import {
  DEFAULT_DISCOVER_MARKET,
  type DiscoverMarket,
} from "../shared/discover-markets"
import { normalizeUsCity } from "../shared/us-city"

import { useOpeningStatus } from "./lib/business-hours"

type SessionUser = {
  id: string

  personal_email: string
  offers_email: string | null
  is_demo?: boolean

  first_name: string

  last_name: string

  city: string

  work_email: string | null

  verified: boolean

  verification_status?: string | null

  is_superadmin: boolean
}

type RefreshSession = () => Promise<SessionUser | null>

type Profile = SessionUser & {
  mobile: string | null

  sms_consent: boolean

  email_updates: boolean

  educator_verified_at: string | null

  member_id: string

  estimated_savings_cents: number

  activation_count: number
}

type DealLocation = {
  id: string

  name?: string

  address: string

  latitude: number | null

  longitude: number | null

  radiusMeters?: number

  timezone?: string
}

type Activation = {
  id?: string

  activationType?: "verified_on_site" | "online_offer_access"

  status?: string

  businessName?: string

  locationName?: string

  locationAddress?: string

  offer?: string

  redemptionMethod?: "pos_button" | "coupon_code" | "barcode" | "cashier_instruction"

  redemptionValue?: string | null

  cashierInstruction?: string | null

  barcodeValue?: string | null

  expiresAt?: string

  serverTime?: string

  note?: string

  estimatedSavingsCents?: number
}

type Deal = {
  opening_hours?: WeeklyHours | null

  hours_timezone?: string

  id: string

  title: string

  description: string

  channel: "in_person" | "online"

  category: string

  restrictions: string

  cta_type?: OfferCtaType
  coming_soon?: boolean

  event_name?: string | null

  interest_submitted?: boolean

  confirmed_rsvp_count?: number | null

  starts_at?: string | null

  ends_at?: string | null

  usage_limit_count?: number | null

  usage_limit_period?: "none" | "day" | "month" | "promo" | "lifetime"

  estimated_savings_cents: number

  featured: boolean

  sponsored: boolean

  giveaway: boolean

  business_id: string

  business_name: string

  business_description: string

  image_url: string

  website_url: string | null

  distance: string | null

  hours: string | null

  is_open: boolean | null

  address: string | null

  latitude: number | null

  longitude: number | null

  locations?: DealLocation[]

  redemptionMethod?: Activation["redemptionMethod"]

  redemptionValue?: string | null

  cashierInstruction?: string | null

  saved?: boolean

  used?: boolean
}

type DiscoverDeal = Pick<Deal, "id" | "title" | "channel" | "category" | "sponsored" | "giveaway" | "business_id" | "business_name" | "image_url" | "confirmed_rsvp_count"> &
  Partial<Deal> & { market_id?: string; business_display_order?: number | null }

type Card = {
  member_id: string

  teacherName: string

  verified: boolean

  status: string

  walletStatus: "available" | "active" | "failed" | "pending" | "not_configured"

  walletDownloadUrl: string | null
}

type PublicBusinessReview = {
  id: string

  business_name: string

  rating: number

  review_text: string

  created_at: string

  comments?: { id: string; body: string; author: string; created_at: string }[]
}

const GOLD = "#D4AF37",
  INK = "#0F172A"

const API_BASE = import.meta.env.VITE_API_URL || "/api"

const money = (cents: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    cents / 100,
  )

const LOCAL_IMAGES: Record<string, string> = {
  "island-spice": "/Ember&Oak.jpeg",

  "glow-beauty": "/LuxeTheory.jpeg",

  "cafe-101": "/GoldenHourCoffee.jpeg",

  booknook: "/The Teacher Edit.jpeg",

  "teacher-tech": "/SundaySupply.jpeg",

  "district-social": "/DistrictSocial.jpeg",

  "lounge-social": "/Lounge&Social.jpeg",

  "skyline-auto-spa": "/SkylineAutoSpa.jpeg",

  "vibes-juice-co": "/VibesJuiceCo.jpeg",
}

const DISCOVER_PRIORITY: Record<string, number> = {
  "island-spice": 0,

  "cafe-101": 1,
}

function discoverRank(deal: DiscoverDeal) {
  if (deal.id === "mo-brunch-brews-10-off") return 2.25
  if (deal.id === "pincho-conroe-25-off") return 2.5
  return DISCOVER_PRIORITY[deal.business_id] ??
    (["Dining", "Coffee"].includes(deal.category) ? 2 : 3)
}

function discoverCategory(deal: DiscoverDeal) {
  if (deal.giveaway) return "Win"
  if (deal.channel === "online") return "Online"
  if (["Dining", "Coffee"].includes(deal.category)) return "Food & Drink"
  if (deal.category === "Retail") return "Shopping"
  return deal.category
}

function Logo({
  light = false,
  to = "/deals",
}: {
  light?: boolean
  to?: string
}) {
  return (
    <Link to={to} className="brand" aria-label="TeachersVIP home">
      <img className="brand-mark" src="/teachersvip-logo.png" alt="" />
      <span className="brand-teachers" style={{ color: light ? "#fff" : INK }}>
        Teachers
      </span>
      <span className="brand-vip">VIP</span>
    </Link>
  )
}

function PublicHeader({ verificationPending = false }: { verificationPending?: boolean }) {
  return (
    <header className="public-header">
      <Logo light to="/" />
      <nav aria-label="Public navigation">
        <Link to="/partner">For Businesses</Link>
        <Link to="/deals">Browse Offers</Link>
        <Link className="public-sign-in" to={verificationPending ? "/verify" : "/sign-in"}>
          {verificationPending ? "Verify Account" : "Sign In"}
        </Link>
      </nav>
    </header>
  )
}

type FeaturedOffers = { deals: DiscoverDeal[]; publicOffers: PublicOfferPreview[] }

const FEATURED_OFFERS_PATH = "/deals?featured=true"

function PublicHome() {
  const [featuredOffers, setFeaturedOffers] = useState<FeaturedOffers>({ deals: [], publicOffers: [] })
  const [activeFlyer, setActiveFlyer] = useState(0)
  const flyers = useRef<HTMLDivElement>(null)
  const offers = [
    ...featuredOffers.deals.slice(0, 1),
    ...featuredOffers.publicOffers,
    ...featuredOffers.deals.slice(1),
  ]
  function moveFlyer(index: number) {
    const track = flyers.current
    const flyer = track?.children[index] as HTMLElement | undefined
    const first = track?.children[0] as HTMLElement | undefined
    if (track && flyer && first) track.scrollTo({ left: flyer.offsetLeft - first.offsetLeft, behavior: "smooth" })
  }
  useEffect(() => {
    let active = true
    api<FeaturedOffers>(FEATURED_OFFERS_PATH).then(result => {
      if (!active) return
      const rsvpOffer = result.deals.find(offer => offer.confirmed_rsvp_count != null)
      const hasCustomOrder = result.deals.some(offer => offer.business_display_order != null)
      const deals = rsvpOffer && !hasCustomOrder
        ? [rsvpOffer, ...result.deals.filter(offer => offer.id !== rsvpOffer.id)]
        : result.deals
      setFeaturedOffers({ deals, publicOffers: result.publicOffers })
    }).catch(() => { /* Keep the invitation visible if discovery is unavailable. */ })
    return () => { active = false }
  }, [])
  return (
    <main className="public-site">
      <PublicHeader />
      <section className="public-hero">
        <div className="public-hero-copy">
          <span className="public-eyebrow">Free educator membership</span>
          <h1>Local &amp; online deals for educators.</h1>
          <p>
            Discover deals and giveaways from local and online businesses that
            appreciate educators.
          </p>
          <div className="public-hero-actions">
            <Link className="public-primary" to="/deals">
              Browse Offers <ArrowRight size={18} weight="bold" />
            </Link>
            <Link className="public-secondary" to="/create-account">
              Join Free
            </Link>
          </div>
          <Link className="public-business-link" to="/partner">
            Are you a business? <strong>Partner With Us</strong>
          </Link>
        </div>
        <div className="public-offers">
          <h2 className="public-offers-heading">Featured Educator Offers</h2>
          <div
            className="public-collage"
            id="featured-flyers"
            ref={flyers}
            onScroll={event => {
              const track = event.currentTarget
              const first = track.children[0] as HTMLElement | undefined
              const second = track.children[1] as HTMLElement | undefined
              if (first && second) {
                const step = second.offsetLeft - first.offsetLeft
                if (step > 0) setActiveFlyer(Math.min(offers.length - 1, Math.round(track.scrollLeft / step)))
              }
            }}
            role="region"
            tabIndex={0}
            aria-label="Featured educator offers"
          >
            {offers.map((offer, index) => (
              <figure key={offer.id} className={index === 0 ? "public-collage-main" : undefined}>
                {"businessName" in offer ? (
                  <Link to={publicOfferPath(offer)}>
                    <PublicOfferArtwork offer={offer} alt={`${offer.title} at ${offer.businessName}`} />
                  </Link>
                ) : (
                  <>
                    <div className="public-collage-count"><RsvpCountBadge count={offer.confirmed_rsvp_count} /></div>
                    <Link to={`/deals/${offer.id}`}>
                      <img src={offer.image_url} alt={`${offer.title} at ${offer.business_name}`} loading={index > 2 ? "lazy" : undefined} />
                    </Link>
                  </>
                )}
              </figure>
            ))}
            {!offers.length && <div className="notice"><strong>Local perks are on the way.</strong><p>Join TeachersVIP to discover offers from participating US businesses as they launch.</p></div>}
          </div>
          {offers.length > 1 && <div className="public-collage-controls">
            <button type="button" aria-controls="featured-flyers" aria-label="Previous featured offer" disabled={activeFlyer === 0} onClick={() => moveFlyer(activeFlyer - 1)}><CaretLeft size={20} /></button>
            <button type="button" aria-controls="featured-flyers" aria-label="Next featured offer" disabled={activeFlyer >= offers.length - 1} onClick={() => moveFlyer(activeFlyer + 1)}><CaretRight size={20} /></button>
          </div>}
        </div>
      </section>
      <section className="public-proof" aria-label="How TeachersVIP works">
        <div>
          <ShieldCheck size={30} weight="duotone" />
          <strong>Verify once</strong>
          <span>Verify your school email and educator eligibility.</span>
        </div>
        <div>
          <Tag size={30} weight="duotone" />
          <strong>Explore exclusive offers</strong>
          <span>See the exact benefit before you visit.</span>
        </div>
        <div>
          <MapPin size={30} weight="duotone" />
          <strong>Use deals simply</strong>
          <span>
            Activate in-person deals on-site or reveal online promo codes.
          </span>
        </div>
      </section>
      <section
        className="public-about"
        id="about"
        aria-labelledby="about-title"
      >
        <div className="public-section-intro">
          <span className="public-eyebrow">About TeachersVIP</span>
          <h2 id="about-title">Built around the educator community.</h2>
          <p>
            TeachersVIP is an educator-focused membership and marketing platform
            connecting verified educators with businesses that appreciate and
            want to reach the teacher community. Educators receive exclusive
            offers and opportunities, while businesses gain visibility and build
            meaningful relationships with educators.
          </p>
        </div>
        <div className="about-pillars">
          <Link
            className="about-pillar"
            to="/deals"
            aria-label="Educator Membership: explore exclusive educator offers"
          >
            <span>01</span>
            <h3>Educator Membership</h3>
            <p>
              Verified educators discover exclusive local and online offers.
            </p>
            <span className="about-pillar-action">
              Explore educator offers <ArrowRight size={15} />
            </span>
          </Link>
          <Link
            className="about-pillar"
            to="/partner"
            aria-label="Business Partnerships: learn about partnering with TeachersVIP"
          >
            <span>02</span>
            <h3>Business Partnerships</h3>
            <p>
              Businesses reach educators through offers, marketing campaigns,
              events, sponsorships, and community initiatives.
            </p>
            <span className="about-pillar-action">
              Partner with us <ArrowRight size={15} />
            </span>
          </Link>
          <Link
            className="about-pillar"
            to="/creator-network"
            aria-label="Teacher Creator Network: join the creator interest form"
          >
            <span>03</span>
            <h3>Teacher Creator Network</h3>
            <p>
              Teacher creators connect with businesses for paid content,
              reviews, promotions, and campaign opportunities.
            </p>
            <span className="about-pillar-action">
              Join the network <ArrowRight size={15} />
            </span>
          </Link>
        </div>
      </section>
      <PublicBusinessReviews />
      <SpotlightCard className="creator-callout">
        <section id="creator-network" aria-labelledby="creator-title">
          <div>
            <span className="public-eyebrow">Teacher Creator Network</span>
            <h2 id="creator-title">Are You an Educator Who Creates Content?</h2>
            <p>
              Tell us about your content, audience, and the opportunities that
              interest you. We are collecting creator interest for the network.
            </p>
          </div>
          <StarBorder className="public-primary" to="/creator-network">
            Join the Creator Network <ArrowRight size={18} weight="bold" />
          </StarBorder>
        </section>
      </SpotlightCard>
      <SiteFooter />
    </main>
  )
}

function PublicBusinessReviews() {
  const [reviews, setReviews] = useState<PublicBusinessReview[]>([])

  useEffect(() => {
    api<{ reviews: PublicBusinessReview[] }>("/business-reviews")

      .then((result) => setReviews(result.reviews))

      .catch(() => setReviews([]))
  }, [])

  return (
    <section
      className="public-reviews"
      id="business-reviews"
      aria-labelledby="reviews-title"
    >
      <div>
        <span className="public-eyebrow">Business reviews</span>
        <h2 id="reviews-title">Educator feedback, shared with care.</h2>
        <p>
          Feedback is from verified educators who activated an offer. It
          reflects their experience with a participating business, not a
          completed purchase.
        </p>
      </div>
      {reviews.length ? (
        <div
          className="public-review-list"
          aria-label="Approved educator reviews"
        >
          {reviews.slice(0, 3).map((review) => (
            <article className="public-review-card" key={review.id}>
              <div>
                <strong>{review.business_name}</strong>
                <span aria-label={`${review.rating} out of 5 stars`}>
                  {Array.from({ length: 5 }, (_, index) => (
                    <Star
                      key={index}
                      size={15}
                      weight={index < review.rating ? "fill" : "regular"}
                    />
                  ))}
                </span>
              </div>
              <p>{review.review_text}</p>
              <small>Verified educator feedback</small>
            </article>
          ))}
        </div>
      ) : (
        <aside
          className="review-placeholder"
          aria-label="Business reviews awaiting approval"
        >
          <Buildings size={30} weight="duotone" />
          <strong>Business Reviews</strong>
          <span>First reviews coming soon</span>
        </aside>
      )}
    </section>
  )
}

function PublicPartner() {
  return (
    <div className="public-site public-partner-site">
      <PublicHeader />
      <section className="partner-intro">
        <div>
          <span className="public-eyebrow">TeachersVIP partner network</span>
          <h1>Make educators your regulars.</h1>
          <p>
            Choose your offer, participating locations, redemption method, and
            usage policy. TeachersVIP reviews every application before it goes
            live.
          </p>
        </div>
        <div className="partner-benefits">
          <div>
            <Buildings size={28} weight="duotone" />
            <strong>You stay in control</strong>
            <span>
              Set the exact benefit, restrictions, and participating locations.
            </span>
          </div>
          <div>
            <ShieldCheck size={28} weight="duotone" />
            <strong>Verified audience</strong>
            <span>
              Offers are reserved for verified teachers and college professors.
            </span>
          </div>
          <div>
            <Tag size={28} weight="duotone" />
            <strong>Clear reporting</strong>
            <span>
              On-site activations are recorded without claiming a completed
              purchase.
            </span>
          </div>
        </div>
      </section>
      <StructuredPartner publicView />
      <SiteFooter />
    </div>
  )
}

const CREATOR_PLATFORM_OPTIONS = [
  "Instagram",

  "TikTok",

  "YouTube",

  "Facebook",

  "Pinterest",

  "Podcast",

  "Blog",

  "Other",
]

const CREATOR_NICHE_OPTIONS = [
  "Classroom ideas",

  "Teacher life",

  "Education",

  "Lifestyle",

  "Parenting & family",

  "Humour",

  "Wellness",

  "Other",
]

const CREATOR_OPPORTUNITY_OPTIONS = [
  "Paid content",

  "Business reviews",

  "Promotions",

  "Product gifting",

  "Events",

  "Sponsorships",

  "Community initiatives",
]

const CREATOR_FOLLOWER_RANGES = [
  "Under 1,000",

  "1,000–4,999",

  "5,000–24,999",

  "25,000–99,999",

  "100,000+",
]

function CreatorNetworkPage({ user }: { user?: SessionUser }) {
  const [searchParams] = useSearchParams()

  const [emailConfirmationPending, setEmailConfirmationPending] =
      useState(false),
    [confirmed, setConfirmed] = useState(false),
    [developmentVerificationUrl, setDevelopmentVerificationUrl] =
      useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("")

  const verificationToken = searchParams.get("verify")

  const verifiedMember = Boolean(user?.verified && user.work_email)

  useEffect(() => {
    if (!verificationToken) return

    let active = true

    setBusy(true)

    setError("")

    post<{ ok: boolean }>("/creator-network/verify", {
      token: verificationToken,
    })

      .then(() => {
        if (!active) return

        setConfirmed(true)

        window.history.replaceState(null, "", "/creator-network")
      })

      .catch((e) => active && setError((e as Error).message))

      .finally(() => active && setBusy(false))

    return () => {
      active = false
    }
  }, [verificationToken])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    const form = new FormData(event.currentTarget)

    const platforms = form.getAll("platforms").map(String)

    const contentNiches = form.getAll("contentNiches").map(String)

    const opportunityInterests = form.getAll("opportunityInterests").map(String)

    if (
      !platforms.length ||
      !contentNiches.length ||
      !opportunityInterests.length
    ) {
      setError(
        "Choose at least one platform, content niche, and opportunity interest.",
      )

      return
    }

    setBusy(true)

    setError("")

    try {
      const result = await post<{
        accepted: boolean

        emailVerificationRequired: boolean

        verificationUrl?: string
      }>("/creator-network", {
        fullName: form.get("fullName"),

        city: form.get("city"),

        educatorEmail: verifiedMember
          ? user?.work_email
          : form.get("educatorEmail"),

        contactInformation: form.get("contactInformation"),

        socialHandles: form.get("socialHandles"),

        platforms,

        followerRange: form.get("followerRange"),

        contentNiches,

        sampleContent: form.get("sampleContent"),

        opportunityInterests,

        contactConsent: form.get("contactConsent") === "on",
      })

      if (result.accepted) setConfirmed(true)
      else {
        setDevelopmentVerificationUrl(result.verificationUrl || null)

        setEmailConfirmationPending(true)
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="public-site creator-network-site">
      {!user && <PublicHeader />}
      <section className="creator-network-page">
        {confirmed ? (
          <div className="creator-form-success" role="status">
            <CheckCircle size={42} weight="fill" />
            <span className="public-eyebrow">Creator Network</span>
            <h1>Your interest is confirmed.</h1>
            <p>
              Your private Creator Network submission is now available to the
              TeachersVIP admin team. We will only contact you about Creator
              Network opportunities.
            </p>
            <Link className="public-primary" to={user ? "/deals" : "/"}>
              {user ? "Back to Deals" : "Back to TeachersVIP"}
            </Link>
          </div>
        ) : emailConfirmationPending ? (
          <div className="creator-form-success" role="status">
            <CheckCircle size={42} weight="fill" />
            <span className="public-eyebrow">One more step</span>
            <h1>Confirm your email.</h1>
            <p>
              We sent a confirmation link to the email you entered.
              Your submission is not accepted or visible to the admin team until
              you use that link.
            </p>
            {developmentVerificationUrl && (
              <a className="dev-link" href={developmentVerificationUrl}>
                Development only: confirm this test submission
              </a>
            )}
          </div>
        ) : (
          <>
            <div className="creator-network-intro">
              <span className="public-eyebrow">Teacher Creator Network</span>
              <h1>Are You an Educator Who Creates Content?</h1>
              <p>
                Join the interest list for educators who create content. This
                public form only collects your details and interests; it does
                not create an account or a campaign commitment.
              </p>
            </div>
            <form className="creator-form" onSubmit={submit}>
              <div className="creator-form-heading">
                <UserCircle size={28} weight="duotone" />
                <div>
                  <h2>Tell us about your creator work</h2>
                  <p>
                    {verifiedMember
                      ? "Your verified member email is already confirmed. This submission remains private."
                      : "Confirm your email after submitting. Until then, your details remain private and are not visible to the admin team."}
                  </p>
                </div>
              </div>
              <div className="two">
                <Field label="Full name" name="fullName" required />
                <ProfileCity initialCity={user?.city || ''} />
              </div>
              <div className="two">
                <div>
                  <Field
                    label="Email"
                    name="educatorEmail"
                    type="email"
                    required
                    defaultValue={verifiedMember ? user?.work_email || "" : ""}
                    readOnly={verifiedMember}
                  />
                  {verifiedMember && (
                    <small className="field-note">
                      Verified through your TeachersVIP membership; no
                      additional email confirmation is needed.
                    </small>
                  )}
                </div>
                <Field
                  label="Contact information"
                  name="contactInformation"
                  required
                  placeholder="Phone, WhatsApp, or preferred contact"
                />
              </div>
              <label className="field">
                <span>Social handles</span>
                <textarea
                  name="socialHandles"
                  required
                  minLength={2}
                  placeholder="@yourhandle, profile links, or channel names"
                />
              </label>
              <fieldset className="creator-fieldset">
                <legend>Platforms</legend>
                <div className="creator-choice-grid">
                  {CREATOR_PLATFORM_OPTIONS.map((platform) => (
                    <label className="creator-choice" key={platform}>
                      <input
                        type="checkbox"
                        name="platforms"
                        value={platform}
                      />
                      <span>{platform}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <label className="field">
                <span>Follower range</span>
                <select name="followerRange" required defaultValue="">
                  <option value="" disabled>
                    Select your audience size
                  </option>
                  {CREATOR_FOLLOWER_RANGES.map((range) => (
                    <option key={range} value={range}>
                      {range}
                    </option>
                  ))}
                </select>
              </label>
              <fieldset className="creator-fieldset">
                <legend>Content niche</legend>
                <div className="creator-choice-grid">
                  {CREATOR_NICHE_OPTIONS.map((niche) => (
                    <label className="creator-choice" key={niche}>
                      <input
                        type="checkbox"
                        name="contentNiches"
                        value={niche}
                      />
                      <span>{niche}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <label className="field">
                <span>Sample content</span>
                <textarea
                  name="sampleContent"
                  required
                  minLength={5}
                  placeholder="Share links to posts, videos, a portfolio, or examples of your work"
                />
              </label>
              <fieldset className="creator-fieldset">
                <legend>What opportunities interest you?</legend>
                <div className="creator-choice-grid">
                  {CREATOR_OPPORTUNITY_OPTIONS.map((opportunity) => (
                    <label className="creator-choice" key={opportunity}>
                      <input
                        type="checkbox"
                        name="opportunityInterests"
                        value={opportunity}
                      />
                      <span>{opportunity}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <label className="creator-consent">
                <input type="checkbox" name="contactConsent" required />
                <span>
                  I agree that TeachersVIP may store these details and contact
                  me about Creator Network opportunities.
                </span>
              </label>
              {error && <Notice kind="error">{error}</Notice>}
              <Button type="submit" disabled={busy}>
                {busy
                  ? verificationToken
                    ? "Confirming your email…"
                    : "Saving your interest…"
                  : verifiedMember
                    ? "Join the Creator Network"
                    : "Send email confirmation"}
              </Button>
            </form>
          </>
        )}
      </section>
      {!user && <SiteFooter />}
    </main>
  )
}

function Button({
  children,

  variant = "gold",

  type = "button",

  disabled,

  onClick,
}: {
  children: ReactNode

  variant?: "gold" | "navy" | "soft" | "danger"

  type?: "button" | "submit"

  disabled?: boolean

  onClick?: () => void
}) {
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      className={`action action-${variant}`}
    >
      {children}
    </button>
  )
}

function Field({
  label,

  name,

  type = "text",

  required,

  defaultValue,

  placeholder,

  pattern,

  maxLength,

  minLength,

  min,

  max,

  step,

  readOnly = false,

  disabled = false,

  inputMode,
}: {
  label: string

  name: string

  type?: string

  required?: boolean

  defaultValue?: string

  placeholder?: string

  pattern?: string

  maxLength?: number

  minLength?: number

  min?: number

  max?: number

  step?: string

  readOnly?: boolean

  disabled?: boolean

  inputMode?: "numeric" | "text" | "email" | "tel" | "url"
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        name={name}
        type={type}
        required={required}
        defaultValue={defaultValue}
        placeholder={placeholder}
        pattern={pattern}
        maxLength={maxLength}
        minLength={minLength}
        min={min}
        max={max}
        step={step}
        readOnly={readOnly}
        disabled={disabled}
        inputMode={inputMode}
      />
      {readOnly && (
        <small className="field-note">
          Managed through your account sign-in.
        </small>
      )}
    </label>
  )
}

function Notice({
  kind = "info",

  children,
}: {
  kind?: "info" | "error" | "success"

  children: ReactNode
}) {
  return (
    <div
      className={`notice notice-${kind}`}
      role={kind === "error" ? "alert" : "status"}
    >
      {children}
    </div>
  )
}

function AuthFrame({
  children,

  title,

  intro,
  featuredOffer,
}: {
  children: ReactNode

  title: string

  intro: string
  featuredOffer?: PublicOfferPreview
}) {
  return (
    <main className={featuredOffer ? "auth-page auth-page-with-offer" : "auth-page"}>
      <section className="auth-card">
        <Logo light />
        <div className="shield">✓</div>
        <h1>{title}</h1>
        <p>{intro}</p>
        <div className="auth-content">{children}</div>
        <small className="auth-footer">Free for educators. Always.</small>
      </section>
      {featuredOffer && (
        <aside className="auth-featured-offer" aria-label="Featured educator offer">
          <PublicOfferCard offer={featuredOffer} preview />
        </aside>
      )}
    </main>
  )
}

type CitySearchResult = {
  id?: string

  label?: string

  name?: string

  displayName?: string

  display_name?: string

  city?: string

  state?: string

  timezone?: string

  latitude?: number

  longitude?: number

  provider?: "mapbox" | "open-meteo" | "local"

  country?: string

  address?: {
    city?: string

    town?: string

    village?: string

    municipality?: string

    state?: string

    country?: string
  }
}

function CityAutocomplete({
  value,

  onChange,

  onSelect,

  kind = "city",

  label = "City and state",

  placeholder = "e.g. Houston, Texas",

  inputName = "city",

  idPrefix = "city",
}: {
  value: string

  onChange: (value: string) => void

  onSelect?: (result: CitySearchResult) => void

  kind?: "city" | "address"

  label?: string

  placeholder?: string

  inputName?: string

  idPrefix?: string
}) {
  const [open, setOpen] = useState(false),
    [remoteSuggestions, setRemoteSuggestions] = useState<CitySearchResult[]>(
      [],
    ),
    [searching, setSearching] = useState(false),
    [activeIndex, setActiveIndex] = useState(-1),
    [message, setMessage] = useState("")

  const suggestions = remoteSuggestions.filter(
    (suggestion, index, all) =>
      Boolean(suggestion.label) &&
      all.findIndex(
        (candidate) => candidate.label === suggestion.label,
      ) === index,
  )

  useEffect(() => {
    const query = value.trim()

    if (query.length < 1) {
      setRemoteSuggestions([])

      setSearching(false)

      setMessage("")

      return
    }

    const controller = new AbortController()

    const timer = window.setTimeout(async () => {
      setSearching(true)

      try {
        const response = await fetch(
          `${API_BASE}/cities?q=${encodeURIComponent(query)}&kind=${kind}`,

          {
            signal: controller.signal,

            headers: { Accept: "application/json" },
          },
        )

        if (!response.ok) throw new Error("City search failed")

        const payload = (await response.json()) as {
          cities?: CitySearchResult[]
        }

        const results = payload.cities || []

        const normalizedResults = results

          .map((result) => {
            if (result.label) return result

            if (result.name)
              return {
                ...result,

                label:
                  result.displayName ||
                  [result.name, result.state]

                    .filter(Boolean)

                    .join(", "),
              }

            const address = result.address || {}

            const city =
              address.city ||
              address.town ||
              address.village ||
              address.municipality

            if (!city)
              return {
                ...result,

                label: result.display_name

                  ?.split(",")

                  .slice(0, 3)

                  .join(",")

                  .trim(),
              }

            return {
              ...result,

              label: [city, address.state]

                .filter(Boolean)

                .join(", "),
            }
          })

          .filter((result): result is CitySearchResult => Boolean(result.label))

        setRemoteSuggestions(normalizedResults)

        setMessage(
          normalizedResults.length
            ? ""
            : kind === "address"
              ? "No matching locations. You can continue with the address as entered."
              : "No matching cities. You can continue with your city as entered.",
        )
      } catch (error) {
        if ((error as Error).name !== "AbortError") {
          setRemoteSuggestions([])

          setMessage(
            "City search is unavailable. You can continue with your city as entered.",
          )
        }
      } finally {
        if (!controller.signal.aborted) setSearching(false)
      }
    }, 180)

    return () => {
      window.clearTimeout(timer)

      controller.abort()
    }
  }, [kind, value])

  const choose = (result: CitySearchResult) => {
    const selectedLabel =
      result.label || result.displayName || result.name || ""

    onChange(selectedLabel)

    onSelect?.(result)

    setOpen(false)

    setActiveIndex(-1)
  }

  return (
    <div className="city-autocomplete">
      <label className="field">
        <span>{label}</span>
        <input
          name={inputName}
          value={value}
          required
          minLength={2}
          placeholder={placeholder}
          autoComplete="off"
          role="combobox"
          aria-expanded={open}
          aria-controls={`${idPrefix}-suggestions`}
          aria-autocomplete="list"
          aria-activedescendant={
            activeIndex >= 0 ? `${idPrefix}-option-${activeIndex}` : undefined
          }
          onFocus={() => setOpen(true)}
          onBlur={(event) => {
            if (kind === 'city') event.currentTarget.setCustomValidity(normalizeUsCity(value) ? '' : 'Enter a US city and state, for example Houston, Texas.')
            window.setTimeout(() => setOpen(false), 160)
          }}
          onChange={(event) => {
            event.target.setCustomValidity('')
            onChange(event.target.value)

            setOpen(true)

            setActiveIndex(-1)
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault()

              setOpen(true)

              setActiveIndex((index) =>
                Math.min(index + 1, suggestions.length - 1),
              )
            } else if (event.key === "ArrowUp") {
              event.preventDefault()

              setActiveIndex((index) => Math.max(index - 1, 0))
            } else if (event.key === "Enter" && activeIndex >= 0) {
              event.preventDefault()

              choose(suggestions[activeIndex])
            } else if (event.key === "Escape") setOpen(false)
          }}
        />
      </label>
      {open && (suggestions.length > 0 || searching || message) && (
        <div
          id={`${idPrefix}-suggestions`}
          className="city-suggestions"
          role="listbox"
        >
          {searching && (
            <span className="city-searching">
              Searching {kind === "address" ? "addresses" : "cities"}…
            </span>
          )}
          {suggestions.map((city, index) => (
            <button
              type="button"
              id={`${idPrefix}-option-${index}`}
              role="option"
              aria-selected={index === activeIndex}
              key={city.id || city.label}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(city)}
            >
              {city.label}
            </button>
          ))}
          {!searching && message && (
            <span className="city-searching">{message}</span>
          )}
          {suggestions.some(
            (suggestion) => suggestion.provider === "mapbox",
          ) && <span className="city-provider">Suggestions by Mapbox</span>}
        </div>
      )}
    </div>
  )
}

function PersonalOffersEmail({ initialEmail }: { initialEmail?: string | null }) {
  const [enabled, setEnabled] = useState(Boolean(initialEmail))
  return <>
    <label className="check">
      <input type="checkbox" name="usePersonalEmail" checked={enabled} onChange={event => setEnabled(event.target.checked)} />
      <span>Send offers and RSVP confirmations to my personal email instead of my work email.</span>
    </label>
    {enabled && <Field label="Personal email for offers" name="offersEmail" type="email" defaultValue={initialEmail || ''} required maxLength={254} />}
    <p className="field-note">Your school email is still used for sign-in and educator verification.</p>
  </>
}

function ProfileCity({ initialCity }: { initialCity: string }) {
  const [city, setCity] = useState(normalizeUsCity(initialCity) || initialCity)
  return <CityAutocomplete value={city} onChange={setCity} idPrefix="profile-city" />
}

function Register({ refresh }: { refresh: RefreshSession }) {
  const location = useLocation()
  const returnTo = requestedMemberDestination(location.search) || '/vip-card'
  const [city, setCity] = useState(""),
    [error, setError] = useState(""),
    [existingAccount, setExistingAccount] = useState(false),
    [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    setBusy(true)

    setError("")
    setExistingAccount(false)

    const data = new FormData(event.currentTarget)

    try {
      const result = await post<{ verificationUrl?: string }>(
        "/auth/register",

        {
          firstName: data.get("firstName"),

          lastName: data.get("lastName"),

          workEmail: data.get("workEmail"),

          schoolEmail: data.get("workEmail"),
          returnTo,
          offersEmail: data.get('usePersonalEmail') === 'on' ? data.get('offersEmail') : null,

          role: data.get("role"),

          roleAttestation: data.get("roleAttestation") === "on",

          mobile: data.get("mobile") || undefined,

          city,

          password: data.get("password"),

          smsConsent: false,
        },
      )

      await refresh()

      const verifyParams = new URLSearchParams({ returnTo })
      if (result.verificationUrl) verifyParams.set('devVerificationUrl', result.verificationUrl)
      window.location.assign(`/verify?${verifyParams}`)
    } catch (e) {
      setError((e as Error).message)
      setExistingAccount(e instanceof ApiError && e.status === 409)
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthFrame
      title="Welcome, Educators"
      intro="Create your free TeachersVIP account to access exclusive local deals, perks, and giveaways from businesses that support educators!"
    >
      <form className="form-grid" onSubmit={submit}>
        <div className="two">
          <Field label="First name" name="firstName" required minLength={2} />
          <Field label="Last name" name="lastName" required minLength={2} />
        </div>
        <Field
          label="School / educator email address"
          name="workEmail"
          type="email"
          required
        />
        <p className="notice">
          We’ll email a verification link. Approved work email domains are verified automatically; personal or unrecognized domains need educator review. {returnTo.startsWith('/deals/') ? 'After approval, you’ll return to the offer you selected.' : 'After approval, you’ll go to your digital card.'}
        </p>
        <PersonalOffersEmail />
        <label className="field">
          <span>Your role</span>
          <select name="role" required defaultValue="">
            <option value="" disabled>
              Select your role
            </option>
            <option value="K-12 educator">K-12 educator</option>
            <option value="College professor">College professor</option>
          </select>
        </label>
        <label className="check">
          <input name="roleAttestation" type="checkbox" required />
          <span>
            I confirm that I currently work in the educator role selected above.
          </span>
        </label>
        <Field label="Mobile number (optional)" name="mobile" type="tel" />
        <CityAutocomplete value={city} onChange={setCity} />
        <Field
          label="Create password"
          name="password"
          type="password"
          required
          minLength={8}
        />
        {error && <Notice kind="error">{error}</Notice>}
        {existingAccount && <Link className="back-link" to={`/sign-in?returnTo=${encodeURIComponent(returnTo)}`}>Sign in to continue with this {returnTo.startsWith('/deals/') ? 'offer' : 'account'}</Link>}
        <Button type="submit" disabled={busy}>
          {busy ? "Creating account…" : "Join Free"}
        </Button>
      </form>
      <p className="switch">
        Already have an account? <Link to={`/sign-in?returnTo=${encodeURIComponent(returnTo)}`}>Sign In</Link>
      </p>
    </AuthFrame>
  )
}

function AdminRegister({ refresh }: { refresh: RefreshSession }) {
  const [available, setAvailable] = useState<boolean | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false)

  useEffect(() => {
    api<{ available: boolean }>("/auth/admin-registration-status")

      .then((result) => setAvailable(result.available))

      .catch(() => setAvailable(false))
  }, [])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    setBusy(true)

    setError("")

    const data = new FormData(event.currentTarget)

    try {
      await post("/auth/admin-register", {
        pin: data.get("pin"),

        firstName: data.get("firstName"),

        lastName: data.get("lastName"),

        email: data.get("email"),

        password: data.get("password"),

        city: data.get("city"),
      })

      await refresh()

      window.location.assign("/admin")
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (available === null)
    return (
      <AuthFrame
        title="Admin Setup"
        intro="Checking whether the one-time administrator registration is available…"
      >
        <div className="verification-progress">
          <span className="skeleton line" />
          <span className="skeleton line" />
        </div>
      </AuthFrame>
    )

  if (!available) return <Navigate to="/create-account" replace />

  return (
    <AuthFrame
      title="Set Up Superadmin"
      intro="Create the one administrator account that will manage businesses and deals."
    >
      <form className="form-grid" onSubmit={submit}>
        <div className="two">
          <Field label="First name" name="firstName" required minLength={2} />
          <Field label="Last name" name="lastName" required minLength={2} />
        </div>
        <Field label="Admin email" name="email" type="email" required />
        <ProfileCity initialCity="" />
        <Field
          label="Account password"
          name="password"
          type="password"
          required
          minLength={12}
        />
        <Field
          label="Setup PIN"
          name="pin"
          type="password"
          required
          minLength={4}
          inputMode="numeric"
        />
        <p className="field-note">
          Use the current password if this email already has a TeachersVIP
          account. This setup page disappears after the first successful
          registration.
        </p>
        {error && <Notice kind="error">{error}</Notice>}
        <Button type="submit" disabled={busy}>
          {busy ? "Creating superadmin…" : "Create Superadmin Account"}
        </Button>
      </form>
      <p className="switch">
        <Link to="/sign-in">Back to Sign In</Link>
      </p>
    </AuthFrame>
  )
}

function memberReturnDestination(path: string | null | undefined) {
  return path && (path === '/vip-card' || /^\/deals\/[a-z0-9][a-z0-9-]*$/i.test(path) || /^\/rsvp\/[a-f0-9-]{36}$/i.test(path)) ? path : null
}

function requestedMemberDestination(search: string) {
  return memberReturnDestination(new URLSearchParams(search).get('returnTo'))
}

function SignIn({ refresh }: { refresh: RefreshSession }) {
  const returnTo = requestedMemberDestination(useLocation().search)
  const viewingOffer = returnTo?.startsWith("/deals/")
  const navigate = useNavigate(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [featuredOffer, setFeaturedOffer] = useState<PublicOfferPreview>()

  useEffect(() => {
    if (returnTo) return
    const controller = new AbortController()
    void api<FeaturedOffers>(FEATURED_OFFERS_PATH, { signal: controller.signal })
      .then(result => {
        if (!controller.signal.aborted) setFeaturedOffer(result.publicOffers[0])
      })
      .catch(() => { /* The sign-in form remains available when offers cannot be loaded. */ })
    return () => controller.abort()
  }, [returnTo])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    setBusy(true)

    const data = new FormData(event.currentTarget)

    try {
      await post("/auth/sign-in", {
        email: data.get("email"),

        password: data.get("password"),
      })

      const nextUser = await refresh()

      const destination = nextUser?.is_demo
        ? (viewingOffer && returnTo ? returnTo : "/deals")
        : nextUser?.verified || nextUser?.is_superadmin
          ? (returnTo || pendingOfferDestination())
          : `/verify?returnTo=${encodeURIComponent(returnTo || '/vip-card')}`
      navigate(destination, { replace: Boolean(returnTo) })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthFrame
      title={viewingOffer ? "Sign in to view this offer" : "Welcome Back"}
      intro={viewingOffer ? "You’ll return to this offer after signing in." : "Sign in to your TeachersVIP account."}
      featuredOffer={returnTo ? undefined : featuredOffer}
    >
      <form className="form-grid" onSubmit={submit}>
        <Field label="Email address" name="email" type="email" required />
        <Field label="Password" name="password" type="password" required />
        <Link className="dev-link" to="/forgot-password">
          Forgot your password?
        </Link>
        {error && <Notice kind="error">{error}</Notice>}
        <Button type="submit" disabled={busy}>
          {busy ? "Signing in…" : "Sign In"}
        </Button>
      </form>
      <p className="switch">
        New to TeachersVIP? <Link to={`/create-account?returnTo=${encodeURIComponent(returnTo || '/vip-card')}`}>Create Account</Link>
      </p>
      {viewingOffer && <Link className="back-link" to="/deals">Back to offers</Link>}
    </AuthFrame>
  )
}

function ForgotPassword() {
  const [email, setEmail] = useState(""),
    [message, setMessage] = useState(""),
    [resetUrl, setResetUrl] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    setBusy(true)

    setError("")

    try {
      const result = await post<{ resetUrl?: string }>(
        "/auth/forgot-password",

        { email },
      )

      setMessage(
        "If an account exists for that email, a reset link has been sent.",
      )

      setResetUrl(result.resetUrl || "")
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthFrame
      title="Reset Password"
      intro="Enter your account email and we’ll send a secure password reset link."
    >
      <form className="form-grid" onSubmit={submit}>
        <label className="field">
          <span>Email address</span>
          <input
            name="email"
            type="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        {message && <Notice kind="success">{message}</Notice>}
        {error && <Notice kind="error">{error}</Notice>}
        <Button type="submit" disabled={busy}>
          {busy ? "Sending…" : "Send Reset Link"}
        </Button>
        {resetUrl && (
          <a className="dev-link" href={resetUrl}>
            Open development reset link
          </a>
        )}
      </form>
      <p className="switch">
        <Link to="/sign-in">Back to Sign In</Link>
      </p>
    </AuthFrame>
  )
}

function ResetPassword() {
  const [params] = useSearchParams(),
    navigate = useNavigate(),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    setBusy(true)

    setError("")

    const d = new FormData(event.currentTarget)

    try {
      await post("/auth/reset-password", {
        token: params.get("token"),

        password: d.get("password"),
      })

      navigate("/sign-in")
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthFrame
      title="Choose a New Password"
      intro="Your new password must be at least 8 characters."
    >
      <form className="form-grid" onSubmit={submit}>
        <Field
          label="New password"
          name="password"
          type="password"
          required
          minLength={8}
        />
        {error && <Notice kind="error">{error}</Notice>}
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save New Password"}
        </Button>
      </form>
      <p className="switch">
        <Link to="/sign-in">Back to Sign In</Link>
      </p>
    </AuthFrame>
  )
}

function Verify({
  user,

  refresh,
  onSignOut,
}: {
  user: SessionUser

  refresh: RefreshSession
  onSignOut: () => Promise<void>
}) {
  const [params] = useSearchParams(),
    navigate = useNavigate(),
    returnTo = memberReturnDestination(params.get("returnTo")) || "/vip-card",
    [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [devUrl, setDevUrl] = useState(params.get("devVerificationUrl") || ""),
    [signingOut, setSigningOut] = useState(false),
    [checkingStatus, setCheckingStatus] = useState(false)

  const checkingStatusRef = useRef(false)

  const checkStatus = useCallback(async (showPendingMessage = false) => {
    if (checkingStatusRef.current) return
    checkingStatusRef.current = true
    setCheckingStatus(true)
    try {
      const nextUser = await refresh()
      if (nextUser?.verified) {
        setMessage("Your educator eligibility is approved. Taking you to the next step…")
        navigate(returnTo, { replace: true })
      } else if (showPendingMessage && nextUser) {
        setMessage("Your verification is still under review. We’ll move you into TeachersVIP automatically as soon as it’s approved.")
      } else if (showPendingMessage) {
        setError("We couldn’t check your status. Please try again.")
      }
    } finally {
      checkingStatusRef.current = false
      setCheckingStatus(false)
    }
  }, [navigate, refresh, returnTo])

  useEffect(() => {
    if (user.verification_status !== "manual_review") return
    let active = true
    const refreshWhenVisible = () => {
      if (active && document.visibilityState === "visible") void checkStatus()
    }
    refreshWhenVisible()
    const timer = window.setInterval(refreshWhenVisible, 10_000)
    document.addEventListener("visibilitychange", refreshWhenVisible)
    return () => {
      active = false
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", refreshWhenVisible)
    }
  }, [checkStatus, user.verification_status])

  useEffect(() => {
    const token = params.get("token")

    if (!token) return

    post<{ status: "verified" | "manual_review" }>("/verification/confirm", {
      token,
    })

      .then(async (result) => {
        const nextUser = await refresh()

        if (result.status === "verified" && nextUser?.verified) {
          navigate(returnTo, { replace: true })
        } else {
          setMessage(
            `Your email is verified. Educator approval is pending. We’ll take you to ${returnTo.startsWith('/deals/') ? 'your selected offer' : returnTo === '/vip-card' ? 'your digital card' : 'your requested page'} when it’s approved.`,
          )
          navigate(`/verify?returnTo=${encodeURIComponent(returnTo)}`, { replace: true })
        }
      })

      .catch((e) => setError(e.message))
  }, [params, navigate, refresh, returnTo])

  const send = async (event: FormEvent) => {
    event.preventDefault()

    setError("")

    try {
      const result = await post<{ ok: boolean; verificationUrl?: string }>(
        "/verification/send",

        { returnTo },
      )

      setMessage(
        "A new verification link was sent to your email address.",
      )

      setDevUrl(result.verificationUrl || "")
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <Page title={user.verification_status === "manual_review" ? "Educator Verification Pending" : "Verify Your Email Address"} narrow>
      <div className="verify-panel">
        <button className="action action-soft" disabled={signingOut} onClick={async () => {
          setError("")
          setSigningOut(true)
          try { await onSignOut() } catch {
            setError("Could not sign out. Please check your connection and try again.")
            setSigningOut(false)
          }
        }}>
          {signingOut ? "Signing out…" : "Sign out and return to home"}
        </button>
        <div className="shield large">✓</div>
        <p>
          {user.verification_status === "manual_review" ? (
            <>
              Your email ownership is confirmed for{" "}
              <strong>{user.work_email || user.personal_email}</strong>. Your
              educator eligibility is in manual review. We’ll take you to {returnTo.startsWith('/deals/') ? 'your selected offer' : returnTo === '/vip-card' ? 'your digital educator card' : 'your requested page'} as soon as it’s approved. Until then, event RSVPs and educator offers are locked.
            </>
          ) : user.verification_status === "rejected" ? (
            <>
              We could not approve educator eligibility for{" "}
              <strong>{user.work_email || user.personal_email}</strong> based on
              the current evidence. Contact support if your role or institution
              details have changed.
            </>
          ) : (
            <>
              We sent a verification link to{" "}
              <strong>{user.work_email || user.personal_email}</strong>. Open it
              to confirm ownership. We also check your educator eligibility;
              confirming an email alone does not unlock membership. Shared,
              personal, and unknown domains require manual review.
            </>
          )}
        </p>
        {message && <Notice kind="success">{message}</Notice>}
        {error && <Notice kind="error">{error}</Notice>}
        {user.verification_status !== "rejected" && user.verification_status !== "manual_review" && (
          <form className="form-grid" onSubmit={send}>
            <Button type="submit">Resend Verification Link</Button>
            {devUrl && (
              <a className="dev-link" href={devUrl}>
                Open verification link
              </a>
            )}
          </form>
        )}
        {user.verification_status === "manual_review" && <div className="form-grid">
          <Button disabled={checkingStatus} onClick={() => {
            setError("")
            void checkStatus(true)
          }}>{checkingStatus ? "Checking status…" : "Check verification status"}</Button>
          <small role="status">This page checks for approval automatically. You can leave it open; it will continue to the next step when educator access is ready.</small>
        </div>}
        <small>
          Your email address is used to confirm ownership. Only K-12 educators
          and college professors are eligible for educator benefits.
        </small>
      </div>
    </Page>
  )
}

function VerifiedWaitlist() {
  const [rulesOpen, setRulesOpen] = useState(false)
  const rulesDialog = useRef<HTMLDialogElement>(null)
  const instagramUrl = import.meta.env.VITE_INSTAGRAM_URL || "https://www.instagram.com/teacherss_vip/"
  const rulesUrl = import.meta.env.VITE_GIVEAWAY_RULES_URL

  useEffect(() => {
    if (rulesOpen) rulesDialog.current?.showModal()
  }, [rulesOpen])

  return (
    <div className="waitlist-page">
      <header className="waitlist-header">
        <Link className="waitlist-wordmark" to="/youre-on-the-list" aria-label="TeachersVIP">
          <span>Teachers</span><span className="waitlist-vip"><Crown weight="fill" aria-hidden="true" />VIP</span>
        </Link>
      </header>
      <main className="waitlist-content">
        <div className="waitlist-celebration" aria-hidden="true">
          <span className="waitlist-ray ray-one" /><span className="waitlist-ray ray-two" />
          <span className="waitlist-ray ray-three" /><span className="waitlist-ray ray-four" />
          <span className="waitlist-ray ray-five" /><span className="waitlist-ray ray-six" />
          <span className="waitlist-spark spark-one" /><span className="waitlist-spark spark-two" />
          <div className="waitlist-success-icon"><Check weight="bold" /></div>
        </div>
        <h1>You’re on the list!</h1>
        <p className="waitlist-intro">
          Your educator account is verified.<br />
          You’ll be among the first to hear when local business partners go live.
        </p>
        <section className="waitlist-giveaway" aria-labelledby="giveaway-heading">
          <div className="waitlist-gift-art" aria-hidden="true">
            <span className="waitlist-gift-card"><span className="gift-ribbon-horizontal" /><span className="gift-ribbon-vertical" /><span className="gift-bow" /></span>
            <span className="gift-glint glint-one" /><span className="gift-glint glint-two" /><span className="gift-glint glint-three" />
          </div>
          <h2 id="giveaway-heading">You’re also entered<br className="waitlist-giveaway-break" /> to win a $50 gift card.</h2>
        </section>
        <p className="waitlist-email-note">
          Keep an eye on your email for partner announcements and giveaway details.
        </p>
        <Link className="action action-gold" to={pendingOfferDestination()}>
          Explore offers and RSVP
        </Link>
        <a className="waitlist-instagram" href={instagramUrl} target="_blank" rel="noopener noreferrer">
          <InstagramLogo weight="regular" aria-hidden="true" />
          <span>Follow TeachersVIP on Instagram</span>
        </a>
        {rulesUrl ? (
          <a className="waitlist-rules" href={rulesUrl} target="_blank" rel="noopener noreferrer">Giveaway rules</a>
        ) : (
          <button className="waitlist-rules" onClick={() => setRulesOpen(true)}>Giveaway rules</button>
        )}
      </main>
      {rulesOpen && (
        <div className="waitlist-dialog-backdrop" onClick={() => setRulesOpen(false)}>
          <dialog ref={rulesDialog} className="waitlist-dialog" aria-labelledby="waitlist-rules-title" onCancel={() => setRulesOpen(false)} onClose={() => setRulesOpen(false)} onClick={(event) => event.stopPropagation()}>
            <h2 id="waitlist-rules-title">Giveaway rules</h2>
            <p>Valid educator verification is required to enter the $50 gift card giveaway.</p>
            <button className="action action-navy" onClick={() => setRulesOpen(false)}>Got it</button>
          </dialog>
        </div>
      )}
    </div>
  )
}

function PublicVerify() {
  const [params] = useSearchParams(),
    [error, setError] = useState(""),
    returnTo = memberReturnDestination(params.get("returnTo")) || "/vip-card"

  const token = params.get("token")

  useEffect(() => {
    if (!token) {
      setError("This verification link is incomplete.")

      return
    }

    post<{ status: "verified" | "manual_review" }>("/verification/confirm", {
      token,
    })

      .then((result) => {
        const nextPath = result.status === "verified"
          ? returnTo
          : `/verify?returnTo=${encodeURIComponent(returnTo)}`
        window.location.replace(nextPath)
      })

      .catch((e) => setError(e.message))
  }, [token, returnTo])

  return (
    <AuthFrame
      title="Verifying Your Email"
      intro="We’re confirming your educator email and preparing your TeachersVIP account."
    >
      {error ? (
        <>
          <Notice kind="error">{error}</Notice>
          <Link className="action action-gold" to={`/sign-in?returnTo=${encodeURIComponent(returnTo)}`}>
            Go to Sign In
          </Link>
        </>
      ) : (
        <div className="verification-progress">
          <span className="skeleton line" />
          <span className="skeleton line" />
          <small>You’ll be taken to your confirmation automatically.</small>
        </div>
      )}
    </AuthFrame>
  )
}

function Shell({
  user,

  onSignOut,

  children,
}: {
  user: SessionUser

  onSignOut: () => Promise<void>

  children: ReactNode
}) {
  const location = useLocation(),
    links = [
      { to: "/deals", label: "Discover", Icon: Compass },

      { to: "/saved", label: "Saved", Icon: BookmarkSimple },

      { to: "/vip-card", label: "VIP Card", Icon: IdentificationCard },

      { to: "/profile", label: "Profile", Icon: UserCircle },
    ]

  return (
    <div className="app-shell">
      <aside className="desktop-nav">
        <Logo light />
        <nav>
          {links.map(({ to, label, Icon }) => (
            <NavLink key={to} to={to} className={({ isActive }) => isActive || (to === "/deals" && location.pathname === "/catering") ? "active" : ""}>
              <Icon size={20} weight="duotone" />
              {label}
            </NavLink>
          ))}
          {user.is_superadmin && (
            <NavLink to="/admin">
              <ShieldCheck size={20} weight="duotone" />
              Admin
            </NavLink>
          )}
        </nav>
        <div className="nav-user">
          <span>
            {user.first_name} {user.last_name}
          </span>
          <small>
            {user.is_superadmin
              ? "Superadmin"
              : user.is_demo ? "Demo preview" : user.verified
                ? "Verified Educator"
                : "Verification pending"}
          </small>
          <button onClick={onSignOut}>Sign out</button>
        </div>
      </aside>
      <div className="app-main">
        <header className="topbar">
          <Logo />
          <span className={`status ${user.verified ? "verified" : ""}`}>
            <ShieldCheck size={14} weight="fill" />
            {user.is_superadmin
              ? "Superadmin"
              : user.is_demo ? "Demo preview" : user.verified
                ? "Verified Educator"
                : "Verification pending"}
          </span>
        </header>
        {user.is_demo && <div className="notice" role="status"><strong>Demo preview</strong><p>Explore TeachersVIP in read-only mode. RSVPs, offer redemption and educator membership benefits require a verified educator account.</p></div>}
        {children}
        <SiteFooter />
        <nav className="mobile-nav" aria-label="Primary navigation">
          {links.map(({ to, label, Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={`${location.pathname.startsWith(to) || (to === "/deals" && location.pathname === "/catering") ? "active" : ""} ${
                to === "/vip-card" ? "vip-nav" : ""
              }`}
            >
              <span className="nav-icon">
                <Icon
                  size={23}
                  weight={location.pathname.startsWith(to) || (to === "/deals" && location.pathname === "/catering") ? "fill" : "regular"}
                />
              </span>
              <span>{label}</span>
            </NavLink>
          ))}
          {user.is_superadmin && (
            <NavLink
              to="/admin"
              className={location.pathname.startsWith("/admin") ? "active" : ""}
            >
              <span className="nav-icon">
                <ShieldCheck size={23} />
              </span>
              <span>Admin</span>
            </NavLink>
          )}
        </nav>
      </div>
    </div>
  )
}

function Page({
  title,

  children,

  narrow = false,

  action,
}: {
  title: string

  children: ReactNode

  narrow?: boolean

  action?: ReactNode
}) {
  return (
    <main className={`page ${narrow ? "page-narrow" : ""}`}>
      <div className="page-heading">
        <div>
          <span>TeachersVIP</span>
          <h1>{title}</h1>
        </div>
        {action}
      </div>
      {children}
    </main>
  )
}

function DealCard({
  deal,

  onSave,
  readOnly = false,

  onReview,
}: {
  deal: DiscoverDeal

  onSave?: () => void
  readOnly?: boolean

  onReview?: () => void
}) {
  const isOpen = useOpeningStatus(deal)
  const markets = useDiscoverCities()
  const preview = !onReview
  const showInterestLabel =
    isInterestCta(deal.cta_type) &&
    !(deal.cta_type === "rsvp" && /\brsvp\b/i.test(deal.title))

  return (
    <article className={`deal-card ${deal.used ? "deal-card-used" : ""}`}>
      <Link to={`/deals/${deal.id}`}>
        <div className="deal-image">
          <img
            src={
              deal.giveaway
                ? "/giveaway.jpeg"
                : LOCAL_IMAGES[deal.business_id] || deal.image_url
            }
            alt=""
          />
          <span className="channel">
            {deal.coming_soon ? "Coming Soon" : deal.giveaway
              ? "Win"
              : deal.channel === "online"
                ? "Online"
                : "In Person"}
          </span>
          {deal.used ? (
            <span className="used-card-badge">Activated</span>
          ) : (
            deal.sponsored && <span className="sponsored">Sponsored</span>
          )}
        </div>
        <div className="deal-copy">
          <small>
            {deal.used
              ? "Activated offer"
              : deal.giveaway
                ? "Win"
                : deal.category}
          </small>
          <h2>{deal.business_name}</h2>
          <strong>
            {deal.giveaway ? "Enter to Win a Classroom Toolkit" : deal.title}
          </strong>
          {showInterestLabel && (
            <span className="interest-card-cta">
              {OFFER_CTA_LABELS[deal.cta_type!]}
            </span>
          )}
          <RsvpCountBadge count={deal.confirmed_rsvp_count} />
          {!preview && <p>
            {deal.used
              ? "Previously activated. Check the offer limits before using it again."
              : deal.giveaway
                ? "Enter for chances to win free meals, experiences, gift cards, and more."
                : deal.description}
          </p>}
          <div className="deal-meta">
            {deal.channel === "in_person" ? (
              <>
                <span>
                  <MapPin size={15} weight="fill" />
                  {deal.distance || deal.address || markets.find(market => market.id === deal.market_id)?.label || "Local offer"}
                </span>
                {(deal.hours || deal.opening_hours) && (
                  <span className={isOpen === false ? "closed" : "open"}>
                    <Clock size={15} weight="fill" />
                    {deal.opening_hours
                      ? isOpen
                        ? "Open now"
                        : "Closed now"
                      : deal.hours}
                  </span>
                )}
              </>
            ) : (
              <span>
                <Compass size={15} weight="fill" />
                {deal.giveaway ? "Enter to win" : "Redeem online"}
              </span>
            )}
          </div>
        </div>
        {preview && <span className="deal-preview-action">See more <ArrowRight size={14} aria-hidden="true" /></span>}
      </Link>
      {onReview && <button className="deal-review-link" onClick={onReview}>
        <Star size={14} /> Reviews & feedback
      </button>}
      {onSave && <button
        className={`save ${deal.saved ? "saved" : ""}`}
        aria-label={deal.saved ? "Remove saved deal" : "Save deal"}
        disabled={readOnly}
        title={readOnly ? 'Saving offers is unavailable in demo preview' : undefined}
        onClick={onSave}
      >
        <Heart size={20} weight={deal.saved ? "fill" : "regular"} />
      </button>}
    </article>
  )
}

const DISCOVER_MARKET_STORAGE_KEY = "teachersvip-discover-market"

function Discover({ user }: { user: SessionUser | null }) {
  const storageKey = user ? DISCOVER_MARKET_STORAGE_KEY : `${DISCOVER_MARKET_STORAGE_KEY}-preview`
  const markets = useDiscoverCities()
  const [selection, setSelection] = useState(() => {
    try {
      return localStorage.getItem(storageKey) ?? (user ? DEFAULT_DISCOVER_MARKET.id : "")
    } catch {
      return user ? DEFAULT_DISCOVER_MARKET.id : ""
    }
  })
  const market = markets.find(item => item.id === selection) ?? null

  const chooseMarket = (id: string) => {
    setSelection(id)
    try {
      localStorage.setItem(storageKey, id)
    } catch {
      // Browsing still works when storage is unavailable.
    }
  }

  return (
    <Page title="Discover Deals">
      <section className="hero">
        <div className="hero-copy">
          <h2>
            Support local.
            <br />
            Save more.
          </h2>
          <p>{user ? "Browse in-person and online offers made for educators." : "Browse educator offers and sign in to see the details."}</p>
        </div>
      </section>
      <label className="discover-market-picker">
        <MapPin size={20} aria-hidden="true" />
        <span aria-hidden="true">Exploring <strong>{market?.label ?? "All locations"}</strong></span>
        <CaretDown size={16} aria-hidden="true" />
        <select
          aria-label="Discover market"
          value={market?.id ?? ""}
          onChange={(event) => chooseMarket(event.target.value)}
        >
          <option value="">All locations</option>
          {markets.map(({ id, label }) => (
            <option key={id} value={id}>{label}</option>
          ))}
        </select>
      </label>
      <MarketDeals key={market?.id ?? "all"} market={market} user={user} />
    </Page>
  )
}

function MarketDeals({ market, user }: { market: DiscoverMarket | null; user: SessionUser | null }) {
  const navigate = useNavigate()

  const [deals, setDeals] = useState<DiscoverDeal[]>([]),
    [publicOffers, setPublicOffers] = useState<(PublicOfferPreview | PublicOffer)[]>([]),
    [q, setQ] = useState(""),
    [category, setCategory] = useState("All"),
    [loadError, setLoadError] = useState(""),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true)

  useEffect(() => {
    const controller = new AbortController()
    const endpoint = market ? `/deals?market=${encodeURIComponent(market.id)}` : "/deals"
    void api<{ deals: DiscoverDeal[]; publicOffers: (PublicOfferPreview | PublicOffer)[] }>(endpoint, { signal: controller.signal })
      .then((r) => {
        if (controller.signal.aborted) return
        setDeals(r.deals)
        setPublicOffers(r.publicOffers)
        if (!user) return
        for (const deal of r.deals) {
          void post("/analytics/events", {
            eventType: "business_listing_view",
            businessId: deal.business_id,
            dealId: deal.id,
            idempotencyKey: `view-${deal.id}-${new Date().toISOString().slice(0, 10)}`,
          }).catch(() => {})
        }
      })
      .catch((e) => { if (!controller.signal.aborted) setLoadError(e.message) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [market, user])

  const search = q.toLowerCase()
  const shownPublicOffers = publicOffers.filter((offer) =>
    (category === "All" || offer.category === category) &&
    `${offer.title} ${offer.businessName} ${offer.location}`.toLowerCase().includes(search)
  )
  const categories = [
      "All",

      "Food & Drink",

      TRAVEL_AND_HOTELS,

      "Catering",

      "Shopping",

      "Services",

      "Sports & Events",

      "Online",

      "Win",
    ],
    shown = deals.filter((d) =>
      (category === "All" || discoverCategory(d) === category) &&
      `${d.title} ${d.business_name}`.toLowerCase().includes(search)
    ),
    orderedDeals = [...shown].sort((a, b) => {
      const aOrder = a.business_display_order ?? Number.MAX_SAFE_INTEGER
      const bOrder = b.business_display_order ?? Number.MAX_SAFE_INTEGER
      return aOrder - bOrder || discoverRank(a) - discoverRank(b)
    }),
    activeDeals = orderedDeals.filter((d) => !d.used && !d.coming_soon),
    activatedDeals = orderedDeals.filter((d) => d.used && !d.coming_soon),
    upcomingDeals = orderedDeals.filter((d) => d.coming_soon)

  const loaded = !loading && !loadError
  const upcomingPartners = upcomingPartnersFor(category, q)
  const upcomingCount = upcomingDeals.length + upcomingPartners.length
  const comingSoon = loaded && !deals.length && !publicOffers.length && market !== null && market.id !== DEFAULT_DISCOVER_MARKET.id
  const marketLabel = market ? ` in ${market.name}` : ""
  const availableCount = activeDeals.length + shownPublicOffers.length
  const hasDeals = deals.length > 0 || publicOffers.length > 0

  const toggle = async (deal: DiscoverDeal) => {
    try {
      deal.saved
        ? await del(`/deals/${deal.id}/save`)
        : await post(`/deals/${deal.id}/save`)

      setDeals((v) =>
        v.map((d) => (d.id === deal.id ? { ...d, saved: !d.saved } : d)),
      )
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <>
      <div className="discovery-tools">
        <label className="search-wrap">
          <MagnifyingGlass size={20} />
          <input
            aria-label="Search deals"
            placeholder="Search businesses or offers"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <div className="chips">
          {categories.filter((c) => user || c !== "Catering").map((c) => c === "Catering" ? (
            <Link className="catering-category-link" key={c} to={market ? `/catering?market=${encodeURIComponent(market.id)}` : "/catering"}>Catering <ArrowRight size={14} aria-hidden="true" /></Link>
          ) : (
            <button
              className={category === c ? "active" : ""}
              aria-pressed={category === c}
              key={c}
              onClick={() => setCategory(c)}
            >
              {c}
            </button>
          ))}
        </div>
      </div>
      {(loadError || error) && <Notice kind="error">{loadError || error}</Notice>}
      {loading ? (
        <DealSkeletons />
      ) : (
        <>
          {availableCount > 0 && (
            <section className="deal-section" aria-labelledby="available-deals">
              <div className="section-heading">
                <h2 id="available-deals">Available Deals{marketLabel}</h2>
                <span>{availableCount}</span>
              </div>
              <section className="deal-grid">
                {shownPublicOffers.filter(offer => offer.featured).map(offer => (
                  <PublicOfferCard key={offer.id} offer={offer} preview={!user} />
                ))}
                {shownPublicOffers.filter(offer => !offer.featured && offer.id === "holland-america-line").map(offer => (
                  <PublicOfferCard key={offer.id} offer={offer} preview={!user} />
                ))}
                {activeDeals.map((d) => (
                  <DealCard
                    key={d.id}
                    deal={d}
                    onSave={user ? () => void toggle(d) : undefined}
                    readOnly={user?.is_demo}
                    onReview={user ? () => navigate(`/deals/${d.id}#business-reviews`) : undefined}
                  />
                ))}
                {shownPublicOffers.filter(offer => !offer.featured && offer.id !== "holland-america-line").map(offer => (
                  <PublicOfferCard key={offer.id} offer={offer} preview={!user} />
                ))}
              </section>
            </section>
          )}
          {activatedDeals.length > 0 && (
            <section className="deal-section used-section">
              <div className="section-heading">
                <h2>Activated Offers</h2>
                <span>{activatedDeals.length}</span>
              </div>
              <section className="deal-grid">
                {activatedDeals.map((d) => (
                  <DealCard
                    key={d.id}
                    deal={d}
                    onSave={user ? () => void toggle(d) : undefined}
                    readOnly={user?.is_demo}
                    onReview={user ? () => navigate(`/deals/${d.id}#business-reviews`) : undefined}
                  />
                ))}
              </section>
            </section>
          )}
        </>
      )}
      {upcomingCount > 0 && <section className="upcoming-partners" aria-labelledby="upcoming-heading">
        <div className="section-heading"><h2 id="upcoming-heading">Coming Soon</h2><span>{upcomingCount}</span></div>
        {upcomingDeals.length > 0 && <div className="deal-grid">
          {upcomingDeals.map(deal => <DealCard
            key={deal.id}
            deal={deal}
            onSave={user ? () => void toggle(deal) : undefined}
            readOnly={user?.is_demo}
            onReview={user ? () => navigate(`/deals/${deal.id}#business-reviews`) : undefined}
          />)}
        </div>}
        <UpcomingPartners partners={upcomingPartners} />
      </section>}
      {loaded && !comingSoon && !shown.length && !shownPublicOffers.length && !upcomingCount && (
        <Empty
          title={hasDeals ? "No matching deals" : `No deals available${marketLabel}`}
          text={hasDeals ? "Try a different search or category." : "Check back for new offers."}
        />
      )}
      {loaded && market && (comingSoon || (user && !user.is_demo)) && (
        <AnimatedSurface className="launch-panel">
          {comingSoon && <h2>Coming Soon in {market.name}</h2>}
          {!user || user.is_demo ? (
            <p>Local deals and events will appear here when available.</p>
          ) : (
            <CityAlert
              market={market}
              email={user.offers_email || user.work_email || user.personal_email}
              comingSoon={comingSoon}
            />
          )}
          {comingSoon && user && !user.is_demo && <SuggestBusiness market={market} />}
        </AnimatedSurface>
      )}
      {loaded && market && !comingSoon && user && !user.is_demo && <SuggestBusiness market={market} />}
    </>
  )
}

const CODE39: Record<string, string> = {
  "0": "nnnwwnwnn",

  "1": "wnnwnnnnw",

  "2": "nnwwnnnnw",

  "3": "wnwwnnnnn",

  "4": "nnnwwnnnw",

  "5": "wnnwwnnnn",

  "6": "nnwwwnnnn",

  "7": "nnnwnnwnw",

  "8": "wnnwnnwnn",

  "9": "nnwwnnwnn",

  A: "wnnnnwnnw",

  B: "nnwnnwnnw",

  C: "wnwnnwnnn",

  D: "nnnnwwnnw",

  E: "wnnnwwnnn",

  F: "nnwnwwnnn",

  G: "nnnnnwwnw",

  H: "wnnnnwwnn",

  I: "nnwnnwwnn",

  J: "nnnnwwwnn",

  K: "wnnnnnnww",

  L: "nnwnnnnww",

  M: "wnwnnnnwn",

  N: "nnnnwnnww",

  O: "wnnnwnnwn",

  P: "nnwnwnnwn",

  Q: "nnnnnnwww",

  R: "wnnnnnwwn",

  S: "nnwnnnwwn",

  T: "nnnnwnwwn",

  U: "wwnnnnnnw",

  V: "nwwnnnnnw",

  W: "wwwnnnnnn",

  X: "nwnnwnnnw",

  Y: "wwnnwnnnn",

  Z: "nwwnwnnnn",

  "-": "nwnnnnwnw",

  ".": "wwnnnnwnn",

  " ": "nwwnnnwnn",

  $: "nwnwnwnnn",

  "/": "nwnwnnnwn",

  "+": "nwnnnwnwn",

  "%": "nnnwnwnwn",

  "*": "nwnnwnwnn",
}

function BarcodeDisplay({ value }: { value: string }) {
  const encodedValue = value.toUpperCase()

  if (![...encodedValue].every((character) => CODE39[character]))
    return <strong>{value}</strong>

  const modules: { x: number; width: number; bar: boolean }[] = []

  let x = 10

  for (const character of `*${encodedValue}*`) {
    CODE39[character].split("").forEach((widthCode, index) => {
      const width = widthCode === "w" ? 5 : 2

      modules.push({ x, width, bar: index % 2 === 0 })

      x += width
    })

    x += 2
  }

  return (
    <div className="barcode-display" aria-label={`Barcode ${value}`}>
      <svg viewBox={`0 0 ${x + 8} 72`} role="img" preserveAspectRatio="none">
        <title>{`Barcode ${value}`}</title>
        <rect width={x + 8} height="72" fill="#fff" />
        {modules

          .filter((module) => module.bar)

          .map((module, index) => (
            <rect
              key={index}
              x={module.x}
              y="5"
              width={module.width}
              height="58"
              fill="#071426"
            />
          ))}
      </svg>
      <strong>{value}</strong>
    </div>
  )
}

function BusinessReviewForm({
  businessId,
  dealId,
}: {
  businessId: string
  dealId: string
}) {
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [sent, setSent] = useState(false),
    [error, setError] = useState("")

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    const form = new FormData(event.currentTarget)

    setBusy(true)

    setError("")

    try {
      await post(`/businesses/${businessId}/reviews`, {
        rating: Number(form.get("rating")),

        reviewText: form.get("reviewText"),

        dealId,
      })

      setSent(true)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (sent)
    return (
      <p className="review-submission-confirmation" role="status">
        Thanks — your feedback is awaiting moderation. It will not be presented
        as a completed purchase.
      </p>
    )

  if (!open)
    return (
      <button
        type="button"
        className="action action-soft review-trigger"
        onClick={() => setOpen(true)}
      >
        Leave business feedback
      </button>
    )

  return (
    <form className="business-review-form" onSubmit={submit}>
      <label className="field">
        <span>Your experience</span>
        <select name="rating" defaultValue="5" required>
          {[5, 4, 3, 2, 1].map((rating) => (
            <option key={rating} value={rating}>
              {rating} out of 5
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Feedback</span>
        <textarea
          name="reviewText"
          required
          minLength={10}
          maxLength={1500}
          placeholder="Share your experience with this participating business."
        />
      </label>
      <p>
        You must have activated this offer. Feedback is reviewed before it
        appears publicly and does not confirm a purchase.
      </p>
      {error && <Notice kind="error">{error}</Notice>}
      <div className="business-review-actions">
        <Button type="submit" disabled={busy}>
          {busy ? "Submitting feedback…" : "Submit for review"}
        </Button>
        <button
          className="action action-soft"
          type="button"
          onClick={() => setOpen(false)}
          disabled={busy}
        >
          Cancel
        </button>
      </div>
    </form>
  )
}

function BusinessReviews({
  businessId,
  businessName,
}: {
  businessId: string
  businessName: string
}) {
  const [reviews, setReviews] = useState<PublicBusinessReview[]>([]),
    [error, setError] = useState("")

  useEffect(() => {
    api<{ reviews: PublicBusinessReview[] }>(
      `/businesses/${encodeURIComponent(businessId)}/reviews`,
    )

      .then((result) => setReviews(result.reviews))

      .catch((e) => setError((e as Error).message))
  }, [businessId])

  return (
    <section
      className="business-reviews"
      id="business-reviews"
      aria-labelledby="business-reviews-title"
    >
      <div className="business-reviews-heading">
        <div>
          <span className="public-eyebrow">Educator feedback</span>
          <h2 id="business-reviews-title">Reviews for {businessName}</h2>
          <p>
            Feedback follows a successful offer activation. It is not proof of
            purchase.
          </p>
        </div>
        {reviews.length > 0 && (
          <span className="business-review-count">
            {reviews.length} approved{" "}
            {reviews.length === 1 ? "review" : "reviews"}
          </span>
        )}
      </div>
      {error ? (
        <Notice kind="error">{error}</Notice>
      ) : reviews.length ? (
        <div className="business-review-list">
          {reviews.map((review) => (
            <article className="business-review-card" key={review.id}>
              <div
                className="business-review-stars"
                aria-label={`${review.rating} out of 5 stars`}
              >
                {Array.from({ length: 5 }, (_, index) => (
                  <Star
                    key={index}
                    size={16}
                    weight={index < review.rating ? "fill" : "regular"}
                  />
                ))}
              </div>
              <p>{review.review_text}</p>
              <small>{new Date(review.created_at).toLocaleDateString()}</small>
              {review.comments?.map((comment) => (
                <p className="review-comment" key={comment.id}>
                  <strong>{comment.author}</strong> {comment.body}
                </p>
              ))}
              <ReviewTools reviewId={review.id} />
            </article>
          ))}
        </div>
      ) : (
        <p className="business-reviews-empty">
          No approved educator reviews yet. After activating this business’s
          offer, you can be the first to share feedback.
        </p>
      )}
    </section>
  )
}

function DealDetail({ user }: { user: SessionUser }) {
  const { id } = useParams(),
    [deal, setDeal] = useState<Deal | null>(null),
    [publicOffer, setPublicOffer] = useState<PublicOffer | null>(null),
    [locationId, setLocationId] = useState(""),
    [activation, setActivation] = useState<Activation | null>(null),
    [remaining, setRemaining] = useState(""),
    [copied, setCopied] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("")

  const locationRequest = useRef<AbortController | null>(null)
  const activationAttempt = useRef<{ locationId: string; key: string } | null>(null)
  const activationFeedback = useRef<HTMLElement | null>(null)
  const [locationProgress, setLocationProgress] = useState("")
  const [locationHelp, setLocationHelp] = useState(false)
  const [locating, setLocating] = useState(false)

  useEffect(() => {
    setDeal(null)
    setPublicOffer(null)
    setActivation(null)
    setError("")
    setBusy(false)
    setLocating(false)
    setLocationProgress("")
    setLocationHelp(false)
    activationAttempt.current = null
    return () => {
      locationRequest.current?.abort()
      locationRequest.current = null
    }
  }, [id])

  useEffect(() => {
    const cancelWhenHidden = () => {
      if (document.visibilityState === 'hidden') locationRequest.current?.abort()
    }
    const cancel = () => locationRequest.current?.abort()
    document.addEventListener('visibilitychange', cancelWhenHidden)
    window.addEventListener('pagehide', cancel)
    return () => {
      document.removeEventListener('visibilitychange', cancelWhenHidden)
      window.removeEventListener('pagehide', cancel)
    }
  }, [])

  const isOpen = useOpeningStatus(deal)

  useEffect(() => {
    if (!activation) return
    const frame = requestAnimationFrame(() => activationFeedback.current?.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }))
    return () => cancelAnimationFrame(frame)
  }, [activation?.id])

  useEffect(() => {
    const controller = new AbortController()
    api<{ deal: Deal } | { publicOffer: PublicOffer }>(`/deals/${encodeURIComponent(id!)}`, { signal: controller.signal })

      .then((result) => {
        if (controller.signal.aborted) return
        if ("publicOffer" in result) {
          setPublicOffer(result.publicOffer)
          return
        }
        setDeal(result.deal)

        setLocationId(result.deal.locations?.[0]?.id || "")

        void post("/analytics/events", {
          eventType: "deal_view",
          businessId: result.deal.business_id,
          dealId: result.deal.id,
        }).catch(() => {})
      })

      .catch((e) => { if (!controller.signal.aborted) setError(e.message) })
    return () => controller.abort()
  }, [id])

  useEffect(() => {
    if (deal && window.location.hash === "#business-reviews")
      requestAnimationFrame(() =>
        document
          .getElementById("business-reviews")
          ?.scrollIntoView({ behavior: "smooth", block: "start" }),
      )
  }, [deal])

  useEffect(() => {
    if (!activation?.expiresAt) return

    const tick = () => {
      const seconds = Math.max(
        0,

        Math.floor(
          (new Date(activation.expiresAt as string).getTime() - Date.now()) /
            1000,
        ),
      )

      setRemaining(
        `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`,
      )
    }

    tick()

    const timer = window.setInterval(tick, 1000)

    return () => window.clearInterval(timer)
  }, [activation?.expiresAt])

  if (publicOffer)
    return (
      <Page title={publicOffer.businessName} action={<Link className="back-link" to="/deals">Back to deals</Link>}>
        <PublicOfferDetails offer={publicOffer} />
      </Page>
    )

  if (error && !deal)
    return (
      <Page title="Deal">
        <Notice kind="error">{error}</Notice>
      </Page>
    )

  if (!deal)
    return (
      <Page title="Deal">
        <DetailSkeleton />
      </Page>
    )

  if (isInterestCta(deal.cta_type))
    return (
      <Page title={deal.business_name}>
        {deal.coming_soon && <Notice>Coming Soon</Notice>}
        <OfferInterestDetail deal={deal} user={user} />
      </Page>
    )

  if (deal.coming_soon) return <Page title={deal.business_name} action={<Link className="back-link" to="/deals">Back to deals</Link>}>
    <section className="deal-detail">
      <div className="deal-detail-media"><img src={deal.image_url} alt="" /></div>
      <div className="detail-copy"><span className="interest-card-cta">Coming Soon</span><h2>{deal.title}</h2><p>{deal.description}</p></div>
    </section>
  </Page>

  const locations = deal.locations?.length
    ? deal.locations
    : [
        {
          id: "default",

          address: deal.address || deal.business_name,

          latitude: deal.latitude,

          longitude: deal.longitude,
        },
      ]

  const selectedLocation =
    locations.find((location) => location.id === locationId) || locations[0]

  const directionsQuery =
    selectedLocation.latitude != null && selectedLocation.longitude != null
      ? `${selectedLocation.latitude},${selectedLocation.longitude}`
      : selectedLocation.address || deal.business_name

  const copyPayload = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value)

      setCopied(true)

      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setError(
        "The redemption value could not be copied. Press and hold it to copy manually.",
      )
    }
  }

  const activate = async () => {
    if (locationRequest.current) return
    if (!user?.verified) {
      setError("Verify your email address before activating this offer.")
      return
    }
    const controller = new AbortController()
    locationRequest.current = controller
    let verificationTimer: ReturnType<typeof setTimeout> | undefined
    setBusy(true)
    setError("")
    setLocationHelp(false)

    try {
      let position: GeolocationPosition | undefined
      if (deal.channel !== "online") {
        if (selectedLocation.id === "default" || selectedLocation.latitude == null || selectedLocation.longitude == null || !selectedLocation.radiusMeters) {
          throw new Error("This location is still being verified by TeachersVIP. Choose another participating location or try again later.")
        }
        setLocating(true)
        setLocationProgress("Finding your precise location… Keep this page open. This can take up to 30 seconds.")
        position = await acquireDealLocation({
          target: { latitude: selectedLocation.latitude, longitude: selectedLocation.longitude },
          radiusM: selectedLocation.radiusMeters,
          signal: controller.signal,
          onProgress: (reading) => setLocationProgress(
            reading.decision === "inside"
              ? "Location found. Verifying your offer…"
              : "Improving location accuracy (±" + Math.ceil(reading.accuracyM ?? 0) + " m)… Keep this page open near the business entrance.",
          ),
        })
      }
      if (controller.signal.aborted) return
      setLocating(false)
      setLocationProgress("Verifying your offer…")
      const attemptLocation = deal.channel === 'online' ? 'online' : selectedLocation.id
      if (!activationAttempt.current || activationAttempt.current.locationId !== attemptLocation) {
        activationAttempt.current = { locationId: attemptLocation, key: crypto.randomUUID() }
      }
      // Retain the key after an ambiguous network failure: retrying must not
      // consume a second use if the server committed the first request.
      verificationTimer = setTimeout(() => controller.abort(new DOMException('Verification timed out.', 'TimeoutError')), 15_000)
      const result = await api<Activation>("/deals/" + deal.id + "/activate", {
        method: "POST",
        signal: controller.signal,
        body: JSON.stringify({
          locationId: deal.channel === "online" ? undefined : selectedLocation.id,
          lat: position?.coords.latitude,
          lng: position?.coords.longitude,
          accuracy: position?.coords.accuracy,
          locationTimestamp: position ? new Date(position.timestamp).toISOString() : undefined,
          idempotencyKey: activationAttempt.current.key,
        }),
      })
      if (!controller.signal.aborted) {
        activationAttempt.current = null
        setActivation(result)
      }
    } catch (e) {
      if (e instanceof ApiError && e.status && e.status < 500 && e.details?.reason !== 'activation_in_progress') activationAttempt.current = null
      if (controller.signal.aborted && controller.signal.reason?.name === 'TimeoutError') {
        setError('Verification took too long. Tap Use Deal to retry safely; your previous request will not count twice.')
      }
      if (!controller.signal.aborted) {
        const message = e instanceof Error ? e.message : "Your offer could not be verified. Please try again."
        setError(locationDenialMessage(message, e instanceof ApiError ? e.details : undefined))
        setLocationHelp(e instanceof DealLocationError || (e instanceof ApiError && ["low_accuracy", "location_permission_required"].includes(String(e.details?.reason))))
      }
    } finally {
      clearTimeout(verificationTimer)
      if (locationRequest.current === controller) {
        locationRequest.current = null
        setBusy(false)
        setLocating(false)
        setLocationProgress("")
      }
    }
  }

  const redemptionValue =
    activation?.redemptionValue || activation?.barcodeValue

  return (
    <Page
      title={deal.business_name}
      action={
        <Link className="back-link" to="/deals">
          Back to deals
        </Link>
      }
    >
      {deal.channel === "in_person" && !activation && (
        <details className="location-requirement location-requirement-top">
          <summary>
            <MapPin size={20} weight="fill" />
            <span>
              <strong>You must be at the location to use this deal</strong>
              <small>Tap to see how location verification works</small>
            </span>
          </summary>
          <p>
            When you tap Use Deal, TeachersVIP checks that you are at the
            selected participating location before unlocking the offer.
          </p>
        </details>
      )}
      <section className="deal-detail">
        <div className="deal-detail-media">
          <img
            src={
              deal.giveaway
                ? "/giveaway.jpeg"
                : LOCAL_IMAGES[deal.business_id] || deal.image_url
            }
            alt={`${deal.business_name} storefront or logo`}
          />
        </div>
        <div className="detail-copy">
          <div className="tags">
            <span>
              {deal.giveaway
                ? "Win"
                : deal.channel === "online"
                  ? "Online"
                  : "In Person"}
            </span>
            <span>{deal.giveaway ? "Enter to win" : deal.category}</span>
          </div>
          <h2>
            {deal.giveaway ? "Enter to Win a Classroom Toolkit" : deal.title}
          </h2>
          <p>
            {deal.giveaway
              ? "Enter for chances to win free meals, experiences, gift cards, and more."
              : deal.business_description}
          </p>
          {deal.channel === "in_person" && locations.length > 0 && (
            <label className="field">
              <span>Choose participating location</span>
              <select
                value={locationId}
                disabled={busy || !!activation}
                onChange={(event) => {
                  setLocationId(event.target.value)
                  setError("")
                  setLocationHelp(false)
                }}
              >
                {locations.map((location) => (
                  <option value={location.id} key={location.id}>
                    {location.name ? `${location.name} · ` : ""}
                    {location.address}
                  </option>
                ))}
              </select>
            </label>
          )}
          {deal.channel === "in_person" && (
            <p className="business-address">
              {selectedLocation.address}
              {deal.distance ? ` · ${deal.distance}` : ""}
              {selectedLocation.radiusMeters
                ? ` · verified within ${selectedLocation.radiusMeters} m`
                : ""}
            </p>
          )}
          <div className="restriction">
            <b>Offer details and restrictions</b>
            <span>{deal.description}</span>
            <span>{deal.restrictions}</span>
            <span>
              <strong>Usage:</strong>{" "}
              {deal.usage_limit_period === "none"
                ? "Every visit"
                : deal.usage_limit_period === "day"
                  ? "Once daily"
                  : deal.usage_limit_period === "month"
                    ? "Once monthly"
                    : deal.usage_limit_period === "lifetime"
                      ? "One time only"
                      : "Once during the offer period"}
            </span>
            {deal.ends_at && (
              <span>
                <strong>Expires:</strong>{" "}
                {new Date(deal.ends_at).toLocaleDateString()}
              </span>
            )}
            {(deal.hours || deal.opening_hours) && (
              <span>
                <strong>Hours:</strong>{" "}
                {deal.opening_hours
                  ? isOpen
                    ? "Open now"
                    : "Closed now"
                  : deal.hours}
              </span>
            )}
          </div>
          {!activation && error && <Notice kind="error">{error}</Notice>}
          {!activation && locationHelp && (
            <details className="location-requirement" open>
              <summary>Location settings help</summary>
              <p>{LOCATION_PERMISSION_HELP}</p>
            </details>
          )}
          {!activation && locationProgress && (
            <div className="notice" role="status" aria-live="polite">
              <p>{locationProgress}</p>
              {busy && <button className="action action-soft" type="button" onClick={() => locationRequest.current?.abort()}>{locating ? 'Cancel location check' : 'Cancel verification'}</button>}
            </div>
          )}
          {activation ? (
            <section
              ref={activationFeedback}
              className={`report-success activation-success${
                activation.activationType === "online_offer_access"
                  ? ""
                  : " activation-location-confirmed"
              }`}
              role="status"
            >
              <CheckCircle size={42} weight="fill" />
              <div>
                <small>
                  {activation.activationType === "online_offer_access"
                    ? "ONLINE OFFER ACCESS"
                    : "LOCATION VERIFIED"}
                </small>
                <h3>{activation.offer || deal.title}</h3>
                <p>
                  {activation.locationName ||
                    activation.locationAddress ||
                    (deal.channel === "online"
                      ? "Online offer access"
                      : selectedLocation.address)}
                </p>
              </div>
              {redemptionValue && remaining !== "0:00" && (
                <div className="activation-payload">
                  <span>
                    {activation.redemptionMethod === "barcode"
                      ? "Barcode / redemption value"
                      : activation.redemptionMethod === "pos_button"
                        ? "Cashier instruction"
                        : "Limited-time offer code"}
                  </span>
                  {activation.redemptionMethod === "barcode" ? (
                    <BarcodeDisplay value={redemptionValue} />
                  ) : (
                    <strong>{redemptionValue}</strong>
                  )}
                  <button
                    className="copy-payload"
                    onClick={() => void copyPayload(redemptionValue)}
                  >
                    <Copy size={16} />
                    {copied ? "Copied" : "Copy"}
                  </button>
                </div>
              )}
              {activation.cashierInstruction && (
                <p className="cashier-instruction">
                  {activation.cashierInstruction}
                </p>
              )}
              <p className="activation-expiry">
                Expires in <strong>{remaining || "…"}</strong>
              </p>
              <p className="activation-note">
                {activation.activationType === "online_offer_access"
                  ? "This online offer access is recorded without geolocation."
                  : "This is a Verified On-Site Deal Activation, not a confirmed purchase."}
              </p>
              <Link
                className="action action-soft"
                to={`/vip-card?deal=${encodeURIComponent(deal.id)}`}
              >
                <IdentificationCard size={19} />
                Show VIP Card
              </Link>
            </section>
          ) : (
            <div className="flow-actions">
              <div className="deal-sticky-action">
                <Button
                  disabled={!user.verified || busy}
                  onClick={() => void activate()}
                >
                  {busy
                    ? deal.channel === "online"
                      ? "Preparing offer…"
                      : "Checking your location…"
                    : "Use Deal"}
                </Button>
              </div>
              {deal.channel === "in_person" && (
                <a
                  className="action action-soft"
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(directionsQuery)}`}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() =>
                    void post("/analytics/events", {
                      eventType: "directions_click",

                      businessId: deal.business_id,

                      dealId: deal.id,
                    })
                  }
                >
                  Get Directions
                </a>
              )}
              {deal.website_url && (
                <a
                  className="action action-soft"
                  href={deal.website_url}
                  target="_blank"
                  rel="noreferrer"
                >
                  {deal.giveaway
                    ? "Visit Giveaway Page"
                    : deal.channel === "online"
                      ? "Shop Online"
                      : "Visit Business Website"}
                </a>
              )}
            </div>
          )}
          {!user && (
            <Link className="action action-gold" to="/create-account">
              Sign up and verify to use this offer
            </Link>
          )}
          {user?.verified && (
            <BusinessReviewForm
              businessId={deal.business_id}
              dealId={deal.id}
            />
          )}
          <BusinessReviews
            businessId={deal.business_id}
            businessName={deal.business_name}
          />
          <OfferReport dealId={deal.id} />
          {activation && error && <Notice kind="error">{error}</Notice>}
        </div>
      </section>
    </Page>
  )
}

function Saved() {
  const navigate = useNavigate()

  const [deals, setDeals] = useState<Deal[]>([]),
    [loading, setLoading] = useState(true)

  const load = () =>
    api<{ deals: Deal[] }>("/deals?saved=true")

      .then((r) => setDeals(r.deals))

      .finally(() => setLoading(false))

  useEffect(() => {
    void load()
  }, [])

  const remove = async (deal: Deal) => {
    await del(`/deals/${deal.id}/save`)

    await load()
  }

  return (
    <Page title="Saved Deals">
      {loading ? (
        <DealSkeletons count={2} />
      ) : deals.length ? (
        <section className="deal-grid">
          {deals.map((d) => (
            <DealCard
              key={d.id}
              deal={{ ...d, saved: true }}
              onSave={() => void remove(d)}
              onReview={() => navigate(`/deals/${d.id}#business-reviews`)}
            />
          ))}
        </section>
      ) : (
        <Empty
          title="No saved deals yet"
          text="Save a deal to find it here later."
          action={
            <Link className="action action-navy" to="/deals">
              Explore Deals
            </Link>
          }
        />
      )}
    </Page>
  )
}

type LocationDraft = {
  address: string

  mapboxId?: string

  name: string

  timezone: string

  radiusMeters: string
}

function getDefaultLocationTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
  } catch {
    return "UTC"
  }
}

function StructuredPartner({ publicView = false }: { publicView?: boolean }) {
  const [locations, setLocations] = useState<LocationDraft[]>([
      {
        name: "Main location",

        address: "",

        timezone: getDefaultLocationTimezone(),

        radiusMeters: "150",
      },
    ]),
    [sent, setSent] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false)

  const updateLocation = (
    index: number,

    key: keyof LocationDraft,

    value: string,
  ) =>
    setLocations((current) =>
      current.map((location, locationIndex) =>
        locationIndex === index ? { ...location, [key]: value } : location,
      ),
    )

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    setBusy(true)

    setError("")

    const data = new FormData(event.currentTarget)

    try {
      await post("/partner-inquiries", {
        businessName: data.get("businessName"),

        businessEmail: data.get("businessEmail"),

        contactName: data.get("contactName"),

        proposedDeal: data.get("proposedDeal"),

        posSystem: data.get("posSystem"),

        redemptionMethod: data.get("redemptionMethod"),

        redemptionValue: data.get("redemptionValue") || null,

        displayLifetimeMinutes: Number(data.get("displayLifetimeMinutes") || 5),

        usageLimit: data.get("usageLimit"),

        usageLimitWindow: data.get("usageLimitWindow"),

        trackingMode: data.get("trackingMode"),

        locations: locations.map((location) => ({
          ...location,

          timezone: location.timezone || getDefaultLocationTimezone(),

          radiusMeters: Number(location.radiusMeters || 150),
        })),
      })

      setSent(true)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Page
      title={publicView ? "Apply to become a partner" : "Partner With Us"}
      narrow
    >
      {sent ? (
        <Empty
          title="Application received"
          text="TeachersVIP will review your locations, redemption setup, and tracking selection before anything is published."
          action={
            <Link
              className="action action-gold"
              to={publicView ? "/" : "/profile"}
            >
              {publicView ? "Back to Home" : "Back to Profile"}
            </Link>
          }
        />
      ) : (
        <form className="partner-card form-grid" onSubmit={submit}>
          <p>
            Tell us about every participating location and how educators will
            access the offer. Our team will validate the details before
            approval.
          </p>
          <div className="two">
            <Field label="Business name" name="businessName" required />
            <Field
              label="Business email"
              name="businessEmail"
              type="email"
              required
            />
          </div>
          <Field label="Primary contact name" name="contactName" required />
          <label className="field">
            <span>Offer details</span>
            <textarea
              name="proposedDeal"
              required
              minLength={5}
              placeholder="e.g. 15% off for verified educators"
            />
          </label>
          <div className="locations-heading">
            <strong>Participating locations</strong>
            <button
              type="button"
              className="text-button"
              onClick={() =>
                setLocations((current) => [
                  ...current,

                  {
                    name: `Location ${current.length + 1}`,

                    address: "",

                    timezone: getDefaultLocationTimezone(),

                    radiusMeters: "150",
                  },
                ])
              }
            >
              + Add location
            </button>
          </div>
          {locations.map((location, index) => (
            <fieldset className="location-fieldset" key={`location-${index}`}>
              <legend>{location.name || `Location ${index + 1}`}</legend>
              <div className="two">
                <label className="field">
                  <span>Location name</span>
                  <input
                    value={location.name}
                    onChange={(event) =>
                      updateLocation(index, "name", event.target.value)
                    }
                    required
                  />
                </label>
                <CityAutocomplete
                  value={location.address}
                  onChange={(value) =>
                    setLocations((current) =>
                      current.map((candidate, locationIndex) =>
                        locationIndex === index
                          ? {
                              ...candidate,
                              address: value,
                              mapboxId: undefined,
                            }
                          : candidate,
                      ),
                    )
                  }
                  onSelect={(result) =>
                    setLocations((current) =>
                      current.map((candidate, locationIndex) =>
                        locationIndex === index
                          ? {
                              ...candidate,

                              address: result.label || candidate.address,

                              timezone:
                                result.timezone || getDefaultLocationTimezone(),

                              mapboxId:
                                result.provider === "mapbox"
                                  ? result.id
                                  : undefined,
                            }
                          : candidate,
                      ),
                    )
                  }
                  kind="address"
                  label="Full street address"
                  placeholder="Start typing an address or city"
                  inputName={`location-address-${index}`}
                  idPrefix={`location-${index}`}
                />
              </div>
              <div className="two">
                <label className="field">
                  <span>Timezone (auto)</span>
                  <input
                    value={location.timezone}
                    onChange={(event) =>
                      updateLocation(index, "timezone", event.target.value)
                    }
                    placeholder="Select a location to preload this"
                    required
                  />
                  <small className="field-note">
                    Preloaded from the selected location when available.
                  </small>
                </label>
                <label className="field">
                  <span>Activation Distance</span>
                  <input
                    type="number"
                    min="25"
                    max="1000"
                    value={location.radiusMeters}
                    onChange={(event) =>
                      updateLocation(index, "radiusMeters", event.target.value)
                    }
                    required
                  />
                  <small className="field-note">
                    How close educators must be to use the deal. Recommended:
                    150 meters (about 500 feet)
                  </small>
                </label>
              </div>
              {locations.length > 1 && (
                <button
                  type="button"
                  className="remove-location"
                  onClick={() =>
                    setLocations((current) =>
                      current.filter(
                        (_, locationIndex) => locationIndex !== index,
                      ),
                    )
                  }
                >
                  Remove location
                </button>
              )}
            </fieldset>
          ))}
          <div className="two">
            <label className="field">
              <span>POS system</span>
              <input
                name="posSystem"
                required
                placeholder="Square, Toast, Clover…"
              />
            </label>
            <label className="field">
              <span>Redemption method</span>
              <select name="redemptionMethod" required defaultValue="">
                <option value="" disabled>
                  Select a method
                </option>
                <option value="pos_button">POS button</option>
                <option value="coupon_code">Coupon code</option>
                <option value="barcode">Barcode</option>
                <option value="cashier_instruction">Cashier instruction</option>
              </select>
            </label>
          </div>
          <label className="field">
            <span>Code, barcode value, or cashier instruction</span>
            <textarea
              name="redemptionValue"
              placeholder="Shared securely with approved locations"
            />
          </label>
          <div className="two">
            <label className="field">
              <span>Display lifetime (minutes)</span>
              <input
                name="displayLifetimeMinutes"
                type="number"
                min="1"
                max="60"
                defaultValue="5"
                required
              />
            </label>
            <label className="field">
              <span>Maximum uses (limited offers only)</span>
              <input name="usageLimit" type="number" min="1" placeholder="1" />
            </label>
          </div>
          <label className="field">
            <span>Usage limit window</span>
            <select name="usageLimitWindow" required defaultValue="every_visit">
              <option value="every_visit">Every visit</option>
              <option value="day">Once daily</option>
              <option value="month">Once monthly</option>
              <option value="lifetime">One time only</option>
            </select>
          </label>
          <label className="field">
            <span>Tracking setup</span>
            <select
              name="trackingMode"
              required
              defaultValue="standard_geolocation"
            >
              <option value="standard_geolocation">
                Standard geolocation tracking
              </option>
              <option value="enhanced_pos">
                Enhanced POS tracking (follow-up required)
              </option>
            </select>
          </label>
          {error && <Notice kind="error">{error}</Notice>}
          <Button type="submit" disabled={busy}>
            {busy ? "Sending application…" : "Submit Business Application"}
          </Button>
        </form>
      )}
    </Page>
  )
}

function DealSkeletons({ count = 4 }: { count?: number }) {
  return (
    <section className="deal-grid" aria-label="Loading deals">
      {Array.from({ length: count }, (_, index) => (
        <div className="deal-card skeleton-card" key={index}>
          <div className="skeleton skeleton-image" />
          <div className="skeleton-copy">
            <span className="skeleton short" />
            <span className="skeleton title" />
            <span className="skeleton medium" />
            <span className="skeleton line" />
          </div>
        </div>
      ))}
    </section>
  )
}

function DetailSkeleton() {
  return (
    <div className="detail-skeleton" aria-label="Loading deal">
      <div className="skeleton detail-image" />
      <div className="skeleton-copy">
        <span className="skeleton short" />
        <span className="skeleton title" />
        <span className="skeleton line" />
        <span className="skeleton line" />
        <span className="skeleton button" />
      </div>
    </div>
  )
}

function Empty({
  title,

  text,

  action,
}: {
  title: string

  text: string

  action?: ReactNode
}) {
  return (
    <section className="empty">
      <div className="empty-emblem">
        <ShieldCheck size={34} weight="duotone" />
      </div>
      <h2>{title}</h2>
      <p>{text}</p>
      {action}
    </section>
  )
}

type AdminBusiness = {
  opening_hours?: WeeklyHours | null

  hours_timezone?: string

  is_open?: boolean | null

  id: string

  name: string

  category: string

  description: string

  image_url: string

  website_url: string | null

  address: string | null

  published: boolean
  market_id: string | null

  locations?: DealLocation[]
}

const normalizeCatalogSearch = (value: string) =>
  value.toLowerCase().replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ").trim()

type AdminDeal = {
  id: string

  business_id: string

  business_name: string

  title: string

  cta_type?: OfferCtaType

  event_name?: string | null

  description: string

  channel: "in_person" | "online"

  category: string

  restrictions: string

  estimated_savings_cents: number

  featured: boolean

  sponsored: boolean

  giveaway: boolean

  image_url: string | null

  published: boolean
  coming_soon: boolean
  market_id: string
}

type VerificationCase = {
  id: string

  email: string

  role: string

  domain: string

  status: string

  classification?: string

  reason?: string

  source?: string

  created_at?: string
}

type ActivationMetric = {
  business_name: string

  location_name?: string

  activations: number

  unique_educators: number

  repeat_usage: number
}

type ActivationAnalytics = {
  metrics: {
    verified_on_site_activations: number

    unique_educators: number

    repeat_usage: number

    online_offer_accesses: number

    denied_on_site_attempts: number
  }

  activity: ActivationMetric[]

  filters: {
    businesses: Array<{ id: string; name: string }>

    locations: Array<{ id: string; business_id: string; name: string }>
  }
}

type ActivationFilterState = {
  dateFrom: string

  dateTo: string

  businessId: string

  locationId: string
}

type AdminBusinessReview = {
  id: string

  business_id: string

  business_name: string

  first_name: string

  last_name: string

  rating: number

  review_text: string

  status: "pending" | "approved" | "rejected"

  moderation_notes: string | null

  created_at: string

  activated_at: string

  activation_type: "verified_on_site" | "online_offer_access"
}

type BusinessApplication = {
  id: string

  business_name: string

  contact_name: string

  business_email: string

  proposed_deal: string

  pos_system: string

  redemption_method: string

  display_ttl_seconds: number

  usage_limit_count: number

  usage_limit_period: string

  tracking_mode: string

  status: string

  locations: Array<DealLocation & { radiusMeters: number; timezone: string }>
}

type CreatorNetworkSubmission = {
  id: string

  full_name: string

  city: string

  educator_email: string

  contact_information: string

  social_handles: string

  platforms: string[]

  follower_range: string

  content_niches: string[]

  sample_content: string

  opportunity_interests: string[]

  contact_consent: boolean

  status: "new" | "contacted" | "archived"

  created_at: string
}

type CreatorNetworkFilters = {
  cities: string[]

  platforms: string[]

  niches: string[]

  followerRanges: string[]
}

type CreatorNetworkFilterState = {
  city: string

  platform: string

  niche: string

  followerRange: string

  status: "" | "new" | "contacted" | "archived"
}


function resizeListingImage(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error("The image could not be read."))
    reader.onload = () => {
      const image = new Image()
      image.onerror = () => reject(new Error("Please choose a valid image file."))

      image.onload = () => {
        const scale = Math.min(1, 1200 / image.width, 1200 / image.height)
        const drawWidth = image.width * scale
        const drawHeight = image.height * scale
        const canvas = document.createElement("canvas")
        canvas.width = Math.max(1, Math.round(drawWidth))
        canvas.height = Math.max(1, Math.round(drawHeight))

        const context = canvas.getContext("2d")
        if (!context) return reject(new Error("Image processing is unavailable."))

        try {
          context.fillStyle = "#eef2f7"
          context.fillRect(0, 0, canvas.width, canvas.height)
          context.drawImage(
            image,
            (canvas.width - drawWidth) / 2,
            (canvas.height - drawHeight) / 2,
            drawWidth,
            drawHeight,
          )

          let data = canvas.toDataURL("image/jpeg", 0.84)
          if (data.length > BUSINESS_PHOTO_MAX_DATA_URL_LENGTH) {
            data = canvas.toDataURL("image/jpeg", 0.65)
            if (data.length > BUSINESS_PHOTO_MAX_DATA_URL_LENGTH)
              return reject(new Error("Choose a smaller image."))
          }
          resolve(data)
        } catch (error) {
          reject(error)
        }
      }

      image.src = String(reader.result)
    }

    reader.readAsDataURL(file)
  })
}

function AdminDealPreview({
  deal,

  image,
}: {
  deal: Pick<AdminDeal, "business_name" | "title" | "description" | "channel" | "category" | "giveaway" | "cta_type" | "event_name">

  image?: string | null
}) {
  return (
    <article className="admin-preview">
      <div className="admin-preview-image">
        <img
          src={
            deal.giveaway ? "/giveaway.jpeg" : image || "/teachersvip-logo.png"
          }
          alt=""
        />
        <span>
          {deal.giveaway
            ? "Win"
            : deal.channel === "online"
              ? "Online"
              : "In Person"}
        </span>
      </div>
      <div className="admin-preview-copy">
        <small>{deal.giveaway ? "Win" : deal.category}</small>
        <h3>{deal.business_name || "Business name"}</h3>
        <strong>
          {deal.giveaway
            ? "Enter to Win a Classroom Toolkit"
            : deal.title || "Deal title"}
        </strong>
        <p>{deal.description || "Your deal description will appear here."}</p>
        {isInterestCta(deal.cta_type) && <p>{deal.event_name}</p>}
        <span className="interest-card-cta">
          {OFFER_CTA_LABELS[deal.cta_type || "use_deal"]}
        </span>
      </div>
    </article>
  )
}

function BusinessApplicationReview({
  application,

  onChanged,
}: {
  application: BusinessApplication

  onChanged: () => Promise<void>
}) {
  const [expanded, setExpanded] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("")

  const slug =
    application.business_name

      .toLowerCase()

      .replace(/[^a-z0-9]+/g, "-")

      .replace(/^-|-$/g, "")

      .slice(0, 60) || "business"

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    const data = new FormData(event.currentTarget)

    const submitter = (event.nativeEvent as SubmitEvent)
      .submitter as HTMLButtonElement | null

    const action = submitter?.value as "under_review" | "reject" | "approve"

    const notes = String(data.get("notes") || "")

    setBusy(true)

    setError("")

    try {
      const body: Record<string, unknown> = { action, notes }

      if (action === "approve") {
        const dateValue = (name: string) => {
          const value = String(data.get(name) || "")

          return value ? new Date(value).toISOString() : null
        }

        Object.assign(body, {
          businessId: data.get("businessId"),

          category: data.get("category"),

          description: data.get("description"),

          imageUrl: data.get("imageUrl"),

          websiteUrl: data.get("websiteUrl") || null,

          dealId: data.get("dealId"),

          dealTitle: data.get("dealTitle"),

          dealCategory: data.get("dealCategory"),

          market: data.get("market"),

          restrictions: data.get("restrictions"),

          estimatedSavingsCents: Math.round(
            Number(data.get("estimatedSavings") || 0) * 100,
          ),

          startsAt: dateValue("startsAt"),

          endsAt: dateValue("endsAt"),

          publish: data.get("publish") === "on",

          locations: application.locations.map((location) => ({
            applicationLocationId: location.id,

            latitude: Number(data.get(`latitude-${location.id}`)),

            longitude: Number(data.get(`longitude-${location.id}`)),

            radiusMeters: Number(data.get(`radius-${location.id}`)),
          })),
        })
      }

      await patch(`/admin/business-applications/${application.id}`, body)

      await onChanged()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <article className="business-application-review">
      <button
        className="application-summary"
        type="button"
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
      >
        <span>
          <strong>{application.business_name}</strong>
          <small>
            {application.contact_name} · {application.business_email}
          </small>
        </span>
        <span>
          {application.locations.length} location
          {application.locations.length === 1 ? "" : "s"} · {application.status}
        </span>
      </button>
      {expanded && (
        <form className="form-grid application-review-form" onSubmit={submit}>
          <Notice>
            {application.proposed_deal} · {application.pos_system} ·{" "}
            {application.redemption_method.replace(/_/g, " ")} · limit{" "}
            {application.usage_limit_count}/
            {application.usage_limit_period.replace(/_/g, " ")} ·{" "}
            {application.tracking_mode.replace(/_/g, " ")}
          </Notice>
          <label className="field">
            <span>Review notes</span>
            <textarea
              name="notes"
              required
              minLength={2}
              placeholder="Evidence checked and decision reason"
            />
          </label>
          {application.status !== "approved" &&
            application.status !== "rejected" && (
              <>
                <div className="two">
                  <Field
                    label="Business ID"
                    name="businessId"
                    defaultValue={slug}
                    required
                  />
                  <CategorySelect
                    label="Business category"
                    defaultValue="Local business"
                  />
                </div>
                <label className="field">
                  <span>Business description</span>
                  <textarea
                    name="description"
                    required
                    minLength={5}
                    defaultValue={`${application.business_name} supports verified educators.`}
                  />
                </label>
                <div className="two">
                  <Field
                    label="Image URL"
                    name="imageUrl"
                    defaultValue="/teachersvip-logo.png"
                    required
                  />
                  <Field
                    label="Website URL (optional)"
                    name="websiteUrl"
                    type="url"
                  />
                </div>
                <div className="two">
                  <Field
                    label="Deal ID"
                    name="dealId"
                    defaultValue={`${slug}-educator-offer`}
                    required
                  />
                  <Field
                    label="Offer title"
                    name="dealTitle"
                    defaultValue={application.proposed_deal.slice(0, 150)}
                    required
                  />
                </div>
                <div className="two">
                  <CategorySelect
                    name="dealCategory"
                    label="Deal category"
                    defaultValue="Services"
                  />
                  <Field
                    label="Estimated savings ($)"
                    name="estimatedSavings"
                    type="number"
                    defaultValue="0"
                  />
                </div>
                <label className="field">
                  <span>Restrictions</span>
                  <textarea
                    name="restrictions"
                    required
                    minLength={2}
                    defaultValue="Valid for verified educators. Subject to the configured usage limit."
                  />
                </label>
                {application.locations.map((location) => (
                  <fieldset className="location-fieldset" key={location.id}>
                    <legend>{location.name || location.address}</legend>
                    <p className="field-note">
                      {location.address} · {location.timezone}
                    </p>
                    <div className="three">
                      <Field
                        label="Latitude"
                        name={`latitude-${location.id}`}
                        type="number"
                        min={-90}
                        max={90}
                        step="any"
                        defaultValue={
                          location.latitude == null
                            ? undefined
                            : String(location.latitude)
                        }
                        required
                      />
                      <Field
                        label="Longitude"
                        name={`longitude-${location.id}`}
                        type="number"
                        min={-180}
                        max={180}
                        step="any"
                        defaultValue={
                          location.longitude == null
                            ? undefined
                            : String(location.longitude)
                        }
                        required
                      />
                      <Field
                        label="Radius (meters)"
                        name={`radius-${location.id}`}
                        type="number"
                        min={25}
                        max={5000}
                        defaultValue={String(location.radiusMeters || 150)}
                        required
                      />
                    </div>
                  </fieldset>
                ))}
                <div className="two">
                  <Field
                    label="Starts (optional)"
                    name="startsAt"
                    type="datetime-local"
                  />
                  <Field
                    label="Ends (optional)"
                    name="endsAt"
                    type="datetime-local"
                  />
                </div>
                <OfferMarketSelect />
                <label className="check">
                  <input name="publish" type="checkbox" />
                  <span>
                    Publish business and deal immediately after approval
                  </span>
                </label>
                <div className="admin-review-actions">
                  <button
                    className="action action-gold"
                    name="action"
                    value="approve"
                    disabled={busy}
                  >
                    Approve and create
                  </button>
                  <button
                    className="action action-soft"
                    name="action"
                    value="under_review"
                    disabled={busy}
                  >
                    Mark under review
                  </button>
                  <button
                    className="action action-danger"
                    name="action"
                    value="reject"
                    disabled={busy}
                  >
                    Reject
                  </button>
                </div>
              </>
            )}
          {error && <Notice kind="error">{error}</Notice>}
        </form>
      )}
    </article>
  )
}

function AdminPage({ userId, view }: { userId: string; view: string }) {
  const [params] = useSearchParams(),
    navigate = useNavigate()

  const draftKey = `teachersvip:deal-draft:${userId}`

  const [savedDeal] = useState(() => {
    const draft = readDraft(draftKey)
    const requested = params.get("businessId")
    return requested && draft.businessId && draft.businessId !== requested
      ? {}
      : draft
  })

  const dealForm = useRef<HTMLFormElement>(null)

  const restoredDeal = useRef(false)

  const saveDealDraft = () => {
    if (!dealForm.current) return
    const fields: Record<string, unknown> = Object.fromEntries(
      new FormData(dealForm.current).entries(),
    )
    fields.locationIds = new FormData(dealForm.current).getAll("locationIds")
    fields.dealImageData = dealImage
    try {
      sessionStorage.setItem(draftKey, JSON.stringify(fields))
    } catch {
      /* Storage may be unavailable. */
    }
  }

  const markets = useDiscoverCities()
  const { state: catalogNavigation } = useLocation()
  const businessDraft = useBusinessDraft(userId)
  const [savedBusiness] = useState(() => readDraft(`teachersvip:business-draft:${userId}`))
  const [businessImage, setBusinessImage] = useState(
    typeof savedBusiness.imageUrl === "string" ? savedBusiness.imageUrl : "",
  )
  const [businessPhotoError, setBusinessPhotoError] = useState("")
  const [preparingBusinessPhoto, setPreparingBusinessPhoto] = useState(false)
  const businessPhotoInput = useRef<HTMLInputElement>(null)

  const [contentLoading, setContentLoading] = useState(true)

  const [businessError, setBusinessError] = useState("")
  const [catalogSearch, setCatalogSearch] = useState("")
  const [businessOrderDraft, setBusinessOrderDraft] = useState<AdminBusiness[] | null>(null)
  const [savingBusinessOrder, setSavingBusinessOrder] = useState(false)
  const [businessOrderStatus, setBusinessOrderStatus] = useState("")
  const [businessOrderError, setBusinessOrderError] = useState("")

  const [dealError, setDealError] = useState("")

  const [dealMessage, setDealMessage] = useState("")

  const [ctaType, setCtaType] = useState<OfferCtaType>(
    savedDeal.ctaType || "use_deal",
  )

  const [offerBusinessId, setOfferBusinessId] = useState(
    params.get("businessId") || savedDeal.businessId || "",
  )

  const [offerChannel, setOfferChannel] = useState<"in_person" | "online">(
    savedDeal.channel || "in_person",
  )

  const [placement, setPlacement] = useState(() => offerPlacement(savedDeal.placement ?? null))
  const interestOffer = isInterestCta(ctaType)

  const [businesses, setBusinesses] = useState<AdminBusiness[]>([]),
    [deals, setDeals] = useState<AdminDeal[]>([]),
    [inquiries, setInquiries] = useState<BusinessApplication[]>([]),
    [audit, setAudit] = useState<{
      id: string

      action: string

      entity_type: string

      entity_id: string

      created_at: string

      first_name: string

      last_name: string
    }[]>([]),
    [verificationQueue, setVerificationQueue] = useState<VerificationCase[]>(
      [],
    ),
    [activationMetrics, setActivationMetrics] = useState<ActivationMetric[]>(
      [],
    ),
    [metrics, setMetrics] = useState({
      members: 0,

      uses: 0,

      verifiedOnSiteActivations: 0,

      uniqueEducators: 0,

      repeatUsage: 0,
    }),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [dealImage, setDealImage] = useState<string | null>(
      savedDeal.dealImageData || null,
    ),
    [preview, setPreview] = useState<AdminDeal | null>(null)

  const load = async () => {
    const result = await api<{
      businesses: AdminBusiness[]

      deals: AdminDeal[]

      inquiries: typeof inquiries

      audit: typeof audit

      metrics?: Partial<typeof metrics>

      verificationQueue?: VerificationCase[]

      activationMetrics?: ActivationMetric[]
    }>("/admin/overview")

    setBusinesses(result.businesses)

    setContentLoading(false)

    setDeals(result.deals)

    setInquiries(result.inquiries)

    setAudit(result.audit)

    setMetrics((current) => ({ ...current, ...result.metrics }))

    setVerificationQueue(result.verificationQueue || [])

    setActivationMetrics(result.activationMetrics || [])
  }

  useEffect(() => {
    void load().catch((e) => {
      setError((e as Error).message)
      setContentLoading(false)
    })
  }, [])

  useEffect(() => {
    if (
      view !== "create-deal" ||
      !businesses.length ||
      !dealForm.current ||
      restoredDeal.current
    )
      return

    for (const element of dealForm.current.elements) {
      if (
        !(
          element instanceof HTMLInputElement ||
          element instanceof HTMLSelectElement ||
          element instanceof HTMLTextAreaElement
        ) ||
        !element.name ||
        ["businessId", "ctaType", "channel", "dealImage"].includes(element.name)
      )
        continue

      const value = savedDeal[element.name]

      if (element instanceof HTMLInputElement && element.type === "checkbox")
        element.checked = value === "on"
      else if (element instanceof HTMLSelectElement && element.multiple) {
        for (const option of element.options)
          option.selected = Array.isArray(value) && value.includes(option.value)
      } else if (typeof value === "string") element.value = value
    }

    restoredDeal.current = true
  }, [businesses.length, view, savedDeal])

  useEffect(() => {
    if (view === "create-deal" && restoredDeal.current) saveDealDraft()
  }, [dealImage, offerBusinessId])

  useEffect(() => {
    const timer = window.setInterval(
      () => setBusinesses((current) => current.map(withOpeningStatus)),
      60000,
    )
    return () => window.clearInterval(timer)
  }, [])

  const saveBusinessImage = (image: string) => {
    setBusinessImage(image)
    businessDraft.save({ imageUrl: image })
  }

  const selectBusinessPhoto = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (!file) return

    const supported = file.type
      ? ["image/jpeg", "image/png", "image/webp"].includes(file.type)
      : /\.(jpe?g|png|webp)$/i.test(file.name)
    if (!supported) {
      input.value = ""
      setBusinessPhotoError("Choose a JPG, PNG, or WebP photo.")
      return
    }
    if (file.size > 8 * 1024 * 1024) {
      input.value = ""
      setBusinessPhotoError("Choose a photo that is 8 MB or smaller.")
      return
    }

    setBusinessPhotoError("")
    setPreparingBusinessPhoto(true)
    try {
      saveBusinessImage(await resizeListingImage(file))
    } catch (error) {
      input.value = ""
      setBusinessPhotoError(error instanceof Error ? error.message : "The photo could not be prepared.")
    } finally {
      setPreparingBusinessPhoto(false)
    }
  }

  const submitBusiness = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy || preparingBusinessPhoto) return

    const form = event.currentTarget
    const submitter = (event.nativeEvent as SubmitEvent).submitter
    const saveOnly = submitter instanceof HTMLButtonElement && submitter.value === "save-only"

    setBusinessError("")

    const validation = validateAdminForm(form)

    if (validation) {
      setBusinessError(validation)
      return
    }

    setBusy(true)

    setError("")

    setMessage("")

    const d = new FormData(form)
    const value = (name: string) => String(d.get(name) ?? "").trim()
    const image = value("imageUrl")
    const uploadedPhoto = image.startsWith(BUSINESS_PHOTO_DATA_URL_PREFIX)

    try {
      const addedBusiness = await post<{ businessId: string }>(
        "/admin/businesses",
        {
          name: d.get("name"),

          category: d.get("category"),

          description: d.get("description"),

          imageUrl: uploadedPhoto ? "/teachersvip-logo.png" : image || "/teachersvip-logo.png",
          photo: uploadedPhoto ? image : undefined,
          market: value("market"),

          websiteUrl: value("websiteUrl") || null,

          distance: d.get("distance") || null,

          openingHours: JSON.parse(String(d.get("openingHours") || "null")),

          hours: d.get("hours") || null,

          isOpen:
            d.get("isOpen") === "true"
              ? true
              : d.get("isOpen") === "false"
                ? false
                : null,

          address: value("address") || null,

          locationName: d.get("locationName") || "Primary location",

          timezone: d.get("timezone") || "UTC",

          radiusMeters: Number(d.get("radiusMeters") || 150),

          latitude: d.get("latitude") ? Number(d.get("latitude")) : null,

          longitude: d.get("longitude") ? Number(d.get("longitude")) : null,
        },
      )

      businessDraft.clear()

      const id = encodeURIComponent(addedBusiness.businessId)
      if (saveOnly) {
        navigate(`/admin/businesses/${id}?created=1`, { replace: true })
      } else {
        try {
          sessionStorage.removeItem(draftKey)
        } catch {
          /* Optional storage. */
        }
        navigate(`/admin/deals/new?businessId=${id}&created=1`, { replace: true })
      }
    } catch (e) {
      setBusinessError((e as Error).message)

      focusApiError(form, e)
    } finally {
      setBusy(false)
    }
  }

  const submitDeal = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    const form = event.currentTarget

    setDealError("")
    setDealMessage("")

    const validation = validateAdminForm(form)

    if (validation) {
      setDealError(validation)
      return
    }

    setBusy(true)

    setError("")

    setMessage("")

    const d = new FormData(form)

    const dateValue = (name: string) => {
      const value = String(d.get(name) || "")

      return value ? new Date(value).toISOString() : null
    }

    try {
      await post("/admin/deals", {
        ctaType,

        eventName: d.get("eventName") || null,
        eventDateTime: d.get('eventDateTime') || null,
        eventLocation: d.get('eventLocation') || null,

        businessId: d.get("businessId"),

        market: d.get("market") || undefined,
        ...offerPlacement(d.get("placement")),

        title: d.get("title"),

        description: d.get("description"),

        channel: d.get("channel"),

        category: d.get("category"),

        restrictions: d.get("restrictions"),

        imageUrl: dealImage,

        promoCode: d.get("promoCode") || undefined,

        redemptionMethod: d.get("redemptionMethod") || "cashier_instruction",

        redemptionValue: d.get("redemptionValue") || null,

        displayTtlSeconds: Number(d.get("displayLifetimeMinutes") || 5) * 60,

        usageLimitCount:
          !interestOffer &&
          d.get("usageLimitPeriod") !== "none" &&
          d.get("usageLimitCount")
            ? Number(d.get("usageLimitCount"))
            : null,

        usageLimitPeriod: interestOffer ? "none" : d.get("usageLimitPeriod"),

        usageLimitScope: d.get("usageLimitScope") || "offer",

        trackingMode: interestOffer
          ? "online"
          : offerChannel === "online"
            ? "online"
            : d.get("trackingMode"),

        locationIds: d.getAll("locationIds"),

        estimatedSavingsCents: Math.round(
          Number(d.get("estimatedSavingsCents") || 0) * 100,
        ),

        startsAt: dateValue("startsAt"),

        endsAt: dateValue("endsAt"),

        featured: d.get("featured") === "on",

        sponsored: d.get("sponsored") === "on",

        giveaway: d.get("giveaway") === "on",
      })

      form.reset()

      setCtaType("use_deal")
      setPlacement(offerPlacement(null))
      setOfferBusinessId(params.get("businessId") || "")
      setOfferChannel("in_person")

      setDealImage(null)

      try {
        sessionStorage.removeItem(draftKey)
      } catch {
        /* Optional storage. */
      }

      restoredDeal.current = false

      const savedPlacement = offerPlacement(d.get("placement"))
      setDealMessage(`Offer saved as ${offerSection(savedPlacement.published, savedPlacement.comingSoon)}.`)

      await load().catch(() =>
        setDealMessage(
          "Offer saved. Refresh the page to update the inventory.",
        ),
      )
    } catch (e) {
      setDealError((e as Error).message)

      focusApiError(form, e)
    } finally {
      setBusy(false)
    }
  }

  const uploadDealImage = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]

    if (!file) return

    if (!file.type.startsWith("image/")) {
      setError("Choose a JPG, PNG, WEBP, or GIF image.")

      return
    }

    if (file.size > 8 * 1024 * 1024) {
      setError("Images must be smaller than 8 MB.")

      return
    }

    try {
      setDealImage(await resizeListingImage(file))

      setError("")
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const togglePublished = async (deal: AdminDeal) => {
    try {
      await patch(`/admin/deals/${deal.id}`, { published: !deal.published })

      await load()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const hasVerifiedLocation = (business?: AdminBusiness | null) =>
    Boolean(
      business?.locations?.some(
        (location) => location.latitude !== null && location.longitude !== null,
      ),
    )

  const offerBusiness =
    businesses.find((business) => business.id === offerBusinessId) || null

  const lockedBusiness =
    view === "create-deal" && params.get("businessId")
      ? businesses.find((business) => business.id === params.get("businessId")) || null
      : null

  const displayedBusinesses = businessOrderDraft ?? businesses
  const normalizedSearch = normalizeCatalogSearch(catalogSearch)
  const catalogSearchTerms = normalizedSearch ? normalizedSearch.split(" ") : []
  const searchingCatalog = catalogSearchTerms.length > 0
  const matchesCatalogSearch = (...fields: (string | null | undefined)[]) => {
    const searchable = normalizeCatalogSearch(fields.join(" "))
    return catalogSearchTerms.every((term) => searchable.includes(term))
  }
  const visibleDeals = searchingCatalog
    ? deals.filter((deal) => matchesCatalogSearch(deal.title, deal.business_name, deal.event_name, deal.id, OFFER_CTA_LABELS[deal.cta_type || "use_deal"]))
    : deals
  const matchingDealBusinesses = new Set(visibleDeals.map((deal) => deal.business_id))
  const visibleBusinesses = searchingCatalog
    ? displayedBusinesses.filter((business) =>
        matchingDealBusinesses.has(business.id) || matchesCatalogSearch(business.name, business.category, business.address, business.id))
    : displayedBusinesses

  const moveBusiness = (index: number, offset: number) => {
    const reordered = [...displayedBusinesses]
    const destination = index + offset
    const [business] = reordered.splice(index, 1)
    reordered.splice(destination, 0, business)
    setBusinessOrderDraft(reordered.some((business, position) => business.id !== businesses[position].id) ? reordered : null)
    setBusinessOrderStatus("")
    setBusinessOrderError("")
  }

  const saveBusinessOrder = async () => {
    if (!businessOrderDraft || savingBusinessOrder) return
    setSavingBusinessOrder(true)
    setBusinessOrderStatus("")
    setBusinessOrderError("")
    try {
      await api("/admin/businesses/order", {
        method: "PUT",
        body: JSON.stringify({
          businessIds: businessOrderDraft.map(({ id }) => id),
          previousBusinessIds: businesses.map(({ id }) => id),
        }),
      })
      setBusinesses(businessOrderDraft)
      setBusinessOrderDraft(null)
      setBusinessOrderStatus("Business order saved.")
    } catch (error) {
      setBusinessOrderError((error as Error).message)
      if (error instanceof ApiError && error.status === 409) {
        try {
          await load()
          setBusinessOrderDraft(null)
        } catch {
          setBusinessOrderError("The business list changed. Refresh this page to load the latest order.")
        }
      }
    } finally {
      setSavingBusinessOrder(false)
    }
  }

  const toggleBusiness = async (business: AdminBusiness) => {
    try {
      await patch(`/admin/businesses/${business.id}`, {
        published: !business.published,
      })

      await load()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <Page
      title={
        view === "add-business"
          ? "Add Business"
          : view === "create-deal"
            ? "Create Deal"
            : view === "requests-messages"
              ? "Requests & Messages"
              : view === "overview"
                ? "Overview"
                : "Business Partners"
      }
    >
      <AdminNavigation
        section={
          ["add-business", "create-deal"].includes(view)
            ? "businesses/new"
            : view
        }
      />
      {["add-business", "create-deal"].includes(view) && (
        <Link
          className="admin-back-link"
          to={
            params.get("returnTo") === "/admin/deals/new"
              ? "/admin/deals/new"
              : "/admin/businesses-deals"
          }
        >
          ←{" "}
          {params.get("returnTo") === "/admin/deals/new"
            ? "Back to deal draft"
            : "Back to Business Partners"}
        </Link>
      )}
      {view === "businesses-deals" && (
        <>
          <div className="admin-primary-actions">
            <Link className="action action-gold" to="/admin/businesses/new">
              Add Business
            </Link>
            <Link className="action action-soft" to="/admin/deals/new">
              Create Deal
            </Link>
          </div>
          <label className="field admin-catalog-search">
            <span>Search businesses and deals</span>
            <input
              type="search"
              value={catalogSearch}
              placeholder="Business, offer or event name"
              onChange={(event) => setCatalogSearch(event.target.value)}
            />
          </label>
        </>
      )}
      {contentLoading && (
        <p className="admin-empty" role="status">
          Loading admin information…
        </p>
      )}
      {error && <Notice kind="error">{error}</Notice>}
      {message && <Notice kind="success">{message}</Notice>}
      {view === "overview" && (
        <>
          <section className="stats">
            <div>
              <strong>{businesses.length}</strong>
              <span>BUSINESSES</span>
            </div>
            <div>
              <strong>{deals.filter((d) => d.published).length}</strong>
              <span>PUBLISHED DEALS</span>
            </div>
            <div>
              <strong>{metrics.members}</strong>
              <span>MEMBERS</span>
            </div>
            <div>
              <strong>{metrics.uses}</strong>
              <span>VERIFIED ON-SITE DEAL ACTIVATIONS</span>
            </div>
          </section>
        </>
      )}
      {view === "create-deal" && params.get("created") === "1" && lockedBusiness && !dealMessage && (
        <Notice kind="success">
          {lockedBusiness.name} was saved.{" "}
          {hasVerifiedLocation(lockedBusiness) && "Its map location is ready for in-person deals. "}
          Create its first deal below, or <Link to={`/admin/businesses/${encodeURIComponent(lockedBusiness.id)}`}>view the business</Link>.
        </Notice>
      )}
      <section className="admin-forms admin-single-form">
        {view === "add-business" && (
          <form
            id="business-details"
            className="admin-card admin-business-create form-grid"
            ref={businessDraft.ref}
            onChange={() => businessDraft.save()}
            noValidate
            onSubmit={submitBusiness}
          >
            <div className="admin-card-heading">
              <Storefront size={22} />
              <div>
                <h2>Business details</h2>
                <p>Save the business and create its first deal whenever you’re ready.</p>
              </div>
            </div>
            <div className="two">
              <Field label="Business name" name="name" minLength={2} maxLength={140} required />
              <CategorySelect existing={businesses.map((b) => b.category)} defaultValue={savedBusiness.category || ""} />
            </div>
            <OfferMarketSelect defaultValue={savedBusiness.market || DEFAULT_DISCOVER_MARKET.id} />
            <Link to="/admin/cities" onClick={() => businessDraft.save()}>Add a new city</Link>
            <label className="field">
              <span>Description</span>
              <textarea
                name="description"
                placeholder="A short description educators will see"
                required
                minLength={5}
                maxLength={1000}
              />
            </label>
            <div className="admin-business-photo">
              <label className="field upload-field">
                <span>Business photo <small className="admin-field-optional">Optional</small></span>
                <input
                  ref={businessPhotoInput}
                  name="photo"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(event) => void selectBusinessPhoto(event)}
                  disabled={busy || preparingBusinessPhoto}
                  aria-describedby={businessPhotoError ? "business-photo-help business-photo-error" : "business-photo-help"}
                  aria-invalid={Boolean(businessPhotoError)}
                />
                <small id="business-photo-help">JPG, PNG, or WebP up to 8 MB.</small>
              </label>
              <input type="hidden" name="imageUrl" value={businessImage} />
              {preparingBusinessPhoto && <small role="status">Preparing photo…</small>}
              {businessPhotoError && <p className="notice notice-error" id="business-photo-error" role="alert">{businessPhotoError}</p>}
              {businessImage && (
                <>
                  <img className="upload-thumb" src={businessImage} alt="Business photo preview" />
                  <button
                    type="button"
                    className="action action-soft"
                    disabled={busy || preparingBusinessPhoto}
                    onClick={() => {
                      if (businessPhotoInput.current) businessPhotoInput.current.value = ""
                      saveBusinessImage("")
                      setBusinessPhotoError("")
                    }}
                  >
                    Remove photo
                  </button>
                </>
              )}
            </div>
            <label className="field">
              <span>Street address <small className="admin-field-optional">Optional</small></span>
              <input name="address" maxLength={200} placeholder="Street, city, state and ZIP" aria-describedby="business-address-help" />
              <small id="business-address-help" className="field-note">Enter an address now to look up its map location for in-person deals.</small>
            </label>
            <div className="admin-business-options" aria-label="Optional business details" role="group">
              <details className="admin-business-option">
                <summary>Website <CaretDown size={16} aria-hidden="true" /></summary>
                <div className="admin-business-option-fields">
                  <Field label="Website URL" name="websiteUrl" type="url" placeholder="https://example.com" />
                </div>
              </details>
              <details className="admin-business-option">
                <summary>Location settings <CaretDown size={16} aria-hidden="true" /></summary>
                <div className="admin-business-option-fields">
                  <div className="two">
                    <Field label="Location name" name="locationName" defaultValue="Primary location" maxLength={140} required />
                    <Field label="Time zone" name="timezone" defaultValue="America/Chicago" required />
                  </div>
                  <Field label="Display location" name="distance" placeholder="e.g. Houston, TX" maxLength={120} />
                  <p className="field-note">If address lookup fails, enter both coordinates from your map. The radius controls how close educators must be to activate a deal.</p>
                  <div className="three">
                    <Field label="Latitude" name="latitude" type="number" min={-90} max={90} step="any" />
                    <Field label="Longitude" name="longitude" type="number" min={-180} max={180} step="any" />
                    <Field label="Radius (meters)" name="radiusMeters" type="number" min={25} max={5000} defaultValue="150" required />
                  </div>
                </div>
              </details>
              <details className="admin-business-option">
                <summary>Opening hours <CaretDown size={16} aria-hidden="true" /></summary>
                <div className="admin-business-option-fields">
                  <WeeklyHoursEditor
                    initial={savedBusiness.openingHours ?? "null"}
                    initialTimezone={savedBusiness.timezone}
                    onChange={businessDraft.save}
                  />
                </div>
              </details>
            </div>
            <div className="admin-business-save">
              {businessError && <Notice kind="error">{businessError}</Notice>}
              <div className="admin-business-save-actions">
                <button className="action action-gold" type="submit" disabled={busy || preparingBusinessPhoto}>
                  {busy ? "Saving…" : "Save & Create Deal"} <ArrowRight size={17} aria-hidden="true" />
                </button>
                <button className="action action-soft" type="submit" value="save-only" disabled={busy || preparingBusinessPhoto}>
                  Save Business Only
                </button>
              </div>
            </div>
          </form>
        )}
        {view === "create-deal" && (
          <form
            id="deal-details"
            className="admin-card form-grid"
            ref={dealForm}
            onChange={() => window.setTimeout(saveDealDraft, 0)}
            noValidate
            onSubmit={submitDeal}
          >
            <div className="admin-card-heading">
              <Tag size={22} />
              <div>
                <h2>Create Deal</h2>
                <p>Choose a city and where the deal should appear on Discover.</p>
              </div>
            </div>
            
            <label className="field">
              <span>CTA type</span>
              <select
                name="ctaType"
                value={ctaType}
                onChange={(event) =>
                  setCtaType(event.target.value as OfferCtaType)
                }
              >
                {Object.entries(OFFER_CTA_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            {interestOffer && (
              <>
                <Field
                  label="Event name"
                  name="eventName"
                  required
                  minLength={2}
                />
                <Field label="Event date and time (include time zone)" name="eventDateTime" maxLength={200} placeholder="e.g. November 14, 2026 at 6:00 PM CT" />
                <Field label="Event location" name="eventLocation" maxLength={500} placeholder="Venue and full address, or online meeting details" />
                <Notice>
                  Educators must sign up and verify first. These submissions are
                  saved to Interested educators without a location check or deal
                  activation.
                </Notice>
              </>
            )}
            {lockedBusiness ? (
              <div className="field">
                <span>Business</span>
                <input type="hidden" name="businessId" value={lockedBusiness.id} />
                <strong>{lockedBusiness.name}</strong>
                <small className="field-note">
                  This deal is for {lockedBusiness.name}.{" "}
                  <Link to="/admin/deals/new" onClick={() => setOfferBusinessId("")}>
                    Choose a different business
                  </Link>
                </small>
              </div>
            ) : (
              <>
                <label className="field">
                  <span>Business</span>
                  <select
                    name="businessId"
                    required
                    value={offerBusinessId}
                    onChange={(event) => setOfferBusinessId(event.target.value)}
                  >
                    <option value="" disabled>
                      Select a business
                    </option>
                    {businesses.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                        {businesses.some((other) => other.id !== b.id && other.name === b.name) ? ` (${b.id})` : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="field-note">
                  Select an existing business, or{" "}
                  <Link to="/admin/businesses/new">add a new business</Link> first.
                </p>
              </>
            )}
            <OfferMarketSelect defaultValue={savedDeal.market || ""} fallbackLabel={
              `Use business city (${markets.find(market => market.id === (offerBusiness?.market_id ?? DEFAULT_DISCOVER_MARKET.id))?.label ?? offerBusiness?.market_id})`
            } />
            <OfferSectionSelect {...offerPlacement(savedDeal.placement ?? null)} onChange={setPlacement} />
            {!interestOffer && placement.published && !placement.comingSoon && offerChannel === "in_person" && offerBusiness && !hasVerifiedLocation(offerBusiness) && (
              <Notice kind="error">
                {offerBusiness.name} has no location with a map position yet, so
                an in-person Use Deal offer cannot be published for it.{" "}
                <Link
                  to={`/admin/locations/new?businessId=${encodeURIComponent(offerBusinessId)}&returnTo=/admin/deals/new`}
                  onClick={saveDealDraft}
                >
                  Add a location with its street address
                </Link>{" "}
                and come back (what you typed here is kept), or set Channel to
                Online if this deal is not redeemed on site.
              </Notice>
            )}
            {!interestOffer && offerChannel === "in_person" && hasVerifiedLocation(offerBusiness) && (
              <label className="field">
                <span>Participating locations (in-person)</span>
                <select
                  name="locationIds"
                  multiple
                  size={Math.min(
                    6,

                    Math.max(
                      2,

                      businesses.flatMap((business) => business.locations || [])
                        .length,
                    ),
                  )}
                >
                  {businesses
                    .filter((business) => business.id === offerBusinessId)
                    .flatMap((business) =>
                      (business.locations || [])
                        .filter(
                          (location) =>
                            location.latitude !== null &&
                            location.longitude !== null,
                        )
                        .map((location) => (
                          <option key={location.id} value={location.id}>
                            {business.name} ·{" "}
                            {location.name || location.address}
                          </option>
                        )),
                    )}
                </select>
                <small className="field-note">
                  Select the locations for this offer. If none are selected, all
                  active locations for the chosen business are used. On-site
                  verification requires locations with both coordinates.
                </small>
                <Link
                  to={`/admin/locations/new?businessId=${encodeURIComponent(offerBusinessId)}&returnTo=/admin/deals/new`}
                  onClick={saveDealDraft}
                >
                  Add Location
                </Link>
              </label>
            )}
            <Field
              label="Offer title"
              name="title"
              placeholder="15% off your order"
              required
            />
            <label className="field">
              <span>Deal description</span>
              <textarea name="description" required minLength={5} />
            </label>
            <div className="two">
              <label className="field">
                <span>Channel</span>
                <select
                  name="channel"
                  value={offerChannel}
                  onChange={(event) =>
                    setOfferChannel(
                      event.target.value as "in_person" | "online",
                    )
                  }
                >
                  <option value="in_person">In person</option>
                  <option value="online">Online</option>
                </select>
              </label>
              <CategorySelect
                existing={[
                  ...businesses.map((b) => b.category),
                  ...deals.map((d) => d.category),
                ]}
              />
            </div>
            <label className="field">
              <span>Restrictions</span>
              <textarea
                name="restrictions"
                required
                minLength={2}
                placeholder="Valid for verified educators. One per visit."
              />
            </label>
            {!interestOffer && (
              <fieldset className="offer-redemption-fields">
                <div className="two">
                  <label className="field">
                    <span>Redemption method</span>
                    <select
                      name="redemptionMethod"
                      required
                      defaultValue="cashier_instruction"
                    >
                      <option value="pos_button">POS button</option>
                      <option value="coupon_code">Coupon code</option>
                      <option value="barcode">Barcode</option>
                      <option value="cashier_instruction">
                        Cashier instruction
                      </option>
                    </select>
                  </label>
                  <label className="field">
                    <span>Tracking setup</span>
                    <select
                      name="trackingMode"
                      required
                      defaultValue="standard_geolocation"
                    >
                      <option value="standard_geolocation">
                        Standard geolocation
                      </option>
                      <option value="enhanced_pos">
                        Enhanced POS tracking
                      </option>
                      {offerChannel === "online" && (
                        <option value="online">Online (no location)</option>
                      )}
                    </select>
                  </label>
                </div>
                <label className="field">
                  <span>Code, barcode value, or cashier instruction</span>
                  <textarea
                    name="redemptionValue"
                    placeholder="Displayed only after a successful activation"
                  />
                </label>
                <div className="three">
                  <Field
                    label="Display lifetime (minutes)"
                    name="displayLifetimeMinutes"
                    type="number"
                    min={1}
                    max={60}
                    defaultValue="5"
                    required
                  />
                  <Field
                    label="Usage limit"
                    name="usageLimitCount"
                    type="number"
                    min={1}
                    max={1000}
                    defaultValue="1"
                    required
                  />
                  <label className="field">
                    <span>Usage window</span>
                    <select name="usageLimitPeriod" required defaultValue="day">
                      <option value="none">Every visit</option>
                      <option value="day">Once daily</option>
                      <option value="month">Once monthly</option>
                      <option value="lifetime">One time only</option>
                      <option value="promo">Promotional period</option>
                    </select>
                  </label>
                </div>
                <label className="field">
                  <span>Limit scope</span>
                  <select name="usageLimitScope" defaultValue="offer">
                    <option value="offer">Across the offer</option>
                    <option value="location">Per location</option>
                  </select>
                </label>
                <div className="two">
                  <Field
                    label="Estimated savings ($)"
                    name="estimatedSavingsCents"
                    type="number"
                    minLength={1}
                    placeholder="5"
                  />
                  <Field label="Promo code (online only)" name="promoCode" />
                </div>
              </fieldset>
            )}
            <div className="two">
              <Field
                label="Starts (optional)"
                name="startsAt"
                type="datetime-local"
              />
              <Field
                label="Ends (optional)"
                name="endsAt"
                type="datetime-local"
              />
            </div>
            <label className="field upload-field">
              <span>Deal image</span>
              <input
                name="dealImage"
                type="file"
                accept="image/*"
                onChange={(event) => void uploadDealImage(event)}
              />
              <small>
                Upload the complete flyer. The image keeps its original proportions.
              </small>
              {dealImage && (
                <img
                  className="upload-thumb"
                  src={dealImage}
                  alt="Deal image preview"
                />
              )}
            </label>
            <label className="check">
              <input name="featured" type="checkbox" />
              <span>Featured deal</span>
            </label>
            <label className="check">
              <input name="sponsored" type="checkbox" />
              <span>Sponsored placement</span>
            </label>
            <label className="check">
              <input name="giveaway" type="checkbox" />
              <span>Giveaway</span>
            </label>
            {dealError && <Notice kind="error">{dealError}</Notice>}
            {dealMessage && <Notice kind="success">{dealMessage}</Notice>}
            <Button type="submit" disabled={busy || !businesses.length}>
              {busy ? "Saving…" : "Save Offer"}
            </Button>
          </form>
        )}
      </section>
      {view === "businesses-deals" && (
        <>
          <section className="admin-card admin-table-card">
            <div className="admin-card-heading">
              <Storefront size={22} />
              <div>
                <h2>Business Partners</h2>
                <Link to="/admin/cities">Manage Cities</Link>
                <p>Move businesses to set the order of their offers on Discover and in Featured Educator Offers.</p>
              </div>
            </div>
            {catalogNavigation?.deleted && <p role="status">{catalogNavigation.deleted} was permanently deleted.</p>}
            {businessOrderDraft && (
              <div className="admin-row-actions">
                <button type="button" className="action action-navy" disabled={savingBusinessOrder} onClick={() => void saveBusinessOrder()}>
                  {savingBusinessOrder ? "Saving…" : "Save order"}
                </button>
                <button type="button" className="action action-soft" disabled={savingBusinessOrder} onClick={() => {
                  setBusinessOrderDraft(null)
                  setBusinessOrderError("")
                }}>
                  Cancel
                </button>
              </div>
            )}
            {businessOrderError && <p role="alert">{businessOrderError}</p>}
            <div className="admin-table">
              {visibleBusinesses.map((business, index) => (
                <div className="admin-row" key={business.id}>
                  <div>
                    <strong>{business.name}</strong>
                    <span>Business ID: {business.id}</span>
                    <span>
                      {business.category} ·{" "}
                      {business.market_id && `${markets.find(market => market.id === business.market_id)?.label ?? business.market_id} · `}
                      {business.address ||
                        (business.category === "Online"
                          ? "Online business"
                          : "Location not specified")}{" "}
                      · {business.locations?.length || 0} locations
                      {business.opening_hours &&
                        ` · ${business.is_open ? "Open now" : "Closed now"}`}
                    </span>
                  </div>
                  <span
                    className={`admin-status ${
                      business.published ? "live" : ""
                    }`}
                  >
                    {business.published ? "Published" : "Hidden"}
                  </span>
                  <div className="admin-row-actions">
                    <button type="button" className="action action-soft" aria-label={`Move ${business.name} up`} disabled={savingBusinessOrder || searchingCatalog || index === 0} onClick={() => moveBusiness(index, -1)}>
                      Move up
                    </button>
                    <button type="button" className="action action-soft" aria-label={`Move ${business.name} down`} disabled={savingBusinessOrder || searchingCatalog || index === displayedBusinesses.length - 1} onClick={() => moveBusiness(index, 1)}>
                      Move down
                    </button>
                    <Link className="action action-soft" to={`/admin/businesses/${encodeURIComponent(business.id)}/edit`}>Edit Business</Link>
                    <Link className="action action-soft" to={`/admin/businesses/${encodeURIComponent(business.id)}`}>View Business</Link>
                    <Link
                      className="action action-soft"
                      to={`/admin/locations/new?businessId=${encodeURIComponent(business.id)}`}
                    >
                      Add Location
                    </Link>
                    <Link
                      className="action action-soft"
                      to={`/admin/deals/new?businessId=${encodeURIComponent(business.id)}`}
                    >
                      Create Deal
                    </Link>
                    <button
                      className="action action-soft"
                      disabled={Boolean(businessOrderDraft) || savingBusinessOrder}
                      onClick={() => void toggleBusiness(business)}
                    >
                      {business.published ? "Hide Business" : "Publish Business"}
                    </button>
                  </div>
                </div>
              ))}
              {!contentLoading && !visibleBusinesses.length && (
                <p className="admin-empty" role="status">
                  {searchingCatalog ? "No matching businesses." : "No businesses yet. Choose Add Business to get started."}
                </p>
              )}
            </div>
            <div role="status">{businessOrderStatus}</div>
          </section>
        </>
      )}
      {view === "businesses-deals" && (
        <>
          <section className="admin-card admin-table-card">
            <div className="admin-card-heading">
              <Tag size={22} />
              <div>
                <h2>Deals</h2>
                <p>Edit each offer to change its city or Discover section.</p>
              </div>
            </div>
            <div className="admin-table">
              {visibleDeals.map((deal) => (
                <div className="admin-row" key={deal.id}>
                  <div>
                    <strong>{deal.title}</strong>
                    <span>Offer ID: {deal.id}</span>
                    <span>
                      {deal.business_name} · {deal.category} ·{" "}
                      {OFFER_CTA_LABELS[deal.cta_type || "use_deal"]} · {markets.find(market => market.id === deal.market_id)?.label ?? deal.market_id}
                    </span>
                  </div>
                  <span
                    className={`admin-status ${deal.published ? "live" : ""}`}
                  >
                    {offerSection(deal.published, deal.coming_soon)}
                  </span>
                  <div className="admin-row-actions">
                    <Link className="action action-soft" to={`/admin/deals/${encodeURIComponent(deal.id)}/edit`}>Edit Offer</Link>
                    <button
                      className="action action-soft"
                      onClick={() => setPreview(deal)}
                    >
                      Preview
                    </button>
                    <button
                      className="action action-soft"
                      onClick={() => void togglePublished(deal)}
                    >
                      {deal.published ? "Hide Offer" : "Publish Offer"}
                    </button>
                  </div>
                </div>
              ))}
              {!contentLoading && !visibleDeals.length && (
                <p className="admin-empty" role="status">
                  {searchingCatalog ? "No matching deals." : "No deals loaded yet."}
                </p>
              )}
            </div>
          </section>
        </>
      )}
      {preview && (
        <section className="admin-card admin-preview-panel">
          <div className="admin-card-heading">
            <Tag size={22} />
            <div>
              <h2>Preview</h2>
              <p>This is how the deal will appear to educators.</p>
            </div>
            <button
              className="action action-soft"
              onClick={() => setPreview(null)}
            >
              Close
            </button>
          </div>
          <AdminDealPreview deal={preview} image={preview.image_url} />
        </section>
      )}
      {view === "requests-messages" && <AdminOfferInterests invitesOnly />}
      {view === "requests-messages" && (
        <>
          <section className="admin-card admin-table-card">
            <div className="admin-card-heading">
              <Storefront size={22} />
              <div>
                <h2>Partner requests</h2>
                <p>Business interest submitted through the public site.</p>
              </div>
            </div>
            <div className="admin-table">
              {inquiries.map((item) => (
                <BusinessApplicationReview
                  key={item.id}
                  application={item}
                  onChanged={load}
                />
              ))}
              {!inquiries.length && (
                <p className="admin-empty">No partner requests yet.</p>
              )}
            </div>
          </section>
        </>
      )}
      {view === "overview" && (
        <>
          <section className="admin-card admin-table-card">
            <div className="admin-card-heading">
              <ShieldCheck size={22} />
              <div>
                <h2>Recent admin activity</h2>
                <p>Publishing actions are retained for accountability.</p>
              </div>
            </div>
            <div className="admin-table">
              {audit.map((item) => (
                <div className="admin-row" key={item.id}>
                  <div>
                    <strong>
                      {item.action} {item.entity_type}
                    </strong>
                    <span>
                      {item.entity_id} · {item.first_name} {item.last_name}
                    </span>
                  </div>
                  <span>{new Date(item.created_at).toLocaleString()}</span>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
      {view === "requests-messages" && <AdminLaunchPanel view="messages" />}
    </Page>
  )
}

function ActivationVipCardPage({ user }: { user: SessionUser }) {
  const [card, setCard] = useState<Card | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false)

  const loadCard = () =>
    api<{ card: Card }>("/me/vip-card")

      .then((result) => setCard(result.card))

      .catch((e) => setError(e.message))

  useEffect(() => {
    if (user.verified) void loadCard()
  }, [user.verified])

  const issueWalletPass = async () => {
    setBusy(true)

    setError("")

    try {
      const result = await post<{
        status: Card["walletStatus"]

        downloadUrl?: string | null
      }>("/me/wallet-pass")

      setCard((current) =>
        current
          ? {
              ...current,

              walletStatus: result.status,

              walletDownloadUrl:
                result.downloadUrl || current.walletDownloadUrl,
            }
          : current,
      )
    } catch (e) {
      setError((e as Error).message)

      await loadCard()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Page title="Your VIP Card" narrow>
      {!user.verified ? (
        <Empty
          title="Verification required"
          text="Confirm your email address before your personalized card is issued."
          action={
            <Link className="action action-gold" to="/verify">
              Verify Email Address
            </Link>
          }
        />
      ) : card ? (
        <>
          <section className="vip-card">
            <div className="card-brand">
              <Logo light />
              <span>VERIFIED EDUCATOR</span>
            </div>
            <div className="card-person">
              <small>MEMBER NAME</small>
              <strong>{card.teacherName}</strong>
              <small>MEMBER ID</small>
              <b>{card.member_id}</b>
            </div>
            <div className="card-footer">
              <span>Verified Educator</span>
              <span>Free for educators. Always.</span>
            </div>
          </section>
          <p className="card-help">
            Use Deal is the primary way to unlock participating offers. Your VIP
            Card remains available here as proof of educator status.
          </p>
          {card.walletDownloadUrl ? (
            <a
              className="action action-gold"
              href={card.walletDownloadUrl}
              target="_blank"
              rel="noreferrer"
            >
              Open Pass2U Card
            </a>
          ) : card.walletStatus === "not_configured" ? (
            <Notice>
              Pass2U card delivery will appear here once the provider is
              configured.
            </Notice>
          ) : (
            <Button
              disabled={busy || card.walletStatus === "pending"}
              onClick={() => void issueWalletPass()}
            >
              {busy || card.walletStatus === "pending"
                ? "Preparing Pass2U Card…"
                : card.walletStatus === "failed"
                  ? "Retry Pass2U Card"
                  : "Get Pass2U Card"}
            </Button>
          )}
        </>
      ) : (
        <p>Loading your personalized card…</p>
      )}
      {error && <Notice kind="error">{error}</Notice>}
    </Page>
  )
}

function ActivationProfilePage({
  onSignOut,
  refresh,
}: {
  onSignOut: () => Promise<void>
  refresh: RefreshSession
}) {
  const [profile, setProfile] = useState<Profile | null>(null),
    [records, setRecords] = useState<any[]>([]),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [editing, setEditing] = useState(false),
    [updatingEmail, setUpdatingEmail] = useState(false)

  const load = () =>
    Promise.all([
      api<{ profile: Profile }>("/me"),

      api<{ activations?: any[]; reports?: any[] }>("/me/activations").catch(
        () => ({ activations: [], reports: [] }),
      ),
    ])

      .then(([profileResult, activityResult]) => {
        setProfile(profileResult.profile)

        setRecords(activityResult.activations || activityResult.reports || [])
      })

      .catch((e) => setError(e.message))

  useEffect(() => {
    void load()
  }, [])

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    setError("")

    const data = new FormData(event.currentTarget)

    try {
      await patch("/me", {
        firstName: data.get("firstName"),

        lastName: data.get("lastName"),

        mobile: data.get("mobile") || null,

        city: data.get("city"),

        smsConsent: false,

        emailUpdates: profile?.email_updates ?? false,
        offersEmail: data.get('usePersonalEmail') === 'on' ? data.get('offersEmail') : null,
      })

      await load()
      await refresh()

      setEditing(false)

      setNotice("Personal information updated.")
    } catch (e) {
      setError((e as Error).message)
    }
  }

  const toggleEmailUpdates = async () => {
    if (!profile) return

    setUpdatingEmail(true)

    setError("")

    try {
      const emailUpdates = !profile.email_updates

      await patch("/me/email-updates", { emailUpdates })

      setProfile({ ...profile, email_updates: emailUpdates })

      setNotice(
        emailUpdates ? "Email updates are on." : "Email updates are off.",
      )
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setUpdatingEmail(false)
    }
  }

  if (!profile)
    return (
      <Page title="Teacher Profile">
        <p>Loading profile…</p>
        {error && <Notice kind="error">{error}</Notice>}
      </Page>
    )

  return (
    <Page title="Teacher Profile">
      <section className="profile-hero">
        <div className="avatar">
          {profile.first_name[0]}
          {profile.last_name[0]}
        </div>
        <div>
          <h2>
            {profile.first_name} {profile.last_name}
          </h2>
          <span
            className={`status ${
              profile.educator_verified_at ? "verified" : ""
            }`}
          >
            {profile.educator_verified_at
              ? "Verified Educator"
              : "Verification pending"}
          </span>
          <p>{profile.member_id}</p>
        </div>
      </section>
      <section className="stats">
        <div>
          <strong>{money(profile.estimated_savings_cents)}</strong>
          <span>Estimated savings</span>
        </div>
        <div>
          <strong>{records.length}</strong>
          <span>Deal activations</span>
        </div>
        <div>
          <strong>{profile.educator_verified_at ? "Active" : "Pending"}</strong>
          <span>Educator status</span>
        </div>
      </section>
      {notice && <Notice kind="success">{notice}</Notice>}
      {error && <Notice kind="error">{error}</Notice>}
      <section
        className="communication-status"
        aria-label="Communication preferences"
      >
        <p>Offers and RSVP confirmations go to <strong>{profile.offers_email || profile.work_email || profile.personal_email}</strong>. Change this in Edit Account Information.</p>
        <button
          className="email-update-control"
          type="button"
          aria-pressed={profile.email_updates}
          disabled={updatingEmail}
          onClick={() => void toggleEmailUpdates()}
        >
          <span>Email updates</span>
          <strong>
            {updatingEmail ? "Saving…" : profile.email_updates ? "On" : "Off"}
          </strong>
        </button>
      </section>
      {editing ? (
        <form className="profile-form form-grid" onSubmit={save}>
          <div className="two">
            <Field
              label="First name"
              name="firstName"
              defaultValue={profile.first_name}
              required
            />
            <Field
              label="Last name"
              name="lastName"
              defaultValue={profile.last_name}
              required
            />
          </div>
          <Field
            label="Email address"
            name="email"
            defaultValue={profile.work_email || profile.personal_email}
            type="email"
            readOnly
          />
          <PersonalOffersEmail initialEmail={profile.offers_email} />
          <Field
            label="Mobile number (optional)"
            name="mobile"
            defaultValue={profile.mobile || ""}
          />
          <ProfileCity initialCity={profile.city} />
          <Button type="submit">Save Changes</Button>
          <Button variant="soft" onClick={() => setEditing(false)}>
            Cancel
          </Button>
        </form>
      ) : (
        <div className="profile-actions">
          <Button variant="soft" onClick={() => setEditing(true)}>
            Edit Account Information
          </Button>
          <Link className="action action-soft" to="/vip-card">
            Show VIP Card
          </Link>
          <Link className="action action-soft" to="/support">
            Help &amp; Support
          </Link>
          <Link className="action action-soft" to="/partner">
            Partner With Us
          </Link>
          <Button
            variant="soft"
            onClick={async () => {
              setError("")

              try {
                await post("/me/unsubscribe")

                await load()

                setNotice("You have been unsubscribed from email updates.")
              } catch (e) {
                setError((e as Error).message)
              }
            }}
          >
            Unsubscribe
          </Button>
          <Button variant="danger" onClick={() => void onSignOut()}>
            Sign Out
          </Button>
        </div>
      )}
      <section className="history">
        <h2>Deal activation history</h2>
        {records.length ? (
          records.map((record) => (
            <div className="history-row" key={record.id}>
              <span>
                <b>
                  {record.business_name ||
                    record.businessName ||
                    "TeachersVIP offer"}
                </b>
                <small>
                  {new Date(
                    record.activated_at || record.created_at || Date.now(),
                  ).toLocaleDateString()}
                </small>
              </span>
              <strong>Verified activation</strong>
            </div>
          ))
        ) : (
          <p>
            No deal activations yet. Activate an offer on-site to see it here.
          </p>
        )}
      </section>
    </Page>
  )
}

function ActivationSupport() {
  const [query, setQuery] = useState(""),
    [open, setOpen] = useState(0)

  const faqs = [
    {
      question: "How do I activate an in-person offer?",

      answer:
        "Open a deal, choose the participating location, and tap Use Deal. TeachersVIP requests your location and unlocks the offer only when you are within the approved business radius.",
    },

    {
      question: "What does Location Verified mean?",

      answer:
        "It means TeachersVIP confirmed a current location signal near the selected business and recorded a Verified On-Site Deal Activation. It does not confirm a completed purchase.",
    },

    {
      question: "How do online offers work?",

      answer:
        "Online offers use the same controlled activation flow without requesting geolocation. The activation is recorded as online offer access.",
    },

    {
      question: "What email can I use for verification?",

      answer:
        "Use any valid email address. During the pilot, confirming ownership is enough; educator-only domain checks can be activated later, sending shared, personal, and unknown domains to manual review.",
    },

    {
      question: "Is the VIP Card still available?",

      answer:
        "Yes. Your VIP Card remains in navigation as proof of educator status, while Use Deal is the primary way to track offer activations.",
    },
  ]

  const shown = faqs.filter((item) =>
    `${item.question} ${item.answer}`

      .toLowerCase()

      .includes(query.toLowerCase()),
  )

  return (
    <Page title="Help & Support" narrow>
      <section className="support-intro">
        <div className="support-icon">
          <Question size={30} weight="duotone" />
        </div>
        <div>
          <h2>How can we help?</h2>
          <p>
            Answers for verification, educator status, and verified deal
            activations.
          </p>
        </div>
      </section>
      <label className="search-wrap support-search">
        <MagnifyingGlass size={20} />
        <input
          aria-label="Search help topics"
          placeholder="Search help topics"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <section className="faq-list">
        {shown.map((item, index) => {
          const expanded = open === index && !query

          return (
            <article
              className={`faq ${expanded ? "open" : ""}`}
              key={item.question}
            >
              <button
                aria-expanded={expanded}
                onClick={() => setOpen(expanded ? -1 : index)}
              >
                <span>{item.question}</span>
                <span aria-hidden="true">+</span>
              </button>
              {(expanded || query) && <p>{item.answer}</p>}
            </article>
          )
        })}
      </section>
      {!shown.length && (
        <Empty
          title="No matching help topic"
          text="Try a shorter search phrase."
        />
      )}
      <section className="support-partner">
        <div>
          <small>FOR BUSINESSES</small>
          <h3>Want to offer an educator perk?</h3>
          <p>
            Submit every location, your POS system, redemption method, usage
            limits, and tracking preference.
          </p>
        </div>
        <Link className="action action-gold" to="/partner">
          Partner With Us
        </Link>
      </section>
    </Page>
  )
}


function AdminOperationsPage({ view }: { view: string }) {
  const [loading, setLoading] = useState(true)

  const [queue, setQueue] = useState<VerificationCase[]>([]),
    [metrics, setMetrics] = useState({
      verifiedOnSiteActivations: 0,

      uniqueEducators: 0,

      repeatUsage: 0,

      onlineOfferAccesses: 0,

      deniedOnSiteAttempts: 0,
    }),
    [activity, setActivity] = useState<ActivationMetric[]>([]),
    [activationFilters, setActivationFilters] = useState<ActivationFilterState>(
      {
        dateFrom: "",

        dateTo: "",

        businessId: "",

        locationId: "",
      },
    ),
    [activationFilterOptions, setActivationFilterOptions] =
      useState<ActivationAnalytics["filters"]>({
        businesses: [],

        locations: [],
      }),
    [reviewNotes, setReviewNotes] = useState<Record<string, string>>({}),
    [verificationErrors, setVerificationErrors] = useState<Record<string, string>>({}),
    [verificationMessage, setVerificationMessage] = useState(""),
    [verificationBusy, setVerificationBusy] = useState<Record<string, boolean>>({}),
    [creatorSubmissions, setCreatorSubmissions] =
      useState<CreatorNetworkSubmission[]>([]),
    [creatorFilterOptions, setCreatorFilterOptions] =
      useState<CreatorNetworkFilters>({
        cities: [],

        platforms: [],

        niches: [],

        followerRanges: [],
      }),
    [creatorFilters, setCreatorFilters] = useState<CreatorNetworkFilterState>({
      city: "",

      platform: "",

      niche: "",

      followerRange: "",

      status: "",
    }),
    [creatorUpdateId, setCreatorUpdateId] = useState<string | null>(null),
    [businessReviews, setBusinessReviews] = useState<AdminBusinessReview[]>([]),
    [reviewFilter, setReviewFilter] =
      useState<"" | AdminBusinessReview["status"]>("pending"),
    [reviewUpdateId, setReviewUpdateId] = useState<string | null>(null),
    [error, setError] = useState(""),
    [message, setMessage] = useState("")

  const loadCreators = async (filters = creatorFilters) => {
    const query = new URLSearchParams()

    Object.entries(filters).forEach(([key, value]) => {
      if (value) query.set(key, value)
    })

    const result = await api<{
      submissions: CreatorNetworkSubmission[]

      filters: CreatorNetworkFilters
    }>(`/admin/creator-network${query.size ? `?${query.toString()}` : ""}`)

    setCreatorSubmissions(result.submissions)

    setCreatorFilterOptions(result.filters)
  }

  const loadActivationAnalytics = async (filters = activationFilters) => {
    const query = new URLSearchParams()

    Object.entries(filters).forEach(([key, value]) => {
      if (value) query.set(key, value)
    })

    const result = await api<ActivationAnalytics>(
      `/admin/activation-analytics${query.size ? `?${query.toString()}` : ""}`,
    )

    setMetrics({
      verifiedOnSiteActivations: result.metrics.verified_on_site_activations,

      uniqueEducators: result.metrics.unique_educators,

      repeatUsage: result.metrics.repeat_usage,

      onlineOfferAccesses: result.metrics.online_offer_accesses,

      deniedOnSiteAttempts: result.metrics.denied_on_site_attempts,
    })

    setActivity(result.activity)

    setActivationFilterOptions(result.filters)
  }

  const loadBusinessReviews = async (status = reviewFilter) => {
    const query = status ? `?status=${encodeURIComponent(status)}` : ""

    const result = await api<{ reviews: AdminBusinessReview[] }>(
      `/admin/business-reviews${query}`,
    )

    setBusinessReviews(result.reviews)
  }

  const load = async () => {
    try {
      const result = await api<{
        verificationQueue?: VerificationCase[]
        metrics?: Partial<typeof metrics>
        activationMetrics?: ActivationMetric[]
      }>("/admin/overview")

      setQueue(result.verificationQueue || [])

      setMetrics((current) => ({ ...current, ...result.metrics }))

      setActivity(result.activationMetrics || [])


      await Promise.all([
        loadCreators(),
        loadActivationAnalytics(),
        loadBusinessReviews(),
      ])
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const changeCreatorFilter = (
    key: keyof CreatorNetworkFilterState,

    value: CreatorNetworkFilterState[keyof CreatorNetworkFilterState],
  ) => {
    const next = { ...creatorFilters, [key]: value }

    setCreatorFilters(next)

    void loadCreators(next).catch((e) => setError((e as Error).message))
  }

  const changeActivationFilter = (
    key: keyof ActivationFilterState,

    value: string,
  ) => {
    const next = { ...activationFilters, [key]: value }

    if (key === "businessId") next.locationId = ""

    setActivationFilters(next)

    void loadActivationAnalytics(next).catch((e) =>
      setError((e as Error).message),
    )
  }

  const updateCreatorStatus = async (
    submission: CreatorNetworkSubmission,

    status: CreatorNetworkSubmission["status"],
  ) => {
    setCreatorUpdateId(submission.id)

    setError("")

    try {
      await patch(`/admin/creator-network/${submission.id}`, { status })

      setMessage(`Creator submission marked ${status.replace(/_/g, " ")}.`)

      await loadCreators()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setCreatorUpdateId(null)
    }
  }

  const updateBusinessReview = async (
    review: AdminBusinessReview,

    status: "approved" | "rejected",
  ) => {
    setReviewUpdateId(review.id)

    setError("")

    try {
      await patch(`/admin/business-reviews/${review.id}`, { status })

      setMessage(`Business feedback ${status}.`)

      await loadBusinessReviews()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setReviewUpdateId(null)
    }
  }

  const reviewVerification = async (
    item: VerificationCase,

    action: "approve" | "reject" | "request_information",
  ) => {
    const notes = (reviewNotes[item.id] || "").trim()

    if (notes.length < 2) {
      setVerificationErrors((current) => ({ ...current, [item.id]: "Enter at least 2 characters in review notes before making a decision." }))

      return
    }

    setVerificationErrors((current) => ({ ...current, [item.id]: "" }))
    setVerificationMessage("")
    setVerificationBusy((current) => ({ ...current, [item.id]: true }))

    try {
      await patch(`/admin/verifications/${item.id}`, { action, notes })

      setVerificationMessage(
        action === "approve"
          ? `Educator eligibility approved for ${item.email}. The account is now listed under Educators; any event RSVP is unchanged.`
          : `Educator verification for ${item.email} ${
              action === "reject"
                ? "rejected"
                : "kept in review with an information request"
        }.`,
      )

      setReviewNotes((current) => ({ ...current, [item.id]: "" }))
      if (action !== "request_information") setQueue((current) => current.filter((entry) => entry.id !== item.id))
    } catch (e) {
      setVerificationErrors((current) => ({ ...current, [item.id]: (e as Error).message || "Unable to save the decision. Please try again." }))
    } finally {
      setVerificationBusy((current) => ({ ...current, [item.id]: false }))
    }
  }

  return (
    <Page
      title={
        ADMIN_SECTIONS.find((section) => section.path === view)?.label ||
        "Admin"
      }
    >
      <AdminNavigation section={view} />
      {loading && (
        <p className="admin-empty" role="status">
          Loading admin information…
        </p>
      )}
      {error && <Notice kind="error">{error}</Notice>}
      {message && <Notice kind="success">{message}</Notice>}
      {view === "activity" && (
        <>
          <section className="admin-card activation-analytics-card">
            <div className="admin-card-heading">
              <MapPin size={22} />
              <div>
                <h2>Activation reporting filters</h2>
                <p>
                  Filter verified on-site activations by date, business, and
                  location. Online accesses and denied attempts remain separate.
                </p>
              </div>
            </div>
            <div className="activation-analytics-filters">
              <label className="field">
                <span>From</span>
                <input
                  type="date"
                  value={activationFilters.dateFrom}
                  onChange={(event) =>
                    changeActivationFilter("dateFrom", event.target.value)
                  }
                />
              </label>
              <label className="field">
                <span>To</span>
                <input
                  type="date"
                  value={activationFilters.dateTo}
                  onChange={(event) =>
                    changeActivationFilter("dateTo", event.target.value)
                  }
                />
              </label>
              <label className="field">
                <span>Business</span>
                <select
                  value={activationFilters.businessId}
                  onChange={(event) =>
                    changeActivationFilter("businessId", event.target.value)
                  }
                >
                  <option value="">All businesses</option>
                  {activationFilterOptions.businesses.map((business) => (
                    <option key={business.id} value={business.id}>
                      {business.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Location</span>
                <select
                  value={activationFilters.locationId}
                  onChange={(event) =>
                    changeActivationFilter("locationId", event.target.value)
                  }
                >
                  <option value="">All locations</option>
                  {activationFilterOptions.locations
                    .filter(
                      (location) =>
                        !activationFilters.businessId ||
                        location.business_id === activationFilters.businessId,
                    )
                    .map((location) => (
                      <option key={location.id} value={location.id}>
                        {location.name}
                      </option>
                    ))}
                </select>
              </label>
            </div>
          </section>
        </>
      )}
      {view === "activity" && (
        <>
          <section className="stats">
            <div>
              <strong>{metrics.verifiedOnSiteActivations}</strong>
              <span>VERIFIED ON-SITE DEAL ACTIVATIONS</span>
            </div>
            <div>
              <strong>{metrics.uniqueEducators}</strong>
              <span>UNIQUE EDUCATORS</span>
            </div>
            <div>
              <strong>{metrics.repeatUsage}</strong>
              <span>REPEAT USAGE</span>
            </div>
            <div>
              <strong>{metrics.onlineOfferAccesses}</strong>
              <span>ONLINE OFFER ACCESSES</span>
            </div>
            <div>
              <strong>{metrics.deniedOnSiteAttempts}</strong>
              <span>DENIED ON-SITE ATTEMPTS</span>
            </div>
          </section>
        </>
      )}
      {view === "educators" && <AdminApprovedEducators />}
      {view === "verification-review" && (
        <section className="admin-card admin-table-card">
            <div className="admin-card-heading">
              <ShieldCheck size={22} />
              <div>
                <h2>Pending educator eligibility reviews</h2>
                <p>
                  These members have confirmed their email and need educator review. Approval unlocks educator access; it does not submit or approve an event RSVP. Approved accounts appear under Educators. An RSVP appears only after the member confirms it on the event page.
                </p>
                <Link className="back-link" to="/admin/educators">Open approved educators</Link>
                <Link className="back-link" to="/admin/rsvps">Open event RSVPs</Link>
              </div>
            </div>
            {verificationMessage && <Notice kind="success">{verificationMessage}</Notice>}
            <div className="admin-table">
              {queue.map((item) => (
                <div
                  className="admin-row verification-review-row"
                  key={item.id}
                >
                  <div>
                    <strong>{item.email}</strong>
                    <span>
                      {item.role} · {item.domain}
                    </span>
                    <span>
                      {item.reason ||
                        item.classification ||
                        "Manual review required"}
                      {item.source ? ` · ${item.source}` : ""}
                    </span>
                  </div>
                  <span className="admin-status">{item.status}</span>
                  <label className="field admin-review-notes">
                    <span>Review notes (required)</span>
                    <textarea
                      aria-invalid={Boolean(verificationErrors[item.id])}
                      aria-describedby={verificationErrors[item.id] ? `verification-error-${item.id}` : undefined}
                      maxLength={2000}
                      value={reviewNotes[item.id] || ""}
                      onChange={(event) => {
                        setReviewNotes((current) => ({
                          ...current,

                          [item.id]: event.target.value,
                        }))
                        setVerificationErrors((current) => ({ ...current, [item.id]: "" }))
                      }}
                      placeholder="Record the evidence and reason for this decision"
                    />
                    {verificationErrors[item.id] && <span id={`verification-error-${item.id}`} className="verification-error" role="alert">{verificationErrors[item.id]}</span>}
                  </label>
                  <div className="admin-review-actions">
                    <button
                      className="action action-gold"
                      disabled={verificationBusy[item.id]}
                      onClick={() => void reviewVerification(item, "approve")}
                    >
                      Approve educator
                    </button>
                    <button
                      className="action action-soft"
                      disabled={verificationBusy[item.id]}
                      onClick={() =>
                        void reviewVerification(item, "request_information")
                      }
                    >
                      Request information
                    </button>
                    <button
                      className="action action-danger"
                      disabled={verificationBusy[item.id]}
                      onClick={() => void reviewVerification(item, "reject")}
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))}
              {!queue.length && (
                <p className="admin-empty">No pending verification cases.</p>
              )}
            </div>
          </section>
      )}
      {view === "activity" && (
        <>
          <section className="admin-card admin-table-card">
            <div className="admin-card-heading">
              <MapPin size={22} />
              <div>
                <h2>Activity by business and location</h2>
                <p>
                  Successful in-person proximity checks only. Repeat usage is
                  every successful activation after an educator’s first at that
                  business and location in the selected period.
                </p>
              </div>
            </div>
            <div className="admin-table">
              {activity.map((item) => (
                <div
                  className="admin-row"
                  key={`${item.business_name}-${item.location_name || "all"}`}
                >
                  <div>
                    <strong>{item.business_name}</strong>
                    <span>{item.location_name || "All locations"}</span>
                  </div>
                  <span>
                    {item.activations} activations · {item.unique_educators}{" "}
                    unique · {item.repeat_usage} repeat
                  </span>
                </div>
              ))}
              {!activity.length && (
                <p className="admin-empty">
                  No verified on-site activations yet.
                </p>
              )}
            </div>
          </section>
        </>
      )}
      {view === "reviews-reports" && (
        <>
          <section className="admin-card admin-table-card">
            <div className="admin-card-heading">
              <Star size={22} weight="fill" />
              <div>
                <h2>Business review moderation</h2>
                <p>
                  Feedback follows a successful offer activation, is reviewed
                  before public display, and never confirms a purchase.
                </p>
              </div>
              <select
                className="admin-heading-filter"
                value={reviewFilter}
                onChange={(event) => {
                  const status = event.target
                    .value as "" | AdminBusinessReview["status"]

                  setReviewFilter(status)

                  void loadBusinessReviews(status).catch((e) =>
                    setError((e as Error).message),
                  )
                }}
              >
                <option value="">All statuses</option>
                <option value="pending">Pending</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>
            <div className="business-review-admin-list">
              {businessReviews.map((review) => (
                <article className="business-review-admin" key={review.id}>
                  <div>
                    <strong>{review.business_name}</strong>
                    <span>
                      {review.first_name} {review.last_name} · {review.rating}/5
                      ·{" "}
                      {review.activation_type === "verified_on_site"
                        ? "verified on-site activation"
                        : "online offer access"}
                    </span>
                    <p>{review.review_text}</p>
                  </div>
                  <span
                    className={`creator-status creator-status-${
                      review.status === "pending"
                        ? "new"
                        : review.status === "approved"
                          ? "contacted"
                          : "archived"
                    }`}
                  >
                    {review.status}
                  </span>
                  {review.status !== "rejected" && (
                    <div className="admin-review-actions">
                      {review.status === "pending" && (
                        <button
                          className="action action-gold"
                          disabled={reviewUpdateId === review.id}
                          onClick={() =>
                            void updateBusinessReview(review, "approved")
                          }
                        >
                          Approve
                        </button>
                      )}
                      <button
                        className="action action-danger"
                        disabled={reviewUpdateId === review.id}
                        onClick={() =>
                          void updateBusinessReview(review, "rejected")
                        }
                      >
                        {review.status === "approved"
                          ? "Remove review"
                          : "Reject"}
                      </button>
                    </div>
                  )}
                </article>
              ))}
              {!businessReviews.length && (
                <p className="admin-empty">
                  No business feedback matches this status.
                </p>
              )}
            </div>
          </section>
        </>
      )}
      {view === "creator-network" && (
        <>
          <section className="admin-card admin-table-card creator-admin-card">
            <div className="admin-card-heading">
              <UserCircle size={22} />
              <div>
                <h2>Teacher Creator Network</h2>
                <p>
                  Private interest submissions only. This does not create a
                  business campaign or creator commitment.
                </p>
              </div>
            </div>
            <div
              className="creator-admin-filters"
              aria-label="Filter creator submissions"
            >
              <label className="field">
                <span>City</span>
                <select
                  value={creatorFilters.city}
                  onChange={(event) =>
                    changeCreatorFilter("city", event.target.value)
                  }
                >
                  <option value="">All cities</option>
                  {creatorFilterOptions.cities.map((city) => (
                    <option key={city} value={city}>
                      {city}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Platform</span>
                <select
                  value={creatorFilters.platform}
                  onChange={(event) =>
                    changeCreatorFilter("platform", event.target.value)
                  }
                >
                  <option value="">All platforms</option>
                  {creatorFilterOptions.platforms.map((platform) => (
                    <option key={platform} value={platform}>
                      {platform}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Niche</span>
                <select
                  value={creatorFilters.niche}
                  onChange={(event) =>
                    changeCreatorFilter("niche", event.target.value)
                  }
                >
                  <option value="">All niches</option>
                  {creatorFilterOptions.niches.map((niche) => (
                    <option key={niche} value={niche}>
                      {niche}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Audience size</span>
                <select
                  value={creatorFilters.followerRange}
                  onChange={(event) =>
                    changeCreatorFilter("followerRange", event.target.value)
                  }
                >
                  <option value="">All audience sizes</option>
                  {creatorFilterOptions.followerRanges.map((range) => (
                    <option key={range} value={range}>
                      {range}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Status</span>
                <select
                  value={creatorFilters.status}
                  onChange={(event) =>
                    changeCreatorFilter(
                      "status",
                      event.target.value as CreatorNetworkFilterState["status"],
                    )
                  }
                >
                  <option value="">All statuses</option>
                  <option value="new">New</option>
                  <option value="contacted">Contacted</option>
                  <option value="archived">Archived</option>
                </select>
              </label>
            </div>
            <div className="creator-submission-list">
              {creatorSubmissions.map((submission) => (
                <article className="creator-submission" key={submission.id}>
                  <div className="creator-submission-heading">
                    <div>
                      <strong>{submission.full_name}</strong>
                      <span>
                        {submission.city} · {submission.educator_email}
                      </span>
                    </div>
                    <span
                      className={`creator-status creator-status-${submission.status}`}
                    >
                      {submission.status}
                    </span>
                  </div>
                  <dl>
                    <div>
                      <dt>Contact</dt>
                      <dd>{submission.contact_information}</dd>
                    </div>
                    <div>
                      <dt>Platforms</dt>
                      <dd>{submission.platforms.join(" · ")}</dd>
                    </div>
                    <div>
                      <dt>Audience</dt>
                      <dd>{submission.follower_range}</dd>
                    </div>
                    <div>
                      <dt>Niches</dt>
                      <dd>{submission.content_niches.join(" · ")}</dd>
                    </div>
                    <div>
                      <dt>Social handles</dt>
                      <dd>{submission.social_handles}</dd>
                    </div>
                    <div>
                      <dt>Interested in</dt>
                      <dd>{submission.opportunity_interests.join(" · ")}</dd>
                    </div>
                    <div className="creator-sample">
                      <dt>Sample content</dt>
                      <dd>{submission.sample_content}</dd>
                    </div>
                  </dl>
                  <div className="creator-submission-actions">
                    <small>
                      Submitted{" "}
                      {new Date(submission.created_at).toLocaleDateString()}
                    </small>
                    <select
                      aria-label={`Status for ${submission.full_name}`}
                      value={submission.status}
                      disabled={creatorUpdateId === submission.id}
                      onChange={(event) =>
                        void updateCreatorStatus(
                          submission,
                          event.target
                            .value as CreatorNetworkSubmission["status"],
                        )
                      }
                    >
                      <option value="new">New</option>
                      <option value="contacted">Contacted</option>
                      <option value="archived">Archived</option>
                    </select>
                  </div>
                </article>
              ))}
              {!creatorSubmissions.length && (
                <p className="admin-empty">
                  No Creator Network submissions match these filters.
                </p>
              )}
            </div>
          </section>
        </>
      )}
      {view === "activity" && (
        <>
          <AdminOfferInterests />
          <AdminLaunchPanel view="analytics" />
        </>
      )}
      {view === "reviews-reports" && <AdminLaunchPanel view="reports" />}
    </Page>
  )
}

function AdminRouter({ userId }: { userId: string }) {
  const pathname = useLocation().pathname

  const view = pathname.slice("/admin/".length)

  if (pathname === "/admin" || pathname === "/admin/")
    return <Navigate to="/admin/overview" replace />

  if (view === "cities") return <Page title="Manage Cities"><AdminNavigation section="businesses-deals" /><AdminDiscoverCities /></Page>

  if (view === "businesses/new")
    return <AdminPage key={view} userId={userId} view="add-business" />

  const businessRoute = view.match(/^businesses\/([^/]+)(\/edit)?$/)
  if (businessRoute)
    return <Page title={businessRoute[2] ? "Edit Business" : "View Business"}>
      <AdminNavigation section="businesses-deals" />
      <AdminBusiness key={view} id={decodeURIComponent(businessRoute[1])} editing={Boolean(businessRoute[2])} />
    </Page>
  if (view === "deals/new")
    return <AdminPage key={view} userId={userId} view="create-deal" />

  const offerRoute = view.match(/^deals\/([^/]+)\/edit$/)
  if (offerRoute)
    return <Page title="Edit Offer">
      <AdminNavigation section="businesses-deals" />
      <AdminOfferEditor key={view} id={decodeURIComponent(offerRoute[1])} copyOnly />
    </Page>

  if (view === "locations/new")
    return (
      <Page title="Add Location">
        <AdminNavigation section="businesses-deals" />
        <AddLocationContent />
      </Page>
    )

  if (view === "rsvps")
    return <Page title="RSVPs">
      <AdminNavigation section="rsvps" />
      <AdminOfferInterests rsvpsOnly />
      <AdminUnassignedRegistrations />
    </Page>

  if (view === "catering")
    return <Page title="Catering">
      <AdminNavigation section="catering" />
      <AdminCatering />
    </Page>

  if (["overview", "businesses-deals", "requests-messages"].includes(view))
    return <AdminPage key={view} userId={userId} view={view} />

  if (
    ["educators", "verification-review", "activity", "reviews-reports", "creator-network"].includes(
      view,
    )
  )
    return <AdminOperationsPage key={view} view={view} />

  return <Navigate to="/admin" replace />
}

function AppRoutes() {
  const [loading, setLoading] = useState(true),
    [user, setUser] = useState<SessionUser | null>(null),
    navigate = useNavigate(),
    routeLocation = useLocation()

  const refresh = useCallback(async () => {
    try {
      const r = await api<{ user: SessionUser | null }>("/auth/session")

      setUser(r.user)

      return r.user
    } catch {
      setUser(null)

      return null
    }
  }, [])

  useEffect(() => {
    refresh().finally(() => setLoading(false))
  }, [refresh])

  const signOut = async (destination = "/sign-in") => {
    await post("/auth/sign-out")

    setUser(null)

    navigate(destination, { replace: true })
  }

  if (loading)
    return (
      <div className="splash">
        <Logo light />
        <span>Loading TeachersVIP…</span>
      </div>
    )

  if (/^\/deals\/?$/i.test(routeLocation.pathname) && !(user?.verified || user?.is_demo || user?.is_superadmin))
    return (
      <div className="public-offer-page">
        <div className="public-offer-header"><PublicHeader verificationPending={Boolean(user)} /></div>
        <Discover user={null} />
        <SiteFooter />
      </div>
    )

  if (
    user &&
    !user.is_superadmin &&
    !user.is_demo &&
    !user.verified &&
    ![
      "/verify",
      "/about",
      "/contact",
      "/support",
      "/privacy",
      "/terms",
      "/unsubscribe",
    ].includes(routeLocation.pathname) &&
    !(user.verification_status !== "manual_review" && routeLocation.pathname === "/creator-network")
  )
    return <Navigate to={`/verify?returnTo=${encodeURIComponent(routeLocation.pathname.startsWith('/deals/') ? routeLocation.pathname : '/vip-card')}`} replace />

  if (routeLocation.pathname === "/youre-on-the-list") {
    if (user?.is_superadmin) return <Navigate to="/admin" replace />
    return user?.verified ? <Navigate to="/vip-card" replace /> : <Navigate to="/verify?returnTo=%2Fvip-card" replace />
  }

  return user ? (
    <Shell user={user} onSignOut={() => signOut()}>
      <Routes>
        <Route path="/sign-in" element={<Navigate to={requestedMemberDestination(routeLocation.search) || (user.is_demo ? '/deals' : pendingOfferDestination())} replace />} />
        <Route
          path="/verify"
          element={<Verify user={user} refresh={refresh} onSignOut={() => signOut("/")} />}
        />
        <Route path="/deals" element={<Discover user={user} />} />
        <Route path="/catering" element={<Page title="Catering"><Catering user={user} /></Page>} />
        <Route
          path="/deals/:id"
          element={<DealDetail user={user} />}
        />
        <Route path="/saved" element={<Saved />} />
        <Route path="/rsvp/:id" element={<Page title="Manage your RSVP"><ManageRsvp user={user} /></Page>} />
        <Route
          path="/vip-card"
          element={user.is_demo ? <Page title="VIP Card"><Notice>Demo preview does not issue an educator VIP card. Verified educators can access their card here.</Notice></Page> : <ActivationVipCardPage user={user} />}
        />
        <Route
          path="/profile"
          element={user.is_demo ? <Page title="Demo Preview"><p>Shared preview account: {user.personal_email}</p><p>Educators can manage their personal information, email preferences and membership here.</p><Button onClick={() => void signOut()}>Sign out</Button></Page> : <ActivationProfilePage onSignOut={() => signOut()} refresh={refresh} />}
        />
        <Route path="/support" element={<ActivationSupport />} />
        <Route path="/contact" element={<ContactPage embedded />} />
        <Route path="/about" element={<AboutPage embedded />} />
        <Route path="/unsubscribe" element={<UnsubscribePage embedded />} />
        <Route
          path="/privacy"
          element={<InformationPage kind="privacy" embedded />}
        />
        <Route
          path="/terms"
          element={<InformationPage kind="terms" embedded />}
        />
        <Route
          path="/creator-network"
          element={<CreatorNetworkPage user={user} />}
        />
        <Route path="/partner" element={<StructuredPartner />} />
        <Route
          path="/admin/*"
          element={
            user.is_superadmin ? (
              <AdminRouter userId={user.id} />
            ) : (
              <Navigate to="/deals" replace />
            )
          }
        />
        <Route path="*" element={<Navigate to="/deals" replace />} />
      </Routes>
    </Shell>
  ) : (
    <Routes>
      <Route path="/" element={<PublicHome />} />
      <Route path="/partner" element={<PublicPartner />} />
      <Route path="/creator-network" element={<CreatorNetworkPage />} />
      <Route path="/contact" element={<ContactPage />} />
      <Route path="/about" element={<AboutPage />} />
      <Route path="/unsubscribe" element={<UnsubscribePage />} />
      <Route
        path="/support"
        element={
          <>
            <ActivationSupport />
            <SiteFooter />
          </>
        }
      />
      <Route path="/privacy" element={<InformationPage kind="privacy" />} />
      <Route path="/terms" element={<InformationPage kind="terms" />} />
      <Route path="/verify" element={<PublicVerify />} />
      <Route
        path="/youre-on-the-list"
        element={<Navigate to="/sign-in" replace />}
      />
      <Route path="/create-account" element={<Register refresh={refresh} />} />
      <Route
        path="/admin-register"
        element={<AdminRegister refresh={refresh} />}
      />
      <Route path="/sign-in" element={<SignIn refresh={refresh} />} />
      <Route path="/rsvp/:id" element={<div className="public-site"><PublicHeader /><Page title="Manage your RSVP"><ManageRsvp user={null} /></Page><SiteFooter /></div>} />
      <Route
        path="/deals/:id"
        element={<Navigate to={`/sign-in?returnTo=${encodeURIComponent(routeLocation.pathname.replace(/\/$/, ""))}`} replace />}
      />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <DiscoverCitiesProvider><AppRoutes /></DiscoverCitiesProvider>
    </BrowserRouter>
  )
}
