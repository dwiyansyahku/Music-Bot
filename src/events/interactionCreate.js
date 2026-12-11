const {
  MessageFlags,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  AttachmentBuilder
} = require('discord.js');
const { handleCardButton, handleCardModalSubmit } = require('../utils/cardHandler');
const { createMusicControlRows } = require('../utils/musicButtons');
const { nowPlayingEmbed, queueEmbed } = require('../utils/embeds');

module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {
    // Helper untuk menangani error respons secara aman (termasuk jika sudah deferred)
    async function safeErrorReply(err, customMessage = 'Terjadi kesalahan pada sistem.') {
      if (err.code === 10062 || err.code === 40060) return;
      console.error('[InteractionError]', err);

      const errContent = `❌ ${customMessage} (${err.message || 'Unknown error'})`;

      try {
        if (interaction.replied || interaction.deferred) {
          await interaction.editReply({ content: errContent, embeds: [], files: [] }).catch(async () => {
            await interaction.followUp({ content: errContent, flags: MessageFlags.Ephemeral }).catch(() => { });
          });
        } else {
          await interaction.reply({ content: errContent, flags: MessageFlags.Ephemeral }).catch(() => { });
        }
      } catch (_) { }
    }

    // ====== Autocomplete ======
    if (interaction.isAutocomplete()) {
      const command = client.commands.get(interaction.commandName);
      if (!command || typeof command.autocomplete !== 'function') return;

      try {
        await command.autocomplete(interaction, client);
      } catch (error) {
        console.error(`[AutocompleteError] /${interaction.commandName}:`, error.message);
      }
      return;
    }

    // ====== Slash Commands ======
    if (interaction.isChatInputCommand()) {
      const command = client.commands.get(interaction.commandName);
      if (!command) return;

      try {
        await command.execute(interaction, client);
      } catch (error) {
        await safeErrorReply(error, `Error pada command /${interaction.commandName}`);
      }
      return;
    }

    // ====== Button Interaction (Music Control Buttons) ======
    if (interaction.isButton() && interaction.customId.startsWith('music_btn_')) {
      const guildId = interaction.guild?.id;
      if (!guildId) return;

      // Cek apakah user ada di voice channel yang sama
      const userVoice = interaction.member?.voice?.channel;
      const botVoice = interaction.guild.members.me?.voice?.channel;

      if (!userVoice) {
        return interaction.reply({
          content: '❌ Kamu harus berada di Voice Channel untuk menggunakan kontrol ini!',
          flags: MessageFlags.Ephemeral
        });
      }

      if (botVoice && botVoice.id !== userVoice.id) {
        return interaction.reply({
          content: `❌ Kamu harus berada di Voice Channel yang sama (<#${botVoice.id}>)!`,
          flags: MessageFlags.Ephemeral
        });
      }

      const queue = client.distube.getQueue(guildId);
      if (!queue) {
        return interaction.reply({
          content: '❌ Tidak ada musik yang sedang diputar.',
          flags: MessageFlags.Ephemeral
        });
      }

      const action = interaction.customId.replace('music_btn_', '');

      try {
        switch (action) {
          case 'prev': {
            if (!queue.previousSongs || queue.previousSongs.length === 0) {
              return interaction.reply({ content: '❌ Tidak ada lagu sebelumnya!', flags: MessageFlags.Ephemeral });
            }
            await queue.previous();
            return interaction.reply({ content: '⏮️ **Memutar lagu sebelumnya.**', flags: MessageFlags.Ephemeral });
          }

          case 'pause': {
            if (queue.paused) {
              await queue.resume();
              const rows = createMusicControlRows(queue);
              const embed = nowPlayingEmbed(queue.songs[0], queue);
              await interaction.update({ embeds: [embed], components: rows }).catch(() => { });
              return interaction.followUp({ content: '▶️ **Musik dilanjutkan.**', flags: MessageFlags.Ephemeral }).catch(() => { });
            } else {
              await queue.pause();
              const rows = createMusicControlRows(queue);
              const embed = nowPlayingEmbed(queue.songs[0], queue);
              await interaction.update({ embeds: [embed], components: rows }).catch(() => { });
              return interaction.followUp({ content: '⏸️ **Musik di-pause.**', flags: MessageFlags.Ephemeral }).catch(() => { });
            }
          }

          case 'skip': {
            if (queue.songs.length <= 1 && !queue.autoplay) {
              return interaction.reply({ content: '⚠️ Tidak ada lagu selanjutnya dalam antrian!', flags: MessageFlags.Ephemeral });
            }
            await queue.skip();
            return interaction.reply({ content: '⏭️ **Lagu diskip!**', flags: MessageFlags.Ephemeral });
          }

          case 'stop': {
            queue._stoppedByCmd = true;
            await queue.stop().catch(() => { });
            return interaction.reply({ content: '⏹️ **Musik dihentikan dan antrian dibersihkan.**', flags: MessageFlags.Ephemeral });
          }

          case 'shuffle': {
            if (queue.songs.length <= 2) {
              return interaction.reply({ content: '❌ Antrian terlalu sedikit untuk diacak!', flags: MessageFlags.Ephemeral });
            }
            await queue.shuffle();
            return interaction.reply({ content: '🔀 **Antrian diacak!**', flags: MessageFlags.Ephemeral });
          }

          case 'loop': {
            // Cycle: 0 (Off) -> 1 (Song) -> 2 (Queue) -> 0 (Off)
            const nextMode = queue.repeatMode === 0 ? 1 : queue.repeatMode === 1 ? 2 : 0;
            queue.setRepeatMode(nextMode);
            const rows = createMusicControlRows(queue);
            const embed = nowPlayingEmbed(queue.songs[0], queue);
            await interaction.update({ embeds: [embed], components: rows }).catch(() => { });
            const modeNames = ['Off', 'Lagu (Single)', 'Seluruh Antrian (Queue)'];
            return interaction.followUp({ content: `🔁 Mode Loop diubah ke: **${modeNames[nextMode]}**`, flags: MessageFlags.Ephemeral }).catch(() => { });
          }

          case 'autoplay': {
            queue.autoplay = !queue.autoplay;
            if (client.autoplaySettings) {
              client.autoplaySettings.set(guildId, queue.autoplay);
            }
            const rows = createMusicControlRows(queue);
            const embed = nowPlayingEmbed(queue.songs[0], queue);
            await interaction.update({ embeds: [embed], components: rows }).catch(() => { });
            return interaction.followUp({
              content: queue.autoplay ? '🔄 **Autoplay diaktifkan!** Bot otomatis cari lagu serupa saat antrian habis.' : '🚫 **Autoplay dimatikan.**',
              flags: MessageFlags.Ephemeral
            }).catch(() => { });
          }

          case 'lyrics': {
            const currentSong = queue.songs[0];
            if (!currentSong) {
              return interaction.reply({ content: '❌ Tidak ada lagu yang sedang diputar saat ini.', flags: MessageFlags.Ephemeral });
            }

            // Bersihkan judul lagu dari teks berlebih YouTube
            const cleanTitle = currentSong.name
              .replace(/\(Official.*?\)/gi, '')
              .replace(/\[Official.*?\]/gi, '')
              .replace(/\(Music Video\)/gi, '')
              .replace(/\[Music Video\]/gi, '')
              .replace(/\(Audio\)/gi, '')
              .replace(/\[Audio\]/gi, '')
              .replace(/\(Lyric.*?\)/gi, '')
              .replace(/\[Lyric.*?\]/gi, '')
              .replace(/\(Visualizer\)/gi, '')
              .replace(/\|.*$/g, '')
              .trim();

            await interaction.deferReply({ flags: MessageFlags.Ephemeral });

            try {
              const res = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(cleanTitle)}`, {
                headers: { 'User-Agent': 'QumpruyDiscordBot/1.0 (https://github.com/dwiyansyahku/Music-Bot)' }
              });

              if (!res.ok) throw new Error(`Status ${res.status}`);

              const results = await res.json();
              if (!Array.isArray(results) || results.length === 0) {
                return interaction.editReply(`❌ Lirik tidak ditemukan untuk lagu: **${currentSong.name}**`);
              }

              const bestMatch = results.find(r => r.plainLyrics || r.syncedLyrics) || results[0];
              let lyricsText = bestMatch.plainLyrics;

              if (!lyricsText && bestMatch.syncedLyrics) {
                lyricsText = bestMatch.syncedLyrics.replace(/\[\d+:\d+\.\d+\]\s*/g, '');
              }

              if (!lyricsText) {
                return interaction.editReply(`❌ Lirik tidak tersedia untuk lagu: **${bestMatch.trackName}** oleh **${bestMatch.artistName}**`);
              }

              if (lyricsText.length > 4000) {
                lyricsText = lyricsText.substring(0, 3950) + '\n\n*... [Lirik dipotong karena terlalu panjang]*';
              }

              const lEmbed = new EmbedBuilder()
                .setColor('#2B2D31')
                .setTitle(`📝 ${bestMatch.trackName}`)
                .setAuthor({ name: bestMatch.artistName || currentSong.uploader?.name || 'Artist' })
                .setDescription(lyricsText)
                .setFooter({ text: `Lirik untuk lagu yang sedang diputar • Sumber: LRCLIB` })
                .setTimestamp();

              if (currentSong.thumbnail) {
                lEmbed.setThumbnail(currentSong.thumbnail);
              }

              return interaction.editReply({ embeds: [lEmbed] });
            } catch (lyErr) {
              return interaction.editReply(`❌ Gagal mengambil lirik lagu: ${lyErr.message}`);
            }
          }

          case 'queue': {
            const qEmbed = queueEmbed(queue, 1);
            return interaction.reply({ embeds: [qEmbed], flags: MessageFlags.Ephemeral });
          }

          default:
            return;
        }
      } catch (btnErr) {
        return safeErrorReply(btnErr, 'Gagal menjalankan aksi musik.');
      }
    }

    // ====== Button Interaction (Event RSVP System) ======
    if (interaction.isButton() && interaction.customId.startsWith('event_rsvp_')) {
      const storage = require('../utils/storage');
      const guildId = interaction.guild.id;
      const userId = interaction.user.id;

      const parts = interaction.customId.split('_'); // event_rsvp_yes_EVENTID or event_rsvp_no_EVENTID
      const action = parts[2]; // 'yes' or 'no'
      const eventId = parts.slice(3).join('_');

      const eventsData = storage.read('events');
      const guildEvents = eventsData[guildId] || [];
      const evt = guildEvents.find(e => e.id === eventId);

      if (!evt) {
        return interaction.reply({ content: '❌ Event ini sudah tidak tersedia.', flags: MessageFlags.Ephemeral });
      }

      if (action === 'yes') {
        if (!evt.attendees.includes(userId)) evt.attendees.push(userId);
        evt.declines = evt.declines.filter(id => id !== userId);
      } else {
        if (!evt.declines.includes(userId)) evt.declines.push(userId);
        evt.attendees = evt.attendees.filter(id => id !== userId);
      }

      storage.write('events', eventsData);

      const statusText = action === 'yes' ? '✅ Kamu telah mendaftar **Hadir**!' : '❌ Kamu telah menandai **Tidak Hadir**.';
      return interaction.reply({ content: statusText, flags: MessageFlags.Ephemeral });
    }

    // ====== Button Interaction (Event Info) ======
    if (interaction.isButton() && interaction.customId.startsWith('event_info_')) {
      const storage = require('../utils/storage');
      const guildId = interaction.guild.id;
      const eventId = interaction.customId.replace('event_info_', '');

      const eventsData = storage.read('events');
      const guildEvents = eventsData[guildId] || [];
      const evt = guildEvents.find(e => e.id === eventId);

      if (!evt) {
        return interaction.reply({ content: '❌ Event tidak ditemukan.', flags: MessageFlags.Ephemeral });
      }

      const { formatDateTimeWIB, getTimeUntilString } = require('../commands/event');
      const { EmbedBuilder: EB } = require('discord.js');

      const dateStr = formatDateTimeWIB(new Date(evt.timestamp));
      const timeUntil = evt.timestamp > Date.now() ? getTimeUntilString(evt.timestamp) : '⏰ Sudah berlalu';
      const attendeeList = evt.attendees.length > 0 ? evt.attendees.map(id => `<@${id}>`).join(', ') : '_Belum ada_';
      const declineList = evt.declines.length > 0 ? evt.declines.map(id => `<@${id}>`).join(', ') : '_Belum ada_';

      const embed = new EB()
        .setColor('#5865F2')
        .setTitle(`📅 ${evt.name}`)
        .setDescription(evt.description || '_Tidak ada deskripsi_')
        .addFields(
          { name: '📆 Tanggal & Waktu', value: dateStr, inline: true },
          { name: '⏳ Countdown', value: timeUntil, inline: true },
          { name: `✅ Hadir (${evt.attendees.length})`, value: attendeeList, inline: false },
          { name: `❌ Tidak Hadir (${evt.declines.length})`, value: declineList, inline: false }
        )
        .setFooter({ text: `ID: ${evt.id}` })
        .setTimestamp();

      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    // ====== Button Interaction (Sistem Panel Card Member) ======
    if (interaction.isButton() && interaction.customId.startsWith('card_btn_')) {
      try {
        await handleCardButton(interaction, client);
      } catch (err) {
        await safeErrorReply(err, 'Gagal memproses tombol Card Member.');
      }
      return;
    }

    // ====== Button Interaction (Sistem Gacha 2.0 Interaktif) ======
    if (interaction.isButton() && interaction.customId.startsWith('gacha_btn_')) {
      const storage = require('../utils/storage');
      const settingsData = storage.read('settings') || {};
      const gChannels = settingsData[interaction.guildId]?.gachaChannels || {};
      const action = interaction.customId.replace('gacha_btn_', '');

      let requiredChannelId = null;
      let actionLabel = 'Gacha';

      if (action === 'daily') {
        requiredChannelId = gChannels.daily || gChannels.play;
        actionLabel = 'Klaim Hadiah Harian';
      } else if (action === 'pull_1' || action === 'pull_10') {
        requiredChannelId = gChannels.pull || gChannels.play;
        actionLabel = 'Tarik Gacha';
      } else if (action.startsWith('challenge_prompt') || action.startsWith('duel_')) {
        requiredChannelId = gChannels.live_duel || gChannels.duel || gChannels.throne || gChannels.duel_mythic || gChannels.duel_legendary || gChannels.tactics || gChannels.play;
        actionLabel = 'Tantangan & Duel Tahta';
      }

      const isDuelAction = action.startsWith('challenge_prompt') || action.startsWith('duel_');
      const allowedDuelChannels = [
        gChannels.live_duel,
        gChannels.duel,
        gChannels.throne,
        gChannels.duel_mythic,
        gChannels.duel_legendary,
        gChannels.tactics
      ].filter(Boolean);
      const targetDuelChannels = allowedDuelChannels.length > 0 ? allowedDuelChannels : [gChannels.play].filter(Boolean);

      const isChannelValid = (gChannels.hub && interaction.channelId === gChannels.hub) || (isDuelAction
        ? (targetDuelChannels.length === 0 || targetDuelChannels.includes(interaction.channelId))
        : (!requiredChannelId || interaction.channelId === requiredChannelId));

      if (!isChannelValid && requiredChannelId) {
        const { isOwnerOrMod } = require('../utils/helpers');
        const isAuthorized = await isOwnerOrMod(interaction, client);
        if (!isAuthorized) {
          const { EmbedBuilder: EB, ActionRowBuilder: ARB, ButtonBuilder: BB, ButtonStyle: BS } = require('discord.js');
          const targetChannel = interaction.guild?.channels?.cache?.get(requiredChannelId);
          const chName = targetChannel ? `#${targetChannel.name}` : 'Saluran Khusus';
          const buttonLabel = `Menuju ke ${chName}`.slice(0, 80);
          const channelUrl = `https://discord.com/channels/${interaction.guildId}/${requiredChannelId}`;

          const embed = new EB()
            .setColor(0x5865F2)
            .setTitle('Pengalihan Saluran Gacha')
            .setDescription(
              `Aksi **${actionLabel}** dialokasikan khusus di saluran <#${requiredChannelId}>.\n\n` +
              `Silakan klik tombol di bawah untuk langsung menuju ke saluran tersebut!`
            );

          const row = new ARB().addComponents(
            new BB()
              .setLabel(buttonLabel)
              .setStyle(BS.Link)
              .setURL(channelUrl)
          );

          if (interaction.replied || interaction.deferred) {
            return interaction.editReply({ embeds: [embed], components: [row] });
          }
          return interaction.reply({
            embeds: [embed],
            components: [row],
            flags: MessageFlags.Ephemeral
          });
        }
      }

      const {
        executeGachaPull,
        executeGachaDaily,
        executeGachaInventory,
        executeGachaRates,
        executeGachaAlbum,
        executeGachaChallengePrompt,
        executeGachaDuelStartPrompt,
        executeGachaDuelStatus,
        executeGachaDuelHelp,
        executeGachaShop,
        handleShopPurchase
      } = require('../commands/gacha');

      try {
        if (action === 'pull_1' || action === 'pull_1_again') {
          const hasResultCh = !!settingsData[interaction.guildId]?.gachaChannels?.result || true;
          await interaction.deferReply({ flags: hasResultCh ? MessageFlags.Ephemeral : undefined });
          return await executeGachaPull(interaction, client, 1);
        } else if (action === 'pull_10' || action === 'pull_10_again') {
          const hasResultCh = !!settingsData[interaction.guildId]?.gachaChannels?.result || true;
          await interaction.deferReply({ flags: hasResultCh ? MessageFlags.Ephemeral : undefined });
          return await executeGachaPull(interaction, client, 10);
        } else if (action === 'limiteds') {
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          const { executeGachaLimiteds } = require('../commands/gacha');
          return await executeGachaLimiteds(interaction, client);
        } else if (action.startsWith('lim_tab:')) {
          const [, tierFilter, pageStr] = action.split(':');
          const { executeGachaLimiteds } = require('../commands/gacha');
          return await executeGachaLimiteds(interaction, client, null, tierFilter, Number(pageStr) || 1, { isUpdate: true, explicitPage: true });
        } else if (action.startsWith('lim_page:')) {
          const [, tierFilter, pageStr] = action.split(':');
          const { executeGachaLimiteds } = require('../commands/gacha');
          return await executeGachaLimiteds(interaction, client, null, tierFilter, Number(pageStr) || 1, { isUpdate: true, explicitPage: true });
        } else if (action.startsWith('lim:')) {
          const relicKey = action.replace('lim:', '');
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          const { executeGachaLimiteds } = require('../commands/gacha');
          return await executeGachaLimiteds(interaction, client, relicKey);
        } else if (action === 'equip_relic') {
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          const { executeGachaEquipPrompt } = require('../commands/gacha');
          return await executeGachaEquipPrompt(interaction);
        } else if (action === 'boss_lobby') {
          const { buildBossLobbyPayload } = require('../utils/dungeonBoss');
          const { isOwnerOrMod } = require('../utils/helpers');
          const isAdmin = isOwnerOrMod(interaction.member) || interaction.member?.permissions?.has(PermissionFlagsBits.Administrator);
          const payload = buildBossLobbyPayload(interaction.guildId, isAdmin);
          return await interaction.reply({ ...payload, flags: MessageFlags.Ephemeral });
        } else if (action === 'inv') {
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          return await executeGachaInventory(interaction, interaction.user, client);
        } else if (action === 'shop') {
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          return await executeGachaShop(interaction, client);
        } else if (action.startsWith('shop_buy:')) {
          const itemId = action.replace('shop_buy:', '');
          return await handleShopPurchase(interaction, client, itemId, null);
        } else if (action === 'shop_custom_tickets') {
          const { buildShopCustomTicketsModal } = require('../commands/gacha');
          return await interaction.showModal(buildShopCustomTicketsModal());
        } else if (action === 'shop_recycle') {
          const { executeGachaShopRecycle } = require('../commands/gacha');
          return await executeGachaShopRecycle(interaction, client);
        } else if (action.startsWith('shop_recycle_common:')) {
          const targetUserId = action.replace('shop_recycle_common:', '');
          const { handleShopRecycleAction } = require('../commands/gacha');
          return await handleShopRecycleAction(interaction, client, 'all_common', targetUserId);
        } else if (action.startsWith('shop_confirm:')) {
          const parts = action.replace('shop_confirm:', '').split(':');
          const itemId = parts[0];
          const targetUserId = parts[1];
          return await handleShopPurchase(interaction, client, itemId, targetUserId, true);
        } else if (action.startsWith('shop_cancel:')) {
          const targetUserId = action.replace('shop_cancel:', '');
          if (interaction.user.id !== targetUserId) {
            return interaction.reply({ content: 'Hanya pemilik transaksi yang dapat membatalkan.', flags: MessageFlags.Ephemeral });
          }
          return await interaction.update({ content: 'Pembelian telah dibatalkan. Saldo Stardust milikmu tetap utuh.', components: [] });
        } else if (action === 'shop_close_recycle') {
          return await interaction.update({ content: 'Panel daur ulang ditutup. Silakan lanjutkan berbelanja di katalog toko.', embeds: [], components: [] });
        } else if (action === 'album') {
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          return await executeGachaAlbum(interaction);
        } else if (action.startsWith('album_page:')) {
          const [, tierName, pageStr] = action.split(':');
          return await executeGachaAlbum(interaction, tierName, Number(pageStr) || 1, { isUpdate: true });
        } else if (action === 'rates') {
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          return await executeGachaRates(interaction);
        } else if (action === 'daily') {
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          return await executeGachaDaily(interaction);
        } else if (action === 'duel_start') {
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          return await executeGachaDuelStartPrompt(interaction, client);
        } else if (action.startsWith('challenge_prompt:')) {
          const tier = action.split(':')[1];
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          return await executeGachaChallengePrompt(interaction, client, tier);
        } else if (action === 'duel_mythic') {
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          return await executeGachaChallengePrompt(interaction, client, 'MYTHIC');
        } else if (action === 'duel_legendary') {
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          return await executeGachaChallengePrompt(interaction, client, 'LEGENDARY');
        } else if (action === 'duel_status') {
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          return await executeGachaDuelStatus(interaction, client);
        } else if (action === 'duel_help') {
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          return await executeGachaDuelHelp(interaction);
        }
      } catch (gachaErr) {
        return safeErrorReply(gachaErr, 'Gagal memproses aksi Gacha.');
      }
      return;
    }

    // ====== Button & Select Menu Interaction (Clash of Thrones 2.0 — Duel Tahta Gacha) ======
    if (
      (interaction.isButton() && (
        interaction.customId.startsWith('throne_duel') ||
        interaction.customId.startsWith('throne_pick') ||
        interaction.customId.startsWith('throne_challenge_random')
      )) ||
      (interaction.isStringSelectMenu() && interaction.customId.startsWith('throne_pick_defender'))
    ) {
      const { processDuelButton } = require('../commands/gacha');
      try {
        await processDuelButton(interaction, client);
      } catch (duelErr) {
        return safeErrorReply(duelErr, 'Gagal memproses aksi Duel Tahta.');
      }
      return;
    }

    // ====== Button Interaction (🌧️ Hujan Stardust Rezeki) ======
    if (interaction.isButton() && interaction.customId.startsWith('stardust_rain:')) {
      const { processStardustRainButton } = require('../commands/gacha');
      try {
        await processStardustRainButton(interaction, client);
      } catch (rainErr) {
        return safeErrorReply(rainErr, 'Gagal memproses klaim Hujan Stardust.');
      }
      return;
    }

    // ====== Select Menu Interaction (Album Koleksi & Relik Limited) ======
    if (interaction.isStringSelectMenu() && interaction.customId.startsWith('gacha_album_tier:')) {
      const targetUserId = interaction.customId.split(':')[1];
      if (targetUserId && interaction.user.id !== targetUserId) {
        return interaction.reply({
          content: 'Hanya pemilik album ini yang dapat mengganti halaman. Klik tombol **Album Koleksi** untuk membuka albummu sendiri.',
          flags: MessageFlags.Ephemeral
        });
      }
      const { executeGachaAlbum } = require('../commands/gacha');
      try {
        const selectedTier = interaction.values[0];
        return await executeGachaAlbum(interaction, selectedTier, 1, { isUpdate: true });
      } catch (albumErr) {
        return safeErrorReply(albumErr, 'Gagal membuka halaman album relik.');
      }
    }

    if (interaction.isStringSelectMenu() && interaction.customId.startsWith('gacha_lim_select:')) {
      const [, tierFilter, pageStr] = interaction.customId.split(':');
      const { executeGachaLimiteds } = require('../commands/gacha');
      try {
        const selectedRelicId = interaction.values[0];
        return await executeGachaLimiteds(interaction, client, selectedRelicId, tierFilter, Number(pageStr) || 1, { isUpdate: true, explicitPage: true });
      } catch (limErr) {
        return safeErrorReply(limErr, 'Gagal memuat detail Relik Limited.');
      }
    }

    // ====== Select Menu Interaction (Toko Relik & Stardust) ======
    if (interaction.isStringSelectMenu() && interaction.customId.startsWith('gacha_shop_select:')) {
      const targetUserId = interaction.customId.split(':')[1];
      const { handleShopPurchase } = require('../commands/gacha');
      try {
        const itemId = interaction.values[0];
        return await handleShopPurchase(interaction, client, itemId, targetUserId);
      } catch (shopErr) {
        return safeErrorReply(shopErr, 'Gagal memproses pembelian toko.');
      }
    }

    // ====== Select Menu Interaction (Daur Ulang Relik Gacha) ======
    if (interaction.isStringSelectMenu() && interaction.customId.startsWith('gacha_shop_recycle_select:')) {
      const targetUserId = interaction.customId.split(':')[1];
      const { handleShopRecycleAction } = require('../commands/gacha');
      try {
        const selectedRelic = interaction.values[0];
        return await handleShopRecycleAction(interaction, client, selectedRelic, targetUserId);
      } catch (recErr) {
        return safeErrorReply(recErr, 'Gagal memproses daur ulang relik.');
      }
    }

    // ====== Select Menu Interaction (Equip Relik Senjata Raid Boss) ======
    if (interaction.isStringSelectMenu() && interaction.customId === 'gacha_select_equip_relic') {
      const relicName = interaction.values[0];
      const storage = require('../utils/storage');
      const { GACHA_ITEMS } = require('../commands/gacha');
      const gachaData = storage.read('gacha_data') || {};
      const guildUsers = gachaData[interaction.guildId] || {};
      const userData = guildUsers[interaction.user.id];

      if (!userData || !(userData.inventory || []).includes(relicName)) {
        return interaction.reply({
          content: `❌ Relik **"${relicName}"** tidak ditemukan di inventori kamu!`,
          flags: MessageFlags.Ephemeral
        });
      }

      const found = GACHA_ITEMS.find(g => g.name === relicName) || { name: relicName, tier: 'COMMON' };
      userData.equippedRelic = found.name;
      storage.write('gacha_data', gachaData);

      const bonusMap = {
        TRANSCENDENT: { dmg: 75, hp: 50 },
        ANCIENT: { dmg: 50, hp: 30 },
        MYTHIC: { dmg: 30, hp: 20 },
        LEGENDARY: { dmg: 20, hp: 10 },
        EPIC: { dmg: 10, hp: 0 },
        RARE: { dmg: 5, hp: 0 },
        COMMON: { dmg: 0, hp: 0 }
      };
      const b = bonusMap[found.tier] || { dmg: 0, hp: 0 };

      return interaction.reply({
        content: `✅ Senjata **${found.name}** [Tier ${found.tier}] berhasil dipasang sebagai senjata aktif Raid Boss!\n• **Bonus Serangan:** +${b.dmg}% ATK Multiplier\n• **Bonus Pertahanan:** +${b.hp} Max HP (Total: **${100 + b.hp} HP**)`,
        flags: MessageFlags.Ephemeral
      });
    }

    // ====== Button Interaction (Multi-Party Boss Raid System) ======
    if (
      interaction.isButton() && (
        interaction.customId.startsWith('boss_btn_') ||
        interaction.customId.startsWith('boss_pick:')
      )
    ) {
      const {
        createBossParty,
        quickJoinBossParty,
        leaveBossParty,
        getUserActiveParty,
        startPartyCombat,
        handlePlayerBossStance,
        buildBossLobbyPayload
      } = require('../utils/dungeonBoss');

      const guildId = interaction.guildId;
      const userId = interaction.user.id;

      try {
        if (interaction.customId === 'boss_btn_create_party') {
          const res = createBossParty(guildId, userId, interaction.user.username);
          if (!res.success) {
            return await interaction.reply({ content: `❌ ${res.message}`, flags: MessageFlags.Ephemeral });
          }
          const lobbyPayload = buildBossLobbyPayload(guildId);
          if (interaction.message?.editable) {
            await interaction.message.edit(lobbyPayload).catch(() => { });
          }
          return await interaction.reply({
            content: `✅ Party berhasil dibuat: **${res.party.name}**! Kamu dapat langsung menekan **[Mulai Raid]** secara solo (1 orang) atau menunggu rekan squad bergabung.`,
            flags: MessageFlags.Ephemeral
          });
        }

        if (interaction.customId === 'boss_btn_quick_join') {
          const res = quickJoinBossParty(guildId, userId, interaction.user.username);
          if (!res.success) {
            return await interaction.reply({ content: `❌ ${res.message}`, flags: MessageFlags.Ephemeral });
          }
          const lobbyPayload = buildBossLobbyPayload(guildId);
          if (interaction.message?.editable) {
            await interaction.message.edit(lobbyPayload).catch(() => { });
          }
          return await interaction.reply({
            content: `✅ Kamu berhasil bergabung ke **${res.party.name}**! Bersiaplah menghadapi Boss Raid.`,
            flags: MessageFlags.Ephemeral
          });
        }

        if (interaction.customId === 'boss_btn_leave_party') {
          const res = leaveBossParty(guildId, userId);
          if (!res.success) {
            return await interaction.reply({ content: `❌ ${res.message}`, flags: MessageFlags.Ephemeral });
          }
          const lobbyPayload = buildBossLobbyPayload(guildId);
          if (interaction.message?.editable) {
            await interaction.message.edit(lobbyPayload).catch(() => { });
          }
          return await interaction.reply({
            content: `✅ Kamu telah keluar dari party raid.`,
            flags: MessageFlags.Ephemeral
          });
        }

        if (interaction.customId === 'boss_btn_start') {
          const active = getUserActiveParty(guildId, userId);
          if (!active) {
            return await interaction.reply({
              content: '❌ Kamu belum bergabung atau membuat party! Silakan tekan **[Buat Party]** atau **[Quick Join]** terlebih dahulu.',
              flags: MessageFlags.Ephemeral
            });
          }
          if (active.party.leaderId !== userId) {
            return await interaction.reply({
              content: `❌ Hanya pemimpin party (<@${active.party.leaderId}>) yang dapat memulai pertempuran!`,
              flags: MessageFlags.Ephemeral
            });
          }
          await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          const storage = require('../utils/storage');
          const settingsData = storage.read('settings') || {};
          const gCh = settingsData[guildId]?.gachaChannels || {};
          const duelChId = gCh.live_duel || gCh.duel || gCh.throne;
          let targetCombatChannel = interaction.channel;
          if (duelChId && client) {
            const fetchedCh = await client.channels.fetch(duelChId).catch(() => null);
            if (fetchedCh && fetchedCh.isTextBased()) targetCombatChannel = fetchedCh;
          }
          const res = await startPartyCombat(guildId, active.partyId, targetCombatChannel, client);
          if (!res.success) {
            return await interaction.editReply({ content: `❌ ${res.message}` });
          }
          return await interaction.editReply({
            content: `⚔️ **Pertarungan Dimulai!** Arena pertempuran telah dibuka di ${res.thread ? `<#${res.thread.id}>` : `<#${interaction.channelId}>`}. Segera pilih taktikmu!`
          });
        }

        if (interaction.customId === 'boss_btn_admin_force_spawn') {
          const { isOwnerOrMod } = require('../utils/helpers');
          const isAdmin = isOwnerOrMod(interaction.member) || interaction.member?.permissions?.has(PermissionFlagsBits.Administrator);
          if (!isAdmin) {
            return await interaction.reply({ content: '❌ Hanya Admin/Owner server yang dapat membuka paksa raid.', flags: MessageFlags.Ephemeral });
          }
          const { toggleAdminForceBossRaid, buildBossLobbyPayload } = require('../utils/dungeonBoss');
          const res = toggleAdminForceBossRaid(guildId);
          const lobbyPayload = buildBossLobbyPayload(guildId, true);
          if (interaction.message?.editable) {
            await interaction.message.edit(lobbyPayload).catch(() => { });
          }
          return await interaction.reply({
            content: res.isOpen ? '⚡ **[Admin] Boss Raid berhasil dibuka secara paksa!** Sekarang pemain dapat membuat party dan bertarung.' : '🔒 **[Admin] Boss Raid telah dikunci kembali.**',
            flags: MessageFlags.Ephemeral
          });
        }

        if (interaction.customId.startsWith('boss_pick:')) {
          const parts = interaction.customId.split(':');
          const stance = parts[1];
          const partyId = parts[2];
          const round = parts[3];
          return await handlePlayerBossStance(interaction, client, stance, partyId, round);
        }

        if (interaction.customId.startsWith('boss_force_round:')) {
          const parts = interaction.customId.split(':');
          const partyId = parts[1];
          const round = parts[2];
          const { forceResolveCombatRound } = require('../utils/dungeonBoss');
          return await forceResolveCombatRound(interaction, client, partyId, round);
        }
      } catch (bossErr) {
        return safeErrorReply(bossErr, 'Gagal memproses aksi Boss Raid.');
      }
      return;
    }

    // ====== Button Interaction (Peta Member Hub & Navigasi Mandiri) ======
    if (interaction.isButton() && (interaction.customId === 'mmap_open_panel' || interaction.customId.startsWith('mmap_'))) {
      const {
        getMemberMapData,
        buildMemberMapEmbed,
        buildMemberMapComponents
      } = require('../utils/memberMapHelper');

      try {
        const guild = interaction.guild;
        await guild.members.fetch().catch(() => null);
        const data = getMemberMapData(guild);

        if (interaction.customId === 'mmap_open_panel') {
          const embed = buildMemberMapEmbed(guild, 0);
          const components = buildMemberMapComponents(0, data.totalPages, guild);

          return interaction.reply({
            embeds: [embed],
            components,
            flags: MessageFlags.Ephemeral
          });
        }

        let targetPage = 0;
        if (interaction.customId === 'mmap_first') {
          targetPage = 0;
        } else if (interaction.customId === 'mmap_last') {
          targetPage = data.totalPages - 1;
        } else if (interaction.customId.startsWith('mmap_prev:')) {
          targetPage = parseInt(interaction.customId.replace('mmap_prev:', ''), 10) || 0;
        } else if (interaction.customId.startsWith('mmap_next:')) {
          targetPage = parseInt(interaction.customId.replace('mmap_next:', ''), 10) || 0;
        } else if (interaction.customId.startsWith('mmap_goto:')) {
          targetPage = parseInt(interaction.customId.replace('mmap_goto:', ''), 10) || 0;
        } else {
          return;
        }

        targetPage = Math.max(0, Math.min(targetPage, data.totalPages - 1));
        const embed = buildMemberMapEmbed(guild, targetPage);
        const components = buildMemberMapComponents(targetPage, data.totalPages, guild);

        return interaction.update({
          embeds: [embed],
          components
        });
      } catch (err) {
        await safeErrorReply(err, 'Gagal memproses navigasi peta member.');
      }
      return;
    }

    // ====== Button Interaction (Galeri Server Panel) ======
    if (interaction.isButton() && (
      interaction.customId === 'gallery_btn_submit' ||
      interaction.customId === 'gallery_btn_upload_file' ||
      interaction.customId === 'gallery_btn_open_modal' ||
      interaction.customId === 'gallery_btn_rules'
    )) {
      const storage = require('../utils/storage');
      const settings = storage.read('settings') || {};
      const guildSettings = settings[interaction.guild?.id] || {};
      const galleryPhotoChId = guildSettings.galleryChannel;
      const galleryVideoChId = guildSettings.galleryVideoChannel;
      const uploadChId = guildSettings.galleryUploadChannel || guildSettings.galleryPanelChannel;
      const uploadChText = uploadChId ? `<#${uploadChId}>` : 'Channel 1 (Upload)';
      const photoChText = galleryPhotoChId ? `<#${galleryPhotoChId}>` : 'Channel Output Foto';
      const videoChText = galleryVideoChId ? `<#${galleryVideoChId}>` : 'Channel Output Video';

      // 1. Klik Tombol Panduan / Unggah Gambar & Video
      if (interaction.customId === 'gallery_btn_submit' || interaction.customId === 'gallery_btn_upload_file') {
        return interaction.reply({
          content: `📸 **Panduan Pengiriman Galeri Server (Input 1 Saluran):**\n\n` +
            `1. **Kirim di Channel Input (${uploadChText})**:\n` +
            `   • Cukup kirim/lampirkan file **foto** atau **video** langsung dari HP / PC Anda.\n` +
            `   • Input tetap 1 channel! Anda bisa menyertakan teks caption atau mengobrol santai tanpa kendala.\n\n` +
            `2. **Otomatis Dipilah oleh Bot**:\n` +
            `   • File **Foto/Gambar** otomatis masuk ke ${photoChText}.\n` +
            `   • File **Video** otomatis masuk ke ${videoChText}.\n` +
            `   • Setiap kiriman otomatis mendapatkan reaksi emoji apresiasi!`,
          flags: MessageFlags.Ephemeral
        });
      }

      // 2. Panduan & Ketentuan
      if (interaction.customId === 'gallery_btn_rules') {
        const embed = new EmbedBuilder()
          .setColor(0x2B2D31)
          .setTitle('Ketentuan & Pedoman Galeri Komunitas')
          .setDescription(
            `• **Konten yang Diizinkan:** Fotografi, karya seni, klip video server, screenshot game, fan art, meme bermutu, dan momen kebersamaan.\n` +
            `• **Larangan Keras:** Dilarang konten NSFW/18+, gore, kebencian, pelecehan, atau hak cipta pihak lain tanpa izin.\n` +
            `• **Format & Ukuran Foto:** PNG, JPG, JPEG, GIF, WEBP (maksimal 8MB).\n` +
            `• **Format & Ukuran Video:** MP4, MOV, WEBM, MKV (maksimal 50MB).\n` +
            `• **Batas Harian:** Tanpa batasan kuota (bebas berbagi karya kapan saja).\n` +
            `• **Interaksi:** Berikan apresiasi menggunakan reaksi emoji pada foto dan video yang Anda sukai.`
          );

        return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      }
      return;
    }

    // ====== Select Menu Interaction (Pilih Kota untuk Pop-up Member) ======
    if (interaction.isStringSelectMenu() && interaction.customId === 'mmap_select_city') {
      const { buildCityDetailEmbed } = require('../utils/memberMapHelper');
      try {
        const selectedCity = interaction.values[0];
        const detailEmbed = await buildCityDetailEmbed(interaction.guild, selectedCity);

        return interaction.reply({
          embeds: [detailEmbed],
          flags: MessageFlags.Ephemeral
        });
      } catch (err) {
        await safeErrorReply(err, 'Gagal membuka detail member daerah ini.');
      }
      return;
    }

    // ====== Select Menu Interaction (Pusat Panduan & Direktori Fitur Bot) ======
    if (interaction.isStringSelectMenu() && (interaction.customId === 'help_guide_select' || interaction.customId === 'help_category')) {
      const { buildHelpEmbed } = require('./helpEmbeds');
      try {
        const category = interaction.values[0];
        const embed = buildHelpEmbed(category, client, interaction.guild);

        // Jika interaksi berasal dari pesan ephemeral / view sendiri, update. Jika dari panel publik, reply ephemeral.
        if (interaction.message?.flags?.has(MessageFlags.Ephemeral)) {
          return await interaction.update({ embeds: [embed] });
        } else {
          // Auto-capture dan auto-update panel publik ke versi terbaru
          if (interaction.message && interaction.guild) {
            try {
              const { createHelpGuidePanelPayload } = require('./helpEmbeds');
              const storage = require('../utils/storage');
              const settings = storage.read('settings');
              const guildId = interaction.guild.id;
              if (!settings[guildId]) settings[guildId] = {};
              if (settings[guildId].helpPanelMessageId !== interaction.message.id) {
                settings[guildId].helpPanelChannelId = interaction.channelId;
                settings[guildId].helpPanelMessageId = interaction.message.id;
                storage.write('settings', settings);
              }
              // Sinkronisasi otomatis pesan publik jika masih versi teks lama
              interaction.message.edit(createHelpGuidePanelPayload(interaction.guild)).catch(() => { });
            } catch (_) { }
          }

          return await interaction.reply({
            embeds: [embed],
            flags: MessageFlags.Ephemeral
          });
        }
      } catch (err) {
        await safeErrorReply(err, 'Gagal membuka panduan fitur ini.');
      }
      return;
    }

    // ====== Modal Submit Interaction (Beli Banyak Tiket Gacha Kustom) ======
    if (interaction.isModalSubmit() && interaction.customId === 'gacha_shop_modal_tickets') {
      const { handleShopCustomTicketsSubmit } = require('../commands/gacha');
      try {
        return await handleShopCustomTicketsSubmit(interaction, client);
      } catch (err) {
        return safeErrorReply(err, 'Gagal memproses pembelian tiket kustom.');
      }
    }

    // ====== Modal Submit Interaction (Pop-up Form Card Member) ======
    if (interaction.isModalSubmit() && interaction.customId === 'card_modal_submit') {
      try {
        await handleCardModalSubmit(interaction, client);
      } catch (err) {
        await safeErrorReply(err, 'Gagal memproses form Card Member.');
      }
      return;
    }

    // ====== Modal Submit Interaction (Pop-up Form Gallery Gambar) ======
    if (interaction.isModalSubmit() && interaction.customId === 'gallery_modal_submit') {
      try {
        const imageUrl = interaction.fields.getTextInputValue('gallery_input_url')?.trim() || '';
        const caption = interaction.fields.getTextInputValue('gallery_input_caption')?.trim() || '';

        if (!/^https?:\/\/.+/i.test(imageUrl)) {
          return interaction.reply({
            content: '❌ Tautan gambar tidak valid! Pastikan tautan diawali dengan `http://` atau `https://`.',
            flags: MessageFlags.Ephemeral
          });
        }

        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const { publishGalleryItem } = require('../commands/gallery');
        const res = await publishGalleryItem(interaction.guild, interaction.user, interaction.member, imageUrl, caption, client);

        if (res.success) {
          const jumpRow = new ActionRowBuilder().addComponents(
            new ButtonBuilder().setLabel('Lihat Postingan').setStyle(ButtonStyle.Link).setURL(res.jumpUrl)
          );
          return interaction.editReply({
            content: `✨ Gambar karyamu berhasil dipajang di <#${res.channelId}>!`,
            components: [jumpRow]
          });
        } else {
          return interaction.editReply({
            content: `❌ Gagal memposting gambar: ${res.error}`
          });
        }
      } catch (err) {
        await safeErrorReply(err, 'Gagal memproses pengiriman formulir galeri.');
      }
      return;
    }

    // ====== Select Menu (Search Song Selection) ======
    if (interaction.isStringSelectMenu() && interaction.customId === 'search_select') {
      const searchData = client._searchResults?.get(interaction.user.id);
      if (!searchData) {
        return interaction.reply({
          content: '❌ Sesi pencarian ini sudah kadaluarsa. Silakan lakukan `/search` lagi.',
          flags: MessageFlags.Ephemeral
        });
      }

      const selectedIdx = parseInt(interaction.values[0], 10);
      const chosenSong = searchData.results[selectedIdx];
      if (!chosenSong) {
        return interaction.reply({ content: '❌ Lagu tidak valid.', flags: MessageFlags.Ephemeral });
      }

      clearTimeout(searchData.timeout);
      client._searchResults.delete(interaction.user.id);

      await interaction.update({
        content: `🔍 Memutar pilihan: **${chosenSong.name}**...`,
        embeds: [],
        components: []
      });

      try {
        await client.distube.play(searchData.voiceChannel, chosenSong.url || chosenSong, {
          member: searchData.member,
          textChannel: searchData.textChannel,
        });
      } catch (playErr) {
        console.error('[Search Play] Error:', playErr);
        await interaction.followUp({ content: `❌ Gagal memutar lagu: ${playErr.message}`, flags: MessageFlags.Ephemeral });
      }
      return;
    }

    // ====== Community Desk (Buttons & Actions) ======
    if (interaction.isButton() && interaction.customId.startsWith('cdesk_btn_')) {
      try {
        const { handleDeskButton } = require('../utils/communityDesk');
        await handleDeskButton(interaction);
      } catch (err) {
        await safeErrorReply(err, 'Gagal memproses formulir pengaduan.');
      }
      return;
    }

    if (interaction.isButton() && interaction.customId.startsWith('cdesk_act_')) {
      try {
        const { handleDeskAction } = require('../utils/communityDesk');
        await handleDeskAction(interaction, client);
      } catch (err) {
        await safeErrorReply(err, 'Gagal memproses tindakan moderasi tiket.');
      }
      return;
    }

    // ====== Community Desk (Modals) ======
    if (interaction.isModalSubmit() && interaction.customId.startsWith('cdesk_modal_mod_reply_')) {
      try {
        const { handleDeskModReplySubmit } = require('../utils/communityDesk');
        await handleDeskModReplySubmit(interaction, client);
      } catch (err) {
        await safeErrorReply(err, 'Gagal mengirim balasan tiket ke member.');
      }
      return;
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith('cdesk_modal_')) {
      try {
        const { handleDeskModalSubmit } = require('../utils/communityDesk');
        await handleDeskModalSubmit(interaction, client);
      } catch (err) {
        await safeErrorReply(err, 'Gagal memproses pengiriman pengaduan.');
      }
      return;
    }

    // ====== Invite Audit & Search (Buttons & Modals) ======
    if (interaction.isButton() && interaction.customId.startsWith('qinv_btn_')) {
      try {
        const { handleInviteAuditButton } = require('../utils/inviteTracker');
        await handleInviteAuditButton(interaction);
      } catch (err) {
        await safeErrorReply(err, 'Gagal memproses tombol audit undangan.');
      }
      return;
    }

    if (interaction.isButton() && interaction.customId.startsWith('qinv_page_')) {
      try {
        const { handleInviteAuditPagination } = require('../utils/inviteTracker');
        await handleInviteAuditPagination(interaction, client);
      } catch (err) {
        await safeErrorReply(err, 'Gagal memproses perpindahan halaman pengundang.');
      }
      return;
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith('qinv_modal_')) {
      try {
        const { handleInviteAuditModalSubmit } = require('../utils/inviteTracker');
        await handleInviteAuditModalSubmit(interaction, client);
      } catch (err) {
        await safeErrorReply(err, 'Gagal memproses pencarian data undangan.');
      }
      return;
    }

    // ====== Voice Lounge Hub (Dynamic Voice) ======
    if (interaction.isButton() && interaction.customId.startsWith('vlounge_btn_')) {
      try {
        const { handleVoiceLoungeButton } = require('../utils/dynamicVoice');
        await handleVoiceLoungeButton(interaction, client);
      } catch (err) {
        await safeErrorReply(err, 'Gagal membuat ruang suara mandiri.');
      }
      return;
    }

    if (interaction.isButton() && interaction.customId.startsWith('vlounge_ctrl_')) {
      try {
        const { handleVoiceLoungeControl } = require('../utils/dynamicVoice');
        await handleVoiceLoungeControl(interaction, client);
      } catch (err) {
        await safeErrorReply(err, 'Gagal memproses kontrol ruang suara.');
      }
      return;
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith('vlounge_modal_')) {
      try {
        const { handleVoiceLoungeModalSubmit } = require('../utils/dynamicVoice');
        await handleVoiceLoungeModalSubmit(interaction, client);
      } catch (err) {
        await safeErrorReply(err, 'Gagal memproses pengaturan ruang suara.');
      }
      return;
    }

    // ====== Admin Control Hub & Operations ======
    if (interaction.isButton() && interaction.customId.startsWith('admin_btn_')) {
      try {
        const { handleAdminButton } = require('../utils/adminHelper');
        await handleAdminButton(interaction, client);
      } catch (err) {
        await safeErrorReply(err, 'Gagal memproses tindakan operasional admin.');
      }
      return;
    }

    if (interaction.isStringSelectMenu() && interaction.customId === 'admin_select_guide_category') {
      try {
        const { handleAdminSelectCategory } = require('../utils/adminHelper');
        await handleAdminSelectCategory(interaction, client);
      } catch (err) {
        await safeErrorReply(err, 'Gagal memuat panduan fitur admin.');
      }
      return;
    }

    if (interaction.isModalSubmit() && interaction.customId === 'admin_modal_broadcast') {
      try {
        const { handleAdminBroadcastModal } = require('../utils/adminHelper');
        await handleAdminBroadcastModal(interaction, client);
      } catch (err) {
        await safeErrorReply(err, 'Gagal menyiarkan pengumuman resmi.');
      }
      return;
    }

    // ====== Streak Partner Invitation Buttons ======
    if (interaction.isButton() && (interaction.customId.startsWith('streak_accept_') || interaction.customId.startsWith('streak_decline_'))) {
      const { acceptInvite, declineInvite, getAllStreaks } = require('../utils/streakHelper');
      const isAccept = interaction.customId.startsWith('streak_accept_');
      const pairKey = interaction.customId.replace(isAccept ? 'streak_accept_' : 'streak_decline_', '');

      const streaks = getAllStreaks();
      const streak = streaks[pairKey];

      if (!streak || streak.status !== 'pending') {
        return interaction.reply({
          content: '[!] Undangan streak sudah tidak valid atau kedaluwarsa.',
          flags: MessageFlags.Ephemeral
        });
      }

      const targetUserId = streak.targetUserId || (streak.invitedBy === streak.user1Id ? streak.user2Id : streak.user1Id);

      if (isAccept) {
        // Tombol Terima: HANYA orang yang diajak / diundang yang dapat mengakses
        if (interaction.user.id !== targetUserId) {
          if (interaction.user.id === streak.invitedBy) {
            return interaction.reply({
              content: '[!] Kamu tidak bisa menerima undangan yang kamu buat sendiri. Tunggu partner kamu merespons.',
              flags: MessageFlags.Ephemeral
            });
          }
          return interaction.reply({
            content: `[!] Tombol ini hanya bisa diakses oleh orang yang diajak/diundang (<@${targetUserId}>).`,
            flags: MessageFlags.Ephemeral
          });
        }

        await interaction.deferUpdate();
        const res = await acceptInvite(pairKey, interaction.user.id, interaction.guild, client);
        if (!res.success) {
          if (res.reason === 'ALREADY_ACTIVE') {
            return interaction.followUp({ content: '[!] Streak ini sudah aktif.', flags: MessageFlags.Ephemeral });
          }
          return interaction.followUp({ content: '[!] Undangan streak sudah tidak valid atau kedaluwarsa.', flags: MessageFlags.Ephemeral });
        }

        const files = [];
        if (res.bannerBuffer) {
          files.push(new AttachmentBuilder(res.bannerBuffer, { name: 'streak_day1.png' }));
        }

        return interaction.editReply({
          content:
            `◈ **Koneksi Streak Resmi Dimulai & Api Menyala** ◈\n` +
            `<@${interaction.user.id}> telah menerima ajakan streak dari <@${streak.invitedBy}>! Api Hari ke-1 resmi menyala.\n\n` +
            `• Tingkatan: **TIER I • EMBER** (1 Hari)\n` +
            `• Reward Hari ke-1: **+${res.reward.dust} Stardust** & **+${res.reward.tickets} Tiket Gacha** untuk kalian berdua.\n` +
            `• *Mulai besok, saling sapa & balas di channel teks sebelum pukul 00:00 WIB untuk lanjut ke Hari ke-2!*`,
          files,
          embeds: [],
          components: []
        });
      } else {
        // Tombol Tolak: Hanya bisa diakses oleh target user atau pengundang yang ingin membatalkan
        if (interaction.user.id !== targetUserId && interaction.user.id !== streak.invitedBy) {
          return interaction.reply({
            content: `[!] Tombol ini hanya bisa diakses oleh <@${targetUserId}> atau pengundang.`,
            flags: MessageFlags.Ephemeral
          });
        }

        declineInvite(pairKey, interaction.user.id);
        const actionLabel = interaction.user.id === streak.invitedBy ? 'dibatalkan oleh pengundang' : 'ditolak';
        return interaction.update({
          content: `Undangan streak telah ${actionLabel}.`,
          embeds: [],
          components: []
        });
      }
    }

    // ====== Streak Global Leaderboard Top 10 Dropdown (Visible Sendiri) ======
    if (interaction.isStringSelectMenu() && interaction.customId === 'streak_lb_view') {
      try {
        const { buildLeaderboardDropdownEmbed, STREAK_LEADERBOARD_GUILD_ID } = require('../utils/streakHelper');
        const viewType = interaction.values?.[0] || 'all_top10';
        const targetGuildId = interaction.guildId || STREAK_LEADERBOARD_GUILD_ID;
        const embed = buildLeaderboardDropdownEmbed(viewType, interaction.user.id, targetGuildId);

        const refreshRow = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId(`streak_lb_refresh_${viewType}`)
            .setLabel('Perbarui Data')
            .setStyle(ButtonStyle.Secondary)
        );

        return interaction.reply({
          embeds: [embed],
          components: [refreshRow],
          flags: MessageFlags.Ephemeral
        });
      } catch (err) {
        await safeErrorReply(err, 'Gagal membuka papan peringkat Top 10.');
      }
      return;
    }

    if (interaction.isButton() && interaction.customId.startsWith('streak_lb_refresh_')) {
      try {
        const { buildLeaderboardDropdownEmbed, STREAK_LEADERBOARD_GUILD_ID } = require('../utils/streakHelper');
        const viewType = interaction.customId.replace('streak_lb_refresh_', '');
        const targetGuildId = interaction.guildId || STREAK_LEADERBOARD_GUILD_ID;
        const embed = buildLeaderboardDropdownEmbed(viewType, interaction.user.id, targetGuildId);
        return interaction.update({ embeds: [embed] });
      } catch (err) {
        await safeErrorReply(err, 'Gagal memperbarui daftar peringkat.');
      }
      return;
    }

    // ====== Streak Revive Button ======
    if (interaction.isButton() && interaction.customId.startsWith('streak_revive_')) {
      const { reviveStreak, syncRevivedBrokenNotice, buildServerJumpUrl } = require('../utils/streakHelper');
      const pairKey = interaction.customId.replace('streak_revive_', '');

      await interaction.deferUpdate();

      const res = await reviveStreak(pairKey, interaction.user.id, interaction.guild, client);
      if (!res.success) {
        if (res.reason === 'NOT_PARTNER') {
          return interaction.followUp({ content: '[!] Hanya pasangan streak yang bersangkutan yang dapat memulihkan streak ini.', flags: MessageFlags.Ephemeral });
        }
        if (res.reason === 'NO_REVIVES_LEFT') {
          return interaction.followUp({ content: '[!] Kuota pemulihan bulan ini sudah habis (0/5).', flags: MessageFlags.Ephemeral });
        }
        if (res.reason === 'ALREADY_ACTIVE') {
          if (!interaction.guild && res.streak) {
            const existingUrl = interaction.message?.components
              ?.flatMap(r => r.components || [])
              .map(c => c.url || c.data?.url)
              .find(Boolean);
            const serverUrl = existingUrl || buildServerJumpUrl(res.streak.guildId, res.streak.lastChannelId);
            const linkOnlyRow = serverUrl
              ? [new ActionRowBuilder().addComponents(
                  new ButtonBuilder().setLabel('Buka di Server').setStyle(ButtonStyle.Link).setURL(serverUrl)
                )]
              : [];
            await interaction.editReply({ components: linkOnlyRow }).catch(() => { });
          }
          return interaction.followUp({ content: '[!] Streak ini sudah aktif kembali (sudah dipulihkan sebelumnya).', flags: MessageFlags.Ephemeral });
        }
        return interaction.followUp({ content: '[!] Gagal memulihkan streak atau streak tidak ditemukan.', flags: MessageFlags.Ephemeral });
      }

      const attachment = new AttachmentBuilder(res.bannerBuffer, { name: `streak_revived.png` });
      const reviveContent =
        `◈ **Streak Berhasil Dipulihkan** ◈\n` +
        `<@${res.streak.user1Id}> & <@${res.streak.user2Id}> — **Hari ke-${res.restoredDays}** · Kuota: **${res.revivesLeft}/5**\n` +
        `[+] **Reward:** +${res.reward.dust} Stardust & +${res.reward.tickets} Tiket Gacha untuk kalian berdua!`;

      let replyComponents = [];
      if (!interaction.guild) {
        const jumpUrl = buildServerJumpUrl(
          res.streak.guildId,
          res.prevBrokenChannelId || res.streak.lastChannelId,
          res.prevBrokenMessageId
        );
        if (jumpUrl) {
          replyComponents = [
            new ActionRowBuilder().addComponents(
              new ButtonBuilder()
                .setLabel('Buka di Server')
                .setStyle(ButtonStyle.Link)
                .setURL(jumpUrl)
            )
          ];
        }
      }

      await interaction.editReply({
        content: reviveContent,
        files: [attachment],
        embeds: [],
        components: replyComponents
      });

      if (res.prevBrokenChannelId && res.prevBrokenMessageId && res.prevBrokenMessageId !== interaction.message?.id) {
        syncRevivedBrokenNotice(client, res.prevBrokenChannelId, res.prevBrokenMessageId, reviveContent, res.bannerBuffer).catch(() => { });
      }
      return;
    }

    // ====== Giveaway Participation Buttons ======
    if (interaction.isButton() && (interaction.customId.startsWith('gw_join_') || interaction.customId.startsWith('gw_leave_') || interaction.customId.startsWith('gw_stay_'))) {
      try {
        const { handleGiveawayButton } = require('../utils/giveawayHelper');
        await handleGiveawayButton(interaction);
      } catch (err) {
        await safeErrorReply(err, 'Gagal memproses partisipasi giveaway.');
      }
      return;
    }
  },
};
