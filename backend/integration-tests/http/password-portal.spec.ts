import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { generateResetPasswordTokenWorkflow } from "@medusajs/core-flows"
import { applyCustomMigrations, noThrow } from "../helpers"

jest.setTimeout(300 * 1000)

const PASSWORD = "Test-pass-123"
const NEW_PASSWORD = "New-pass-456"
const payloadOf = (token: string) => JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString())

/**
 * One email has one password, shared by the shopper, seller and admin
 * accounts on it. It is reset only where its most powerful account signs in:
 * an admin's password can't be changed from the store or the Seller Centre.
 */
medusaIntegrationTestRunner({
  inApp: true,
  env: {},
  testSuite: ({ api, getContainer }) => {
    let seq = 0
    beforeAll(async () => {
      await applyCustomMigrations(getContainer())
    })
    afterEach(() => jest.restoreAllMocks())

    // A new address each time: resets are rate limited per email
    const email = () => `person${++seq}-${Date.now()}@example.test`

    /** A real email/password sign-in, linked to the accounts given. */
    async function login(links: { user?: boolean; seller?: boolean; customer?: boolean }) {
      const address = email()
      const { data } = await api.post("/auth/seller/emailpass/register", { email: address, password: PASSWORD })
      const meta: Record<string, string> = {}
      if (links.user) meta.user_id = (await getContainer().resolve(Modules.USER).createUsers({ email: address })).id
      if (links.seller) {
        const sellers = getContainer().resolve("seller") as any
        const [shop] = await sellers.createSellers([{ name: "Santos Crafts", handle: `santos-${seq}-${Date.now()}` }])
        const [member] = await sellers.createMembers([{ name: "Maria Santos", email: address, seller_id: shop.id }])
        meta.seller_id = member.id
      }
      if (links.customer) {
        meta.customer_id = (await getContainer().resolve(Modules.CUSTOMER).createCustomers({ email: address, has_account: true })).id
      }
      await getContainer().resolve(Modules.AUTH).updateAuthIdentities({ id: payloadOf(data.token).auth_identity_id, app_metadata: meta })
      return address
    }

    /** Ask for a reset link where the person clicked "Forgot password"; says whether a link was made. */
    async function askReset(actor: "customer" | "seller" | "user", address: string) {
      const bus = getContainer().resolve(Modules.EVENT_BUS) as any
      const spy = jest.spyOn(bus, "emit")
      const res = await api.post(`/auth/${actor}/emailpass/reset-password`, { identifier: address }, noThrow)
      const events = spy.mock.calls.flatMap((c: any[]) => (Array.isArray(c[0]) ? c[0] : [c[0]]))
      spy.mockRestore()
      return { status: res.status, linkMade: events.some((e: any) => e?.name === "auth.password_reset" && e?.data?.entity_id === address) }
    }

    /** A reset token for that place, as a link would carry, then the new password set with it. */
    async function setPassword(actor: "customer" | "seller" | "user", address: string) {
      const { http } = getContainer().resolve(ContainerRegistrationKeys.CONFIG_MODULE).projectConfig
      const { result: token } = await generateResetPasswordTokenWorkflow(getContainer()).run({
        input: { entityId: address, actorType: actor, provider: "emailpass", secret: http.jwtSecret as string, jwtOptions: http.jwtOptions },
      })
      return api.post(`/auth/${actor}/emailpass/update`, { password: NEW_PASSWORD }, { headers: { authorization: `Bearer ${token}` }, ...noThrow })
    }

    const signsInWith = async (actor: string, address: string, password: string) =>
      (await api.post(`/auth/${actor}/emailpass`, { email: address, password }, noThrow)).status === 200

    it("an admin's password can't be reset from the store or the Seller Centre", async () => {
      const admin = await login({ user: true, customer: true })

      for (const actor of ["customer", "seller"] as const) {
        // Answered as usual, so nothing is revealed; no link is made
        expect(await askReset(actor, admin)).toEqual({ status: 201, linkMade: false })
        const changed = await setPassword(actor, admin)
        expect(changed.status).toBe(403)
        expect(changed.data.message).toBe("This password is changed on the Maretinda admin, where its account signs in.")
      }
      expect(await signsInWith("user", admin, PASSWORD)).toBe(true)

      // In the admin it works
      expect(await askReset("user", admin)).toEqual({ status: 201, linkMade: true })
      expect((await setPassword("user", admin)).status).toBe(200)
      expect(await signsInWith("user", admin, NEW_PASSWORD)).toBe(true)
    })

    it("a seller's password is changed in the Seller Centre, even when they also shop", async () => {
      const seller = await login({ seller: true, customer: true })
      expect(await askReset("customer", seller)).toEqual({ status: 201, linkMade: false })
      expect((await setPassword("customer", seller)).data.message).toMatch(/changed on the Seller Centre/)
      expect(await askReset("user", seller)).toEqual({ status: 201, linkMade: false })

      expect(await askReset("seller", seller)).toEqual({ status: 201, linkMade: true })
      expect((await setPassword("seller", seller)).status).toBe(200)
      expect(await signsInWith("seller", seller, NEW_PASSWORD)).toBe(true)
    })

    it("a shopper's password is changed on the store, not in the panels", async () => {
      const shopper = await login({ customer: true })
      expect(await askReset("seller", shopper)).toEqual({ status: 201, linkMade: false })
      expect(await askReset("user", shopper)).toEqual({ status: 201, linkMade: false })
      expect((await setPassword("seller", shopper)).status).toBe(403)

      expect(await askReset("customer", shopper)).toEqual({ status: 201, linkMade: true })
      expect((await setPassword("customer", shopper)).status).toBe(200)
      expect(await signsInWith("customer", shopper, NEW_PASSWORD)).toBe(true)
    })

    it("an unknown email is answered the same way", async () => {
      expect(await askReset("customer", email())).toEqual({ status: 201, linkMade: false })
    })
  },
})
