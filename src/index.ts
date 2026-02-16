import { Bot, Context, session, type SessionFlavor } from 'grammy';
import Database from 'better-sqlite3';
import { config } from 'dotenv';

config();

// ─── Types ───────────────────────────────────────────────────────────────────

interface SessionData {
  language: string;
}

type MyContext = Context & SessionFlavor<SessionData>;

interface PendingUser {
  user_id: number;
  chat_id: number;
  username: string | null;
  first_name: string;
  joined_at: number;
  intro_text: string | null;
  approved: number;
  approved_at: number | null;
  approved_by: string | null;
}

interface GroupConfig {
  chat_id: number;
  language: string;
  min_intro_length: number;
  timeout_hours: number;
  welcome_message: string | null;
}

// ─── i18n ────────────────────────────────────────────────────────────────────

const messages: Record<string, Record<string, string>> = {
  en: {
    welcome: '👋 Welcome {name}! Please introduce yourself using /intro [your introduction] to participate in this group.\n\nYou have {timeout}h to submit your introduction.',
    intro_too_short: '❌ Your introduction is too short. Please write at least {min} characters about yourself.',
    intro_accepted: '✅ Welcome aboard, {name}! Your introduction has been accepted. You can now participate freely.',
    intro_already_approved: 'You are already verified! 🎉',
    admin_approved: '✅ {name} has been manually approved by an admin.',
    admin_kicked: '🚫 {name} has been removed for not introducing themselves.',
    status_pending: '⏳ You haven\'t been verified yet. Use /intro to introduce yourself.',
    status_approved: '✅ You are verified!',
    help: '🤖 **Superteam Gatekeeper Bot**\n\nNew members must introduce themselves before participating.\n\n**Commands:**\n/intro [message] — Submit your introduction\n/status — Check your verification\n/help — This message\n\n**Admin:**\n/approve @user — Approve manually\n/kick @user — Remove user\n/config — View settings\n/setlang [en|pt|ms] — Set language\n/setminlength [n] — Min intro length',
    config_info: '⚙️ **Group Configuration**\nLanguage: {lang}\nMin intro length: {min} chars\nTimeout: {timeout}h',
    timeout_warning: '⚠️ {name}, you have 1 hour left to introduce yourself or you will be removed.',
    not_admin: '❌ You need admin permissions for this command.',
  },
  pt: {
    welcome: '👋 Bem-vindo(a) {name}! Por favor, apresente-se usando /intro [sua apresentação] para participar deste grupo.\n\nVocê tem {timeout}h para enviar sua apresentação.',
    intro_too_short: '❌ Sua apresentação é muito curta. Por favor, escreva pelo menos {min} caracteres sobre você.',
    intro_accepted: '✅ Bem-vindo(a), {name}! Sua apresentação foi aceita. Agora você pode participar livremente.',
    intro_already_approved: 'Você já foi verificado! 🎉',
    admin_approved: '✅ {name} foi aprovado(a) manualmente por um admin.',
    admin_kicked: '🚫 {name} foi removido(a) por não se apresentar.',
    status_pending: '⏳ Você ainda não foi verificado(a). Use /intro para se apresentar.',
    status_approved: '✅ Você está verificado(a)!',
    help: '🤖 **Superteam Gatekeeper Bot**\n\nNovos membros devem se apresentar antes de participar.\n\n**Comandos:**\n/intro [mensagem] — Enviar apresentação\n/status — Verificar status\n/help — Esta mensagem',
    config_info: '⚙️ **Configuração do Grupo**\nIdioma: {lang}\nTamanho mínimo: {min} chars\nTimeout: {timeout}h',
    timeout_warning: '⚠️ {name}, você tem 1 hora para se apresentar ou será removido(a).',
    not_admin: '❌ Você precisa de permissões de admin.',
  },
  ms: {
    welcome: '👋 Selamat datang {name}! Sila perkenalkan diri anda menggunakan /intro [perkenalan anda] untuk menyertai kumpulan ini.\n\nAnda mempunyai {timeout}j untuk menghantar perkenalan anda.',
    intro_too_short: '❌ Perkenalan anda terlalu pendek. Sila tulis sekurang-kurangnya {min} aksara tentang diri anda.',
    intro_accepted: '✅ Selamat datang, {name}! Perkenalan anda telah diterima. Anda kini boleh menyertai dengan bebas.',
    intro_already_approved: 'Anda sudah disahkan! 🎉',
    admin_approved: '✅ {name} telah diluluskan secara manual oleh admin.',
    admin_kicked: '🚫 {name} telah dialih keluar kerana tidak memperkenalkan diri.',
    status_pending: '⏳ Anda belum disahkan. Gunakan /intro untuk memperkenalkan diri.',
    status_approved: '✅ Anda telah disahkan!',
    help: '🤖 **Superteam Gatekeeper Bot**\n\nAhli baru mesti memperkenalkan diri sebelum menyertai.\n\n**Arahan:**\n/intro [mesej] — Hantar perkenalan\n/status — Semak pengesahan\n/help — Mesej ini',
    config_info: '⚙️ **Tetapan Kumpulan**\nBahasa: {lang}\nPanjang minimum: {min} aksara\nTamat masa: {timeout}j',
    timeout_warning: '⚠️ {name}, anda mempunyai 1 jam untuk memperkenalkan diri atau anda akan dialih keluar.',
    not_admin: '❌ Anda memerlukan kebenaran admin.',
  },
};

