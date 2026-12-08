import React, { useState } from 'react';
import type { GroupBalances, SimplifiedTransfer } from '../types';
import { buildUpiLink, formatPaise } from '../utils/money';
import { ArrowRightIcon, CheckIcon, CopyIcon } from './Icons';

interface SettleUpPanelProps {
  balances: GroupBalances | null;
  groupName: string;
  currentUserId: number;
  loading: boolean;
  onRecordSettlement: (transfer: SimplifiedTransfer) => Promise<void>;
}

export const SettleUpPanel: React.FC<SettleUpPanelProps> = ({
  balances,
  groupName,
  currentUserId,
  loading,
  onRecordSettlement,
}) => {
  const [settlingKey, setSettlingKey] = useState<string | null>(null);
  const [copiedUpi, setCopiedUpi] = useState<string | null>(null);

  const handleSettle = async (tr: SimplifiedTransfer) => {
    const key = `${tr.from_user.id}-${tr.to_user.id}`;
    setSettlingKey(key);
    try {
      await onRecordSettlement(tr);
    } finally {
      setSettlingKey(null);
    }
  };

  const handleCopyUpi = async (upiId: string) => {
    try {
      await navigator.clipboard.writeText(upiId);
      setCopiedUpi(upiId);
      setTimeout(() => setCopiedUpi(null), 1800);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  return (
    <aside className="side-column" aria-label="Balances and settle-up plan">
      <section className="panel settle-panel" aria-labelledby="settle-heading">
        <div className="panel-head-compact">
          <div>
            <h2 id="settle-heading" className="panel-title">
              Settle-up plan
            </h2>
            {balances && (
              <p className="panel-subtitle">
                {balances.transfers.length === 0
                  ? 'Everyone in this group is square.'
                  : balances.raw_debt_count > balances.simplified_transfer_count
                    ? `Simplified ${balances.raw_debt_count} raw debts into ${balances.simplified_transfer_count} transfers`
                    : `${balances.simplified_transfer_count} transfer${balances.simplified_transfer_count === 1 ? '' : 's'} needed`}
              </p>
            )}
          </div>
        </div>

        {loading || !balances ? (
          <div className="skeleton-stack" aria-busy="true">
            <div className="skeleton-row" />
            <div className="skeleton-row" />
          </div>
        ) : balances.transfers.length === 0 ? (
          <div className="settled-banner">
            <CheckIcon size={20} />
            <div>
              <strong>All settled up</strong>
              <p>Zero pending balances across {balances.balances.length} members.</p>
            </div>
          </div>
        ) : (
          <ul className="transfer-list">
            {balances.transfers.map((tr) => {
              const key = `${tr.from_user.id}-${tr.to_user.id}`;
              const isInvolved =
                tr.from_user.id === currentUserId || tr.to_user.id === currentUserId;
              const hasUpi = Boolean(tr.to_user.upi_id);
              const upiHref = hasUpi
                ? buildUpiLink(
                    tr.to_user.upi_id,
                    tr.to_user.name,
                    tr.amount_paise,
                    `BhawanSplit: ${groupName}`,
                  )
                : '';

              return (
                <li key={key} className={`transfer-row ${isInvolved ? 'is-mine' : ''}`}>
                  <div className="transfer-route">
                    <div className="transfer-names">
                      <span className="person-name">
                        {tr.from_user.id === currentUserId ? 'You' : tr.from_user.name}
                      </span>
                      <ArrowRightIcon size={15} />
                      <span className="person-name">
                        {tr.to_user.id === currentUserId ? 'You' : tr.to_user.name}
                      </span>
                    </div>
                    <span className="transfer-amount mono">
                      {formatPaise(tr.amount_paise)}
                    </span>
                  </div>

                  <div className="transfer-actions">
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      disabled={settlingKey === key}
                      onClick={() => handleSettle(tr)}
                    >
                      {settlingKey === key ? 'Recording…' : 'Record settlement'}
                    </button>

                    {hasUpi && (
                      <>
                        <a href={upiHref} className="btn btn--upi btn--sm">
                          Pay via UPI
                        </a>
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label={`Copy UPI ID ${tr.to_user.upi_id}`}
                          title={tr.to_user.upi_id}
                          onClick={() => handleCopyUpi(tr.to_user.upi_id)}
                        >
                          {copiedUpi === tr.to_user.upi_id ? (
                            <CheckIcon size={15} />
                          ) : (
                            <CopyIcon size={15} />
                          )}
                        </button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="panel balances-panel" aria-labelledby="balances-heading">
        <div className="panel-head-compact">
          <div>
            <h2 id="balances-heading" className="panel-title">
              Member balances
            </h2>
            <p className="panel-subtitle">Net balances always sum to ₹0.00.</p>
          </div>
        </div>

        {loading || !balances ? (
          <div className="skeleton-stack" aria-busy="true">
            <div className="skeleton-row" />
            <div className="skeleton-row" />
          </div>
        ) : (
          <table className="balances-table">
            <thead>
              <tr>
                <th>Member</th>
                <th className="num-col">Paid</th>
                <th className="num-col">Share</th>
                <th className="num-col">Net</th>
              </tr>
            </thead>
            <tbody>
              {balances.balances.map((row) => {
                const netClass =
                  row.net_balance_paise > 0
                    ? 'bal-positive'
                    : row.net_balance_paise < 0
                      ? 'bal-negative'
                      : 'bal-zero';
                return (
                  <tr key={row.user.id}>
                    <td>
                      <div className="member-cell">
                        <span className="member-cell-name">
                          {row.user.name}
                          {row.user.id === currentUserId ? ' (You)' : ''}
                        </span>
                        <span className="member-cell-sub">
                          {row.user.bhawan}
                          {row.user.room_no ? ` ${row.user.room_no}` : ''}
                        </span>
                      </div>
                    </td>
                    <td className="num-col mono">{formatPaise(row.total_paid_paise)}</td>
                    <td className="num-col mono">{formatPaise(row.total_owed_paise)}</td>
                    <td className={`num-col mono ${netClass}`}>
                      {formatPaise(row.net_balance_paise, true)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </aside>
  );
};
