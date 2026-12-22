const storage = require('./storage');
const { generateStreakBanner, generateStreakLeaderboardBanner, getStreakTier, isMilestoneDay, isMilestoneRoleTagDay } = require('./streakCanvas');
const { AttachmentBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder } = require('discord.js');

// Dedicated Leaderboard Channel & Milestone Role Configuration
const STREAK_LEADERBOARD_GUILD_ID = '1396245234693963878';
const STREAK_LEADERBOARD_CHANNEL_ID = '1563045564021608548';
const STREAK_MILESTONE_ROLE_ID = '1396396538686607410'; // Role pengumuman mirip everyone

// In-memory concurrency locks & debounce timers per guild
const _leaderboardUpdateQueues = new Map();
const _debouncedRefreshTimers = new Map();

/**
 * Buat pair key unik & konsisten terlepas dari urutan user
 */
function getPairKey(user1Id, user2Id) {
  return [user1Id, user2Id].sort().join('_');
}

/**
 * Ambil tanggal dan waktu otomatis berdasarkan Waktu Indonesia Barat (WIB / UTC+7).
 */
function getTimezoneInfo() {
  const offsetHours = 7; // WIB (UTC+7)

  const nowUTC = new Date();
  const localTime = new Date(nowUTC.getTime() + offsetHours * 60 * 60 * 1000);

  const year = localTime.getUTCFullYear();
  const month = String(localTime.getUTCMonth() + 1).padStart(2, '0');
  const day = String(localTime.getUTCDate()).padStart(2, '0');
  const hour = localTime.getUTCHours();
  const minute = localTime.getUTCMinutes();

  const todayStr = `${year}-${month}-${day}`;
  const yearMonth = `${year}-${month}`;

  // Hitung kemarin
  const yesterday = new Date(localTime.getTime() - 24 * 60 * 60 * 1000);
  const yYear = yesterday.getUTCFullYear();
  const yMonth = String(yesterday.getUTCMonth() + 1).padStart(2, '0');
  const yDay = String(yesterday.getUTCDate()).padStart(2, '0');
  const yesterdayStr = `${yYear}-${yMonth}-${yDay}`;

  return {
    timezone: 'WIB',
    offsetHours: 7,
    todayStr,
    yesterdayStr,
    yearMonth,
    hour,
    minute
  };
}

/**
 * Baca semua streaks dari storage
 */
function getAllStreaks() {
  return storage.read('streaks') || {};
}

/**
 * Simpan seluruh objek streaks ke storage
 */
function saveAllStreaks(data) {
  storage.write('streaks', data);
}

/**
 * Dapatkan data streak spesifik antara dua user
 */
function getStreak(user1Id, user2Id) {
  const streaks = getAllStreaks();
  const pairKey = getPairKey(user1Id, user2Id);
  return streaks[pairKey] || null;
}

/**
 * Dapatkan seluruh streak milik seorang user
 */
function getUserStreaks(userId) {
  const streaks = getAllStreaks();
  const results = [];
  for (const item of Object.values(streaks)) {
    if (item.user1Id === userId || item.user2Id === userId) {
      results.push(item);
    }
  }
  return results;
}

/**
 * Cek dan perbarui kuota 5x pemulihan bulanan per pasangan
 */
function getMonthlyRevives(streak, currentYearMonth) {
  if (streak.lastReviveMonth !== currentYearMonth) {
    streak.monthlyRevivesLeft = 5;
    streak.lastReviveMonth = currentYearMonth;
  }
  if (streak.monthlyRevivesLeft === undefined || streak.monthlyRevivesLeft === null) {
    streak.monthlyRevivesLeft = 5;
  }
  return streak.monthlyRevivesLeft;
}

/**
 * Berikan benefit Stardust & Tiket Gacha ke user
 */
function awardStreakRewards(guildId, userId, streakDays, isRevive = false, isMilestone = false) {
  try {
    const gachaData = storage.read('gacha_data') || {};
    if (!gachaData[guildId]) gachaData[guildId] = {};
    if (!gachaData[guildId][userId]) {
      gachaData[guildId][userId] = {
        tickets: 3,
        stardust: 50,
        pulls: 0,
        pityEpic: 0,
        pityLegendary: 0,
        lastDaily: 0,
        streak: 0,
        inventory: [],
        badges: [],
        titles: []
      };
    }

    const tier = getStreakTier(streakDays);
    let dust = 30 + (tier.id - 1) * 20;
    let tickets = Math.min(5, Math.floor(1 + (tier.id - 1) * 0.7));

    if (isRevive) {
      dust += 75;
      tickets += 1;
    }

    if (isMilestone) {
      dust += 500; // Bonus Jackpot Milestone Spesial
      tickets += 5;
    }

    const u = gachaData[guildId][userId];
    u.stardust = (u.stardust || 0) + dust;
    u.tickets = (u.tickets || 0) + tickets;
    storage.write('gacha_data', gachaData);

    return { dust, tickets };
  } catch (err) {
    console.warn('[Streak Reward] Gagal memberikan reward:', err.message);
    return { dust: 0, tickets: 0 };
  }
}

/**
 * Buat undangan streak baru
 */
function createInvite({ guildId, inviterId, targetId, channelId = null }) {
  const streaks = getAllStreaks();
  const pairKey = getPairKey(inviterId, targetId);

  if (streaks[pairKey] && streaks[pairKey].status === 'active') {
    return { success: false, reason: 'ALREADY_ACTIVE', streak: streaks[pairKey] };
  }

  const tzInfo = getTimezoneInfo();

  const newStreak = {
    pairKey,
    guildId,
    user1Id: inviterId,
    user2Id: targetId,
    targetUserId: targetId,
    timezone: 'WIB',
    streakCount: 0,
    previousStreakCount: 0,
    highestStreak: 0,
    status: 'pending',
    invitedBy: inviterId,
    createdAt: Date.now(),
    lastChannelId: channelId,
    lastLitDate: null,
    todayInitiatorId: null,
    todayInitiatedDate: null,
    remindedToday: false,
    monthlyRevivesLeft: 5,
    lastReviveMonth: tzInfo.yearMonth,
    user1Chats: 0,
    user2Chats: 0,
    totalPairMessages: 0
  };

  streaks[pairKey] = newStreak;
  saveAllStreaks(streaks);
  return { success: true, streak: newStreak };
}

/**
 * Konfirmasi penerimaan undangan streak.
 * Saat diterima, api langsung RESMI MENYALA di Hari ke-1 (tanpa perlu chat lagi hari ini),
 * reward harian langsung diberikan, dan banner Hari ke-1 langsung dirender.
 */
async function acceptInvite(pairKey, acceptingUserId, guild = null, client = null) {
  const streaks = getAllStreaks();
  const streak = streaks[pairKey];

  if (!streak) return { success: false, reason: 'NOT_FOUND' };
  if (streak.status === 'active') return { success: false, reason: 'ALREADY_ACTIVE' };

  const targetUserId = streak.targetUserId || (streak.invitedBy === streak.user1Id ? streak.user2Id : streak.user1Id);

  // Verifikasi hanya orang yang diajak / diundang yang boleh menerima
  if (acceptingUserId !== targetUserId) {
    if (streak.invitedBy === acceptingUserId) {
      return { success: false, reason: 'CANNOT_ACCEPT_OWN', targetUserId };
    }
    return { success: false, reason: 'NOT_INVITED_USER', targetUserId };
  }

  const tzInfo = getTimezoneInfo();

  streak.status = 'active';
  streak.startDate = Date.now();
  streak.streakCount = 1; // Langsung Hari ke-1!
  streak.highestStreak = Math.max(streak.highestStreak || 0, 1);
  streak.previousStreakCount = 0;
  streak.lastLitDate = tzInfo.todayStr; // Langsung menyala hari ini!
  streak.lastLitTime = Date.now();
  streak.todayInitiatorId = null;
  streak.todayInitiatedDate = null;
  streak.remindedToday = false;
  streak.monthlyRevivesLeft = 5;
  streak.lastReviveMonth = tzInfo.yearMonth;
  streak.user1Chats = streak.user1Chats || 0;
  streak.user2Chats = streak.user2Chats || 0;
  streak.totalPairMessages = streak.totalPairMessages || 0;

  // Berikan reward harian awal untuk kedua belah pihak
  const reward1 = awardStreakRewards(streak.guildId, streak.user1Id, 1, false, false);
  const reward2 = awardStreakRewards(streak.guildId, streak.user2Id, 1, false, false);

  saveAllStreaks(streaks);

  // Perbarui leaderboard jika client tersedia
  if (client) {
    updateLiveStreakLeaderboard(client, streak.guildId).catch(() => { });
  }

  // Render canvas banner Hari ke-1 jika guild tersedia
  let bannerBuffer = null;
  if (guild) {
    try {
      const member1 = await guild.members.fetch(streak.user1Id).catch(() => null);
      const member2 = await guild.members.fetch(streak.user2Id).catch(() => null);

      const u1Name = member1?.displayName || member1?.user?.username || 'User 1';
      const u1Tag = member1?.user?.username || 'user1';
      const u1Avatar = member1?.user?.displayAvatarURL({ extension: 'png', size: 128 });

      const u2Name = member2?.displayName || member2?.user?.username || 'User 2';
      const u2Tag = member2?.user?.username || 'user2';
      const u2Avatar = member2?.user?.displayAvatarURL({ extension: 'png', size: 128 });

      bannerBuffer = await generateStreakBanner({
        days: 1,
        user1: { name: u1Name, tag: u1Tag, avatarUrl: u1Avatar, chatCount: streak.user1Chats || 0 },
        user2: { name: u2Name, tag: u2Tag, avatarUrl: u2Avatar, chatCount: streak.user2Chats || 0 },
        totalPairChats: streak.totalPairMessages || 0,
        timezone: 'WIB',
        statusText: 'HARI INI RESMI MENYALA • RESET 00:00 WIB'
      });
    } catch (bErr) {
      console.warn('[Streak Banner Day 1] Gagal generate:', bErr.message);
    }
  }

  return { success: true, streak, reward: reward1, bannerBuffer };
}

