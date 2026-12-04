const crypto = require('crypto');
const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  AttachmentBuilder,
  MessageFlags
} = require('discord.js');
const storage = require('./storage');
const { sendModLog } = require('./modlog');
const { generateGiveawayResultCanvas } = require('./giveawayCanvas');

// Timer aktif di memori per ID giveaway (max durasi 24 jam aman untuk setTimeout)
const activeTimers = new Map();
// Lock agar giveaway yang sama tidak diproses ganda secara bersamaan
const processingGiveaways = new Set();
// Throttle, serialisasi, & state cache untuk pembaruan pesan publik yang instan dan akurat
const SYNC_COOLDOWN_MS = 1000;
const pendingSyncTimers = new Map();
const syncInFlight = new Set();
const dirtySyncQueue = new Set();
const syncRetryCounts = new Map();
const lastSyncTimestamps = new Map();
const lastSyncedCounts = new Map();
const cachedMessageRefs = new Map();
const startupSyncAttempted = new Set();

const RETENTION_MS = 30 * 24 * 60 * 60 * 1000; // Simpan riwayat 30 hari
const BESTI_MPRUY_ROLE_ID = '1396396538686607410';

async function resolveBestiMpruyRoleId(guild) {
  if (!guild?.roles) return null;

  if (guild.roles.cache?.has(BESTI_MPRUY_ROLE_ID)) {
    return BESTI_MPRUY_ROLE_ID;
  }

  const byName = guild.roles.cache?.find(
    r => r.name && r.name.toLowerCase().includes('besti mpruy')
  );
  if (byName) return byName.id;

  if (typeof guild.roles.fetch === 'function') {
    const fetched = await guild.roles.fetch(BESTI_MPRUY_ROLE_ID).catch(() => null);
    if (fetched) return fetched.id;
  }

  return null;
}

function generateGiveawayId() {
  const timePart = Date.now().toString(36).slice(-3).toUpperCase();
  const randPart = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `${timePart}${randPart}`;
}

function getAllGiveaways() {
  const data = storage.read('giveaways');
  return data && typeof data === 'object' ? data : {};
}

function getGuildGiveaways(guildId) {
  const data = getAllGiveaways();
  return Array.isArray(data[guildId]) ? data[guildId] : [];
}

function findGiveaway(guildId, giveawayId) {
  const data = getAllGiveaways();
  const list = Array.isArray(data[guildId]) ? data[guildId] : [];
  const normalized = String(giveawayId || '').trim().toUpperCase();
  const giveaway = list.find(g => g.id.toUpperCase() === normalized) || null;
  return { data, list, giveaway };
}

function isUserJailed(guildId, userId) {
  const jailData = storage.read('jail');
  return Boolean(jailData?.[guildId]?.[userId]);
}

/**
 * Bangun teks pesan giveaway aktif (tanpa embed, bahasa bersih & ringkas).
 */
function buildActiveContent(giveaway) {
  const endUnix = Math.floor(giveaway.endAt / 1000);
  const lines = [];

  if (giveaway.announcementRoleId) {
    lines.push(`<@&${giveaway.announcementRoleId}>`, '');
  }

  lines.push(`**GIVEAWAY — ${giveaway.prize}**`);

  if (giveaway.description) {
    lines.push(giveaway.description);
  }

  lines.push(
    '',
    `• Pemenang: **${giveaway.winnerCount} orang**`,
    `• Penyelenggara: <@${giveaway.hostId}>`,
    `• Berakhir: <t:${endUnix}:R> (<t:${endUnix}:F>)`,
    `• Peserta: **${giveaway.participants.length}**`,
    `• ID: \`${giveaway.id}\``,
    '',
    '*Cara ikut: klik tombol di bawah 1 kali untuk mendaftar (klik kembali jika ingin membatalkan).*',
    '> ⚠️ **Peringatan:** Dilarang menggunakan multiakun. Peserta yang terbukti memakai lebih dari 1 akun akan didiskualifikasi.',
    '\u200b'
  );

  return lines.join('\n');
}

function buildEndedContent(giveaway, winnerIds) {
  const winnerLine = winnerIds.length > 0
    ? winnerIds.map(id => `<@${id}>`).join(', ')
    : 'Tidak ada peserta yang memenuhi syarat';

  const lines = [
    `**GIVEAWAY SELESAI — ${giveaway.prize}**`,
    '',
    `• Pemenang: ${winnerLine}`,
    `• Penyelenggara: <@${giveaway.hostId}>`,
    `• Total Peserta: **${giveaway.participants.length}**`,
    `• ID: \`${giveaway.id}\``,
    '\u200b'
  ];

  return lines.join('\n');
}

