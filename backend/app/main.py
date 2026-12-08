"""FastAPI application entrypoint and REST endpoints for BhawanSplit."""

from collections import defaultdict
from contextlib import asynccontextmanager
import csv
from datetime import date, datetime, timedelta, timezone
import io
import secrets
import string

from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from sqlalchemy import select, update
from sqlalchemy.orm import Session, joinedload

from app.auth import create_access_token, get_current_user, hash_password, verify_password
from app.config import DEFAULT_DEV_SECRET, get_settings
from app.database import Base, SessionLocal, engine, get_db
from app.email_service import generate_6_digit_code, hash_code, send_code_email
from app.models import ActivityLog, EmailToken, Expense, Group, GroupMember, Split, User
from app.ratelimit import check_rate_limit
from app.schemas import (
    ActivityLogOut,
    AddMemberRequest,
    AuthResponse,
    DemoUserOut,
    EmailActionOut,
    ExpenseCreateRequest,
    ExpenseOut,
    ExpenseUpdateRequest,
    ForgotPasswordRequest,
    FriendOverallOut,
    GroupBalancesOut,
    GroupCreateRequest,
    GroupDetailOut,
    GroupJoinRequest,
    GroupSummaryOut,
    LoginRequest,
    MemberBalanceOut,
    OverallBalancesOut,
    ResetPasswordRequest,
    SettlementCreateRequest,
    SignupRequest,
    SplitOut,
    TransferOut,
    UserOut,
    UserUpdateRequest,
    VerifyEmailRequest,
)
from app.seed import seed_demo_data
from app.settle import compute_splits_paise, count_raw_bilateral_debts, simplify_debts

settings = get_settings()


