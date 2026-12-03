'use client'

import { useEffect, useState } from 'react'

import { type ChatConversation, chatFetch } from '@/components/organisms/Messaging/chat-client'
import { ChatThread } from '@/components/organisms/Messaging/ChatThread'

/**
 * A conversation with one seller, started (or reopened) when it mounts.
 * Used by "Write to Seller" and the reels player.
 */
export function ChatBox({
	sellerId,
	sellerName,
	subject,
	onClose,
}: {
	sellerId: string
	sellerName: string
	subject?: string
	onClose?: () => void
}) {
	const [conv, setConv] = useState<ChatConversation | null>(null)
	const [error, setError] = useState<string | null>(null)

	useEffect(() => {
		let cancelled = false
		setConv(null)
		setError(null)
		chatFetch<{ conversation: ChatConversation }>('/api/chat', {
			method: 'POST',
			body: JSON.stringify({ seller_id: sellerId, subject }),
		})
			.then((data) => !cancelled && setConv(data.conversation))
			.catch((err) => !cancelled && setError(err.message || "Couldn't start the chat. Try again in a moment."))
		return () => {
			cancelled = true
		}
	}, [sellerId, subject])

	return (
		<ChatThread
			conversation={{
				id: conv?.id ?? '',
				type: conv?.type ?? 'seller_customer',
				status: conv?.status ?? 'open',
				subject: conv?.subject ?? subject ?? null,
				seller_name: sellerName,
			}}
			onClose={onClose}
			startError={error}
		/>
	)
}