/**
 * Tolak atau batalkan undangan streak
 */
function declineInvite(pairKey, userId = null) {
  const streaks = getAllStreaks();
  const streak = streaks[pairKey];
  if (!streak || streak.status !== 'pending') return { success: false, reason: 'NOT_FOUND' };

  const targetUserId = streak.targetUserId || (streak.invitedBy === streak.user1Id ? streak.user2Id : streak.user1Id);
  if (userId && userId !== targetUserId && userId !== streak.invitedBy) {
    return { success: false, reason: 'UNAUTHORIZED', targetUserId };
  }

  delete streaks[pairKey];
  saveAllStreaks(streaks);
  return { success: true, targetUserId, invitedBy: streak.invitedBy };
}

/**
 * Akhiri/putus koneksi streak
 */
function endStreak(pairKey) {
  const streaks = getAllStreaks();
  if (streaks[pairKey]) {
    delete streaks[pairKey];
    saveAllStreaks(streaks);
    return true;
  }
  return false;
}

/**
 * Hapus seluruh koneksi streak milik seorang user (misal saat member keluar/kick/ban dari server)
 */
function removeUserStreaks(userId, guildId = null) {
  if (!userId) return { removedCount: 0, removedPairs: [] };
  const streaks = getAllStreaks();
  const removedPairs = [];

  for (const [pairKey, s] of Object.entries(streaks)) {
    if (!s) continue;
    const isParticipant = s.user1Id === userId || s.user2Id === userId;
    const sameGuild = !guildId || !s.guildId || s.guildId === guildId;
    if (isParticipant && sameGuild) {
      removedPairs.push(pairKey);
      delete streaks[pairKey];
    }
  }

  if (removedPairs.length > 0) {
    saveAllStreaks(streaks);
  }

  return { removedCount: removedPairs.length, removedPairs };
}

/**
 * Hitung jumlah hari streak efektif untuk keperluan peringkat
 */
function getEffectiveStreakDays(streak) {
  if (!streak) return 0;
  return streak.status === 'active'
    ? (streak.streakCount || 0)
    : (streak.previousStreakCount || streak.streakCount || 0);
}

/**
 * Ambil daftar streak terurut untuk papan peringkat global.
 * Urutan prioritas:
 * 1. Hari Streak tertinggi
 * 2. Total Pesan Pasangan terbanyak (penentu Top 1 saat hari sama)
 * 3. Status Aktif lebih prioritas daripada Padam
 * 4. Sudah menyala hari ini
 * 5. Koneksi lebih awal dibuat
 */
function getRankedStreaks(guildId = STREAK_LEADERBOARD_GUILD_ID) {
  const tzInfo = getTimezoneInfo();
  const list = Object.values(getAllStreaks()).filter(
    s => (s.guildId === guildId || !guildId || s.guildId === STREAK_LEADERBOARD_GUILD_ID) &&
      (s.status === 'active' || s.status === 'broken')
  );

  list.sort((a, b) => {
    const daysDiff = getEffectiveStreakDays(b) - getEffectiveStreakDays(a);
    if (daysDiff !== 0) return daysDiff;

    const msgDiff = (b.totalPairMessages || 0) - (a.totalPairMessages || 0);
    if (msgDiff !== 0) return msgDiff;

    const activeDiff = (b.status === 'active' ? 1 : 0) - (a.status === 'active' ? 1 : 0);
    if (activeDiff !== 0) return activeDiff;

    const litDiff = (b.lastLitDate === tzInfo.todayStr ? 1 : 0) - (a.lastLitDate === tzInfo.todayStr ? 1 : 0);
    if (litDiff !== 0) return litDiff;

    return (a.startDate || a.createdAt || 0) - (b.startDate || b.createdAt || 0);
  });

  return list;
}

/**
 * Ambil metadata status hari ini untuk keperluan tampilan Canvas & Dropdown
 */
function getStreakStatusMeta(streak, tzInfo = getTimezoneInfo()) {
  const isLitToday = streak.lastLitDate === tzInfo.todayStr;
  if (streak.status === 'broken') {
    return { type: 'broken', label: 'API PADAM', badge: '[!] Padam (Bisa Dipulihkan)' };
  }
  if (isLitToday) {
    return { type: 'lit', label: 'MENYALA HARI INI', badge: '[✓] Menyala Hari Ini' };
  }
  if (streak.todayInitiatedDate === tzInfo.todayStr && streak.todayInitiatorId) {
    return { type: 'waiting', label: 'MENUNGGU BALAS', badge: '[•] Menunggu Balasan Partner' };
  }
  return { type: 'unlit', label: 'BELUM MENYALA', badge: '[-] Belum Menyala Hari Ini' };
}

/**
 * Bangun Select Menu Dropdown untuk melihat keseluruhan Top 10 atau Posisi Pribadi
 */
function buildStreakLeaderboardViewMenu(customId = 'streak_lb_view') {
  const selectMenu = new StringSelectMenuBuilder()
    .setCustomId(customId)
    .setPlaceholder('◈ Pilih Menu — Lihat Top 10 Lengkap atau Posisi Saya')
    .addOptions(
      {
        label: 'Lihat Keseluruhan Top 10 Global',
        description: 'Tampilkan peringkat #1 s/d #10 lengkap beserta hari & jumlah pesan',
        value: 'all_top10'
      },
      {
        label: 'Cek Peringkat Streak Saya',
        description: 'Lihat posisi peringkat global kamu & selisih menuju Top 3',
        value: 'my_rank'
      }
    );

  return new ActionRowBuilder().addComponents(selectMenu);
}

/**
 * Helper ambil profil member (nama, tag, avatarUrl) secara aman dengan fallback client.users
 */
async function resolveMemberVisual(guild, client, userId, fallbackLabel = 'Partner') {
  const member = guild
    ? (guild.members.cache.get(userId) || await guild.members.fetch(userId).catch(() => null))
    : null;
  const userObj = member?.user || (client
    ? (client.users.cache.get(userId) || await client.users.fetch(userId).catch(() => null))
    : null);

  return {
    name: member?.displayName || userObj?.globalName || userObj?.username || fallbackLabel,
    tag: userObj?.username || fallbackLabel.toLowerCase().replace(/\s+/g, ''),
    avatarUrl: userObj?.displayAvatarURL?.({ extension: 'png', size: 128 }) || null
  };
}

/**
 * Bangun payload lengkap pesan Leaderboard Global Top 3 (Canvas 1920x1080 Full-Width + Dropdown Top 10)
 */
