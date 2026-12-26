"""Read the engine's fills in sequence order. Use the team's average-cost model."""
import json
import sys
from collections import defaultdict
from datetime import datetime, timezone, timedelta

from positions import Trade, reconstruct_positions, settle_positions
from scoring import score_closed_lots
from reputation import calculate_reputation


def utc(ms):
    return datetime.fromtimestamp(ms / 1000, timezone.utc)


def competition_periods(deadlines):
    keys, ends = {}, {}
    for market, stamp in deadlines.items():
        monday = stamp.date() - timedelta(days=stamp.weekday())
        term = "Spring" if stamp.month <= 5 else "Summer" if stamp.month <= 7 else "Fall"
        keys[market] = (f"Week {monday}", stamp.strftime("Month %Y-%m"), f"{term} {stamp.year}")
        for key in keys[market]:
            ends[key] = max(ends.get(key, stamp), stamp)
    return keys, ends


def competitions(lots, periods, peers):
    keys, ends = periods
    groups = defaultdict(list)
    for lot in lots:
        for key in keys.get(lot["market_id"], ()):
            groups[key].append(lot)
    results = {}
    for key, group in groups.items():
        count = len({lot["market_id"] for lot in group})
        if count < 15:
            continue
        # A completed period's score stays fixed when later periods are replayed.
        values = calculate_reputation(group, ends[key])
        opponents = set().union(*(peers[lot["market_id"]] for lot in group))
        results[key] = dict(score=values["score"], win_rate=values["win_rate"],
                            resolved_markets=count, opponents=len(opponents))
    return results


def scores(data):
    trades = [
        Trade(str(f["u"]), str(f["m"]), "YES" if f["yes"] else "NO",
              "BUY" if f["buy"] else "SELL", f["price"], f["q"], utc(f["time"]))
        for f in data["fills"] if f["u"] > 2
    ]
    closed, opened = reconstruct_positions(trades)
    resolved = set()
    for event in data["settlements"]:
        resolved.add(str(event["m"]))
        result = {str(event["m"]): "YES" if event["yes"] else "NO"}
        paid, opened = settle_positions(opened, result, utc(event["time"]))
        closed.extend(paid)
    by_user = defaultdict(list)
    for lot in score_closed_lots(closed):
        by_user[lot["user_id"]].append(lot)
    at = max([utc(data["time"])] + [lot["closed_at"] for lot in closed])
    results = {}
    deadlines = {str(e["m"]): utc(e["time"]) for e in data["settlements"]}
    periods = competition_periods(deadlines)
    peers = defaultdict(lambda: defaultdict(set))
    pairs = {}
    for f in data["fills"]:
        market = str(f["m"])
        if market not in resolved:
            continue
        key = (market, f["n"])
        user = str(f["u"])
        other = pairs.pop(key, None)
        if other is None:
            pairs[key] = user
        elif user != other:
            peers[user][market].add(other)
            peers[other][market].add(user)
    for user, lots in by_user.items():
        # One resolved contract counts once even after partial exits or
        # trading both sides. A profitable early sale can score before expiry.
        traded = {lot["market_id"] for lot in lots}
        by_asset = defaultdict(list)
        for lot in lots:
            asset = data.get("assets", {}).get(lot["market_id"])
            if asset:
                by_asset[asset].append(lot)
        recent = sorted(lots, key=lambda lot: lot["closed_at"], reverse=True)[:8]
        results[user] = {
            "competitions": competitions(lots, periods, peers[user]),
            "opponents": len(set().union(*peers[user].values())),
            **calculate_reputation(lots, at),
            "resolved_markets": len(traded & resolved),
            "by_asset": {
                asset: {
                    **calculate_reputation(group, at),
                    "opponents": len(set().union(*(peers[user][lot["market_id"]] for lot in group))),
                    "resolved_markets": len({lot["market_id"] for lot in group} & resolved),
                }
                for asset, group in by_asset.items()
            },
            "recent": [
                {"m": int(lot["market_id"]), "side": lot["side"],
                 "quantity": lot["quantity"], "reason": lot["close_reason"],
                 "edge": lot["realized_edge_ticks"], "time": lot["closed_at"].isoformat()}
                for lot in recent
            ],
        }
    return results


if __name__ == "__main__":
    print(json.dumps(scores(json.load(sys.stdin)), allow_nan=False))
