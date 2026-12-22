/**
 * Cek apakah user ada di voice channel dan bot punya izin untuk join
 */
function checkVoiceChannel(context) {
  const member = context.member;
  const voiceChannel = member?.voice?.channel;

  const isInteraction = typeof context.isChatInputCommand === 'function';

  if (!voiceChannel) {
    const replyOptions = { content: '❌ Kamu harus masuk ke **Voice Channel** dulu!', ephemeral: true };
    if (!isInteraction) delete replyOptions.ephemeral;
    context.reply(replyOptions);
    return null;
  }

  // Cek apakah bot sudah di voice channel lain
  const botVoice = context.guild.members.me?.voice?.channel;
  if (botVoice && botVoice.id !== voiceChannel.id) {
    const replyOptions = { content: `❌ Bot sedang digunakan di <#${botVoice.id}>! Tunggu giliran atau gunakan channel yang sama.`, ephemeral: true };
    if (!isInteraction) delete replyOptions.ephemeral;
    context.reply(replyOptions);
    return null;
  }

  // Cek permission bot di voice channel
  const { PermissionFlagsBits } = require('discord.js');
  const botPerms = voiceChannel.permissionsFor(context.guild.members.me);
  if (!botPerms.has(PermissionFlagsBits.Connect)) {
    const replyOptions = { content: `❌ Bot tidak punya izin **Connect** di <#${voiceChannel.id}>!`, ephemeral: true };
    if (!isInteraction) delete replyOptions.ephemeral;
    context.reply(replyOptions);
    return null;
  }
  if (!botPerms.has(PermissionFlagsBits.Speak)) {
    const replyOptions = { content: `❌ Bot tidak punya izin **Speak** di <#${voiceChannel.id}>!`, ephemeral: true };
    if (!isInteraction) delete replyOptions.ephemeral;
    context.reply(replyOptions);
    return null;
  }

  return voiceChannel;
}

/**
 * Cek apakah ada queue yang aktif
 */
function checkQueue(context, client) {
  const queue = client.distube.getQueue(context.guild.id);
  const isInteraction = typeof context.isChatInputCommand === 'function';

  if (!queue) {
    const replyOptions = { content: '❌ Tidak ada lagu yang sedang diputar!' };
    if (isInteraction) replyOptions.ephemeral = true;
    context.reply(replyOptions);
    return null;
  }
  return queue;
}

// ID user yang dipercaya selain owner bot (bisa gunakan command owner/mod)
const TRUSTED_USER_IDS = ['1363187094973055116'];

/**
 * Cek apakah user adalah owner bot (secara dinamis dari Discord API / env)
 * @param {import('discord.js').CommandInteraction|import('discord.js').Message} context
 * @param {import('discord.js').Client} client
 * @returns {Promise<boolean>}
 */
async function isBotOwner(context, client) {
  const userId = context.user ? context.user.id : context.author ? context.author.id : null;
  if (!userId) return false;

  // Cek trusted user IDs
  if (TRUSTED_USER_IDS.includes(userId)) return true;

  // Cek override via env
  if (process.env.OWNER_ID && userId === process.env.OWNER_ID) {
    return true;
  }

  try {
    if (!client.application.owner) {
      await client.application.fetch();
    }
    const owner = client.application.owner;
    if (owner.members) {
      // Jika owner berbentuk Developer Team
      return owner.members.has(userId);
    }
    return owner.id === userId;
  } catch (err) {
    console.error('[Helper] Gagal mengambil data owner bot:', err);
    return false;
  }
}

/**
 * Cek apakah user adalah owner bot ATAU punya permission Moderate Members (Moderator).
 * Owner bot selalu diizinkan, terlepas dari role hierarchy di server.
 * @param {import('discord.js').CommandInteraction} interaction
 * @param {import('discord.js').Client} client
 * @returns {Promise<boolean>}
 */
