"""Player overview: rank, recent competitive games and stats.

pip install ugiapi
UGIAPI_KEY=... python player_stats.py Name#Tag [region]
"""
import sys

from ugiapi import UgiApi, UgiApiError

if len(sys.argv) < 2:
    sys.exit("Usage: python player_stats.py <Name#Tag> [region]")
player = sys.argv[1]
ugi = UgiApi(region=sys.argv[2] if len(sys.argv) > 2 else "auto")

try:
    rank = ugi.rank(player)
except UgiApiError as e:
    sys.exit("Player not found." if e.code == "player_not_found" else str(e))
print(f"{rank.name}#{rank.tag}  {rank.tier} {rank.rr or 0} RR  (peak {rank.peak or '-'})")

for m in ugi.matches(player, size=5, mode="competitive"):
    result = "D" if m.won is None else "W" if m.won else "L"
    print(f"  {result}  {m.score or '-':<6} {m.map or '?':<8} {m.agent or '?':<9} {m.kills}/{m.deaths}/{m.assists}  HS {m.headshot_pct}%  ADR {m.adr}")

stats = ugi.stats(player, mode="competitive")
print(f"Stored competitive games: {stats.matches}  WR {stats.win_rate}%  K/D {stats.kd}  HS {stats.headshot_pct}%  ADR {stats.adr}")
