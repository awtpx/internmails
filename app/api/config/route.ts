import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function cleanUrl(raw: string): string {
  return raw.trim().replace(/\/rest\/v1\/?$/i, '').replace(/\/+$/, '');
}

/**
 * Exposes ONLY public browser-safe Supabase settings at runtime so Vercel
 * deployments where env vars were added or edited after build still connect.
 * Never exposes SUPABASE_SERVICE_ROLE_KEY.
 */
export async function GET() {
  const url = cleanUrl(process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? '');
  const anonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY ?? '').trim();
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? 'https://internmail.awtpx.in').trim().replace(/\/+$/, '');
  const configured =
    /^https?:\/\//.test(url) &&
    !url.includes('your-project-ref') &&
    anonKey.length > 20 &&
    !anonKey.startsWith('your-');

  return NextResponse.json(
    { configured, url: configured ? url : '', anonKey: configured ? anonKey : '', siteUrl },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
