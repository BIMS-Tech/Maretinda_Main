import { MedusaRequest, MedusaResponse } from "@medusajs/framework"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import VoucherService from "../../../services/voucher"
import { platformPromotions } from "../../../lib/promotion-metadata"

/**
 * GET /admin/platform-promotions — Maretinda's own active promotions with a
 * code (not a shop's), worded as the store shows them. Store Front's welcome
 * card picks from these.
 */
export async function GET(req: MedusaRequest, res: MedusaResponse) {
  const knex = req.scope.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const active = await req.scope
    .resolve(Modules.PROMOTION)
    .listPromotions({ status: ["active"] }, { take: 200, relations: ["application_method", "rules", "rules.values"] })
  const vouchers = new VoucherService(req.scope)
  const platform = (await platformPromotions(knex, active as any[])).filter((p: any) => p.code)
  res.json({
    promotions: platform.map((p: any) => {
      const v = vouchers.formatPromotion(p)
      return { id: p.id, code: p.code, discount_label: v.discount_label, min_order: v.min_order ?? null, first_order_only: !!p.metadata?.first_order_only }
    }),
  })
}
