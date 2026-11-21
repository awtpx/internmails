'use client';

import { ClipboardList, Download, Search, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { TrackerEntry, TrackerStatus } from '@/lib/types';
import { Overlay } from './Overlay';

const STATUSES: TrackerStatus[] = ['Drafted', 'Sent', 'Replied'];

const STATUS_STYLE: Record<TrackerStatus, string> = {
  Drafted: 'border-line bg-panel text-console',
  Sent: 'border-primary-focus bg-primary-tint text-primary',
  Replied: 'border-success/25 bg-success/10 text-success',
};

function escapeCsv(val: string): string {
  const s = val.replace(/"/g, '""');
  return /[",\n\r]/.test(s) ? `"${s}"` : s;
}

export function AppliedTracker({
  open,
  onClose,
  entries,
  onUpdateStatus,
  onDelete,
  onClearAll,
  onSearchCompany,
}: {
  open: boolean;
  onClose: () => void;
  entries: TrackerEntry[];
  onUpdateStatus: (id: string, status: TrackerStatus) => void;
  onDelete: (id: string) => void;
  onClearAll: () => void;
  onSearchCompany: (company: string) => void;
}) {
  const [filter, setFilter] = useState<'All' | TrackerStatus>('All');
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((item) => {
      if (filter !== 'All' && item.status !== filter) return false;
      if (!q) return true;
      return (
        item.company.toLowerCase().includes(q) ||
        item.to.toLowerCase().includes(q) ||
        item.subject.toLowerCase().includes(q)
      );
    });
  }, [entries, filter, search]);

  const counts = useMemo(() => {
    const map: Record<'All' | TrackerStatus, number> = { All: entries.length, Drafted: 0, Sent: 0, Replied: 0 };
    for (const e of entries) map[e.status] += 1;
    return map;
  }, [entries]);

  const exportCsv = () => {
    const header = ['Company', 'Domain', 'To', 'Bcc', 'Subject', 'Template', 'Status', 'Created At'].join(',');
    const rows = entries.map((e) =>
      [
        e.company,
        e.domain ?? '',
        e.to,
        e.bcc.join('; '),
        e.subject,
        e.template,
        e.status,
        e.createdAt,
      ]
        .map(escapeCsv)
        .join(','),
    );
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `internmail-applications-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Overlay
      open={open}
      onClose={onClose}
      variant="drawer"
      widthClass="max-w-3xl"
      title="Application Tracker"
      description="Stored locally in your browser. Every 'Open in Gmail' click is logged automatically."
      footer={
        entries.length > 0 ? (
          <>
            <button type="button" onClick={onClearAll} className="btn btn-ghost mr-auto text-xs text-muted hover:text-strong">
              <Trash2 className="size-3.5" /> Clear history
            </button>
            <button type="button" onClick={exportCsv} className="btn btn-secondary text-xs">
              <Download className="size-3.5" /> Export CSV
            </button>
            <button type="button" onClick={onClose} className="btn btn-primary text-xs">
              Done
            </button>
          </>
        ) : undefined
      }
    >
      <div className="p-5">
        {entries.length === 0 ? (
          <div className="py-16 text-center">
            <div className="mx-auto flex size-12 items-center justify-center rounded-full border border-line bg-panel">
              <ClipboardList className="size-5 text-muted" />
            </div>
            <h3 className="mt-4 font-display text-base font-semibold text-ink">No applications logged yet</h3>
            <p className="mx-auto mt-1.5 max-w-sm text-sm text-muted">
              Search a company, pick a recruiting contact and click <strong>Open in Gmail</strong> to start tracking your
              outreach.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Filters */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5">
                {(['All', ...STATUSES] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setFilter(tab)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                      filter === tab
                        ? 'border-primary bg-primary-tint text-primary'
                        : 'border-line bg-surface text-console hover:bg-panel'
                    }`}
                  >
                    {tab}
                    <span className="font-mono text-[11px] opacity-80">{counts[tab]}</span>
                  </button>
                ))}
              </div>
              <div className="relative w-full sm:w-56">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 size-3.5 text-placeholder" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter by company or email"
                  className="input-field h-8 pl-8 text-xs"
                />
              </div>
            </div>

            {/* Table */}
            <div className="overflow-x-auto rounded-lg border border-line">
              <table className="w-full min-w-[560px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-line bg-panel text-[11.5px] font-medium uppercase tracking-wider text-muted">
                    <th className="py-2.5 pl-4 pr-2">Company</th>
                    <th className="px-2 py-2.5">Recipient(s)</th>
                    <th className="px-2 py-2.5">Date</th>
                    <th className="px-2 py-2.5">Status</th>
                    <th className="w-10 py-2.5 pr-3" />
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((item) => (
                    <tr key={item.id} className="border-b border-line last:border-b-0 hover:bg-row-hover">
                      <td className="py-3 pl-4 pr-2">
                        <button
                          type="button"
                          onClick={() => {
                            onSearchCompany(item.company);
                            onClose();
                          }}
                          className="font-medium text-ink hover:text-primary hover:underline"
                        >
                          {item.company}
                        </button>
                        <p className="max-w-[200px] truncate text-[11.5px] text-muted" title={item.subject}>
                          {item.subject}
                        </p>
                      </td>
                      <td className="px-2 py-3">
                        <span className="block font-mono text-xs text-ink">{item.to}</span>
                        {item.bcc.length > 0 && (
                          <span className="text-[11px] text-muted">+{item.bcc.length} in Bcc</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-2 py-3 font-mono text-xs text-muted">
                        {new Date(item.createdAt).toLocaleDateString()}
                      </td>
                      <td className="px-2 py-3">
                        <select
                          aria-label={`Status for ${item.company}`}
                          value={item.status}
                          onChange={(e) => onUpdateStatus(item.id, e.target.value as TrackerStatus)}
                          className={`cursor-pointer rounded-full border px-2.5 py-1 text-xs font-medium outline-none focus:border-primary ${
                            STATUS_STYLE[item.status]
                          }`}
                        >
                          {STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 pr-3 text-right">
                        <button
                          type="button"
                          onClick={() => onDelete(item.id)}
                          className="icon-btn size-7"
                          aria-label={`Delete ${item.company} entry`}
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filtered.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-sm text-muted">
                        No applications match this filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </Overlay>
  );
}
