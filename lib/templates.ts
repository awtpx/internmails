import type { UserProfile } from './types';

export type TemplateVariable = 'company_name' | 'role' | 'user_name' | 'skills' | 'portfolio_link';

export const TEMPLATE_VARIABLES: { key: TemplateVariable; label: string }[] = [
  { key: 'company_name', label: 'Company' },
  { key: 'role', label: 'Role' },
  { key: 'user_name', label: 'Your name' },
  { key: 'skills', label: 'Skills' },
  { key: 'portfolio_link', label: 'Portfolio' },
];

export interface EmailTemplate {
  id: 'cold' | 'follow-up' | 'referral';
  name: string;
  description: string;
  subject: string;
  body: string;
}

export const DEFAULT_TEMPLATES: EmailTemplate[] = [
  {
    id: 'cold',
    name: 'Cold Internship Application',
    description: 'First-touch outreach with your resume attached.',
    subject: '{{role}} Internship Application - {{user_name}}',
    body: `Hi {{company_name}} Recruiting Team,

My name is {{user_name}}, and I'm reaching out to express my interest in a {{role}} internship at {{company_name}}.

I've been following {{company_name}}'s work closely and would love the opportunity to contribute. My background includes {{skills}}, and I enjoy shipping polished, well-tested work alongside thoughtful teams.

You can find my projects and experience here: {{portfolio_link}}

I've attached my resume for your review. If there is a current or upcoming internship that matches my background, I would be grateful for the chance to interview.

Thank you for your time and consideration.

Best regards,
{{user_name}}
{{portfolio_link}}`,
  },
  {
    id: 'follow-up',
    name: 'Follow-Up After Portal Application',
    description: 'Nudge after applying through the careers portal.',
    subject: 'Following up on my {{role}} internship application - {{user_name}}',
    body: `Hi {{company_name}} Team,

I recently submitted an application for the {{role}} internship through the {{company_name}} careers portal and wanted to follow up directly to reiterate my strong interest.

A quick summary of what I would bring: {{skills}}. A selection of my work is available at {{portfolio_link}}.

I've attached my resume here for convenience. I would welcome the chance to discuss how I could contribute to the team, and I'm happy to share anything else that would be helpful for your review.

Thank you for your time, and I look forward to hearing from you.

Best regards,
{{user_name}}`,
  },
  {
    id: 'referral',
    name: 'Referral / Coffee Chat Request',
    description: 'Ask for a short conversation or a referral.',
    subject: 'Quick 15-minute chat about {{role}} internships at {{company_name}}?',
    body: `Hi there,

My name is {{user_name}}, and I'm a student exploring {{role}} internships. I really admire what {{company_name}} is building and would love to learn more about the team and culture from someone on the inside.

Would you be open to a 15-minute virtual coffee chat in the coming weeks? I'd especially appreciate any advice on how candidates with my background ({{skills}}) can stand out, and, if it feels appropriate after we talk, whether you'd be comfortable referring me.

My portfolio is here: {{portfolio_link}}

Thank you so much for considering this. I know your time is valuable.

Warm regards,
{{user_name}}`,
  },
];

export const EMPTY_PROFILE: UserProfile = { user_name: '', role: '', skills: '', portfolio_link: '' };

const VAR_RE = /\{\{\s*([a-z_]+)\s*\}\}/g;

export function buildVariables(profile: UserProfile, companyName: string): Record<TemplateVariable, string> {
  return {
    company_name: companyName.trim(),
    role: profile.role.trim(),
    user_name: profile.user_name.trim(),
    skills: profile.skills.trim(),
    portfolio_link: profile.portfolio_link.trim(),
  };
}

/** Replaces `{{var}}` tokens. Unknown or empty variables are left in place so they stay visible. */
export function interpolate(text: string, vars: Record<string, string>): string {
  return text.replace(VAR_RE, (match, key: string) => {
    const value = vars[key];
    return value ? value : match;
  });
}

export function findMissingVariables(text: string, vars: Record<string, string>): string[] {
  const missing = new Set<string>();
  for (const m of text.matchAll(VAR_RE)) {
    if (!vars[m[1]]) missing.add(m[1]);
  }
  return [...missing];
}
