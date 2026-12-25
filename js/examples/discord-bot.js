// /rank slash command for Discord (discord.js v14).
// npm i discord.js ugiapi
// DISCORD_TOKEN=... UGIAPI_KEY=... node discord-bot.js
// The /rank command is registered when the bot starts.
import { Client, Events, GatewayIntentBits, SlashCommandBuilder } from 'discord.js';
import { UgiApi, UgiApiError, REGIONS, rankEmbed } from 'ugiapi';

const ugi = new UgiApi({ userAgent: 'my-rank-bot/1.0', cache: true });
const client = new Client({ intents: [GatewayIntentBits.Guilds] });

const command = new SlashCommandBuilder()
  .setName('rank')
  .setDescription("Show a player's Valorant rank")
  .addStringOption((o) => o.setName('player').setDescription('Riot ID, for example Name#Tag').setRequired(true))
  .addStringOption((o) => o.setName('region').setDescription('Default: found for you').addChoices(...REGIONS.map((r) => ({ name: r, value: r }))));

client.once(Events.ClientReady, async () => {
  await client.application.commands.create(command);
  console.log(`Logged in as ${client.user.tag}`);
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand() || interaction.commandName !== 'rank') return;
  await interaction.deferReply();
  try {
    const player = interaction.options.getString('player', true);
    const region = interaction.options.getString('region') ?? undefined;
    const rank = await ugi.rank(player, { region });
    const history = await ugi.history(player, { region, size: 5 });
    const embed = rankEmbed(rank, { history }); // a plain Discord embed object, change it as you like
    await interaction.editReply({ embeds: [embed] });
  } catch (e) {
    if (e instanceof TypeError) return interaction.editReply('Write the player as Name#Tag.');
    if (e instanceof UgiApiError && e.code === 'player_not_found') return interaction.editReply('Player not found.');
    if (e instanceof UgiApiError && e.code === 'region_not_found') return interaction.editReply('No matches found. Choose the region yourself.');
    if (e instanceof UgiApiError && e.status === 429) return interaction.editReply(`Busy, try again in ${e.retryAfter ?? 60}s.`);
    console.error(e);
    await interaction.editReply('Something went wrong.');
  }
});

client.login(process.env.DISCORD_TOKEN);
