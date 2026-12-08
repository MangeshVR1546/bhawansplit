import type {
  ActivityLogItem,
  AuthResponse,
  DemoUser,
  EmailActionResponse,
  Expense,
  ExpensePayload,
  GroupBalances,
  GroupCategory,
  GroupDetail,
  GroupSummary,
  OverallBalances,
  User,
} from './types';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';
const TOKEN_KEY = 'bhawansplit_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }

  if (!res.ok) {
    const detail =
      parsed && typeof parsed === 'object' && 'detail' in parsed
        ? String((parsed as { detail: unknown }).detail)
        : `Request failed (${res.status})`;
    throw new ApiError(detail, res.status);
  }

  return parsed as T;
}

export const api = {
  getDemoUsers: () => request<DemoUser[]>('/api/auth/demo-users'),

  login: (email: string, password: string) =>
    request<AuthResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  signup: (payload: {
    name: string;
    email: string;
    password: string;
    bhawan: string;
    room_no: string;
    upi_id: string;
  }) =>
    request<AuthResponse>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  sendVerification: () =>
    request<EmailActionResponse>('/api/auth/send-verification', { method: 'POST' }),

  verifyEmail: (code: string) =>
    request<User>('/api/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),

  forgotPassword: (email: string) =>
    request<EmailActionResponse>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),

  resetPassword: (payload: { email: string; code: string; new_password: string }) =>
    request<EmailActionResponse>('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getMe: () => request<User>('/api/auth/me'),

  updateMe: (payload: Partial<Pick<User, 'name' | 'bhawan' | 'room_no' | 'upi_id'>>) =>
    request<User>('/api/auth/me', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getOverallBalances: () => request<OverallBalances>('/api/balances/overall'),

  listGroups: () => request<GroupSummary[]>('/api/groups'),

  createGroup: (payload: {
    name: string;
    category: GroupCategory;
    description: string;
    member_emails: string[];
  }) =>
    request<GroupDetail>('/api/groups', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  joinGroup: (invite_code: string) =>
    request<GroupDetail>('/api/groups/join', {
      method: 'POST',
      body: JSON.stringify({ invite_code }),
    }),

  getGroup: (groupId: number) => request<GroupDetail>(`/api/groups/${groupId}`),

  addMember: (groupId: number, email: string) =>
    request<GroupDetail>(`/api/groups/${groupId}/members`, {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),

  removeMember: (groupId: number, memberId: number) =>
    request<GroupDetail>(`/api/groups/${groupId}/members/${memberId}`, {
      method: 'DELETE',
    }),

  leaveGroup: (groupId: number) =>
    request<void>(`/api/groups/${groupId}/leave`, {
      method: 'POST',
    }),

  deleteGroup: (groupId: number, force = false) =>
    request<void>(`/api/groups/${groupId}?force=${force ? 'true' : 'false'}`, {
      method: 'DELETE',
    }),

  listActivity: (groupId: number) =>
    request<ActivityLogItem[]>(`/api/groups/${groupId}/activity`),

  listExpenses: (groupId: number) => request<Expense[]>(`/api/groups/${groupId}/expenses`),

  createExpense: (groupId: number, payload: ExpensePayload) =>
    request<Expense>(`/api/groups/${groupId}/expenses`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateExpense: (expenseId: number, payload: ExpensePayload) =>
    request<Expense>(`/api/expenses/${expenseId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteExpense: (expenseId: number) =>
    request<void>(`/api/expenses/${expenseId}`, {
      method: 'DELETE',
    }),

  getBalances: (groupId: number) => request<GroupBalances>(`/api/groups/${groupId}/balances`),

  recordSettlement: (
    groupId: number,
    payload: { from_user_id: number; to_user_id: number; amount_paise: number; note?: string },
  ) =>
    request<Expense>(`/api/groups/${groupId}/settle`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  downloadCsv: async (groupId: number, groupName: string) => {
    const token = getStoredToken();
    const res = await fetch(`${API_BASE}/api/groups/${groupId}/export.csv`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      throw new ApiError('Could not export CSV right now.', res.status);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const slug =
      groupName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'group';
    link.href = url;
    link.download = `${slug}-ledger.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  },
};
