"""Ranks of a whole team, highest first. Shows AsyncUgiApi with many players at once.

pip install ugiapi
UGIAPI_KEY=... python team_ranks.py eu Name#Tag Other#Tag Third#Tag
"""
import asyncio
import os
import sys

from ugiapi import AsyncUgiApi, UgiApiError


async def rank(api, region, riot_id):
    try:
        now = (await api.player(region, riot_id).rank()).data["current_data"]
    except UgiApiError as e:
        return riot_id, -1, 0, "not found" if e.code == "player_not_found" else f"error: {e.code}"
    rr = now["ranking_in_tier"] or 0
    return riot_id, now["currenttier"] or 0, rr, f"{now['currenttierpatched']} {rr} RR"


async def main():
    region, players = (sys.argv[1:2] or ["eu"])[0], sys.argv[2:]
    if not players or not all("#" in p for p in players):
        sys.exit("Usage: python team_ranks.py <region> <Name#Tag> [Name#Tag ...]")
    async with AsyncUgiApi(os.environ.get("UGIAPI_KEY")) as api:
        # Ask for everyone at once: the client sends a few at a time and waits when the minute is used up.
        team = await asyncio.gather(*(rank(api, region, p) for p in players))
    for riot_id, _, _, text in sorted(team, key=lambda p: p[1:3], reverse=True):
        print(f"{riot_id:<24} {text}")


asyncio.run(main())
