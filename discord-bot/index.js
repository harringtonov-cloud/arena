// Discord-бот игры «Арена» (3 на 3). Команда /arena-setup создаёт всё для игры на сервере.
const http = require('node:http');
const {
  Client, GatewayIntentBits, PermissionFlagsBits, ChannelType,
  SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, AuditLogEvent, AttachmentBuilder,
} = require('discord.js');

const TOKEN = process.env.DISCORD_TOKEN;
const GAME_URL = process.env.GAME_URL || ''; // ссылка на игру на Render
const LOGO_URL = GAME_URL ? GAME_URL.replace(/\/+$/, '') + '/icon-512.png' : null; // логотип берём с сайта игры
const ROLE_NAME = 'Арена-игрок';
const NEWS_CHANNEL = '📢｜новости';
const RULES_CHANNEL = '📜｜правила';
const LFG_CHANNEL = '🔎｜поиск-игры';
const ROLES_CHANNEL = '🎭｜роли';
const NEWS_ROLE = '📢 Новости';
const BUG_CHANNEL = '🐞｜баги';
const LOG_CHANNEL = '📋｜модлог';
const BACKUP_CHANNEL = '💾｜бэкапы';
const BACKUP_EVERY_MS = 6 * 3600 * 1000; // автобэкап раз в 6 часов
const BACKUP_KEEP = 20;                    // сколько последних файлов хранить в канале
const MOD_ROLE = '🛡 Модератор';
const BUG_REWARD = 500; // кристаллов за найденный баг

// Роли, которые игрок выбирает сам (меню в канале «роли»)
const SELF_ROLES = [
  { name: ROLE_NAME, color: 0xe67e22, label: '⚔️ Арена-игрок', desc: 'Звать на матчи 3 на 3' },
  { name: NEWS_ROLE, color: 0x3498db, label: '📢 Новости', desc: 'Уведомления о новостях игры' },
  { name: '🆕 Обновления', color: 0x2ecc71, label: '🆕 Обновления', desc: 'Уведомления о патчах и обновлениях' },
  { name: '🎉 Турниры', color: 0xf1c40f, label: '🎉 Турниры', desc: 'Уведомления о турнирах и ивентах' },
  { name: '📱 Телефон', color: 0x95a5a6, label: '📱 Телефон', desc: 'Я играю с телефона' },
  { name: '💻 ПК', color: 0x7f8c8d, label: '💻 ПК', desc: 'Я играю с компьютера' },
];
// Роли, которые выдаёт администратор вручную (ранги и персонал)
const STAFF_ROLES = [
  { name: '🛡 Модератор', color: 0xe74c3c, hoist: true },
  { name: '🏆 Чемпион', color: 0xf39c12, hoist: true },
  { name: '💎 Легенда', color: 0x1abc9c, hoist: true },
  { name: '🥇 Мастер', color: 0xf1c40f, hoist: true },
  { name: '🥈 Боец', color: 0xbdc3c7, hoist: true },
  { name: '🥉 Новичок', color: 0xcd7f32, hoist: true },
];

if (!TOKEN) { console.error('Нет DISCORD_TOKEN'); process.exit(1); }

const { createGuard } = require('./antinuke');
const BK = require('./backup');
// Антикраш: больше NUKE_LIMIT изменений или удалений каналов и ролей за NUKE_WINDOW — мгновенный бан.
// Настройка (необязательно): ANTINUKE_LIMIT, ANTINUKE_WINDOW_SEC, ANTINUKE_WHITELIST (ID через запятую, их не банит).
const guard = createGuard({
  limit: +process.env.ANTINUKE_LIMIT || 10,
  windowMs: (+process.env.ANTINUKE_WINDOW_SEC || 600) * 1000,
  whitelist: String(process.env.ANTINUKE_WHITELIST || '').split(','),
});
const NUKE_ACTIONS = new Map([
  [AuditLogEvent.ChannelDelete, 'удаление канала'], [AuditLogEvent.ChannelUpdate, 'изменение канала'],
  [AuditLogEvent.ChannelOverwriteUpdate, 'изменение прав канала'], [AuditLogEvent.ChannelOverwriteDelete, 'удаление прав канала'],
  [AuditLogEvent.RoleDelete, 'удаление роли'], [AuditLogEvent.RoleUpdate, 'изменение роли'],
]);

const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildModeration] });

