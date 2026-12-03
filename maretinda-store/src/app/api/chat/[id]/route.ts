import { cookies } from 'next/headers'
import { NextRequest, NextResponse } from 'next/server'

const BACKEND = process.env.MEDUSA_BACKEND_URL || 'http://localhost:9000'
const PUB_KEY = process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY ?? ''

async function getToken() {
  const jar = await cookies()
  return jar.get('_medusa_jwt')?.value
}

function authHeaders(token: string) {
  return {
    Authorization: `Bearer ${token}`,
    'x-publishable-api-key': PUB_KEY,
  }
}

// GET /api/chat/:id?offset=  → GET /store/chat/:id (offset loads earlier messages)
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const token = await getToken()
    if (!token) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

    const query = new URLSearchParams()
    for (const key of ['offset', 'limit']) {
      const value = req.nextUrl.searchParams.get(key)
      if (value && /^\d+$/.test(value)) query.set(key, value)
    }
    const res = await fetch(`${BACKEND}/store/chat/${id}${query.size ? `?${query}` : ''}`, {
      headers: authHeaders(token),
      cache: 'no-store',
    })
    const data = await res.json().catch(() => ({ message: 'Bad response from backend' }))
    return NextResponse.json(data, { status: res.status })
  } catch (err: any) {
    console.error('[/api/chat/[id] GET]', err?.message)
    return NextResponse.json({ message: 'Chat service unavailable' }, { status: 503 })
  }
}
