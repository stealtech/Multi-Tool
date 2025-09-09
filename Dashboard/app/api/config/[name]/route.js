import { NextResponse } from 'next/server';

const ORCH = process.env.NEXT_PUBLIC_ORCH_URL || 'http://localhost:9090';

export async function GET(req,{ params }) {
  const { name } = params;
  try {
    const r = await fetch(`${ORCH}/config/${encodeURIComponent(name)}`);
    if (!r.ok) return NextResponse.json({ error: 'upstream '+r.status }, { status: r.status });
    const text = await r.text();
    return new NextResponse(text, { status:200, headers:{ 'Content-Type':'text/yaml' }});
  } catch(e){ return NextResponse.json({ error:e.message }, { status:500 }); }
}

export async function PUT(req,{ params }) {
  const { name } = params;
  const body = await req.text();
  try {
    const r = await fetch(`${ORCH}/config/${encodeURIComponent(name)}`, { method:'PUT', body, headers:{ 'Content-Type':'text/yaml' }});
    if (!r.ok) return NextResponse.json({ error: 'upstream '+r.status }, { status: r.status });
    const json = await r.json();
    return NextResponse.json(json);
  } catch(e){ return NextResponse.json({ error:e.message }, { status:500 }); }
}
