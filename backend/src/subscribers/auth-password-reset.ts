import {
  type SubscriberArgs,
  type SubscriberConfig,
} from "@medusajs/framework"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { BRAND_NAME } from "../lib/brand"
import { Portal, resetLink } from "../lib/password-portal"

const PASSWORD_RESET_TEMPLATE = "passwordResetEmailTemplate"

const SUBJECTS: Record<Portal, string> = {
  customer: "Reset your password",
  seller: "Reset your Seller Centre password",
  user: "Reset your Maretinda admin password",
}

/** The name to greet: the shopper's, the seller member's, or the admin's. */
async function nameOf(container: any, portal: Portal, email: string): Promise<string | null> {
  try {
    if (portal === "customer") {
      const [c] = await container.resolve(Modules.CUSTOMER).listCustomers({ email })
      return [c?.first_name, c?.last_name].filter(Boolean).join(" ") || null
    }
    const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    if (portal === "seller") {
      const m = await pg("member").whereRaw("lower(email) = lower(?)", [email]).whereNull("deleted_at").first("name")
      return m?.name ?? null
    }
    const u = await pg("user").whereRaw("lower(email) = lower(?)", [email]).whereNull("deleted_at").first("first_name", "last_name")
    return [u?.first_name, u?.last_name].filter(Boolean).join(" ") || null
  } catch {
    return null
  }
}

/**
 * A reset link for the store, the Seller Centre or the admin, each to its own
 * reset page. (Mercur's resend plugin used to send the panels' and is off, so
 * sellers and admins got nothing.) Resets asked from the wrong place never
 * get here: lib/password-portal refuses them first.
 */
export default async function authPasswordResetHandler({
  event: { data },
  container,
}: SubscriberArgs<{ entity_id: string; actor_type: string; token: string }>) {
  try {
    const { entity_id: email, actor_type, token } = data
    if (!["customer", "seller", "user"].includes(actor_type)) return
    const portal = actor_type as Portal

    const notificationService = container.resolve(Modules.NOTIFICATION)
    await notificationService.createNotifications({
      to: email,
      channel: "email",
      template: PASSWORD_RESET_TEMPLATE,
      content: { subject: SUBJECTS[portal] },
      data: {
        data: {
          user_name: (await nameOf(container, portal, email)) ?? (portal === "customer" ? "Customer" : "there"),
          // The logo's name; the subject says which account the link is for
          store_name: BRAND_NAME,
          reset_url: resetLink(portal, token, email),
        },
      },
    })
  } catch (error) {
    console.error("auth.password_reset email failed:", error instanceof Error ? error.message : error)
  }
}

export const config: SubscriberConfig = {
  event: "auth.password_reset",
}
