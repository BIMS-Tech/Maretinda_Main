import { FormEvent, KeyboardEvent, ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { useNavigate, useSearchParams } from "react-router-dom"
import { clx } from "@medusajs/ui"
import {
  ChatConversation,
  ChatMessage,
  useChatConversations,
  useChatMessages,
  useChatSSE,
  useMarkRead,
  useSendMessage,
} from "@hooks/api/chat"
import { fetchQuery } from "../../lib/client/client"

// ─── Helpers ──────────────────────────────────────────────────────────────────

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
const daysAgo = (d: Date) => Math.round((startOfDay(new Date()) - startOfDay(d)) / 86_400_000)
const sameDay = (a: string, b: string) => startOfDay(new Date(a)) === startOfDay(new Date(b))

function listTime(iso: string | null): string {
  if (!iso) return ""
  const d = new Date(iso)
  const ago = daysAgo(d)
  if (ago <= 0) return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
  if (ago === 1) return "Yesterday"
  if (ago < 7) return d.toLocaleDateString([], { weekday: "short" })
  return d.toLocaleDateString([], { month: "short", day: "numeric" })
}

function dayLabel(iso: string): string {
  const d = new Date(iso)
  const ago = daysAgo(d)
  if (ago <= 0) return "Today"
  if (ago === 1) return "Yesterday"
  const sameYear = d.getFullYear() === new Date().getFullYear()
  return d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) })
}

const messageTime = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })

function partyLabel(conv?: ChatConversation): string {
  if (!conv) return "Customer"
  if (conv.type === "seller_admin") return "Maretinda Support"
  return conv.customer_name || "Customer"
}

