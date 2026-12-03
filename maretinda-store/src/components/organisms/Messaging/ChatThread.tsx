'use client'

import { type FormEvent, type KeyboardEvent, type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

import LocalizedClientLink from '@/components/molecules/LocalizedLink/LocalizedLink'
import { cn } from '@/lib/utils'

import {
	type ChatConversation,
	type ChatMessage,
	chatFetch,
	conversationLabel,
	dayLabel,
	messageTime,
	sameDay,
	useChatEvents,
} from './chat-client'
import { BackIcon, BubblesIcon, ChatAvatar, CloseIcon, SendIcon } from './chat-ui'

type ThreadConversation = Pick<ChatConversation, 'id' | 'type' | 'status' | 'subject' | 'seller_name'> &
	Partial<Pick<ChatConversation, 'seller_handle'>>

interface Pending {
	key: string
	body: string
	status: 'sending' | 'failed'
	created_at: string
}

const GROUP_GAP_MS = 5 * 60_000
const NEAR_BOTTOM_PX = 120

const newKey = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`)

/**
 * One conversation: header, messages grouped by day and sender, and a reply
 * box pinned to the bottom. Used full-screen on phones (inbox, "Write to
 * seller", reels) and as the right-hand pane on desktop.
 */
export function ChatThread({
	conversation,
	onBack,
	onClose,
	onActivity,
	startError,
}: {
	/** An empty `id` means the conversation is still being started. */
	conversation: ThreadConversation
	onBack?: () => void
	onClose?: () => void
	/** Called after something the inbox should reflect: a read, a send. */
	onActivity?: () => void
	startError?: string | null
}) {
	const { id } = conversation
	const label = conversationLabel(conversation)
	const support = conversation.type === 'customer_admin'
	const closed = conversation.status === 'closed'

	const [messages, setMessages] = useState<ChatMessage[]>([])
	const [count, setCount] = useState(0)
	const [loading, setLoading] = useState(true)
	const [loadError, setLoadError] = useState<string | null>(null)
	const [loadingEarlier, setLoadingEarlier] = useState(false)
	const [pending, setPending] = useState<Pending[]>([])
	const [input, setInput] = useState('')
	const [showJump, setShowJump] = useState(false)
	const [attempt, setAttempt] = useState(0)

	const scrollRef = useRef<HTMLDivElement>(null)
	const inputRef = useRef<HTMLTextAreaElement>(null)
	const pinBottom = useRef<ScrollBehavior | null>(null)
	const restoreFrom = useRef<number | null>(null)

	const isNearBottom = () => {
		const el = scrollRef.current
		return !el || el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX
	}

	// Scroll after the DOM has the new rows: to the bottom, or back to where the
	// reader was after earlier messages were added above
	useLayoutEffect(() => {
		const el = scrollRef.current
		if (!el) return
		if (restoreFrom.current !== null) {
			el.scrollTop += el.scrollHeight - restoreFrom.current
			restoreFrom.current = null
		} else if (pinBottom.current) {
			el.scrollTo({ top: el.scrollHeight, behavior: pinBottom.current })
			pinBottom.current = null
		}
	}, [messages, pending, loading])

	const markRead = useCallback(() => {
		if (!id) return
		fetch(`/api/chat/${id}/read`, { method: 'POST' })
			.then(() => onActivity?.())
			.catch(() => {})
	}, [id, onActivity])

	useEffect(() => {
		if (!id) return
		let cancelled = false
		setLoading(true)
		setLoadError(null)
		chatFetch<{ messages: ChatMessage[]; count: number }>(`/api/chat/${id}`)
			.then((data) => {
				if (cancelled) return
				pinBottom.current = 'auto'
				setMessages(data.messages)
				setCount(data.count)
				setLoading(false)
			})
			.catch(() => {
				if (cancelled) return
				setLoadError("Couldn't open this chat. Check your connection and try again.")
				setLoading(false)
			})
		markRead()
		return () => {
			cancelled = true
		}
		// markRead changes with onActivity; reading once per open is enough
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [id, attempt])

	useChatEvents((event) => {
		if (event.type !== 'new_message' || event.message.conversation_id !== id) return
		const msg = event.message
		setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]))
		setCount((c) => c + 1)
		if (msg.sender_role !== 'customer') markRead()
		if (isNearBottom()) pinBottom.current = 'smooth'
		else setShowJump(true)
	})

	const loadEarlier = async () => {
		setLoadingEarlier(true)
		try {
			const data = await chatFetch<{ messages: ChatMessage[]; count: number }>(`/api/chat/${id}?offset=${messages.length}`)
			restoreFrom.current = scrollRef.current?.scrollHeight ?? 0
			setMessages((prev) => [...data.messages.filter((m) => !prev.some((p) => p.id === m.id)), ...prev])
			setCount(data.count)
		} catch {
			// the button stays, so the reader can try again
		} finally {
			setLoadingEarlier(false)
		}
	}

	const send = async (body: string, key = newKey()) => {
		pinBottom.current = 'smooth'
		setPending((prev) => [...prev.filter((p) => p.key !== key), { key, body, status: 'sending', created_at: new Date().toISOString() }])
		try {
			const { message } = await chatFetch<{ message: ChatMessage }>(`/api/chat/${id}/message`, {
				method: 'POST',
				body: JSON.stringify({ body }),
			})
			setMessages((prev) => (prev.some((m) => m.id === message.id) ? prev : [...prev, message]))
			setCount((c) => c + 1)
			setPending((prev) => prev.filter((p) => p.key !== key))
			onActivity?.()
		} catch {
			setPending((prev) => prev.map((p) => (p.key === key ? { ...p, status: 'failed' } : p)))
		}
	}

	const resize = () => {
		const el = inputRef.current
		if (!el) return
		el.style.height = 'auto'
		el.style.height = `${Math.min(el.scrollHeight, 132)}px`
	}

	const submit = (e?: FormEvent) => {
		e?.preventDefault()
		const body = input.trim()
		if (!body || !id) return
		setInput('')
		requestAnimationFrame(resize)
		send(body)
	}

	const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
		if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
			e.preventDefault()
			submit()
		}
	}

	const jumpToLatest = () => {
		setShowJump(false)
		scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' })
	}

	const starting = !id && !startError
	const failedToOpen = startError || loadError

	return (
		<div className="flex h-full min-h-0 w-full min-w-0 flex-col bg-white">
			<header className="flex shrink-0 items-center gap-2.5 border-b border-neutral-200/80 bg-white px-2 py-2 sm:px-3">
				{onBack && (
					<button
						type="button"
						onClick={onBack}
						aria-label="Back to messages"
						className="grid size-10 shrink-0 place-items-center rounded-full text-[#1B1B1B] hover:bg-neutral-100 md:hidden"
					>
						<BackIcon />
					</button>
				)}
				<div className={cn('flex min-w-0 flex-1 items-center gap-2.5', !onBack && 'pl-1.5')}>
					<ChatAvatar label={label} support={support} />
					<div className="min-w-0">
						<p className="truncate text-[15px] font-semibold leading-tight text-[#1B1B1B]">{label}</p>
						<p className="truncate text-xs leading-tight text-neutral-500">
							{closed ? 'Conversation closed' : conversation.subject ? `About: ${conversation.subject}` : support ? 'Help with orders and your account' : 'Seller'}
						</p>
					</div>
				</div>
				{conversation.seller_handle && (
					<LocalizedClientLink
						href={`/sellers/${conversation.seller_handle}`}
						className="shrink-0 rounded-full border border-neutral-200 px-3 py-1.5 text-xs font-medium text-[#432C63] hover:border-[#9B80D2] hover:bg-brandPurpleLighten"
					>
						Visit shop
					</LocalizedClientLink>
				)}
				{onClose && (
					<button
						type="button"
						onClick={onClose}
						aria-label="Close chat"
						className="grid size-10 shrink-0 place-items-center rounded-full text-neutral-500 hover:bg-neutral-100 hover:text-[#1B1B1B]"
					>
						<CloseIcon />
					</button>
				)}
			</header>

			<div className="relative min-h-0 flex-1">
				<div
					ref={scrollRef}
					role="log"
					aria-live="polite"
					aria-label={`Messages with ${label}`}
					onScroll={() => showJump && isNearBottom() && setShowJump(false)}
					className="h-full overflow-y-auto overscroll-contain bg-[#F6F4F9] px-3 pb-3 pt-2 sm:px-5"
				>
					{failedToOpen ? (
						<div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
							<p className="text-sm text-neutral-600">{failedToOpen}</p>
							{loadError && (
								<button
									type="button"
									onClick={() => setAttempt((n) => n + 1)}
									className="rounded-full bg-brandPurple px-4 py-2 text-sm font-medium text-white"
								>
									Try again
								</button>
							)}
						</div>
					) : starting || loading ? (
						<ThreadSkeleton />
					) : messages.length === 0 && pending.length === 0 ? (
						<div className="flex h-full flex-col items-center justify-center gap-3 px-8 text-center">
							<span className="grid size-14 place-items-center rounded-full bg-white text-[#9B80D2] shadow-sm">
								<BubblesIcon />
							</span>
							<p className="text-[15px] font-semibold text-[#1B1B1B]">Say hello to {label}</p>
							<p className="max-w-[260px] text-sm text-neutral-500">
								{support ? 'Tell us what you need help with.' : 'Ask about sizes, stock or delivery before you buy.'}
							</p>
						</div>
					) : (
						<>
							{messages.length < count && (
								<div className="flex justify-center py-2">
									<button
										type="button"
										onClick={loadEarlier}
										disabled={loadingEarlier}
										className="rounded-full bg-white px-3.5 py-1.5 text-xs font-medium text-[#432C63] shadow-sm ring-1 ring-black/5 disabled:opacity-60"
									>
										{loadingEarlier ? 'Loading…' : 'Load earlier messages'}
									</button>
								</div>
							)}
							<MessageRows messages={messages} pending={pending} support={support} onRetry={(p) => send(p.body, p.key)} />
						</>
					)}
				</div>
				{showJump && (
					<button
						type="button"
						onClick={jumpToLatest}
						className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-[#1B1B1B] px-3.5 py-1.5 text-xs font-medium text-white shadow-lg"
					>
						New message
					</button>
				)}
			</div>

			{closed ? (
				<div className="shrink-0 border-t border-neutral-200/80 bg-white px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 text-center text-sm text-neutral-500">
					This conversation was closed.
				</div>
			) : (
				<form onSubmit={submit} className="shrink-0 border-t border-neutral-200/80 bg-white px-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] pt-2.5 sm:px-3">
					<div className="flex items-end gap-2">
						<label htmlFor={`chat-input-${id || 'new'}`} className="sr-only">
							Message {label}
						</label>
						<textarea
							id={`chat-input-${id || 'new'}`}
							ref={inputRef}
							rows={1}
							maxLength={2000}
							enterKeyHint="send"
							value={input}
							disabled={!id}
							onChange={(e) => {
								setInput(e.target.value)
								resize()
							}}
							onKeyDown={onKeyDown}
							placeholder={`Message ${label}`}
							className="max-h-[132px] min-h-11 flex-1 resize-none rounded-[22px] bg-[#F3F1F6] px-4 py-[10px] text-base leading-6 text-[#1B1B1B] outline-none placeholder:text-neutral-400 focus:bg-white focus:ring-2 focus:ring-[#9B80D2]/50 disabled:opacity-60 sm:text-[15px]"
						/>
						<button
							type="submit"
							disabled={!input.trim() || !id}
							aria-label="Send message"
							className="grid size-11 shrink-0 place-items-center rounded-full bg-brandPurple text-white transition-transform active:scale-95 disabled:bg-neutral-200 disabled:text-neutral-400"
						>
							<SendIcon />
						</button>
					</div>
				</form>
			)}
		</div>
	)
}

function ThreadSkeleton() {
	const rows = [
		['self-start', 'w-48'],
		['self-start', 'w-32'],
		['self-end', 'w-56'],
		['self-start', 'w-40'],
		['self-end', 'w-28'],
	]
	return (
		<div aria-hidden className="flex h-full flex-col justify-end gap-2 py-4">
			{rows.map(([side, width], i) => (
				<span key={i} className={cn('h-9 animate-pulse rounded-[18px]', side, width, side === 'self-end' ? 'bg-[#9B80D2]/25' : 'bg-white')} />
			))}
		</div>
	)
}

function MessageRows({
	messages,
	pending,
	support,
	onRetry,
}: {
	messages: ChatMessage[]
	pending: Pending[]
	support: boolean
	onRetry: (p: Pending) => void
}) {
	type Row = { key: string; role: ChatMessage['sender_role']; body: string; created_at: string; name: string; pending?: Pending }
	const all: Row[] = [
		...messages.map((m) => ({ key: m.id, role: m.sender_role, body: m.body, created_at: m.created_at, name: m.sender_name })),
		...pending.map((p) => ({ key: p.key, role: 'customer' as const, body: p.body, created_at: p.created_at, name: '', pending: p })),
	]

	const out: ReactNode[] = []
	all.forEach((row, i) => {
		const prev = all[i - 1]
		const next = all[i + 1]
		const close = (a?: Row, b?: Row) =>
			!!a && !!b && a.role === b.role && sameDay(a.created_at, b.created_at) && Math.abs(+new Date(b.created_at) - +new Date(a.created_at)) < GROUP_GAP_MS
		const first = !close(prev, row)
		const last = !close(row, next)
		const own = row.role === 'customer'
		const admin = row.role === 'admin'

		if (!prev || !sameDay(prev.created_at, row.created_at)) {
			out.push(
				<div key={`day-${row.key}`} className="flex justify-center pb-1 pt-4">
					<span className="rounded-full bg-white/80 px-3 py-1 text-[11px] font-medium text-neutral-500 shadow-sm ring-1 ring-black/5">
						{dayLabel(row.created_at)}
					</span>
				</div>
			)
		}

		out.push(
			<div key={row.key} className={cn('flex items-end gap-2', own ? 'justify-end' : 'justify-start', first ? 'mt-3' : 'mt-0.5')}>
				{!own && (
					<span className="w-8 shrink-0">
						{last && <ChatAvatar label={admin ? 'Maretinda Support' : row.name} support={admin || support} size={32} />}
					</span>
				)}
				<div className={cn('flex max-w-[78%] flex-col sm:max-w-[70%]', own ? 'items-end' : 'items-start')}>
					{admin && first && !support && <span className="mb-1 px-1 text-[11px] font-semibold text-[#A5781F]">Maretinda Support</span>}
					<div
						className={cn(
							'whitespace-pre-wrap break-words rounded-[18px] px-3.5 py-2 text-[15px] leading-[1.4]',
							own
								? 'bg-brandPurple text-white'
								: admin
									? 'bg-[#FFF5D4] text-[#3D2E0A] ring-1 ring-inset ring-[#FFC533]/50'
									: 'bg-white text-[#1B1B1B] shadow-[0_1px_1px_rgba(0,0,0,0.04)] ring-1 ring-inset ring-black/[0.04]',
							own && !first && 'rounded-tr-md',
							own && !last && 'rounded-br-md',
							!own && !first && 'rounded-tl-md',
							!own && !last && 'rounded-bl-md',
							row.pending?.status === 'sending' && 'opacity-70'
						)}
					>
						{row.body}
					</div>
					{row.pending?.status === 'failed' ? (
						<button type="button" onClick={() => onRetry(row.pending!)} className="mt-1 px-1 text-[11px] font-medium text-red-600">
							Not sent. Tap to retry
						</button>
					) : (
						last && (
							<span className="mt-1 px-1 text-[11px] text-neutral-400">
								{row.pending ? 'Sending…' : messageTime(row.created_at)}
							</span>
						)
					)}
				</div>
			</div>
		)
	})
	return <>{out}</>
}
