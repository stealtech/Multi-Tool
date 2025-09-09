import { NextResponse } from 'next/server';

const ORCH = process.env.NEXT_PUBLIC_ORCH_URL || 'http://localhost:9090';

export async function POST(req, { params }) {
  const { name } = params;
  try {
    const res = await fetch(ORCH + '/restart/' + encodeURIComponent(name), { method: 'POST' });
    if (!res.ok) return NextResponse.json({ error: 'restart failed', status: res.status }, { status: 502 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
