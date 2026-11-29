import type { VoucherPromotion } from '@/lib/data/vouchers';

export type WalletState = 'available' | 'claimed' | 'used' | 'expired' | 'first_order_passed';

/**
 * Where a voucher stands for this buyer. The backend says so (wallet_status);
 * an older one only told expiry and whether it was collected.
 */
export function walletState(v: VoucherPromotion): WalletState {
	if (v.wallet_status) return v.wallet_status;
	if (v.expires_at && new Date(v.expires_at) < new Date()) return 'expired';
	return v.is_collected ? 'claimed' : 'available';
}

/** Can still be applied to an order. */
export const usable = (state: WalletState) => state === 'available' || state === 'claimed';

const shortDate = (d: string) =>
	new Date(d).toLocaleDateString('en-PH', { day: 'numeric', month: 'short', year: 'numeric' });

/** One line saying why it can't be used, or null when it can. */
export function stateNote(v: VoucherPromotion, state = walletState(v)): string | null {
	if (state === 'used') return v.used_at ? `Used on ${shortDate(v.used_at)}` : 'Used';
	if (state === 'expired') return 'Expired';
	if (state === 'first_order_passed') return 'Not applicable: for your first order only';
	return null;
}