function buildCancelledContent(giveaway, cancelledById) {
  const lines = [
    `**GIVEAWAY DIBATALKAN — ${giveaway.prize}**`,
    '',
    `• Penyelenggara: <@${giveaway.hostId}>`,
    `• Dibatalkan oleh: <@${cancelledById}>`,
    `• Peserta Terdaftar: **${giveaway.participants.length}**`,
    `• ID: \`${giveaway.id}\``,
    '\u200b'
  ];

  return lines.join('\n');
}

function buildGiveawayButtonRow(giveaway) {
  const count = giveaway.participants.length;
  const isActive = giveaway.status === 'active';

  let label = `Ikut Giveaway (${count})`;
  let style = ButtonStyle.Primary;

  if (giveaway.status === 'ended') {
    label = `Giveaway Selesai (${count})`;
    style = ButtonStyle.Secondary;
  } else if (giveaway.status === 'cancelled') {
    label = 'Giveaway Dibatalkan';
    style = ButtonStyle.Secondary;
  }

  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`gw_join_${giveaway.id}`)
      .setLabel(label)
      .setStyle(style)
      .setDisabled(!isActive)
  );
}

/**
 * Perbarui pesan asli giveaway di channel (prioritaskan cache atau edit langsung by ID tanpa butuh ReadMessageHistory).
 */
async function syncGiveawayMessageNow(guild, giveaway, messageHint = null) {
  if (!guild || !giveaway?.channelId || !giveaway?.messageId) return true;
  const key = `${guild.id}_${giveaway.id}`;
  try {
    let msg = (messageHint && messageHint.id === giveaway.messageId)
      ? messageHint
      : null;

    if (!msg) {
      const cachedMsg = cachedMessageRefs.get(key);
      if (cachedMsg && cachedMsg.id === giveaway.messageId) {
        msg = cachedMsg;
      }
    }

    let channel = null;
    if (!msg) {
      channel = guild.channels.cache.get(giveaway.channelId)
        || await guild.channels.fetch(giveaway.channelId).catch(() => null);
      if (!channel) return true;

      msg = channel.messages.cache?.get(giveaway.messageId) || null;
    }

    // Pastikan status giveaway belum berubah selama proses fetch async
    if (giveaway.status === 'active') {
      const { giveaway: latest } = findGiveaway(guild.id, giveaway.id);
      if (!latest || latest.status !== 'active') {
        return true;
      }
    }

    let content;
    if (giveaway.status === 'ended') {
      content = buildEndedContent(giveaway, giveaway.winners || []);
    } else if (giveaway.status === 'cancelled') {
      content = buildCancelledContent(giveaway, giveaway.cancelledBy || giveaway.hostId);
    } else {
      content = buildActiveContent(giveaway);
    }

    const payload = {
      content,
      embeds: [],
      components: [buildGiveawayButtonRow(giveaway)],
      allowedMentions: { parse: [] }
    };

    if (msg) {
      const edited = await msg.edit(payload);
      cachedMessageRefs.set(key, edited || msg);
      return true;
    }

    if (typeof channel.messages?.edit === 'function') {
      // Edit langsung berdasarkan ID pesan tanpa perlu fetch GET / ReadMessageHistory
      const edited = await channel.messages.edit(giveaway.messageId, payload);
      if (edited) cachedMessageRefs.set(key, edited);
      return true;
    }

    const fetchedMsg = await channel.messages.fetch(giveaway.messageId).catch(() => null);
    if (!fetchedMsg) return true;

    const edited = await fetchedMsg.edit(payload);
    cachedMessageRefs.set(key, edited || fetchedMsg);
    return true;
  } catch (err) {
    if (err.code === 10008 || err.code === 10003) {
      cachedMessageRefs.delete(key);
      return true;
    }
    console.warn(`[Giveaway] Gagal update pesan ${giveaway.id}:`, err.message);
    return false;
  }
}

