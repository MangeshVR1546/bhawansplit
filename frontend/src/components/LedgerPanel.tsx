import React, { useMemo, useState } from 'react';
import type { ActivityLogItem, Expense } from '../types';
import { formatPaise } from '../utils/money';
import { EditIcon, PlusIcon, TrashIcon } from './Icons';

interface LedgerPanelProps {
  expenses: Expense[];
  activity: ActivityLogItem[];
  currentUserId: number;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onAddClick: () => void;
  onEdit: (expense: Expense) => void;
  onDelete: (expense: Expense) => void;
}

export const LedgerPanel: React.FC<LedgerPanelProps> = ({
  expenses,
  activity,
  currentUserId,
  loading,
  error,
  onRetry,
  onAddClick,
  onEdit,
  onDelete,
}) => {
  const [filter, setFilter] = useState<'all' | 'expenses' | 'settlements' | 'activity'>('all');
  const [query, setQuery] = useState('');
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return expenses.filter((exp) => {
      if (filter === 'expenses' && exp.is_settlement) return false;
      if (filter === 'settlements' && !exp.is_settlement) return false;
      if (!q) return true;
      return (
        exp.title.toLowerCase().includes(q) ||
        exp.paid_by_name.toLowerCase().includes(q) ||
        exp.note.toLowerCase().includes(q)
      );
    });
  }, [expenses, filter, query]);

  const getPersonalImpact = (exp: Expense): { label: string; tone: 'credit' | 'debit' | 'neutral' } => {
    const mySplit = exp.splits.find((s) => s.user_id === currentUserId);
    const myShare = mySplit ? mySplit.amount_paise : 0;

    if (exp.is_settlement) {
      if (exp.paid_by_id === currentUserId) {
        return { label: `You paid ${formatPaise(exp.amount_paise)}`, tone: 'credit' };
      }
      if (myShare > 0) {
        return { label: `You received ${formatPaise(myShare)}`, tone: 'neutral' };
      }
      return { label: 'Other members', tone: 'neutral' };
    }

    if (exp.paid_by_id === currentUserId) {
      const lent = exp.amount_paise - myShare;
      if (lent <= 0) {
        return { label: 'Paid for self', tone: 'neutral' };
      }
      return { label: `You lent ${formatPaise(lent)}`, tone: 'credit' };
    }

    if (myShare > 0) {
      return { label: `You owe ${formatPaise(myShare)}`, tone: 'debit' };
    }
    return { label: 'Not involved', tone: 'neutral' };
  };

  const formatShortDate = (iso: string) => {
    const d = new Date(`${iso}T00:00:00`);
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  };

  const formatDateTime = (iso: string) => {
    const d = new Date(iso);
    return d.toLocaleString('en-IN', {
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
    });
  };

  return (
    <section className="panel ledger-panel" aria-labelledby="ledger-heading">
      <div className="panel-head">
        <div>
          <h2 id="ledger-heading" className="panel-title">
            Group ledger
          </h2>
          <p className="panel-subtitle">
            Every rupee paid, split, and audited across this group.
          </p>
        </div>
        <button type="button" className="btn btn--primary" onClick={onAddClick}>
          <PlusIcon />
          <span>Add expense</span>
        </button>
      </div>

      <div className="ledger-toolbar">
        <div role="tablist" aria-label="Ledger view" className="filter-pills">
          {(
            [
              ['all', 'All entries'],
              ['expenses', 'Expenses'],
              ['settlements', 'Settlements'],
              ['activity', 'Activity'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={filter === key}
              className="filter-pill"
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>

        {filter !== 'activity' && (
          <search className="search-wrap">
            <label htmlFor="ledger-search" className="visually-hidden">
              Filter expenses
            </label>
            <input
              id="ledger-search"
              type="search"
              placeholder="Filter by title or person…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </search>
        )}
      </div>

      {loading ? (
        <div className="skeleton-stack" aria-busy="true" aria-label="Loading expenses">
          <div className="skeleton-row" />
          <div className="skeleton-row" />
          <div className="skeleton-row" />
        </div>
      ) : error ? (
        <div className="state-box state-box--error" role="alert">
          <p>{error}</p>
          <button type="button" className="btn btn--secondary" onClick={onRetry}>
            Retry loading ledger
          </button>
        </div>
      ) : filter === 'activity' ? (
        activity.length === 0 ? (
          <div className="state-box">
            <h3>No activity recorded yet</h3>
            <p>Changes to expenses, settlements, and memberships appear here.</p>
          </div>
        ) : (
          <ul className="activity-list">
            {activity.map((item) => (
              <li key={item.id} className="activity-row">
                <div>
                  <strong>{item.actor_name}</strong> {item.summary}
                </div>
                <time className="activity-time mono" dateTime={item.created_at}>
                  {formatDateTime(item.created_at)}
                </time>
              </li>
            ))}
          </ul>
        )
      ) : filtered.length === 0 ? (
        <div className="state-box">
          <h3>{expenses.length === 0 ? 'No expenses logged yet' : 'No matching entries'}</h3>
          <p>
            {expenses.length === 0
              ? 'Add your first room bill, tapri run, or mess split to start tracking balances.'
              : 'Clear your search filter or switch back to All entries.'}
          </p>
          {expenses.length === 0 ? (
            <button type="button" className="btn btn--primary" onClick={onAddClick}>
              <PlusIcon />
              <span>Add first expense</span>
            </button>
          ) : (
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => {
                setFilter('all');
                setQuery('');
              }}
            >
              Reset filters
            </button>
          )}
        </div>
      ) : (
        <ul className="ledger-list">
          {filtered.map((exp) => {
            const impact = getPersonalImpact(exp);
            const isExpanded = expandedId === exp.id;
            const isConfirming = confirmDeleteId === exp.id;

            return (
              <li
                key={exp.id}
                className={`ledger-item ${exp.is_settlement ? 'is-settlement' : ''}`}
              >
                <div className="ledger-row-main">
                  <div className="ledger-date mono">{formatShortDate(exp.expense_date)}</div>

                  <div className="ledger-info">
                    <div className="ledger-title-line">
                      <button
                        type="button"
                        className="ledger-title-btn"
                        aria-expanded={isExpanded}
                        onClick={() => setExpandedId(isExpanded ? null : exp.id)}
                      >
                        {exp.title}
                      </button>
                      <span className={`split-badge ${exp.is_settlement ? 'is-settled' : ''}`}>
                        {exp.is_settlement
                          ? 'Settled'
                          : exp.split_type === 'equal'
                            ? 'Equal'
                            : exp.split_type === 'exact'
                              ? 'Exact'
                              : 'Percent'}
                      </span>
                    </div>
                    <p className="ledger-meta">
                      Paid by {exp.paid_by_name}
                      {exp.updated_by_name ? ` (edited by ${exp.updated_by_name})` : ''}
                      {exp.note ? ` — ${exp.note}` : ''}
                    </p>
                  </div>

                  <div className="ledger-amounts">
                    <span className="ledger-total mono">{formatPaise(exp.amount_paise)}</span>
                    <span className={`impact-tag impact-${impact.tone} mono`}>
                      {impact.label}
                    </span>
                  </div>

                  <div className="ledger-actions">
                    {!exp.is_settlement && (
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={`Edit ${exp.title}`}
                        onClick={() => onEdit(exp)}
                      >
                        <EditIcon />
                      </button>
                    )}

                    {isConfirming ? (
                      <div className="confirm-inline">
                        <button
                          type="button"
                          className="btn btn--danger-sm"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            onDelete(exp);
                          }}
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          className="btn btn--ghost-sm"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          Keep
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="icon-btn icon-btn--danger"
                        aria-label={`Delete ${exp.title}`}
                        onClick={() => setConfirmDeleteId(exp.id)}
                      >
                        <TrashIcon />
                      </button>
                    )}
                  </div>
                </div>

                {isExpanded && (
                  <div className="ledger-breakdown">
                    <table className="breakdown-table">
                      <thead>
                        <tr>
                          <th>Member</th>
                          <th>Share</th>
                          {exp.split_type === 'percentage' && <th>Percent</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {exp.splits.map((sp) => (
                          <tr key={sp.user_id}>
                            <td>{sp.user_name}</td>
                            <td className="mono">{formatPaise(sp.amount_paise)}</td>
                            {exp.split_type === 'percentage' && (
                              <td className="mono">
                                {sp.percentage_bps != null
                                  ? `${(sp.percentage_bps / 100).toFixed(2)}%`
                                  : '—'}
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
