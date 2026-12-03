'use client'

import { useEffect, useRef } from 'react'

export interface ChatConversation {
	id: string
	type: string
	seller_id: string | null
	customer_id: string | null
	subject: string | null
	status: string
	last_message_at: string | null
	unread_customer: number
	created_at: string
	seller_name?: string
	seller_handle?: string | null
	last_message_body?: string | null
	last_message_role?: string | null
}

export interface ChatMessage {
	id: string
	conversation_id: string
	sender_id: string
	sender_role: 'seller' | 'customer' | 'admin'
	sender_name: string
	body: string
	read_at: string | null
	created_at: string
}

export async function chatFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
	const res = await fetch(path, {
		...init,
		headers: { 'Content-Type': 'application/json', ...init.headers },
	})
	if (!res.ok) {
		const err = await res.json().catch(() => ({ message: 'Request failed' }))
		throw new Error(err.message)
	}
	return res.json()
}

export function conversationLabel(conv: Pick<ChatConversation, 'type' | 'seller_name' | 'subject'>): string {
	if (conv.type === 'customer_admin') return 'Maretinda Support'
	return conv.seller_name || conv.subject || 'Seller'
}

export function initials(name: string): string {
	return (
		name
			.split(/\s+/)
			.filter(Boolean)
			.slice(0, 2)
			.map((w) => w.charAt(0).toUpperCase())
			.join('') || '?'
	)
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
const daysAgo = (d: Date) => Math.round((startOfDay(new Date()) - startOfDay(d)) / 86_400_000)

/** Inbox timestamp: "2:41 PM", "Yesterday", "Tue", "Nov 3". */
export function listTime(iso: string | null): string {
	if (!iso) return ''
	const d = new Date(iso)
	const ago = daysAgo(d)
	if (ago <= 0) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
	if (ago === 1) return 'Yesterday'
	if (ago < 7) return d.toLocaleDateString([], { weekday: 'short' })
	return d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

/** Separator between days in a conversation: "Today", "Yesterday", "Mon, Nov 3". */
export function dayLabel(iso: string): string {
	const d = new Date(iso)
	const ago = daysAgo(d)
	if (ago <= 0) return 'Today'
	if (ago === 1) return 'Yesterday'
	const sameYear = d.getFullYear() === new Date().getFullYear()
	return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })
}

export const messageTime = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

export const sameDay = (a: string, b: string) => startOfDay(new Date(a)) === startOfDay(new Date(b))

// ─── Live updates ─────────────────────────────────────────────────────────────
// One server-sent-events connection per tab, shared by the inbox and any open
// conversation. It opens with the first listener and closes with the last.

export type ChatEvent =
	| { type: 'new_message'; message: ChatMessage }
	| { type: 'new_conversation' }

const listeners = new Set<(event: ChatEvent) => void>()
let stream: AbortController | null = null

function emit(event: ChatEvent) {
	for (const listener of listeners) listener(event)
}

async function openStream() {
	const controller = new AbortController()
	stream = controller
	try {
		const res = await fetch('/api/chat/stream', { signal: controller.signal, cache: 'no-store' })
		if (!res.ok || !res.body) throw new Error(`stream ${res.status}`)
		const reader = res.body.getReader()
		const decoder = new TextDecoder()
		let buffer = ''
		while (true) {
			const { done, value } = await reader.read()
			if (done) break
			buffer += decoder.decode(value, { stream: true })
			const parts = buffer.split('\n\n')
			buffer = parts.pop() || ''
			for (const part of parts) {
				let name = 'message'
				let data = ''
				for (const line of part.split('\n')) {
					if (line.startsWith('event: ')) name = line.slice(7).trim()
					if (line.startsWith('data: ')) data = line.slice(6).trim()
				}
				if (!data) continue
				try {
					if (name === 'new_message') emit({ type: 'new_message', message: JSON.parse(data) })
					if (name === 'new_conversation') emit({ type: 'new_conversation' })
				} catch {
					// a malformed event is skipped
				}
			}
		}
	} catch (err: any) {
		if (err?.name === 'AbortError') return
	}
	// The connection dropped: reconnect while anyone is still listening
	if (stream === controller) {
		stream = null
		if (listeners.size > 0) setTimeout(() => listeners.size > 0 && !stream && openStream(), 5000)
	}
}

export function useChatEvents(listener: (event: ChatEvent) => void) {
	const latest = useRef(listener)
	latest.current = listener

	useEffect(() => {
		const forward = (event: ChatEvent) => latest.current(event)
		listeners.add(forward)
		if (!stream) openStream()
		return () => {
			listeners.delete(forward)
			if (listeners.size === 0 && stream) {
				stream.abort()
				stream = null
			}
		}
	}, [])
}