async function isOwnerOrMod(interaction, client) {
  // Cek owner / trusted user dulu — selalu bisa, apapun rolenya
  const owner = await isBotOwner(interaction, client);
  if (owner) return true;

  // Cek role moderator khusus
  const MOD_ROLE_ID = '1396257049884622899';
  if (interaction.member?.roles?.cache?.has(MOD_ROLE_ID)) {
    return true;
  }

  // Cek permission Moderate Members (standar moderator Discord)
  const { PermissionFlagsBits } = require('discord.js');
  return !!interaction.member?.permissions?.has(PermissionFlagsBits.ModerateMembers);
}

/**
 * Reply "Akses Ditolak" — khusus untuk command owner-only
 * @param {import('discord.js').CommandInteraction} interaction
 */
async function replyNoAccess(interaction) {
  const { EmbedBuilder, MessageFlags } = require('discord.js');
  const embed = new EmbedBuilder()
    .setColor(0xED4245)
    .setTitle('🚫 Akses Ditolak')
    .setDescription('Perintah ini hanya bisa digunakan oleh **Owner Bot**.')
    .setFooter({ text: 'Ini adalah perintah eksklusif owner bot.' });

  return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}

/**
 * Reply "Akses Ditolak" — untuk command owner-or-moderator
 * @param {import('discord.js').CommandInteraction} interaction
 */
async function replyNoAccessMod(interaction) {
  const { EmbedBuilder, MessageFlags } = require('discord.js');
  const embed = new EmbedBuilder()
    .setColor(0xED4245)
    .setTitle('🚫 Akses Ditolak')
    .setDescription('Perintah ini hanya bisa digunakan oleh **Owner Bot** atau **Moderator** server.')
    .setFooter({ text: 'Kamu membutuhkan permission Moderate Members atau status Owner Bot.' });

  return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}

/**
 * Cek apakah user adalah Owner Bot, Server Owner, atau Administrator server.
 * @param {import('discord.js').CommandInteraction} interaction
 * @param {import('discord.js').Client} client
 * @returns {Promise<boolean>}
 */
async function isOwnerOrAdmin(interaction, client) {
  const owner = await isBotOwner(interaction, client);
  if (owner) return true;
  if (interaction.guild?.ownerId === interaction.user?.id) return true;

  const { PermissionFlagsBits } = require('discord.js');
  return !!(
    interaction.member?.permissions?.has(PermissionFlagsBits.Administrator) ||
    interaction.member?.permissions?.has(PermissionFlagsBits.ManageGuild)
  );
}

/**
 * Reply "Akses Ditolak" — khusus untuk command admin/owner server
 * @param {import('discord.js').CommandInteraction} interaction
 */
async function replyNoAccessAdmin(interaction) {
  const { EmbedBuilder, MessageFlags } = require('discord.js');
  const embed = new EmbedBuilder()
    .setColor(0xED4245)
    .setTitle('🚫 Akses Ditolak')
    .setDescription('Perintah konfigurasi ini hanya bisa digunakan oleh **Administrator** atau **Server Owner** demi keamanan data keuangan server.')
    .setFooter({ text: 'Izin Administrator atau Manage Server diperlukan.' });

  return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}

/**
 * Update visibilitas channel penjara (text & voice) berdasarkan keberadaan tahanan.
 * Jika ada tahanan -> channel ditampilkan ke @everyone.
 * Jika tidak ada tahanan -> channel disembunyikan dari @everyone.
 * @param {import('discord.js').Guild} guild
 */
