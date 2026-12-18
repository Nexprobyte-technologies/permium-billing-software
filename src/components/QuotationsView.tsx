import { useState } from 'react';
import { FileText, MessageCircle, Plus, ReceiptText, ShieldAlert } from 'lucide-react';
import { api } from '../lib/api';
import {
  formatDisplayDate,
  formatINR,
  sanitizeWhatsAppUrl,
} from '../lib/billing';
import type {
  BusinessWorkspace,
  Invoice,
  Quotation,
  QuotationStatus,
  RoleName,
  ViewId,
} from '../types';

interface QuotationsViewProps {
  workspace: BusinessWorkspace;
  activeRole: RoleName;
  onUpdateWorkspace: (biz: BusinessWorkspace) => void;
  onNavigate: (view: ViewId) => void;
  onPreviewInvoice: (inv: Invoice) => void;
  notify: (msg: string) => void;
}

const STATUSES: QuotationStatus[] = ['Sent', 'Viewed', 'Accepted', 'Rejected'];

const STATUS_BADGE: Record<QuotationStatus, string> = {
  Sent: 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800',
  Viewed: 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800',
  Accepted: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  Rejected: 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800',
};

export function QuotationsView({
  workspace,
  activeRole,
  onUpdateWorkspace,
  onNavigate,
  onPreviewInvoice,
  notify,
}: QuotationsViewProps) {
  const { profile, quotes, products } = workspace;
  const [busyId, setBusyId] = useState<number | null>(null);
  const canCreateBills = profile.rolePermissions[activeRole]?.createBills ?? false;

  const handleConvert = async (quote: Quotation) => {
    if (!canCreateBills) {
      notify('Current role cannot convert quotations to invoices');
      return;
    }
    setBusyId(quote.id);
    try {
      const res = await api.convertQuote(profile.id, quote.id);
      onUpdateWorkspace(res.business);
      notify(`${quote.no} converted to ${res.invoice.no} · stock deducted`);
      onPreviewInvoice(res.invoice);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to convert quotation');
    } finally {
      setBusyId(null);
    }
  };

  const handleStatusChange = async (quote: Quotation, nextStatus: QuotationStatus) => {
    setBusyId(quote.id);
    try {
      const res = await api.updateQuoteStatus(profile.id, quote.id, nextStatus);
      onUpdateWorkspace(res.business);
      notify(`${quote.no} marked ${nextStatus}`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not update status');
    } finally {
      setBusyId(null);
    }
  };

  const headerMeta = [
    profile.gstin && profile.gstin !== 'Non-GST' ? `GSTIN ${profile.gstin}` : 'Non-GST',
    profile.address,
    profile.state,
    profile.phone ? `Phone: ${profile.phone}` : '',
    profile.email ? `Email: ${profile.email}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {profile.logo ? (
            <img
              src={profile.logo}
              alt={`${profile.brandName} logo`}
              className="w-11 h-11 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
            />
          ) : (
            <div className="w-11 h-11 rounded-lg bg-indigo-600 text-white font-bold flex items-center justify-center shrink-0">
              {profile.brandName[0]?.toUpperCase() || 'B'}
            </div>
          )}
          <div className="min-w-0">
            <div className="font-bold text-base text-slate-900 dark:text-slate-100 truncate">
              {profile.brandName}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 break-words">
              {headerMeta}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('billing')}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition"
        >
          <Plus size={16} /> New quotation
        </button>
      </div>

      {!canCreateBills && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl p-3.5 text-sm text-amber-800 dark:text-amber-300 flex items-center gap-2">
          <ShieldAlert size={16} className="shrink-0" />
          <span>
            Role <b>{activeRole}</b> has read-only access to billing conversions.
          </span>
        </div>
      )}

      <div className="flex flex-wrap gap-2 items-center">
        {STATUSES.map((status) => (
          <div
            key={status}
            className={`px-3 py-1.5 rounded-md border text-xs font-semibold ${STATUS_BADGE[status]}`}
          >
            {status}:{' '}
            <span className="font-mono tabular-nums">
              {quotes.filter((q) => q.status === status).length}
            </span>
          </div>
        ))}
      </div>

      {quotes.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center">
          <FileText size={28} className="mx-auto text-slate-400" />
          <div className="font-semibold text-slate-900 dark:text-slate-100 mt-3">
            No quotations yet
          </div>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Create a GST or Non-GST quotation from Smart Billing / POS and convert accepted estimates into tax invoices with one click.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('billing')}
            className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold"
          >
            <Plus size={15} /> Create quotation
          </button>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {quotes.map((q) => {
            const waText = `Hello ${q.customer}, your ${profile.brandName} quotation ${q.no} for ${formatINR(q.total)} is valid till ${formatDisplayDate(q.expiry)}. Please reply to accept.`;
            const waHref = sanitizeWhatsAppUrl(q.phone, waText);

            return (
              <section
                key={q.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-base text-slate-900 dark:text-slate-100 font-mono">
                        {q.no}
                      </div>
                      <div className="text-sm text-slate-500 dark:text-slate-400">
                        {q.customer}
                        {q.phone ? ` · +91 ${q.phone}` : ''}
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded border text-xs font-semibold ${STATUS_BADGE[q.status]}`}
                    >
                      {q.status}
                    </span>
                  </div>

                  <div className="mt-3 space-y-1.5 text-sm border-t border-slate-100 dark:border-slate-800 pt-3">
                    {q.lines.map((line, idx) => {
                      const prod = products.find((p) => p.id === line.pid);
                      const lineAmount = line.qty * line.rate * (1 - line.disc / 100);
                      return (
                        <div key={`${q.id}-${idx}`} className="flex justify-between gap-2">
                          <span className="text-slate-700 dark:text-slate-300 truncate">
                            {prod?.name || 'Item'} × <span className="font-mono">{line.qty}</span>
                          </span>
                          <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {formatINR(lineAmount)}
                          </span>
                        </div>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-3 gap-2 mt-4">
                    <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-center">
                      <div className="text-[11px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
                        Total
                      </div>
                      <div className="font-mono tabular-nums font-bold text-sm text-slate-900 dark:text-slate-100 mt-0.5">
                        {formatINR(q.total)}
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-center">
                      <div className="text-[11px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
                        Margin
                      </div>
                      <div className="font-mono tabular-nums font-bold text-sm text-slate-900 dark:text-slate-100 mt-0.5">
                        {q.margin}%
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg p-2.5 text-center">
                      <div className="text-[11px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400">
                        Expires
                      </div>
                      <div className="font-mono tabular-nums font-semibold text-xs text-slate-900 dark:text-slate-100 mt-1">
                        {formatDisplayDate(q.expiry)}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={busyId === q.id || !canCreateBills}
                    onClick={() => handleConvert(q)}
                    className="flex-1 min-w-[150px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold transition"
                  >
                    <ReceiptText size={15} />
                    {busyId === q.id ? 'Converting...' : 'Convert to Invoice'}
                  </button>

                  <a
                    href={waHref ?? undefined}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200"
                  >
                    <MessageCircle size={15} /> WhatsApp
                  </a>

                  <select
                    aria-label="Quotation status"
                    disabled={busyId === q.id}
                    value={q.status}
                    onChange={(e) => handleStatusChange(q, e.target.value as QuotationStatus)}
                    className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-semibold text-slate-700 dark:text-slate-200"
                  >
                    {STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
