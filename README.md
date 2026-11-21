# InternMail

Zero-cost internship outreach & crowdsourced company HR/careers email discovery platform built with **Next.js 15 (App Router, TypeScript)**, **Tailwind CSS v4**, and **Supabase (PostgreSQL)**.

- **$0/month infrastructure**: Supabase Free Tier + Vercel Hobby (or self-hosted Coolify/Docker) + Serper.dev free tier (2,500 queries) with automatic **DuckDuckGo HTML/Lite** fallback.
- **No Puppeteer / Playwright**: Uses lightweight `fetch` with strict 4s `AbortController` timeouts, `cheerio` extraction, and Node.js `dns/promises` (`resolveMx`) verification.
- **Cache-first waterfall**: Cached companies resolve in <100ms via PostgreSQL trigram search and RLS-protected tables; live scrapes are rate-limited in memory (`12` new scrapes per IP per 10 minutes) and saved for every future user.

---

## Local Setup (`localhost:3000`)

### 1. Create a Free Supabase Project & Run `supabase/schema.sql`
1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** in your Supabase dashboard, paste the contents of `supabase/schema.sql`, and click **Run**.
   - This creates `companies`, `company_emails`, `pg_trgm` / FTS indexes, Row Level Security policies, the `increment_email_vote` RPC function, and 5 seed companies (`Vercel`, `Stripe`, `Linear`, `Supabase`, `Cloudflare`).
3. Go to **Project Settings -> API** and copy:
   - Project URL (`NEXT_PUBLIC_SUPABASE_URL`)
   - `anon` `public` key (`NEXT_PUBLIC_SUPABASE_ANON_KEY`)
   - `service_role` `secret` key (`SUPABASE_SERVICE_ROLE_KEY`)

### 2. Configure `.env.local`
Copy `.env.example` to `.env.local`:

```bash
cp .env.example .env.local
```

Fill in your values:

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-public-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key

# Optional: free key from https://serper.dev (2,500 free searches).
# Leave blank to use the built-in DuckDuckGo HTML/Lite fallback.
SERPER_API_KEY=
```

> **Note:** InternMail also runs without Supabase keys (live discovery still works, though shared caching and voting are disabled until Supabase is configured).

### 3. Install & Run

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

---

## Free Production Deployment

### Option A: Vercel (Free Hobby Tier)
1. Push this repository to GitHub/GitLab/Bitbucket.
2. Import the repository in [vercel.com](https://vercel.com).
3. Add the environment variables from `.env.local` (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and optionally `SERPER_API_KEY`) in **Project Settings -> Environment Variables**.
4. Deploy. `/api/search` runs on the Node.js runtime (`export const runtime = 'nodejs'`) so `node:dns` and `cheerio` work out of the box.

### Option B: Coolify / Docker ($0 Self-Hosted)
`next.config.ts` enables `output: 'standalone'` and a production `Dockerfile` is included:
1. Create a new Application in Coolify pointing to this repo using the **Dockerfile** build pack.
2. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` as **Build + Runtime** environment variables (since `NEXT_PUBLIC_*` is inlined during `next build`), and `SUPABASE_SERVICE_ROLE_KEY` / `SERPER_API_KEY` as runtime environment variables.
3. Expose port `3000` and deploy.

---

## Useful Commands

```bash
npm run typecheck   # TypeScript strict check
npm run build       # Production Next.js build
npm run start       # Run production build locally
```
