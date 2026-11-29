import { describe, expect, it } from 'vitest';

import type { VoucherPromotion } from '@/lib/data/vouchers';

import { stateNote, usable, walletState } from '../voucher-status';

const v = (over: Partial<VoucherPromotion>): VoucherPromotion => ({
	code: 'HELLOMRTD',
	discount_label: '₱200 off',
	id: 'promo_1',
	scope: 'platform',
	type: 'standard',
	...over,
});

describe('walletState', () => {
	it('takes what the backend says', () => {
		expect(walletState(v({ wallet_status: 'first_order_passed' }))).toBe('first_order_passed');
		expect(walletState(v({ used_at: '2026-11-12T10:00:00Z', wallet_status: 'used' }))).toBe('used');
	});

	it('falls back to expiry and collection for an older backend', () => {
		expect(walletState(v({ expires_at: '2020-01-01T00:00:00Z' }))).toBe('expired');
		expect(walletState(v({ is_collected: true }))).toBe('claimed');
		expect(walletState(v({}))).toBe('available');
	});
});

describe('usable and the note', () => {
	it('only available and claimed vouchers can be applied', () => {
		expect(['available', 'claimed'].every((s) => usable(s as any))).toBe(true);
		expect(['used', 'expired', 'first_order_passed'].some((s) => usable(s as any))).toBe(false);
	});

	it('says why a voucher cannot be used', () => {
		expect(stateNote(v({ wallet_status: 'first_order_passed' }))).toBe('Not applicable: for your first order only');
		const day = new Date('2026-11-12T10:00:00Z').toLocaleDateString('en-PH', { day: 'numeric', month: 'short', year: 'numeric' });
		expect(stateNote(v({ used_at: '2026-11-12T10:00:00Z', wallet_status: 'used' }))).toBe(`Used on ${day}`);
		expect(stateNote(v({ wallet_status: 'expired' }))).toBe('Expired');
		expect(stateNote(v({ wallet_status: 'claimed' }))).toBeNull();
	});
});
