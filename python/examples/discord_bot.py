"""/rank slash command for Discord (discord.py 2.x).

pip install discord.py ugiapi
DISCORD_TOKEN=... UGIAPI_KEY=... python discord_bot.py
"""
import os

import discord
from discord import app_commands

from ugiapi import AsyncUgiApi, UgiApiError, rank_embed

ugi = AsyncUgiApi(user_agent="my-rank-bot/1.0", cache=True)
client = discord.Client(intents=discord.Intents.default())
tree = app_commands.CommandTree(client)


@tree.command(name="rank", description="Show a player's Valorant rank")
@app_commands.describe(player="Riot ID, for example Name#Tag", region="eu, na, ap, kr, br or latam. Empty: found for you")
async def rank(interaction: discord.Interaction, player: str, region: str = "auto"):
    await interaction.response.defer()
    try:
        card = rank_embed(await ugi.rank(player, region), await ugi.history(player, region, size=5))
    except ValueError as e:  # not a Riot ID, or an unknown region
        return await interaction.followup.send(str(e))
    except UgiApiError as e:
        msg = "Player not found." if e.code == "player_not_found" else f"Error: {e.code}"
        return await interaction.followup.send(msg)
    await interaction.followup.send(embed=discord.Embed.from_dict(card))


@client.event
async def on_ready():
    await tree.sync()
    print(f"Logged in as {client.user}")


client.run(os.environ["DISCORD_TOKEN"])
