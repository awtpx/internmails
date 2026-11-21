'use client';

import { X } from 'lucide-react';
import { useEffect } from 'react';

/** Accessible overlay shell used by the profile modal and tracker drawer. */
export function Overlay({
  open,
  onClose,
  title,
  description,
  variant,
  children,
  footer,
  widthClass,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  variant: 'modal' | 'drawer';
  children: React.ReactNode;
  footer?: React.ReactNode;
  widthClass?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const panel =
    variant === 'drawer'
      ? `fixed inset-y-0 right-0 flex w-full ${widthClass ?? 'max-w-3xl'} animate-slide-in flex-col border-l border-line bg-surface shadow-modal`
      : `relative flex max-h-[90vh] w-full ${widthClass ?? 'max-w-lg'} animate-pop-in flex-col rounded-xl border border-line bg-surface shadow-modal`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={title}>
      <button
        type="button"
        aria-label="Close"
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 animate-fade-in cursor-default bg-backdrop"
      />
      <div className={panel}>
        <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-ink">{title}</h2>
            {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
          </div>
          <button type="button" onClick={onClose} className="icon-btn -mr-1.5 -mt-1" aria-label="Close">
            <X className="size-4.5" />
          </button>
        </header>
        <div className="scrollbar-thin flex-1 overflow-y-auto">{children}</div>
        {footer && <footer className="flex items-center justify-end gap-2 border-t border-line bg-panel px-5 py-3">{footer}</footer>}
      </div>
    </div>
  );
}