const commands = [
  new SlashCommandBuilder()
    .setName('arena-setup')
    .setDescription('Создать каналы и роль для игры Арена')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
  new SlashCommandBuilder()
    .setName('arena-lfg')
    .setDescription('Позвать игроков на матч 3 на 3')
    .addStringOption(o => o.setName('текст').setDescription('Например: нужны 2 игрока').setRequired(false)),
  new SlashCommandBuilder()
    .setName('arena-news')
    .setDescription('Опубликовать новость в канале «новости»')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption(o => o.setName('заголовок').setDescription('Заголовок новости').setRequired(true))
    .addStringOption(o => o.setName('текст').setDescription('Текст новости (\\n — перенос строки)').setRequired(true))
    .addBooleanOption(o => o.setName('пинг').setDescription('Позвать всех с ролью «Новости»').setRequired(false)),
  new SlashCommandBuilder()
    .setName('arena-backup').setDescription('Сделать бэкап каналов и ролей сервера (файл придёт тебе в личку)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
  new SlashCommandBuilder()
    .setName('arena-restore').setDescription('Вернуть удалённые каналы и роли из бэкапа (существующие не трогает)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addAttachmentOption(o => o.setName('файл').setDescription('Файл бэкапа .json (если не указан, берётся последний из канала бэкапов)').setRequired(false)),
  new SlashCommandBuilder()
    .setName('arena-ban').setDescription('Забанить игрока на сервере')
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .addUserOption(o => o.setName('игрок').setDescription('Кого забанить').setRequired(true))
    .addStringOption(o => o.setName('причина').setDescription('Причина').setRequired(false))
    .addBooleanOption(o => o.setName('удалить-сообщения').setDescription('Удалить его сообщения за последние сутки').setRequired(false)),
  new SlashCommandBuilder()
    .setName('arena-unban').setDescription('Разбанить игрока')
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .addStringOption(o => o.setName('id').setDescription('ID пользователя (Настройки сервера → Баны)').setRequired(true))
    .addStringOption(o => o.setName('причина').setDescription('Причина').setRequired(false)),
  new SlashCommandBuilder()
    .setName('arena-kick').setDescription('Выгнать игрока с сервера (может вернуться по ссылке)')
    .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers)
    .addUserOption(o => o.setName('игрок').setDescription('Кого выгнать').setRequired(true))
    .addStringOption(o => o.setName('причина').setDescription('Причина').setRequired(false)),
  new SlashCommandBuilder()
    .setName('arena-mute').setDescription('Заглушить игрока (не может писать и говорить)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption(o => o.setName('игрок').setDescription('Кого заглушить').setRequired(true))
    .addIntegerOption(o => o.setName('минуты').setDescription('На сколько минут (до 40320 = 28 дней)').setMinValue(1).setMaxValue(40320).setRequired(true))
    .addStringOption(o => o.setName('причина').setDescription('Причина').setRequired(false)),
  new SlashCommandBuilder()
    .setName('arena-unmute').setDescription('Снять мут')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption(o => o.setName('игрок').setDescription('С кого снять мут').setRequired(true)),
  new SlashCommandBuilder()
    .setName('arena-warn').setDescription('Выдать предупреждение (игроку придёт сообщение, запись попадёт в модлог)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addUserOption(o => o.setName('игрок').setDescription('Кому').setRequired(true))
    .addStringOption(o => o.setName('причина').setDescription('За что').setRequired(true)),
  new SlashCommandBuilder()
    .setName('arena-clear').setDescription('Удалить последние сообщения в этом канале')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addIntegerOption(o => o.setName('количество').setDescription('Сколько сообщений (1–100, не старше 14 дней)').setMinValue(1).setMaxValue(100).setRequired(true)),
].map(c => c.toJSON());

// Структура сервера. ro = только чтение (писать может только админ/бот), topic = описание канала.
// Названия старых каналов не менялись, поэтому при повторном запуске дублей не будет:
// существующие каналы находятся по имени и переносятся в нужную категорию.
const LAYOUT = [
  {
    name: '📌 ИНФОРМАЦИЯ',
    channels: [
      { name: '👋｜добро-пожаловать', ro: true, topic: 'Начни отсюда: что это за сервер и как играть' },
      { name: RULES_CHANNEL, ro: true, topic: 'Правила сервера' },
      { name: ROLES_CHANNEL, ro: true, topic: 'Выбери роли: уведомления и устройство' },
      { name: NEWS_CHANNEL, ro: true, topic: 'Новости игры и сервера' },
      { name: '🆕｜обновления-игры', ro: true, topic: 'Что нового в игре: патчи, баланс, новые карты' },
      { name: '🎉｜события-и-турниры', ro: true, topic: 'Анонсы турниров, ивентов и розыгрышей' },
      { name: '❓｜faq', ro: true, topic: 'Частые вопросы: как играть, как зайти, что делать при проблемах' },
    ],
  },
  {
    name: '⚔️ АРЕНА',
    channels: [
      { name: LFG_CHANNEL, topic: 'Ищем команду 3 на 3. Команда /arena-lfg зовёт всех с ролью' },
      { name: '🏆｜результаты', topic: 'Результаты матчей и победы' },
      { name: '📊｜рейтинг', topic: 'Рейтинг, статистика, личные рекорды' },
      { name: '📖｜гайды-и-тактика', topic: 'Советы, тактики, разборы матчей' },
      { name: '🤝｜поиск-команды', topic: 'Постоянная команда или клан: ищем игроков и вступаем' },
      { name: '🏅｜турнирный-зал', topic: 'Обсуждение турниров, сетка, заявки команд' },
    ],
  },
  {
    name: '💬 СООБЩЕСТВО',
    channels: [
      { name: '💬｜общий-чат', topic: 'Болтаем обо всём' },
      { name: '🖼｜скриншоты-и-клипы', topic: 'Лучшие моменты, скриншоты и клипы из игры' },
      { name: '😂｜мемы', topic: 'Мемы и юмор' },
      { name: '🎮｜другие-игры', topic: 'Обсуждаем и зовём друг друга в другие игры' },
      { name: '🎵｜музыка', topic: 'Музыка и плейлисты' },
      { name: '📰｜новости-мира', topic: 'Интересные новости: игры, технологии, киберспорт' },
      { name: '🤖｜команды-бота', topic: 'Здесь можно писать команды бота и не засорять остальные каналы' },
    ],
  },
  {
    name: '🛠 ПОДДЕРЖКА',
    channels: [
      { name: '💡｜предложения', topic: 'Идеи для игры и сервера' },
      { name: '🐞｜баги', topic: 'Нашёл ошибку? Опиши, что случилось и на каком устройстве' },
      { name: '🙋｜помощь', topic: 'Вопросы по игре и серверу' },
    ],
  },
  {
    name: '🛡 МОДЕРАЦИЯ',
    channels: [
      { name: LOG_CHANNEL, staff: true, topic: 'Журнал банов, мутов и предупреждений (виден только модераторам)' },
      { name: '🛡｜чат-модераторов', staff: true, topic: 'Закрытый чат модераторов' },
      { name: BACKUP_CHANNEL, adminOnly: true, topic: 'Бэкапы структуры сервера (виден только администраторам). Восстановление: /arena-restore' },
    ],
  },
  {
    name: '🔊 ГОЛОСОВЫЕ',
    channels: [
      { name: '🔊｜Лобби', voice: true },
      { name: '🔵｜Команда 1', voice: true, limit: 3 },
      { name: '🔴｜Команда 2', voice: true, limit: 3 },
      { name: '🎧｜Болталка', voice: true },
      { name: '🎮｜Другие игры', voice: true },
      { name: '🎵｜Музыка', voice: true },
      { name: '💤｜AFK', voice: true },
    ],
  },
];

async function registerCommands(guild) {
  try { await guild.commands.set(commands); } catch (e) { console.error('commands', guild.id, e.message); }
}

// Ищем канал по имени и типу по всему серверу (чтобы не плодить дубли), при необходимости переносим в нужную категорию.
async function ensureChannel(guild, name, type, parentId, overwrites, extra = {}) {
  const existing = guild.channels.cache.find(c => c.name === name && c.type === type);
  if (existing) {
    if (parentId && existing.parentId !== parentId) await existing.setParent(parentId, { lockPermissions: false }).catch(() => {});
    return existing;
  }
  return guild.channels.create({ name, type, parent: parentId || undefined, permissionOverwrites: overwrites, ...extra });
}

async function postOnce(channel, payload) {
  const msgs = await channel.messages.fetch({ limit: 20 }).catch(() => null);
  if (msgs && msgs.some(m => m.author.id === client.user.id)) return false;
  await channel.send(payload);
  return true;
}

// Как postOnce, но если бот уже публиковал здесь сообщение с embed, обновляет его (чтобы правила можно было менять).
async function postOrUpdate(channel, payload) {
  const msgs = await channel.messages.fetch({ limit: 20 }).catch(() => null);
  const mine = msgs && msgs.find(m => m.author.id === client.user.id && m.embeds.length);
  if (mine) { await mine.edit(payload); return false; }
  await channel.send(payload);
  return true;
}

async function setupGuild(guild) {
  await guild.channels.fetch();
  await guild.roles.fetch();
  const me = client.user.id;
  const everyone = guild.roles.everyone.id;

  for (const r of SELF_ROLES) {
    if (!guild.roles.cache.find(x => x.name === r.name)) {
      await guild.roles.create({ name: r.name, color: r.color, mentionable: true, reason: 'Арена: настройка' });
    }
  }
  for (const r of STAFF_ROLES) {
    if (!guild.roles.cache.find(x => x.name === r.name)) {
      await guild.roles.create({ name: r.name, color: r.color, hoist: r.hoist, mentionable: false, reason: 'Арена: настройка' });
    }
  }
  await guild.roles.fetch();
  const role = guild.roles.cache.find(r => r.name === ROLE_NAME);
  const modRole = guild.roles.cache.find(r => r.name === MOD_ROLE);
  if (modRole) {
    await modRole.setPermissions(modRole.permissions.add(
      PermissionFlagsBits.KickMembers, PermissionFlagsBits.BanMembers,
      PermissionFlagsBits.ModerateMembers, PermissionFlagsBits.ManageMessages,
    )).catch(() => {});
  }

  const botAllow = { id: me, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ManageChannels] };
  const readOnly = [
    { id: everyone, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory], deny: [PermissionFlagsBits.SendMessages] },
    botAllow,
  ];

  const staffOnly = [
    { id: everyone, deny: [PermissionFlagsBits.ViewChannel] },
    ...(modRole ? [{ id: modRole.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] }] : []),
    botAllow,
  ];

  const adminOnly = [
    { id: everyone, deny: [PermissionFlagsBits.ViewChannel] },
    { id: me, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.ManageMessages] },
  ];

  const byName = {};
  let created = 0;
  for (const cat of LAYOUT) {
    const category = await ensureChannel(guild, cat.name, ChannelType.GuildCategory, null, []);
    for (const ch of cat.channels) {
      const before = guild.channels.cache.size;
      if (ch.voice) {
        byName[ch.name] = await ensureChannel(guild, ch.name, ChannelType.GuildVoice, category.id, [], ch.limit ? { userLimit: ch.limit } : {});
      } else {
        byName[ch.name] = await ensureChannel(guild, ch.name, ChannelType.GuildText, category.id, ch.adminOnly ? adminOnly : ch.staff ? staffOnly : ch.ro ? readOnly : [], ch.topic ? { topic: ch.topic } : {});
      }
      if (guild.channels.cache.size > before) created++;
    }
  }

  const welcome = byName['👋｜добро-пожаловать'];
  const rules = byName[RULES_CHANNEL];
  const news = byName[NEWS_CHANNEL];
  const lfg = byName[LFG_CHANNEL];
  const faq = byName['❓｜faq'];
  const rolesCh = byName[ROLES_CHANNEL];
  const updates = byName['🆕｜обновления-игры'];
  const events = byName['🎉｜события-и-турниры'];

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('arena_role').setLabel('Получить / снять роль').setStyle(ButtonStyle.Success),
    ...(GAME_URL ? [new ButtonBuilder().setLabel('Играть').setStyle(ButtonStyle.Link).setURL(GAME_URL)] : []),
  );

  // Выбор ролей
  const menu = new StringSelectMenuBuilder()
    .setCustomId('arena_roles')
    .setPlaceholder('Выбери свои роли')
    .setMinValues(0)
    .setMaxValues(SELF_ROLES.length)
    .addOptions(SELF_ROLES.map(r => ({ label: r.label, description: r.desc, value: r.name })));
  await postOrUpdate(rolesCh, {
    embeds: [new EmbedBuilder()
      .setColor(0xe67e22)
      .setTitle('🎭 Роли')
      .setDescription([
        'Выбери в меню ниже, какие уведомления получать и с чего ты играешь. Меню можно открыть снова и поменять выбор.',
        '',
        ...SELF_ROLES.map(r => `${r.label} — ${r.desc}`),
        '',
        '**Ранги** (🥉 Новичок, 🥈 Боец, 🥇 Мастер, 💎 Легенда, 🏆 Чемпион) и **🛡 Модератор** выдаёт администратор.',
      ].join('\n'))],
    components: [new ActionRowBuilder().addComponents(menu)],
  });

  // Приветствие
  await postOrUpdate(welcome, {
    embeds: [new EmbedBuilder()
      .setColor(0xe67e22)
      .setTitle('👋 Добро пожаловать на Арену!')
      .setThumbnail(LOGO_URL)
      .setDescription([
        '**Арена** — командная игра 3 на 3.',
        '',
        '📜 Прочитай правила в «' + RULES_CHANNEL + '»',
        '📢 Новости игры — в «' + NEWS_CHANNEL + '»',
        '🔎 Ищи команду в «' + LFG_CHANNEL + '»',
        '🎁 **Первым 150 игрокам — по 1000 💎!** Просто создай аккаунт в игре' + (GAME_URL ? ': ' + GAME_URL : '.'),
        '🎭 Выбери роли в «' + ROLES_CHANNEL + '»',
        '❓ Вопросы — в «🙋｜помощь», ответы на частые — в «❓｜faq»',
        '',
        'Нажми «Получить роль», чтобы тебя звали на матчи.',
      ].join('\n'))],
    components: [row],
  });

  // Правила
  const rulesEmbed = new EmbedBuilder()
    .setColor(0xe67e22)
    .setTitle('📜 Правила Арены')
    .setThumbnail(LOGO_URL)
    .addFields(
      { name: '1️⃣ Общение', value: 'Уважай игроков. Без оскорблений, угроз, травли, спама и рекламы. Каждая тема — в своём канале.' },
      { name: '2️⃣ Честная игра', value: 'Запрещены читы, боты, сторонние программы и **использование багов ради выгоды**. Нашёл баг — сообщи о нём и получи награду (см. ниже).' },
      { name: '3️⃣ Аккаунт', value: 'Один игрок — один аккаунт. Пароль восстановить нельзя: никому его не говори, администрация пароль не спрашивает. Продажа и обмен аккаунтов запрещены.' },
      { name: '4️⃣ Матчи 3 на 3', value: `Команду собирай в «${LFG_CHANNEL}», результаты пиши в «🏆｜результаты». Не сливай матчи специально и не мешай своей команде.` },
      { name: `🐞 Награда за баг — ${BUG_REWARD} 💎`, value: [
        `За каждый **подтверждённый** баг администрация выдаёт **${BUG_REWARD} кристаллов** на твой аккаунт.`,
        `Как сообщить: напиши в «${BUG_CHANNEL}» по шаблону из закреплённого там сообщения.`,
        'Награда только за **новый** баг: если о нём уже писали, кристаллов не будет.',
        'Награда выдаётся после проверки. Не нужно писать «где мои кристаллы» — администратор ответит в твоём сообщении.',
        'Баг нужно только сообщить. Если ты пользовался им, чтобы получить кристаллы или победы, награды не будет, а аккаунт могут наказать.',
        'Серьёзные ошибки (потеря прогресса, доступ к чужим аккаунтам) администрация может оценить выше.',
      ].join('\n') },
      { name: '⚠️ Нарушения', value: 'Предупреждение → мут → бан. За читы и использование багов можно получить бан сразу, а нечестные кристаллы будут сняты.' },
    )
    .setFooter({ text: 'Незнание правил не освобождает от ответственности. Правила могут обновляться.' });
  await postOrUpdate(rules, { embeds: [rulesEmbed], components: [row] });

  // Закреплённая инструкция в канале багов
  const bugs = byName[BUG_CHANNEL];
  const bugMsgNew = await postOrUpdate(bugs, {
    embeds: [new EmbedBuilder()
      .setColor(0xe74c3c)
      .setTitle(`🐞 Нашёл баг — получи ${BUG_REWARD} 💎`)
      .setDescription([
        '**Шаблон сообщения:**',
        '```',
        'Ник в игре:',
        'Что случилось:',
        'Как повторить (по шагам):',
        'Устройство и браузер:',
        'Скриншот или видео (если есть):',
        '```',
        `Если баг новый и подтвердится, получишь **${BUG_REWARD} кристаллов**. Подробности — в «${RULES_CHANNEL}».`,
      ].join('\n'))],
  });
  if (bugMsgNew) {
    const last = (await bugs.messages.fetch({ limit: 5 }).catch(() => null))?.find(m => m.author.id === client.user.id);
    if (last) await last.pin().catch(() => {});
  }

  await postOnce(lfg, {
    content: `Здесь ищем команду. Напиши **/arena-lfg**, и бот позовёт всех с ролью <@&${role.id}>.`,
    allowedMentions: { parse: [] },
  });
  await postOnce(news, {
    content: GAME_URL ? `📢 Новости игры будут здесь.\nИграть: ${GAME_URL}` : '📢 Новости игры будут здесь.',
  });
  await postOnce(updates, { content: '🆕 Здесь будут появляться патчи и обновления игры.' });
  await postOnce(events, { content: '🎉 Здесь будут анонсы турниров и ивентов.' });
  await postOrUpdate(faq, {
    embeds: [new EmbedBuilder()
      .setColor(0x3498db)
      .setTitle('❓ Частые вопросы')
      .setDescription([
        '**Как начать играть?**' + (GAME_URL ? ` Открой ${GAME_URL}` : ' Нажми кнопку «Играть» в приветствии.'),
        '**Что за бонус 1000 💎?** Первые 150 игроков, создавших аккаунт в игре, получают 1000 кристаллов сразу при регистрации. Бонус даётся один раз, не больше двух аккаунтов с одного интернета.',
        '**Как найти команду?** Напиши **/arena-lfg** в «' + LFG_CHANNEL + '».',
        '**Как получить роль?** Кнопка «Получить роль» в правилах.',
        `**Нашёл баг?** Опиши его в «${BUG_CHANNEL}» и получи ${BUG_REWARD} 💎, если баг новый и подтвердится.`,
        '**Забыл пароль?** Восстановить его нельзя, создай новый аккаунт и не теряй пароль.',
      ].join('\n\n'))],
  });

  return { created, role, welcome, rules, lfg };
}