async function buildTop3LeaderboardPayload(client, guildId = STREAK_LEADERBOARD_GUILD_ID, { includeLiveChannelButton = false } = {}) {
  const tzInfo = getTimezoneInfo();
  const ranked = getRankedStreaks(guildId);
  const top3Raw = ranked.slice(0, 3);
  const guild = client
    ? (client.guilds.cache.get(guildId) || await client.guilds.fetch(guildId).catch(() => null))
    : null;

  const top3Entries = await Promise.all(top3Raw.map(async (s, idx) => {
    const days = getEffectiveStreakDays(s);
    const tier = getStreakTier(days);
    const statusMeta = getStreakStatusMeta(s, tzInfo);
    const [u1, u2] = await Promise.all([
      resolveMemberVisual(guild, client, s.user1Id, 'User 1'),
      resolveMemberVisual(guild, client, s.user2Id, 'User 2')
    ]);

    return {
      rank: idx + 1,
      days,
      tier,
      totalChats: s.totalPairMessages || 0,
      statusType: statusMeta.type,
      statusLabel: statusMeta.label,
      user1: u1,
      user2: u2
    };
  }));

  const bannerBuffer = await generateStreakLeaderboardBanner({
    top3: top3Entries,
    totalPairs: ranked.length,
    guildName: guild?.name || 'Server'
  });

  const attachment = new AttachmentBuilder(bannerBuffer, { name: 'streak_top3_leaderboard.png' });
  const components = [buildStreakLeaderboardViewMenu()];

  if (includeLiveChannelButton) {
    components.push(
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setLabel('Buka Channel Leaderboard Live')
          .setStyle(ButtonStyle.Link)
          .setURL(`https://discord.com/channels/${guildId}/${STREAK_LEADERBOARD_CHANNEL_ID}`)
      )
    );
  }

  let content =
    `◈ **TOP GLOBAL FLAME STREAK** ◈\n` +
    `Podium Top 3 Global berdasarkan **Hari Streak + Total Pesan**. Pilih dropdown di bawah untuk melihat **Top 10 Lengkap** *(hanya terlihat olehmu)*.`;

  if (ranked.length === 0) {
    content += `\n*Belum ada pasangan streak terdaftar. Gunakan \`/streak ajak @partner\` untuk memulai.*`;
  }

  return {
    content,
    files: [attachment],
    embeds: [],
    components,
    allowedMentions: { parse: [] }
  };
}

/**
 * Bangun Embed Privat (Visible Sendiri) saat user memilih opsi pada Dropdown Leaderboard
 */
function buildLeaderboardDropdownEmbed(viewType, userId, guildId = STREAK_LEADERBOARD_GUILD_ID) {
  const tzInfo = getTimezoneInfo();
  const ranked = getRankedStreaks(guildId);

  if (viewType === 'my_rank') {
    const userPairs = [];
    ranked.forEach((s, idx) => {
      if (s.user1Id === userId || s.user2Id === userId) {
        userPairs.push({ rank: idx + 1, streak: s });
      }
    });

    const top3Entry = ranked[2] || null;
    const top1Entry = ranked[0] || null;

    let body = '';
    if (userPairs.length === 0) {
      body = '*Kamu belum memiliki koneksi streak aktif atau padam di papan global server ini.*\n*Ketik `/streak ajak @partner` untuk memulai!*';
    } else {
      body = userPairs.map(({ rank, streak: s }) => {
        const partnerId = s.user1Id === userId ? s.user2Id : s.user1Id;
        const days = getEffectiveStreakDays(s);
        const tier = getStreakTier(days);
        const statusMeta = getStreakStatusMeta(s, tzInfo);
        const chats = (s.totalPairMessages || 0).toLocaleString('id-ID');

        let targetInfo = '';
        if (rank === 1) {
          targetInfo = 'Posisi puncak #1 Global saat ini!';
        } else if (rank <= 3 && top1Entry) {
          const gapDays1 = Math.max(0, getEffectiveStreakDays(top1Entry) - days);
          const gapMsgs1 = Math.max(0, (top1Entry.totalPairMessages || 0) - (s.totalPairMessages || 0) + (gapDays1 === 0 ? 1 : 0));
          targetInfo = gapDays1 > 0
            ? `Selisih ke #1: **${gapDays1} Hari**`
            : `Hari imbang dengan #1 — selisih **${gapMsgs1} Pesan** untuk menyalip!`;
        } else if (top3Entry) {
          const gapDays3 = Math.max(0, getEffectiveStreakDays(top3Entry) - days);
          const gapMsgs3 = Math.max(0, (top3Entry.totalPairMessages || 0) - (s.totalPairMessages || 0) + (gapDays3 === 0 ? 1 : 0));
          targetInfo = gapDays3 > 0
            ? `Selisih ke Top 3: **${gapDays3} Hari**`
            : `Hari imbang dengan #3 — selisih **${gapMsgs3} Pesan** untuk masuk Top 3!`;
        }

        return `**[ #${rank} ]** Pasangan: <@${partnerId}> — **${days} Hari** · **${chats} Pesan**\n` +
          `    ┗ ${tier.tierLabel} • ${tier.name} · ${statusMeta.badge}` +
          (targetInfo ? `\n    ┗ ${targetInfo}` : '');
      }).join('\n\n');
    }

    return new EmbedBuilder()
      .setColor('#38BDF8')
      .setTitle('◈ PERINGKAT GLOBAL STREAK KAMU ◈')
      .setDescription(
        `◈ **Pemain:** <@${userId}> · Total Terdaftar: **${ranked.length} Pasangan**\n\n` +
        `${body}\n\n` +
        `───────────────────────────────\n` +
        `*Urutan ditentukan dari Hari Streak terbanyak, lalu Total Pesan Pasangan sebagai penentu seri.*`
      )
      .setFooter({ text: 'Tampilan Privat (Hanya Terlihat Olehmu) • Waktu Indonesia Barat (WIB)' })
      .setTimestamp();
  }

  // Default: 'all_top10'
  return buildStreakLeaderboardEmbed(guildId, userId);
}

/**
 * Bangun Embed Top 10 Lengkap (untuk tampilan dropdown privat maupun ringkasan)
 */
function buildStreakLeaderboardEmbed(guildId = STREAK_LEADERBOARD_GUILD_ID, viewerUserId = null) {
  const allStreaks = getRankedStreaks(guildId);
  const tzInfo = getTimezoneInfo();
  const top10 = allStreaks.slice(0, 10);

  let listText = '';
  if (top10.length === 0) {
    listText = '*Belum ada pasangan streak terdaftar di server ini. Ketik `/streak ajak @partner` untuk memulai!*';
  } else {
    listText = top10.map((s, idx) => {
      const days = getEffectiveStreakDays(s);
      const tier = getStreakTier(days);
      const statusMeta = getStreakStatusMeta(s, tzInfo);

      let medal = `[${String(idx + 1).padStart(2, '0')}]`;
      if (idx === 0) medal = '[#1]';
      if (idx === 1) medal = '[#2]';
      if (idx === 2) medal = '[#3]';

      const totalChats = (s.totalPairMessages || 0).toLocaleString('id-ID');

      return `${medal} <@${s.user1Id}> & <@${s.user2Id}> — **${days} Hari**\n` +
        `    ┗ **${tier.tierLabel} • ${tier.name}**  ·  ${totalChats} Pesan  ·  ${statusMeta.badge}`;
    }).join('\n\n');
  }

  let viewerSummary = '';
  if (viewerUserId) {
    const bestIdx = allStreaks.findIndex(s => s.user1Id === viewerUserId || s.user2Id === viewerUserId);
    if (bestIdx >= 0) {
      const best = allStreaks[bestIdx];
      const bestPartner = best.user1Id === viewerUserId ? best.user2Id : best.user1Id;
      viewerSummary = `\n◈ **Posisi Terbaikmu:** Peringkat **#${bestIdx + 1}** dari ${allStreaks.length} pasangan (bersama <@${bestPartner}> — **${getEffectiveStreakDays(best)} Hari**, **${(best.totalPairMessages || 0).toLocaleString('id-ID')} Pesan**)`;
    } else {
      viewerSummary = `\n◈ **Posisi Kamu:** Belum memiliki streak aktif di leaderboard.`;
    }
  }

  const embed = new EmbedBuilder()
    .setColor('#F59E0B')
    .setTitle('◈ PAPAN KLASEMEN TOP 10 FLAME STREAK ◈')
    .setDescription(
      `─── **TOP 10 KONEKSI STREAK TERTINGGI GLOBAL** ───\n` +
      `*Urutan dihitung berdasarkan Hari Streak tertinggi + Total Pesan terbanyak.*\n\n` +
      `${listText}` +
      (viewerSummary ? `\n${viewerSummary}` : '') +
      `\n\n────────────────────────────────\n` +
      `◈ **Panduan Singkat:**\n` +
      `• **Mulai Streak:** \`/streak ajak @partner\`  ·  **Cek Status:** \`/streak list\`\n` +
      `• **Reset Harian:** Pukul **00:00 WIB** *(Pengingat DM pukul **21:00 WIB**)*`
    )
    .setFooter({ text: 'Tampilan Privat (Hanya Terlihat Olehmu) • Waktu Indonesia Barat (WIB)' })
    .setTimestamp();

  return embed;
}

