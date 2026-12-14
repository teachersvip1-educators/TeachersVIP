import { ArrowRight, ArrowSquareOut, MapPin } from "@phosphor-icons/react"
import { Link } from "react-router-dom"
import type { PublicOffer, PublicOfferPreview } from "../shared/public-offer"

export function publicOfferPath(offer: PublicOfferPreview) {
  return `/deals/public-${offer.id}`
}

export function PublicOfferArtwork({
  offer,
  detail = false,
  alt = "",
  showBanner = true,
}: {
  offer: PublicOfferPreview
  detail?: boolean
  alt?: string
  showBanner?: boolean
}) {
  const artworkVersion = offer.id === "norwegian-cruise-line" ? "?v=2" : ""
  return (
    <div className={detail ? "deal-detail-media" : "deal-image public-offer-image"}>
      {showBanner && <span className="public-offer-banner">{offer.featured ? "Featured Public Offer" : "Public Offer"}</span>}
      <img
        src={`/public-offers/${offer.id}.jpg${artworkVersion}`}
        alt={alt}
        width={1280}
        height={720}
        loading={detail ? "eager" : "lazy"}
      />
    </div>
  )
}

export default function PublicOfferCard({ offer, preview }: { offer: PublicOfferPreview | PublicOffer; preview: boolean }) {
  return (
    <article className="deal-card">
      <Link to={publicOfferPath(offer)}>
        <PublicOfferArtwork offer={offer} />
        <div className="deal-copy">
          <small>{offer.category}</small>
          <h2>{offer.businessName}</h2>
          <strong>{offer.title}</strong>
          {!preview && "details" in offer && <p>{offer.details}</p>}
          <div className="deal-meta">
            <span><MapPin size={15} weight="fill" aria-hidden="true" /> {offer.location}</span>
          </div>
        </div>
        {preview && <span className="deal-preview-action">See more <ArrowRight size={14} aria-hidden="true" /></span>}
      </Link>
    </article>
  )
}

export function PublicOfferDetails({ offer }: { offer: PublicOffer }) {
  return (
    <section className="deal-detail">
      <PublicOfferArtwork offer={offer} detail />
      <div className="detail-copy">
        <h2>{offer.title}</h2>
        <p className="business-address">{offer.location}</p>
        <p>{offer.details}</p>
        <p>Redeem directly with the offer provider.</p>
        <div className="flow-actions">
          <a className="action action-navy" href={offer.providerUrl} target="_blank" rel="noreferrer">
            {offer.providerLabel ?? "View provider offer details"} <ArrowSquareOut size={18} aria-hidden="true" />
          </a>
        </div>
      </div>
    </section>
  )
}