// ---------- Модерация ----------
function canModerate(i, member) {
  if (!member) return true; // игрока нет на сервере (для бана по упоминанию)
  if (member.id === i.user.id) return 'Нельзя применить команду к себе.';
  if (member.user.bot) return 'Нельзя применить команду к боту.';
  if (member.id === i.guild.ownerId) return 'Нельзя применить команду к владельцу сервера.';
  if (i.user.id !== i.guild.ownerId && member.roles.highest.position >= i.member.roles.highest.position) {
    return 'Роль этого игрока не ниже твоей.';
  }
  return true;
}

async function modLog(guild, embed) {
  const ch = guild.channels.cache.find(c => c.name === LOG_CHANNEL && c.type === ChannelType.GuildText);
  if (ch) await ch.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => {});
}

function dm(user, text) {
  return user.send(text).then(() => true).catch(() => false);
}

async function handleMod(i) {
  const cmd = i.commandName;
  const reason = i.options.getString('причина') || 'не указана';
  const logEmbed = (title, color, target, extra = []) => new EmbedBuilder()
    .setColor(color).setTitle(title).setTimestamp()
    .addFields({ name: 'Игрок', value: `${target} (${target.id})`, inline: true }, { name: 'Модератор', value: `${i.user}`, inline: true }, ...extra);

  if (cmd === 'arena-clear') {
    const n = i.options.getInteger('количество');
    await i.deferReply({ ephemeral: true });
    const deleted = await i.channel.bulkDelete(n, true);
    await modLog(i.guild, new EmbedBuilder().setColor(0x95a5a6).setTitle('🧹 Очистка чата').setTimestamp()
      .addFields({ name: 'Канал', value: `${i.channel}`, inline: true }, { name: 'Удалено', value: String(deleted.size), inline: true }, { name: 'Модератор', value: `${i.user}`, inline: true }));
    return i.editReply(`Удалено сообщений: ${deleted.size}. Старше 14 дней Discord удалить не позволяет.`);
  }

  if (cmd === 'arena-unban') {
    const id = i.options.getString('id').trim();
    if (!/^\d{15,25}$/.test(id)) return i.reply({ content: 'Нужен числовой ID пользователя.', ephemeral: true });
    await i.deferReply({ ephemeral: true });
    const ban = await i.guild.bans.fetch(id).catch(() => null);
    if (!ban) return i.editReply('Этот пользователь не в списке банов.');
    await i.guild.bans.remove(id, `${i.user.tag}: ${reason}`);
    await modLog(i.guild, logEmbed('♻️ Разбан', 0x2ecc71, ban.user, [{ name: 'Причина', value: reason }]));
    return i.editReply(`Разбанен: ${ban.user.tag}`);
  }

  const user = i.options.getUser('игрок');
  const member = i.options.getMember('игрок');
  const check = canModerate(i, member);
  if (check !== true) return i.reply({ content: check, ephemeral: true });
  await i.deferReply({ ephemeral: true });

  if (cmd === 'arena-ban') {
    if (member && !member.bannable) return i.editReply('У бота нет прав забанить этого игрока: подними роль бота выше.');
    await dm(user, `Ты забанен на сервере «${i.guild.name}». Причина: ${reason}`);
    await i.guild.members.ban(user, { reason: `${i.user.tag}: ${reason}`, deleteMessageSeconds: i.options.getBoolean('удалить-сообщения') ? 86400 : 0 });
    await modLog(i.guild, logEmbed('🔨 Бан', 0xe74c3c, user, [{ name: 'Причина', value: reason }]));
    return i.editReply(`Забанен: ${user.tag}`);
  }
  if (cmd === 'arena-kick') {
    if (!member) return i.editReply('Этого игрока нет на сервере.');
    if (!member.kickable) return i.editReply('У бота нет прав выгнать этого игрока: подними роль бота выше.');
    await dm(user, `Тебя выгнали с сервера «${i.guild.name}». Причина: ${reason}`);
    await member.kick(`${i.user.tag}: ${reason}`);
    await modLog(i.guild, logEmbed('👢 Кик', 0xe67e22, user, [{ name: 'Причина', value: reason }]));
    return i.editReply(`Выгнан: ${user.tag}`);
  }
  if (cmd === 'arena-mute') {
    if (!member) return i.editReply('Этого игрока нет на сервере.');
    if (!member.moderatable) return i.editReply('У бота нет прав заглушить этого игрока: подними роль бота выше.');
    const min = i.options.getInteger('минуты');
    await member.timeout(min * 60 * 1000, `${i.user.tag}: ${reason}`);
    await dm(user, `Тебя заглушили на сервере «${i.guild.name}» на ${min} мин. Причина: ${reason}`);
    await modLog(i.guild, logEmbed('🔇 Мут', 0xf1c40f, user, [{ name: 'Срок', value: `${min} мин`, inline: true }, { name: 'Причина', value: reason }]));
    return i.editReply(`Заглушен на ${min} мин: ${user.tag}`);
  }
  if (cmd === 'arena-unmute') {
    if (!member) return i.editReply('Этого игрока нет на сервере.');
    if (!member.moderatable) return i.editReply('У бота нет прав снять мут: подними роль бота выше.');
    await member.timeout(null, `${i.user.tag}: снят мут`);
    await modLog(i.guild, logEmbed('🔊 Размут', 0x2ecc71, user));
    return i.editReply(`Мут снят: ${user.tag}`);
  }
  if (cmd === 'arena-warn') {
    const sent = await dm(user, `⚠️ Предупреждение на сервере «${i.guild.name}». Причина: ${reason}\nСледующее нарушение может закончиться мутом или баном.`);
    await modLog(i.guild, logEmbed('⚠️ Предупреждение', 0xf39c12, user, [{ name: 'Причина', value: reason }, { name: 'Личное сообщение', value: sent ? 'доставлено' : 'не доставлено (закрыты ЛС)' }]));
    return i.editReply(`Предупреждение выдано: ${user.tag}${sent ? '' : ' (личные сообщения закрыты, запись есть в модлоге)'}`);
  }
}