/**
 * Update Papan Klasemen Realtime di channel khusus (Canvas Top 3 + Dropdown Top 10).
 * Menggantikan pesan lama (jika ada) dan menjaga selalu sinkron saat startup maupun perubahan realtime.
 */
async function updateLiveStreakLeaderboard(client, targetGuildId = STREAK_LEADERBOARD_GUILD_ID) {
  if (!client || !targetGuildId) return;

  const prevQueue = _leaderboardUpdateQueues.get(targetGuildId) || Promise.resolve();
  const task = prevQueue.catch(() => { }).then(async () => {
    try {
      const guild = client.guilds.cache.get(targetGuildId) || await client.guilds.fetch(targetGuildId).catch(() => null);
      if (!guild) return;

      const settings = storage.read('settings') || {};
      const channelId = settings[targetGuildId]?.streakLeaderboardChannel || STREAK_LEADERBOARD_CHANNEL_ID;

      const channel = guild.channels.cache.get(channelId) || await client.channels.fetch(channelId).catch(() => null);
      if (!channel || !channel.isTextBased()) return;

      const payload = await buildTop3LeaderboardPayload(client, targetGuildId);
      const existingMsgId = settings[targetGuildId]?.streakLeaderboardMsgId;

      let targetMsg = null;
      if (existingMsgId) {
        targetMsg = await channel.messages.fetch(existingMsgId).catch(() => null);
      }

      if (!targetMsg) {
        const recent = await channel.messages.fetch({ limit: 50 }).catch(() => null);
        if (recent) {
          targetMsg = recent.find(m =>
            m.author.id === client.user.id &&
            (
              (m.content && m.content.includes('TOP GLOBAL FLAME STREAK')) ||
              m.embeds.some(e => e.title && (e.title.includes('PAPAN KLASEMEN FLAME STREAK') || e.title.includes('PAPAN KLASEMEN TOP 10 FLAME STREAK')))
            )
          );
        }
      }

      let savedMsgId = null;
      if (targetMsg) {
        const edited = await targetMsg.edit({ ...payload, attachments: [] }).catch(() => null);
        if (edited) {
          savedMsgId = targetMsg.id;
        } else {
          await targetMsg.delete().catch(() => { });
          const newMsg = await channel.send(payload).catch(() => null);
          if (newMsg) savedMsgId = newMsg.id;
        }
      } else {
        const newMsg = await channel.send(payload).catch(() => null);
        if (newMsg) savedMsgId = newMsg.id;
      }

      if (savedMsgId) {
        const freshSettings = storage.read('settings') || {};
        if (!freshSettings[targetGuildId]) freshSettings[targetGuildId] = {};
        freshSettings[targetGuildId].streakLeaderboardMsgId = savedMsgId;
        freshSettings[targetGuildId].streakLeaderboardChannel = channelId;
        storage.write('settings', freshSettings);
      }
    } catch (err) {
      console.warn('[Streak Leaderboard Update] Error:', err.message);
    }
  });

  _leaderboardUpdateQueues.set(targetGuildId, task);
  try {
    return await task;
  } finally {
    if (_leaderboardUpdateQueues.get(targetGuildId) === task) {
      _leaderboardUpdateQueues.delete(targetGuildId);
    }
  }
}

/**
 * Jadwalkan pembaruan Canvas leaderboard secara debounced (untuk update jumlah chat pasangan Top 3 tanpa spam render)
 */
function scheduleLiveStreakLeaderboardRefresh(client, targetGuildId = STREAK_LEADERBOARD_GUILD_ID, delayMs = 10000) {
  if (!client || !targetGuildId) return;
  if (_debouncedRefreshTimers.has(targetGuildId)) return;

  const timer = setTimeout(() => {
    _debouncedRefreshTimers.delete(targetGuildId);
    updateLiveStreakLeaderboard(client, targetGuildId).catch(() => { });
  }, delayMs);

  _debouncedRefreshTimers.set(targetGuildId, timer);
}

/**
 * Bangun URL langsung ke pesan atau channel di server Discord
 */
function buildServerJumpUrl(guildId, channelId = null, messageId = null) {
  if (!guildId) return null;
  if (channelId && messageId) return `https://discord.com/channels/${guildId}/${channelId}/${messageId}`;
  if (channelId) return `https://discord.com/channels/${guildId}/${channelId}`;
  return `https://discord.com/channels/${guildId}`;
}

/**
 * Perbarui pesan notifikasi "Api Streak Padam" di channel server setelah streak dipulihkan
 * (misalnya lewat tombol DM atau perintah /streak pulihkan).
 */
