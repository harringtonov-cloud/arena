// Discord-бот игры «Арена» (3 на 3). Команда /arena-setup создаёт всё для игры на сервере.
const http = require('node:http');
const {
  Client, GatewayIntentBits, PermissionFlagsBits, ChannelType,
  SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle,
} = require('discord.js');

const TOKEN = process.env.DISCORD_TOKEN;
const GAME_URL = process.env.GAME_URL || ''; // ссылка на игру на Render
const ROLE_NAME = 'Арена-игрок';
const CATEGORY = '⚔️ АРЕНА';

if (!TOKEN) { console.error('Нет DISCORD_TOKEN'); process.exit(1); }

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

const commands = [
  new SlashCommandBuilder()
    .setName('arena-setup')
    .setDescription('Создать каналы и роль для игры Арена')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
  new SlashCommandBuilder()
    .setName('arena-lfg')
    .setDescription('Позвать игроков на матч 3 на 3')
    .addStringOption(o => o.setName('текст').setDescription('Например: нужны 2 игрока').setRequired(false)),
].map(c => c.toJSON());

async function registerCommands(guild) {
  try { await guild.commands.set(commands); } catch (e) { console.error('commands', guild.id, e.message); }
}

async function ensureChannel(guild, name, type, parentId, overwrites, extra = {}) {
  const existing = guild.channels.cache.find(c => c.name === name && c.type === type && (parentId ? c.parentId === parentId : true));
  if (existing) return existing;
  return guild.channels.create({ name, type, parent: parentId, permissionOverwrites: overwrites, ...extra });
}

async function postOnce(channel, payload) {
  const msgs = await channel.messages.fetch({ limit: 20 }).catch(() => null);
  if (msgs && msgs.some(m => m.author.id === client.user.id)) return false;
  await channel.send(payload);
  return true;
}

async function setupGuild(guild) {
  await guild.channels.fetch();
  await guild.roles.fetch();
  const me = client.user.id;
  const everyone = guild.roles.everyone.id;

  const role = guild.roles.cache.find(r => r.name === ROLE_NAME)
    || await guild.roles.create({ name: ROLE_NAME, color: 0xe67e22, mentionable: true, reason: 'Арена: настройка' });

  const botAllow = { id: me, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ManageChannels] };
  const readOnly = [
    { id: everyone, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory], deny: [PermissionFlagsBits.SendMessages] },
    botAllow,
  ];

  const category = await ensureChannel(guild, CATEGORY, ChannelType.GuildCategory, null, []);

  const rules = await ensureChannel(guild, '📜｜правила', ChannelType.GuildText, category.id, readOnly);
  const news = await ensureChannel(guild, '📢｜новости', ChannelType.GuildText, category.id, readOnly);
  const lfg = await ensureChannel(guild, '🔎｜поиск-игры', ChannelType.GuildText, category.id, []);
  const chat = await ensureChannel(guild, '💬｜общий-чат', ChannelType.GuildText, category.id, []);
  const results = await ensureChannel(guild, '🏆｜результаты', ChannelType.GuildText, category.id, []);
  await ensureChannel(guild, '🔊｜Лобби', ChannelType.GuildVoice, category.id, []);
  await ensureChannel(guild, '🔵｜Команда 1', ChannelType.GuildVoice, category.id, [], { userLimit: 3 });
  await ensureChannel(guild, '🔴｜Команда 2', ChannelType.GuildVoice, category.id, [], { userLimit: 3 });

  // Правила + кнопки
  const rulesEmbed = new EmbedBuilder()
    .setColor(0xe67e22)
    .setTitle('⚔️ Арена — 3 на 3')
    .setDescription([
      '**Правила сервера**',
      '1. Уважай игроков, без оскорблений и спама.',
      '2. Матчи 3 на 3: собирай команду в «🔎｜поиск-игры».',
      '3. Результаты матчей пиши в «🏆｜результаты».',
      '4. Читай новости игры в «📢｜новости».',
      '',
      'Нажми «Получить роль», чтобы тебя звали на матчи.',
    ].join('\n'));
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('arena_role').setLabel('Получить / снять роль').setStyle(ButtonStyle.Success),
    ...(GAME_URL ? [new ButtonBuilder().setLabel('Играть').setStyle(ButtonStyle.Link).setURL(GAME_URL)] : []),
  );
  await postOnce(rules, { embeds: [rulesEmbed], components: [row] });

  await postOnce(lfg, {
    content: `Здесь ищем команду. Напиши **/arena-lfg**, и бот позовёт всех с ролью <@&${role.id}>.`,
    allowedMentions: { parse: [] },
  });
  await postOnce(news, {
    content: GAME_URL ? `Игра: ${GAME_URL}` : 'Новости игры будут здесь.',
  });

  return { category, rules, news, lfg, chat, results, role };
}

client.once('clientReady', async () => {
  console.log('Бот запущен как', client.user.tag);
  for (const g of client.guilds.cache.values()) await registerCommands(g);
});
client.on('guildCreate', registerCommands);

client.on('interactionCreate', async (i) => {
  try {
    if (i.isChatInputCommand() && i.commandName === 'arena-setup') {
      await i.deferReply({ ephemeral: true });
      const r = await setupGuild(i.guild);
      return i.editReply(`Готово ✅ Категория: ${r.category}\nПравила: ${r.rules}\nПоиск игры: ${r.lfg}\nРоль: ${r.role}`);
    }
    if (i.isChatInputCommand() && i.commandName === 'arena-lfg') {
      const role = i.guild.roles.cache.find(r => r.name === ROLE_NAME);
      if (!role) return i.reply({ content: 'Сначала администратор должен запустить /arena-setup', ephemeral: true });
      const text = i.options.getString('текст') || 'Ищем игроков на матч 3 на 3!';
      return i.reply({
        content: `<@&${role.id}> ${i.user} зовёт на Арену: ${text}${GAME_URL ? `\n${GAME_URL}` : ''}`,
        allowedMentions: { roles: [role.id] },
      });
    }
    if (i.isButton() && i.customId === 'arena_role') {
      const role = i.guild.roles.cache.find(r => r.name === ROLE_NAME);
      if (!role) return i.reply({ content: 'Роль не найдена, запусти /arena-setup', ephemeral: true });
      const has = i.member.roles.cache.has(role.id);
      if (has) await i.member.roles.remove(role); else await i.member.roles.add(role);
      return i.reply({ content: has ? 'Роль снята' : 'Роль выдана ✅', ephemeral: true });
    }
  } catch (e) {
    console.error(e);
    const msg = 'Ошибка. Проверь права бота: управление каналами и ролями. Роль бота должна быть выше роли «Арена-игрок».';
    if (i.deferred || i.replied) i.editReply(msg).catch(() => {}); else i.reply({ content: msg, ephemeral: true }).catch(() => {});
  }
});

// Мини-сервер, чтобы Render (бесплатный Web Service) считал сервис живым
http.createServer((_, res) => { res.end('ok'); }).listen(process.env.PORT || 3000);

client.login(TOKEN);