const MOD_COMMANDS = new Set(['arena-ban', 'arena-unban', 'arena-kick', 'arena-mute', 'arena-unmute', 'arena-warn', 'arena-clear']);

// ---------- Антикраш ----------
async function punishNuker(guild, userId, count, lastAction) {
  const mins = Math.round(guard.windowMs / 60000);
  const reason = `Антикраш: ${count} изменений или удалений каналов и ролей за ${mins} мин`;
  let result = '🔨 забанен';
  try {
    await guild.members.ban(userId, { reason, deleteMessageSeconds: 0 });
  } catch (e) {
    // не вышло забанить (роль бота ниже, это владелец и т.д.): хотя бы лишаем всех ролей, чтобы остановить вред
    result = '⚠️ забанить не удалось';
    const m = await guild.members.fetch(userId).catch(() => null);
    if (m && m.manageable) {
      const ok = await m.roles.set([], reason).then(() => true).catch(() => false);
      result += ok ? ', роли сняты' : ', роли снять не удалось';
    } else result += '. Подними роль бота выше всех остальных ролей';
  }
  console.log('антикраш', guild.id, userId, result);
  const embed = new EmbedBuilder().setColor(0xc0392b).setTitle('🛡 Антикраш сработал').setTimestamp()
    .addFields(
      { name: 'Кто', value: `<@${userId}> (${userId})`, inline: true },
      { name: 'Результат', value: result, inline: true },
      { name: 'Что делал', value: `${count} действий за ${mins} мин, последнее: ${lastAction}` },
    );
  await modLog(guild, embed);
  const owner = await guild.fetchOwner().catch(() => null);
  if (owner) await owner.send({ embeds: [embed] }).catch(() => {});
}

