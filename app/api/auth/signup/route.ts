import { NextResponse, type NextRequest } from 'next/server';
import { getClientIp, limiters } from '@/lib/rate-limit';
import { getAdminClient } from '@/lib/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/auth/signup
 * Creates an immediately confirmed Supabase user via the server-side admin
 * client (`email_confirm: true`), skipping confirmation emails completely.
 */
export async function POST(req: NextRequest) {
  const admin = getAdminClient();
  if (!admin) {
    return NextResponse.json(
      {
        error:
          'Server signup is unavailable because SUPABASE_SERVICE_ROLE_KEY is not configured in your environment.',
      },
      { status: 503 },
    );
  }

  const ip = getClientIp(req.headers);
  const limit = limiters.signup.consume(ip);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: `Too many sign-up attempts. Try again in ${limit.retryAfter}s.` },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfter) } },
    );
  }

  let body: {
    email?: unknown;
    password?: unknown;
    full_name?: unknown;
    role?: unknown;
    skills?: unknown;
    portfolio_link?: unknown;
  };
  try {
    body = (await req.json()) ?? {};
  } catch {
    return NextResponse.json({ error: 'Request body must be JSON.' }, { status: 400 });
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const fullName = typeof body.full_name === 'string' ? body.full_name.trim() : '';
  const role = typeof body.role === 'string' ? body.role.trim() : '';
  const skills = typeof body.skills === 'string' ? body.skills.trim() : '';
  const portfolioLink = typeof body.portfolio_link === 'string' ? body.portfolio_link.trim() : '';

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
  }
  if (fullName.length < 2 || fullName.length > 100) {
    return NextResponse.json({ error: 'Enter your full name (2–100 characters).' }, { status: 400 });
  }
  if (role.length < 2 || role.length > 120) {
    return NextResponse.json({ error: 'Enter your target internship role.' }, { status: 400 });
  }
  if (skills.length < 2 || skills.length > 400) {
    return NextResponse.json({ error: 'Enter your key skills & stack.' }, { status: 400 });
  }
  if (!/^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(portfolioLink) || portfolioLink.length > 300) {
    return NextResponse.json(
      { error: 'Enter a valid Portfolio / GitHub / LinkedIn URL starting with https:// or http://.' },
      { status: 400 },
    );
  }
  if (password.length < 8 || password.length > 128) {
    return NextResponse.json({ error: 'Password must be between 8 and 128 characters.' }, { status: 400 });
  }

  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: {
      full_name: fullName,
      role,
      skills,
      portfolio_link: portfolioLink,
    },
  });

  if (error) {
    const isDuplicate = /already\s+(been\s+)?registered|already\s+exists/i.test(error.message);
    return NextResponse.json(
      { error: isDuplicate ? 'An account with this email already exists. Please sign in.' : error.message },
      { status: isDuplicate ? 409 : 400 },
    );
  }

  return NextResponse.json({ ok: true, userId: data.user?.id ?? null }, { status: 201 });
}