async function updateJailVisibility(guild) {
  const storage = require('./storage');

  const settings = storage.read('settings');
  const jailConfig = settings[guild.id]?.jail;
  if (!jailConfig) return;

  const jailData = storage.read('jail');
  const guildJails = jailData[guild.id] || {};
  const hasPrisoners = Object.keys(guildJails).length > 0;

  // Dapatkan channel text, voice, dan jailRole (cache + fetch fallback)
  const [textChannel, voiceChannel, jailRole] = await Promise.all([
    jailConfig.channelId
      ? (guild.channels.cache.get(jailConfig.channelId) || guild.channels.fetch(jailConfig.channelId).catch(() => null))
      : null,
    jailConfig.voiceChannelId
      ? (guild.channels.cache.get(jailConfig.voiceChannelId) || guild.channels.fetch(jailConfig.voiceChannelId).catch(() => null))
      : null,
    jailConfig.roleId
      ? (guild.roles.cache.get(jailConfig.roleId) || guild.roles.fetch(jailConfig.roleId).catch(() => null))
      : null,
  ]);

  const tasks = [];

  if (textChannel) {
    if (hasPrisoners) {
      // Tampilkan channel text untuk @everyone (tapi tidak bisa kirim pesan, hanya lihat)
      tasks.push(
        textChannel.permissionOverwrites.edit(guild.roles.everyone, {
          ViewChannel: true,
          SendMessages: false
        }).catch(err => console.error(`[Jail Overwrite] Gagal set text show:`, err.message))
      );

      // Berikan izin View & Send untuk role penjara khusus
      if (jailRole) {
        tasks.push(
          textChannel.permissionOverwrites.edit(jailRole, {
            ViewChannel: true,
            SendMessages: true
          }).catch(err => console.error(`[Jail Overwrite] Gagal set jailRole text perms:`, err.message))
        );
      }
    } else {
      // Sembunyikan channel text dari @everyone
      tasks.push(
        textChannel.permissionOverwrites.edit(guild.roles.everyone, {
          ViewChannel: false
        }).catch(err => console.error(`[Jail Overwrite] Gagal set text hide:`, err.message))
      );
    }
  }

  if (voiceChannel) {
    if (hasPrisoners) {
      // Tampilkan channel voice untuk @everyone (tapi tidak bisa connect)
      tasks.push(
        voiceChannel.permissionOverwrites.edit(guild.roles.everyone, {
          ViewChannel: true,
          Connect: false
        }).catch(err => console.error(`[Jail Overwrite] Gagal set voice show:`, err.message))
      );

      // Berikan izin View & Connect untuk role penjara khusus
      if (jailRole) {
        tasks.push(
          voiceChannel.permissionOverwrites.edit(jailRole, {
            ViewChannel: true,
            Connect: true,
            Speak: true
          }).catch(err => console.error(`[Jail Overwrite] Gagal set jailRole voice perms:`, err.message))
        );
      }
    } else {
      // Sembunyikan channel voice dari @everyone
      tasks.push(
        voiceChannel.permissionOverwrites.edit(guild.roles.everyone, {
          ViewChannel: false
        }).catch(err => console.error(`[Jail Overwrite] Gagal set voice hide:`, err.message))
      );
    }
  }

  await Promise.all(tasks);
}

/**
 * Menjadwalkan pembebasan otomatis tahanan tepat pada releaseTime dan melacak timernya di client.
 * @param {import('discord.js').Guild} guild
 * @param {string} userId
 * @param {number} releaseTime
 * @param {import('discord.js').Client} client
 */
function scheduleJailRelease(guild, userId, releaseTime, client) {
  if (!guild || !userId || !client) return null;
  if (!client.jailTimers) client.jailTimers = new Map();

  const timerKey = `${guild.id}_${userId}`;
  if (client.jailTimers.has(timerKey)) {
    clearTimeout(client.jailTimers.get(timerKey));
    client.jailTimers.delete(timerKey);
  }

  const MAX_TIMEOUT_MS = 2147483647;
  const delay = Math.max(0, (releaseTime || 0) - Date.now());
  const safeDelay = Math.min(delay, MAX_TIMEOUT_MS);

  const timer = setTimeout(async () => {
    client.jailTimers.delete(timerKey);
    try {
      const storage = require('./storage');
      const currentJailData = storage.read('jail') || {};
      const entry = currentJailData[guild.id]?.[userId];
      if (!entry) return; // Sudah dibebaskan via bail atau scheduler

      // Jika delay di-clamp atau user di-jail ulang dengan releaseTime baru yang belum tiba
      if (entry.releaseTime && entry.releaseTime - Date.now() > 1000) {
        scheduleJailRelease(guild, userId, entry.releaseTime, client);
        return;
      }

      console.log(`🔓 [Jail Auto-Release] Timer fired for ${userId} in guild ${guild.id}`);
      const currentGuild = client.guilds?.cache?.get(guild.id)
        || (client.guilds?.fetch ? await client.guilds.fetch(guild.id).catch(() => null) : null)
        || guild;

      if (currentGuild) {
        await releaseFromJail(currentGuild, userId, client, true);
      }
    } catch (err) {
      console.error('[Jail Auto-Release] Error:', err);
    }
  }, safeDelay);

  client.jailTimers.set(timerKey, timer);
  return timer;
}

