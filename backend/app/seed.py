"""Seed realistic IIT-Roorkee hostel demo accounts, groups, and expenses on first run."""

from datetime import date, timedelta
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import hash_password
from app.models import ActivityLog, Expense, Group, GroupMember, Split, User
from app.settle import compute_splits_paise


def seed_demo_data(db: Session) -> None:
    """Populate demo IIT-R roommates and groups if the database has no users yet."""
    existing_user = db.scalar(select(User.id).limit(1))
    if existing_user is not None:
        return

    demo_pw = hash_password("hostel123")
    aarav = User(
        name="Aarav Sharma",
        email="aarav@iitr.ac.in",
        email_verified=True,
        bhawan="Rajendra Bhawan",
        room_no="A-204",
        upi_id="aarav.iitr@okicici",
        password_hash=demo_pw,
    )
    diya = User(
        name="Diya Verma",
        email="diya@iitr.ac.in",
        email_verified=True,
        bhawan="Sarojini Bhawan",
        room_no="B-112",
        upi_id="diya.verma@okaxis",
        password_hash=demo_pw,
    )
    kabir = User(
        name="Kabir Mehta",
        email="kabir@iitr.ac.in",
        email_verified=True,
        bhawan="Cautley Bhawan",
        room_no="C-308",
        upi_id="kabir.m@ybl",
        password_hash=demo_pw,
    )
    rohan = User(
        name="Rohan Gupta",
        email="rohan@iitr.ac.in",
        email_verified=True,
        bhawan="Radhakrishnan Bhawan",
        room_no="D-105",
        upi_id="rohan.g@oksbi",
        password_hash=demo_pw,
    )
    db.add_all([aarav, diya, kabir, rohan])
    db.flush()

    today = date.today()

    g_room = Group(
        name="A-204 & Wingmates",
        category="room",
        description="Wi-Fi, late-night tapri, room cooler, and daily supplies",
        invite_code="RJB204",
        created_by=aarav.id,
    )
    g_trip = Group(
        name="Rishikesh Rafting Trip",
        category="trip",
        description="Weekend Tempo Traveller, rafting, and Ganga cafe bills",
        invite_code="RSHK26",
        created_by=diya.id,
    )
    g_mess = Group(
        name="Nescafe & Mess Table",
        category="mess",
        description="Evening coffee, Maggie runs, and birthday cake splits",
        invite_code="MESS09",
        created_by=kabir.id,
    )
    db.add_all([g_room, g_trip, g_mess])
    db.flush()

    all_four = [aarav, diya, kabir, rohan]
    for grp, members, creator in [
        (g_room, all_four, aarav),
        (g_trip, all_four, diya),
        (g_mess, [aarav, kabir, rohan], kabir),
    ]:
        for member in members:
            db.add(GroupMember(group_id=grp.id, user_id=member.id))
        db.add(
            ActivityLog(
                group_id=grp.id,
                actor_id=creator.id,
                actor_name=creator.name,
                action="group_created",
                summary=f'Created group "{grp.name}"',
            )
        )
    db.flush()

    def add_expense(
        grp: Group,
        paid_by: User,
        title: str,
        amount_paise: int,
        split_type: str,
        participants: list[tuple[int, int | None, int | None]],
        days_ago: int,
        note: str = "",
    ) -> None:
        valid_ids = {u.id for u in all_four}
        computed = compute_splits_paise(amount_paise, split_type, participants, valid_ids)
        exp = Expense(
            group_id=grp.id,
            paid_by_id=paid_by.id,
            title=title,
            amount_paise=amount_paise,
            split_type=split_type,
            is_settlement=False,
            note=note,
            expense_date=today - timedelta(days=days_ago),
        )
        db.add(exp)
        db.flush()
        for cs in computed:
            db.add(
                Split(
                    expense_id=exp.id,
                    user_id=cs.user_id,
                    amount_paise=cs.amount_paise,
                    percentage_bps=cs.percentage_bps,
                )
            )
        db.add(
            ActivityLog(
                group_id=grp.id,
                actor_id=paid_by.id,
                actor_name=paid_by.name,
                action="expense_created",
                summary=f'Added "{title}" (₹{amount_paise / 100:.2f}, {split_type})',
            )
        )

    add_expense(
        g_room,
        aarav,
        "Room Wi-Fi Router & Recharge",
        119900,
        "equal",
        [(u.id, None, None) for u in all_four],
        6,
        "JioFiber 3-month recharge",
    )
    add_expense(
        g_room,
        diya,
        "Late-night Tapri Maggi & Chai",
        46000,
        "exact",
        [
            (aarav.id, 14000, None),
            (diya.id, 11000, None),
            (kabir.id, 12000, None),
            (rohan.id, 9000, None),
        ],
        4,
        "2x cheese maggi, 4x ginger tea, bun maska",
    )
    add_expense(
        g_room,
        kabir,
        "Desert Cooler Pump + Pads",
        85000,
        "percentage",
        [
            (aarav.id, None, 3500),
            (rohan.id, None, 3500),
            (kabir.id, None, 3000),
        ],
        2,
        "Installed in A-204 & C-308",
    )
    add_expense(
        g_room,
        rohan,
        "20L Bisleri Jars + Dispenser",
        32000,
        "equal",
        [(u.id, None, None) for u in all_four],
        1,
    )

    add_expense(
        g_trip,
        diya,
        "Tempo Traveller Booking",
        480000,
        "equal",
        [(u.id, None, None) for u in all_four],
        10,
        "Roorkee -> Shivpuri round trip",
    )
    add_expense(
        g_trip,
        aarav,
        "16km River Rafting Passes",
        360000,
        "equal",
        [(u.id, None, None) for u in all_four],
        9,
    )
    add_expense(
        g_trip,
        kabir,
        "Little Buddha Cafe Dinner",
        184000,
        "exact",
        [
            (aarav.id, 52000, None),
            (diya.id, 41000, None),
            (kabir.id, 49000, None),
            (rohan.id, 42000, None),
        ],
        9,
    )

    add_expense(
        g_mess,
        kabir,
        "Nescafe Cold Coffee Round",
        27000,
        "equal",
        [(aarav.id, None, None), (kabir.id, None, None), (rohan.id, None, None)],
        3,
    )
    add_expense(
        g_mess,
        aarav,
        "Amul Butter & Bread (Mess)",
        21500,
        "equal",
        [(aarav.id, None, None), (kabir.id, None, None), (rohan.id, None, None)],
        1,
    )

    db.commit()