client.on('guildAuditLogEntryCreate', async (entry, guild) => {
  try {
    const what = NUKE_ACTIONS.get(entry.action);
    if (!what || !entry.executorId) return;
    const r = guard.check(guild.id, entry.executorId, { ownerId: guild.ownerId, botId: client.user.id });
    if (r.punish) await punishNuker(guild, entry.executorId, r.count, what);
  } catch (e) { console.error('антикраш', e); }
});

// ---------- Бэкап ----------
const lastBackup = new Map(); // guildId -> время последнего бэкапа в этом запуске

function backupChannel(guild) {
  return guild.channels.cache.find(c => c.name === BACKUP_CHANNEL && c.type === ChannelType.GuildText);
}

async function makeBackup(guild, { dmOwner = false } = {}) {
  const ch = backupChannel(guild);
  if (!ch) return { err: 'Нет канала «' + BACKUP_CHANNEL + '». Сначала запусти /arena-setup.' };
  await guild.roles.fetch(); await guild.channels.fetch();
  const snap = BK.snapshotGuild(guild);
  const stamp = snap.at.slice(0, 16).replace('T', '-').replace(':', '');
  const buf = Buffer.from(JSON.stringify(snap), 'utf8');
  const file = () => new AttachmentBuilder(buf, { name: `arena-backup-${stamp}.json` });
  await ch.send({ content: `💾 Бэкап ${snap.at.replace('T', ' ').slice(0, 16)} UTC: ролей ${snap.roles.length}, каналов ${snap.channels.length}`, files: [file()] });
  lastBackup.set(guild.id, Date.now());
  // храним только последние BACKUP_KEEP файлов
  const msgs = await ch.messages.fetch({ limit: 100 }).catch(() => null);
  if (msgs) {
    const mine = [...msgs.values()].filter(m => m.author.id === client.user.id && m.attachments.size).sort((a, b) => b.createdTimestamp - a.createdTimestamp);
    for (const m of mine.slice(BACKUP_KEEP)) await m.delete().catch(() => {});
  }
  let dm = false;
  if (dmOwner) {
    const owner = await guild.fetchOwner().catch(() => null);
    if (owner) dm = await owner.send({ content: `💾 Бэкап сервера «${guild.name}». Сохрани файл: по нему можно восстановить каналы и роли командой /arena-restore.`, files: [file()] }).then(() => true).catch(() => false);
  }
  return { snap, dm };
}

