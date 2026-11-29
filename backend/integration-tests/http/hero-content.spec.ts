import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { applyCustomMigrations, bearer, createAdmin, createPublishableKey, createSeller, pgOf } from "../helpers"

jest.setTimeout(300 * 1000)

medusaIntegrationTestRunner({
  inApp: true,
  env: {},
  testSuite: ({ api, getContainer }) => {
    beforeAll(async () => {
      await applyCustomMigrations(getContainer())
    })

    it("counts active sellers that haven't been deleted", async () => {
      const key = await createPublishableKey(getContainer())
      await createSeller(getContainer())
      await createSeller(getContainer())
      const { seller: gone } = await createSeller(getContainer())
      await pgOf(getContainer())("seller").where("id", gone.id).update({ deleted_at: new Date() })

      const res = await api.get("/store/hero-content", { headers: { "x-publishable-api-key": key } })

      expect(res.data.sellers_count).toBe("2")
    })

    it("counts the featured product's own reviews and sales, whatever was typed in", async () => {
      const key = await createPublishableKey(getContainer())
      const pg = pgOf(getContainer())
      const [product] = await getContainer().resolve(Modules.PRODUCT).createProducts([{ title: "Barong", handle: "barong", status: "published" } as any])
      for (const [i, rating] of [5, 4].entries()) {
        await pg("review").insert({ id: `rev_${i}`, reference: "product", rating })
        await pg("product_product_review_review").insert({ id: `pr_${i}`, product_id: product.id, review_id: `rev_${i}` })
      }
      await pg("site_settings")
        .insert({ key: "hero", value: JSON.stringify({ featured_product_link: "/products/barong", featured_product_rating_count: 248, featured_product_sold_this_week: 247 }) })
        .onConflict("key")
        .merge(["value"])

      const res = await api.get("/store/hero-content", { headers: { "x-publishable-api-key": key } })
      expect(res.data.site_settings).toMatchObject({ featured_product_rating: 4.5, featured_product_rating_count: 2, featured_product_sold_this_week: 0 })
    })

    describe("the sidebar cards, from the admin's Store Front", () => {
      const hero = async (settings: Record<string, unknown>) => {
        const key = await createPublishableKey(getContainer())
        await pgOf(getContainer())("site_settings")
          .insert({ key: "hero", value: JSON.stringify(settings) })
          .onConflict("key")
          .merge(["value"])
        return (await api.get("/store/hero-content", { headers: { "x-publishable-api-key": key } })).data.cards
      }
      const promotions = () => getContainer().resolve(Modules.PROMOTION) as any

      it("with no promotion there is no welcome card, and the dark card shows its own text", async () => {
        const cards = await hero({})
        expect(cards.welcome).toBeNull()
        expect(cards.festival).toEqual({
          eyebrow: "Sari-Sari Festival",
          headline: "Up to 70% off\nlocal brands",
          button_label: "Shop now",
          link: "/categories",
          ends_at: null,
          campaign_id: null,
        })
      })

      it("the welcome card shows the chosen promotion, worded as the admin wrote it", async () => {
        const [welcome] = await promotions().createPromotions([
          {
            code: "WELCOME200",
            type: "standard",
            status: "active",
            application_method: { type: "fixed", value: 200, target_type: "order", currency_code: "php" },
            rules: [{ attribute: "subtotal", operator: "gte", values: ["1500"] }],
          },
        ])
        // Not first-order only yet: the card says so
        expect((await hero({ welcome_mode: "promo", welcome_promo_code: "WELCOME200" })).welcome.note).toBe("orders over ₱1,500")
        await pgOf(getContainer())("promotion_metadata")
          .insert({ promotion_id: welcome.id, metadata: JSON.stringify({ first_order_only: true }), updated_at: new Date() })
          .onConflict("promotion_id")
          .merge()
        expect((await hero({ welcome_mode: "promo", welcome_promo_code: "WELCOME200" })).welcome).toEqual({
          eyebrow: "Welcome offer",
          title: "₱200 off",
          note: "first order over ₱1,500",
          code: "WELCOME200",
          button_label: "Claim",
          link: "/vouchers",
        })
        const worded = await hero({
          welcome_mode: "auto",
          welcome_eyebrow: "Payday treat",
          welcome_note: "on orders over ₱1,500",
          welcome_link: "javascript:alert(1)",
        })
        expect(worded.welcome).toMatchObject({ eyebrow: "Payday treat", note: "on orders over ₱1,500", code: "WELCOME200", link: "/vouchers" })
        // A shop's own code is never the platform's welcome offer
        const { seller } = await createSeller(getContainer())
        const [shopPromo] = await promotions().createPromotions([
          { code: "SHOP10", type: "standard", status: "active", application_method: { type: "percentage", value: 10, target_type: "items", allocation: "each", max_quantity: 1 } },
        ])
        await getContainer().resolve(ContainerRegistrationKeys.LINK).create({ seller: { seller_id: seller.id }, [Modules.PROMOTION]: { promotion_id: shopPromo.id } })
        expect((await hero({ welcome_mode: "promo", welcome_promo_code: "SHOP10" })).welcome).toBeNull()
        const admin = await createAdmin(getContainer())
        const listed = await api.get("/admin/platform-promotions", { headers: bearer(admin.token) })
        expect(listed.data.promotions.map((p: any) => p.code)).toEqual(["WELCOME200"])
        expect(listed.data.promotions[0]).toMatchObject({ discount_label: "₱200 off", min_order: 1500, first_order_only: true })
        // A code that doesn't exist (or ended) is never advertised; and the card can be switched off
        expect((await hero({ welcome_mode: "promo", welcome_promo_code: "GONE" })).welcome).toBeNull()
        expect((await hero({ welcome_mode: "off" })).welcome).toBeNull()
      })

      it("the dark card follows a campaign, or the admin's own text until it ends", async () => {
        const [campaign] = await promotions().createCampaigns([
          { name: "Payday Sale", campaign_identifier: `payday-${Date.now()}`, starts_at: new Date(Date.now() - 3600_000), ends_at: new Date(Date.now() + 86_400_000) },
        ])
        const auto = await hero({ festival_headline: "Up to 50% off\nhome goods" })
        expect(auto.festival).toMatchObject({
          eyebrow: "Payday Sale",
          headline: "Up to 50% off\nhome goods",
          link: `/campaigns/${campaign.id}`,
          campaign_id: campaign.id,
        })
        expect(auto.festival.ends_at).toBeTruthy()

        const custom = await hero({ festival_mode: "custom", festival_eyebrow: "Christmas bazaar", festival_link: "/categories/home", festival_ends_at: new Date(Date.now() + 86_400_000).toISOString() })
        expect(custom.festival).toMatchObject({ eyebrow: "Christmas bazaar", link: "/categories/home", campaign_id: null })
        expect((await hero({ festival_mode: "custom", festival_ends_at: new Date(Date.now() - 1000).toISOString() })).festival).toBeNull()
        expect((await hero({ festival_mode: "campaign", featured_campaign_id: "procamp_gone" })).festival).toBeNull()
        expect((await hero({ festival_mode: "off" })).festival).toBeNull()
      })
    })
  },
})