function scheduleMessageSync(guild, giveawayId, options = {}) {
  const { immediate = false, messageHint = null, forceDelayMs = null } = options;
  const key = `${guild.id}_${giveawayId}`;

  if (messageHint && messageHint.id) {
    cachedMessageRefs.set(key, messageHint);
  }

  if (syncInFlight.has(key)) {
    dirtySyncQueue.add(key);
    return;
  }

  if (pendingSyncTimers.has(key)) return;

  const elapsed = Date.now() - (lastSyncTimestamps.get(key) || 0);
  const remainingCooldown = Math.max(0, SYNC_COOLDOWN_MS - elapsed);

  let delayMs;
  if (typeof forceDelayMs === 'number') {
    delayMs = Math.max(0, forceDelayMs);
  } else if (immediate && elapsed >= SYNC_COOLDOWN_MS) {
    delayMs = 0;
  } else {
    delayMs = remainingCooldown;
  }

  const timer = setTimeout(async () => {
    pendingSyncTimers.delete(key);

    const { giveaway } = findGiveaway(guild.id, giveawayId);
    if (!giveaway || giveaway.status !== 'active') {
      dirtySyncQueue.delete(key);
      syncRetryCounts.delete(key);
      return;
    }

    if (syncInFlight.has(key)) {
      dirtySyncQueue.add(key);
      return;
    }

    syncInFlight.add(key);
    const targetCount = giveaway.participants.length;
    let ok = true;
    try {
      ok = await syncGiveawayMessageNow(guild, giveaway, messageHint);
      if (ok) {
        lastSyncTimestamps.set(key, Date.now());
        lastSyncedCounts.set(key, targetCount);
      } else if (!lastSyncedCounts.has(key)) {
        lastSyncedCounts.set(key, -1);
      }
    } finally {
      syncInFlight.delete(key);
    }

    const hadNewClicks = dirtySyncQueue.delete(key);
    const { giveaway: latest } = findGiveaway(guild.id, giveawayId);
    if (!latest || latest.status !== 'active') {
      syncRetryCounts.delete(key);
      return;
    }

    if (ok) {
      syncRetryCounts.delete(key);
      if (hadNewClicks || latest.participants.length !== targetCount) {
        scheduleMessageSync(guild, giveawayId);
      }
    } else {
      const retries = (syncRetryCounts.get(key) || 0) + 1;
      if (retries <= 3) {
        syncRetryCounts.set(key, retries);
        scheduleMessageSync(guild, giveawayId, {
          forceDelayMs: 1500 * retries
        });
      } else {
        syncRetryCounts.delete(key);
      }
    }
  }, delayMs);

  pendingSyncTimers.set(key, timer);
}

function clearGiveawayTimers(guildId, giveawayId) {
  const key = `${guildId}_${giveawayId}`;
  const t = activeTimers.get(key);
  if (t) {
    clearTimeout(t);
    activeTimers.delete(key);
  }
  const syncT = pendingSyncTimers.get(key);
  if (syncT) {
    clearTimeout(syncT);
    pendingSyncTimers.delete(key);
  }
  dirtySyncQueue.delete(key);
  syncRetryCounts.delete(key);
  lastSyncTimestamps.delete(key);
  lastSyncedCounts.delete(key);
  cachedMessageRefs.delete(key);
  startupSyncAttempted.delete(key);
}

/**
 * Jadwalkan eksekusi otomatis saat durasi giveaway berakhir.
 */
function scheduleGiveawayTimeout(client, giveaway) {
  if (!giveaway || giveaway.status !== 'active') return;
  const key = `${giveaway.guildId}_${giveaway.id}`;

  const existing = activeTimers.get(key);
  if (existing) clearTimeout(existing);

  const delayMs = Math.max(0, giveaway.endAt - Date.now());
  const timer = setTimeout(() => {
    activeTimers.delete(key);
    finalizeGiveaway(client, giveaway.guildId, giveaway.id, { triggeredBy: null, isManualEnd: false })
      .catch(err => console.error(`[Giveaway] Error auto-finalize ${giveaway.id}:`, err.message));
  }, delayMs);

  activeTimers.set(key, timer);
}

/**
 * Pengacakan adil (Fisher-Yates dengan crypto.randomInt) + validasi anggota server.
 */
async function pickEligibleWinners(guild, participants, count, excludedIds = []) {
  const excludedSet = new Set(excludedIds);
  const candidates = participants.filter(uid => !excludedSet.has(uid) && !isUserJailed(guild.id, uid));

  // Acak urutan menggunakan crypto.randomInt agar tidak bias
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }

  const winners = [];
  for (const userId of candidates) {
    if (winners.length >= count) break;
    const member = guild.members.cache.get(userId)
      || await guild.members.fetch(userId).catch(() => null);
    if (!member || member.user?.bot) continue;

    winners.push({
      id: member.id,
      displayName: member.displayName || member.user.username,
      username: member.user.username,
      avatarUrl: member.user.displayAvatarURL({ extension: 'png', size: 512 })
    });
  }

  return winners;
}

/**
 * Kirim pengumuman hasil giveaway (atau reroll) ke channel tanpa embed dengan Canvas + tag role Besti Mpruy.
 */
