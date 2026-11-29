import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { metadataForPromotions, sellersOfPromotions } from "../lib/promotion-metadata"

export interface CustomerVoucher {
  id: string
  customer_id: string
  promotion_id: string
  promotion_code: string
  collected_at: string
  used_at: string | null
  expires_at: string | null
  metadata: Record<string, any> | null
}

export interface PromotionWithVoucher {
  id: string
  code: string
  type: string
  status?: string
  description?: string
  discount_label: string
  min_order?: number
  scope: "platform" | "seller"
  seller_id?: string
  seller_name?: string
  expires_at?: string | null
  is_collected?: boolean
  collected_voucher_id?: string
  metadata?: Record<string, any> | null
  /**
   * Where it stands for this buyer: available to collect, claimed (in their
   * wallet), used on an order, expired (ended or withdrawn), or a first-order
   * offer they can't use any more because they have ordered.
   */
  wallet_status?: "available" | "claimed" | "used" | "expired" | "first_order_passed"
  used_at?: string | null
}

const RELATIONS = ["application_method", "rules", "rules.values", "campaign"]

/** Ended: withdrawn, or its campaign is over. */
const isOver = (p: any, now = new Date()) => {
  if (p.status && p.status !== "active") return true
  const ends = p.ends_at ?? p.campaign?.ends_at
  return !!ends && new Date(ends) < now
}

export default class VoucherService {
  private container: any

  constructor(container: any) {
    this.container = container
  }

  /**
   * Medusa's promotions carry no metadata of their own, so attach ours plus the
   * owning seller. Everything below keeps reading promotion.metadata.
   */
  private async withMetadata(promotions: any[]): Promise<any[]> {
    if (!promotions.length) return promotions
    const pg = this.container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    const ids = promotions.map((p) => p.id)
    const [metadata, sellers] = await Promise.all([
      metadataForPromotions(pg, ids),
      sellersOfPromotions(pg, ids),
    ])
    return promotions.map((p) => {
      const seller = sellers.get(p.id)
      return {
        ...p,
        metadata: {
          ...(metadata.get(p.id) ?? {}),
          ...(seller ? { scope: "seller", seller_id: seller.seller_id, seller_name: seller.seller_name } : {}),
        },
      }
    })
  }

  /**
   * List all promotions that are:
   * - status = "active"
   * - metadata.is_public = true  (admin sets this; seller promotions are always public)
   *
   * Optionally filter to a single seller with seller_id param.
   */
  async listAvailablePromotions(
    customerId?: string,
    sellerIdFilter?: string
  ): Promise<PromotionWithVoucher[]> {
    const promotionService = this.container.resolve(Modules.PROMOTION)

    const promotions = await this.withMetadata(
      await promotionService.listPromotions(
        { status: ["active"] },
        { take: 200, relations: RELATIONS }
      )
    )

    // Filter by seller scope, optional seller filter, and expiry
    const now = new Date()
    const visible = promotions.filter((p: any) => {
      if (isOver(p, now)) return false
      const meta = p.metadata || {}
      if (meta.scope === "seller" || meta.seller_id) {
        if (sellerIdFilter && meta.seller_id !== sellerIdFilter) return false
        return true
      }
      // Platform promos: show all active ones (status filter already applied above)
      if (sellerIdFilter) return false // seller filter excludes platform promos
      return true
    })

    // Fetch collected status and first-order eligibility for this customer
    const collectedMap: Map<string, CustomerVoucher> = new Map()
    let customerHasOrders = false
    if (customerId) {
      const collected = await this.listCollectedVouchers(customerId)
      collected.forEach((cv) => collectedMap.set(cv.promotion_id, cv))

      const knex = this.container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
      const orderCheck = await knex.raw(
        `SELECT 1 FROM "order" WHERE customer_id = ? AND status NOT IN ('canceled', 'archived') LIMIT 1`,
        [customerId]
      )
      customerHasOrders = orderCheck.rows.length > 0
    }

    const used = customerId ? await this.usedPromotions(customerId) : new Map()

    // Everything stays listed: a first-order offer a buyer who has ordered can't use is
    // marked as such (first_order_passed) rather than vanishing from the page
    return visible
      .map((p: any) => {
        const v = this.formatPromotion(p, collectedMap.get(p.id))
        return { ...v, ...this.walletStatus(p, !!collectedMap.get(p.id), used.get(p.id), customerHasOrders, now) }
      })
  }