function t(lang: string, key: string, vars: Record<string, string | number> = {}): string {
  let msg = messages[lang]?.[key] ?? messages['en'][key] ?? key;
  for (const [k, v] of Object.entries(vars)) {
    msg = msg.replace(`{${k}}`, String(v));
  }
  return msg;
}

// ─── Database ────────────────────────────────────────────────────────────────

const db = new Database(process.env.DB_PATH || 'gatekeeper.db');

db.exec(`
  CREATE TABLE IF NOT EXISTS pending_users (
    user_id INTEGER,
    chat_id INTEGER,
    username TEXT,
    first_name TEXT,
    joined_at INTEGER DEFAULT (unixepoch()),
    intro_text TEXT,
    approved INTEGER DEFAULT 0,
    approved_at INTEGER,
    approved_by TEXT,
    PRIMARY KEY (user_id, chat_id)
  );

  CREATE TABLE IF NOT EXISTS group_config (
    chat_id INTEGER PRIMARY KEY,
    language TEXT DEFAULT 'en',
    min_intro_length INTEGER DEFAULT 50,
    timeout_hours INTEGER DEFAULT 24,
    welcome_message TEXT
  );

  CREATE TABLE IF NOT EXISTS event_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id INTEGER,
    user_id INTEGER,
    event TEXT,
    details TEXT,
    created_at INTEGER DEFAULT (unixepoch())
  );
`);

const stmts = {
  upsertPending: db.prepare(`
    INSERT INTO pending_users (user_id, chat_id, username, first_name)
    VALUES (?, ?, ?, ?)
    ON CONFLICT (user_id, chat_id) DO UPDATE SET username = ?, first_name = ?
  `),
  getPending: db.prepare('SELECT * FROM pending_users WHERE user_id = ? AND chat_id = ?'),
  approveUser: db.prepare(`
    UPDATE pending_users SET approved = 1, approved_at = unixepoch(), approved_by = ?, intro_text = ?
    WHERE user_id = ? AND chat_id = ?
  `),
  deletePending: db.prepare('DELETE FROM pending_users WHERE user_id = ? AND chat_id = ?'),
  getExpiredUsers: db.prepare(`
    SELECT * FROM pending_users WHERE approved = 0 AND joined_at < ? AND chat_id = ?
  `),
  getConfig: db.prepare('SELECT * FROM group_config WHERE chat_id = ?'),
  upsertConfig: db.prepare(`
    INSERT INTO group_config (chat_id, language, min_intro_length, timeout_hours)
    VALUES (?, ?, ?, ?)
    ON CONFLICT (chat_id) DO UPDATE SET language = ?, min_intro_length = ?, timeout_hours = ?
  `),
  logEvent: db.prepare('INSERT INTO event_log (chat_id, user_id, event, details) VALUES (?, ?, ?, ?)'),
};