async function sendGiveawayResultAnnouncement({ guild, channel, giveaway, winners, isReroll = false, endedAt = Date.now() }) {
  if (!channel) return;

  const roleId = giveaway.announcementRoleId || await resolveBestiMpruyRoleId(guild);

  if (winners.length > 0) {
    let hostName = 'Admin';
    const hostMember = guild.members.cache.get(giveaway.hostId)
      || await guild.members.fetch(giveaway.hostId).catch(() => null);
    if (hostMember) {
      hostName = hostMember.displayName || hostMember.user.username;
    }

    let canvasBuffer = null;
    try {
      canvasBuffer = await generateGiveawayResultCanvas({
        giveawayId: giveaway.id,
        guildName: guild.name,
        guildIconUrl: guild.iconURL({ extension: 'png', size: 256 }),
        prize: giveaway.prize,
        hostName,
        participantCount: giveaway.participants.length,
        endedAt,
        isReroll,
        winners
      });
    } catch (canvasErr) {
      console.error(`[Giveaway] Gagal render Canvas untuk ${giveaway.id}:`, canvasErr.message);
    }

    const mentions = winners.map(w => `<@${w.id}>`).join(', ');
    const lines = [];
    if (roleId) lines.push(`<@&${roleId}>`, '');
    lines.push(
      isReroll
        ? `**HASIL UNDIAN ULANG GIVEAWAY — ${giveaway.prize}**`
        : `**HASIL GIVEAWAY — ${giveaway.prize}**`,
      isReroll
        ? `Pemenang baru: ${mentions}. Silakan hubungi <@${giveaway.hostId}> untuk konfirmasi klaim hadiah.`
        : `Selamat kepada ${mentions}. Silakan hubungi <@${giveaway.hostId}> untuk konfirmasi klaim hadiah.`
    );

    const fileName = isReroll
      ? `giveaway_reroll_${giveaway.id}.png`
      : `giveaway_result_${giveaway.id}.png`;

    await channel.send({
      content: lines.join('\n'),
      embeds: [],
      files: canvasBuffer ? [new AttachmentBuilder(canvasBuffer, { name: fileName })] : [],
      allowedMentions: {
        roles: roleId ? [roleId] : [],
        users: winners.map(w => w.id)
      },
      ...(giveaway.messageId ? { reply: { messageReference: giveaway.messageId, failIfNotExists: false } } : {})
    }).catch(err => {
      console.error(`[Giveaway] Gagal kirim pengumuman hasil ${giveaway.id}:`, err.message);
    });
    return;
  }

  const emptyLines = [];
  if (roleId) emptyLines.push(`<@&${roleId}>`, '');
  emptyLines.push(
    `**HASIL GIVEAWAY — ${giveaway.prize}**`,
    'Giveaway berakhir tanpa pemenang karena tidak ada peserta yang memenuhi syarat.'
  );

  await channel.send({
    content: emptyLines.join('\n'),
    embeds: [],
    allowedMentions: {
      roles: roleId ? [roleId] : [],
      users: []
    },
    ...(giveaway.messageId ? { reply: { messageReference: giveaway.messageId, failIfNotExists: false } } : {})
  }).catch(() => {});
}

/**
 * Buat giveaway baru dan kirim pesan tanpa embed ke channel target.
 */
async function createGiveaway({ client = null, guild, channel, hostUser, prize, durationHours, winnerCount = 1, description = '' }) {
  const id = generateGiveawayId();
  const now = Date.now();
  const endAt = now + durationHours * 60 * 60 * 1000;
  const announcementRoleId = await resolveBestiMpruyRoleId(guild);

  const giveaway = {
    id,
    guildId: guild.id,
    channelId: channel.id,
    messageId: null,
    hostId: hostUser.id,
    announcementRoleId,
    prize: prize.trim(),
    description: description ? description.trim() : '',
    winnerCount,
    durationHours,
    participants: [],
    winners: [],
    rerolledExcluded: [],
    status: 'active',
    createdAt: now,
    endAt,
    endedAt: null
  };

  const sentMsg = await channel.send({
    content: buildActiveContent(giveaway),
    embeds: [],
    components: [buildGiveawayButtonRow(giveaway)],
    allowedMentions: announcementRoleId
      ? { roles: [announcementRoleId], users: [] }
      : { parse: [] }
  });

  giveaway.messageId = sentMsg.id;

  const data = getAllGiveaways();
  if (!Array.isArray(data[guild.id])) data[guild.id] = [];
  data[guild.id].push(giveaway);
  storage.write('giveaways', data);

  const key = `${guild.id}_${giveaway.id}`;
  cachedMessageRefs.set(key, sentMsg);
  lastSyncedCounts.set(key, 0);

  if (client) {
    scheduleGiveawayTimeout(client, giveaway);
    await sendModLog(guild, client, {
      action: 'GIVEAWAY_CREATE',
      moderator: hostUser,
      details:
        `Giveaway \`${giveaway.id}\` dibuat di <#${channel.id}>.\n` +
        `• Hadiah: ${giveaway.prize}\n` +
        `• Durasi: ${durationHours} jam\n` +
        `• Jumlah Pemenang: ${winnerCount}`
    }).catch(() => {});
  }

  return { giveaway, message: sentMsg };
}

/**
 * Selesaikan giveaway (otomatis maupun lewat /giveaway end), undi pemenang, dan kirim Canvas hasil tanpa embed.
 */