function preview(conv: ChatConversation): string {
  const body = conv.last_message_body?.replace(/\s+/g, " ").trim()
  if (body) return conv.last_message_role === "seller" ? `You: ${body}` : body
  return conv.subject ? `About: ${conv.subject}` : "No messages yet"
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join("") || "?"

// ─── Pieces ───────────────────────────────────────────────────────────────────

// Soft tints so two buyers with the same initials still look different
const TINTS = [
  "bg-[#F1EBF8] text-[#432C63]",
  "bg-[#FFF1D1] text-[#6B4A00]",
  "bg-[#E3F4EC] text-[#1F5C40]",
  "bg-[#FDE7E1] text-[#7A2E1C]",
  "bg-[#E4EEFB] text-[#1F3F6B]",
]
const tint = (key: string) => TINTS[[...key].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % TINTS.length]

function Avatar({ conv, size = 40 }: { conv?: ChatConversation; size?: 32 | 40 | 44 }) {
  const support = conv?.type === "seller_admin"
  return (
    <span
      aria-hidden
      style={{ width: size, height: size }}
      className={clx(
        "grid shrink-0 place-items-center rounded-full font-semibold ring-1 ring-inset ring-black/5",
        size === 32 ? "text-[11px]" : "text-sm",
        support ? "bg-[rgb(var(--brand-yellow))] text-[#432C63]" : tint(conv?.customer_id ?? partyLabel(conv))
      )}
    >
      {support ? "M" : initials(partyLabel(conv))}
    </span>
  )
}

const svg = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const

const BubblesIcon = () => (
  <svg {...svg} width={28} height={28} strokeWidth={1.6}>
    <path d="M21 11.5a7.5 7.5 0 01-11.2 6.5L4 19.5l1.5-4.6A7.5 7.5 0 1121 11.5z" />
    <path d="M9 11.5h.01M12.5 11.5h.01M16 11.5h.01" strokeWidth={2.4} />
  </svg>
)

// ─── Thread ───────────────────────────────────────────────────────────────────

const NEAR_BOTTOM_PX = 120
const GROUP_GAP_MS = 5 * 60_000

function ChatPanel({ convId, summary, onBack }: { convId: string; summary?: ChatConversation; onBack: () => void }) {
  const [input, setInput] = useState("")
  const [earlier, setEarlier] = useState<ChatMessage[]>([])
  const [loadingEarlier, setLoadingEarlier] = useState(false)
  const [showJump, setShowJump] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const restoreFrom = useRef<number | null>(null)
  const seen = useRef(0)

  const { data, isLoading, isError, refetch } = useChatMessages(convId)
  const sendMsg = useSendMessage(convId)
  const markRead = useMarkRead()

  const conv = summary ?? data?.conversation
  const latest = data?.messages ?? []
  const messages = useMemo(
    () => [...earlier.filter((m) => !latest.some((l) => l.id === m.id)), ...latest],
    [earlier, latest]
  )
  const total = Math.max(data?.count ?? 0, messages.length)
  const label = partyLabel(conv)

  const nearBottom = () => {
    const el = scrollRef.current
    return !el || el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX
  }

  useEffect(() => {
    markRead.mutate(convId)
    // once per conversation opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [convId])

  // First load and your own messages go to the bottom; a customer's new
  // message only scrolls you down if you were already near it
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    if (restoreFrom.current !== null) {
      el.scrollTop += el.scrollHeight - restoreFrom.current
      restoreFrom.current = null
      return
    }
    const grew = latest.length > seen.current
    const lastMsg = latest[latest.length - 1]
    if (seen.current === 0 || sendMsg.isPending || lastMsg?.sender_role === "seller" || (grew && nearBottom())) {
      el.scrollTo({ top: el.scrollHeight, behavior: seen.current === 0 ? "auto" : "smooth" })
    } else if (grew) {
      setShowJump(true)
      if (lastMsg) markRead.mutate(convId)
    }
    seen.current = latest.length
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latest.length, sendMsg.isPending])

  const loadEarlier = async () => {
    setLoadingEarlier(true)
    try {
      const older = await fetchQuery(`/vendor/chat/${convId}`, { method: "GET", query: { offset: messages.length } })
      restoreFrom.current = scrollRef.current?.scrollHeight ?? 0
      setEarlier((prev) => [...(older.messages as ChatMessage[]).filter((m) => !prev.some((p) => p.id === m.id)), ...prev])
    } finally {
      setLoadingEarlier(false)
    }
  }

  const resize = () => {
    const el = inputRef.current
    if (!el) return
    el.style.height = "auto"
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`
  }

  const send = (body: string) => sendMsg.mutate({ body })

  const submit = (e?: FormEvent) => {
    e?.preventDefault()
    const body = input.trim()
    if (!body || sendMsg.isPending) return
    setInput("")
    requestAnimationFrame(resize)
    send(body)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      submit()
    }
  }

  const pendingBody = sendMsg.isPending || sendMsg.isError ? sendMsg.variables?.body : undefined

  return (
    <div className="flex h-full min-h-0 w-full min-w-0 flex-col">
      <div className="flex shrink-0 items-center gap-2.5 border-b border-ui-border-base px-2 py-2 md:px-4 md:py-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to messages"
          className="grid size-10 shrink-0 place-items-center rounded-full text-ui-fg-base hover:bg-ui-bg-base-hover md:hidden"
        >
          <svg {...svg} width={22} height={22}>
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>
        <Avatar conv={conv} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-ui-fg-base">{label}</p>
          <p className="truncate text-xs text-ui-fg-muted">
            {conv?.status === "closed" ? "Conversation closed" : conv?.subject ? `About: ${conv.subject}` : "Buyer"}
          </p>
        </div>
      </div>

      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollRef}
          role="log"
          aria-live="polite"
          aria-label={`Messages with ${label}`}
          onScroll={() => showJump && nearBottom() && setShowJump(false)}
          className="h-full overflow-y-auto overscroll-contain bg-ui-bg-subtle px-3 pb-3 pt-2 md:px-5"
        >
          {isLoading ? (
            <div className="flex h-full items-center justify-center">
              <div className="size-6 animate-spin rounded-full border-2 border-ui-border-interactive border-t-transparent" />
            </div>
          ) : isError ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
              <p className="text-sm text-ui-fg-subtle">Couldn't open this chat.</p>
              <button type="button" onClick={() => refetch()} className="rounded-full bg-ui-button-inverted px-4 py-2 text-sm font-medium text-ui-fg-on-inverted">
                Try again
              </button>
            </div>
          ) : messages.length === 0 && !pendingBody ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 px-8 text-center text-ui-fg-muted">
              <BubblesIcon />
              <p className="text-sm">No messages yet. Say hello to {label}.</p>
            </div>
          ) : (
            <>
              {messages.length < total && (
                <div className="flex justify-center py-2">
                  <button
                    type="button"
                    onClick={loadEarlier}
                    disabled={loadingEarlier}
                    className="rounded-full bg-ui-bg-base px-3.5 py-1.5 text-xs font-medium text-ui-fg-base shadow-elevation-card-rest disabled:opacity-60"
                  >
                    {loadingEarlier ? "Loading…" : "Load earlier messages"}
                  </button>
                </div>
              )}
              <MessageRows
                messages={messages}
                pending={pendingBody ? { body: pendingBody, failed: sendMsg.isError } : undefined}
                onRetry={() => pendingBody && send(pendingBody)}
              />
            </>
          )}
        </div>
        {showJump && (
          <button
            type="button"
            onClick={() => {
              setShowJump(false)
              scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" })
            }}
            className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-ui-fg-base px-3.5 py-1.5 text-xs font-medium text-ui-bg-base shadow-elevation-flyout"
          >
            New message
          </button>
        )}
      </div>

      {conv?.status === "closed" ? (
        <div className="shrink-0 border-t border-ui-border-base px-4 py-3 text-center text-sm text-ui-fg-muted">
          This conversation was closed.
        </div>
      ) : (
        <form onSubmit={submit} className="shrink-0 border-t border-ui-border-base bg-ui-bg-base px-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] pt-2.5 md:px-4">
          <div className="flex items-end gap-2">
            <label htmlFor="seller-chat-input" className="sr-only">
              Reply to {label}
            </label>
            <textarea
              id="seller-chat-input"
              ref={inputRef}
              rows={1}
              maxLength={2000}
              enterKeyHint="send"
              value={input}
              onChange={(e) => {
                setInput(e.target.value)
                resize()
              }}
              onKeyDown={onKeyDown}
              placeholder={`Reply to ${label}`}
              className="max-h-[132px] min-h-11 flex-1 resize-none rounded-[22px] bg-ui-bg-field px-4 py-[10px] text-base leading-6 text-ui-fg-base shadow-borders-base outline-none placeholder:text-ui-fg-muted focus:shadow-borders-interactive-with-active md:text-sm"
            />
            <button
              type="submit"
              disabled={!input.trim() || sendMsg.isPending}
              aria-label="Send reply"
              className="grid size-11 shrink-0 place-items-center rounded-full bg-ui-button-inverted text-ui-fg-on-inverted transition-transform active:scale-95 disabled:bg-ui-bg-disabled disabled:text-ui-fg-disabled"
            >
              <svg {...svg}>
                <path d="M5 12h13M13 6l6 6-6 6" />
              </svg>
            </button>
          </div>
        </form>
      )}
    </div>
  )
}

function MessageRows({
  messages,
  pending,
  onRetry,
}: {
  messages: ChatMessage[]
  pending?: { body: string; failed: boolean }
  onRetry: () => void
}) {
  type Row = { key: string; role: ChatMessage["sender_role"]; body: string; created_at: string; name: string; state?: "sending" | "failed" }
  const all: Row[] = messages.map((m) => ({ key: m.id, role: m.sender_role, body: m.body, created_at: m.created_at, name: m.sender_name }))
  if (pending) {
    all.push({ key: "pending", role: "seller", body: pending.body, created_at: new Date().toISOString(), name: "", state: pending.failed ? "failed" : "sending" })
  }

  const close = (a?: Row, b?: Row) =>
    !!a && !!b && a.role === b.role && sameDay(a.created_at, b.created_at) && Math.abs(+new Date(b.created_at) - +new Date(a.created_at)) < GROUP_GAP_MS

  const out: ReactNode[] = []
  all.forEach((row, i) => {
    const prev = all[i - 1]
    const next = all[i + 1]
    const first = !close(prev, row)
    const last = !close(row, next)
    const own = row.role === "seller"
    const admin = row.role === "admin"

    if (!prev || !sameDay(prev.created_at, row.created_at)) {
      out.push(
        <div key={`day-${row.key}`} className="flex justify-center pb-1 pt-4">
          <span className="rounded-full bg-ui-bg-base px-3 py-1 text-[11px] font-medium text-ui-fg-muted shadow-elevation-card-rest">
            {dayLabel(row.created_at)}
          </span>
        </div>
      )
    }

    out.push(
      <div key={row.key} className={clx("flex", own ? "justify-end" : "justify-start", first ? "mt-3" : "mt-0.5")}>
        <div className={clx("flex max-w-[80%] flex-col md:max-w-[70%]", own ? "items-end" : "items-start")}>
          {admin && first && <span className="mb-1 px-1 text-[11px] font-medium text-[#7A5600]">Maretinda Support</span>}
          <div
            className={clx(
              "whitespace-pre-wrap break-words rounded-[18px] px-3.5 py-2 text-sm leading-[1.45]",
              own
                ? "bg-ui-button-inverted text-ui-fg-on-inverted"
                : admin
                  ? "bg-[#FFF6DC] text-[#3D2E0A] ring-1 ring-inset ring-[#FFC533]/60"
                  : "bg-ui-bg-base text-ui-fg-base shadow-elevation-card-rest",
              own && !first && "rounded-tr-md",
              own && !last && "rounded-br-md",
              !own && !first && "rounded-tl-md",
              !own && !last && "rounded-bl-md",
              row.state === "sending" && "opacity-70"
            )}
          >
            {row.body}
          </div>
          {row.state === "failed" ? (
            <button type="button" onClick={onRetry} className="mt-1 px-1 text-[11px] font-medium text-ui-fg-error">
              Not sent. Tap to retry
            </button>
          ) : (
            last && <span className="mt-1 px-1 text-[11px] text-ui-fg-muted">{row.state === "sending" ? "Sending…" : messageTime(row.created_at)}</span>
          )}
        </div>
      </div>
    )
  })
  return <>{out}</>
}

// ─── Inbox ────────────────────────────────────────────────────────────────────

export function Messages() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const selectedId = params.get("c")
  const openedHere = useRef(false)
  const [search, setSearch] = useState("")
  const [filter, setFilter] = useState<"all" | "unread">("all")
  const { data, isLoading } = useChatConversations()

  useChatSSE()

  const all = data?.conversations || []
  const unreadChats = all.filter((c) => c.unread_seller > 0).length
  const conversations = all.filter((c) => {
    if (filter === "unread" && !(c.unread_seller > 0)) return false
    const s = search.trim().toLowerCase()
    if (!s) return true
    return [partyLabel(c), c.subject, c.last_message_body].some((v) => v?.toLowerCase().includes(s))
  })
  const selected = all.find((c) => c.id === selectedId)

  // Opening a chat adds a history entry, so the phone's back button returns
  // to the list instead of leaving Messages
  const open = (id: string) => {
    if (id === selectedId) return
    setParams({ c: id })
    openedHere.current = true
  }
  const back = () => {
    if (openedHere.current) {
      openedHere.current = false
      navigate(-1)
    } else {
      setParams({}, { replace: true })
    }
  }

  return (
    <div className="flex h-[calc(100dvh-81px)] min-h-[420px] overflow-hidden rounded-xl border border-ui-border-base bg-ui-bg-base shadow-elevation-card-rest">
      <div className={clx("w-full min-w-0 flex-col md:flex md:w-80 md:shrink-0 md:border-r md:border-ui-border-base xl:w-96", selectedId ? "hidden" : "flex")}>
        <div className="flex items-center gap-2 px-4 pb-2 pt-4">
          <h1 className="text-lg font-semibold text-ui-fg-base">Messages</h1>
          {(data?.unread ?? 0) > 0 && (
            <span className="rounded-full bg-[rgb(var(--brand-yellow))] px-2 py-0.5 text-xs font-semibold text-[#432C63]">{data!.unread} unread</span>
          )}
        </div>
        <div className="px-4 pt-1">
          <label className="relative block">
            <span className="sr-only">Search messages</span>
            <svg {...svg} width={18} height={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ui-fg-muted">
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.5-3.5" />
            </svg>
            <input
              id="seller-chat-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search customers or messages"
              className="h-10 w-full rounded-full bg-ui-bg-field pl-10 pr-4 text-base text-ui-fg-base shadow-borders-base outline-none placeholder:text-ui-fg-muted focus:shadow-borders-interactive-with-active md:text-sm"
            />
          </label>
        </div>
        <div className="flex gap-2 px-4 pb-2 pt-3" role="group" aria-label="Show">
          {(["all", "unread"] as const).map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className={clx(
                "rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors",
                filter === f ? "bg-ui-button-inverted text-ui-fg-on-inverted" : "bg-ui-bg-component text-ui-fg-subtle hover:bg-ui-bg-component-hover"
              )}
            >
              {f === "all" ? "All" : `Unread${unreadChats ? ` (${unreadChats})` : ""}`}
            </button>
          ))}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {isLoading ? (
            <div className="flex h-32 items-center justify-center">
              <div className="size-5 animate-spin rounded-full border-2 border-ui-border-interactive border-t-transparent" />
            </div>
          ) : conversations.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-8 py-14 text-center text-ui-fg-muted">
              <BubblesIcon />
              <p className="text-sm">
                {search.trim()
                  ? `No chats match “${search.trim()}”.`
                  : filter === "unread"
                    ? "You are all caught up."
                    : "No messages yet. Buyers' questions about your products appear here."}
              </p>
            </div>
          ) : (
            <ul role="list" className="pb-2">
              {conversations.map((conv) => {
                const unread = conv.unread_seller > 0
                return (
                  <li key={conv.id}>
                    <button
                      type="button"
                      onClick={() => open(conv.id)}
                      aria-current={conv.id === selectedId ? "true" : undefined}
                      className={clx(
                        "flex w-full items-start gap-3 px-4 py-3 text-left transition-colors",
                        conv.id === selectedId ? "bg-ui-bg-base-pressed" : "hover:bg-ui-bg-base-hover"
                      )}
                    >
                      <Avatar conv={conv} size={44} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline gap-2">
                          <span className={clx("truncate text-sm text-ui-fg-base", unread ? "font-semibold" : "font-medium")}>{partyLabel(conv)}</span>
                          <span className={clx("ml-auto shrink-0 text-xs", unread ? "font-semibold text-ui-fg-interactive" : "text-ui-fg-muted")}>
                            {listTime(conv.last_message_at ?? conv.created_at)}
                          </span>
                        </span>
                        <span className="mt-0.5 flex items-center gap-2">
                          <span className={clx("truncate text-sm", unread ? "text-ui-fg-base" : "text-ui-fg-subtle")}>{preview(conv)}</span>
                          {unread && (
                            <span className="ml-auto grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-[rgb(var(--brand-yellow))] px-1.5 text-[11px] font-bold text-[#432C63]">
                              {conv.unread_seller > 99 ? "99+" : conv.unread_seller}
                            </span>
                          )}
                        </span>
                        {conv.subject && conv.last_message_body && (
                          <span className="mt-1 block truncate text-xs text-ui-fg-muted">About: {conv.subject}</span>
                        )}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>

      <div className={clx("min-w-0 flex-1 md:flex", selectedId ? "flex" : "hidden")}>
        {selectedId ? (
          <ChatPanel key={selectedId} convId={selectedId} summary={selected} onBack={back} />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 bg-ui-bg-subtle px-8 text-center text-ui-fg-muted">
            <BubblesIcon />
            <p className="text-sm font-medium text-ui-fg-base">Select a chat</p>
            <p className="max-w-[260px] text-sm">Buyers' questions about your products and orders appear here.</p>
          </div>
        )}
      </div>
    </div>
  )
}