/**
 * Membebaskan member dari penjara dan mengembalikan role/nickname/voice ke semula secara aman.
 * @param {import('discord.js').Guild} guild
 * @param {string} userId
 * @param {import('discord.js').Client} client
 * @param {boolean} isAuto
 * @returns {Promise<boolean>}
 */
async function releaseFromJail(guild, userId, client, isAuto = true) {
  if (!guild || !userId) return false;
  const storage = require('./storage');
  const { EmbedBuilder } = require('discord.js');

  // Batalkan timer aktif jika ada agar tidak terjadi eksekusi ganda
  if (client?.jailTimers) {
    const timerKey = `${guild.id}_${userId}`;
    if (client.jailTimers.has(timerKey)) {
      clearTimeout(client.jailTimers.get(timerKey));
      client.jailTimers.delete(timerKey);
    }
  }

  const currentJailData = storage.read('jail') || {};
  const data = currentJailData[guild.id]?.[userId];
  if (!data) return false; // Sudah dibebaskan atau tidak sedang dipenjara

  // 1. Hapus dari database terlebih dahulu agar enforcer langsung mengenali dia bebas
  delete currentJailData[guild.id][userId];
  storage.write('jail', currentJailData);

  // 2. Perbarui visibilitas channel jail
  await updateJailVisibility(guild).catch(() => {});

  const settings = storage.read('settings') || {};
  const jailConfig = settings[guild.id]?.jail;

  // 3. Ambil data member terbaru (force fetch agar cache role tidak stale)
  let member = await guild.members.fetch({ user: userId, force: true })
    .catch(() => guild.members.fetch(userId).catch(() => guild.members.cache.get(userId) || null));

  if (member) {
    const jailRoleId = jailConfig?.roleId;

    // 3a & 3b. Restore role secara atomik dalam satu kali roles.set agar tidak terkena stale-cache bug
    // saat remove(jailRole) diikuti add(originalRoles)
    const currentUneditableRoles = member.roles.cache
      .filter(r => r.id !== guild.id && r.id !== jailRoleId && (r.managed || !r.editable))
      .map(r => r.id);

    const restorableRoles = Array.isArray(data.originalRoles)
      ? [...new Set(data.originalRoles)].filter(rId => {
          if (!rId || rId === guild.id || rId === jailRoleId) return false;
          const r = guild.roles.cache.get(rId);
          return r && !r.managed && r.editable;
        })
      : [];

    const targetRoles = [...new Set([...currentUneditableRoles, ...restorableRoles])];

    try {
      await member.roles.set(targetRoles, isAuto ? 'Masa tahanan jail selesai' : 'Dibebaskan dari penjara (Bail)');
    } catch (err) {
      console.warn(`[Jail Release] roles.set gagal untuk ${userId} (${err.message}), mencoba fallback remove + add...`);
      if (jailRoleId && member.roles.cache.has(jailRoleId)) {
        member = await member.roles.remove(jailRoleId).catch(remErr => {
          console.warn(`[Jail Release] Gagal melepas role penjara untuk ${userId}:`, remErr.message);
          return member;
        });
      }
      for (const rId of restorableRoles) {
        if (!member.roles.cache.has(rId)) {
          member = await member.roles.add(rId).catch(() => member);
        }
      }
    }

    // 3c. Kembalikan nickname ke semula jika berubah
    const targetNick = data.originalNick ?? null;
    if (member.nickname !== targetNick) {
      await member.setNickname(targetNick).catch(err => {
        console.warn(`[Jail Release] Gagal restore nickname ${userId}:`, err.message);
      });
    }

    // 3d. Kembalikan ke voice channel asal jika sedang berada di voice channel penjara
    if (jailConfig?.voiceChannelId && member.voice?.channelId === jailConfig.voiceChannelId) {
      let movedBack = false;
      if (data.originalVoiceChannelId && data.originalVoiceChannelId !== jailConfig.voiceChannelId) {
        const origChannel = guild.channels.cache.get(data.originalVoiceChannelId)
          || await guild.channels.fetch(data.originalVoiceChannelId).catch(() => null);
        if (origChannel) {
          await member.voice.setChannel(origChannel)
            .then(() => { movedBack = true; })
            .catch(() => {});
        }
      }
      if (!movedBack) {
        await member.voice.disconnect('Bebas dari penjara!').catch(() => {});
      }
    }
  }

  // 4. Kirim embed pembebasan ke channel penjara jika tersedia
  if (jailConfig?.channelId) {
    const jailChannel = guild.channels.cache.get(jailConfig.channelId)
      || await guild.channels.fetch(jailConfig.channelId).catch(() => null);
    if (jailChannel) {
      const freeEmbed = new EmbedBuilder()
        .setColor(0x57F287)
        .setTitle(isAuto ? '🔓 NARAPIDANA DIBEBASKAN!' : '🔓 BAIL DIKABULKAN!')
        .setDescription(isAuto
          ? `<@${userId}> telah menyelesaikan masa tahanannya dan resmi bebas! Semoga kapok ya~ 😄`
          : `<@${userId}> berhasil dibebaskan dari penjara! 🍀`)
        .setFooter({ text: '🏛️ Pengadilan Server' })
        .setTimestamp();

      await jailChannel.send({ content: `🎉 <@${userId}> kamu bebas!`, embeds: [freeEmbed] }).catch(() => {});
    }
  }

  console.log(`🔓 [Jail Release] Berhasil membebaskan ${userId} di guild ${guild.name} (${isAuto ? 'Auto-Release' : 'Bail'})`);
  return true;
}

