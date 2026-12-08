"""Unit and end-to-end API tests for BhawanSplit."""

from pathlib import Path
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app import main as main_module
from app.config import DEFAULT_DEV_SECRET, Settings
from app.database import Base, get_db
from app.main import app
from app.ratelimit import reset_rate_limits
from app.settle import compute_splits_paise, simplify_debts


def test_equal_split_distributes_remainder_paise() -> None:
    splits = compute_splits_paise(
        amount_paise=10000,
        split_type="equal",
        participants=[(1, None, None), (2, None, None), (3, None, None)],
        valid_member_ids={1, 2, 3},
    )
    amounts = [s.amount_paise for s in splits]
    assert sum(amounts) == 10000
    assert amounts == [3334, 3333, 3333]


def test_percentage_split_hamilton_rounding_sums_exact() -> None:
    splits = compute_splits_paise(
        amount_paise=10001,
        split_type="percentage",
        participants=[(1, None, 3333), (2, None, 3333), (3, None, 3334)],
        valid_member_ids={1, 2, 3},
    )
    assert sum(s.amount_paise for s in splits) == 10001


def test_exact_split_rejects_mismatch() -> None:
    with pytest.raises(ValueError, match="Exact shares must equal"):
        compute_splits_paise(
            amount_paise=5000,
            split_type="exact",
            participants=[(1, 2500, None), (2, 2400, None)],
            valid_member_ids={1, 2},
        )


def test_greedy_debt_simplification() -> None:
    transfers = simplify_debts({1: -40000, 2: -10000, 3: 30000, 4: 20000})
    assert len(transfers) <= 3
    net_after = {1: -40000, 2: -10000, 3: 30000, 4: 20000}
    for frm, to, amt in transfers:
        assert amt > 0
        net_after[frm] += amt
        net_after[to] -= amt
    assert all(v == 0 for v in net_after.values())


def test_production_startup_rejects_default_secret(monkeypatch: pytest.MonkeyPatch) -> None:
    prod_settings = Settings(environment="production", jwt_secret=DEFAULT_DEV_SECRET)
    monkeypatch.setattr(main_module, "settings", prod_settings)
    with pytest.raises(RuntimeError, match="JWT_SECRET"):
        main_module._validate_startup_config()


@pytest.fixture()
def client(tmp_path: Path):
    reset_rate_limits()
    db_file = tmp_path / "test_bhawansplit.db"
    test_engine = create_engine(
        f"sqlite:///{db_file}", connect_args={"check_same_thread": False}
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)
    Base.metadata.create_all(bind=test_engine)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()
    test_engine.dispose()
    reset_rate_limits()