async function finalizeGiveaway(client, guildId, giveawayId, { triggeredBy = null, isManualEnd = false } = {}) {
  const lockKey = `${guildId}_${giveawayId.toUpperCase()}`;
  if (processingGiveaways.has(lockKey)) {
    return { success: false, reason: 'ALREADY_PROCESSING' };
  }

  processingGiveaways.add(lockKey);
  try {
    const { data, giveaway } = findGiveaway(guildId, giveawayId);
    if (!giveaway) return { success: false, reason: 'NOT_FOUND' };
    if (giveaway.status === 'ended') return { success: false, reason: 'ALREADY_ENDED' };
    if (giveaway.status === 'cancelled') return { success: false, reason: 'CANCELLED' };
    if (giveaway.status !== 'active') return { success: false, reason: 'NOT_ACTIVE' };

    clearGiveawayTimers(guildId, giveaway.id);

    giveaway.status = 'drawing';
    storage.write('giveaways', data);

    const guild = client.guilds.cache.get(guildId)
      || await client.guilds.fetch(guildId).catch(() => null);
    if (!guild) {
      giveaway.status = 'ended';
      giveaway.endedAt = Date.now();
      storage.write('giveaways', data);
      return { success: false, reason: 'GUILD_NOT_FOUND' };
    }

    const pickedWinners = await pickEligibleWinners(
      guild,
      giveaway.participants || [],
      giveaway.winnerCount || 1
    );

    const endedAt = Date.now();
    giveaway.status = 'ended';
    giveaway.endedAt = endedAt;
    giveaway.winners = pickedWinners.map(w => w.id);
    storage.write('giveaways', data);

    // Update pesan giveaway awal
    await syncGiveawayMessageNow(guild, giveaway);

    // Kirim pengumuman hasil ke channel (tanpa embed, menggunakan Canvas jika ada pemenang)
    const channel = guild.channels.cache.get(giveaway.channelId)
      || await guild.channels.fetch(giveaway.channelId).catch(() => null);

    await sendGiveawayResultAnnouncement({
      guild,
      channel,
      giveaway,
      winners: pickedWinners,
      isReroll: false,
      endedAt
    });

    await sendModLog(guild, client, {
      action: 'GIVEAWAY_END',
      moderator: triggeredBy || client.user,
      details:
        `Giveaway \`${giveaway.id}\` selesai${isManualEnd ? ' (diakhiri manual)' : ' (otomatis)'}.\n` +
        `• Hadiah: ${giveaway.prize}\n` +
        `• Total Peserta: ${giveaway.participants.length}\n` +
        `• Pemenang: ${pickedWinners.length > 0 ? pickedWinners.map(w => `<@${w.id}>`).join(', ') : 'Tidak ada'}`
    }).catch(() => {});

    return { success: true, giveaway, winners: pickedWinners };
  } finally {
    processingGiveaways.delete(lockKey);
  }
}

/**
 * Batalkan giveaway aktif dan nonaktifkan tombolnya.
 */
async function cancelGiveaway(client, guildId, giveawayId, actorUser) {
  const lockKey = `${guildId}_${giveawayId.toUpperCase()}`;
  if (processingGiveaways.has(lockKey)) {
    return { success: false, reason: 'ALREADY_PROCESSING' };
  }

  processingGiveaways.add(lockKey);
  try {
    const { data, giveaway } = findGiveaway(guildId, giveawayId);
    if (!giveaway) return { success: false, reason: 'NOT_FOUND' };
    if (giveaway.status === 'ended') return { success: false, reason: 'ALREADY_ENDED' };
    if (giveaway.status === 'cancelled') return { success: false, reason: 'ALREADY_CANCELLED' };
    if (giveaway.status !== 'active') return { success: false, reason: 'NOT_ACTIVE' };

    clearGiveawayTimers(guildId, giveaway.id);

    giveaway.status = 'cancelled';
    giveaway.endedAt = Date.now();
    giveaway.cancelledBy = actorUser.id;
    storage.write('giveaways', data);

    const guild = client.guilds.cache.get(guildId)
      || await client.guilds.fetch(guildId).catch(() => null);

    if (guild) {
      await syncGiveawayMessageNow(guild, giveaway);

      await sendModLog(guild, client, {
        action: 'GIVEAWAY_CANCEL',
        moderator: actorUser,
        details:
          `Giveaway \`${giveaway.id}\` dibatalkan.\n` +
          `• Hadiah: ${giveaway.prize}\n` +
          `• Peserta Terdaftar: ${giveaway.participants.length}`
      }).catch(() => {});
    }

    return { success: true, giveaway };
  } finally {
    processingGiveaways.delete(lockKey);
  }
}

/**
 * Undi ulang pemenang untuk giveaway yang sudah selesai.
 */