async function loadBackup(guild, attachment) {
  let url = attachment && attachment.url;
  if (attachment && attachment.size > 5 * 1024 * 1024) return { err: 'Файл слишком большой.' };
  if (!url) {
    const ch = backupChannel(guild);
    if (!ch) return { err: 'Канал «' + BACKUP_CHANNEL + '» не найден. Прикрепи файл бэкапа к команде /arena-restore (параметр «файл»).' };
    const msgs = await ch.messages.fetch({ limit: 100 }).catch(() => null);
    const last = msgs && [...msgs.values()].filter(m => m.author.id === client.user.id && m.attachments.size).sort((a, b) => b.createdTimestamp - a.createdTimestamp)[0];
    if (!last) return { err: 'В канале бэкапов пока нет файлов. Прикрепи файл бэкапа к команде.' };
    url = last.attachments.first().url;
  }
  const snap = await fetch(url).then(r => r.json()).catch(() => null);
  if (!BK.validSnapshot(snap)) return { err: 'Файл не похож на бэкап Арены.' };
  return { snap };
}

async function autoBackup() {
  for (const g of client.guilds.cache.values()) {
    try {
      if (!backupChannel(g)) continue; // сервер ещё не настроен командой /arena-setup
      if (Date.now() - (lastBackup.get(g.id) || 0) < BACKUP_EVERY_MS / 2) continue;
      // после перезапуска (бесплатный Render засыпает) не плодим бэкапы: смотрим время последнего файла в канале
      const msgs = await backupChannel(g).messages.fetch({ limit: 5 }).catch(() => null);
      const last = msgs && [...msgs.values()].find(m => m.author.id === client.user.id && m.attachments.size);
      if (last && Date.now() - last.createdTimestamp < BACKUP_EVERY_MS / 2) { lastBackup.set(g.id, last.createdTimestamp); continue; }
      await makeBackup(g);
    } catch (e) { console.error('автобэкап', g.id, e.message); }
  }
}

