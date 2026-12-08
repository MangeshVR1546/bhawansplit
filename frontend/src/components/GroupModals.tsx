import React, { useEffect, useState } from 'react';
import { api, ApiError } from '../api';
import type { GroupBalances, GroupCategory, GroupDetail, User } from '../types';
import { formatPaise } from '../utils/money';
import { CheckIcon } from './Icons';
import { ModalDialog } from './ModalDialog';

interface GroupActionModalProps {
  open: boolean;
  onClose: () => void;
  onCreateGroup: (payload: {
    name: string;
    category: GroupCategory;
    description: string;
    member_emails: string[];
  }) => Promise<void>;
  onJoinGroup: (inviteCode: string) => Promise<void>;
}

export const CreateOrJoinGroupModal: React.FC<GroupActionModalProps> = ({
  open,
  onClose,
  onCreateGroup,
  onJoinGroup,
}) => {
  const [tab, setTab] = useState<'create' | 'join'>('create');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<GroupCategory>('room');
  const [description, setDescription] = useState('');
  const [emailsInput, setEmailsInput] = useState('');
  const [inviteCode, setInviteCode] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setName('');
    setCategory('room');
    setDescription('');
    setEmailsInput('');
    setInviteCode('');
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (tab === 'create') {
        const emails = emailsInput
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        await onCreateGroup({ name, category, description, member_emails: emails });
      } else {
        await onJoinGroup(inviteCode);
      }
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      titleId="group-modal-title"
      title={tab === 'create' ? 'New hostel group' : 'Join with invite code'}
      subtitle="Share the 6-character code with wingmates so they can join anytime."
    >
      <div role="tablist" aria-label="Group action" className="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'create'}
          className="tab-btn"
          onClick={() => {
            setTab('create');
            setError(null);
          }}
        >
          Create group
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'join'}
          className="tab-btn"
          onClick={() => {
            setTab('join');
            setError(null);
          }}
        >
          Join by code
        </button>
      </div>

      <form onSubmit={handleSubmit} className="stack-form">
        {tab === 'create' ? (
          <>
            <div className="field">
              <label htmlFor="grp-name">
                Group name <span className="req-note">(required)</span>
              </label>
              <input
                id="grp-name"
                name="name"
                type="text"
                required
                autoFocus
                placeholder="B-102 Roommates"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <fieldset className="split-fieldset">
              <legend>Category</legend>
              <div className="radio-pill-group">
                {(['room', 'mess', 'trip', 'club', 'other'] as const).map((cat) => (
                  <label key={cat} className="radio-pill">
                    <input
                      type="radio"
                      name="category"
                      value={cat}
                      checked={category === cat}
                      onChange={() => setCategory(cat)}
                    />
                    <span className="capitalize">{cat}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="field">
              <label htmlFor="grp-desc">Description (optional)</label>
              <input
                id="grp-desc"
                name="description"
                type="text"
                placeholder="Wi-Fi, cooler rent, late-night snacks"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="grp-emails">Friend emails (optional, comma-separated)</label>
              <input
                id="grp-emails"
                name="member_emails"
                type="text"
                placeholder="friend1@iitr.ac.in, friend2@iitr.ac.in"
                value={emailsInput}
                onChange={(e) => setEmailsInput(e.target.value)}
              />
            </div>
          </>
        ) : (
          <div className="field">
            <label htmlFor="grp-code">
              6-character invite code <span className="req-note">(required)</span>
            </label>
            <input
              id="grp-code"
              name="invite_code"
              type="text"
              required
              autoFocus
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              placeholder="ABC123"
              className="mono"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
            />
          </div>
        )}

        <div className="form-status" role="status" aria-live="polite">
          {error && <p className="error-banner">{error}</p>}
        </div>

        <div className="modal-actions">
          <button type="button" className="btn btn--secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={submitting}>
            {submitting
              ? 'Working…'
              : tab === 'create'
                ? 'Create group'
                : 'Join group'}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
};

interface ProfileModalProps {
  open: boolean;
  onClose: () => void;
  user: User;
  initialVerifyCode?: string | null;
  onUserUpdated: (user: User) => void;
  onSaveProfile: (payload: {
    name: string;
    bhawan: string;
    room_no: string;
    upi_id: string;
  }) => Promise<void>;
}

export const ProfileModal: React.FC<ProfileModalProps> = ({
  open,
  onClose,
  user,
  initialVerifyCode,
  onUserUpdated,
  onSaveProfile,
}) => {
  const [name, setName] = useState(user.name);
  const [bhawan, setBhawan] = useState(user.bhawan);
  const [roomNo, setRoomNo] = useState(user.room_no);
  const [upiId, setUpiId] = useState(user.upi_id);
  const [verifyCode, setVerifyCode] = useState('');
  const [verifyMessage, setVerifyMessage] = useState<string | null>(null);
  const [devVerifyCode, setDevVerifyCode] = useState<string | null>(initialVerifyCode ?? null);
  const [verifying, setVerifying] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(user.name);
    setBhawan(user.bhawan);
    setRoomNo(user.room_no);
    setUpiId(user.upi_id);
    setError(null);
    setVerifyMessage(null);
    setVerifyCode('');
    if (initialVerifyCode) {
      setDevVerifyCode(initialVerifyCode);
    }
  }, [open, user, initialVerifyCode]);

  const handleSendCode = async () => {
    setError(null);
    setVerifyMessage(null);
    setVerifying(true);
    try {
      const res = await api.sendVerification();
      setVerifyMessage(res.message);
      setDevVerifyCode(res.dev_code ?? null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send verification code.');
    } finally {
      setVerifying(false);
    }
  };

  const handleVerifyEmail = async () => {
    if (!verifyCode.trim()) return;
    setError(null);
    setVerifying(true);
    try {
      const updated = await api.verifyEmail(verifyCode.trim());
      onUserUpdated(updated);
      setVerifyMessage('Email verified.');
      setDevVerifyCode(null);
      setVerifyCode('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Invalid verification code.');
    } finally {
      setVerifying(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await onSaveProfile({ name, bhawan, room_no: roomNo, upi_id: upiId });
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update profile.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      titleId="profile-modal-title"
      title="Your hostel profile & UPI"
      subtitle="Add your UPI ID so wingmates get a 1-tap Pay via UPI button when settling with you."
    >
      <div className="verify-box">
        <div className="verify-box-top">
          <div>
            <strong>{user.email}</strong>
            <p className="verify-sub">
              {user.email_verified ? 'Email verified' : 'Email not yet verified'}
            </p>
          </div>
          {user.email_verified ? (
            <span className="verified-badge">
              <CheckIcon size={14} />
              <span>Verified</span>
            </span>
          ) : (
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              disabled={verifying}
              onClick={handleSendCode}
            >
              {verifying ? 'Sending…' : 'Send code'}
            </button>
          )}
        </div>

        {!user.email_verified && (
          <div className="verify-entry">
            <label htmlFor="prof-verify-code" className="visually-hidden">
              6-digit verification code
            </label>
            <input
              id="prof-verify-code"
              type="text"
              inputMode="numeric"
              placeholder="6-digit code"
              className="mono"
              value={verifyCode}
              onChange={(e) => setVerifyCode(e.target.value)}
            />
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              disabled={verifying || verifyCode.trim().length < 6}
              onClick={handleVerifyEmail}
            >
              Verify
            </button>
          </div>
        )}

        {(verifyMessage || devVerifyCode) && (
          <p className="verify-hint">
            {verifyMessage}
            {devVerifyCode ? ` Local dev code: ${devVerifyCode}` : ''}
          </p>
        )}
      </div>

      <form onSubmit={handleSubmit} className="stack-form">
        <div className="field">
          <label htmlFor="prof-name">Name</label>
          <input
            id="prof-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="field-row">
          <div className="field">
            <label htmlFor="prof-bhawan">Bhawan</label>
            <input
              id="prof-bhawan"
              type="text"
              value={bhawan}
              onChange={(e) => setBhawan(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="prof-room">Room</label>
            <input
              id="prof-room"
              type="text"
              value={roomNo}
              onChange={(e) => setRoomNo(e.target.value)}
            />
          </div>
        </div>
        <div className="field">
          <label htmlFor="prof-upi">UPI ID</label>
          <input
            id="prof-upi"
            type="text"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="yourname@okicici"
            className="mono"
            value={upiId}
            onChange={(e) => setUpiId(e.target.value)}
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
            {submitting ? 'Saving…' : 'Save profile'}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
};

interface GroupSettingsModalProps {
  open: boolean;
  onClose: () => void;
  group: GroupDetail;
  balances: GroupBalances | null;
  currentUserId: number;
  onRemoveMember: (memberId: number) => Promise<void>;
  onLeaveGroup: () => Promise<void>;
  onDeleteGroup: (force: boolean) => Promise<void>;
}

export const GroupSettingsModal: React.FC<GroupSettingsModalProps> = ({
  open,
  onClose,
  group,
  balances,
  currentUserId,
  onRemoveMember,
  onLeaveGroup,
  onDeleteGroup,
}) => {
  const [confirmName, setConfirmName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setConfirmName('');
    setError(null);
  }, [open]);

  const isCreator = group.created_by === currentUserId;
  const balanceByUser = new Map<number, number>();
  balances?.balances.forEach((b) => balanceByUser.set(b.user.id, b.net_balance_paise));
  const myNet = balanceByUser.get(currentUserId) ?? 0;
  const hasUnsettled = (balances?.balances ?? []).some((b) => b.net_balance_paise !== 0);

  const handleAction = async (fn: () => Promise<void>, closeOnSuccess = false) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
      if (closeOnSuccess) onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      titleId="group-settings-title"
      title={`Manage "${group.name}"`}
      subtitle="Members can leave once their net balance is ₹0.00."
    >
      <div className="settings-section">
        <h2 className="settings-heading">Members ({group.members.length})</h2>
        <ul className="settings-member-list">
          {group.members.map((m) => {
            const net = balanceByUser.get(m.id) ?? 0;
            const canRemove = isCreator && m.id !== currentUserId && net === 0;
            return (
              <li key={m.id} className="settings-member-row">
                <div>
                  <strong>
                    {m.name}
                    {m.id === group.created_by ? ' (Creator)' : ''}
                  </strong>
                  <p className="member-cell-sub">
                    {m.bhawan} {m.room_no}
                    {m.upi_id ? ` — ${m.upi_id}` : ''}
                  </p>
                </div>
                <div className="settings-member-right">
                  <span className="mono">{formatPaise(net, true)}</span>
                  {isCreator && m.id !== currentUserId && (
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      disabled={!canRemove || busy}
                      title={net !== 0 ? 'Settle balance first' : 'Remove member'}
                      onClick={() => handleAction(() => onRemoveMember(m.id))}
                    >
                      Remove
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="settings-section">
        <h2 className="settings-heading">Leave group</h2>
        <p className="settings-note">
          {myNet === 0
            ? 'Your balance is ₹0.00, so you can leave this group cleanly.'
            : `Settle your ${formatPaise(Math.abs(myNet))} balance before leaving.`}
        </p>
        <button
          type="button"
          className="btn btn--secondary"
          disabled={myNet !== 0 || busy}
          onClick={() => handleAction(onLeaveGroup, true)}
        >
          Leave group
        </button>
      </div>

      {isCreator && (
        <div className="settings-section settings-danger">
          <h2 className="settings-heading">Delete group</h2>
          <p className="settings-note">
            Type <strong>{group.name}</strong> to permanently delete this group and all its
            expenses.
            {hasUnsettled ? ' Note: some members still have unsettled balances.' : ''}
          </p>
          <div className="field">
            <label htmlFor="delete-group-confirm" className="visually-hidden">
              Type group name to confirm deletion
            </label>
            <input
              id="delete-group-confirm"
              type="text"
              placeholder={group.name}
              value={confirmName}
              onChange={(e) => setConfirmName(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="btn btn--danger-sm"
            disabled={confirmName.trim() !== group.name || busy}
            onClick={() => handleAction(() => onDeleteGroup(hasUnsettled), true)}
          >
            Delete group permanently
          </button>
        </div>
      )}

      <div className="form-status" role="status" aria-live="polite">
        {error && <p className="error-banner">{error}</p>}
      </div>
    </ModalDialog>
  );
};