def _validate_startup_config() -> None:
    if settings.environment == "production" and (
        settings.jwt_secret == DEFAULT_DEV_SECRET or len(settings.jwt_secret) < 24
    ):
        raise RuntimeError(
            "Production startup blocked: JWT_SECRET must be set to a random string of at least 24 characters."
        )


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Validate config, ensure tables exist, and optionally seed demo IIT-R data."""
    _validate_startup_config()
    Base.metadata.create_all(bind=engine)
    if settings.enable_demo_mode:
        db = SessionLocal()
        try:
            seed_demo_data(db)
        finally:
            db.close()
    yield


app = FastAPI(
    title="BhawanSplit API",
    version="1.1.0",
    description="Hostel, mess, trip, and club expense splitting with integer-paise precision.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _generate_invite_code(db: Session) -> str:
    alphabet = string.ascii_uppercase + string.digits
    for _ in range(10):
        code = "".join(secrets.choice(alphabet) for _ in range(6))
        if db.scalar(select(Group.id).where(Group.invite_code == code)) is None:
            return code
    raise HTTPException(status_code=500, detail="Could not generate unique invite code.")


def _log_activity(
    db: Session,
    group_id: int,
    actor: User,
    action: str,
    summary: str,
) -> None:
    db.add(
        ActivityLog(
            group_id=group_id,
            actor_id=actor.id,
            actor_name=actor.name,
            action=action,
            summary=summary[:280],
        )
    )


def _issue_email_token(db: Session, user: User, purpose: str) -> str | None:
    """Invalidate older unused tokens for (user, purpose), create a 15-min code, and send it."""
    db.execute(
        update(EmailToken)
        .where(
            EmailToken.user_id == user.id,
            EmailToken.purpose == purpose,
            EmailToken.used.is_(False),
        )
        .values(used=True)
    )
    code = generate_6_digit_code()
    expires = datetime.now(timezone.utc) + timedelta(minutes=15)
    db.add(
        EmailToken(
            user_id=user.id,
            purpose=purpose,
            code_hash=hash_code(code),
            expires_at=expires,
            used=False,
        )
    )
    return send_code_email(user.email, purpose, code)


def _consume_email_token(db: Session, user: User, purpose: str, code: str) -> bool:
    """Validate a 6-digit code and mark it used if valid and unexpired."""
    tokens = list(
        db.scalars(
            select(EmailToken)
            .where(
                EmailToken.user_id == user.id,
                EmailToken.purpose == purpose,
                EmailToken.used.is_(False),
            )
            .order_by(EmailToken.id.desc())
        )
    )
    now = datetime.now(timezone.utc)
    expected_hash = hash_code(code)
    for tok in tokens:
        exp = tok.expires_at
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if exp < now:
            continue
        if secrets.compare_digest(tok.code_hash, expected_hash):
            tok.used = True
            return True
    return False


def _require_group_member(db: Session, group_id: int, user_id: int) -> Group:
    group = db.scalar(
        select(Group)
        .options(joinedload(Group.members).joinedload(GroupMember.user))
        .where(Group.id == group_id)
    )
    if group is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Group not found.")
    member_ids = {gm.user_id for gm in group.members}
    if user_id not in member_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not a member of this group.",
        )
    return group


def _load_group_expenses(db: Session, group_id: int) -> list[Expense]:
    return list(
        db.scalars(
            select(Expense)
            .options(
                joinedload(Expense.paid_by),
                joinedload(Expense.updated_by),
                joinedload(Expense.splits).joinedload(Split.user),
            )
            .where(Expense.group_id == group_id)
            .order_by(Expense.expense_date.desc(), Expense.id.desc())
        ).unique()
    )


def _serialize_expense(exp: Expense) -> ExpenseOut:
    return ExpenseOut(
        id=exp.id,
        group_id=exp.group_id,
        paid_by_id=exp.paid_by_id,
        paid_by_name=exp.paid_by.name,
        updated_by_name=exp.updated_by.name if exp.updated_by else None,
        title=exp.title,
        amount_paise=exp.amount_paise,
        split_type=exp.split_type,
        is_settlement=exp.is_settlement,
        note=exp.note,
        expense_date=exp.expense_date,
        created_at=exp.created_at,
        splits=[
            SplitOut(
                user_id=sp.user_id,
                user_name=sp.user.name,
                amount_paise=sp.amount_paise,
                percentage_bps=sp.percentage_bps,
            )
            for sp in sorted(exp.splits, key=lambda s: s.user_id)
        ],
    )


def _compute_group_ledger(
    group: Group, expenses: list[Expense]
) -> tuple[int, dict[int, tuple[int, int, int]], list[tuple[int, int, int]], int]:
    """
    Compute total spend, per-member (paid, owed, net), simplified transfers,
    and raw bilateral debt count.
    """
    members = {gm.user_id: gm.user for gm in group.members}
    paid_map: dict[int, int] = defaultdict(int)
    owed_map: dict[int, int] = defaultdict(int)
    total_spend_paise = 0
    raw_input: list[tuple[int, list[tuple[int, int]]]] = []

    for exp in expenses:
        if not exp.is_settlement:
            total_spend_paise += exp.amount_paise
        paid_map[exp.paid_by_id] += exp.amount_paise
        split_pairs: list[tuple[int, int]] = []
        for sp in exp.splits:
            owed_map[sp.user_id] += sp.amount_paise
            split_pairs.append((sp.user_id, sp.amount_paise))
        raw_input.append((exp.paid_by_id, split_pairs))

    stats_by_user: dict[int, tuple[int, int, int]] = {}
    net_balances: dict[int, int] = {}
    for uid in members:
        paid = paid_map[uid]
        owed = owed_map[uid]
        net = paid - owed
        stats_by_user[uid] = (paid, owed, net)
        net_balances[uid] = net

    transfers = simplify_debts(net_balances)
    raw_count = count_raw_bilateral_debts(raw_input)
    return total_spend_paise, stats_by_user, transfers, raw_count


def _serialize_group_detail(group: Group) -> GroupDetailOut:
    members = sorted((gm.user for gm in group.members), key=lambda u: u.name.lower())
    return GroupDetailOut(
        id=group.id,
        name=group.name,
        category=group.category,
        description=group.description,
        invite_code=group.invite_code,
        created_by=group.created_by,
        created_at=group.created_at,
        members=[UserOut.model_validate(m) for m in members],
    )


@app.get("/api/health")
def health_check() -> dict[str, str]:
    return {"status": "ok", "service": "bhawansplit", "environment": settings.environment}


@app.get("/api/auth/demo-users", response_model=list[DemoUserOut])
def list_demo_users(db: Session = Depends(get_db)) -> list[DemoUserOut]:
    if not settings.enable_demo_mode:
        return []
    demo_emails = [
        "aarav@iitr.ac.in",
        "diya@iitr.ac.in",
        "kabir@iitr.ac.in",
        "rohan@iitr.ac.in",
    ]
    users = list(
        db.scalars(select(User).where(User.email.in_(demo_emails)).order_by(User.id))
    )
    return [
        DemoUserOut(
            id=u.id,
            name=u.name,
            email=u.email,
            bhawan=u.bhawan,
            room_no=u.room_no,
        )
        for u in users
    ]


@app.post("/api/auth/signup", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def signup(req: SignupRequest, request: Request, db: Session = Depends(get_db)) -> AuthResponse:
    check_rate_limit(request, "signup", max_requests=10, window_seconds=60)
    existing = db.scalar(select(User).where(User.email == req.email))
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists. Try signing in.",
        )

    user = User(
        name=req.name.strip(),
        email=req.email,
        email_verified=False,
        bhawan=req.bhawan.strip() or "Rajendra Bhawan",
        room_no=req.room_no.strip(),
        upi_id=req.upi_id.strip(),
        password_hash=hash_password(req.password),
    )
    db.add(user)
    db.flush()
    dev_code = _issue_email_token(db, user, "verify")
    db.commit()
    db.refresh(user)
    token = create_access_token(user.id)
    return AuthResponse(
        access_token=token,
        user=UserOut.model_validate(user),
        dev_verification_code=dev_code,
    )


@app.post("/api/auth/login", response_model=AuthResponse)
def login(req: LoginRequest, request: Request, db: Session = Depends(get_db)) -> AuthResponse:
    check_rate_limit(request, "login", max_requests=12, window_seconds=60)
    user = db.scalar(select(User).where(User.email == req.email))
    if user is None or not verify_password(req.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password.",
        )
    if settings.require_email_verification and not user.email_verified:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Verify your email address before signing in.",
        )
    token = create_access_token(user.id)
    return AuthResponse(access_token=token, user=UserOut.model_validate(user))


@app.post("/api/auth/send-verification", response_model=EmailActionOut)
def send_verification(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> EmailActionOut:
    check_rate_limit(request, "verify_send", max_requests=5, window_seconds=60)
    if current_user.email_verified:
        return EmailActionOut(message="Your email is already verified.")
    dev_code = _issue_email_token(db, current_user, "verify")
    db.commit()
    return EmailActionOut(
        message=f"Verification code sent to {current_user.email}.",
        dev_code=dev_code,
    )


@app.post("/api/auth/verify-email", response_model=UserOut)
def verify_email(
    req: VerifyEmailRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserOut:
    check_rate_limit(request, "verify_check", max_requests=10, window_seconds=60)
    if current_user.email_verified:
        return UserOut.model_validate(current_user)
    if not _consume_email_token(db, current_user, "verify", req.code):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired verification code.",
        )
    current_user.email_verified = True
    db.commit()
    db.refresh(current_user)
    return UserOut.model_validate(current_user)


@app.post("/api/auth/forgot-password", response_model=EmailActionOut)
def forgot_password(
    req: ForgotPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> EmailActionOut:
    check_rate_limit(request, "forgot", max_requests=5, window_seconds=60)
    user = db.scalar(select(User).where(User.email == req.email))
    dev_code: str | None = None
    if user is not None:
        dev_code = _issue_email_token(db, user, "reset")
        db.commit()
    return EmailActionOut(
        message="If an account matches that email, a 6-digit reset code has been sent.",
        dev_code=dev_code,
    )


@app.post("/api/auth/reset-password", response_model=EmailActionOut)
def reset_password(
    req: ResetPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> EmailActionOut:
    check_rate_limit(request, "reset", max_requests=8, window_seconds=60)
    user = db.scalar(select(User).where(User.email == req.email))
    if user is None or not _consume_email_token(db, user, "reset", req.code):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired reset code.",
        )
    user.password_hash = hash_password(req.new_password)
    db.commit()
    return EmailActionOut(message="Password updated. You can now sign in with your new password.")


@app.get("/api/auth/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user)) -> UserOut:
    return UserOut.model_validate(current_user)


@app.patch("/api/auth/me", response_model=UserOut)
def update_me(
    req: UserUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserOut:
    if req.name is not None:
        current_user.name = req.name.strip()
    if req.bhawan is not None:
        current_user.bhawan = req.bhawan.strip()
    if req.room_no is not None:
        current_user.room_no = req.room_no.strip()
    if req.upi_id is not None:
        current_user.upi_id = req.upi_id.strip()
    db.commit()
    db.refresh(current_user)
    return UserOut.model_validate(current_user)


@app.get("/api/balances/overall", response_model=OverallBalancesOut)
def get_overall_balances(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OverallBalancesOut:
    groups = list(
        db.scalars(
            select(Group)
            .join(GroupMember, GroupMember.group_id == Group.id)
            .options(joinedload(Group.members).joinedload(GroupMember.user))
            .where(GroupMember.user_id == current_user.id)
        ).unique()
    )

    friend_net: dict[int, int] = defaultdict(int)
    friend_users: dict[int, User] = {}

    for grp in groups:
        members_by_id = {gm.user_id: gm.user for gm in grp.members}
        expenses = _load_group_expenses(db, grp.id)
        _, _, transfers, _ = _compute_group_ledger(grp, expenses)
        for from_id, to_id, amt in transfers:
            if from_id == current_user.id:
                friend_net[to_id] -= amt
                friend_users[to_id] = members_by_id[to_id]
            elif to_id == current_user.id:
                friend_net[from_id] += amt
                friend_users[from_id] = members_by_id[from_id]

    owed_to_you = sum(v for v in friend_net.values() if v > 0)
    you_owe = sum(-v for v in friend_net.values() if v < 0)
    by_friend = [
        FriendOverallOut(user=UserOut.model_validate(friend_users[uid]), net_paise=net)
        for uid, net in sorted(
            friend_net.items(),
            key=lambda kv: (-abs(kv[1]), friend_users[kv[0]].name.lower()),
        )
        if net != 0
    ]

    return OverallBalancesOut(
        group_count=len(groups),
        total_owed_to_you_paise=owed_to_you,
        total_you_owe_paise=you_owe,
        net_overall_paise=owed_to_you - you_owe,
        by_friend=by_friend,
    )


@app.get("/api/groups", response_model=list[GroupSummaryOut])
def list_groups(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[GroupSummaryOut]:
    groups = list(
        db.scalars(
            select(Group)
            .join(GroupMember, GroupMember.group_id == Group.id)
            .options(joinedload(Group.members).joinedload(GroupMember.user))
            .where(GroupMember.user_id == current_user.id)
            .order_by(Group.created_at.desc(), Group.id.desc())
        ).unique()
    )

    summaries: list[GroupSummaryOut] = []
    for grp in groups:
        expenses = _load_group_expenses(db, grp.id)
        total_spend, stats_by_user, _, _ = _compute_group_ledger(grp, expenses)
        your_balance = stats_by_user.get(current_user.id, (0, 0, 0))[2]
        expense_count = sum(1 for exp in expenses if not exp.is_settlement)
        summaries.append(
            GroupSummaryOut(
                id=grp.id,
                name=grp.name,
                category=grp.category,
                description=grp.description,
                invite_code=grp.invite_code,
                member_count=len(grp.members),
                expense_count=expense_count,
                total_spend_paise=total_spend,
                your_balance_paise=your_balance,
                created_at=grp.created_at,
            )
        )
    return summaries


@app.post("/api/groups", response_model=GroupDetailOut, status_code=status.HTTP_201_CREATED)
def create_group(
    req: GroupCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> GroupDetailOut:
    grp = Group(
        name=req.name.strip(),
        category=req.category,
        description=req.description.strip(),
        invite_code=_generate_invite_code(db),
        created_by=current_user.id,
    )
    db.add(grp)
    db.flush()

    member_ids = {current_user.id}
    db.add(GroupMember(group_id=grp.id, user_id=current_user.id))

    normalized_emails = {e.strip().lower() for e in req.member_emails if e.strip()}
    if normalized_emails:
        matched_users = list(db.scalars(select(User).where(User.email.in_(normalized_emails))))
        found_emails = {u.email for u in matched_users}
        missing = sorted(normalized_emails - found_emails)
        if missing:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"No registered account for: {', '.join(missing)}. Ask them to sign up or share the invite code.",
            )
        for u in matched_users:
            if u.id not in member_ids:
                member_ids.add(u.id)
                db.add(GroupMember(group_id=grp.id, user_id=u.id))

    _log_activity(db, grp.id, current_user, "group_created", f'Created group "{grp.name}"')
    db.commit()
    loaded = _require_group_member(db, grp.id, current_user.id)
    return _serialize_group_detail(loaded)


@app.post("/api/groups/join", response_model=GroupDetailOut)
def join_group_by_code(
    req: GroupJoinRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> GroupDetailOut:
    group = db.scalar(select(Group).where(Group.invite_code == req.invite_code))
    if group is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No group matches that invite code.",
        )
    already = db.scalar(
        select(GroupMember).where(
            GroupMember.group_id == group.id,
            GroupMember.user_id == current_user.id,
        )
    )
    if already is None:
        db.add(GroupMember(group_id=group.id, user_id=current_user.id))
        _log_activity(
            db,
            group.id,
            current_user,
            "member_joined",
            f"{current_user.name} joined using invite code",
        )
        db.commit()
    loaded = _require_group_member(db, group.id, current_user.id)
    return _serialize_group_detail(loaded)


@app.get("/api/groups/{group_id}", response_model=GroupDetailOut)
def get_group(
    group_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> GroupDetailOut:
    group = _require_group_member(db, group_id, current_user.id)
    return _serialize_group_detail(group)


@app.post("/api/groups/{group_id}/members", response_model=GroupDetailOut)
def add_group_member(
    group_id: int,
    req: AddMemberRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> GroupDetailOut:
    group = _require_group_member(db, group_id, current_user.id)
    target = db.scalar(select(User).where(User.email == req.email))
    if target is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No account found for {req.email}. Share invite code {group.invite_code} so they can sign up and join.",
        )
    existing = db.scalar(
        select(GroupMember).where(
            GroupMember.group_id == group.id,
            GroupMember.user_id == target.id,
        )
    )
    if existing is None:
        db.add(GroupMember(group_id=group.id, user_id=target.id))
        _log_activity(
            db,
            group.id,
            current_user,
            "member_added",
            f"Added {target.name} to the group",
        )
        db.commit()
    reloaded = _require_group_member(db, group.id, current_user.id)
    return _serialize_group_detail(reloaded)


@app.delete("/api/groups/{group_id}/members/{member_id}", response_model=GroupDetailOut)
def remove_group_member(
    group_id: int,
    member_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> GroupDetailOut:
    group = _require_group_member(db, group_id, current_user.id)
    if group.created_by != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the group creator can remove members.",
        )
    if member_id == current_user.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Use Leave group to remove yourself.",
        )
    membership = db.scalar(
        select(GroupMember).where(
            GroupMember.group_id == group.id,
            GroupMember.user_id == member_id,
        )
    )
    if membership is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Member not in group.")

    expenses = _load_group_expenses(db, group.id)
    _, stats_by_user, _, _ = _compute_group_ledger(group, expenses)
    member_net = stats_by_user.get(member_id, (0, 0, 0))[2]
    if member_net != 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Settle {membership.user.name}'s balance (₹{abs(member_net) / 100:.2f}) before removing them.",
        )

    removed_name = membership.user.name
    db.delete(membership)
    _log_activity(
        db,
        group.id,
        current_user,
        "member_removed",
        f"Removed {removed_name} from the group",
    )
    db.commit()
    reloaded = _require_group_member(db, group.id, current_user.id)
    return _serialize_group_detail(reloaded)


@app.post("/api/groups/{group_id}/leave", status_code=status.HTTP_204_NO_CONTENT)
def leave_group(
    group_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    group = _require_group_member(db, group_id, current_user.id)
    expenses = _load_group_expenses(db, group.id)
    _, stats_by_user, _, _ = _compute_group_ledger(group, expenses)
    my_net = stats_by_user.get(current_user.id, (0, 0, 0))[2]
    if my_net != 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Settle your balance (₹{abs(my_net) / 100:.2f}) before leaving this group.",
        )

    remaining_members = [gm for gm in group.members if gm.user_id != current_user.id]
    if not remaining_members:
        db.delete(group)
        db.commit()
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    membership = next(gm for gm in group.members if gm.user_id == current_user.id)
    if group.created_by == current_user.id:
        group.created_by = remaining_members[0].user_id
    db.delete(membership)
    _log_activity(
        db,
        group.id,
        current_user,
        "member_left",
        f"{current_user.name} left the group",
    )
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.delete("/api/groups/{group_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_group(
    group_id: int,
    force: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    group = _require_group_member(db, group_id, current_user.id)
    if group.created_by != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the group creator can delete this group.",
        )
    if not force:
        expenses = _load_group_expenses(db, group.id)
        _, stats_by_user, _, _ = _compute_group_ledger(group, expenses)
        if any(stats[2] != 0 for stats in stats_by_user.values()):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="This group still has unsettled balances. Settle up first or confirm deletion.",
            )
    db.delete(group)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.get("/api/groups/{group_id}/activity", response_model=list[ActivityLogOut])
def list_group_activity(
    group_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ActivityLogOut]:
    _require_group_member(db, group_id, current_user.id)
    logs = list(
        db.scalars(
            select(ActivityLog)
            .where(ActivityLog.group_id == group_id)
            .order_by(ActivityLog.id.desc())
            .limit(50)
        )
    )
    return [
        ActivityLogOut(
            id=log.id,
            actor_name=log.actor_name,
            action=log.action,
            summary=log.summary,
            created_at=log.created_at,
        )
        for log in logs
    ]


@app.get("/api/groups/{group_id}/expenses", response_model=list[ExpenseOut])
def list_expenses(
    group_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ExpenseOut]:
    _require_group_member(db, group_id, current_user.id)
    expenses = _load_group_expenses(db, group_id)
    return [_serialize_expense(exp) for exp in expenses]


def _validate_and_build_splits(
    group: Group, req: ExpenseCreateRequest
) -> list[tuple[int, int, int | None]]:
    member_ids = {gm.user_id for gm in group.members}
    if req.paid_by_id not in member_ids:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Payer must be a member of this group.",
        )
    try:
        computed = compute_splits_paise(
            amount_paise=req.amount_paise,
            split_type=req.split_type,
            participants=[
                (p.user_id, p.amount_paise, p.percentage_bps) for p in req.participants
            ],
            valid_member_ids=member_ids,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    return [(c.user_id, c.amount_paise, c.percentage_bps) for c in computed]


@app.post(
    "/api/groups/{group_id}/expenses",
    response_model=ExpenseOut,
    status_code=status.HTTP_201_CREATED,
)
def create_expense(
    group_id: int,
    req: ExpenseCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ExpenseOut:
    group = _require_group_member(db, group_id, current_user.id)
    computed = _validate_and_build_splits(group, req)

    exp = Expense(
        group_id=group.id,
        paid_by_id=req.paid_by_id,
        title=req.title.strip(),
        amount_paise=req.amount_paise,
        split_type=req.split_type,
        is_settlement=False,
        note=req.note.strip(),
        expense_date=req.expense_date or date.today(),
    )
    db.add(exp)
    db.flush()
    for uid, amt, bps in computed:
        db.add(Split(expense_id=exp.id, user_id=uid, amount_paise=amt, percentage_bps=bps))

    _log_activity(
        db,
        group.id,
        current_user,
        "expense_created",
        f'Added "{exp.title}" (₹{exp.amount_paise / 100:.2f}, {exp.split_type})',
    )
    db.commit()

    saved = db.scalar(
        select(Expense)
        .options(
            joinedload(Expense.paid_by),
            joinedload(Expense.updated_by),
            joinedload(Expense.splits).joinedload(Split.user),
        )
        .where(Expense.id == exp.id)
    )
    assert saved is not None
    return _serialize_expense(saved)


@app.put("/api/expenses/{expense_id}", response_model=ExpenseOut)
def update_expense(
    expense_id: int,
    req: ExpenseUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ExpenseOut:
    exp = db.scalar(
        select(Expense).options(joinedload(Expense.splits)).where(Expense.id == expense_id)
    )
    if exp is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Expense not found.")
    group = _require_group_member(db, exp.group_id, current_user.id)
    if exp.is_settlement:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Settlement records cannot be edited; delete and record again if needed.",
        )

    computed = _validate_and_build_splits(group, req)
    exp.title = req.title.strip()
    exp.amount_paise = req.amount_paise
    exp.paid_by_id = req.paid_by_id
    exp.updated_by_id = current_user.id
    exp.split_type = req.split_type
    exp.note = req.note.strip()
    if req.expense_date is not None:
        exp.expense_date = req.expense_date

    exp.splits.clear()
    db.flush()
    for uid, amt, bps in computed:
        exp.splits.append(
            Split(expense_id=exp.id, user_id=uid, amount_paise=amt, percentage_bps=bps)
        )

    _log_activity(
        db,
        group.id,
        current_user,
        "expense_edited",
        f'Edited "{exp.title}" (₹{exp.amount_paise / 100:.2f})',
    )
    db.commit()

    saved = db.scalar(
        select(Expense)
        .options(
            joinedload(Expense.paid_by),
            joinedload(Expense.updated_by),
            joinedload(Expense.splits).joinedload(Split.user),
        )
        .where(Expense.id == exp.id)
    )
    assert saved is not None
    return _serialize_expense(saved)


@app.delete("/api/expenses/{expense_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_expense(
    expense_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    exp = db.get(Expense, expense_id)
    if exp is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Expense not found.")
    group = _require_group_member(db, exp.group_id, current_user.id)
    title = exp.title
    amt = exp.amount_paise
    is_settlement = exp.is_settlement
    db.delete(exp)
    _log_activity(
        db,
        group.id,
        current_user,
        "expense_deleted",
        f'Deleted {"settlement" if is_settlement else "expense"} "{title}" (₹{amt / 100:.2f})',
    )
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@app.get("/api/groups/{group_id}/balances", response_model=GroupBalancesOut)
def get_group_balances(
    group_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> GroupBalancesOut:
    group = _require_group_member(db, group_id, current_user.id)
    expenses = _load_group_expenses(db, group_id)
    total_spend, stats_by_user, transfers, raw_count = _compute_group_ledger(group, expenses)

    members_by_id = {gm.user_id: gm.user for gm in group.members}
    balances_out = [
        MemberBalanceOut(
            user=UserOut.model_validate(members_by_id[uid]),
            total_paid_paise=stats_by_user[uid][0],
            total_owed_paise=stats_by_user[uid][1],
            net_balance_paise=stats_by_user[uid][2],
        )
        for uid in sorted(
            members_by_id,
            key=lambda i: (-stats_by_user[i][2], members_by_id[i].name.lower()),
        )
    ]
    transfers_out = [
        TransferOut(
            from_user=UserOut.model_validate(members_by_id[from_id]),
            to_user=UserOut.model_validate(members_by_id[to_id]),
            amount_paise=amt,
        )
        for from_id, to_id, amt in transfers
    ]
    return GroupBalancesOut(
        group_id=group.id,
        total_spend_paise=total_spend,
        raw_debt_count=raw_count,
        simplified_transfer_count=len(transfers_out),
        balances=balances_out,
        transfers=transfers_out,
    )


@app.post(
    "/api/groups/{group_id}/settle",
    response_model=ExpenseOut,
    status_code=status.HTTP_201_CREATED,
)
def record_settlement(
    group_id: int,
    req: SettlementCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ExpenseOut:
    group = _require_group_member(db, group_id, current_user.id)
    members_by_id = {gm.user_id: gm.user for gm in group.members}
    if req.from_user_id not in members_by_id or req.to_user_id not in members_by_id:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Both users must belong to this group.",
        )
    if req.from_user_id == req.to_user_id:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Payer and recipient cannot be the same person.",
        )

    from_user = members_by_id[req.from_user_id]
    to_user = members_by_id[req.to_user_id]
    settlement = Expense(
        group_id=group.id,
        paid_by_id=from_user.id,
        title=f"{from_user.name.split()[0]} paid {to_user.name.split()[0]}",
        amount_paise=req.amount_paise,
        split_type="exact",
        is_settlement=True,
        note=req.note.strip() or "Recorded settlement",
        expense_date=req.expense_date or date.today(),
    )
    db.add(settlement)
    db.flush()
    db.add(
        Split(
            expense_id=settlement.id,
            user_id=to_user.id,
            amount_paise=req.amount_paise,
            percentage_bps=None,
        )
    )
    _log_activity(
        db,
        group.id,
        current_user,
        "settlement_recorded",
        f"Recorded settlement: {from_user.name} paid {to_user.name} ₹{req.amount_paise / 100:.2f}",
    )
    db.commit()

    saved = db.scalar(
        select(Expense)
        .options(
            joinedload(Expense.paid_by),
            joinedload(Expense.updated_by),
            joinedload(Expense.splits).joinedload(Split.user),
        )
        .where(Expense.id == settlement.id)
    )
    assert saved is not None
    return _serialize_expense(saved)


@app.get("/api/groups/{group_id}/export.csv")
def export_group_csv(
    group_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    group = _require_group_member(db, group_id, current_user.id)
    expenses = _load_group_expenses(db, group_id)

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        ["Date", "Type", "Title", "Paid By", "Amount (INR)", "Split Method", "Breakdown", "Note"]
    )
    for exp in expenses:
        breakdown = "; ".join(
            f"{sp.user.name}: INR {sp.amount_paise / 100:.2f}"
            for sp in sorted(exp.splits, key=lambda s: s.user.name)
        )
        writer.writerow(
            [
                exp.expense_date.isoformat(),
                "Settlement" if exp.is_settlement else "Expense",
                exp.title,
                exp.paid_by.name,
                f"{exp.amount_paise / 100:.2f}",
                exp.split_type,
                breakdown,
                exp.note,
            ]
        )

    safe_slug = "".join(c.lower() if c.isalnum() else "-" for c in group.name).strip("-") or "group"
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{safe_slug}-ledger.csv"'},
    )
