"""Most played agents and maps, plus the last RR changes.

pip install ugiapi
UGIAPI_KEY=... python agent_stats.py Name#Tag [region]
"""
import sys

from ugiapi import UgiApi, UgiApiError

if len(sys.argv) < 2:
    sys.exit("Usage: python agent_stats.py <Name#Tag> [region]")
player = sys.argv[1]
ugi = UgiApi(region=sys.argv[2] if len(sys.argv) > 2 else "auto")

try:
    # These totals come from matches ugiAPI has stored, not from the player's whole history.
    stats = ugi.stats(player, mode="competitive")
    history = ugi.history(player, size=10)
except UgiApiError as e:
    sys.exit("Player not found." if e.code == "player_not_found" else str(e))

print(f"{stats.name}#{stats.tag}, {stats.matches} stored competitive games")
if not stats.matches:
    print("Nothing stored yet. Ask for ugi.matches() first.")
for title, rows in (("Agents", stats.agents), ("Maps", stats.maps)):
    print(title)
    for s in rows[:5]:
        print(f"  {s.name or '?':<12} {s.matches:>3} games  WR {s.win_rate}%  K/D {s.kd}  ADR {s.adr}")
print("Last RR changes:", " ".join(f"{h.change:+d}" for h in history if h.change is not None) or "-")
