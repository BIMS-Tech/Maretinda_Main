import { adminInviteEmail, teamInviteEmail } from "../invite-emails"

describe("invitation emails", () => {
  const env = { ...process.env }
  beforeEach(() => {
    process.env.ADMIN_URL = "https://admin.example.test/"
    process.env.SELLER_PANEL_URL = "https://seller.example.test"
    delete process.env.VENDOR_URL
  })
  afterAll(() => {
    process.env = env
  })

  it("links an invited admin to the admin's accept page with the token", () => {
    const e = adminInviteEmail({ email: "ana@example.test", token: "a.b+c", expires_at: "2026-12-05T17:31:42Z" })
    expect(e.to).toBe("ana@example.test")
    expect(e.subject).toBe("You're invited to the Maretinda admin")
    expect(e.button).toEqual({ label: "Accept invitation", url: "https://admin.example.test/invite?token=a.b%2Bc" })
    // 17:31 UTC is 1:31 AM the next day in Manila
    expect(e.note).toMatch(/December 6.*1:31.*Philippine time/)
  })

  it("names the shop and the role in a team invite and links to the Seller Centre", () => {
    const e = teamInviteEmail({ email: "jo@example.test", token: "t", role: "admin", shopName: "Santos Crafts" })
    expect(e.subject).toBe("Join Santos Crafts on Maretinda")
    expect(e.paragraphs[0]).toBe("Santos Crafts has invited you to its Maretinda Seller Centre as an admin.")
    expect(e.button?.url).toBe("https://seller.example.test/invite?token=t&email=jo%40example.test")
    expect(e.note).toBe("If the link has expired, ask for a new invite.")
  })

  it("still reads well without a shop name or a known role", () => {
    const e = teamInviteEmail({ email: "jo@example.test", token: "t", role: null, shopName: "  " })
    expect(e.paragraphs[0]).toBe("You've been invited to a shop's Maretinda Seller Centre as a team member.")
  })
})
