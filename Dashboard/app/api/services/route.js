import { NextResponse } from 'next/server';

const ORCH = process.env.NEXT_PUBLIC_ORCH_URL || 'http://localhost:9090';

export async function GET() {
  try {
    const res = await fetch(ORCH + '/services', { cache: 'no-store' });
    if (!res.ok) return NextResponse.json({ error: 'upstream ' + res.status }, { status: 502 });
    const data = await res.json();
    return NextResponse.json(data, { status: 200 });
  } catch (e) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
