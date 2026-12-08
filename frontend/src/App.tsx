import React, { useCallback, useEffect, useState } from 'react';
import { api, ApiError, getStoredToken, setStoredToken } from './api';
import { AuthScreen } from './components/AuthScreen';
import { ExpenseModal } from './components/ExpenseModal';
import {
  CreateOrJoinGroupModal,
  GroupSettingsModal,
  ProfileModal,
} from './components/GroupModals';
import { CheckIcon, CopyIcon, DownloadIcon, PlusIcon } from './components/Icons';
import { LedgerPanel } from './components/LedgerPanel';
import { SettleUpPanel } from './components/SettleUpPanel';
import type {
  ActivityLogItem,
  Expense,
  ExpensePayload,
  GroupBalances,
  GroupCategory,
  GroupDetail,
  GroupSummary,
  OverallBalances,
  SimplifiedTransfer,
  User,
} from './types';
import { formatPaise } from './utils/money';

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [booting, setBooting] = useState(true);
  const [pendingVerifyCode, setPendingVerifyCode] = useState<string | null>(null);

  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [overall, setOverall] = useState<OverallBalances | null>(null);
  const [showFriendsNet, setShowFriendsNet] = useState(false);

  const [selectedGroupId, setSelectedGroupId] = useState<number | null>(() => {
    const param = new URLSearchParams(window.location.search).get('group');
    const parsed = param ? Number(param) : NaN;
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  });

  const [groupDetail, setGroupDetail] = useState<GroupDetail | null>(null);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [balances, setBalances] = useState<GroupBalances | null>(null);
  const [activity, setActivity] = useState<ActivityLogItem[]>([]);

  const [loadingGroups, setLoadingGroups] = useState(false);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [groupSettingsOpen, setGroupSettingsOpen] = useState(false);

  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [memberEmail, setMemberEmail] = useState('');
  const [memberError, setMemberError] = useState<string | null>(null);
  const [addingMember, setAddingMember] = useState(false);

  const [copiedCode, setCopiedCode] = useState(false);
  const [undoItem, setUndoItem] = useState<{ groupId: number; expense: Expense } | null>(null);

  const selectGroup = useCallback((groupId: number | null) => {
    setSelectedGroupId(groupId);
    const url = new URL(window.location.href);
    if (groupId !== null) {
      url.searchParams.set('group', String(groupId));
    } else {
      url.searchParams.delete('group');
    }
    window.history.replaceState({}, '', url);
  }, []);

  const loadGroups = useCallback(async () => {
    setLoadingGroups(true);
    try {
      const [list, overallData] = await Promise.all([
        api.listGroups(),
        api.getOverallBalances(),
      ]);
      setGroups(list);
      setOverall(overallData);
      setSelectedGroupId((prev) => {
        if (prev !== null && list.some((g) => g.id === prev)) {
          return prev;
        }
        const nextId = list[0]?.id ?? null;
        const url = new URL(window.location.href);
        if (nextId !== null) url.searchParams.set('group', String(nextId));
        else url.searchParams.delete('group');
        window.history.replaceState({}, '', url);
        return nextId;
      });
    } catch {
      // Errors surfaced at workspace level
    } finally {
      setLoadingGroups(false);
    }
  }, []);

  const loadWorkspace = useCallback(async (groupId: number) => {
    setLoadingWorkspace(true);
    setWorkspaceError(null);
    try {
      const [detail, expList, bal, act] = await Promise.all([
        api.getGroup(groupId),
        api.listExpenses(groupId),
        api.getBalances(groupId),
        api.listActivity(groupId),
      ]);
      setGroupDetail(detail);
      setExpenses(expList);
      setBalances(bal);
      setActivity(act);
    } catch (err) {
      setWorkspaceError(
        err instanceof ApiError ? err.message : 'Could not load group ledger. Check backend server.',
      );
    } finally {
      setLoadingWorkspace(false);
    }
  }, []);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setBooting(false);
      return;
    }
    api
      .getMe()
      .then((me) => {
        setUser(me);
        return loadGroups();
      })
      .catch(() => {
        setStoredToken(null);
        setUser(null);
      })
      .finally(() => setBooting(false));
  }, [loadGroups]);

  useEffect(() => {
    if (user && selectedGroupId !== null) {
      loadWorkspace(selectedGroupId);
    } else if (user && selectedGroupId === null) {
      setGroupDetail(null);
      setExpenses([]);
      setBalances(null);
      setActivity([]);
    }
  }, [user, selectedGroupId, loadWorkspace]);

  const handleAuthenticated = async (
    token: string,
    authedUser: User,
    devVerificationCode?: string | null,
  ) => {
    setStoredToken(token);
    setUser(authedUser);
    setPendingVerifyCode(devVerificationCode ?? null);
    await loadGroups();
  };

  const handleSignOut = () => {
    setStoredToken(null);
    setUser(null);
    setGroups([]);
    setOverall(null);
    setPendingVerifyCode(null);
    selectGroup(null);
  };

  const refreshActiveGroup = async (groupId: number) => {
    await Promise.all([loadWorkspace(groupId), loadGroups()]);
  };

  const handleSaveExpense = async (payload: ExpensePayload, existingId?: number) => {
    if (selectedGroupId === null) return;
    if (existingId) {
      await api.updateExpense(existingId, payload);
    } else {
      await api.createExpense(selectedGroupId, payload);
    }
    await refreshActiveGroup(selectedGroupId);
  };

  const handleDeleteExpense = async (expense: Expense) => {
    await api.deleteExpense(expense.id);
    if (!expense.is_settlement) {
      setUndoItem({ groupId: expense.group_id, expense });
    }
    if (selectedGroupId !== null) {
      await refreshActiveGroup(selectedGroupId);
    }
  };

  const handleUndoDelete = async () => {
    if (!undoItem) return;
    const { groupId, expense } = undoItem;
    setUndoItem(null);
    await api.createExpense(groupId, {
      title: expense.title,
      amount_paise: expense.amount_paise,
      paid_by_id: expense.paid_by_id,
      split_type: expense.split_type,
      expense_date: expense.expense_date,
      note: expense.note,
      participants: expense.splits.map((s) => ({
        user_id: s.user_id,
        ...(expense.split_type === 'exact' ? { amount_paise: s.amount_paise } : {}),
        ...(expense.split_type === 'percentage' && s.percentage_bps != null
          ? { percentage_bps: s.percentage_bps }
          : {}),
      })),
    });
    await refreshActiveGroup(groupId);
  };

  useEffect(() => {
    if (!undoItem) return;
    const timer = window.setTimeout(() => setUndoItem(null), 7000);
    return () => window.clearTimeout(timer);
  }, [undoItem]);

  const handleRecordSettlement = async (transfer: SimplifiedTransfer) => {
    if (selectedGroupId === null) return;
    await api.recordSettlement(selectedGroupId, {
      from_user_id: transfer.from_user.id,
      to_user_id: transfer.to_user.id,
      amount_paise: transfer.amount_paise,
    });
    await refreshActiveGroup(selectedGroupId);
  };

  const handleCreateGroup = async (payload: {
    name: string;
    category: GroupCategory;
    description: string;
    member_emails: string[];
  }) => {
    const created = await api.createGroup(payload);
    await loadGroups();
    selectGroup(created.id);
  };

  const handleJoinGroup = async (inviteCode: string) => {
    const joined = await api.joinGroup(inviteCode);
    await loadGroups();
    selectGroup(joined.id);
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedGroupId === null || !memberEmail.trim()) return;
    setMemberError(null);
    setAddingMember(true);
    try {
      await api.addMember(selectedGroupId, memberEmail.trim());
      setMemberEmail('');
      setAddMemberOpen(false);
      await refreshActiveGroup(selectedGroupId);
    } catch (err) {
      setMemberError(err instanceof ApiError ? err.message : 'Could not add member.');
    } finally {
      setAddingMember(false);
    }
  };

  const handleCopyInvite = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  if (booting) {
    return (
      <div className="boot-screen">
        <p>Loading BhawanSplit…</p>
      </div>
    );
  }

  if (!user) {
    return <AuthScreen onAuthenticated={handleAuthenticated} />;
  }

  const yourGroupBalance =
    balances?.balances.find((b) => b.user.id === user.id)?.net_balance_paise ?? 0;

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="top-bar-inner">
          <a href="/" className="brand-link" aria-label="BhawanSplit home">
            <span className="brand-mark" aria-hidden="true">
              ₹
            </span>
            <span className="brand-name">BhawanSplit</span>
          </a>

          <div className="top-bar-actions">
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              onClick={() => setGroupModalOpen(true)}
            >
              <PlusIcon size={16} />
              <span>New or join group</span>
            </button>

            <button
              type="button"
              className="user-chip"
              onClick={() => setProfileModalOpen(true)}
              title="Edit hostel room, verification & UPI ID"
            >
              <span className="user-chip-name">{user.name}</span>
              <span className="user-chip-meta">
                {user.room_no ? `${user.bhawan} ${user.room_no}` : user.bhawan}
              </span>
              {!user.email_verified && <span className="unverified-tag">Verify</span>}
            </button>

            <button type="button" className="link-btn" onClick={handleSignOut}>
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="workspace-container">
        {overall && overall.group_count > 0 && (
          <section className="overall-strip" aria-label="Overall balance across all groups">
            <div className="overall-metrics">
              <div className="overall-metric">
                <span className="overall-label">Across {overall.group_count} groups</span>
                <strong
                  className={`overall-value mono ${
                    overall.net_overall_paise > 0
                      ? 'bal-positive'
                      : overall.net_overall_paise < 0
                        ? 'bal-negative'
                        : ''
                  }`}
                >
                  {overall.net_overall_paise === 0
                    ? 'Settled overall'
                    : formatPaise(overall.net_overall_paise, true)}
                </strong>
              </div>
              <div className="overall-metric">
                <span className="overall-label">Owed to you</span>
                <span className="mono bal-positive">
                  {formatPaise(overall.total_owed_to_you_paise)}
                </span>
              </div>
              <div className="overall-metric">
                <span className="overall-label">You owe</span>
                <span className="mono bal-negative">
                  {formatPaise(overall.total_you_owe_paise)}
                </span>
              </div>
            </div>

            {overall.by_friend.length > 0 && (
              <button
                type="button"
                className="link-btn"
                aria-expanded={showFriendsNet}
                onClick={() => setShowFriendsNet((prev) => !prev)}
              >
                {showFriendsNet ? 'Hide friend totals' : `By friend (${overall.by_friend.length})`}
              </button>
            )}

            {showFriendsNet && overall.by_friend.length > 0 && (
              <ul className="overall-friends-list">
                {overall.by_friend.map((f) => (
                  <li key={f.user.id} className="overall-friend-chip">
                    <span>{f.user.name}</span>
                    <span className={`mono ${f.net_paise > 0 ? 'bal-positive' : 'bal-negative'}`}>
                      {formatPaise(f.net_paise, true)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <nav className="group-strip" aria-label="Your hostel groups">
          {loadingGroups && groups.length === 0 ? (
            <div className="group-pill-skeleton" />
          ) : (
            groups.map((grp) => {
              const isSelected = grp.id === selectedGroupId;
              const balTone =
                grp.your_balance_paise > 0
                  ? 'bal-positive'
                  : grp.your_balance_paise < 0
                    ? 'bal-negative'
                    : 'bal-zero';
              return (
                <button
                  key={grp.id}
                  type="button"
                  aria-current={isSelected ? 'page' : undefined}
                  className={`group-pill ${isSelected ? 'is-active' : ''}`}
                  onClick={() => selectGroup(grp.id)}
                >
                  <span className="group-pill-top">
                    <span className="group-pill-name">{grp.name}</span>
                    <span className="group-pill-cat">{grp.category}</span>
                  </span>
                  <span className={`group-pill-bal mono ${balTone}`}>
                    {grp.your_balance_paise === 0
                      ? 'Settled'
                      : formatPaise(grp.your_balance_paise, true)}
                  </span>
                </button>
              );
            })
          )}
        </nav>

        {groups.length === 0 && !loadingGroups ? (
          <section className="empty-workspace">
            <h1>Create your first hostel group</h1>
            <p>
              Start a ledger for your Bhawan room, mess table, Rishikesh trip, or club event—or
              enter an invite code shared by a friend.
            </p>
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => setGroupModalOpen(true)}
            >
              <PlusIcon />
              <span>Create or join a group</span>
            </button>
          </section>
        ) : (
          <>
            {groupDetail && (
              <section className="group-banner" aria-label="Group overview">
                <div className="group-banner-main">
                  <div className="group-heading-row">
                    <h1>{groupDetail.name}</h1>
                    <button
                      type="button"
                      className="invite-chip mono"
                      onClick={() => handleCopyInvite(groupDetail.invite_code)}
                      title="Copy group invite code"
                    >
                      <span>Code: {groupDetail.invite_code}</span>
                      {copiedCode ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
                    </button>
                  </div>
                  {groupDetail.description && (
                    <p className="group-desc">{groupDetail.description}</p>
                  )}

                  <div className="group-tools">
                    <button
                      type="button"
                      className="link-btn"
                      aria-expanded={addMemberOpen}
                      onClick={() => {
                        setAddMemberOpen((prev) => !prev);
                        setMemberError(null);
                      }}
                    >
                      {addMemberOpen ? 'Close member form' : 'Add friend by email'}
                    </button>

                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => setGroupSettingsOpen(true)}
                    >
                      Manage group
                    </button>

                    <button
                      type="button"
                      className="link-btn inline-icon-link"
                      onClick={() => api.downloadCsv(groupDetail.id, groupDetail.name)}
                    >
                      <DownloadIcon size={15} />
                      <span>Export CSV</span>
                    </button>
                  </div>

                  {addMemberOpen && (
                    <form onSubmit={handleAddMember} className="inline-member-form">
                      <label htmlFor="add-member-email" className="visually-hidden">
                        Friend email address
                      </label>
                      <input
                        id="add-member-email"
                        type="email"
                        required
                        placeholder="friend@iitr.ac.in"
                        value={memberEmail}
                        onChange={(e) => setMemberEmail(e.target.value)}
                      />
                      <button
                        type="submit"
                        className="btn btn--secondary btn--sm"
                        disabled={addingMember}
                      >
                        {addingMember ? 'Adding…' : 'Add member'}
                      </button>
                      {memberError && <span className="inline-err">{memberError}</span>}
                    </form>
                  )}
                </div>

                <dl className="group-stats">
                  <div className="stat-block">
                    <dt>Total group spend</dt>
                    <dd className="mono">
                      {balances ? formatPaise(balances.total_spend_paise) : '—'}
                    </dd>
                  </div>
                  <div className="stat-block">
                    <dt>Your net balance</dt>
                    <dd
                      className={`mono ${
                        yourGroupBalance > 0
                          ? 'bal-positive'
                          : yourGroupBalance < 0
                            ? 'bal-negative'
                            : ''
                      }`}
                    >
                      {balances ? formatPaise(yourGroupBalance, true) : '—'}
                    </dd>
                  </div>
                </dl>
              </section>
            )}

            {undoItem && (
              <div className="undo-bar" role="status" aria-live="polite">
                <span>Removed “{undoItem.expense.title}” from the ledger.</span>
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  onClick={handleUndoDelete}
                >
                  Undo delete
                </button>
              </div>
            )}

            <div className="workspace-grid">
              <LedgerPanel
                expenses={expenses}
                activity={activity}
                currentUserId={user.id}
                loading={loadingWorkspace}
                error={workspaceError}
                onRetry={() => selectedGroupId !== null && loadWorkspace(selectedGroupId)}
                onAddClick={() => {
                  setEditingExpense(null);
                  setExpenseModalOpen(true);
                }}
                onEdit={(exp) => {
                  setEditingExpense(exp);
                  setExpenseModalOpen(true);
                }}
                onDelete={handleDeleteExpense}
              />

              <SettleUpPanel
                balances={balances}
                groupName={groupDetail?.name ?? 'Group'}
                currentUserId={user.id}
                loading={loadingWorkspace}
                onRecordSettlement={handleRecordSettlement}
              />
            </div>
          </>
        )}
      </main>

      {groupDetail && (
        <>
          <ExpenseModal
            open={expenseModalOpen}
            onClose={() => {
              setExpenseModalOpen(false);
              setEditingExpense(null);
            }}
            members={groupDetail.members}
            currentUserId={user.id}
            editingExpense={editingExpense}
            onSave={handleSaveExpense}
          />
          <GroupSettingsModal
            open={groupSettingsOpen}
            onClose={() => setGroupSettingsOpen(false)}
            group={groupDetail}
            balances={balances}
            currentUserId={user.id}
            onRemoveMember={async (memberId) => {
              await api.removeMember(groupDetail.id, memberId);
              await refreshActiveGroup(groupDetail.id);
            }}
            onLeaveGroup={async () => {
              await api.leaveGroup(groupDetail.id);
              selectGroup(null);
              await loadGroups();
            }}
            onDeleteGroup={async (force) => {
              await api.deleteGroup(groupDetail.id, force);
              selectGroup(null);
              await loadGroups();
            }}
          />
        </>
      )}

      <CreateOrJoinGroupModal
        open={groupModalOpen}
        onClose={() => setGroupModalOpen(false)}
        onCreateGroup={handleCreateGroup}
        onJoinGroup={handleJoinGroup}
      />

      <ProfileModal
        open={profileModalOpen}
        onClose={() => setProfileModalOpen(false)}
        user={user}
        initialVerifyCode={pendingVerifyCode}
        onUserUpdated={(updated) => {
          setUser(updated);
          if (updated.email_verified) setPendingVerifyCode(null);
        }}
        onSaveProfile={async (payload) => {
          const updated = await api.updateMe(payload);
          setUser(updated);
          if (selectedGroupId !== null) {
            await loadWorkspace(selectedGroupId);
          }
        }}
      />
    </div>
  );
}

export default App;
