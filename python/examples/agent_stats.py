"""Most played agents and maps, plus the RR trend, from stored data (no Riot query cost by PUUID).

UGIAPI_KEY=... python agent_stats.py eu Name Tag
"""
import os
import sys

from ugiapi import UgiApi, UgiApiError

if len(sys.argv) < 4:
    sys.exit("Usage: python agent_stats.py <region> <name> <tag>")
region, name, tag = sys.argv[1:4]
api = UgiApi(os.environ.get("UGIAPI_KEY"))


def row(label, s):
    show = lambda v: "-" if v is None else v  # noqa: E731
    print(f"  {label:<12} {s['matches']:>3} games  WR {show(s['win_pct'])}%  K/D {show(s['kd'])}  ADR {show(s['adr'])}")


try:
    # Look the Riot ID up once, then use the PUUID everywhere.
    account = api.get_account(name, tag).data
    puuid = account["puuid"]
    stats = api.get_stats(region, puuid=puuid, mode="competitive").data
    rr = api.get_stored_rank_history(region, puuid=puuid, size=20).data
except UgiApiError as e:
    sys.exit("Player not found." if e.code == "player_not_found" else str(e))

if not stats["summary"]["matches"]:
    sys.exit("No stored competitive matches yet. Call get_matches() for this player first.")

print(f"{account['name']}#{account['tag']}, {stats['summary']['matches']} stored competitive games")
print("Agents")
for s in stats["agents"][:5]:
    row(s["agent"]["name"] or "?", s)
print("Maps")
for s in stats["maps"][:5]:
    row(s["map"]["name"] or "?", s)

trend = " ".join(f"{h['ranked_rating_earned']:+d}" for h in rr["history"])
print(f"Net RR over {rr['summary']['matches']} stored games: {rr['summary']['net_rr']}  (newest first: {trend or '-'})")
