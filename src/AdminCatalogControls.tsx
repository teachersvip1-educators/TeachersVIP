import { useState, type FormEvent } from "react"
import { useNavigate } from "react-router-dom"
import { api } from "./lib/api"

type Placement = { published: boolean; comingSoon: boolean }

export function offerPlacement(value: FormDataEntryValue | null): Placement {
  return { published: value !== "hidden", comingSoon: value === "coming-soon" }
}

export function offerSection(published: boolean, comingSoon: boolean) {
  return published ? (comingSoon ? "Coming Soon" : "Available Deals") : "Hidden"
}

export function OfferSectionSelect({ published = true, comingSoon = false, onChange }: Partial<Placement> & { onChange?: (placement: Placement) => void }) {
  return <label className="field"><span>Discover section</span>
    <select name="placement" onChange={event => onChange?.(offerPlacement(event.target.value))} defaultValue={!published ? "hidden" : comingSoon ? "coming-soon" : "available"}>
      <option value="available">Available Deals</option>
      <option value="coming-soon">Coming Soon</option>
      <option value="hidden">Hidden</option>
    </select>
  </label>
}

export function DeleteCatalogEntry({ id, name, kind, disabled }: { id: string; name: string; kind: "business" | "offer"; disabled?: boolean }) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  async function remove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const confirmation = new FormData(event.currentTarget).get("confirmation")
    if (busy || confirmation !== "DELETE") return
    setBusy(true)
    setError("")
    try {
      const collection = kind === "business" ? "businesses" : "deals"
      await api(`/admin/${collection}/${encodeURIComponent(id)}`, {
        method: "DELETE", body: JSON.stringify({ confirmation }),
      })
      navigate("/admin/businesses-deals", { replace: true, state: { deleted: name } })
    } catch (reason) {
      setError((reason as Error).message)
      setBusy(false)
    }
  }

  return <details className="admin-catalog-delete">
    <summary>Delete {kind}</summary>
    <form className="admin-form" onSubmit={remove}>
      <p>Deleting <strong>{name}</strong> is permanent. {kind === "business"
        ? "Its offers, locations, reviews, redemptions, RSVPs and catering requests will also be deleted."
        : "This offer’s RSVPs, redemptions, saved entries and associated reviews will also be deleted."}</p>
      <label className="field"><span>Type DELETE to confirm</span><input name="confirmation" pattern="DELETE" required autoComplete="off" /></label>
      {error && <p role="alert">{error}</p>}
      <button className="action action-soft" disabled={busy || disabled}>{busy ? "Deleting…" : `Permanently delete ${kind}`}</button>
    </form>
  </details>
}