async function rerollGiveaway(client, guildId, giveawayId, rerollCount = null, actorUser) {
  const lockKey = `${guildId}_${giveawayId.toUpperCase()}`;
  if (processingGiveaways.has(lockKey)) {
    return { success: false, reason: 'ALREADY_PROCESSING' };
  }

  processingGiveaways.add(lockKey);
  try {
    const { data, giveaway } = findGiveaway(guildId, giveawayId);
    if (!giveaway) return { success: false, reason: 'NOT_FOUND' };
    if (giveaway.status !== 'ended') return { success: false, reason: 'NOT_ENDED' };

    const guild = client.guilds.cache.get(guildId)
      || await client.guilds.fetch(guildId).catch(() => null);
    if (!guild) return { success: false, reason: 'GUILD_NOT_FOUND' };

    const excludedIds = Array.from(new Set([
      ...(giveaway.winners || []),
      ...(giveaway.rerolledExcluded || [])
    ]));

    const targetCount = rerollCount || giveaway.winnerCount || 1;
    const newWinners = await pickEligibleWinners(
      guild,
      giveaway.participants || [],
      targetCount,
      excludedIds
    );

    if (newWinners.length === 0) {
      return { success: false, reason: 'NO_REMAINING_CANDIDATES' };
    }

    giveaway.rerolledExcluded = excludedIds;
    giveaway.winners = newWinners.map(w => w.id);
    storage.write('giveaways', data);

    await syncGiveawayMessageNow(guild, giveaway);

    const channel = guild.channels.cache.get(giveaway.channelId)
      || await guild.channels.fetch(giveaway.channelId).catch(() => null);

    await sendGiveawayResultAnnouncement({
      guild,
      channel,
      giveaway,
      winners: newWinners,
      isReroll: true,
      endedAt: Date.now()
    });

    await sendModLog(guild, client, {
      action: 'GIVEAWAY_REROLL',
      moderator: actorUser,
      details:
        `Giveaway \`${giveaway.id}\` diundi ulang.\n` +
        `• Hadiah: ${giveaway.prize}\n` +
        `• Pemenang Baru: ${newWinners.map(w => `<@${w.id}>`).join(', ')}`
    }).catch(() => {});

    return { success: true, giveaway, winners: newWinners };
  } finally {
    processingGiveaways.delete(lockKey);
  }
}

/**
 * Handler tombol interaksi giveaway (Join tanpa double + Batal Partisipasi ephemeral).
 */
