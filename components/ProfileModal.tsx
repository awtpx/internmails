'use client';

import { Check, RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { EMPTY_PROFILE } from '@/lib/templates';
import type { UserProfile } from '@/lib/types';
import { Overlay } from './Overlay';

export function ProfileModal({
  open,
  onClose,
  profile,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  profile: UserProfile;
  onSave: (next: UserProfile) => void;
}) {
  const [form, setForm] = useState<UserProfile>(profile);

  useEffect(() => {
    if (open) setForm(profile);
  }, [open, profile]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      user_name: form.user_name.trim(),
      role: form.role.trim(),
      skills: form.skills.trim(),
      portfolio_link: form.portfolio_link.trim(),
    });
    onClose();
  };

  return (
    <Overlay
      open={open}
      onClose={onClose}
      variant="modal"
      title="My Profile Defaults"
      description="Saved locally in your browser so outreach templates auto-fill for every company."
      footer={
        <>
          <button
            type="button"
            onClick={() => setForm(EMPTY_PROFILE)}
            className="btn btn-ghost mr-auto text-xs"
          >
            <RotateCcw className="size-3.5" /> Clear
          </button>
          <button type="button" onClick={onClose} className="btn btn-secondary">
            Cancel
          </button>
          <button type="submit" form="profile-defaults-form" className="btn btn-primary">
            <Check className="size-4" /> Save Defaults
          </button>
        </>
      }
    >
      <form id="profile-defaults-form" onSubmit={handleSubmit} className="space-y-4 p-5">
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label htmlFor="prof-name" className="label mb-0">
              Full Name
            </label>
            <span className="var-chip">{'{{user_name}}'}</span>
          </div>
          <input
            id="prof-name"
            value={form.user_name}
            onChange={(e) => setForm((f) => ({ ...f, user_name: e.target.value }))}
            placeholder="e.g. Alex Chen"
            className="input-field"
          />
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label htmlFor="prof-role" className="label mb-0">
              Target Internship Role
            </label>
            <span className="var-chip">{'{{role}}'}</span>
          </div>
          <input
            id="prof-role"
            value={form.role}
            onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}
            placeholder="e.g. Software Engineering"
            className="input-field"
          />
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label htmlFor="prof-skills" className="label mb-0">
              Key Skills &amp; Stack
            </label>
            <span className="var-chip">{'{{skills}}'}</span>
          </div>
          <textarea
            id="prof-skills"
            rows={2}
            value={form.skills}
            onChange={(e) => setForm((f) => ({ ...f, skills: e.target.value }))}
            placeholder="e.g. TypeScript, Next.js, Python, distributed systems and PostgreSQL"
            className="input-field resize-y"
          />
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label htmlFor="prof-portfolio" className="label mb-0">
              Portfolio / GitHub / LinkedIn URL
            </label>
            <span className="var-chip">{'{{portfolio_link}}'}</span>
          </div>
          <input
            id="prof-portfolio"
            type="url"
            value={form.portfolio_link}
            onChange={(e) => setForm((f) => ({ ...f, portfolio_link: e.target.value }))}
            placeholder="https://github.com/yourhandle"
            className="input-field"
          />
        </div>
      </form>
    </Overlay>
  );
}
