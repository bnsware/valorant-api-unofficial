"""/rank slash command for Discord (discord.py 2.x).

pip install discord.py "git+https://github.com/bnsware/valorant-api-unofficial#subdirectory=python"
DISCORD_TOKEN=... UGIAPI_KEY=... python discord_bot.py
"""
import os

import discord
from discord import app_commands

from ugiapi import AsyncUgiApi, UgiApiError, rank_embed

api = AsyncUgiApi(os.environ["UGIAPI_KEY"], user_agent="my-rank-bot/1.0", cache=True)
client = discord.Client(intents=discord.Intents.default())
tree = app_commands.CommandTree(client)


@tree.command(name="rank", description="Show a player's Valorant rank")
@app_commands.describe(player="Riot ID, for example Name#Tag", region="eu, na, ap, kr, br, latam")
async def rank(interaction: discord.Interaction, player: str, region: str = "eu"):
    await interaction.response.defer()
    try:
        p = api.player(region, player)
        card = rank_embed((await p.rank()).data, history=(await p.rank_history(size=5)).data)
    except ValueError:
        return await interaction.followup.send("Write the player as Name#Tag.")
    except UgiApiError as e:
        msg = "Player not found." if e.code == "player_not_found" else f"Error: {e.code}"
        return await interaction.followup.send(msg)
    await interaction.followup.send(embed=discord.Embed.from_dict(card))


@client.event
async def on_ready():
    await tree.sync()
    print(f"Logged in as {client.user}")


client.run(os.environ["DISCORD_TOKEN"])