  /** Where a voucher stands for this buyer (see PromotionWithVoucher.wallet_status). */
  private walletStatus(p: any, collected: boolean, usedAt: Date | undefined, hasOrders: boolean, now = new Date()) {
    if (usedAt) return { wallet_status: "used" as const, used_at: new Date(usedAt).toISOString() }
    if (!p || isOver(p, now)) return { wallet_status: "expired" as const, used_at: null }
    if (p.metadata?.first_order_only && hasOrders) return { wallet_status: "first_order_passed" as const, used_at: null }
    return { wallet_status: collected ? ("claimed" as const) : ("available" as const), used_at: null }
  }

  /**
   * The promotions this buyer has used, from their orders that weren't
   * cancelled: a collected voucher or a code typed at checkout. With the
   * first time each was used.
   */
  async usedPromotions(customerId: string): Promise<Map<string, Date>> {
    const knex = this.container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    const { rows } = await knex.raw(
      `SELECT u.promotion_id, MIN(u.created_at) AS used_at FROM (
         SELECT adj.promotion_id, o.created_at
           FROM "order" o
           JOIN order_item oi ON oi.order_id = o.id AND oi.version = o.version AND oi.deleted_at IS NULL
           JOIN order_line_item_adjustment adj ON adj.item_id = oi.item_id AND adj.deleted_at IS NULL
          WHERE o.customer_id = ? AND o.status <> 'canceled' AND o.deleted_at IS NULL AND adj.promotion_id IS NOT NULL
         UNION ALL
         SELECT sadj.promotion_id, o.created_at
           FROM "order" o
           JOIN order_shipping os ON os.order_id = o.id AND os.version = o.version AND os.deleted_at IS NULL
           JOIN order_shipping_method_adjustment sadj ON sadj.shipping_method_id = os.shipping_method_id AND sadj.deleted_at IS NULL
          WHERE o.customer_id = ? AND o.status <> 'canceled' AND o.deleted_at IS NULL AND sadj.promotion_id IS NOT NULL
       ) u GROUP BY u.promotion_id`,
      [customerId, customerId]
    )
    return new Map(rows.map((r: any) => [r.promotion_id, new Date(r.used_at)]))
  }

  /** Ensure the customer_voucher table exists (idempotent, called before any table access) */
  private async ensureTable(): Promise<void> {
    const knex = this.container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    await knex.raw(`
      CREATE TABLE IF NOT EXISTS customer_voucher (
        id             TEXT        NOT NULL DEFAULT gen_random_uuid()::text,
        customer_id    TEXT        NOT NULL,
        promotion_id   TEXT        NOT NULL,
        promotion_code TEXT        NOT NULL,
        collected_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
        used_at        TIMESTAMPTZ,
        expires_at     TIMESTAMPTZ,
        metadata       JSONB,
        CONSTRAINT customer_voucher_pkey PRIMARY KEY (id),
        CONSTRAINT customer_voucher_unique UNIQUE (customer_id, promotion_id)
      );
      CREATE INDEX IF NOT EXISTS customer_voucher_customer_idx ON customer_voucher (customer_id);
      CREATE INDEX IF NOT EXISTS customer_voucher_promotion_idx ON customer_voucher (promotion_id);
    `)
  }

  /** List promotions collected by a customer */
  async listCollectedVouchers(customerId: string): Promise<CustomerVoucher[]> {
    await this.ensureTable()
    const knex = this.container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    const result = await knex.raw(
      `SELECT * FROM customer_voucher WHERE customer_id = ? ORDER BY collected_at DESC`,
      [customerId]
    )
    return result.rows as CustomerVoucher[]
  }

  /** List collected vouchers enriched with promotion details */
  async listMyVouchers(customerId: string): Promise<PromotionWithVoucher[]> {
    const collected = await this.listCollectedVouchers(customerId)
    const used = await this.usedPromotions(customerId)
    // Claimed ones, and any used straight from a code typed at checkout
    const ids = [...new Set([...collected.map((cv) => cv.promotion_id), ...used.keys()])]
    if (!ids.length) return []

    const promotionService = this.container.resolve(Modules.PROMOTION)
    const promotions = await this.withMetadata(
      await promotionService.listPromotions({ id: ids }, { take: ids.length, relations: RELATIONS })
    )
    const promoMap = new Map(promotions.map((p: any) => [p.id, p]))
    const collectedMap = new Map(collected.map((cv) => [cv.promotion_id, cv]))
    const knex = this.container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    const hasOrders = (await knex.raw(`SELECT 1 FROM "order" WHERE customer_id = ? AND status NOT IN ('canceled', 'archived') LIMIT 1`, [customerId])).rows.length > 0

    return ids.map((id) => {
      const promo = promoMap.get(id) as any
      const cv = collectedMap.get(id)
      const base = promo
        ? this.formatPromotion(promo, cv)
        : {
            // Deleted since: what we kept when it was claimed
            id,
            code: cv?.promotion_code ?? "",
            type: "standard",
            discount_label: "Voucher",
            scope: "platform" as const,
            is_collected: !!cv,
            collected_voucher_id: cv?.id,
            expires_at: cv?.expires_at ?? null,
          }
      return { ...base, ...this.walletStatus(promo, !!cv, used.get(id), hasOrders) }
    })
  }

