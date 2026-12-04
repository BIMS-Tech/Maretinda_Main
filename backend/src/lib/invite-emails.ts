import type { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { BRAND_NAME } from "./brand"
import { adminPanelUrl, type Notice, sellerPanelUrl, sendNotice } from "./notify"

/**
 * Invitation emails. Mercur's resend plugin used to send these and is off, so
 * an invite was created but nobody heard about it: admin invites (Medusa's
 * invite.created) and shop team invites (Mercur emits no event at all).
 */

const until = (d: Date | string | null | undefined) =>
  d
    ? new Date(d).toLocaleString("en-PH", {
        month: "long",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZone: "Asia/Manila",
      })
    : null

const expiryNote = (expires_at: Date | string | null | undefined) => {
  const when = until(expires_at)
  return when
    ? `The link works until ${when} (Philippine time). If it has expired, ask for a new invite.`
    : "If the link has expired, ask for a new invite."
}

export function adminInviteEmail(invite: { email: string; token: string; expires_at?: Date | string | null }): Notice {
  return {
    to: invite.email,
    subject: `You're invited to the ${BRAND_NAME} admin`,
    eyebrow: "Admin invitation",
    heading: `Join the ${BRAND_NAME} admin`,
    paragraphs: [
      `You've been invited to help run ${BRAND_NAME}. Accept the invitation to choose your password and set up two-step sign-in.`,
    ],
    button: { label: "Accept invitation", url: `${adminPanelUrl()}/invite?token=${encodeURIComponent(invite.token)}` },
    note: expiryNote(invite.expires_at),
  }
}

const ROLE_NAMES: Record<string, string> = { owner: "an owner", admin: "an admin", member: "a team member" }

export function teamInviteEmail(invite: {
  email: string
  token: string
  role?: string | null
  expires_at?: Date | string | null
  shopName?: string | null
}): Notice {
  const shop = invite.shopName?.trim() || "a shop"
  const role = ROLE_NAMES[invite.role ?? ""] ?? "a team member"
  return {
    to: invite.email,
    subject: `Join ${shop} on ${BRAND_NAME}`,
    eyebrow: "Seller Centre invitation",
    heading: `You're invited to ${shop}`,
    paragraphs: [
      invite.shopName?.trim()
        ? `${shop} has invited you to its ${BRAND_NAME} Seller Centre as ${role}.`
        : `You've been invited to a shop's ${BRAND_NAME} Seller Centre as ${role}.`,
      "Accept the invitation to choose your password. You'll sign in with this email address.",
    ],
    // The token holds only the invite id, so the address rides along to prefill the form:
    // Mercur makes the member with the invited email, whatever the person signs up with
    button: {
      label: "Accept invitation",
      url: `${sellerPanelUrl()}/invite?token=${encodeURIComponent(invite.token)}&email=${encodeURIComponent(invite.email)}`,
    },
    note: expiryNote(invite.expires_at),
  }
}

async function sendTeamInviteEmail(container: any, inviteId: string) {
  const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const row = await pg("member_invite as i")
    .leftJoin("seller as s", "s.id", "i.seller_id")
    .where("i.id", inviteId)
    .first("i.email", "i.token", "i.role", "i.expires_at", "i.accepted", "s.name as shop_name")
  if (!row || row.accepted || !row.token) return
  await sendNotice(container, teamInviteEmail({ ...row, shopName: row.shop_name }))
}

/**
 * Emails the person a shop invited to its team. Reads the new invite's id from
 * Mercur's own answer and never delays or fails the request.
 */
export function emailInvitedMember(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  if (req.method !== "POST") return next()
  let id: string | undefined
  const json = res.json.bind(res)
  res.json = ((payload: any) => {
    id = payload?.invite?.id
    return json(payload)
  }) as any
  res.on("finish", () => {
    if (!id || res.statusCode >= 300) return
    sendTeamInviteEmail(req.scope, id).catch((e) => console.error("[invite-emails] team invite failed:", e?.message))
  })
  next()
}