function getGroupConfig(chatId: number): GroupConfig {
  const row = stmts.getConfig.get(chatId) as GroupConfig | undefined;
  return row ?? { chat_id: chatId, language: 'en', min_intro_length: 50, timeout_hours: 24, welcome_message: null };
}

function logEvent(chatId: number, userId: number, event: string, details?: string): void {
  stmts.logEvent.run(chatId, userId, event, details ?? null);
}

// ─── Bot ─────────────────────────────────────────────────────────────────────

const bot = new Bot<MyContext>(process.env.BOT_TOKEN!);

bot.use(session({ initial: (): SessionData => ({ language: 'en' }) }));

// Check if user is admin
async function isAdmin(ctx: MyContext, userId: number): Promise<boolean> {
  if (!ctx.chat) return false;
  try {
    const member = await ctx.api.getChatMember(ctx.chat.id, userId);
    return ['creator', 'administrator'].includes(member.status);
  } catch {
    return false;
  }
}

// Restrict user (mute)
async function restrictUser(ctx: MyContext, userId: number): Promise<void> {
  if (!ctx.chat) return;
  try {
    await ctx.api.restrictChatMember(ctx.chat.id, userId, {
      permissions: {
        can_send_messages: false,
        can_send_audios: false,
        can_send_documents: false,
        can_send_photos: false,
        can_send_videos: false,
        can_send_video_notes: false,
        can_send_voice_notes: false,
        can_send_polls: false,
        can_send_other_messages: false,
        can_add_web_page_previews: false,
        can_change_info: false,
        can_invite_users: false,
        can_pin_messages: false,
        can_manage_topics: false,
      },
    });
  } catch (err) {
    console.error('Failed to restrict user:', err);
  }
}

// Unrestrict user
async function unrestrictUser(ctx: MyContext, userId: number): Promise<void> {
  if (!ctx.chat) return;
  try {
    await ctx.api.restrictChatMember(ctx.chat.id, userId, {
      permissions: {
        can_send_messages: true,
        can_send_audios: true,
        can_send_documents: true,
        can_send_photos: true,
        can_send_videos: true,
        can_send_video_notes: true,
        can_send_voice_notes: true,
        can_send_polls: true,
        can_send_other_messages: true,
        can_add_web_page_previews: true,
        can_change_info: false,
        can_invite_users: true,
        can_pin_messages: false,
        can_manage_topics: false,
      },
    });
  } catch (err) {
    console.error('Failed to unrestrict user:', err);
  }
}

// ─── Event Handlers ──────────────────────────────────────────────────────────

// New member joins
bot.on('chat_member', async (ctx) => {
  const update = ctx.chatMember;
  if (!update || !ctx.chat) return;
  
  // Only handle new members
  const oldStatus = update.old_chat_member.status;
  const newStatus = update.new_chat_member.status;
  
  if (!['left', 'kicked'].includes(oldStatus) || newStatus !== 'member') return;
  
  const user = update.new_chat_member.user;
  if (user.is_bot) return;

  const config = getGroupConfig(ctx.chat.id);

  // Mute and record
  await restrictUser(ctx, user.id);
  stmts.upsertPending.run(user.id, ctx.chat.id, user.username, user.first_name, user.username, user.first_name);
  logEvent(ctx.chat.id, user.id, 'joined', `${user.first_name} (@${user.username})`);

  // Send welcome
  await ctx.api.sendMessage(
    ctx.chat.id,
    t(config.language, 'welcome', { name: user.first_name, timeout: config.timeout_hours })
  );
});

