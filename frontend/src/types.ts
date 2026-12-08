export type GroupCategory = 'room' | 'mess' | 'trip' | 'club' | 'other';
export type SplitType = 'equal' | 'exact' | 'percentage';

export interface User {
  id: number;
  name: string;
  email: string;
  email_verified: boolean;
  bhawan: string;
  room_no: string;
  upi_id: string;
}

export interface DemoUser {
  id: number;
  name: string;
  email: string;
  bhawan: string;
  room_no: string;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: User;
  dev_verification_code?: string | null;
}

export interface EmailActionResponse {
  message: string;
  dev_code?: string | null;
}

export interface GroupSummary {
  id: number;
  name: string;
  category: GroupCategory;
  description: string;
  invite_code: string;
  member_count: number;
  expense_count: number;
  total_spend_paise: number;
  your_balance_paise: number;
  created_at: string;
}

export interface GroupDetail {
  id: number;
  name: string;
  category: GroupCategory;
  description: string;
  invite_code: string;
  created_by: number;
  created_at: string;
  members: User[];
}

export interface SplitItem {
  user_id: number;
  user_name: string;
  amount_paise: number;
  percentage_bps: number | null;
}

export interface Expense {
  id: number;
  group_id: number;
  paid_by_id: number;
  paid_by_name: string;
  updated_by_name?: string | null;
  title: string;
  amount_paise: number;
  split_type: SplitType;
  is_settlement: boolean;
  note: string;
  expense_date: string;
  created_at: string;
  splits: SplitItem[];
}

export interface MemberBalance {
  user: User;
  total_paid_paise: number;
  total_owed_paise: number;
  net_balance_paise: number;
}

export interface SimplifiedTransfer {
  from_user: User;
  to_user: User;
  amount_paise: number;
}

export interface GroupBalances {
  group_id: number;
  total_spend_paise: number;
  raw_debt_count: number;
  simplified_transfer_count: number;
  balances: MemberBalance[];
  transfers: SimplifiedTransfer[];
}

export interface ActivityLogItem {
  id: number;
  actor_name: string;
  action: string;
  summary: string;
  created_at: string;
}

export interface FriendOverall {
  user: User;
  net_paise: number;
}

export interface OverallBalances {
  group_count: number;
  total_owed_to_you_paise: number;
  total_you_owe_paise: number;
  net_overall_paise: number;
  by_friend: FriendOverall[];
}

export interface SplitPayload {
  user_id: number;
  amount_paise?: number;
  percentage_bps?: number;
}

export interface ExpensePayload {
  title: string;
  amount_paise: number;
  paid_by_id: number;
  split_type: SplitType;
  expense_date: string;
  note: string;
  participants: SplitPayload[];
}
