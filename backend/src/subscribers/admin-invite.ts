import { type SubscriberArgs, type SubscriberConfig } from "@medusajs/framework"
import { Modules } from "@medusajs/framework/utils"
import { adminInviteEmail } from "../lib/invite-emails"
import { sendNotice } from "../lib/notify"

/** Emails an invited admin their link, when invited and again on Resend. */
export default async function adminInviteHandler({ event: { data }, container }: SubscriberArgs<{ id: string }>) {
  try {
    const [invite] = await container
      .resolve(Modules.USER)
      .listInvites({ id: data.id }, { select: ["id", "email", "token", "expires_at", "accepted"] })
    if (!invite || invite.accepted || !invite.token) return
    await sendNotice(container, adminInviteEmail(invite))
  } catch (error) {
    console.error("admin invite email failed:", error instanceof Error ? error.message : error)
  }
}

export const config: SubscriberConfig = {
  event: ["invite.created", "invite.resent"],
}