// /intro command
bot.command('intro', async (ctx) => {
  if (!ctx.chat || !ctx.from) return;
  
  const config = getGroupConfig(ctx.chat.id);
  const pending = stmts.getPending.get(ctx.from.id, ctx.chat.id) as PendingUser | undefined;

  if (!pending) return; // Not a pending user
  if (pending.approved) {
    await ctx.reply(t(config.language, 'intro_already_approved'));
    return;
  }

  const introText = ctx.match?.trim();
  if (!introText || introText.length < config.min_intro_length) {
    await ctx.reply(t(config.language, 'intro_too_short', { min: config.min_intro_length }));
    return;
  }

  // Approve
  stmts.approveUser.run('self', introText, ctx.from.id, ctx.chat.id);
  await unrestrictUser(ctx, ctx.from.id);
  logEvent(ctx.chat.id, ctx.from.id, 'approved', `Self-intro: ${introText.substring(0, 100)}`);

  await ctx.reply(t(config.language, 'intro_accepted', { name: ctx.from.first_name }));
});

// /status command
bot.command('status', async (ctx) => {
  if (!ctx.chat || !ctx.from) return;
  const config = getGroupConfig(ctx.chat.id);
  const pending = stmts.getPending.get(ctx.from.id, ctx.chat.id) as PendingUser | undefined;
  
  if (!pending || pending.approved) {
    await ctx.reply(t(config.language, 'status_approved'));
  } else {
    await ctx.reply(t(config.language, 'status_pending'));
  }
});

// /help command
bot.command('help', async (ctx) => {
  if (!ctx.chat) return;
  const config = getGroupConfig(ctx.chat.id);
  await ctx.reply(t(config.language, 'help'), { parse_mode: 'Markdown' });
});

// /approve command (admin)
bot.command('approve', async (ctx) => {
  if (!ctx.chat || !ctx.from) return;
  const config = getGroupConfig(ctx.chat.id);
  
  if (!(await isAdmin(ctx, ctx.from.id))) {
    await ctx.reply(t(config.language, 'not_admin'));
    return;
  }

  const reply = ctx.message?.reply_to_message;
  const targetId = reply?.from?.id;
  const targetName = reply?.from?.first_name ?? 'User';

  if (!targetId) {
    await ctx.reply('Reply to a message from the user you want to approve.');
    return;
  }

  stmts.approveUser.run(ctx.from.first_name, 'admin-approved', targetId, ctx.chat.id);
  await unrestrictUser(ctx, targetId);
  logEvent(ctx.chat.id, targetId, 'admin_approved', `By ${ctx.from.first_name}`);
  await ctx.reply(t(config.language, 'admin_approved', { name: targetName }));
});

// /kick command (admin)
bot.command('kick', async (ctx) => {
  if (!ctx.chat || !ctx.from) return;
  const config = getGroupConfig(ctx.chat.id);
  
  if (!(await isAdmin(ctx, ctx.from.id))) {
    await ctx.reply(t(config.language, 'not_admin'));
    return;
  }

  const reply = ctx.message?.reply_to_message;
  const targetId = reply?.from?.id;
  const targetName = reply?.from?.first_name ?? 'User';

  if (!targetId) {
    await ctx.reply('Reply to a message from the user you want to kick.');
    return;
  }

  try {
    await ctx.api.banChatMember(ctx.chat.id, targetId);
    await ctx.api.unbanChatMember(ctx.chat.id, targetId); // Allow rejoin
  } catch (err) {
    console.error('Failed to kick:', err);
  }
  stmts.deletePending.run(targetId, ctx.chat.id);
  logEvent(ctx.chat.id, targetId, 'kicked', `By ${ctx.from.first_name}`);
  await ctx.reply(t(config.language, 'admin_kicked', { name: targetName }));
});

// /config command (admin)
bot.command('config', async (ctx) => {
  if (!ctx.chat || !ctx.from) return;
  const config = getGroupConfig(ctx.chat.id);
  if (!(await isAdmin(ctx, ctx.from.id))) {
    await ctx.reply(t(config.language, 'not_admin'));
    return;
  }
  await ctx.reply(t(config.language, 'config_info', {
    lang: config.language,
    min: config.min_intro_length,
    timeout: config.timeout_hours,
  }), { parse_mode: 'Markdown' });
});

