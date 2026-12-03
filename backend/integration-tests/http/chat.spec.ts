import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { applyCustomMigrations, bearer, createCustomer, createPublishableKey, createSeller, noThrow, pgOf } from "../helpers"

jest.setTimeout(300 * 1000)

/**
 * Buyer–seller chat: the inbox shows each conversation's latest message, a
 * seller never sees a buyer's email, and a long conversation opens on its
 * newest messages.
 */
medusaIntegrationTestRunner({
  inApp: true,
  env: {},
  testSuite: ({ api, getContainer }) => {
    let pk: string

    beforeAll(async () => {
      await applyCustomMigrations(getContainer())
    })
    beforeEach(async () => {
      pk = await createPublishableKey(getContainer())
    })

    const store = (token: string) => ({ headers: { "x-publishable-api-key": pk, ...bearer(token) }, ...noThrow })
    const vendor = (token: string) => ({ headers: bearer(token), ...noThrow })

    async function conversation(buyerOver: Record<string, any> = {}) {
      const shop = await createSeller(getContainer(), { name: "Santos Crafts" })
      const buyer = await createCustomer(getContainer(), { first_name: "Maria", last_name: "Reyes", ...buyerOver })
      const created = await api.post("/store/chat", { seller_id: shop.seller.id, subject: "Linen shirt" }, store(buyer.token))
      expect(created.status).toBe(201)
      return { shop, buyer, id: created.data.conversation.id as string }
    }

    it("lists each conversation with its latest message and the shop's handle", async () => {
      const { shop, buyer, id } = await conversation()
      await api.post(`/store/chat/${id}/message`, { body: "Is it pure linen?" }, store(buyer.token))
      await api.post(`/vendor/chat/${id}/message`, { body: "Yes, 100% linen." }, vendor(shop.token))

      const mine = (await api.get("/store/chat", store(buyer.token))).data.conversations
      expect(mine).toHaveLength(1)
      expect(mine[0]).toMatchObject({
        seller_name: "Santos Crafts",
        seller_handle: shop.seller.handle,
        last_message_body: "Yes, 100% linen.",
        last_message_role: "seller",
        unread_customer: 1,
      })
    })

    it("shows the seller the buyer's first name and last initial, never their email", async () => {
      const { shop, buyer, id } = await conversation()
      await api.post(`/store/chat/${id}/message`, { body: "Hello" }, store(buyer.token))

      const { conversations } = (await api.get("/vendor/chat", vendor(shop.token))).data
      expect(conversations[0].customer_name).toBe("Maria R.")
      expect(JSON.stringify(conversations)).not.toContain(buyer.customer.email)
    })

    it("names a buyer without a name 'Customer' to the seller", async () => {
      const { shop } = await conversation({ first_name: null, last_name: null })
      const { conversations } = (await api.get("/vendor/chat", vendor(shop.token))).data
      expect(conversations[0].customer_name).toBe("Customer")
    })

    it("opens a long conversation on its newest messages and pages back through older ones", async () => {
      const { buyer, id } = await conversation()
      const base = Date.now() - 120 * 60_000
      await pgOf(getContainer())("chat_message").insert(
        Array.from({ length: 60 }, (_, i) => ({
          id: `chatmsg_test_${String(i).padStart(3, "0")}`,
          conversation_id: id,
          sender_id: buyer.customer.id,
          sender_role: "customer",
          sender_name: "Maria Reyes",
          body: `message ${i}`,
          created_at: new Date(base + i * 60_000),
        }))
      )

      const latest = (await api.get(`/store/chat/${id}`, store(buyer.token))).data
      expect(latest.count).toBe(60)
      expect(latest.messages).toHaveLength(50)
      expect(latest.messages[0].body).toBe("message 10")
      expect(latest.messages[49].body).toBe("message 59")

      const earlier = (await api.get(`/store/chat/${id}?offset=50`, store(buyer.token))).data
      expect(earlier.messages.map((m: { body: string }) => m.body)).toEqual(
        Array.from({ length: 10 }, (_, i) => `message ${i}`)
      )
    })
  },
})
