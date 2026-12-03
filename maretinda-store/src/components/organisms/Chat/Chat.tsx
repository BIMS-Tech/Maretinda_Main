'use client'

import type { HttpTypes } from '@medusajs/types'
import { useEffect, useState } from 'react'

import { Button } from '@/components/atoms'
import type { ButtonProps } from '@/components/atoms/Button/Button'
import { ChatBox } from '@/components/cells/ChatBox/ChatBox'
import { MessageIcon } from '@/icons'
import type { SellerProps } from '@/types/seller'

export const Chat = ({
	user,
	seller,
	buttonClassNames,
	icon,
	product,
	subject,
	variant = 'tonal',
}: {
	user: HttpTypes.StoreCustomer | null
	seller: SellerProps
	buttonClassNames?: string
	icon?: boolean
	product?: HttpTypes.StoreProduct
	subject?: string
	order_id?: string
	variant?: ButtonProps['variant']
}) => {
	const [modal, setModal] = useState(false)

	// Full-screen on phones: keep the page behind still, and let Escape close it
	useEffect(() => {
		if (!modal) return
		const root = document.documentElement
		const previous = root.style.overflow
		root.style.overflow = 'hidden'
		const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setModal(false)
		window.addEventListener('keydown', onKey)
		return () => {
			root.style.overflow = previous
			window.removeEventListener('keydown', onKey)
		}
	}, [modal])

	if (!user) return null

	const chatSubject = subject || product?.title || undefined

	return (
		<>
			<Button
				className={buttonClassNames}
				onClick={() => setModal(true)}
				variant={variant}
			>
				{icon ? <MessageIcon size={20} /> : 'Write to Seller'}
			</Button>

			{modal && (
				<div
					role="dialog"
					aria-modal="true"
					aria-label={`Chat with ${seller.name}`}
					className="fixed inset-0 z-[70] flex items-center justify-center"
				>
					<div
						className="absolute inset-0 hidden bg-black/50 backdrop-blur-sm sm:block"
						onClick={() => setModal(false)}
					/>
					<div className="relative z-10 flex h-[100dvh] w-full flex-col overflow-hidden bg-white pt-[env(safe-area-inset-top)] shadow-2xl sm:mx-4 sm:h-[640px] sm:max-h-[90vh] sm:max-w-[420px] sm:rounded-2xl sm:pt-0">
						<ChatBox
							sellerId={seller.id}
							sellerName={seller.name}
							subject={chatSubject}
							onClose={() => setModal(false)}
						/>
					</div>
				</div>
			)}
		</>
	)
}
