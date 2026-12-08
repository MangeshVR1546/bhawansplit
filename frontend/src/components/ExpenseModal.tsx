import React, { useEffect, useMemo, useState } from 'react';
import { ApiError } from '../api';
import type { Expense, ExpensePayload, SplitType, User } from '../types';
import {
  formatPaise,
  parsePercentToBps,
  parseRupeesToPaise,
  previewSplits,
} from '../utils/money';
import { ModalDialog } from './ModalDialog';

interface ExpenseModalProps {
  open: boolean;
  onClose: () => void;
  members: User[];
  currentUserId: number;
  editingExpense: Expense | null;
  onSave: (payload: ExpensePayload, existingId?: number) => Promise<void>;
}

export const ExpenseModal: React.FC<ExpenseModalProps> = ({
  open,
  onClose,
  members,
  currentUserId,
  editingExpense,
  onSave,
}) => {
  const [title, setTitle] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [paidById, setPaidById] = useState<number>(currentUserId);
  const [expenseDate, setExpenseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [splitType, setSplitType] = useState<SplitType>('equal');
  const [note, setNote] = useState('');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [exactInputs, setExactInputs] = useState<Record<number, string>>({});
  const [percentInputs, setPercentInputs] = useState<Record<number, string>>({});

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingExpense) {
      setTitle(editingExpense.title);
      setAmountInput((editingExpense.amount_paise / 100).toFixed(2));
      setPaidById(editingExpense.paid_by_id);
      setExpenseDate(editingExpense.expense_date);
      setSplitType(editingExpense.split_type);
      setNote(editingExpense.note);

      const ids = editingExpense.splits.map((s) => s.user_id);
      setSelectedIds(ids);

      const nextExact: Record<number, string> = {};
      const nextPercent: Record<number, string> = {};
      editingExpense.splits.forEach((s) => {
        nextExact[s.user_id] = (s.amount_paise / 100).toFixed(2);
        if (s.percentage_bps != null) {
          nextPercent[s.user_id] = (s.percentage_bps / 100).toFixed(2).replace(/\.00$/, '');
        }
      });
      setExactInputs(nextExact);
      setPercentInputs(nextPercent);
    } else {
      setTitle('');
      setAmountInput('');
      setPaidById(currentUserId);
      setExpenseDate(new Date().toISOString().slice(0, 10));
      setSplitType('equal');
      setNote('');
      const allIds = members.map((m) => m.id);
      setSelectedIds(allIds);

      const equalPct = allIds.length > 0 ? (100 / allIds.length).toFixed(2) : '0';
      const defaultExact: Record<number, string> = {};
      const defaultPct: Record<number, string> = {};
      allIds.forEach((id) => {
        defaultExact[id] = '';
        defaultPct[id] = equalPct;
      });
      setExactInputs(defaultExact);
      setPercentInputs(defaultPct);
    }
  }, [open, editingExpense, members, currentUserId]);

  const totalPaise = useMemo(() => parseRupeesToPaise(amountInput) ?? 0, [amountInput]);

  const exactPaiseByUser = useMemo(() => {
    const out: Record<number, number> = {};
    selectedIds.forEach((id) => {
      out[id] = parseRupeesToPaise(exactInputs[id] ?? '', true) ?? 0;
    });
    return out;
  }, [selectedIds, exactInputs]);

  const bpsByUser = useMemo(() => {
    const out: Record<number, number> = {};
    selectedIds.forEach((id) => {
      out[id] = parsePercentToBps(percentInputs[id] ?? '') ?? 0;
    });
    return out;
  }, [selectedIds, percentInputs]);

  const previewMap = useMemo(
    () => previewSplits(totalPaise, splitType, selectedIds, exactPaiseByUser, bpsByUser),
    [totalPaise, splitType, selectedIds, exactPaiseByUser, bpsByUser],
  );

  const exactSum = useMemo(
    () => selectedIds.reduce((sum, id) => sum + (exactPaiseByUser[id] ?? 0), 0),
    [selectedIds, exactPaiseByUser],
  );
  const bpsSum = useMemo(
    () => selectedIds.reduce((sum, id) => sum + (bpsByUser[id] ?? 0), 0),
    [selectedIds, bpsByUser],
  );

  const toggleParticipant = (uid: number) => {
    setSelectedIds((prev) => {
      if (prev.includes(uid)) {
        return prev.filter((id) => id !== uid);
      }
      return [...prev, uid];
    });
  };

  const applyEvenPercentages = (ids: number[]) => {
    if (ids.length === 0) return;
    const baseBps = Math.floor(10000 / ids.length);
    const rem = 10000 % ids.length;
    const next: Record<number, string> = {};
    ids.forEach((id, idx) => {
      const bps = baseBps + (idx < rem ? 1 : 0);
      next[id] = (bps / 100).toFixed(2).replace(/\.00$/, '');
    });
    setPercentInputs(next);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!title.trim()) {
      setError('Give this expense a short name, like "Tapri Chai" or "Wi-Fi bill".');
      return;
    }
    const parsedTotal = parseRupeesToPaise(amountInput);
    if (parsedTotal === null) {
      setError('Enter a valid amount greater than ₹0.00 (up to 2 decimal places).');
      return;
    }
    if (selectedIds.length === 0) {
      setError('Select at least one person to split with.');
      return;
    }

    if (splitType === 'exact') {
      for (const uid of selectedIds) {
        if (parseRupeesToPaise(exactInputs[uid] ?? '', true) === null) {
          setError('Check exact rupee shares — use numbers with up to 2 decimals.');
          return;
        }
      }
      if (exactSum !== parsedTotal) {
        const diff = parsedTotal - exactSum;
        setError(
          diff > 0
            ? `Exact shares are short by ${formatPaise(diff)}.`
            : `Exact shares exceed total by ${formatPaise(Math.abs(diff))}.`,
        );
        return;
      }
    }

    if (splitType === 'percentage') {
      for (const uid of selectedIds) {
        if (parsePercentToBps(percentInputs[uid] ?? '') === null) {
          setError('Check percentage values — each must be between 0 and 100.');
          return;
        }
      }
      if (bpsSum !== 10000) {
        setError(`Percentages must total 100% (currently ${(bpsSum / 100).toFixed(2)}%).`);
        return;
      }
    }

    const participants = selectedIds.map((uid) => {
      if (splitType === 'equal') return { user_id: uid };
      if (splitType === 'exact') {
        return { user_id: uid, amount_paise: exactPaiseByUser[uid] ?? 0 };
      }
      return { user_id: uid, percentage_bps: bpsByUser[uid] ?? 0 };
    });

    setSubmitting(true);
    try {
      await onSave(
        {
          title: title.trim(),
          amount_paise: parsedTotal,
          paid_by_id: paidById,
          split_type: splitType,
          expense_date: expenseDate,
          note: note.trim(),
          participants,
        },
        editingExpense?.id,
      );
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save expense.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      titleId="expense-modal-title"
      title={editingExpense ? 'Edit expense' : 'Add expense'}
      subtitle="Amounts are stored in integer paise so balances always reconcile to ₹0.00."
    >
      <form onSubmit={handleSubmit} className="stack-form">
        <div className="field">
          <label htmlFor="exp-title">
            What was this for? <span className="req-note">(required)</span>
          </label>
          <input
            id="exp-title"
            name="title"
            type="text"
            required
            autoFocus
            placeholder="Tapri Maggi & Chai"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>

        <div className="field-row">
          <div className="field">
            <label htmlFor="exp-amount">
              Amount (₹) <span className="req-note">(required)</span>
            </label>
            <input
              id="exp-amount"
              name="amount"
              type="text"
              inputMode="decimal"
              required
              placeholder="450.00"
              className="mono"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="exp-date">Date</label>
            <input
              id="exp-date"
              name="expense_date"
              type="date"
              required
              value={expenseDate}
              onChange={(e) => setExpenseDate(e.target.value)}
            />
          </div>
        </div>

        <div className="field">
          <label htmlFor="exp-paid-by">Paid by</label>
          <select
            id="exp-paid-by"
            name="paid_by_id"
            value={paidById}
            onChange={(e) => setPaidById(Number(e.target.value))}
          >
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} {m.id === currentUserId ? '(You)' : ''}
              </option>
            ))}
          </select>
        </div>

        <fieldset className="split-fieldset">
          <legend>Split method</legend>
          <div className="radio-pill-group">
            {(['equal', 'exact', 'percentage'] as const).map((type) => (
              <label key={type} className="radio-pill">
                <input
                  type="radio"
                  name="split_type"
                  value={type}
                  checked={splitType === type}
                  onChange={() => {
                    setSplitType(type);
                    if (type === 'percentage') {
                      applyEvenPercentages(selectedIds);
                    }
                  }}
                />
                <span>
                  {type === 'equal'
                    ? 'Equal'
                    : type === 'exact'
                      ? 'Exact ₹'
                      : 'Percentage %'}
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="participants-fieldset">
          <div className="participants-header">
            <legend>Split between ({selectedIds.length})</legend>
            {splitType === 'percentage' && (
              <button
                type="button"
                className="link-btn"
                onClick={() => applyEvenPercentages(selectedIds)}
              >
                Distribute evenly
              </button>
            )}
          </div>

          <div className="participant-list">
            {members.map((m) => {
              const isChecked = selectedIds.includes(m.id);
              const share = previewMap.get(m.id) ?? 0;

              return (
                <div key={m.id} className={`participant-row ${isChecked ? 'is-included' : ''}`}>
                  <label className="participant-check">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleParticipant(m.id)}
                    />
                    <span>
                      {m.name} {m.id === currentUserId ? '(You)' : ''}
                    </span>
                  </label>

                  {isChecked && splitType === 'equal' && (
                    <span className="participant-share mono">
                      {totalPaise > 0 ? formatPaise(share) : '₹0.00'}
                    </span>
                  )}

                  {isChecked && splitType === 'exact' && (
                    <div className="inline-split-input">
                      <span aria-hidden="true">₹</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        aria-label={`Exact rupee share for ${m.name}`}
                        placeholder="0.00"
                        className="mono"
                        value={exactInputs[m.id] ?? ''}
                        onChange={(e) =>
                          setExactInputs((prev) => ({ ...prev, [m.id]: e.target.value }))
                        }
                      />
                    </div>
                  )}

                  {isChecked && splitType === 'percentage' && (
                    <div className="inline-split-group">
                      <div className="inline-split-input">
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label={`Percentage share for ${m.name}`}
                          placeholder="0"
                          className="mono"
                          value={percentInputs[m.id] ?? ''}
                          onChange={(e) =>
                            setPercentInputs((prev) => ({ ...prev, [m.id]: e.target.value }))
                          }
                        />
                        <span aria-hidden="true">%</span>
                      </div>
                      <span className="participant-share mono">
                        {totalPaise > 0 ? formatPaise(share) : '₹0.00'}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {splitType === 'exact' && totalPaise > 0 && (
            <p className={`split-tally mono ${exactSum === totalPaise ? 'is-valid' : 'is-warn'}`}>
              Allocated {formatPaise(exactSum)} of {formatPaise(totalPaise)} (
              {exactSum === totalPaise
                ? 'Balanced'
                : `${formatPaise(totalPaise - exactSum)} remaining`}
              )
            </p>
          )}
          {splitType === 'percentage' && (
            <p className={`split-tally mono ${bpsSum === 10000 ? 'is-valid' : 'is-warn'}`}>
              Allocated {(bpsSum / 100).toFixed(2)}% of 100.00%
            </p>
          )}
        </fieldset>

        <div className="field">
          <label htmlFor="exp-note">Note (optional)</label>
          <input
            id="exp-note"
            name="note"
            type="text"
            placeholder="e.g., 2x cheese maggi, 4x chai"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>

        <div className="form-status" role="status" aria-live="polite">
          {error && <p className="error-banner">{error}</p>}
        </div>

        <div className="modal-actions">
          <button type="button" className="btn btn--secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={submitting}>
            {submitting
              ? 'Saving…'
              : editingExpense
                ? 'Save changes'
                : 'Add to ledger'}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
};