async function handleGiveawayButton(interaction) {
  const guild = interaction.guild;
  if (!guild) return;

  const isJoin = interaction.customId.startsWith('gw_join_');
  const isLeave = interaction.customId.startsWith('gw_leave_');
  const isStay = interaction.customId.startsWith('gw_stay_');
  if (!isJoin && !isLeave && !isStay) return;

  const giveawayId = interaction.customId.replace(/^gw_(?:join|leave|stay)_/, '');
  const userId = interaction.user.id;
  const { data, giveaway } = findGiveaway(guild.id, giveawayId);

  if (!giveaway) {
    return interaction.reply({
      content: 'Data giveaway ini tidak ditemukan.',
      flags: MessageFlags.Ephemeral
    });
  }

  if (giveaway.status !== 'active' || Date.now() >= giveaway.endAt) {
    if (isLeave || isStay) {
      return interaction.update({
        content: 'Giveaway ini sudah berakhir atau dibatalkan.',
        components: []
      });
    }
    return interaction.reply({
      content: 'Giveaway ini sudah berakhir atau dibatalkan.',
      flags: MessageFlags.Ephemeral
    });
  }

  if (isStay) {
    const stillRegistered = giveaway.participants.includes(userId);
    return interaction.update({
      content: stillRegistered
        ? `Partisipasi kamu dalam giveaway **${giveaway.prize}** tetap aktif.`
        : 'Kamu belum terdaftar dalam giveaway ini.',
      components: []
    });
  }

  if (isJoin) {
    const key = `${guild.id}_${giveaway.id}`;
    if (interaction.message && interaction.message.id === giveaway.messageId) {
      cachedMessageRefs.set(key, interaction.message);
    }

    if (isUserJailed(guild.id, userId)) {
      return interaction.reply({
        content: 'Akun kamu sedang dalam status penahanan sehingga tidak dapat mengikuti giveaway.',
        flags: MessageFlags.Ephemeral
      });
    }

    if (giveaway.participants.includes(userId)) {
      const confirmCancelRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId(`gw_leave_${giveaway.id}`)
          .setLabel('Ya, Batalkan')
          .setStyle(ButtonStyle.Danger),
        new ButtonBuilder()
          .setCustomId(`gw_stay_${giveaway.id}`)
          .setLabel('Tidak, Tetap Ikut')
          .setStyle(ButtonStyle.Secondary)
      );

      return interaction.reply({
        content:
          `Kamu sudah terdaftar dalam giveaway **${giveaway.prize}** (ID: \`${giveaway.id}\`).\n` +
          `Apakah kamu ingin membatalkan partisipasi?`,
        components: [confirmCancelRow],
        flags: MessageFlags.Ephemeral
      });
    }

    giveaway.participants.push(userId);
    storage.write('giveaways', data);

    const confirmContent =
      `Partisipasi kamu dalam giveaway **${giveaway.prize}** telah tercatat.\n\n` +
      `> ⚠️ **Peringatan:** Dilarang menggunakan multiakun. Peserta yang terbukti memakai lebih dari 1 akun akan didiskualifikasi.`;

    const now = Date.now();
    const lastSync = lastSyncTimestamps.get(key) || 0;
    const canDirectUpdate = !syncInFlight.has(key)
      && !pendingSyncTimers.has(key)
      && (now - lastSync) >= SYNC_COOLDOWN_MS;

    if (canDirectUpdate) {
      syncInFlight.add(key);
      const targetCount = giveaway.participants.length;
      const content = buildActiveContent(giveaway);
      const components = [buildGiveawayButtonRow(giveaway)];
      let updateSucceeded = false;

      try {
        await interaction.update({
          content,
          embeds: [],
          components,
          allowedMentions: { parse: [] }
        });
        updateSucceeded = true;
        lastSyncTimestamps.set(key, Date.now());
        lastSyncedCounts.set(key, targetCount);
        syncRetryCounts.delete(key);
      } catch (updateErr) {
        if (!lastSyncedCounts.has(key)) {
          lastSyncedCounts.set(key, -1);
        }
        console.warn(`[Giveaway] Direct interaction.update gagal untuk ${giveaway.id}:`, updateErr.message);
      } finally {
        syncInFlight.delete(key);
      }

      const hadNewClicks = dirtySyncQueue.delete(key);
      const { giveaway: latest } = findGiveaway(guild.id, giveaway.id);
      if (latest && latest.status === 'active') {
        if (!updateSucceeded) {
          scheduleMessageSync(guild, giveaway.id, {
            immediate: true,
            messageHint: interaction.message || null
          });
        } else if (hadNewClicks || latest.participants.length !== targetCount) {
          scheduleMessageSync(guild, giveaway.id, {
            messageHint: interaction.message || null
          });
        }
      }

      if (interaction.replied || interaction.deferred) {
        return interaction.followUp({
          content: confirmContent,
          flags: MessageFlags.Ephemeral
        }).catch(() => {});
      }
      return interaction.reply({
        content: confirmContent,
        flags: MessageFlags.Ephemeral
      }).catch(() => {});
    }

    scheduleMessageSync(guild, giveaway.id, {
      messageHint: interaction.message || null
    });

    return interaction.reply({
      content: confirmContent,
      flags: MessageFlags.Ephemeral
    });
  }

  // Handle gw_leave_
  const idx = giveaway.participants.indexOf(userId);
  if (idx === -1) {
    return interaction.update({
      content: 'Kamu sudah tidak terdaftar dalam giveaway ini.',
      components: []
    });
  }

  giveaway.participants.splice(idx, 1);
  storage.write('giveaways', data);
  scheduleMessageSync(guild, giveaway.id, { immediate: true });

  return interaction.update({
    content: `Partisipasi kamu dalam giveaway **${giveaway.prize}** telah dibatalkan.`,
    components: []
  });
}

/**
 * Verifikasi dan sinkronkan pesan giveaway aktif bila jumlah peserta atau format pesan belum sesuai data tersimpan.
 */
async function verifyAndSyncActiveMessage(client, guildId, gw) {
  const key = `${guildId}_${gw.id}`;
  startupSyncAttempted.add(key);

  if (syncInFlight.has(key) || pendingSyncTimers.has(key)) return;

  try {
    const guild = client.guilds.cache.get(guildId)
      || await client.guilds.fetch(guildId).catch(() => null);
    if (!guild || !gw.channelId || !gw.messageId) return;

    const channel = guild.channels.cache.get(gw.channelId)
      || await guild.channels.fetch(gw.channelId).catch(() => null);
    if (!channel) return;

    const msg = cachedMessageRefs.get(key)
      || channel.messages.cache?.get(gw.messageId)
      || await channel.messages.fetch(gw.messageId).catch(() => null);

    if (msg) {
      cachedMessageRefs.set(key, msg);
    }

    const { giveaway: latest } = findGiveaway(guildId, gw.id);
    if (!latest || latest.status !== 'active') return;
    if (syncInFlight.has(key) || pendingSyncTimers.has(key)) return;

    const expectedCount = latest.participants.length;
    const countMatch = typeof msg?.content === 'string'
      ? msg.content.match(/•\s*Peserta:\s*\*\*(\d+)\*\*/)
      : null;
    const displayedCount = countMatch ? Number(countMatch[1]) : null;
    const buttonLabel = msg?.components?.[0]?.components?.[0]?.label || null;
    const expectedLabel = `Ikut Giveaway (${expectedCount})`;
    const hasInstruction = typeof msg?.content === 'string' && msg.content.includes('*Cara ikut:');
    const hasMultiAccountAlert = typeof msg?.content === 'string' && msg.content.includes('Dilarang menggunakan multiakun');

    // Jika pesan belum bisa di-fetch (mis. tanpa ReadMessageHistory) atau tampilannya tertinggal, sinkronkan langsung
    if (!msg || displayedCount !== expectedCount || buttonLabel !== expectedLabel || !hasInstruction || !hasMultiAccountAlert) {
      syncInFlight.add(key);
      let ok = false;
      try {
        ok = await syncGiveawayMessageNow(guild, latest, msg || null);
        if (ok) {
          lastSyncTimestamps.set(key, Date.now());
          lastSyncedCounts.set(key, expectedCount);
        } else if (!lastSyncedCounts.has(key)) {
          lastSyncedCounts.set(key, -1);
        }
      } finally {
        syncInFlight.delete(key);
      }

      const hadNewClicks = dirtySyncQueue.delete(key);
      const { giveaway: afterSync } = findGiveaway(guildId, gw.id);
      if (afterSync && afterSync.status === 'active') {
        if (!ok || hadNewClicks || afterSync.participants.length !== expectedCount) {
          scheduleMessageSync(guild, gw.id, { messageHint: msg || null });
        }
      }
    } else {
      lastSyncedCounts.set(key, expectedCount);
    }
  } catch (err) {
    console.warn(`[Giveaway Startup] Gagal verifikasi pesan ${gw.id}:`, err.message);
  }
}

