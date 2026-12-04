import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { Modules } from "@medusajs/framework/utils"
import adminInviteHandler from "../../src/subscribers/admin-invite"
import { applyCustomMigrations, bearer, createAdmin, createSeller, givePlan, noThrow, pgOf } from "../helpers"

jest.setTimeout(300 * 1000)

/**
 * An invitation is only useful if the person hears about it: admin invites
 * (Medusa's invite.created) and shop team invites (Mercur emits nothing)
 * both email a link to accept.
 */
medusaIntegrationTestRunner({
  inApp: true,
  env: {},
  testSuite: ({ api, getContainer }) => {
    let sent: { to: string; template: string; data: any }[]

    beforeAll(async () => {
      await applyCustomMigrations(getContainer())
    })
    beforeEach(() => {
      sent = []
      const notifications = getContainer().resolve(Modules.NOTIFICATION) as any
      jest.spyOn(notifications, "createNotifications").mockImplementation(async (n: any) => {
        sent.push(n)
        return [n]
      })
    })
    afterEach(() => jest.restoreAllMocks())

    const waitFor = async (pred: () => boolean) => {
      for (let i = 0; i < 50 && !pred(); i++) await new Promise((r) => setTimeout(r, 100))
    }

    it("emails an invited admin a link to the admin's invite page", async () => {
      const admin = await createAdmin(getContainer())
      const email = `new-admin-${Date.now()}@example.test`
      const res = await api.post("/admin/invites", { email }, { headers: bearer(admin.token), ...noThrow })
      expect(res.status).toBe(200)

      // Subscribers don't run in these tests (MEDUSA_WORKER_MODE=server), so
      // hand the invite.created event to the subscriber ourselves
      await adminInviteHandler({ event: { name: "invite.created", data: { id: res.data.invite.id } }, container: getContainer() } as any)
      const mail = sent.find((n) => n.to === email)
      expect(mail?.template).toBe("messageEmailTemplate")
      const token = (await pgOf(getContainer())("invite").where("email", email).first("token")).token
      expect(mail?.data.data.button.url.endsWith(`/invite?token=${encodeURIComponent(token)}`)).toBe(true)
    })

    it("emails the person a shop invites to its team, naming the shop", async () => {
      const shop = await createSeller(getContainer(), { name: "Santos Crafts" })
      await givePlan(getContainer(), shop.seller.id)
      const email = `teammate-${Date.now()}@example.test`
      const res = await api.post("/vendor/invites", { email, role: "member" }, { headers: bearer(shop.token), ...noThrow })
      expect(res.status).toBeLessThan(300)

      await waitFor(() => sent.some((n) => n.to === email))
      const mail = sent.find((n) => n.to === email)
      expect(mail?.data.data.heading).toBe("You're invited to Santos Crafts")
      const token = (await pgOf(getContainer())("member_invite").where("email", email).first("token")).token
      expect(mail?.data.data.button.url).toContain(`/invite?token=${encodeURIComponent(token)}`)
    })

    it("sends nothing when the team invite is refused", async () => {
      // No plan: the shop is closed, so the invite is refused before Mercur runs
      const shop = await createSeller(getContainer())
      const email = `refused-${Date.now()}@example.test`
      const res = await api.post("/vendor/invites", { email, role: "member" }, { headers: bearer(shop.token), ...noThrow })
      expect(res.status).toBeGreaterThanOrEqual(400)
      await new Promise((r) => setTimeout(r, 500))
      expect(sent.some((n) => n.to === email)).toBe(false)
    })
  },
})