async function handleBackup(i) {
  await i.deferReply({ ephemeral: true });
  if (i.commandName === 'arena-backup') {
    const r = await makeBackup(i.guild, { dmOwner: true });
    if (r.err) return i.editReply(r.err);
    return i.editReply(`Бэкап готов ✅ Ролей: ${r.snap.roles.length}, каналов: ${r.snap.channels.length}. Файл лежит в «${BACKUP_CHANNEL}»` + (r.dm ? ' и отправлен владельцу сервера в личку.' : '. Владельцу в личку отправить не удалось (закрыты личные сообщения).'));
  }
  const file = i.options.getAttachment('файл');
  const r = await loadBackup(i.guild, file);
  if (r.err) return i.editReply(r.err);
  const res = await BK.restoreGuild(i.guild, r.snap, `Восстановление из бэкапа от ${r.snap.at} (${i.user.tag})`);
  await modLog(i.guild, new EmbedBuilder().setColor(0x2980b9).setTitle('♻️ Восстановление из бэкапа').setTimestamp()
    .addFields({ name: 'Бэкап от', value: String(r.snap.at), inline: true }, { name: 'Кто', value: `${i.user}`, inline: true },
      { name: 'Результат', value: `ролей: ${res.roles}, каналов: ${res.channels}, ошибок: ${res.failed}` }));
  if (!res.roles && !res.channels && !res.failed) return i.editReply('Всё на месте: недостающих каналов и ролей нет.');
  return i.editReply(`Восстановлено ✅ Ролей: ${res.roles}, каналов: ${res.channels}` + (res.failed ? `, не удалось: ${res.failed} (нужны права «Управление каналами» и «Управление ролями»)` : '') + '.\nСообщения и выдачу ролей участникам бэкап не хранит: роли нужно выдать заново.');
}

