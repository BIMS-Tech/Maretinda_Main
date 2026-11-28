import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { adminPanelUrl, sellerPanelUrl, sendNotice, storefrontUrl } from "./notify"

/**
 * One email has one password on Maretinda: Medusa keeps a single email-and-
 * password login per address, shared by the shopper, seller and admin
 * accounts on it. So a password is changed only where its most powerful
 * account signs in: an admin's in the admin, a seller's in the Seller Centre,
 * a shopper's on the store. A reset asked for anywhere else changes nothing.
 */
export type Portal = "customer" | "seller" | "user"

export const PORTAL_NAMES: Record<Portal, string> = {
  customer: "the Maretinda store",
  seller: "the Seller Centre",
  user: "the Maretinda admin",
}

const portalHome = (p: Portal) => (p === "user" ? adminPanelUrl() : p === "seller" ? sellerPanelUrl() : storefrontUrl())

/** Where this email's password is changed, or null when it has no accounts yet (any portal may then). */
export async function passwordPortal(pg: any, email: string): Promise<Portal | null> {
  const login = await pg("provider_identity")
    .where({ provider: "emailpass", entity_id: email })
    .whereNull("deleted_at")
    .first("auth_identity_id")
  if (!login) return null
  const identity = await pg("auth_identity").where("id", login.auth_identity_id).whereNull("deleted_at").first("app_metadata")
  const meta = identity?.app_metadata ?? {}
  if (meta.user_id) return "user"
  if (meta.seller_id) return "seller"
  // An applicant signs in to the Seller Centre before the shop is approved
  if (await pg("seller_application").where("auth_identity_id", login.auth_identity_id).first("id")) return "seller"
  if (meta.customer_id) return "customer"
  return null
}

/** "/auth/customer/emailpass/reset-password" → "customer" */
const portalOfPath = (path: string): Portal | null => {
  const m = /^\/auth\/(customer|seller|user)\/emailpass\//.exec(path)
  return m ? (m[1] as Portal) : null
}

/** The email a reset token was issued for (the update route checks its signature afterwards). */
const tokenEmail = (authorization: unknown): string | null => {
  if (typeof authorization !== "string" || !/^bearer /i.test(authorization)) return null
  const payload = authorization.slice(7).split(".")[1]
  if (!payload) return null
  try {
    const data = JSON.parse(Buffer.from(payload.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"))
    return typeof data?.entity_id === "string" ? data.entity_id : null
  } catch {
    return null
  }
}

/**
 * POST /auth/:actor/emailpass/reset-password asked from the wrong place: no
 * reset link. The owner is told by email where to change it, and the answer
 * is the usual 201, so the request reveals nothing about the address.
 */
export function guardPasswordReset() {
  return async (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
    const asked = portalOfPath(req.path)
    const email = typeof (req.body as any)?.identifier === "string" ? (req.body as any).identifier : null
    if (!asked || !email) return next()
    const pg = req.scope.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    const portal = await passwordPortal(pg, email).catch(() => null)
    if (!portal || portal === asked) return next()
    await sendNotice(req.scope, {
      to: email,
      subject: "Changing your Maretinda password",
      eyebrow: "Account",
      heading: `Change this password on ${PORTAL_NAMES[portal]}`,
      paragraphs: [
        `Someone, probably you, asked to reset this email's password on ${PORTAL_NAMES[asked]}. Nothing was changed.`,
        `This email signs in to ${PORTAL_NAMES[portal]}, and its one password is changed only there. Open its sign-in page and choose "Forgot password".`,
        "If you didn't ask, you can ignore this email.",
      ],
      button: { label: `Open ${PORTAL_NAMES[portal].replace(/^the /, "")}`, url: `${portalHome(portal)}/login` },
    })
    return res.sendStatus(201)
  }
}

/** POST /auth/:actor/emailpass/update with a token for a password that belongs elsewhere. */
export function guardPasswordUpdate() {
  return async (req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) => {
    const asked = portalOfPath(req.path)
    const email = tokenEmail(req.headers.authorization)
    if (!asked || !email) return next()
    const pg = req.scope.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    const portal = await passwordPortal(pg, email).catch(() => null)
    if (!portal || portal === asked) return next()
    return res.status(403).json({
      type: "not_allowed",
      message: `This password is changed on ${PORTAL_NAMES[portal]}, where its account signs in.`,
    })
  }
}

/** Where a reset link for this portal opens. */
export function resetLink(portal: Portal, token: string, email: string) {
  if (portal === "customer") return `${storefrontUrl()}/reset-password?token=${token}&email=${encodeURIComponent(email)}`
  return `${portalHome(portal)}/reset-password?token=${token}`
}