async function syncRevivedBrokenNotice(client, channelId, messageId, reviveContent, bannerBuffer = null) {
  if (!client || !channelId || !messageId) return false;
  try {
    const ch = client.channels.cache.get(channelId) || await client.channels.fetch(channelId).catch(() => null);
    if (!ch || !ch.isTextBased()) return false;
    const msg = await ch.messages.fetch(messageId).catch(() => null);
    if (!msg) return false;

    const files = bannerBuffer ? [new AttachmentBuilder(bannerBuffer, { name: 'streak_revived.png' })] : [];
    await msg.edit({
      content: reviveContent,
      files,
      embeds: [],
      components: []
    }).catch(() => { });
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * Pulihkan streak yang mati/padam menggunakan kuota 5x bulanan.
 * Mendukung eksekusi baik dari server maupun langsung dari Direct Message (guild = null).
 */
async function reviveStreak(pairKey, reviverUserId, guild = null, client = null) {
  const streaks = getAllStreaks();
  const streak = streaks[pairKey];

  if (!streak) return { success: false, reason: 'NOT_FOUND' };
  if (streak.user1Id !== reviverUserId && streak.user2Id !== reviverUserId) {
    return { success: false, reason: 'NOT_PARTNER' };
  }
  if (streak.status === 'active') return { success: false, reason: 'ALREADY_ACTIVE', streak };

  const tzInfo = getTimezoneInfo();
  const revivesLeft = getMonthlyRevives(streak, tzInfo.yearMonth);

  if (revivesLeft <= 0) {
    return { success: false, reason: 'NO_REVIVES_LEFT', revivesLeft: 0 };
  }

  let targetGuild = guild;
  if (!targetGuild && client && streak.guildId) {
    targetGuild = client.guilds.cache.get(streak.guildId) || await client.guilds.fetch(streak.guildId).catch(() => null);
  }
  const targetGuildId = targetGuild?.id || streak.guildId;

  streak.monthlyRevivesLeft = revivesLeft - 1;
  const restoredDays = Math.max(1, streak.previousStreakCount || streak.streakCount || 1);
  streak.streakCount = restoredDays;
  streak.status = 'active';
  streak.lastLitDate = tzInfo.todayStr;
  streak.lastLitTime = Date.now();
  streak.todayInitiatorId = null;
  streak.todayInitiatedDate = null;
  streak.remindedToday = false;

  const prevBrokenChannelId = streak.lastBrokenChannelId || null;
  const prevBrokenMessageId = streak.lastBrokenMessageId || null;
  streak.lastBrokenChannelId = null;
  streak.lastBrokenMessageId = null;

  saveAllStreaks(streaks);

  const reviverReward = awardStreakRewards(targetGuildId, reviverUserId, restoredDays, true);
  const otherUserId = streak.user1Id === reviverUserId ? streak.user2Id : streak.user1Id;
  awardStreakRewards(targetGuildId, otherUserId, restoredDays, false);

  if (client && targetGuildId) {
    updateLiveStreakLeaderboard(client, targetGuildId).catch(() => { });
  }

  const member1 = targetGuild ? await targetGuild.members.fetch(streak.user1Id).catch(() => null) : null;
  const member2 = targetGuild ? await targetGuild.members.fetch(streak.user2Id).catch(() => null) : null;
  const userObj1 = member1?.user || (client ? (client.users.cache.get(streak.user1Id) || await client.users.fetch(streak.user1Id).catch(() => null)) : null);
  const userObj2 = member2?.user || (client ? (client.users.cache.get(streak.user2Id) || await client.users.fetch(streak.user2Id).catch(() => null)) : null);

  const u1Name = member1?.displayName || userObj1?.globalName || userObj1?.username || 'User 1';
  const u1Tag = userObj1?.username || 'user1';
  const u1Avatar = userObj1?.displayAvatarURL({ extension: 'png', size: 128 }) || null;

  const u2Name = member2?.displayName || userObj2?.globalName || userObj2?.username || 'User 2';
  const u2Tag = userObj2?.username || 'user2';
  const u2Avatar = userObj2?.displayAvatarURL({ extension: 'png', size: 128 }) || null;

  const bannerBuffer = await generateStreakBanner({
    days: streak.streakCount,
    user1: { name: u1Name, tag: u1Tag, avatarUrl: u1Avatar, chatCount: streak.user1Chats || 0 },
    user2: { name: u2Name, tag: u2Tag, avatarUrl: u2Avatar, chatCount: streak.user2Chats || 0 },
    totalPairChats: streak.totalPairMessages || 0,
    timezone: 'WIB',
    statusText: `DIPULIHKAN (${streak.streakCount} HARI) • SISA KUOTA: ${streak.monthlyRevivesLeft}/5`
  });

  return {
    success: true,
    streak,
    bannerBuffer,
    restoredDays,
    revivesLeft: streak.monthlyRevivesLeft,
    reward: reviverReward,
    prevBrokenChannelId,
    prevBrokenMessageId
  };
}

/**
 * Helper internal: segarkan leaderboard live bila ada chat yang memengaruhi posisi Top 10 / status atau jumlah pesan Top 3
 */
function syncLeaderboardOnChat(botClient, guildId, pairKey, beforeTop10Sig, forceImmediate = false) {
  if (!botClient || !guildId) return;
  const afterRanked = getRankedStreaks(guildId);
  const afterTop10Sig = afterRanked.slice(0, 10).map(s => s.pairKey).join(',');
  const inTop3 = afterRanked.slice(0, 3).some(s => s.pairKey === pairKey);

  if (forceImmediate || afterTop10Sig !== beforeTop10Sig) {
    if (_debouncedRefreshTimers.has(guildId)) {
      clearTimeout(_debouncedRefreshTimers.get(guildId));
      _debouncedRefreshTimers.delete(guildId);
    }
    updateLiveStreakLeaderboard(botClient, guildId).catch(() => { });
  } else if (inTop3) {
    scheduleLiveStreakLeaderboardRefresh(botClient, guildId);
  }
}

/**
 * Handler pesan teks: Mendukung Saling Balas (Two-Way Mutual Chat) & Deteksi Tag/Reply.
 * Dipanggil dari messageCreate.js
 */
async function handleMessageStreak(message, client = null) {
  if (message.author.bot || !message.guild) return null;
  if (message.channel.isVoiceBased && message.channel.isVoiceBased()) return null;

  const authorId = message.author.id;
  const streaks = getAllStreaks();

  // Kumpulkan target partner dari Mention manual dan Discord Reply reference
  const targetUserIds = new Set();
  if (message.mentions.users && message.mentions.users.size > 0) {
    for (const [uid, user] of message.mentions.users.entries()) {
      if (uid !== authorId && !user.bot) targetUserIds.add(uid);
    }
  }

  // Cek jika pesan ini adalah balasan (Reply) ke chat orang lain
  if (message.reference && message.reference.messageId) {
    try {
      const refMsg = message.channel.messages.cache.get(message.reference.messageId) ||
        await message.channel.messages.fetch(message.reference.messageId).catch(() => null);
      if (refMsg && refMsg.author && !refMsg.author.bot && refMsg.author.id !== authorId) {
        targetUserIds.add(refMsg.author.id);
      }
    } catch (_) { }
  }

  if (targetUserIds.size === 0) return null;

  let processedCount = 0;
  const tzInfo = getTimezoneInfo();
  const botClient = client || message.client;

  for (const targetId of targetUserIds) {
    const pairKey = getPairKey(authorId, targetId);
    const streak = streaks[pairKey];

    if (!streak || streak.status !== 'active') continue;

    const beforeTop10Sig = getRankedStreaks(message.guild.id).slice(0, 10).map(s => s.pairKey).join(',');

    // Catat statistik chat di server
    if (streak.user1Id === authorId) {
      streak.user1Chats = (streak.user1Chats || 0) + 1;
    } else {
      streak.user2Chats = (streak.user2Chats || 0) + 1;
    }
    streak.totalPairMessages = (streak.totalPairMessages || 0) + 1;

    // JIKA HARI INI SUDAH RESMI MENYALA LENGKAP:
    // Simpan penambahan chat & perbarui peringkat Top 3 secara realtime jika ada salip-menyalip
    if (streak.lastLitDate === tzInfo.todayStr) {
      saveAllStreaks(streaks);
      syncLeaderboardOnChat(botClient, message.guild.id, pairKey, beforeTop10Sig);
      processedCount++;
      continue;
    }

    // ============================================================
    // LANGKAH 1: ORANG PERTAMA MEMULAI CHAT HARI INI
    // ============================================================
    if (streak.todayInitiatedDate !== tzInfo.todayStr) {
      streak.todayInitiatedDate = tzInfo.todayStr;
      streak.todayInitiatorId = authorId;
      streak.lastChannelId = message.channel.id;
      saveAllStreaks(streaks);

      syncLeaderboardOnChat(botClient, message.guild.id, pairKey, beforeTop10Sig);

      const nextDayPreview = streak.lastLitDate === tzInfo.yesterdayStr ? (streak.streakCount || 0) + 1 : 1;

      // Kirim pesan pemicu agar partner datang ke channel teks dan membalas
      const waitContent =
        `◈ **Sapaan Streak Terkirim** [Langkah 1/2]\n` +
        `<@${authorId}> telah menyapa <@${targetId}> di channel ini.\n\n` +
        `> [!] **Giliran <@${targetId}>:** Balas / reply pesan ini sebelum pukul **00:00 WIB** agar api (**Hari ke-${nextDayPreview}**) menyala.`;

      await message.reply({ content: waitContent }).catch(() => { });
      processedCount++;
      continue;
    }

    // ============================================================
    // LANGKAH 2: CEK BALASAN DARI PARTNER (TWO-WAY COMPLETION)
    // ============================================================
    if (streak.todayInitiatedDate === tzInfo.todayStr) {
      // Jika yang chat adalah orang yang sama lagi (belum dibalas partner)
      if (streak.todayInitiatorId === authorId) {
        saveAllStreaks(streaks);
        syncLeaderboardOnChat(botClient, message.guild.id, pairKey, beforeTop10Sig);
        processedCount++;
        continue;
      }

      // HORE! Partner telah membalas chat! API RESMI MENYALA!
      if (streak.lastLitDate === tzInfo.yesterdayStr) {
        streak.streakCount = (streak.streakCount || 0) + 1;
      } else {
        streak.streakCount = 1;
      }

      streak.highestStreak = Math.max(streak.highestStreak || 0, streak.streakCount);
      streak.lastLitDate = tzInfo.todayStr;
      streak.lastLitTime = Date.now();
      streak.lastChannelId = message.channel.id;
      streak.todayInitiatorId = null;
      streak.remindedToday = false;

      const isMilestone = isMilestoneDay(streak.streakCount);

      // Berikan reward harian (atau reward jackpot jika milestone)
      const authorReward = awardStreakRewards(message.guild.id, authorId, streak.streakCount, false, isMilestone);
      const partnerReward = awardStreakRewards(message.guild.id, targetId, streak.streakCount, false, isMilestone);

      saveAllStreaks(streaks);

      // Update Papan Klasemen Realtime
      if (botClient) {
        if (_debouncedRefreshTimers.has(message.guild.id)) {
          clearTimeout(_debouncedRefreshTimers.get(message.guild.id));
          _debouncedRefreshTimers.delete(message.guild.id);
        }
        updateLiveStreakLeaderboard(botClient, message.guild.id).catch(() => { });
      }

      // Ambil data avatar kedua user
      const member1 = await message.guild.members.fetch(streak.user1Id).catch(() => null);
      const member2 = await message.guild.members.fetch(streak.user2Id).catch(() => null);

      const u1Name = member1?.displayName || member1?.user?.username || 'User 1';
      const u1Tag = member1?.user?.username || 'user1';
      const u1Avatar = member1?.user?.displayAvatarURL({ extension: 'png', size: 128 });

      const u2Name = member2?.displayName || member2?.user?.username || 'User 2';
      const u2Tag = member2?.user?.username || 'user2';
      const u2Avatar = member2?.user?.displayAvatarURL({ extension: 'png', size: 128 });

      // Render Canvas Ultra-Wide Resolusi Penuh Discord (1440 x 600 px)
      const bannerBuffer = await generateStreakBanner({
        days: streak.streakCount,
        user1: { name: u1Name, tag: u1Tag, avatarUrl: u1Avatar, chatCount: streak.user1Chats || 0 },
        user2: { name: u2Name, tag: u2Tag, avatarUrl: u2Avatar, chatCount: streak.user2Chats || 0 },
        totalPairChats: streak.totalPairMessages || 0,
        timezone: 'WIB',
        statusText: `HARI INI RESMI MENYALA • RESET 00:00 WIB`,
        isMilestone
      });

      const tier = getStreakTier(streak.streakCount);
      const attachment = new AttachmentBuilder(bannerBuffer, { name: `streak_${streak.streakCount}d.png` });

      // ============================================================
      // CELEBRATION & MILESTONE ROLE MENTION (Tanpa Embed untuk Tampilan Penuh)
      // Tag role hanya muncul pada kelipatan 50 hari (50, 100, 150, dst.)
      // ============================================================
      if (isMilestone) {
        const shouldTagRole = isMilestoneRoleTagDay(streak.streakCount);
        const roleMentionPrefix = shouldTagRole ? `<@&${STREAK_MILESTONE_ROLE_ID}>\n\n` : '';
        const milestoneContent =
          `${roleMentionPrefix}` +
          `◈ **MILESTONE ${streak.streakCount} HARI STREAK** — <@${streak.user1Id}> & <@${streak.user2Id}> · **${tier.tierLabel} • ${tier.name}**\n` +
          `> [+] **Jackpot:** **+${authorReward.dust} Stardust** & **+${authorReward.tickets} Tiket Gacha** untuk mereka berdua.`;

        await message.channel.send({
          content: milestoneContent,
          files: [attachment],
          allowedMentions: shouldTagRole
            ? { roles: [STREAK_MILESTONE_ROLE_ID], users: [streak.user1Id, streak.user2Id] }
            : { roles: [], users: [streak.user1Id, streak.user2Id] }
        }).catch(err => console.warn('[Streak Milestone] Gagal kirim:', err.message));
      } else {
        // PENYALAAN NORMAL HARIAN (Full-width attachment, teks ringkas tanpa emoji)
        const streakContent =
          `◈ **Api Streak Resmi Menyala** · <@${authorId}> & <@${targetId}> — **Hari ke-${streak.streakCount}** · **${tier.tierLabel} • ${tier.name}**\n` +
          `> [+] **Reward:** **+${authorReward.dust} Stardust** & **+${authorReward.tickets} Tiket Gacha** untuk kalian berdua.`;

        await message.reply({
          content: streakContent,
          files: [attachment]
        }).catch(err => console.warn('[Streak] Gagal kirim banner:', err.message));
      }

      processedCount++;
    }
  }

  return processedCount > 0 ? { success: true } : null;
}

/**
 * Bangun data daftar seluruh streak yang melibatkan seorang user (aktif, padam, maupun pending).
 */
function buildUserStreakList(userId) {
  const streaks = getAllStreaks();
  const tzInfo = getTimezoneInfo();

  const active = [];
  const broken = [];
  const pendingSent = [];
  const pendingReceived = [];

  for (const s of Object.values(streaks)) {
    if (s.user1Id !== userId && s.user2Id !== userId) continue;

    const partnerId = s.user1Id === userId ? s.user2Id : s.user1Id;

    if (s.status === 'active') {
      const isLitToday = s.lastLitDate === tzInfo.todayStr;
      const tier = getStreakTier(s.streakCount || 1);
      let statusToday = '';

      if (isLitToday) {
        statusToday = '[✓] Sudah Menyala (Aman sampai reset 00:00 WIB)';
      } else if (s.todayInitiatedDate === tzInfo.todayStr && s.todayInitiatorId === userId) {
        statusToday = `[•] Menunggu Balasan Partner: Kamu sudah menyapa di server, <@${partnerId}> belum membalas!`;
      } else if (s.todayInitiatedDate === tzInfo.todayStr && s.todayInitiatorId === partnerId) {
        statusToday = `[!] Giliran Kamu Membalas: <@${partnerId}> sudah menyapa di server, kamu belum membalas sebelum 00:00 WIB!`;
      } else {
        statusToday = `[-] Belum Menyala: Kamu dan <@${partnerId}> belum ada yang menyapa di server hari ini!`;
      }

      active.push({
        partnerId,
        days: s.streakCount || 1,
        tier,
        isLitToday,
        statusToday,
        totalChats: s.totalPairMessages || 0
      });
    } else if (s.status === 'broken') {
      const revivesLeft = getMonthlyRevives(s, tzInfo.yearMonth);
      broken.push({
        partnerId,
        days: s.previousStreakCount || 1,
        revivesLeft
      });
    } else if (s.status === 'pending') {
      if (s.invitedBy === userId) {
        pendingSent.push({ partnerId });
      } else {
        pendingReceived.push({ partnerId });
      }
    }
  }

  return {
    userId,
    active,
    broken,
    pendingSent,
    pendingReceived,
    tzInfo
  };
}

/**
 * Format embed tampilan daftar partner streak realtime untuk slash command /streak list
 */
function formatUserStreakListEmbed(userId) {
  const data = buildUserStreakList(userId);
  const totalActive = data.active.length;
  const totalLit = data.active.filter(a => a.isLitToday).length;

  let activeText = '';
  if (totalActive === 0) {
    activeText = '*Kamu belum memiliki partner streak yang aktif.*\n*Gunakan `/streak ajak @partner` untuk memulai!*';
  } else {
    activeText = data.active.map(a => {
      return `• <@${a.partnerId}> — **${a.days} Hari** (${a.tier.tierLabel} • ${a.tier.name})\n  ┗ Status: ${a.statusToday}`;
    }).join('\n\n');
  }

  let brokenText = '';
  if (data.broken.length > 0) {
    brokenText = data.broken.map(b => {
      return `• <@${b.partnerId}> — **Padam di Hari ke-${b.days}** (Sisa Kuota: **${b.revivesLeft}/5**)\n  ┗ *Gunakan \`/streak pulihkan\` untuk menghidupkan kembali!*`;
    }).join('\n');
  }

  let pendingText = '';
  if (data.pendingSent.length > 0) {
    pendingText += data.pendingSent.map(p => `• Menunggu konfirmasi dari <@${p.partnerId}>`).join('\n') + '\n';
  }
  if (data.pendingReceived.length > 0) {
    pendingText += data.pendingReceived.map(p => `• Undangan masuk dari <@${p.partnerId}> — *Cek chat server untuk menerima!*`).join('\n');
  }

  const embed = new EmbedBuilder()
    .setColor(totalActive > 0 && totalLit === totalActive ? '#10B981' : '#F59E0B')
    .setTitle('◈ DAFTAR PARTNER FLAME STREAK ◈')
    .setDescription(
      `◈ **Status Pengguna:** <@${userId}>\n` +
      `> ◈ Total Partner Aktif: **${totalActive} Pasangan**\n` +
      `> ◈ Status Hari Ini: **${totalLit}/${totalActive} Menyala**\n` +
      `> ◈ Waktu Reset: Pukul **00:00 WIB** (Pengingat harian otomatis via DM)\n\n` +
      `───────────────────────────────\n` +
      `◈ **DAFTAR PARTNER AKTIF:**\n` +
      `${activeText}\n\n` +
      (brokenText ? `───────────────────────────────\n◈ **STREAK PADAM (DAPAT DIPULIHKAN):**\n${brokenText}\n\n` : '') +
      (pendingText ? `───────────────────────────────\n◈ **UNDANGAN STREAK MENUNGGU:**\n${pendingText}\n\n` : '') +
      `───────────────────────────────\n` +
      `*Catatan: Saling chat & reply partner kamu di channel teks server setiap hari agar api tetap menyala.*`
    )
    .setFooter({ text: 'Realtime Status • Zona Waktu Indonesia Barat (WIB)' })
    .setTimestamp();

  return embed;
}

/**
 * Mengirimkan reminder pribadi (DM) harian setiap pukul 21:00 WIB
 * ke setiap user yang memiliki streak yang BELUM menyala hari ini.
 * Ditandai secara jelas mana yang sudah nyala dan mana yang belum,
 * serta menyebutkan siapa yang belum menyalakan api.
 */
async function sendDailyPersonalStreakReminders(client) {
  if (!client) return;
  const streaks = getAllStreaks();
  const tzInfo = getTimezoneInfo();

  // Kumpulkan semua user unik yang memiliki streak aktif
  const userMap = new Map();

  for (const s of Object.values(streaks)) {
    if (s.status !== 'active') continue;
    if (!userMap.has(s.user1Id)) userMap.set(s.user1Id, []);
    if (!userMap.has(s.user2Id)) userMap.set(s.user2Id, []);

    userMap.get(s.user1Id).push(s);
    userMap.get(s.user2Id).push(s);
  }

  for (const [userId, userStreaks] of userMap.entries()) {
    // Cek apakah ada streak yang belum menyala hari ini
    const unlitStreaks = userStreaks.filter(s => s.lastLitDate !== tzInfo.todayStr);
    if (unlitStreaks.length === 0) {
      // Semua streak user ini sudah menyala hari ini
      continue;
    }

    // Bangun daftar status per partner dengan keterangan aktor yang jelas
    const items = userStreaks.map(s => {
      const partnerId = s.user1Id === userId ? s.user2Id : s.user1Id;
      const isLit = s.lastLitDate === tzInfo.todayStr;
      const tier = getStreakTier(s.streakCount || 1);

      if (isLit) {
        return `• <@${partnerId}> — **${s.streakCount} Hari** (${tier.name})\n  ┗ [✓] **Sudah Menyala:** Aman sampai reset 00:00 WIB.`;
      } else if (s.todayInitiatedDate === tzInfo.todayStr && s.todayInitiatorId === partnerId) {
        return `• <@${partnerId}> — **${s.streakCount} Hari** (${tier.name})\n  ┗ [!] **Giliran Kamu Membalas:** <@${partnerId}> sudah menyapa di server, kamu belum membalas sebelum 00:00 WIB!`;
      } else if (s.todayInitiatedDate === tzInfo.todayStr && s.todayInitiatorId === userId) {
        return `• <@${partnerId}> — **${s.streakCount} Hari** (${tier.name})\n  ┗ [•] **Menunggu Balasan Partner:** Kamu sudah menyapa di server, <@${partnerId}> belum membalas!`;
      } else {
        return `• <@${partnerId}> — **${s.streakCount} Hari** (${tier.name})\n  ┗ [-] **Belum Menyala:** Kamu dan <@${partnerId}> belum ada yang menyapa di server hari ini!`;
      }
    });

    const dmContent =
      `◈ **PENGINGAT FLAME STREAK HARIAN** (Pukul 21:00 WIB)\n` +
      `Halo <@${userId}>, sisa waktu **~3 jam lagi** sebelum api streak direset pada pukul **00:00 WIB**.\n\n` +
      `◈ **Status Partner Streak Kamu Hari Ini:**\n` +
      items.join('\n\n') + `\n\n` +
      `───────────────────────────────\n` +
      `*Segera buka server dan saling chat/reply di channel teks sebelum tengah malam.*\n` +
      `*(Ketik \`/streak list\` di server untuk memantau status realtime kapan saja)*`;

    try {
      const user = client.users.cache.get(userId) || await client.users.fetch(userId).catch(() => null);
      if (user) {
        await user.send({ content: dmContent }).catch(() => { });
      }
    } catch (_) { }
  }
}

/**
 * Kirimkan pesan pemberitahuan satu kali ke DM seluruh member yang memiliki streak aktif/terdaftar
 * setelah bot di-update dengan fitur baru.
 */
async function broadcastStreakUpdate(client) {
  if (!client) return;

  const settings = storage.read('settings') || {};
  if (settings.streakUpdateNotified_v4) return; // Sudah dikirim sebelumnya

  const streaks = getAllStreaks();
  const tzInfo = getTimezoneInfo();

  const userMap = new Map();
  for (const s of Object.values(streaks)) {
    if (!userMap.has(s.user1Id)) userMap.set(s.user1Id, []);
    if (!userMap.has(s.user2Id)) userMap.set(s.user2Id, []);
    userMap.get(s.user1Id).push(s);
    userMap.get(s.user2Id).push(s);
  }

  if (userMap.size === 0) {
    settings.streakUpdateNotified_v4 = true;
    storage.write('settings', settings);
    return;
  }

  console.log(`[Streak Update Broadcast] Mengirim pesan pembaruan ke ${userMap.size} user streak...`);

  for (const [userId, userStreaks] of userMap.entries()) {
    const items = userStreaks.map(s => {
      const partnerId = s.user1Id === userId ? s.user2Id : s.user1Id;
      const isLit = s.lastLitDate === tzInfo.todayStr;
      const days = s.status === 'active' ? s.streakCount : (s.previousStreakCount || 1);
      const tier = getStreakTier(days);
      let statusDetail = '';
      if (s.status === 'broken') {
        statusDetail = '[!] Padam';
      } else if (isLit) {
        statusDetail = '[✓] Sudah Menyala';
      } else if (s.todayInitiatedDate === tzInfo.todayStr && s.todayInitiatorId === partnerId) {
        statusDetail = `[!] Giliran Kamu Membalas <@${partnerId}>`;
      } else if (s.todayInitiatedDate === tzInfo.todayStr && s.todayInitiatorId === userId) {
        statusDetail = `[•] Menunggu Balasan <@${partnerId}>`;
      } else {
        statusDetail = `[-] Belum Menyala (Kamu dan <@${partnerId}> belum chat)`;
      }

      return `• <@${partnerId}> — **${days} Hari** (${tier.name})\n  ┗ Status: ${statusDetail}`;
    });

    const updateMessage =
      `◈ **PEMBARUAN SISTEM FLAME STREAK** ◈\n` +
      `Halo <@${userId}>, sistem Streak server telah diperbarui dengan fitur baru:\n\n` +
      `◈ **1. Terima Undangan Langsung Menyala**\n` +
      `Saat kamu atau partner menerima ajakan streak, api **Hari ke-1 langsung resmi menyala** dan reward harian (+30 Stardust & +1 Tiket Gacha) langsung diberikan tanpa perlu chat lagi di hari pertama.\n\n` +
      `◈ **2. Perintah Baru \`/streak list\`**\n` +
      `Gunakan perintah \`/streak list\` di server untuk memantau seluruh partner kamu beserta status apinya hari ini secara realtime.\n\n` +
      `◈ **3. Pengingat Harian via DM (Pukul 21:00 WIB)**\n` +
      `Setiap malam pukul 21:00 WIB, bot akan otomatis mengirimkan pengingat ke DM jika ada streak yang belum dinyalakan.\n\n` +
      `───────────────────────────────\n` +
      `◈ **Status Streak Kamu Saat Ini:**\n` +
      items.join('\n\n') + `\n\n` +
      `*Selamat melanjutkan koneksi streak bersama partnermu.*`;

    try {
      const user = client.users.cache.get(userId) || await client.users.fetch(userId).catch(() => null);
      if (user) {
        await user.send({ content: updateMessage }).catch(() => { });
      }
    } catch (_) { }
  }

  settings.streakUpdateNotified_v4 = true;
  storage.write('settings', settings);
  console.log('[Streak Update Broadcast] Berhasil diselesaikan.');
}

/**
 * Kirim notifikasi ketika api streak padam baik ke channel server maupun ke Direct Message (DM)
 * masing-masing partner dilengkapi tombol Pulihkan Langsung & tombol Link menuju pesan server.
 */
async function notifyBrokenStreak(client, streak, revivesLeft) {
  if (!client || !streak) return;

  const guild = streak.guildId
    ? (client.guilds.cache.get(streak.guildId) || await client.guilds.fetch(streak.guildId).catch(() => null))
    : null;

  let sentGuildMsg = null;

  // 1. Kirim notifikasi ke channel server terakhir
  try {
    if (guild && streak.lastChannelId) {
      const ch = guild.channels.cache.get(streak.lastChannelId) || await guild.channels.fetch(streak.lastChannelId).catch(() => null);
      if (ch && ch.isTextBased()) {
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId(`streak_revive_${streak.pairKey}`)
            .setLabel(`[+] Pulihkan Streak (${revivesLeft}/5 Tersedia)`)
            .setStyle(ButtonStyle.Success)
        );

        sentGuildMsg = await ch.send({
          content: `<@${streak.user1Id}> <@${streak.user2Id}>`,
          embeds: [
            new EmbedBuilder()
              .setColor('#EF4444')
              .setDescription(
                `[!] **Api Streak Padam**\n` +
                `Streak antara <@${streak.user1Id}> dan <@${streak.user2Id}> padam pada **Hari ke-${streak.previousStreakCount}** karena tidak saling berbalas sebelum 00:00 WIB.\n\n` +
                `> Kuota Pemulihan Bulan Ini: **${revivesLeft}/5 Kali**\n` +
                `Cukup **salah satu dari kalian** klik tombol di bawah untuk menghidupkan kembali streak dari **Hari ke-${streak.previousStreakCount}** dan mendapatkan bonus Stardust & Tiket.`
              )
          ],
          components: revivesLeft > 0 ? [row] : []
        }).catch(() => null);

        if (sentGuildMsg) {
          streak.lastBrokenChannelId = ch.id;
          streak.lastBrokenMessageId = sentGuildMsg.id;
        }
      }
    }
  } catch (_) { }

  // 2. Kirim notifikasi via Direct Message (DM) ke kedua pasangan
  const jumpUrl = sentGuildMsg?.url || buildServerJumpUrl(streak.guildId, streak.lastChannelId);
  const dmButtons = [];
  if (revivesLeft > 0) {
    dmButtons.push(
      new ButtonBuilder()
        .setCustomId(`streak_revive_${streak.pairKey}`)
        .setLabel(`[+] Pulihkan Streak (${revivesLeft}/5 Tersedia)`)
        .setStyle(ButtonStyle.Success)
    );
  }
  if (jumpUrl) {
    dmButtons.push(
      new ButtonBuilder()
        .setLabel('Buka di Server')
        .setStyle(ButtonStyle.Link)
        .setURL(jumpUrl)
    );
  }
  const dmComponents = dmButtons.length > 0
    ? [new ActionRowBuilder().addComponents(...dmButtons)]
    : [];

  const guildName = guild?.name ? `**${guild.name}**` : 'server';
  const channelInfo = streak.lastChannelId ? `<#${streak.lastChannelId}>` : 'channel teks server';

  for (const userId of [streak.user1Id, streak.user2Id]) {
    const partnerId = userId === streak.user1Id ? streak.user2Id : streak.user1Id;
    const dmEmbed = new EmbedBuilder()
      .setColor('#EF4444')
      .setTitle('◈ NOTIFIKASI FLAME STREAK PADAM ◈')
      .setDescription(
        `Halo <@${userId}>, api streak kamu bersama <@${partnerId}> di ${guildName} telah **padam** pada **Hari ke-${streak.previousStreakCount}** karena tidak saling berbalas sebelum pukul **00:00 WIB**.\n\n` +
        `• Pasangan: <@${partnerId}>\n` +
        `• Hari Terakhir: **Hari ke-${streak.previousStreakCount}**\n` +
        `• Kuota Pemulihan Bulan Ini: **${revivesLeft}/5 Kali**\n` +
        `• Channel Terakhir: ${channelInfo}\n\n` +
        `───────────────────────────────\n` +
        (revivesLeft > 0
          ? `*Klik tombol **[+] Pulihkan Streak** di bawah untuk langsung menyalakannya kembali dari Hari ke-${streak.previousStreakCount}, atau klik **Buka di Server** untuk langsung menuju lokasi notifikasi.*`
          : `*Kuota pemulihan bulan ini sudah habis (0/5) dan akan direset kembali menjadi 5x pada awal bulan depan.*`)
      )
      .setFooter({ text: 'Flame Streak System • Waktu Indonesia Barat (WIB)' })
      .setTimestamp();

    try {
      const user = client.users.cache.get(userId) || await client.users.fetch(userId).catch(() => null);
      if (user) {
        await user.send({
          embeds: [dmEmbed],
          components: dmComponents
        }).catch(() => { });
      }
    } catch (_) { }
  }
}

/**
 * Pengecekan Pengingat 3 Jam Sebelum Reset (Jam 21:00 WIB via DM) & Rollover 00:00 WIB
 */
async function checkStreakScheduler(client) {
  const streaks = getAllStreaks();
  let changed = false;
  const tzInfo = getTimezoneInfo();

  // 1. Pengingat Jam 21:00 WIB via Pesan Pribadi (DM)
  if (tzInfo.hour === 21 && tzInfo.minute === 0) {
    let shouldSendDM = false;
    for (const streak of Object.values(streaks)) {
      if (streak.status !== 'active') continue;
      if (!streak.remindedToday) {
        streak.remindedToday = true;
        changed = true;
        shouldSendDM = true;
      }
    }
    if (shouldSendDM) {
      await sendDailyPersonalStreakReminders(client).catch(() => { });
    }
  }

  for (const streak of Object.values(streaks)) {
    if (streak.status !== 'active') continue;

    // 2. Rollover Harian (>= 00:00 WIB): tangani saat 00:00 atau catch-up jika hari sudah berganti
    const isMidnightTick = tzInfo.hour === 0 && tzInfo.minute === 0;
    const isMissedRollover = streak.lastRolloverDate && streak.lastRolloverDate !== tzInfo.todayStr;
    const isExpiredUnlit = streak.lastLitDate &&
      streak.lastLitDate !== tzInfo.yesterdayStr &&
      streak.lastLitDate !== tzInfo.todayStr &&
      streak.streakCount > 0;

    if (isMidnightTick || isMissedRollover || isExpiredUnlit) {
      if (streak.lastRolloverDate !== tzInfo.todayStr) {
        streak.lastRolloverDate = tzInfo.todayStr;
        changed = true;
      }

      if (streak.remindedToday && (isMidnightTick || isMissedRollover)) {
        streak.remindedToday = false;
        changed = true;
      }

      // Reset inisiasi hari kemarin tanpa menghapus inisiasi yang baru terjadi hari ini
      if (streak.todayInitiatedDate && streak.todayInitiatedDate !== tzInfo.todayStr) {
        streak.todayInitiatorId = null;
        streak.todayInitiatedDate = null;
        changed = true;
      } else if (isMidnightTick && !streak.todayInitiatedDate && streak.todayInitiatorId) {
        streak.todayInitiatorId = null;
        changed = true;
      }

      const revivesLeft = getMonthlyRevives(streak, tzInfo.yearMonth);

      // Jika kemarin tidak dinyalakan sama sekali dan streak sebelumnya > 0
      if (isExpiredUnlit) {
        streak.previousStreakCount = streak.streakCount;
        streak.streakCount = 0;
        streak.status = 'broken';
        changed = true;

        await notifyBrokenStreak(client, streak, revivesLeft).catch(() => { });
      }
    }
  }

  if (changed) {
    saveAllStreaks(streaks);
    updateLiveStreakLeaderboard(client).catch(() => { });
  }
}

module.exports = {
  STREAK_LEADERBOARD_GUILD_ID,
  STREAK_LEADERBOARD_CHANNEL_ID,
  STREAK_MILESTONE_ROLE_ID,
  getPairKey,
  getTimezoneInfo,
  getAllStreaks,
  saveAllStreaks,
  getStreak,
  getUserStreaks,
  getMonthlyRevives,
  getEffectiveStreakDays,
  getRankedStreaks,
  getStreakStatusMeta,
  awardStreakRewards,
  createInvite,
  acceptInvite,
  declineInvite,
  endStreak,
  removeUserStreaks,
  reviveStreak,
  handleMessageStreak,
  checkStreakScheduler,
  notifyBrokenStreak,
  syncRevivedBrokenNotice,
  buildServerJumpUrl,
  buildStreakLeaderboardViewMenu,
  buildTop3LeaderboardPayload,
  buildLeaderboardDropdownEmbed,
  buildStreakLeaderboardEmbed,
  updateLiveStreakLeaderboard,
  scheduleLiveStreakLeaderboardRefresh,
  buildUserStreakList,
  formatUserStreakListEmbed,
  sendDailyPersonalStreakReminders,
  broadcastStreakUpdate
};