def _signup(client: TestClient, name: str, email: str) -> dict:
    resp = client.post(
        "/api/auth/signup",
        json={
            "name": name,
            "email": email,
            "password": "password123",
            "bhawan": "Rajendra Bhawan",
            "room_no": "A-101",
            "upi_id": f"{name.lower()}@okicici",
        },
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def test_email_verification_and_password_reset_and_rate_limit(client: TestClient) -> None:
    u = _signup(client, "Riya", "riya@iitr.ac.in")
    hdr = {"Authorization": f"Bearer {u['access_token']}"}
    assert u["user"]["email_verified"] is False
    assert u["dev_verification_code"] is not None

    # Verify email with dev code
    v_resp = client.post(
        "/api/auth/verify-email",
        headers=hdr,
        json={"code": u["dev_verification_code"]},
    )
    assert v_resp.status_code == 200
    assert v_resp.json()["email_verified"] is True

    # Forgot & reset password
    fp = client.post("/api/auth/forgot-password", json={"email": "riya@iitr.ac.in"})
    assert fp.status_code == 200
    reset_code = fp.json()["dev_code"]
    assert reset_code is not None

    rp = client.post(
        "/api/auth/reset-password",
        json={
            "email": "riya@iitr.ac.in",
            "code": reset_code,
            "new_password": "newpassword456",
        },
    )
    assert rp.status_code == 200

    # Login with new password succeeds
    login_ok = client.post(
        "/api/auth/login",
        json={"email": "riya@iitr.ac.in", "password": "newpassword456"},
    )
    assert login_ok.status_code == 200

    # Exceed login rate limit -> 429
    statuses = []
    for _ in range(13):
        r = client.post(
            "/api/auth/login",
            json={"email": "riya@iitr.ac.in", "password": "wrong"},
        )
        statuses.append(r.status_code)
    assert 429 in statuses


def test_full_hostel_expense_settle_activity_overall_and_leave(client: TestClient) -> None:
    u1 = _signup(client, "Ananya", "ananya@iitr.ac.in")
    u2 = _signup(client, "Vikram", "vikram@iitr.ac.in")
    u3 = _signup(client, "Meera", "meera@iitr.ac.in")

    h1 = {"Authorization": f"Bearer {u1['access_token']}"}
    h2 = {"Authorization": f"Bearer {u2['access_token']}"}
    h3 = {"Authorization": f"Bearer {u3['access_token']}"}

    grp_resp = client.post(
        "/api/groups",
        headers=h1,
        json={
            "name": "Canteen & Chai",
            "category": "mess",
            "description": "Evening samosas",
            "member_emails": ["vikram@iitr.ac.in"],
        },
    )
    assert grp_resp.status_code == 201
    grp = grp_resp.json()

    join_resp = client.post(
        "/api/groups/join",
        headers=h3,
        json={"invite_code": grp["invite_code"]},
    )
    assert join_resp.status_code == 200
    assert len(join_resp.json()["members"]) == 3

    uid1, uid2, uid3 = u1["user"]["id"], u2["user"]["id"], u3["user"]["id"]

    e1 = client.post(
        f"/api/groups/{grp['id']}/expenses",
        headers=h1,
        json={
            "title": "Maggi & Chai",
            "amount_paise": 30000,
            "paid_by_id": uid1,
            "split_type": "equal",
            "participants": [{"user_id": uid1}, {"user_id": uid2}, {"user_id": uid3}],
        },
    )
    assert e1.status_code == 201

    e2 = client.post(
        f"/api/groups/{grp['id']}/expenses",
        headers=h2,
        json={
            "title": "Pizza Party",
            "amount_paise": 40000,
            "paid_by_id": uid2,
            "split_type": "percentage",
            "participants": [
                {"user_id": uid1, "percentage_bps": 2500},
                {"user_id": uid2, "percentage_bps": 2500},
                {"user_id": uid3, "percentage_bps": 5000},
            ],
        },
    )
    assert e2.status_code == 201

    e1_id = e1.json()["id"]
    edit_resp = client.put(
        f"/api/expenses/{e1_id}",
        headers=h2,
        json={
            "title": "Maggi, Chai & Samosas",
            "amount_paise": 45000,
            "paid_by_id": uid1,
            "split_type": "equal",
            "participants": [{"user_id": uid1}, {"user_id": uid2}, {"user_id": uid3}],
        },
    )
    assert edit_resp.status_code == 200
    assert edit_resp.json()["updated_by_name"] == "Vikram"

    # Overall balances across groups
    overall = client.get("/api/balances/overall", headers=h1).json()
    assert overall["group_count"] == 1
    assert overall["net_overall_paise"] > 0

    # Leaving before settling is blocked
    leave_blocked = client.post(f"/api/groups/{grp['id']}/leave", headers=h3)
    assert leave_blocked.status_code == 400

    # Settle all suggested transfers
    bal_data = client.get(f"/api/groups/{grp['id']}/balances", headers=h1).json()
    assert sum(b["net_balance_paise"] for b in bal_data["balances"]) == 0
    for tr in bal_data["transfers"]:
        settle_resp = client.post(
            f"/api/groups/{grp['id']}/settle",
            headers=h1,
            json={
                "from_user_id": tr["from_user"]["id"],
                "to_user_id": tr["to_user"]["id"],
                "amount_paise": tr["amount_paise"],
            },
        )
        assert settle_resp.status_code == 201

    after_bal = client.get(f"/api/groups/{grp['id']}/balances", headers=h1).json()
    assert after_bal["transfers"] == []
    assert all(b["net_balance_paise"] == 0 for b in after_bal["balances"])

    # Now Meera can leave, and Ananya can remove Vikram and delete the settled group
    leave_ok = client.post(f"/api/groups/{grp['id']}/leave", headers=h3)
    assert leave_ok.status_code == 204

    act_resp = client.get(f"/api/groups/{grp['id']}/activity", headers=h1)
    assert act_resp.status_code == 200
    assert any(a["action"] == "member_left" for a in act_resp.json())

    rem_resp = client.delete(f"/api/groups/{grp['id']}/members/{uid2}", headers=h1)
    assert rem_resp.status_code == 200
    assert len(rem_resp.json()["members"]) == 1

    csv_resp = client.get(f"/api/groups/{grp['id']}/export.csv", headers=h1)
    assert csv_resp.status_code == 200
    assert "Maggi, Chai & Samosas" in csv_resp.text

    del_grp = client.delete(f"/api/groups/{grp['id']}", headers=h1)
    assert del_grp.status_code == 204
