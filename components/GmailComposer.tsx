'use client';

import {
  Check,
  Copy,
  Info,
  Mail,
  Paperclip,
  Plus,
  RotateCcw,
  Send,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { copyToClipboard, isMobileDevice, launchCompose } from '@/lib/compose';
import {
  buildVariables,
  DEFAULT_TEMPLATES,
  findMissingVariables,
  interpolate,
  TEMPLATE_VARIABLES,
  type EmailTemplate,
  type TemplateVariable,
} from '@/lib/templates';
import type { EmailRecord, UserProfile } from '@/lib/types';
import { useLocalStorage } from '@/lib/use-local-storage';

type TemplateOverrides = Partial<Record<EmailTemplate['id'], { subject: string; body: string }>>;

export function GmailComposer({
  companyName,
  domain,
  selectedEmails,
  totalCompanyEmails,
  onSelectAllEmails,
  onClearEmails,
  onUnselectEmail,
  profile,
  onOpenProfile,
  onSentLog,
  onNotify,
}: {
  companyName: string;
  domain: string | null;
  selectedEmails: EmailRecord[];
  totalCompanyEmails: number;
  onSelectAllEmails: () => void;
  onClearEmails: () => void;
  onUnselectEmail: (id: string) => void;
  profile: UserProfile;
  onOpenProfile: () => void;
  onSentLog: (entry: {
    company: string;
    domain: string | null;
    to: string;
    bcc: string[];
    subject: string;
    template: string;
  }) => void;
  onNotify: (message: string, kind?: 'success' | 'info' | 'error') => void;
}) {
  const [templateId, setTemplateId] = useState<EmailTemplate['id']>('cold');
  const [savedTemplates, setSavedTemplates] = useLocalStorage<TemplateOverrides>('internmail:templates:v1', {});
  // Default to placing all selected company emails in To: so one click opens Gmail ready to send.
  const [allInTo, setAllInTo] = useState(true);
  const [customEmails, setCustomEmails] = useState<string[]>([]);
  const [customInput, setCustomInput] = useState('');
  const [editMode, setEditMode] = useState<'draft' | 'template'>('draft');
  const [mobile, setMobile] = useState(false);
  const [copiedDraft, setCopiedDraft] = useState(false);

  // Per-company/template draft overrides when the user tweaks the interpolated text directly.
  const [draftSubject, setDraftSubject] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [isDraftDirty, setIsDraftDirty] = useState(false);

  const activeFieldRef = useRef<'subject' | 'body'>('body');
  const subjectRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setMobile(isMobileDevice());
  }, []);

  // Reset manual custom emails when switching companies.
  useEffect(() => {
    setCustomEmails([]);
    setIsDraftDirty(false);
  }, [companyName]);

  const baseTemplate = useMemo(
    () => DEFAULT_TEMPLATES.find((t) => t.id === templateId) ?? DEFAULT_TEMPLATES[0],
    [templateId],
  );

  const rawSubject = savedTemplates[templateId]?.subject ?? baseTemplate.subject;
  const rawBody = savedTemplates[templateId]?.body ?? baseTemplate.body;
  const isTemplateCustomized = Boolean(savedTemplates[templateId]);

  const vars = useMemo(() => buildVariables(profile, companyName), [profile, companyName]);
  const interpolatedSubject = useMemo(() => interpolate(rawSubject, vars), [rawSubject, vars]);
  const interpolatedBody = useMemo(() => interpolate(rawBody, vars), [rawBody, vars]);

  // Keep live draft synced with interpolated template unless the user edited the live draft directly.
  useEffect(() => {
    if (!isDraftDirty) {
      setDraftSubject(interpolatedSubject);
      setDraftBody(interpolatedBody);
    }
  }, [interpolatedSubject, interpolatedBody, isDraftDirty]);

  // Sort selected emails by priority_score DESC so the highest priority sits in To:.
  const orderedRecipients = useMemo(() => {
    const sorted = [...selectedEmails].sort(
      (a, b) => b.priority_score - a.priority_score || b.upvotes - a.upvotes,
    );
    const list = sorted.map((e) => ({ id: e.id as string | null, email: e.email, score: e.priority_score }));
    for (const ce of customEmails) {
      if (!list.some((item) => item.email === ce)) {
        list.push({ id: null, email: ce, score: 0 });
      }
    }
    return list;
  }, [selectedEmails, customEmails]);

  const toRecipients = useMemo(
    () => (allInTo ? orderedRecipients : orderedRecipients.slice(0, 1)),
    [allInTo, orderedRecipients],
  );
  const bccRecipients = useMemo(
    () => (allInTo ? [] : orderedRecipients.slice(1)),
    [allInTo, orderedRecipients],
  );

  const effectiveSubject = editMode === 'template' ? interpolatedSubject : draftSubject;
  const effectiveBody = editMode === 'template' ? interpolatedBody : draftBody;

  const missingVars = useMemo(
    () => findMissingVariables(`${effectiveSubject}\n${effectiveBody}`, vars),
    [effectiveSubject, effectiveBody, vars],
  );

  const addCustomEmail = () => {
    const clean = customInput.trim().toLowerCase();
    if (!clean) return;
    if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(clean)) {
      onNotify('Enter a valid email address.', 'error');
      return;
    }
    if (!orderedRecipients.some((r) => r.email === clean)) {
      setCustomEmails((prev) => [...prev, clean]);
    }
    setCustomInput('');
  };

  const insertToken = (key: TemplateVariable) => {
    const token = editMode === 'template' ? `{{${key}}}` : vars[key] || `{{${key}}}`;
    const target = activeFieldRef.current;
    const el = target === 'subject' ? subjectRef.current : bodyRef.current;

    if (!el) {
      if (editMode === 'template') {
        updateTemplateField('body', `${rawBody}${rawBody.endsWith(' ') || rawBody.endsWith('\n') ? '' : ' '}${token}`);
      } else {
        setIsDraftDirty(true);
        setDraftBody((prev) => `${prev}${prev.endsWith(' ') || prev.endsWith('\n') ? '' : ' '}${token}`);
      }
      return;
    }

    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    const next = el.value.slice(0, start) + token + el.value.slice(end);

    if (editMode === 'template') {
      updateTemplateField(target, next);
    } else {
      setIsDraftDirty(true);
      if (target === 'subject') setDraftSubject(next);
      else setDraftBody(next);
    }

    window.requestAnimationFrame(() => {
      el.focus();
      const pos = start + token.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const updateTemplateField = (field: 'subject' | 'body', value: string) => {
    setSavedTemplates((prev) => ({
      ...prev,
      [templateId]: {
        subject: field === 'subject' ? value : (prev[templateId]?.subject ?? baseTemplate.subject),
        body: field === 'body' ? value : (prev[templateId]?.body ?? baseTemplate.body),
      },
    }));
  };

  const resetCurrent = () => {
    if (editMode === 'template') {
      setSavedTemplates((prev) => {
        const next = { ...prev };
        delete next[templateId];
        return next;
      });
      onNotify('Template reset to default.', 'info');
    } else {
      setIsDraftDirty(false);
      setDraftSubject(interpolatedSubject);
      setDraftBody(interpolatedBody);
      onNotify('Draft synced with template & profile.', 'info');
    }
  };

  const handleLaunchGmail = () => {
    if (orderedRecipients.length === 0) {
      onNotify('Select or add at least one recipient email first.', 'error');
      return;
    }
    const to = toRecipients.map((r) => r.email);
    const bcc = bccRecipients.map((r) => r.email);
    const target = launchCompose({ to, bcc, subject: effectiveSubject, body: effectiveBody });

    onSentLog({
      company: companyName,
      domain,
      to: to.join(', '),
      bcc,
      subject: effectiveSubject,
      template: baseTemplate.name,
    });

    onNotify(
      target === 'mailto'
        ? 'Opening your mail app & logged to Applications.'
        : 'Opened Gmail draft in a new tab & logged to Applications.',
      'success',
    );
  };

  const handleCopyAll = async () => {
    const lines = [
      `To: ${toRecipients.map((r) => r.email).join(', ') || '(none)'}`,
      bccRecipients.length ? `Bcc: ${bccRecipients.map((r) => r.email).join(', ')}` : null,
      `Subject: ${effectiveSubject}`,
      '',
      effectiveBody,
    ]
      .filter((x) => x !== null)
      .join('\n');
    const ok = await copyToClipboard(lines);
    if (ok) {
      setCopiedDraft(true);
      onNotify('Recipients, subject and body copied to clipboard.', 'success');
      window.setTimeout(() => setCopiedDraft(false), 2000);
    } else {
      onNotify('Could not access clipboard.', 'error');
    }
  };

  return (
    <aside className="card flex flex-col overflow-hidden" aria-label="Gmail composer">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-panel px-5 py-3.5">
        <div className="flex items-center gap-2">
          <span className="flex size-7 items-center justify-center rounded-md bg-primary-tint text-primary">
            <Mail className="size-4" />
          </span>
          <div>
            <h2 className="font-display text-[15px] font-semibold text-ink">Outreach Composer</h2>
            <p className="text-[11.5px] text-muted">
              {orderedRecipients.length === 0
                ? 'Select contacts on the left or add one below'
                : `${orderedRecipients.length} recipient${orderedRecipients.length === 1 ? '' : 's'} ready`}
            </p>
          </div>
        </div>

        {/* Draft vs Template mode switch */}
        <div className="inline-flex rounded-md border border-line bg-surface p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setEditMode('draft')}
            className={`rounded px-2.5 py-1 font-medium transition-colors ${
              editMode === 'draft' ? 'bg-primary-tint text-primary' : 'text-muted hover:text-ink'
            }`}
          >
            Live Draft
          </button>
          <button
            type="button"
            onClick={() => setEditMode('template')}
            className={`rounded px-2.5 py-1 font-medium transition-colors ${
              editMode === 'template' ? 'bg-primary-tint text-primary' : 'text-muted hover:text-ink'
            }`}
          >
            Edit Template
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-4 p-5">
        {/* Recipients: To Email & optional Bcc */}
        <div className="rounded-lg border border-line bg-panel/60 p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-muted">To Email Field</span>
              {totalCompanyEmails > 0 && selectedEmails.length < totalCompanyEmails && (
                <button
                  type="button"
                  onClick={() => {
                    setAllInTo(true);
                    onSelectAllEmails();
                  }}
                  className="rounded-full border border-primary-focus bg-primary-tint px-2 py-0.5 text-[11px] font-medium text-primary hover:bg-primary-tint-hover"
                >
                  + Add all {totalCompanyEmails} to To:
                </button>
              )}
              {selectedEmails.length > 0 && (
                <button
                  type="button"
                  onClick={onClearEmails}
                  className="text-[11px] text-muted hover:text-ink hover:underline"
                >
                  Clear
                </button>
              )}
            </div>
            <div className="flex items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-console">
                <input
                  type="checkbox"
                  checked={allInTo}
                  onChange={(e) => setAllInTo(e.target.checked)}
                  className="size-3.5 accent-primary"
                />
                <span>All in To:</span>
              </label>
              <span className="group relative inline-flex items-center text-muted" tabIndex={0}>
                <Info className="size-3.5" />
                <span className="tooltip right-0 top-full mt-1.5">
                  When checked, every selected company email goes directly into Gmail&apos;s To: field. Uncheck to
                  keep only the top contact in To: and move the rest to Bcc: to reduce bulk-recipient flags.
                </span>
              </span>
            </div>
          </div>

          {orderedRecipients.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
              <span>No recipients in To: yet. Check contacts on the left or add one below.</span>
              {totalCompanyEmails > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setAllInTo(true);
                    onSelectAllEmails();
                  }}
                  className="btn btn-secondary h-7 px-2.5 text-xs"
                >
                  Add all {totalCompanyEmails} emails to To:
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-1.5 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="w-8 shrink-0 font-mono text-[11px] font-semibold uppercase text-muted">To:</span>
                {toRecipients.map((r) => (
                  <RecipientPill
                    key={r.email}
                    email={r.email}
                    onRemove={() =>
                      r.id ? onUnselectEmail(r.id) : setCustomEmails((p) => p.filter((x) => x !== r.email))
                    }
                  />
                ))}
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await copyToClipboard(toRecipients.map((r) => r.email).join(', '));
                    onNotify(ok ? 'To: email list copied.' : 'Could not copy.', ok ? 'success' : 'error');
                  }}
                  className="icon-btn ml-auto size-6"
                  title="Copy all To: emails"
                  aria-label="Copy all To: emails"
                >
                  <Copy className="size-3.5" />
                </button>
              </div>
              {bccRecipients.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="w-8 shrink-0 font-mono text-[11px] font-semibold uppercase text-muted">Bcc:</span>
                  {bccRecipients.map((r) => (
                    <RecipientPill
                      key={r.email}
                      email={r.email}
                      onRemove={() =>
                        r.id ? onUnselectEmail(r.id) : setCustomEmails((p) => p.filter((x) => x !== r.email))
                      }
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Manual email adder */}
          <div className="mt-2.5 flex items-center gap-1.5">
            <input
              type="email"
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addCustomEmail();
                }
              }}
              placeholder="Add custom recruiter email (e.g. alex@company.com)"
              className="input-field h-8 py-1 text-xs"
            />
            <button type="button" onClick={addCustomEmail} className="btn btn-secondary h-8 px-2.5 text-xs">
              <Plus className="size-3.5" /> Add
            </button>
          </div>
        </div>

        {/* Template selector */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label htmlFor="template-select" className="label mb-0">
              Outreach Template
            </label>
            {(isDraftDirty || isTemplateCustomized) && (
              <button
                type="button"
                onClick={resetCurrent}
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
              >
                <RotateCcw className="size-3" />
                {editMode === 'template' ? 'Reset template' : 'Resync draft'}
              </button>
            )}
          </div>
          <div className="grid gap-1.5 sm:grid-cols-3">
            {DEFAULT_TEMPLATES.map((tpl) => {
              const active = tpl.id === templateId;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => {
                    setTemplateId(tpl.id);
                    setIsDraftDirty(false);
                  }}
                  className={`rounded-md border px-2.5 py-2 text-left transition-colors ${
                    active
                      ? 'border-primary bg-primary-tint text-primary'
                      : 'border-line bg-surface text-console hover:bg-panel'
                  }`}
                >
                  <p className="truncate text-xs font-semibold">{tpl.name}</p>
                  <p className={`mt-0.5 truncate text-[11px] ${active ? 'text-primary/80' : 'text-muted'}`}>
                    {tpl.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Variable chips */}
        <div>
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted">
              Click a chip to insert at cursor {editMode === 'template' ? '(variable token)' : '(resolved value)'}:
            </span>
            <button
              type="button"
              onClick={onOpenProfile}
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              <SlidersHorizontal className="size-3" /> Edit defaults
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {TEMPLATE_VARIABLES.map((v) => {
              const filled = Boolean(vars[v.key]);
              return (
                <button
                  key={v.key}
                  type="button"
                  onClick={() => insertToken(v.key)}
                  className="var-chip"
                  title={filled ? `${v.label}: ${vars[v.key]}` : `Set ${v.label} in My Profile Defaults`}
                >
                  <span>{`{{${v.key}}}`}</span>
                  {filled && <Check className="size-3 text-success" />}
                </button>
              );
            })}
          </div>
        </div>

        {missingVars.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary-focus bg-primary-tint/50 px-3 py-2 text-xs text-console">
            <span>
              Unfilled placeholders:{' '}
              <span className="font-mono font-medium text-ink">
                {missingVars.map((m) => `{{${m}}}`).join(', ')}
              </span>
            </span>
            <button type="button" onClick={onOpenProfile} className="font-semibold text-primary hover:underline">
              Fill in Profile Defaults
            </button>
          </div>
        )}

        {/* Subject */}
        <div>
          <label htmlFor="composer-subject" className="label">
            Subject {editMode === 'template' && <span className="font-normal text-muted">(template)</span>}
          </label>
          <input
            id="composer-subject"
            ref={subjectRef}
            value={editMode === 'template' ? rawSubject : draftSubject}
            onFocus={() => {
              activeFieldRef.current = 'subject';
            }}
            onChange={(e) => {
              if (editMode === 'template') {
                updateTemplateField('subject', e.target.value);
              } else {
                setIsDraftDirty(true);
                setDraftSubject(e.target.value);
              }
            }}
            className="input-field font-medium"
          />
        </div>

        {/* Body */}
        <div>
          <label htmlFor="composer-body" className="label">
            Message Body {editMode === 'template' && <span className="font-normal text-muted">(template)</span>}
          </label>
          <textarea
            id="composer-body"
            ref={bodyRef}
            rows={11}
            value={editMode === 'template' ? rawBody : draftBody}
            onFocus={() => {
              activeFieldRef.current = 'body';
            }}
            onChange={(e) => {
              if (editMode === 'template') {
                updateTemplateField('body', e.target.value);
              } else {
                setIsDraftDirty(true);
                setDraftBody(e.target.value);
              }
            }}
            className="input-field scrollbar-thin min-h-[220px] resize-y leading-6"
          />
        </div>

        {/* Attachment reminder */}
        <div className="flex items-center gap-2 rounded-md border border-line bg-panel px-3 py-2 text-xs text-console">
          <Paperclip className="size-3.5 shrink-0 text-primary" />
          <span>Attach your PDF resume directly inside the opened Gmail window.</span>
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={handleLaunchGmail}
            disabled={orderedRecipients.length === 0}
            className="btn btn-primary flex-1 py-2.5"
          >
            <Send className="size-4" />
            {mobile
              ? `Open in Mail App (${orderedRecipients.length})`
              : `Open in Gmail (${toRecipients.length} in To:)`}
          </button>
          <button type="button" onClick={handleCopyAll} className="btn btn-secondary py-2.5">
            {copiedDraft ? <Check className="size-4 text-success" /> : <Copy className="size-4" />}
            Copy Email &amp; Body
          </button>
        </div>
      </div>
    </aside>
  );
}

function RecipientPill({ email, onRemove }: { email: string; onRemove: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-primary-focus bg-surface py-0.5 pl-2.5 pr-1 font-mono text-[11.5px] text-ink">
      {email}
      <button
        type="button"
        onClick={onRemove}
        className="rounded-full p-0.5 text-muted hover:bg-hover-tint hover:text-ink"
        aria-label={`Remove ${email}`}
      >
        <X className="size-3" />
      </button>
    </span>
  );
}
