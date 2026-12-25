"""Ranks of a whole team, highest first. Shows AsyncUgiApi with many players at once.

pip install ugiapi
UGIAPI_KEY=... python team_ranks.py Name#Tag Other#Tag Third#Tag
"""
import asyncio
import sys

from ugiapi import AsyncUgiApi, UgiApiError


async def rank(ugi, player):
    try:
        r = await ugi.rank(player)
    except UgiApiError as e:
        return player, -1, 0, "not found" if e.code == "player_not_found" else f"error: {e.code}"
    return player, r.tier_id, r.rr or 0, f"{r.tier} {r.rr or 0} RR"


async def main():
    players = sys.argv[1:]
    if not players:
        sys.exit("Usage: python team_ranks.py <Name#Tag> [Name#Tag ...]")
    async with AsyncUgiApi() as ugi:
        # Ask for everyone at once: the client sends a few at a time and waits when the minute is used up.
        team = await asyncio.gather(*(rank(ugi, p) for p in players))
    for player, _, _, text in sorted(team, key=lambda p: p[1:3], reverse=True):
        print(f"{player:<24} {text}")


asyncio.run(main())