/**
 * Bersihkan query musik:
 * - Hapus parameter YouTube Radio / Mix (list=RD..., list=RDMM..., start_radio=1, si=..., index=...)
 * - Mengembalikan URL video bersih agar tidak memicu error YouTube Mix non-ekstrak
 */
function cleanMusicQuery(input) {
  if (!input || typeof input !== 'string') return input;
  let q = input.trim();

  // Bersihkan link YouTube
  if (/(?:youtube\.com|youtu\.be)/i.test(q)) {
    try {
      const ytMatch = q.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|v\/))([a-zA-Z0-9_-]{11})/i);
      const listMatch = q.match(/[?&]list=([a-zA-Z0-9_-]+)/i);
      const isUserPlaylist = listMatch && (listMatch[1].startsWith('PL') || listMatch[1].startsWith('OLAK'));

      // Jika ada video ID dan BUKAN playlist publik (misal list=RD... auto mix), ubah jadi direct video URL
      if (ytMatch && !isUserPlaylist) {
        return `https://www.youtube.com/watch?v=${ytMatch[1]}`;
      }
    } catch (_) {}
  }
  return q;
}

module.exports = {
  checkVoiceChannel,
  checkQueue,
  isBotOwner,
  isOwnerOrMod,
  isOwnerOrAdmin,
  replyNoAccess,
  replyNoAccessMod,
  replyNoAccessAdmin,
  updateJailVisibility,
  scheduleJailRelease,
  releaseFromJail,
  cleanMusicQuery
};
