// Discord-бот игры «Арена» (3 на 3). Команда /arena-setup создаёт всё для игры на сервере.
const http = require('node:http');
const {
  Client, GatewayIntentBits, PermissionFlagsBits, ChannelType,
  SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder,
} = require('discord.js');

const TOKEN = process.env.DISCORD_TOKEN;
const GAME_URL = process.env.GAME_URL || ''; // ссылка на игру на Render
const ROLE_NAME = 'Арена-игрок';
const NEWS_CHANNEL = '📢｜новости';
const RULES_CHANNEL = '📜｜правила';
const LFG_CHANNEL = '🔎｜поиск-игры';
const ROLES_CHANNEL = '🎭｜роли';
const NEWS_ROLE = '📢 Новости';
const BUG_CHANNEL = '🐞｜баги';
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
  new SlashCommandBuilder()
    .setName('arena-news')
    .setDescription('Опубликовать новость в канале «новости»')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption(o => o.setName('заголовок').setDescription('Заголовок новости').setRequired(true))
    .addStringOption(o => o.setName('текст').setDescription('Текст новости (\\n — перенос строки)').setRequired(true))
    .addBooleanOption(o => o.setName('пинг').setDescription('Позвать всех с ролью «Новости»').setRequired(false)),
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

  const botAllow = { id: me, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ManageChannels] };
  const readOnly = [
    { id: everyone, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory], deny: [PermissionFlagsBits.SendMessages] },
    botAllow,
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
        byName[ch.name] = await ensureChannel(guild, ch.name, ChannelType.GuildText, category.id, ch.ro ? readOnly : [], ch.topic ? { topic: ch.topic } : {});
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
      .setDescription([
        '**Арена** — командная игра 3 на 3.',
        '',
        '📜 Прочитай правила в «' + RULES_CHANNEL + '»',
        '📢 Новости игры — в «' + NEWS_CHANNEL + '»',
        '🔎 Ищи команду в «' + LFG_CHANNEL + '»',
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
        '**Как найти команду?** Напиши **/arena-lfg** в «' + LFG_CHANNEL + '».',
        '**Как получить роль?** Кнопка «Получить роль» в правилах.',
        `**Нашёл баг?** Опиши его в «${BUG_CHANNEL}» и получи ${BUG_REWARD} 💎, если баг новый и подтвердится.`,
        '**Забыл пароль?** Восстановить его нельзя, создай новый аккаунт и не теряй пароль.',
      ].join('\n\n'))],
  });

  return { created, role, welcome, rules, lfg };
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
      return i.editReply(`Готово ✅ Новых каналов: ${r.created}\nНачало: ${r.welcome}\nПравила: ${r.rules}\nПоиск игры: ${r.lfg}\nРоль: ${r.role}`);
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
