'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import LocalizedClientLink from '@/components/molecules/LocalizedLink/LocalizedLink'
import { cn } from '@/lib/utils'

import { type ChatConversation, chatFetch, conversationLabel, listTime, useChatEvents } from './chat-client'
import { BackIcon, BubblesIcon, ChatAvatar, SearchIcon } from './chat-ui'
import { ChatThread } from './ChatThread'

type Filter = 'all' | 'unread'

function preview(conv: ChatConversation): string {
	const body = conv.last_message_body?.replace(/\s+/g, ' ').trim()
	if (body) return conv.last_message_role === 'customer' ? `You: ${body}` : body
	if (conv.subject) return `About: ${conv.subject}`
	return 'No messages yet'
}

/**
 * The buyer's messages. On a phone the inbox and an open conversation each
 * fill the screen like a chat app; the open conversation is in the URL
 * (?c=), so the phone's back button returns to the list. On desktop it is a
 * two-pane view inside My Account.
 */
export function ChatInbox() {
	const router = useRouter()
	const pathname = usePathname()
	const params = useSearchParams()
	const selectedId = params.get('c')

	const [conversations, setConversations] = useState<ChatConversation[]>([])
	const [loading, setLoading] = useState(true)
	const [failed, setFailed] = useState(false)
	const [query, setQuery] = useState('')
	const [filter, setFilter] = useState<Filter>('all')
	const openedHere = useRef(false)

	const load = useCallback(async () => {
		try {
			const data = await chatFetch<{ conversations: ChatConversation[] }>('/api/chat')
			setConversations(data.conversations)
			setFailed(false)
		} catch {
			setFailed(true)
		} finally {
			setLoading(false)
		}
	}, [])

	useEffect(() => {
		load()
	}, [load])

	useChatEvents(() => {
		load()
	})

	// The inbox covers the page on phones; stop the page behind it scrolling
	useEffect(() => {
		const phone = window.matchMedia('(max-width: 767px)')
		const apply = () => {
			document.documentElement.style.overflow = phone.matches ? 'hidden' : ''
		}
		apply()
		phone.addEventListener('change', apply)
		return () => {
			phone.removeEventListener('change', apply)
			document.documentElement.style.overflow = ''
		}
	}, [])

	const open = (id: string) => {
		setConversations((prev) => prev.map((c) => (c.id === id ? { ...c, unread_customer: 0 } : c)))
		if (id === selectedId) return
		router.push(`${pathname}?c=${encodeURIComponent(id)}`, { scroll: false })
		openedHere.current = true
	}

	const back = () => {
		if (openedHere.current) {
			openedHere.current = false
			router.back()
		} else {
			router.replace(pathname, { scroll: false })
		}
	}

	const unreadTotal = conversations.reduce((sum, c) => sum + (c.unread_customer || 0), 0)
	const unreadChats = conversations.filter((c) => c.unread_customer > 0).length

	const visible = useMemo(() => {
		const q = query.trim().toLowerCase()
		return conversations.filter((c) => {
			if (filter === 'unread' && !(c.unread_customer > 0)) return false
			if (!q) return true
			return [conversationLabel(c), c.subject, c.last_message_body].some((v) => v?.toLowerCase().includes(q))
		})
	}, [conversations, query, filter])

	const selected: ChatConversation | null = selectedId
		? (conversations.find((c) => c.id === selectedId) ??
			({ id: selectedId, type: 'seller_customer', status: 'open', subject: null, seller_name: undefined } as ChatConversation))
		: null

	return (
		<div className="fixed inset-0 z-[70] flex h-[100dvh] bg-white pt-[env(safe-area-inset-top)] md:static md:z-auto md:h-[680px] md:overflow-hidden md:rounded-2xl md:border md:border-neutral-200 md:pt-0 md:shadow-sm">
			<aside className={cn('w-full min-w-0 flex-col md:flex md:w-[340px] md:shrink-0 md:border-r md:border-neutral-200', selected ? 'hidden' : 'flex')}>
				<div className="flex items-center gap-1 px-2 pb-1 pt-2 md:px-5 md:pb-2 md:pt-5">
					<LocalizedClientLink
						href="/user"
						aria-label="Back to my account"
						className="grid size-10 shrink-0 place-items-center rounded-full text-[#1B1B1B] hover:bg-neutral-100 md:hidden"
					>
						<BackIcon />
					</LocalizedClientLink>
					<h2 className="text-xl font-semibold tracking-tight text-[#1B1B1B]">Messages</h2>
					{unreadTotal > 0 && (
						<span className="ml-2 rounded-full bg-[#FFC533] px-2 py-0.5 text-xs font-semibold text-[#432C63]">{unreadTotal} unread</span>
					)}
				</div>

				<div className="px-4 pt-2 md:px-5">
					<label className="relative block">
						<span className="sr-only">Search messages</span>
						<span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400">
							<SearchIcon />
						</span>
						<input
							id="chat-search"
							type="search"
							value={query}
							onChange={(e) => setQuery(e.target.value)}
							placeholder="Search shops or messages"
							className="h-10 w-full rounded-full bg-[#F3F1F6] pl-10 pr-4 text-base text-[#1B1B1B] outline-none placeholder:text-neutral-400 focus:bg-white focus:ring-2 focus:ring-[#9B80D2]/50 md:text-sm"
						/>
					</label>
				</div>

				<div className="flex gap-2 px-4 pb-2 pt-3 md:px-5" role="group" aria-label="Show">
					{(['all', 'unread'] as const).map((f) => (
						<button
							key={f}
							type="button"
							aria-pressed={filter === f}
							onClick={() => setFilter(f)}
							className={cn(
								'rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors',
								filter === f ? 'bg-brandPurple text-white' : 'bg-[#F3F1F6] text-[#432C63] hover:bg-brandPurpleLighten'
							)}
						>
							{f === 'all' ? 'All' : `Unread${unreadChats ? ` (${unreadChats})` : ''}`}
						</button>
					))}
				</div>

				<div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]">
					{loading ? (
						<InboxSkeleton />
					) : failed && conversations.length === 0 ? (
						<div className="flex flex-col items-center gap-3 px-8 py-16 text-center">
							<p className="text-sm text-neutral-600">Couldn&apos;t load your messages.</p>
							<button type="button" onClick={load} className="rounded-full bg-brandPurple px-4 py-2 text-sm font-medium text-white">
								Try again
							</button>
						</div>
					) : conversations.length === 0 ? (
						<div className="flex flex-col items-center gap-3 px-8 py-16 text-center">
							<span className="grid size-16 place-items-center rounded-full bg-brandPurpleLighten text-[#9B80D2]">
								<BubblesIcon size={30} />
							</span>
							<p className="text-[15px] font-semibold text-[#1B1B1B]">No messages yet</p>
							<p className="max-w-[260px] text-sm text-neutral-500">Tap Chat on any shop or product page to ask the seller a question.</p>
							<LocalizedClientLink href="/" className="mt-1 rounded-full bg-brandPurple px-4 py-2 text-sm font-medium text-white">
								Start shopping
							</LocalizedClientLink>
						</div>
					) : visible.length === 0 ? (
						<p className="px-8 py-12 text-center text-sm text-neutral-500">
							{filter === 'unread' && !query ? 'You are all caught up.' : `No chats match “${query.trim()}”.`}
						</p>
					) : (
						<ul role="list" className="pb-2">
							{visible.map((conv) => {
								const label = conversationLabel(conv)
								const unread = conv.unread_customer > 0
								const active = conv.id === selectedId
								return (
									<li key={conv.id}>
										<button
											type="button"
											onClick={() => open(conv.id)}
											aria-current={active ? 'true' : undefined}
											className={cn(
												'flex w-full items-center gap-3 px-4 py-3 text-left transition-colors md:px-5',
												active ? 'bg-[#F1EBF8]' : 'hover:bg-[#F8F6FB] active:bg-[#F1EBF8]'
											)}
										>
											<ChatAvatar label={label} support={conv.type === 'customer_admin'} size={48} />
											<span className="min-w-0 flex-1">
												<span className="flex items-baseline gap-2">
													<span className={cn('truncate text-[15px] text-[#1B1B1B]', unread ? 'font-semibold' : 'font-medium')}>{label}</span>
													<span className={cn('ml-auto shrink-0 text-xs', unread ? 'font-semibold text-[#432C63]' : 'text-neutral-400')}>
														{listTime(conv.last_message_at ?? conv.created_at)}
													</span>
												</span>
												<span className="mt-0.5 flex items-center gap-2">
													<span className={cn('truncate text-sm', unread ? 'text-[#1B1B1B]' : 'text-neutral-500')}>{preview(conv)}</span>
													{unread ? (
														<span className="ml-auto grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-[#FFC533] px-1.5 text-[11px] font-bold text-[#432C63]">
															{conv.unread_customer > 99 ? '99+' : conv.unread_customer}
														</span>
													) : (
														conv.status === 'closed' && (
															<span className="ml-auto shrink-0 rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] text-neutral-500">Closed</span>
														)
													)}
												</span>
											</span>
										</button>
									</li>
								)
							})}
						</ul>
					)}
				</div>
			</aside>

			<section className={cn('min-w-0 flex-1 md:flex', selected ? 'flex' : 'hidden')}>
				{selected ? (
					<ChatThread key={selected.id} conversation={selected} onBack={back} onActivity={load} />
				) : (
					<div className="flex flex-1 flex-col items-center justify-center gap-3 bg-[#F6F4F9] px-8 text-center">
						<span className="grid size-16 place-items-center rounded-full bg-white text-[#9B80D2] shadow-sm">
							<BubblesIcon size={30} />
						</span>
						<p className="text-[15px] font-semibold text-[#1B1B1B]">Select a chat</p>
						<p className="max-w-[260px] text-sm text-neutral-500">Your conversations with sellers and Maretinda Support appear here.</p>
					</div>
				)}
			</section>
		</div>
	)
}

function InboxSkeleton() {
	return (
		<ul aria-hidden className="pb-2">
			{Array.from({ length: 5 }, (_, i) => (
				<li key={i} className="flex items-center gap-3 px-4 py-3 md:px-5">
					<span className="size-12 shrink-0 animate-pulse rounded-full bg-neutral-100" />
					<span className="flex flex-1 flex-col gap-2">
						<span className="h-3.5 w-2/5 animate-pulse rounded bg-neutral-100" />
						<span className="h-3 w-4/5 animate-pulse rounded bg-neutral-100" />
					</span>
				</li>
			))}
		</ul>
	)
}