client.once('clientReady', async () => {
  console.log('Бот запущен как', client.user.tag);
  for (const g of client.guilds.cache.values()) await registerCommands(g);
  setTimeout(autoBackup, 60 * 1000); setInterval(autoBackup, BACKUP_EVERY_MS / 2);
});
client.on('guildCreate', registerCommands);

client.on('interactionCreate', async (i) => {
  try {
    if (i.isChatInputCommand() && i.commandName === 'arena-setup') {
      await i.deferReply({ ephemeral: true });
      const r = await setupGuild(i.guild);
      await makeBackup(i.guild).catch(() => {});
      const perms = i.guild.members.me.permissions;
      const warn = (perms.has(PermissionFlagsBits.ViewAuditLog) && perms.has(PermissionFlagsBits.BanMembers)) ? ''
        : '\n⚠️ Антикраш не будет работать: дай боту права «Просмотр журнала аудита» и «Блокировка участников».';
      return i.editReply(`Готово ✅ Новых каналов: ${r.created}\nНачало: ${r.welcome}\nПравила: ${r.rules}\nПоиск игры: ${r.lfg}\nРоль: ${r.role}${warn}`);
    }
    if (i.isChatInputCommand() && (i.commandName === 'arena-backup' || i.commandName === 'arena-restore')) return handleBackup(i);
    if (i.isChatInputCommand() && MOD_COMMANDS.has(i.commandName)) return handleMod(i);
    if (i.isChatInputCommand() && i.commandName === 'arena-lfg') {
      const role = i.guild.roles.cache.find(r => r.name === ROLE_NAME);
      if (!role) return i.reply({ content: 'Сначала администратор должен запустить /arena-setup', ephemeral: true });
      const text = i.options.getString('текст') || 'Ищем игроков на матч 3 на 3!';
      return i.reply({
        content: `<@&${role.id}> ${i.user} зовёт на Арену: ${text}${GAME_URL ? `\n${GAME_URL}` : ''}`,
        allowedMentions: { roles: [role.id] },
      });
    }
    if (i.isChatInputCommand() && i.commandName === 'arena-news') {
      const channel = i.guild.channels.cache.find(c => c.name === NEWS_CHANNEL && c.type === ChannelType.GuildText);
      if (!channel) return i.reply({ content: 'Канал новостей не найден, запусти /arena-setup', ephemeral: true });
      const title = i.options.getString('заголовок');
      const text = i.options.getString('текст').replace(/\\n/g, '\n');
      const ping = i.options.getBoolean('пинг');
      const role = i.guild.roles.cache.find(r => r.name === NEWS_ROLE) || i.guild.roles.cache.find(r => r.name === ROLE_NAME);
      const embed = new EmbedBuilder().setColor(0xe67e22).setTitle(`📢 ${title}`).setDescription(text).setTimestamp();
      await channel.send({
        content: ping && role ? `<@&${role.id}>` : undefined,
        embeds: [embed],
        allowedMentions: ping && role ? { roles: [role.id] } : { parse: [] },
      });
      return i.reply({ content: `Опубликовано в ${channel} ✅`, ephemeral: true });
    }
    if (i.isStringSelectMenu() && i.customId === 'arena_roles') {
      await i.deferReply({ ephemeral: true });
      const chosen = new Set(i.values);
      for (const r of SELF_ROLES) {
        const role = i.guild.roles.cache.find(x => x.name === r.name);
        if (!role) continue;
        const has = i.member.roles.cache.has(role.id);
        if (chosen.has(r.name) && !has) await i.member.roles.add(role);
        if (!chosen.has(r.name) && has) await i.member.roles.remove(role);
      }
      return i.editReply(chosen.size ? 'Роли обновлены ✅' : 'Роли сняты');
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
