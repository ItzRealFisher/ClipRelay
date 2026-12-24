import { Client, GatewayIntentBits, Events, SlashCommandBuilder, MessageFlags } from 'discord.js';
import { findMedalLinks, parseMedal, isAlias } from '../shared/medal.js';

import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

// Empty hosting-panel variables must not override populated .env values.
let fileEnv = {};
try {
  fileEnv = parseEnv(readFileSync(new URL('../.env', import.meta.url), 'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
for (const [key, value] of Object.entries(fileEnv)) {
  if (!process.env[key]?.trim()) process.env[key] = value;
}
const DISCORD_TOKEN = process.env.DISCORD_TOKEN?.trim() || process.env.BOT_TOKEN?.trim();
const { DISCORD_GUILD_ID, CLIP_CHANNEL_ID, API_KEY, WORKER_URL } = process.env;
for (const [key, value] of Object.entries({DISCORD_TOKEN, DISCORD_GUILD_ID, CLIP_CHANNEL_ID, API_KEY, WORKER_URL})) {
  if (!value) throw new Error('Missing environment variable: ' + key);
}
const endpoint = new URL(WORKER_URL);
if (endpoint.protocol !== 'https:' && !['localhost','127.0.0.1'].includes(endpoint.hostname)) throw new Error('WORKER_URL must use HTTPS');
const roles = (process.env.ALLOWED_ROLE_IDS || '').split(',').map(s => s.trim()).filter(Boolean);
const safe = {parse:[], repliedUser:false};
const client = new Client({intents:[GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent], allowedMentions:safe});
const commands = [
  new SlashCommandBuilder().setName('shorten').setDescription('Shorten a Medal clip URL')
    .addStringOption(o => o.setName('url').setDescription('Medal clip URL').setRequired(true))
    .addStringOption(o => o.setName('alias').setDescription('Optional custom short code').setMaxLength(32)),
  new SlashCommandBuilder().setName('stats').setDescription('View redirect counts')
    .addStringOption(o => o.setName('code').setDescription('Code or full ClipRelay link').setRequired(true))
].map(c => c.toJSON());

function allowed(member) {
  if (!member) return false;
  if (!roles.length) return true;
  return roles.some(id => Array.isArray(member.roles) ? member.roles.includes(id) : member.roles.cache.has(id));
}
async function api(path, body) {
  let res;
  try {
    res = await fetch(new URL(path, endpoint), {
      method:body ? 'POST' : 'GET',
      headers:{Authorization:'Bearer ' + API_KEY, 'Content-Type':'application/json'},
      body:body ? JSON.stringify(body) : undefined,
      signal:AbortSignal.timeout(10000)
    });
  } catch { throw new Error('ClipRelay is unavailable. Try again shortly.'); }
  if ([401, 403, 500, 502, 503, 504].includes(res.status)) throw new Error('ClipRelay is unavailable. Check the service configuration.');
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error(data?.error || 'ClipRelay request failed.');
  return data;
}
async function shorten(url, alias) {
  if (!parseMedal(url)) throw new Error('Please provide a valid Medal clip URL.');
  if (alias && !isAlias(alias)) throw new Error('Invalid alias. Use 3–32 letters, numbers, dashes or underscores.');
  const data = await api('/api/shorten', {url, alias:alias || undefined});
  return data.url;
}
const lastMessage = new Map();
function cooldown(id) {
  const now = Date.now();
  if ((lastMessage.get(id) || 0) > now - 3000) return false;
  lastMessage.set(id, now);
  return true;
}
setInterval(() => {
  for (const [id, time] of lastMessage) if (Date.now()-time > 60000) lastMessage.delete(id);
}, 60000).unref();

client.once(Events.ClientReady, async c => {
  try {
    const guild = await c.guilds.fetch(DISCORD_GUILD_ID);
    await guild.commands.set(commands);
    console.log('ClipRelay ready as ' + c.user.tag);
  } catch (e) { console.error('Could not register guild commands:', e.message); }
});
client.on(Events.MessageCreate, async message => {
  if (message.author.bot || message.guildId !== DISCORD_GUILD_ID || message.channelId !== CLIP_CHANNEL_ID || !allowed(message.member)) return;
  const links = findMedalLinks(message.content);
  if (!links.length || !cooldown(message.author.id)) return;
  const replies = [];
  for (const link of links.slice(0, 5)) {
    try { replies.push(await shorten(link)); } catch (e) { replies.push('⚠️ ' + e.message); }
  }
  if (links.length > 5) replies.push('Only the first five clips were processed.');
  try { await message.reply({content:replies.join('\n').slice(0,2000), allowedMentions:safe}); }
  catch (e) { console.error('Could not reply:', e.message); }
});
client.on(Events.InteractionCreate, async interaction => {
  if (!interaction.isChatInputCommand() || !['shorten','stats'].includes(interaction.commandName)) return;
  if (interaction.guildId !== DISCORD_GUILD_ID || !allowed(interaction.member)) {
    await interaction.reply({content:'You are not authorised to use ClipRelay here.', flags:MessageFlags.Ephemeral}).catch(console.error);
    return;
  }
  try {
    await interaction.deferReply(interaction.commandName === 'stats' ? {flags:MessageFlags.Ephemeral} : {});
    if (interaction.commandName === 'shorten') {
      const link = await shorten(interaction.options.getString('url',true), interaction.options.getString('alias'));
      await interaction.editReply(link);
    } else {
      let code = interaction.options.getString('code', true).trim();
      if (code.startsWith('https://')) {
        const url = new URL(code);
        if (url.origin !== endpoint.origin) throw new Error('Not a ClipRelay URL.');
        code = url.pathname.replace(/^\//,'').replace(/\/$/,'');
      }
      if (!isAlias(code)) throw new Error('Invalid short code.');
      const data = await api('/api/stats/' + code);
      await interaction.editReply(data.url + '\nRedirect requests: **' + data.clicks + '**');
    }
  } catch (e) {
    const content = '⚠️ ' + e.message;
    if (interaction.deferred || interaction.replied) await interaction.editReply(content).catch(console.error);
    else await interaction.reply({content, flags:MessageFlags.Ephemeral}).catch(console.error);
  }
});
client.on(Events.Error, e => console.error('Discord client error:', e.message));
for (const signal of ['SIGTERM','SIGINT']) process.once(signal, () => { client.destroy(); process.exit(0); });
await client.login(DISCORD_TOKEN);
