const storage = require('../utils/storage');
const { GALLERY_CHANNEL_ID } = require('../utils/cardHandler');
const { AuditLogEvent, PermissionFlagsBits } = require('discord.js');
const { checkAntiNuke } = require('../utils/antiNuke');

module.exports = {
  name: 'guildMemberRemove',
  async execute(member, client) {
    const guild = member.guild;
    const guildId = guild.id;
    const userId = member.id;

    // ─── ANTI-NUKE KICK MONITOR ───
    try {
      if (guild.members.me?.permissions.has(PermissionFlagsBits.ViewAuditLog)) {
        const auditLogs = await guild.fetchAuditLogs({
          type: AuditLogEvent.MemberKick,
          limit: 1
        }).catch(() => null);

        const entry = auditLogs?.entries.first();
        if (entry && (Date.now() - entry.createdTimestamp < 5000) && entry.target?.id === userId) {
          if (entry.executor) {
            await checkAntiNuke(guild, entry.executor, 'kick', member.user?.tag || userId, client);
          }
        }
      }
    } catch (nukeErr) {
      console.warn('[guildMemberRemove AntiNuke Kick Error]:', nukeErr.message);
    }

    // ─── INVITE TRACKER: UPDATE LEAVE COUNT ───
    try {
      const { handleMemberLeave } = require('../utils/inviteTracker');
      await handleMemberLeave(member, client);
    } catch (inviteErr) {
      console.warn('[guildMemberRemove InviteTracker Error]:', inviteErr.message);
    }

    // ─── FLAME STREAK: HAPUS DATA JIKA SALAH SATU PASANGAN KELUAR ───
    try {
      const { removeUserStreaks, updateLiveStreakLeaderboard } = require('../utils/streakHelper');
      const { removedCount } = removeUserStreaks(userId, guildId);
      if (removedCount > 0) {
        console.log(`🔥 [Flame Streak] Menghapus ${removedCount} koneksi streak milik ${member.user?.tag || userId} karena keluar dari server ${guild.name}.`);
        updateLiveStreakLeaderboard(client, guildId).catch(() => { });
      }
    } catch (streakErr) {
      console.warn('[guildMemberRemove Streak Cleanup Error]:', streakErr.message);
    }

    try {
      const cardsData = storage.read('cards');
      const guildCards = cardsData[guildId];
      if (!guildCards || !guildCards[userId]) return;

      const userCard = guildCards[userId];
      const publishedMsgId = userCard.publishedMessageId;

      // 1. Hapus pesan kartu profil di #card-gallery jika ada
      if (publishedMsgId) {
        const settings = storage.read('settings');
        const targetChannelId = settings[guildId]?.cardResultChannel || GALLERY_CHANNEL_ID;

        const galleryChannel = guild.channels.cache.get(targetChannelId)
          || await client.channels.fetch(targetChannelId).catch(() => null);

        if (galleryChannel) {
          const msg = await galleryChannel.messages.fetch(publishedMsgId).catch(() => null);
          if (msg) {
            await msg.delete().catch(err => {
              console.warn(`[Card Gallery] Gagal hapus pesan kartu saat member keluar:`, err.message);
            });
            console.log(`🗑️ [Card Gallery] Pesan kartu profil milik ${member.user?.tag || userId} berhasil dihapus dari #${galleryChannel.name} (Member keluar dari server).`);
          }
        }
      }

      // 2. Hapus data card dari database agar tidak meninggalkan ghost data
      delete guildCards[userId];
      storage.write('cards', cardsData);

      // 3. Update realtime panel peta member jika ada
      try {
        const { updateMemberMapPanel } = require('../utils/memberMapHelper');
        await updateMemberMapPanel(guild, client);
      } catch (_) { }

      console.log(`👋 [Member Card] Data kartu profil ${member.user?.tag || userId} dibersihkan dari server ${guild.name}.`);
    } catch (err) {
      console.error(`[guildMemberRemove] Error membersihkan kartu member ${userId}:`, err.message);
    }
  }
};
