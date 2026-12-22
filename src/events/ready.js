const { ActivityType, REST, Routes, Events } = require('discord.js');
const fs = require('fs');
const path = require('path');
const { buildMorningMessage } = require('../utils/morningMessage');
const { buildNightMessage } = require('../utils/nightMessage');
const { loadAllSettings } = require('../utils/storage');
const { initVoiceTracker } = require('../utils/voiceTracker');
const { initInviteTracker } = require('../utils/inviteTracker');
const storage = require('../utils/storage');

module.exports = {
  name: Events.ClientReady,
  once: true,
  async execute(client) {
    console.log(`\n🎵 ================================`);
    console.log(`✅ Bot online sebagai: ${client.user.tag}`);
    console.log(`📊 Melayani ${client.guilds.cache.size} server`);
    console.log(`🎵 ================================\n`);

    // =============================================
    // LOAD SETTINGS & INIT VOICE TRACKER & INVITE TRACKER
    // =============================================
    await storage.initCloudStorage();
    loadAllSettings(client);
    initVoiceTracker(client);
    initInviteTracker(client).catch(err => {
      console.warn('[ready] Gagal inisialisasi invite tracker:', err.message);
    });

    try {
      const { initGiveawayScheduler } = require('../utils/giveawayHelper');
      initGiveawayScheduler(client).catch(err => {
        console.warn('[ready] Gagal inisialisasi giveaway scheduler:', err.message);
      });
    } catch (gwInitErr) {
      console.warn('[ready] Gagal memuat giveaway scheduler:', gwInitErr.message);
    }

    // =============================================
    // SAWERIA WEBHOOK SERVER INITIALIZATION
    // =============================================
    try {
      const { startSaweriaWebhookServer } = require('../utils/saweriaWebhook');
      startSaweriaWebhookServer(client);
    } catch (swErr) {
      console.error('⚠️ [Saweria Startup] Gagal menyalakan webhook server:', swErr.message);
    }

    // =============================================
    // SOCIAL MEDIA TRACKER (TIKTOK & INSTAGRAM)
    // =============================================
    try {
      const { initSocmedScheduler } = require('../utils/socmedTracker');
      initSocmedScheduler(client);
    } catch (socErr) {
      console.error('⚠️ [Socmed Startup] Gagal inisialisasi socmed tracker:', socErr.message);
    }

    // =============================================
    // TIKTOK FLAME STREAK LEADERBOARD & UPDATE BROADCAST
    // =============================================
    try {
      const { updateLiveStreakLeaderboard, broadcastStreakUpdate } = require('../utils/streakHelper');
      updateLiveStreakLeaderboard(client).catch(() => {});
      broadcastStreakUpdate(client).catch(() => {});
    } catch (stkErr) {
      console.warn('⚠️ [Streak Leaderboard Startup] Gagal inisialisasi:', stkErr.message);
    }

    // =============================================
    // AUTO-RECONNECT 24/7 VOICE CHANNELS
    // =============================================
    try {
      const { getVoiceConnection } = require('@discordjs/voice');
      for (const [guildId, config] of (client.stay247Settings || new Map()).entries()) {
        if (config && config.enabled && config.channelId) {
          const guild = client.guilds.cache.get(guildId);
          if (!guild) continue;
          const channel = guild.channels.cache.get(config.channelId) || await guild.channels.fetch(config.channelId).catch(() => null);
          if (channel) {
            try {
              const ghostConn = getVoiceConnection(guildId);
              if (ghostConn) ghostConn.destroy();
              await client.distube.voices.join(channel);
              console.log(`🔊 [24/7 Startup] Berhasil auto-join ke voice channel: ${channel.name} (${guild.name})`);
            } catch (joinErr) {
              console.warn(`⚠️ [24/7 Startup] Gagal auto-join ke voice channel ${channel.name} (${guild.name}):`, joinErr.message);
            }
          }
        }
      }
    } catch (vErr) {
      console.warn('⚠️ [24/7 Startup] Error saat inisialisasi koneksi 24/7:', vErr.message);
    }

    // Auto-deploy slash commands saat bot start
    try {
      const commands = [];
      const commandsPath = path.join(__dirname, '..', 'commands');
      for (const file of fs.readdirSync(commandsPath).filter(f => f.endsWith('.js'))) {
        const mod = require(path.join(commandsPath, file));
        const cmds = Array.isArray(mod) ? mod : [mod];
        for (const cmd of cmds) {
          if (cmd.data) commands.push(cmd.data.toJSON());
          // Tangani export object {birthday, ...}
          if (!cmd.data && typeof cmd === 'object') {
            for (const val of Object.values(cmd)) {
              if (val && val.data) commands.push(val.data.toJSON());
            }
          }
        }
      }

      const rest = new REST().setToken(process.env.DISCORD_TOKEN);
      await rest.put(Routes.applicationCommands(client.user.id), { body: commands });
      console.log(`✅ [Auto-Deploy] ${commands.length} slash commands berhasil didaftarkan!`);
    } catch (err) {
      console.error('⚠️ [Auto-Deploy] Gagal deploy slash commands:', err.message);
    }

    // Set activity
    const activities = [
      { name: '🎵 qp [lagu] untuk memutar musik!', type: ActivityType.Playing },
      { name: '🎶 qhelp untuk bantuan', type: ActivityType.Listening },
      { name: `${client.guilds.cache.size} server`, type: ActivityType.Watching },
    ];
    let i = 0;
    setInterval(() => {
      client.user.setActivity(activities[i % activities.length].name, {
        type: activities[i % activities.length].type,
      });
      i++;
    }, 60000);

    // =============================================
    // INITIAL VOICE IMMUNITY RECOVERY SWEEP
    // =============================================
    const { enforceBotVoiceImmunity, broadcastVoiceNightReminder } = require('../utils/voiceWelcome');
    for (const guild of client.guilds.cache.values()) {
      enforceBotVoiceImmunity(guild, client).catch(() => { });
    }

    // =============================================
    // MASTER SCHEDULER — cek setiap menit (WIB)
    // =============================================
    if (!client.morningSettings) client.morningSettings = new Map();
    if (!client.nightSettings) client.nightSettings = new Map();

    const lastSentMorning = new Map();
    const lastSentNight = new Map();
    const lastSentAnnounce = new Map(); // key: `${guildId}_${id}`
    let lastBirthdayCheck = ''; // "DD-MM" string
    let lastVoiceNightReminder = ''; // "DD-MM" string
    let lastBossRaidSpawnCheck = ''; // "DD-MM" string
    let lastBossWarning30 = ''; // "DD-MM" string (30 menit sebelum spawn)
    let lastBossWarning10 = ''; // "DD-MM" string (10 menit sebelum spawn)
    let lastBossDespawnCheck = ''; // "DD-MM" string (akhir sesi spawn)

    setInterval(async () => {
      // ====== Hitung waktu WIB sekarang ======
      const nowUTC = new Date();
      const wibOffset = 7 * 60;
      const nowWIB = new Date(nowUTC.getTime() + wibOffset * 60 * 1000);
      const currentHour = nowWIB.getUTCHours();
      const currentMinute = nowWIB.getUTCMinutes();
      const currentDay = nowWIB.getUTCDate();
      const currentDayOfWeek = nowWIB.getUTCDay(); // 0 = Minggu, 6 = Sabtu
      const currentMonth = nowWIB.getUTCMonth() + 1;
      const currentYear = nowWIB.getUTCFullYear();
      // Key menyertakan tanggal agar setiap hari dianggap unik (bukan hanya jam:menit)
      const currentTimeKey = `${currentYear}-${currentMonth}-${currentDay} ${currentHour}:${String(currentMinute).padStart(2, '0')}`;
      const birthdayKey = `${currentDay}-${currentMonth}`;

      // ====== TIKTOK FLAME STREAK SCHEDULER (22:00 Reminder & 00:00 Rollover) ======
      try {
        const { checkStreakScheduler } = require('../utils/streakHelper');
        await checkStreakScheduler(client);
      } catch (stErr) {
        console.warn('[ready] Gagal memeriksa scheduler streak:', stErr.message);
      }

      // ====== 1. MORNING SCHEDULER ======
      for (const [guildId, config] of client.morningSettings.entries()) {
        if (!config.enabled || !config.channelId) continue;
        if (config.hour !== currentHour || config.minute !== currentMinute) continue;
        if (lastSentMorning.get(guildId) === currentTimeKey) continue;

        try {
          const guild = client.guilds.cache.get(guildId);
          if (!guild) continue;

          const channel = await guild.channels.fetch(config.channelId).catch(() => null);
          if (!channel) {
            console.warn(`[Morning] ⚠️ Channel ${config.channelId} tidak ditemukan di guild ${guild.name}. Auto-disable.`);
            config.enabled = false;
            client.morningSettings.set(guildId, config);
            storage.saveGuildSetting(guildId, 'morning', config);
            continue;
          }

          const { content, embeds } = buildMorningMessage(guild);
          await channel.send({ content, embeds });
          lastSentMorning.set(guildId, currentTimeKey);
          console.log(`☀️ [Morning] Terkirim ke ${guild.name} (${currentTimeKey} WIB)`);
        } catch (err) {
          console.error(`[Morning] Gagal kirim ke guild ${guildId}:`, err.message);
        }
      }

      // ====== 2. NIGHT SCHEDULER ======
      for (const [guildId, config] of client.nightSettings.entries()) {
        if (!config.enabled || !config.channelId) continue;
        if (config.hour !== currentHour || config.minute !== currentMinute) continue;
        if (lastSentNight.get(guildId) === currentTimeKey) continue;

        try {
          const guild = client.guilds.cache.get(guildId);
          if (!guild) continue;

          const channel = await guild.channels.fetch(config.channelId).catch(() => null);
          if (!channel) {
            console.warn(`[Night] ⚠️ Channel ${config.channelId} tidak ditemukan di guild ${guild.name}. Auto-disable.`);
            config.enabled = false;
            client.nightSettings.set(guildId, config);
            storage.saveGuildSetting(guildId, 'night', config);
            continue;
          }

          const { content, embeds } = buildNightMessage(guild);
          await channel.send({ content, embeds });
          lastSentNight.set(guildId, currentTimeKey);
          console.log(`🌙 [Night] Terkirim ke ${guild.name} (${currentTimeKey} WIB)`);
        } catch (err) {
          console.error(`[Night] Gagal kirim ke guild ${guildId}:`, err.message);
        }
      }

      // ====== 2.5. VOICE NIGHT REST REMINDER (22:00 WIB) ======
      // Syarat: Jam 22:00 WIB, di VC yang ada botnya, terdapat LEBIH DARI 1 ORANG member aktif
      if (currentHour === 22 && currentMinute === 0 && lastVoiceNightReminder !== birthdayKey) {
        lastVoiceNightReminder = birthdayKey;
        try {
          await broadcastVoiceNightReminder(client);
        } catch (vErr) {
          console.error('⚠️ [Voice Night Reminder] Error:', vErr.message);
        }
      }

      // ====== 2.6. WORLD BOSS PRE-SPAWN COUNTDOWN WARNING (SABTU 18:30 & 18:50 WIB) ======
      if (currentDayOfWeek === 6 && currentHour === 18 && currentMinute === 30 && lastBossWarning30 !== birthdayKey) {
        lastBossWarning30 = birthdayKey;
        try {
          const { checkAndBroadcastBossWarning } = require('../utils/dungeonBoss');
          if (checkAndBroadcastBossWarning) await checkAndBroadcastBossWarning(client, 30);
          console.log(`⏰ [Boss Raid Warning] Peringatan 30 menit menuju spawn berhasil disiarkan.`);
        } catch (wErr) {
          console.error('⚠️ [Boss Warning 30m Error]:', wErr.message);
        }
      }

      if (currentDayOfWeek === 6 && currentHour === 18 && currentMinute === 50 && lastBossWarning10 !== birthdayKey) {
        lastBossWarning10 = birthdayKey;
        try {
          const { checkAndBroadcastBossWarning } = require('../utils/dungeonBoss');
          if (checkAndBroadcastBossWarning) await checkAndBroadcastBossWarning(client, 10);
          console.log(`⏰ [Boss Raid Warning] Peringatan 10 menit menuju spawn berhasil disiarkan.`);
        } catch (wErr) {
          console.error('⚠️ [Boss Warning 10m Error]:', wErr.message);
        }
      }

      // ====== 2.7. WORLD BOSS RAID SPAWN & AWAKEN (SABTU 19:00 WIB) ======
      if (currentDayOfWeek === 6 && currentHour === 19 && currentMinute === 0 && lastBossRaidSpawnCheck !== birthdayKey) {
        lastBossRaidSpawnCheck = birthdayKey;
        try {
          const { checkAndBroadcastBossSpawn } = require('../utils/dungeonBoss');
          if (checkAndBroadcastBossSpawn) {
            await checkAndBroadcastBossSpawn(client);
            console.log(`👹 [Boss Raid] Kemunculan World Boss hari Sabtu jam 19:00 WIB berhasil disiarkan.`);
          }
        } catch (bossSpawnErr) {
          console.error('⚠️ [Boss Raid Spawn Error]:', bossSpawnErr.message);
        }
      }

      // ====== 2.8. WORLD BOSS DESPAWN (SABTU 23:59 WIB - AKHIR JENDELA RAID & AUTO CLEANUP) ======
      if (currentDayOfWeek === 6 && currentHour === 23 && currentMinute === 59 && lastBossDespawnCheck !== birthdayKey) {
        lastBossDespawnCheck = birthdayKey;
        try {
          const { checkAndDespawnBoss } = require('../utils/dungeonBoss');
          if (checkAndDespawnBoss) {
            await checkAndDespawnBoss(client);
            console.log(`🌑 [Boss Raid] Cek despawn World Boss jam 23:59 WIB selesai.`);
          }
        } catch (bossDespawnErr) {
          console.error('⚠️ [Boss Raid Despawn Error]:', bossDespawnErr.message);
        }
      } else if (currentDayOfWeek !== 6 || currentHour < 19) {
        // Auto-cleanup jika di luar jam raid tapi masih ada boss berstatus ACTIVE yang belum despawn
        try {
          const { checkAndDespawnBoss } = require('../utils/dungeonBoss');
          if (checkAndDespawnBoss) await checkAndDespawnBoss(client);
        } catch (_) { }
      }

      // ====== 3. ANNOUNCEMENT SCHEDULER ======
      const allAnnouncements = storage.read('announcements');
      for (const [guildId, list] of Object.entries(allAnnouncements)) {
        if (!Array.isArray(list)) continue;
        const guild = client.guilds.cache.get(guildId);
        if (!guild) continue;

        for (const announcement of list) {
          if (announcement.hour !== currentHour || announcement.minute !== currentMinute) continue;
          const key = `${guildId}_${announcement.id}`;
          if (lastSentAnnounce.get(key) === currentTimeKey) continue;

          try {
            const channel = await guild.channels.fetch(announcement.channelId).catch(() => null);
            if (!channel) {
              console.warn(`[Announce] ⚠️ Channel ${announcement.channelId} tidak ditemukan. Skip.`);
              continue;
            }

            const { EmbedBuilder } = require('discord.js');
            // Konversi \n literal menjadi newline nyata
            const pesanDisplay = announcement.pesan.replace(/\\n/g, '\n');
            const embed = new EmbedBuilder()
              .setColor(0x5865F2)
              .setTitle('📢 Pengumuman Terjadwal')
              .setDescription(pesanDisplay)
              .setFooter({ text: `${guild.name} • Pengumuman Otomatis`, iconURL: guild.iconURL({ dynamic: true }) || undefined })
              .setTimestamp();

            if (announcement.imageUrl) embed.setImage(announcement.imageUrl);

            await channel.send({ embeds: [embed] });
            lastSentAnnounce.set(key, currentTimeKey);
            console.log(`📢 [Announce] Terkirim ke ${guild.name} (${currentTimeKey} WIB)`);
          } catch (err) {
            console.error(`[Announce] Gagal kirim ke guild ${guildId}:`, err.message);
          }
        }
      }

      // ====== 4. BIRTHDAY SCHEDULER (cek berkala otomatis WIB) ======
      // Cek otomatis setiap pergantian hari jam 00:01 WIB atau setiap jam jika ada member yang terlewat
      if (currentMinute === 1) {
        try {
          const { checkAndSendGuildBirthdays } = require('../utils/birthdayHelper');
          await checkAndSendGuildBirthdays(client);
        } catch (bdayErr) {
          console.error('[Birthday Scheduler Error]:', bdayErr.message);
        }
      }

      // ====== 5. EVENT REMINDER SCHEDULER ======
      const eventsData = storage.read('events');
      for (const [guildId, guildEvents] of Object.entries(eventsData)) {
        if (!Array.isArray(guildEvents)) continue;
        const guild = client.guilds.cache.get(guildId);
        if (!guild) continue;

        let modified = false;

        for (const evt of guildEvents) {
          if (!evt.timestamp || evt.timestamp < Date.now()) continue;

          const timeUntil = evt.timestamp - Date.now();
          const minutesUntil = timeUntil / (1000 * 60);

          // Reminder 30 menit sebelum event
          if (minutesUntil <= 30 && minutesUntil > 29 && !evt.reminded30m) {
            evt.reminded30m = true;
            modified = true;

            const channel = await guild.channels.fetch(evt.channelId).catch(() => null);
            if (channel) {
              const attendeeMentions = evt.attendees.map(id => `<@${id}>`).join(' ');
              const { EmbedBuilder } = require('discord.js');

              const embed = new EmbedBuilder()
                .setColor('#FFA500')
                .setTitle(`⏰ Pengingat Event: ${evt.name}`)
                .setDescription(
                  `**Event dimulai dalam 30 menit!**\n\n` +
                  `📅 Bersiap-siaplah, event akan segera dimulai!\n` +
                  `✅ **${evt.attendees.length} member** sudah mendaftar hadir.`
                )
                .setFooter({ text: `ID: ${evt.id}` })
                .setTimestamp();

              await channel.send({
                content: `⏰ **Pengingat!** ${attendeeMentions}`,
                embeds: [embed]
              }).catch(err => console.error(`[Event Reminder] Gagal kirim pengingat:`, err.message));

              console.log(`⏰ [Event] Pengingat 30 menit terkirim untuk "${evt.name}" di ${guild.name}`);
            }
          }
        }

        // Bersihkan event yang sudah lewat lebih dari 24 jam
        const filtered = guildEvents.filter(e => e.timestamp > Date.now() - (24 * 60 * 60 * 1000));
        if (filtered.length !== guildEvents.length) {
          eventsData[guildId] = filtered;
          modified = true;
        }

        if (modified) storage.write('events', eventsData);
      }

      // ====== 6. TIME CAPSULE SCHEDULER ======
      const capsulesData = storage.read('timecapsules');
      for (const [guildId, guildCapsules] of Object.entries(capsulesData)) {
        if (!Array.isArray(guildCapsules)) continue;
        const guild = client.guilds.cache.get(guildId);
        if (!guild) continue;

        let capsuleModified = false;

        for (const cap of guildCapsules) {
          if (cap.opened || !cap.targetTimestamp) continue;

          // Cek apakah waktu buka sudah tiba
          if (Date.now() >= cap.targetTimestamp) {
            cap.opened = true;
            capsuleModified = true;

            const { EmbedBuilder } = require('discord.js');
            const timeAgoDays = Math.round((Date.now() - cap.createdAt) / (1000 * 60 * 60 * 24));

            const embed = new EmbedBuilder()
              .setColor('#5865F2')
              .setTitle('📮 Kapsul Waktu Telah Dibuka')
              .setDescription(
                `Hai <@${cap.userId}>! Sebuah pesan rahasia yang kamu kunci pada masa lalu akhirnya tiba di hari ini!\n\n` +
                `📜 **Pesan Dari Masa Lalu:**\n` +
                `> *“${cap.message}”*\n\n` +
                `⏱️ *Pesan ini kamu tulis sekitar **${timeAgoDays > 0 ? `${timeAgoDays} hari` : 'beberapa saat'}** yang lalu.*`
              )
              .setFooter({ text: `${guild.name} • Time Capsule System • ID: ${cap.id}` })
              .setTimestamp();

            // Kirim via DM atau Channel
            if (cap.targetMode === 'dm') {
              guild.members.fetch(cap.userId).then(member => {
                member.send({ embeds: [embed] }).catch(() => {
                  // Fallback kirim ke channel jika DM terkunci
                  const channel = guild.channels.cache.get(cap.channelId);
                  if (channel) channel.send({ content: `📮 <@${cap.userId}> *(DM terkunci, kapsul dikirimkan ke sini)*`, embeds: [embed] }).catch(() => { });
                });
              }).catch(() => { });
            } else {
              const channel = guild.channels.cache.get(cap.channelId);
              if (channel) {
                channel.send({ content: `📮 **Kapsul Waktu Terbuka!** <@${cap.userId}>`, embeds: [embed] }).catch(() => { });
              }
            }

            console.log(`📮 [Time Capsule] Kapsul ${cap.id} milik ${cap.userName} telah dibuka di ${guild.name}`);
          }
        }

        // Hapus kapsul yang sudah dibuka lebih dari 7 hari
        const remainingCapsules = guildCapsules.filter(c => !c.opened || (c.opened && Date.now() - c.targetTimestamp < 7 * 24 * 60 * 60 * 1000));
        if (remainingCapsules.length !== guildCapsules.length) {
          capsulesData[guildId] = remainingCapsules;
          capsuleModified = true;
        }

        if (capsuleModified) storage.write('timecapsules', capsulesData);
      }

      // ====== 7. GACHA ROLE, THRONE DUEL & MONTHLY SEASON RESET CHECKER ======
      try {
        const { checkAndExpireGachaRoles, checkAndExpireThroneDuels, checkAndExecuteSeasonReset } = require('../commands/gacha');
        await checkAndExpireGachaRoles(client);
        if (checkAndExpireThroneDuels) await checkAndExpireThroneDuels(client);
        if (checkAndExecuteSeasonReset) await checkAndExecuteSeasonReset(client);
      } catch (gachaExpErr) {
        console.error('[Gacha Role/Duel/Season Expiry Error]:', gachaExpErr.message);
      }

      // ====== 8. REALTIME LIVE PANELS AUTO-SYNC (LEADERBOARD & GACHA LOUNGE HUB) — setiap 5 menit ======
      if (currentMinute % 5 === 0) {
        try {
          const { updateLiveLeaderboardChannel } = require('../utils/dungeonBoss');
          const { updateHubPanelIfExists } = require('../commands/gacha');
          for (const guild of client.guilds.cache.values()) {
            updateLiveLeaderboardChannel(guild, client).catch(() => { });
            updateHubPanelIfExists(guild, client).catch(() => { });
          }
        } catch (liveSyncErr) {
          console.error('[Live Panels Auto-Sync Error]:', liveSyncErr.message);
        }
      }

      // ====== 9. JAIL SENTENCE EXPIRY SCHEDULER ======
      try {
        const jailData = storage.read('jail');
        const nowMs = Date.now();
        const { releaseFromJail } = require('../utils/helpers');
        for (const [guildId, guildJails] of Object.entries(jailData)) {
          const guild = client.guilds.cache.get(guildId);
          if (!guild) continue;
          for (const [userId, data] of Object.entries(guildJails)) {
            if (data.releaseTime && data.releaseTime <= nowMs) {
              console.log(`🔓 [Jail Scheduler] Masa tahanan ${userId} habis di ${guild.name}. Membebaskan...`);
              await releaseFromJail(guild, userId, client, true).catch(err => {
                console.error(`[Jail Scheduler Error] Gagal membebaskan ${userId}:`, err.message);
              });
            }
          }
        }
      } catch (jailSchedErr) {
        console.error('[Jail Scheduler Error]:', jailSchedErr.message);
      }

      // ====== 10. GIVEAWAY SCHEDULER ======
      try {
        const { checkGiveawaysScheduler } = require('../utils/giveawayHelper');
        await checkGiveawaysScheduler(client);
      } catch (gwSchedErr) {
        console.error('[Giveaway Scheduler Error]:', gwSchedErr.message);
      }

    }, 60 * 1000); // cek setiap 60 detik

    console.log('✅ [Schedulers] Morning, Night, Announce, Birthday, Event, Time Capsule, Gacha Role Expiry schedulers aktif!');

    // =============================================
    // INITIAL STARTUP PANELS REFRESH & BIRTHDAY CATCHUP (1x on boot)
    // =============================================
    setTimeout(async () => {
      // Catch-up cek ucapan ulang tahun member saat bot baru online
      try {
        const { checkAndSendGuildBirthdays } = require('../utils/birthdayHelper');
        await checkAndSendGuildBirthdays(client);
      } catch (bdayStartErr) {
        console.warn('[Birthday Startup Catchup Error]:', bdayStartErr.message);
      }

      // AUTO-REFRESH ALL DISCORD PANELS ON STARTUP (Gacha Hub, Leaderboard, Arena Duel, Member Map)
      try {
        const { autoSyncAllGachaPanels } = require('../commands/gacha');
        for (const guild of client.guilds.cache.values()) {
          if (autoSyncAllGachaPanels) {
            await autoSyncAllGachaPanels(guild, client).catch(() => { });
          }

          // Realtime auto-sync panel peta member jika terpasang
          try {
            const { updateMemberMapPanel } = require('../utils/memberMapHelper');
            if (updateMemberMapPanel) await updateMemberMapPanel(guild, client).catch(() => { });
          } catch (_) { }
        }
        console.log('✅ [PanelSync] Seluruh panel Discord (Gacha Hub, Leaderboard, Arena Duel, Member Map) berhasil disinkronisasi & diperbarui otomatis.');
      } catch (panelSyncErr) {
        console.warn('[PanelSync] Startup panel refresh failed:', panelSyncErr.message);
      }
    }, 4000);

    // =============================================
    // FLUSH ACTIVE VOICE SESSIONS (EVERY 5 MINUTES)
    // =============================================
    const { isUserInVoice, flushAllActiveSessions } = require('../utils/voiceTracker');
    setInterval(() => {
      try {
        flushAllActiveSessions();
      } catch (err) {
        console.warn('[VoiceTracker] Periodic flush failed:', err.message);
      }
    }, 5 * 60 * 1000); // Flush every 5 minutes (also flushed on shutdown)

    // =============================================
    // AUTO-SYNC PUBLISHED CARDS FOR ACTIVE VOICE USERS (EVERY 10 MINUTES)
    // =============================================
    setInterval(async () => {
      try {
        // Sync published cards for active voice users only (throttled to reduce Canvas CPU usage)
        const cardsData = storage.read('cards');
        const { publishCardToChannel } = require('../utils/cardHandler');
        for (const guild of client.guilds.cache.values()) {
          const guildCards = cardsData[guild.id] || {};

          for (const [userId, userCard] of Object.entries(guildCards)) {
            // Hanya perbarui jika kartu sudah ada dan user sedang aktif di Voice Channel
            if (userCard.publishedMessageId && isUserInVoice(guild.id, userId)) {
              const member = guild.members.cache.get(userId) || await guild.members.fetch(userId).catch(() => null);
              if (member) {
                await publishCardToChannel(guild, member, client, true).catch(() => { });
              }
            }
          }

          // Auto-sync panel peta member jika terpasang
          try {
            const { updateMemberMapPanel } = require('../utils/memberMapHelper');
            await updateMemberMapPanel(guild, client);
          } catch (_) { }
        }
      } catch (err) {
        console.warn('[CardSync] Auto-sync published cards failed:', err.message);
      }
    }, 10 * 60 * 1000); // Live sync every 10 minutes

    // =============================================
    // STARTUP JAIL RELEASE RE-SCHEDULER & FAST SWEEP
    // =============================================
    try {
      const jailData = storage.read('jail');
      const { releaseFromJail, updateJailVisibility, scheduleJailRelease } = require('../utils/helpers');
      let jailCount = 0;

      for (const [guildId, guildJails] of Object.entries(jailData)) {
        if (!guildJails || typeof guildJails !== 'object') continue;
        const guild = client.guilds.cache.get(guildId);
        if (!guild) continue;

        for (const [userId, data] of Object.entries(guildJails)) {
          const timeLeft = (data.releaseTime || 0) - Date.now();
          jailCount++;

          if (timeLeft <= 0) {
            // Waktu tahanan habis saat bot mati -> langsung bebaskan
            console.log(`🔓 [Jail Startup] Melepas ${userId} karena masa tahanan sudah habis saat offline.`);
            await releaseFromJail(guild, userId, client, true);
          } else {
            // Masih ada sisa waktu -> jadwalkan pelepasan via timer tracker terpusat
            console.log(`🔒 [Jail Startup] Menjadwalkan pelepasan ${userId} dalam ${Math.max(1, Math.round(timeLeft / 1000))} detik.`);
            scheduleJailRelease(guild, userId, data.releaseTime, client);
          }
        }

        // Set visibilitas awal pada boot
        await updateJailVisibility(guild).catch(() => { });
      }
      if (jailCount > 0) {
        console.log(`✅ [Jail Startup] Berhasil memproses ${jailCount} tahanan aktif.`);
      }
    } catch (jailErr) {
      console.error('⚠️ [Jail Startup] Gagal memproses data jail pada boot:', jailErr.message);
    }

    // Backup sweep ringan setiap 10 detik (membaca memory cache 0ms) agar tahanan tidak pernah telat bebas
    setInterval(async () => {
      try {
        const currentJailData = storage.read('jail') || {};
        const { releaseFromJail } = require('../utils/helpers');
        const nowMs = Date.now();
        for (const [gId, gJails] of Object.entries(currentJailData)) {
          if (!gJails || typeof gJails !== 'object') continue;
          const guild = client.guilds.cache.get(gId);
          if (!guild) continue;
          for (const [uId, entry] of Object.entries(gJails)) {
            if (entry && entry.releaseTime && entry.releaseTime <= nowMs) {
              console.log(`🔓 [Jail Sweep] Masa tahanan ${uId} habis di ${guild.name}. Membebaskan...`);
              await releaseFromJail(guild, uId, client, true).catch(err => {
                console.error(`[Jail Sweep Error] Gagal membebaskan ${uId}:`, err.message);
              });
            }
          }
        }
      } catch (sweepErr) {
        console.error('[Jail Sweep Error]:', sweepErr.message);
      }
    }, 10 * 1000);

    // =============================================
    // AUTO-UPDATE CARD HUB PANELS ON STARTUP (#create-card)
    // =============================================
    try {
      const settings = storage.read('settings');
      const { createCardHubPayload } = require('../utils/cardHandler');
      for (const guild of client.guilds.cache.values()) {
        const guildSettings = settings[guild.id];
        if (guildSettings?.cardHubChannelId && guildSettings?.cardHubMessageId) {
          const ch = guild.channels.cache.get(guildSettings.cardHubChannelId)
            || await client.channels.fetch(guildSettings.cardHubChannelId).catch(() => null);
          if (ch) {
            const msg = await ch.messages.fetch(guildSettings.cardHubMessageId).catch(() => null);
            if (msg) {
              const payload = createCardHubPayload(guild);
              await msg.edit(payload).catch(() => { });
              console.log(`✨ [CardHub] Panel #create-card otomatis diperbarui untuk ${guild.name}`);
            }
          }
        }
      }
    } catch (hubErr) {
      console.warn('[CardHub] Auto-update panel on startup failed:', hubErr.message);
    }

    // =============================================
    // AUTO-UPDATE HELP GUIDE PANELS ON STARTUP
    // =============================================
    try {
      const settings = storage.read('settings');
      const { createHelpGuidePanelPayload } = require('./helpEmbeds');
      for (const guild of client.guilds.cache.values()) {
        const guildSettings = settings[guild.id];
        if (guildSettings?.helpPanelChannelId && guildSettings?.helpPanelMessageId) {
          const ch = guild.channels.cache.get(guildSettings.helpPanelChannelId)
            || await client.channels.fetch(guildSettings.helpPanelChannelId).catch(() => null);
          if (ch) {
            const msg = await ch.messages.fetch(guildSettings.helpPanelMessageId).catch(() => null);
            if (msg) {
              const payload = createHelpGuidePanelPayload(guild);
              await msg.edit(payload).catch(() => { });
              console.log(`📖 [HelpPanel] Direktori panduan otomatis diperbarui untuk ${guild.name}`);
            }
          }
        }
      }
    } catch (helpErr) {
      console.warn('[HelpPanel] Auto-update panel on startup failed:', helpErr.message);
    }
  },
};