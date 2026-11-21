/** Shared domain types used by both the API and the UI. */

export type RoleTag = 'Internship / Campus' | 'Careers / Talent' | 'HR / People' | 'Direct Contact' | 'General';

export interface EmailRecord {
  id: string;
  email: string;
  role_tag: RoleTag;
  priority_score: number;
  source_url: string | null;
  verified_mx: boolean;
  upvotes: number;
  bounce_reports: number;
}

export interface CompanyRecord {
  id: string | null;
  name: string;
  normalized_name: string;
  domain: string | null;
  careers_url: string | null;
  last_scraped_at: string | null;
}

export type SearchSource = 'database_cache' | 'live_discovery';
export type SearchEngine = 'cache' | 'serper' | 'duckduckgo' | 'none';

export interface SearchResult {
  company: CompanyRecord;
  emails: EmailRecord[];
  source: SearchSource;
  engine: SearchEngine;
  /** True when results live in Supabase (ids are real and votable). */
  persisted: boolean;
  durationMs: number;
  /** Number of brand-new emails added during a live refresh of an existing company. */
  newEmailsCount?: number;
  notice?: string;
}

export type DiscoveryStep = 'cache' | 'search' | 'scrape' | 'mx' | 'persist';
export type StepState = 'pending' | 'active' | 'done' | 'skipped';

export type StreamEvent =
  | { type: 'step'; step: DiscoveryStep; state: Exclude<StepState, 'pending'>; detail?: string }
  | { type: 'result'; data: SearchResult; partial?: boolean }
  | { type: 'error'; status: number; message: string; retryAfter?: number };

export type VoteType = 'upvote' | 'bounce';

export interface VoteResponse {
  id: string;
  upvotes: number;
  bounce_reports: number;
  is_active: boolean;
}

export interface UserProfile {
  user_name: string;
  role: string;
  skills: string;
  portfolio_link: string;
}

export type TrackerStatus = 'Drafted' | 'Sent' | 'Replied';

export interface TrackerEntry {
  id: string;
  company: string;
  domain: string | null;
  to: string;
  bcc: string[];
  subject: string;
  template: string;
  status: TrackerStatus;
  createdAt: string;
  updatedAt: string;
}
