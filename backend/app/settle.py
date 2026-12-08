"""Pure integer-paise split computation and greedy debt-simplification algorithm."""

from collections import defaultdict
from dataclasses import dataclass
import heapq


@dataclass(frozen=True)
class ComputedSplit:
    user_id: int
    amount_paise: int
    percentage_bps: int | None = None


def compute_splits_paise(
    amount_paise: int,
    split_type: str,
    participants: list[tuple[int, int | None, int | None]],
    valid_member_ids: set[int],
) -> list[ComputedSplit]:
    """
    Compute exact integer-paise shares for an expense.

    `participants` is a list of `(user_id, amount_paise, percentage_bps)`.
    Always guarantees `sum(s.amount_paise for s in result) == amount_paise`.
    """
    if amount_paise <= 0:
        raise ValueError("Expense amount must be greater than ₹0.00.")
    if not participants:
        raise ValueError("Select at least one participant to split with.")

    seen: set[int] = set()
    for uid, _, _ in participants:
        if uid in seen:
            raise ValueError("Duplicate participant in split.")
        if uid not in valid_member_ids:
            raise ValueError(f"User {uid} is not a member of this group.")
        seen.add(uid)

    if split_type == "equal":
        sorted_ids = sorted(uid for uid, _, _ in participants)
        count = len(sorted_ids)
        base, remainder = divmod(amount_paise, count)
        return [
            ComputedSplit(
                user_id=uid,
                amount_paise=base + (1 if idx < remainder else 0),
                percentage_bps=None,
            )
            for idx, uid in enumerate(sorted_ids)
        ]

    if split_type == "exact":
        result: list[ComputedSplit] = []
        total = 0
        for uid, share, _ in participants:
            if share is None or share < 0:
                raise ValueError("Every participant needs a non-negative exact amount.")
            total += share
            result.append(ComputedSplit(user_id=uid, amount_paise=share, percentage_bps=None))
        if total != amount_paise:
            diff = amount_paise - total
            raise ValueError(
                f"Exact shares must equal total amount (off by ₹{abs(diff) / 100:.2f})."
            )
        return sorted(result, key=lambda item: item.user_id)

    if split_type == "percentage":
        total_bps = 0
        rows: list[tuple[int, int, int, int]] = []  # (user_id, bps, floor_paise, rem)
        for uid, _, bps in participants:
            if bps is None or bps < 0 or bps > 10000:
                raise ValueError("Every percentage must be between 0% and 100%.")
            total_bps += bps
            numerator = amount_paise * bps
            floor_paise, rem = divmod(numerator, 10000)
            rows.append((uid, bps, floor_paise, rem))

        if total_bps != 10000:
            raise ValueError(
                f"Percentages must add up to 100.00% (currently {total_bps / 100:.2f}%)."
            )

        deficit = amount_paise - sum(row[2] for row in rows)
        # Largest-remainder (Hamilton) method so paise always sum to exact total
        ranked_indices = sorted(
            range(len(rows)),
            key=lambda idx: (-rows[idx][3], rows[idx][0]),
        )
        bonus_set = set(ranked_indices[:deficit])
        computed = [
            ComputedSplit(
                user_id=uid,
                amount_paise=floor_paise + (1 if idx in bonus_set else 0),
                percentage_bps=bps,
            )
            for idx, (uid, bps, floor_paise, _) in enumerate(rows)
        ]
        return sorted(computed, key=lambda item: item.user_id)

    raise ValueError(f"Unsupported split type: {split_type}")


def simplify_debts(net_balances: dict[int, int]) -> list[tuple[int, int, int]]:
    """
    Greedy debt-simplification using max/min heaps.

    Given `{user_id: net_balance_paise}` where `sum == 0`:
    - Positive balance = owed money (creditor)
    - Negative balance = owes money (debtor)
    Returns `[(from_user_id, to_user_id, amount_paise), ...]`.
    """
    creditors: list[tuple[int, int]] = []  # (-amount, user_id)
    debtors: list[tuple[int, int]] = []    # (negative_amount, user_id)

    for uid, balance in net_balances.items():
        if balance > 0:
            heapq.heappush(creditors, (-balance, uid))
        elif balance < 0:
            heapq.heappush(debtors, (balance, uid))

    transfers: list[tuple[int, int, int]] = []
    while creditors and debtors:
        neg_credit, creditor_id = heapq.heappop(creditors)
        neg_debt, debtor_id = heapq.heappop(debtors)

        credit = -neg_credit
        debt = -neg_debt
        amount = min(credit, debt)

        if amount > 0:
            transfers.append((debtor_id, creditor_id, amount))

        remaining_credit = credit - amount
        remaining_debt = debt - amount

        if remaining_credit > 0:
            heapq.heappush(creditors, (-remaining_credit, creditor_id))
        if remaining_debt > 0:
            heapq.heappush(debtors, (-remaining_debt, debtor_id))

    return transfers


def count_raw_bilateral_debts(
    expenses_with_splits: list[tuple[int, list[tuple[int, int]]]],
) -> int:
    """
    Count how many pairwise debts exist before multi-party simplification.

    `expenses_with_splits`: list of `(paid_by_id, [(split_user_id, amount_paise), ...])`.
    Each unordered pair `{a, b}` nets its direct edges; non-zero edges are counted.
    """
    pairwise: dict[tuple[int, int], int] = defaultdict(int)
    for paid_by_id, splits in expenses_with_splits:
        for uid, share in splits:
            if uid == paid_by_id or share <= 0:
                continue
            low, high = (uid, paid_by_id) if uid < paid_by_id else (paid_by_id, uid)
            # Positive means `low` owes `high`
            if uid == low:
                pairwise[(low, high)] += share
            else:
                pairwise[(low, high)] -= share

    return sum(1 for val in pairwise.values() if val != 0)
