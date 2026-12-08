"""Pydantic v2 schemas for API requests and responses."""

from datetime import date, datetime
from typing import Literal
from pydantic import BaseModel, Field, field_validator


GroupCategory = Literal["room", "mess", "trip", "club", "other"]
SplitType = Literal["equal", "exact", "percentage"]


class SignupRequest(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    email: str = Field(min_length=4, max_length=120)
    password: str = Field(min_length=6, max_length=128)
    bhawan: str = Field(default="Rajendra Bhawan", max_length=80)
    room_no: str = Field(default="", max_length=32)
    upi_id: str = Field(default="", max_length=100)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, v: str) -> str:
        cleaned = v.strip().lower()
        if "@" not in cleaned or "." not in cleaned.split("@", 1)[1]:
            raise ValueError("Enter a valid email address.")
        return cleaned


class LoginRequest(BaseModel):
    email: str = Field(min_length=4, max_length=120)
    password: str = Field(min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, v: str) -> str:
        return v.strip().lower()


class ForgotPasswordRequest(BaseModel):
    email: str = Field(min_length=4, max_length=120)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, v: str) -> str:
        return v.strip().lower()


class ResetPasswordRequest(BaseModel):
    email: str = Field(min_length=4, max_length=120)
    code: str = Field(min_length=6, max_length=12)
    new_password: str = Field(min_length=6, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, v: str) -> str:
        return v.strip().lower()

    @field_validator("code")
    @classmethod
    def normalize_code(cls, v: str) -> str:
        return v.strip()


class VerifyEmailRequest(BaseModel):
    code: str = Field(min_length=6, max_length=12)

    @field_validator("code")
    @classmethod
    def normalize_code(cls, v: str) -> str:
        return v.strip()


class EmailActionOut(BaseModel):
    message: str
    dev_code: str | None = None


class UserUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=80)
    bhawan: str | None = Field(default=None, max_length=80)
    room_no: str | None = Field(default=None, max_length=32)
    upi_id: str | None = Field(default=None, max_length=100)


class UserOut(BaseModel):
    id: int
    name: str
    email: str
    email_verified: bool
    bhawan: str
    room_no: str
    upi_id: str

    model_config = {"from_attributes": True}


class DemoUserOut(BaseModel):
    id: int
    name: str
    email: str
    bhawan: str
    room_no: str


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut
    dev_verification_code: str | None = None


class GroupCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    category: GroupCategory = "room"
    description: str = Field(default="", max_length=240)
    member_emails: list[str] = Field(default_factory=list)


class GroupJoinRequest(BaseModel):
    invite_code: str = Field(min_length=4, max_length=12)

    @field_validator("invite_code")
    @classmethod
    def normalize_code(cls, v: str) -> str:
        return v.strip().upper()


class AddMemberRequest(BaseModel):
    email: str = Field(min_length=4, max_length=120)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, v: str) -> str:
        return v.strip().lower()


class GroupSummaryOut(BaseModel):
    id: int
    name: str
    category: str
    description: str
    invite_code: str
    member_count: int
    expense_count: int
    total_spend_paise: int
    your_balance_paise: int
    created_at: datetime


class GroupDetailOut(BaseModel):
    id: int
    name: str
    category: str
    description: str
    invite_code: str
    created_by: int
    created_at: datetime
    members: list[UserOut]


class SplitInput(BaseModel):
    user_id: int
    amount_paise: int | None = Field(default=None, ge=0)
    percentage_bps: int | None = Field(default=None, ge=0, le=10000)


class ExpenseCreateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=140)
    amount_paise: int = Field(gt=0)
    paid_by_id: int
    split_type: SplitType = "equal"
    expense_date: date | None = None
    note: str = Field(default="", max_length=500)
    participants: list[SplitInput] = Field(min_length=1)


class ExpenseUpdateRequest(ExpenseCreateRequest):
    pass


class SettlementCreateRequest(BaseModel):
    from_user_id: int
    to_user_id: int
    amount_paise: int = Field(gt=0)
    expense_date: date | None = None
    note: str = Field(default="", max_length=240)


class SplitOut(BaseModel):
    user_id: int
    user_name: str
    amount_paise: int
    percentage_bps: int | None = None


class ExpenseOut(BaseModel):
    id: int
    group_id: int
    paid_by_id: int
    paid_by_name: str
    updated_by_name: str | None = None
    title: str
    amount_paise: int
    split_type: str
    is_settlement: bool
    note: str
    expense_date: date
    created_at: datetime
    splits: list[SplitOut]


class MemberBalanceOut(BaseModel):
    user: UserOut
    total_paid_paise: int
    total_owed_paise: int
    net_balance_paise: int


class TransferOut(BaseModel):
    from_user: UserOut
    to_user: UserOut
    amount_paise: int


class GroupBalancesOut(BaseModel):
    group_id: int
    total_spend_paise: int
    raw_debt_count: int
    simplified_transfer_count: int
    balances: list[MemberBalanceOut]
    transfers: list[TransferOut]


class ActivityLogOut(BaseModel):
    id: int
    actor_name: str
    action: str
    summary: str
    created_at: datetime


class FriendOverallOut(BaseModel):
    user: UserOut
    net_paise: int  # positive: friend owes you; negative: you owe friend


class OverallBalancesOut(BaseModel):
    group_count: int
    total_owed_to_you_paise: int
    total_you_owe_paise: int
    net_overall_paise: int
    by_friend: list[FriendOverallOut]