  /** Collect a voucher (idempotent) */
  async collectVoucher(
    customerId: string,
    promotionId: string
  ): Promise<CustomerVoucher> {
    await this.ensureTable()
    const promotionService = this.container.resolve(Modules.PROMOTION)

    const [promotion] = await this.withMetadata(await promotionService.listPromotions({ id: [promotionId] }))
    if (!promotion) throw new Error("Promotion not found")
    if ((promotion as any).status !== "active") {
      throw new Error("This voucher is no longer available")
    }
    if ((promotion as any).ends_at && new Date((promotion as any).ends_at) < new Date()) {
      throw new Error("This voucher has expired")
    }

    // First-order-only vouchers: block customers who have already placed an order
    if ((promotion as any).metadata?.first_order_only) {
      const knexCheck = this.container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
      const orderCheck = await knexCheck.raw(
        `SELECT 1 FROM "order" WHERE customer_id = ? AND status NOT IN ('canceled', 'archived') LIMIT 1`,
        [customerId]
      )
      if (orderCheck.rows.length > 0) {
        throw new Error("This voucher is only for first-time buyers")
      }
    }

    const knex = this.container.resolve(ContainerRegistrationKeys.PG_CONNECTION)

    const existing = await knex.raw(
      `SELECT * FROM customer_voucher WHERE customer_id = ? AND promotion_id = ? LIMIT 1`,
      [customerId, promotionId]
    )
    if (existing.rows.length > 0) return existing.rows[0] as CustomerVoucher

    const expires_at = (promotion as any).ends_at || null

    const result = await knex.raw(
      `INSERT INTO customer_voucher (customer_id, promotion_id, promotion_code, expires_at, metadata)
       VALUES (?, ?, ?, ?, ?)
       RETURNING *`,
      [
        customerId,
        promotion.id,
        (promotion as any).code,
        expires_at,
        JSON.stringify((promotion as any).metadata || {}),
      ]
    )
    return result.rows[0] as CustomerVoucher
  }

  /** Remove a collected voucher */
  async removeCollectedVoucher(
    customerId: string,
    promotionId: string
  ): Promise<void> {
    await this.ensureTable()
    const knex = this.container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    await knex.raw(
      `DELETE FROM customer_voucher WHERE customer_id = ? AND promotion_id = ?`,
      [customerId, promotionId]
    )
  }

  /** Mark voucher as used after order placed */
  async markVoucherUsed(customerId: string, promotionCode: string): Promise<void> {
    const knex = this.container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
    await knex.raw(
      `UPDATE customer_voucher SET used_at = now()
       WHERE customer_id = ? AND promotion_code = ? AND used_at IS NULL`,
      [customerId, promotionCode]
    )
  }

  formatPromotion(p: any, collected?: CustomerVoucher): PromotionWithVoucher {
    const method = p.application_method

    let discount_label = "Voucher"
    if (method) {
      if (method.type === "fixed") {
        const amount = method.value || 0
        discount_label = `₱${amount.toLocaleString()} off`
      } else if (method.type === "percentage") {
        discount_label = `${method.value}% off`
      }
    }

    // Min order from the subtotal rule, in pesos like the cart.subtotal Medusa
    // compares it with (values are objects with a .value property)
    let min_order: number | undefined
    const subtotalRule = p.rules?.find((r: any) => r.attribute === "subtotal")
    if (subtotalRule?.values?.[0]) {
      const raw = subtotalRule.values[0]
      const scalar = typeof raw === "object" ? raw.value : raw
      const parsed = Number(scalar)
      if (!isNaN(parsed) && parsed > 0) min_order = parsed
    }

    const meta = p.metadata || {}
    const isSellerScoped = meta.seller_id || meta.scope === "seller"

    return {
      id: p.id,
      code: p.code,
      type: p.type,
      status: p.status,
      description: meta.description || undefined,
      discount_label,
      min_order,
      scope: isSellerScoped ? "seller" : "platform",
      seller_id: meta.seller_id,
      seller_name: meta.seller_name,
      expires_at: p.ends_at || p.campaign?.ends_at || null,
      is_collected: !!collected,
      collected_voucher_id: collected?.id,
      metadata: p.metadata,
    }
  }
}
