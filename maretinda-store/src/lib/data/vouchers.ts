'use server'

import { getAuthHeaders } from './cookies'

const BACKEND_URL = process.env.MEDUSA_BACKEND_URL || 'http://localhost:9000'
const PUB_KEY = process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY || ''

export interface VoucherPromotion {
  id: string
  code: string
  type: string
  status?: string
  description?: string
  discount_label: string
  min_order?: number
  scope: 'platform' | 'seller'
  seller_id?: string
  seller_name?: string
  expires_at?: string | null
  is_collected?: boolean
  collected_voucher_id?: string
  metadata?: Record<string, any> | null
  /** Where it stands for this buyer (see lib/helpers/voucher-status) */
  wallet_status?: 'available' | 'claimed' | 'used' | 'expired' | 'first_order_passed'
  used_at?: string | null
}

const baseHeaders = () => ({
  'x-publishable-api-key': PUB_KEY,
  'Content-Type': 'application/json',
})

/** Fetch all available vouchers (public). Marks collected status for logged-in users. */
export async function getAvailableVouchers(sellerId?: string): Promise<VoucherPromotion[]> {
  try {
    const authHeaders = await getAuthHeaders()
    const url = sellerId
      ? `${BACKEND_URL}/store/vouchers?seller_id=${sellerId}`
      : `${BACKEND_URL}/store/vouchers`
    // A signed-in shopper's list says which vouchers they've collected, so it
    // can't come from the shared cache: a cached copy brought "Collect" back
    // right after collecting
    const signedIn = 'authorization' in authHeaders
    const res = await fetch(url, {
      headers: { ...baseHeaders(), ...authHeaders },
      ...(signedIn
        ? { cache: 'no-store' as const }
        : { next: { revalidate: 60, tags: sellerId ? [`seller-vouchers-${sellerId}`] : ['vouchers'] } }),
    })
    if (!res.ok) return []
    const data = await res.json()
    return data.vouchers || []
  } catch {
    return []
  }
}

/** Fetch a single campaign with its promotions and targeted products. */
export async function getCampaignDetail(id: string): Promise<{ campaign: any; products: any[] } | null> {
  try {
    const res = await fetch(`${BACKEND_URL}/store/campaigns/${id}`, {
      headers: baseHeaders(),
      next: { revalidate: 60, tags: [`campaign-${id}`] },
    })
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  }
}

/** Fetch active campaigns with their linked promotions. */
export async function getActiveCampaigns(): Promise<any[]> {
  try {
    const res = await fetch(`${BACKEND_URL}/store/campaigns`, {
      headers: baseHeaders(),
      next: { revalidate: 300, tags: ['campaigns'] },
    })
    if (!res.ok) return []
    const data = await res.json()
    return data.campaigns || []
  } catch {
    return []
  }
}

/** Fetch vouchers the logged-in customer has collected. */
export async function getMyVouchers(): Promise<VoucherPromotion[]> {
  try {
    const authHeaders = await getAuthHeaders()
    const res = await fetch(`${BACKEND_URL}/store/vouchers/my`, {
      headers: { ...baseHeaders(), ...authHeaders },
      next: { revalidate: 0, tags: ['my-vouchers'] },
    })
    if (!res.ok) return []
    const data = await res.json()
    return data.vouchers || []
  } catch {
    return []
  }
}

/** Collect a voucher into the customer's wallet. */
export async function collectVoucher(promotionId: string): Promise<{ success: boolean; message?: string }> {
  try {
    const authHeaders = await getAuthHeaders()
    const res = await fetch(`${BACKEND_URL}/store/vouchers/collect`, {
      method: 'POST',
      headers: { ...baseHeaders(), ...authHeaders },
      body: JSON.stringify({ promotion_id: promotionId }),
    })
    if (!res.ok) {
      const data = await res.json()
      return { success: false, message: data.message || 'Failed to collect voucher' }
    }
    return { success: true }
  } catch {
    return { success: false, message: 'Network error' }
  }
}

/** Remove a voucher from the customer's wallet. */
export async function removeVoucher(promotionId: string): Promise<{ success: boolean }> {
  try {
    const authHeaders = await getAuthHeaders()
    const res = await fetch(`${BACKEND_URL}/store/vouchers/collect`, {
      method: 'DELETE',
      headers: { ...baseHeaders(), ...authHeaders },
      body: JSON.stringify({ promotion_id: promotionId }),
    })
    return { success: res.ok }
  } catch {
    return { success: false }
  }
}
