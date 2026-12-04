// Fields the vendor (Mercur) routes return that Medusa's admin types leave
// out. They are added where Medusa declares each type, so every import of it
// (HttpTypes.AdminOrder or AdminOrder) sees them. Keep them optional: not
// every route includes them.
import type { InventoryLevelDTO } from "@medusajs/types"
import type { AdminOrderChangeAction } from "@medusajs/types/dist/http/order/admin/entities"

export {}

/** An inventory item as nested under a variant, with its stock per location. */
type VendorVariantInventory = {
  id: string
  title?: string | null
  sku?: string | null
  location_levels?: InventoryLevelDTO[]
  [key: string]: unknown
}

declare module "@medusajs/types/dist/http/order/admin/entities" {
  interface AdminOrder {
    /** Mercur's split payment for this seller's part of a multi-seller checkout */
    split_order_payment?: {
      id?: string
      status: string
      currency_code: string
      authorized_amount: number
      captured_amount: number
      refunded_amount: number
      payment_collection_id?: string
    } | null
    discount_subtotal?: number
  }

  interface AdminOrderLineItem {
    /** Order edit and return previews attach the pending changes to each item */
    actions?: AdminOrderChangeAction[]
    returned_quantity?: number
    refundable?: number
    return_requested_total?: number
  }

  interface AdminOrderChangeAction {
    amount?: number
  }

  interface AdminOrderFulfillment {
    labels?: { id: string; tracking_number?: string; tracking_url?: string; label_url?: string }[]
    items?: { id?: string; line_item_id: string; title?: string; sku?: string | null; quantity: number }[]
    shipping_option?: { service_zone?: { fulfillment_set?: { type?: string } | null } | null } | null
  }
}

declare module "@medusajs/types/dist/http/return/admin/entities" {
  interface AdminReturn {
    requested_at?: string | Date
  }
}

declare module "@medusajs/types/dist/http/product/admin/entitites" {
  interface AdminProductVariant {
    /** Inventory items with their stock levels, on order line items' variants */
    inventory?: VendorVariantInventory[]
  }

  interface AdminProductVariantInventoryItemLink {
    required_quantity?: number
  }
}

declare module "@medusajs/types/dist/http/customer-group/admin/entities" {
  interface AdminCustomerGroup {
    /** The vendor customer-group routes return links: { customer_group_id, customer_group } */
    customer_group_id?: string
    customer_group?: AdminCustomerGroup
  }
}

declare module "@medusajs/types/dist/http/pricing/admin/entities" {
  interface AdminPrice {
    rules?: Record<string, string>
  }
}

declare module "@medusajs/types/dist/http/promotion/admin/entities" {
  /** The rules routes return each rule with how to show and edit it */
  interface AdminPromotionRule {
    field_type?: string
    disguised?: boolean
    required?: boolean
    attribute_label?: string
    operator_label?: string
  }

  interface AdminRuleAttributeOption {
    field_type?: string
    disguised?: boolean
    required?: boolean
  }
}

declare module "@medusajs/types/dist/http/promotion/common" {
  interface BasePromotionRuleValue {
    label?: string
  }
}

declare module "@medusajs/types/dist/http/price-list/admin/entities" {
  interface AdminPriceList {
    /** The vendor list returns links: { price_list_id, price_list } */
    price_list_id?: string
    price_list?: AdminPriceList
  }

  interface AdminPriceListPrice {
    price_rules?: { attribute: string; value: string }[]
    price_set?: { variant: { id: string } }
  }
}