/**
 * Inisialisasi seluruh giveaway aktif saat bot startup (recovery jika sempat offline).
 */
async function initGiveawayScheduler(client) {
  const data = getAllGiveaways();
  let modified = false;

  for (const [guildId, list] of Object.entries(data)) {
    if (!Array.isArray(list)) continue;

    for (const gw of list) {
      if (gw.status === 'drawing') {
        gw.status = 'active';
        modified = true;
      }

      if (gw.status === 'active') {
        if (Date.now() >= gw.endAt) {
          await finalizeGiveaway(client, guildId, gw.id, { isManualEnd: false }).catch(err => {
            console.error(`[Giveaway Startup] Gagal proses ${gw.id}:`, err.message);
          });
        } else {
          scheduleGiveawayTimeout(client, gw);
        }
      }
    }
  }

  if (modified) {
    storage.write('giveaways', data);
  }

  // Sinkronkan pesan giveaway aktif yang tertinggal saat bot sempat offline/restart
  const refreshed = getAllGiveaways();
  for (const [guildId, list] of Object.entries(refreshed)) {
    if (!Array.isArray(list)) continue;
    for (const gw of list) {
      if (gw.status === 'active' && Date.now() < gw.endAt) {
        await verifyAndSyncActiveMessage(client, guildId, gw);
      }
    }
  }
}

/**
 * Pemeriksaan berkala tiap menit (backup dari setTimeout + sinkronisasi pesan tertinggal + pembersihan riwayat lama).
 */
async function checkGiveawaysScheduler(client) {
  const data = getAllGiveaways();
  const now = Date.now();
  let cleaned = false;

  for (const [guildId, list] of Object.entries(data)) {
    if (!Array.isArray(list)) continue;

    for (const gw of list) {
      if (gw.status !== 'active') continue;

      if (now >= gw.endAt) {
        await finalizeGiveaway(client, guildId, gw.id, { isManualEnd: false }).catch(err => {
          console.error(`[Giveaway Scheduler] Gagal proses ${gw.id}:`, err.message);
        });
        continue;
      }

      const key = `${guildId}_${gw.id}`;
      const lastCount = lastSyncedCounts.get(key);
      if (typeof lastCount === 'number' && lastCount !== gw.participants.length) {
        if (!syncInFlight.has(key) && !pendingSyncTimers.has(key)) {
          const guild = client.guilds.cache.get(guildId)
            || await client.guilds.fetch(guildId).catch(() => null);
          if (guild) {
            scheduleMessageSync(guild, gw.id, { immediate: true });
          }
        }
      } else if (!startupSyncAttempted.has(key)) {
        await verifyAndSyncActiveMessage(client, guildId, gw);
      }
    }

    const retained = list.filter(gw => {
      if (gw.status === 'active' || gw.status === 'drawing') return true;
      const refTime = gw.endedAt || gw.endAt || gw.createdAt || now;
      return now - refTime < RETENTION_MS;
    });

    if (retained.length !== list.length) {
      for (const gw of list) {
        if (!retained.includes(gw)) {
          clearGiveawayTimers(guildId, gw.id);
        }
      }
      data[guildId] = retained;
      cleaned = true;
    }
  }

  if (cleaned) {
    storage.write('giveaways', data);
  }
}

module.exports = {
  getGuildGiveaways,
  findGiveaway,
  createGiveaway,
  finalizeGiveaway,
  cancelGiveaway,
  rerollGiveaway,
  handleGiveawayButton,
  scheduleGiveawayTimeout,
  initGiveawayScheduler,
  checkGiveawaysScheduler
};
