import { Container, Heading, Input, Label, Select, Text, Textarea } from "@medusajs/ui"
import { useQuery } from "@tanstack/react-query"
import { ReactNode } from "react"

import { useCampaigns } from "../../hooks/api/campaigns"
import type { HeroSettings } from "../../hooks/api/site-settings"
import { sdk } from "../../lib/client"

/** Maretinda's own active promotions with a code (never a shop's), from /admin/platform-promotions. */
type PlatformPromo = { id: string; code: string; discount_label: string; min_order: number | null; first_order_only: boolean }

/** What the store shows when a field is left empty (matches backend CARD_DEFAULTS). */
const DEFAULT = {
  welcome_eyebrow: "Welcome offer",
  welcome_button_label: "Claim",
  welcome_link: "/vouchers",
  festival_eyebrow: "Sari-Sari Festival",
  festival_headline: "Up to 70% off\nlocal brands",
  festival_button_label: "Shop now",
  festival_link: "/categories",
}

const peso = (n: number) => `₱${n.toLocaleString("en-PH")}`
const day = (d?: string | Date | null) => (d ? new Date(d).toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" }) : "")

const Row = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <div className="grid grid-cols-1 items-start gap-2 border-b border-ui-border-base py-3 last:border-0 md:grid-cols-[180px_1fr] md:gap-4">
    <div>
      <Label className="text-sm font-medium text-ui-fg-base">{label}</Label>
      {hint && <Text size="small" className="mt-0.5 text-ui-fg-muted">{hint}</Text>}
    </div>
    <div>{children}</div>
  </div>
)

/** The promotion's own wording, as the store words it: "₱200 off", "first order over ₱1,500". */
const describePromo = (p: PlatformPromo | null) => {
  if (!p) return { title: "", note: "" }
  const min = p.min_order ? peso(p.min_order) : ""
  const note = min ? `${p.first_order_only ? "first order" : "orders"} over ${min}` : p.first_order_only ? "on your first order" : ""
  return { title: p.discount_label, note }
}

type Set = (key: keyof HeroSettings, value: string) => void

/**
 * The two cards beside the home page hero: the yellow welcome offer (a
 * promotion) and the dark festival card (a campaign, or your own text). Each
 * can be automatic, pinned, or hidden, and its words and link changed.
 */
