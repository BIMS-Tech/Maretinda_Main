import { AdminOrderLineItem } from "@medusajs/types"
import { z } from "zod"

/** One inventory item of a line item's variant, with its stock per location */
export type VariantInventory = NonNullable<NonNullable<AdminOrderLineItem["variant"]>["inventory"]>[number]

export const AllocateItemsSchema = z.object({
  location_id: z.string(),
  quantity: z.record(z.string(), z.number().or(z.string())),
})