// /setlang command (admin)
bot.command('setlang', async (ctx) => {
  if (!ctx.chat || !ctx.from) return;
  if (!(await isAdmin(ctx, ctx.from.id))) return;
  
  const lang = ctx.match?.trim();
  if (!lang || !messages[lang]) {
    await ctx.reply('Supported: en, pt, ms');
    return;
  }
  
  const config = getGroupConfig(ctx.chat.id);
  stmts.upsertConfig.run(ctx.chat.id, lang, config.min_intro_length, config.timeout_hours, lang, config.min_intro_length, config.timeout_hours);
  await ctx.reply(`Language set to: ${lang}`);
});

// /setminlength command (admin)
bot.command('setminlength', async (ctx) => {
  if (!ctx.chat || !ctx.from) return;
  if (!(await isAdmin(ctx, ctx.from.id))) return;
  
  const n = parseInt(ctx.match?.trim() ?? '', 10);
  if (isNaN(n) || n < 10 || n > 1000) {
    await ctx.reply('Provide a number between 10 and 1000.');
    return;
  }
  
  const config = getGroupConfig(ctx.chat.id);
  stmts.upsertConfig.run(ctx.chat.id, config.language, n, config.timeout_hours, config.language, n, config.timeout_hours);
  await ctx.reply(`Minimum intro length set to: ${n} characters`);
});

// /settimeout command (admin)
bot.command('settimeout', async (ctx) => {
  if (!ctx.chat || !ctx.from) return;
  if (!(await isAdmin(ctx, ctx.from.id))) return;
  
  const h = parseInt(ctx.match?.trim() ?? '', 10);
  if (isNaN(h) || h < 1 || h > 168) {
    await ctx.reply('Provide hours between 1 and 168 (1 week).');
    return;
  }
  
  const config = getGroupConfig(ctx.chat.id);
  stmts.upsertConfig.run(ctx.chat.id, config.language, config.min_intro_length, h, config.language, config.min_intro_length, h);
  await ctx.reply(`Timeout set to: ${h} hours`);
});

// ─── Timeout Cleanup ─────────────────────────────────────────────────────────

async function cleanupExpired(): Promise<void> {
  // Get all unique chat IDs from pending users
  const chats = db.prepare('SELECT DISTINCT chat_id FROM pending_users WHERE approved = 0').all() as { chat_id: number }[];
  
  for (const { chat_id } of chats) {
    const config = getGroupConfig(chat_id);
    const cutoff = Math.floor(Date.now() / 1000) - (config.timeout_hours * 3600);
    const expired = stmts.getExpiredUsers.all(cutoff, chat_id) as PendingUser[];
    
    for (const user of expired) {
      try {
        // Warning 1 hour before (approximate)
        const warningCutoff = cutoff + 3600;
        if (user.joined_at > warningCutoff) {
          await bot.api.sendMessage(chat_id, t(config.language, 'timeout_warning', { name: user.first_name }));
          continue;
        }
        
        await bot.api.banChatMember(chat_id, user.user_id);
        await bot.api.unbanChatMember(chat_id, user.user_id);
        stmts.deletePending.run(user.user_id, chat_id);
        logEvent(chat_id, user.user_id, 'timeout_kicked', 'Auto-removed after timeout');
      } catch (err) {
        console.error(`Failed to kick expired user ${user.user_id}:`, err);
      }
    }
  }
}

// Run cleanup every 10 minutes
setInterval(cleanupExpired, 10 * 60 * 1000);

// ─── Start ───────────────────────────────────────────────────────────────────

bot.catch((err) => {
  console.error('Bot error:', err);
});

console.log('🤖 Superteam Gatekeeper Bot starting...');
bot.start({
  allowed_updates: ['message', 'chat_member'],
});