export const SidebarCards = ({ form, set }: { form: HeroSettings; set: Set }) => {
  const { data: platform } = useQuery({
    queryKey: ["admin", "platform-promotions"],
    queryFn: () => sdk.client.fetch<{ promotions: PlatformPromo[] }>("/admin/platform-promotions"),
  })
  const { campaigns = [] } = useCampaigns({ limit: 100 } as any)
  const now = Date.now()
  const activePromos = platform?.promotions ?? []
  const liveCampaigns = (campaigns as any[]).filter((c) => !c.ends_at || new Date(c.ends_at).getTime() > now)

  const welcomeMode = form.welcome_mode ?? (form.welcome_promo_code ? "promo" : "auto")
  const festivalMode = form.festival_mode ?? (form.featured_campaign_id ? "campaign" : "auto")

  // What the store will show, for the preview
  const promo =
    welcomeMode === "off"
      ? null
      : welcomeMode === "promo"
        ? activePromos.find((p) => p.code === form.welcome_promo_code) ?? null
        : activePromos.find((p) => p.code === form.welcome_promo_code) ??
          activePromos.find((p) => p.discount_label.startsWith("₱")) ??
          activePromos[0] ??
          null
  const promoWords = describePromo(promo)
  const campaign =
    festivalMode === "campaign" || festivalMode === "auto"
      ? liveCampaigns.find((c) => c.id === form.featured_campaign_id) ?? (festivalMode === "auto" ? liveCampaigns.find((c) => !c.starts_at || new Date(c.starts_at).getTime() <= now) : null) ?? null
      : null
  const showFestival = festivalMode !== "off" && !(festivalMode === "campaign" && !campaign)
  const festivalHeadline = form.festival_headline || DEFAULT.festival_headline
  const festivalEyebrow = form.festival_eyebrow || campaign?.name || DEFAULT.festival_eyebrow
  const festivalEnds = campaign ? campaign.ends_at : festivalMode !== "off" ? form.festival_ends_at : null

  return (
    <Container className="divide-y p-0" data-testid="sidebar-cards">
      <div className="px-6 py-4">
        <Heading level="h2" className="text-base font-semibold">Sidebar cards</Heading>
        <Text size="small" className="text-ui-fg-muted">
          The two cards beside the hero. Leave a text box empty to use the wording shown in grey. The store updates within 5 minutes of saving.
        </Text>
      </div>

      <div className="grid grid-cols-1 gap-6 px-6 py-5 lg:grid-cols-[1fr_300px]">
        <div className="flex flex-col gap-8">
          {/* Welcome offer */}
          <section>
            <Text weight="plus" className="mb-1">Yellow card: welcome offer</Text>
            <Row label="Show" hint="It never shows a code that can't be used: with no such promotion, it is hidden.">
              <Select value={welcomeMode} onValueChange={(v) => set("welcome_mode", v)}>
                <Select.Trigger aria-label="Yellow card"><Select.Value /></Select.Trigger>
                <Select.Content>
                  <Select.Item value="auto">The first active promotion</Select.Item>
                  <Select.Item value="promo">This promotion</Select.Item>
                  <Select.Item value="off">Hide this card</Select.Item>
                </Select.Content>
              </Select>
            </Row>
            {welcomeMode === "promo" && (
              <Row label="Promotion" hint="Maretinda's own active promotions with a code (shops' are left out), from Promotions.">
                <Select value={form.welcome_promo_code || undefined} onValueChange={(v) => set("welcome_promo_code", v)}>
                  <Select.Trigger aria-label="Promotion"><Select.Value placeholder="Choose a promotion" /></Select.Trigger>
                  <Select.Content>
                    {activePromos.map((p) => (
                      <Select.Item key={p.id} value={p.code}>
                        {p.code} · {p.discount_label}
                        {p.first_order_only ? " · first order only" : ""}
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select>
                {!activePromos.length && <Text size="small" className="mt-1 text-ui-fg-error">No active platform promotion has a code. Create one in Promotions.</Text>}
              </Row>
            )}
            {welcomeMode !== "off" && (
              <>
                <Row label="Small label"><Input placeholder={DEFAULT.welcome_eyebrow} value={form.welcome_eyebrow ?? ""} onChange={(e) => set("welcome_eyebrow", e.target.value)} /></Row>
                <Row label="Big text" hint="Taken from the promotion unless you write it.">
                  <Input placeholder={promoWords.title} value={form.welcome_title ?? ""} onChange={(e) => set("welcome_title", e.target.value)} />
                </Row>
                <Row label="Line below" hint="Say only what the promotion's rules really are.">
                  <Input placeholder={promoWords.note || "e.g. on your first order"} value={form.welcome_note ?? ""} onChange={(e) => set("welcome_note", e.target.value)} />
                </Row>
                <Row label="Button">
                  <div className="grid grid-cols-2 gap-2">
                    <Input placeholder={DEFAULT.welcome_button_label} value={form.welcome_button_label ?? ""} onChange={(e) => set("welcome_button_label", e.target.value)} />
                    <Input placeholder={DEFAULT.welcome_link} value={form.welcome_link ?? ""} onChange={(e) => set("welcome_link", e.target.value)} />
                  </div>
                </Row>
              </>
            )}
          </section>

          {/* Festival / campaign */}
          <section>
            <Text weight="plus" className="mb-1">Dark card: campaign or festival</Text>
            <Row label="Show">
              <Select value={festivalMode} onValueChange={(v) => set("festival_mode", v)}>
                <Select.Trigger aria-label="Dark card"><Select.Value /></Select.Trigger>
                <Select.Content>
                  <Select.Item value="auto">The running campaign, or else my text</Select.Item>
                  <Select.Item value="campaign">This campaign</Select.Item>
                  <Select.Item value="custom">My text only</Select.Item>
                  <Select.Item value="off">Hide this card</Select.Item>
                </Select.Content>
              </Select>
            </Row>
            {festivalMode === "campaign" && (
              <Row label="Campaign" hint="From Promotions → Campaigns. The card links to its page and counts down to its end.">
                <Select value={form.featured_campaign_id || undefined} onValueChange={(v) => set("featured_campaign_id", v)}>
                  <Select.Trigger aria-label="Campaign"><Select.Value placeholder="Choose a campaign" /></Select.Trigger>
                  <Select.Content>
                    {liveCampaigns.map((c) => (
                      <Select.Item key={c.id} value={c.id}>
                        {c.name}
                        {c.ends_at ? ` · until ${day(c.ends_at)}` : ""}
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select>
                {!liveCampaigns.length && <Text size="small" className="mt-1 text-ui-fg-error">No campaign is running. Create one in Promotions → Campaigns.</Text>}
              </Row>
            )}
            {festivalMode !== "off" && (
              <>
                <Row label="Small label" hint="The campaign's name unless you write one.">
                  <Input placeholder={campaign?.name || DEFAULT.festival_eyebrow} value={form.festival_eyebrow ?? ""} onChange={(e) => set("festival_eyebrow", e.target.value)} />
                </Row>
                <Row label="Headline" hint="Two short lines read best. Only promise what the sellers' prices really offer.">
                  <Textarea rows={2} placeholder={DEFAULT.festival_headline} value={form.festival_headline ?? ""} onChange={(e) => set("festival_headline", e.target.value)} />
                </Row>
                <Row label="Button" hint="Label and where it goes: a store path like /categories/home, or a full https:// link.">
                  <div className="grid grid-cols-2 gap-2">
                    <Input placeholder={DEFAULT.festival_button_label} value={form.festival_button_label ?? ""} onChange={(e) => set("festival_button_label", e.target.value)} />
                    <Input placeholder={campaign ? `/campaigns/${campaign.id}` : DEFAULT.festival_link} value={form.festival_link ?? ""} onChange={(e) => set("festival_link", e.target.value)} />
                  </div>
                </Row>
                {festivalMode !== "campaign" && (
                  <Row label="Ends" hint="Optional, for your own text: shows a countdown and takes the card down when it passes.">
                    <Input
                      type="datetime-local"
                      value={form.festival_ends_at ? toLocalInput(form.festival_ends_at) : ""}
                      onChange={(e) => set("festival_ends_at", e.target.value ? new Date(e.target.value).toISOString() : "")}
                    />
                  </Row>
                )}
              </>
            )}
          </section>
        </div>

        {/* Preview, in the store's colours */}
        <div className="flex flex-col gap-3 lg:sticky lg:top-4 lg:self-start" aria-label="Preview">
          <Text size="small" weight="plus" className="text-ui-fg-subtle">Preview</Text>
          <div className="flex flex-col gap-3 rounded-xl p-3" style={{ background: "linear-gradient(180deg, #372248 0%, #432C63 100%)" }}>
            {promo ? (
              <div className="relative overflow-hidden rounded-xl p-4" style={{ backgroundColor: "#FFC533", color: "#432C63" }}>
                <div className="text-[10px] font-bold uppercase tracking-[0.16em] opacity-70">{form.welcome_eyebrow || DEFAULT.welcome_eyebrow}</div>
                <div className="mt-1 font-serif text-[28px] leading-none">{form.welcome_title || promoWords.title}</div>
                {(form.welcome_note || promoWords.note) && <div className="mt-1 text-[12px] font-medium opacity-85">{form.welcome_note || promoWords.note}</div>}
                <div className="mt-4 flex items-center justify-between">
                  <code className="rounded-md px-2 py-0.5 font-mono text-[11px] font-bold" style={{ backgroundColor: "#432C63", color: "#FFC533" }}>{promo.code}</code>
                  <span className="text-[12px] font-bold">{form.welcome_button_label || DEFAULT.welcome_button_label} →</span>
                </div>
              </div>
            ) : (
              <Text size="small" className="rounded-xl border border-dashed border-white/30 p-4 text-center text-white/70">Yellow card hidden</Text>
            )}
            {showFestival ? (
              <div className="relative overflow-hidden rounded-xl p-4 text-white" style={{ backgroundColor: "#372248" }}>
                <div className="text-[10px] font-bold uppercase tracking-[0.16em]" style={{ color: "#FFC533" }}>{festivalEyebrow}</div>
                <div className="mt-1 font-serif text-[20px] leading-tight">
                  {festivalHeadline.split("\n").map((line, i, all) => (
                    <span key={i}>
                      {line}
                      {i < all.length - 1 && <br />}
                    </span>
                  ))}
                </div>
                <div className="mt-4 flex items-center justify-between text-[11px]">
                  <span className="text-white/70">{festivalEnds ? `Ends ${day(festivalEnds)}` : ""}</span>
                  <span className="rounded-full bg-white px-3 py-1 font-bold" style={{ color: "#432C63" }}>{form.festival_button_label || DEFAULT.festival_button_label}</span>
                </div>
              </div>
            ) : (
              <Text size="small" className="rounded-xl border border-dashed border-white/30 p-4 text-center text-white/70">Dark card hidden</Text>
            )}
          </div>
          {!promo && welcomeMode !== "off" && (
            <Text size="small" className="text-ui-fg-muted">No active promotion to show, so the yellow card is hidden on the store.</Text>
          )}
        </div>
      </div>
    </Container>
  )
}

/** An ISO time as the value a datetime-local input takes, in the admin's own time zone. */
function toLocalInput(iso: string) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
