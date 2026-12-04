const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  MessageFlags
} = require('discord.js');
const { isOwnerOrMod } = require('../utils/helpers');
const {
  getGuildGiveaways,
  createGiveaway,
  finalizeGiveaway,
  cancelGiveaway,
  rerollGiveaway
} = require('../utils/giveawayHelper');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('giveaway')
    .setDescription('Kelola giveaway server (buat, akhiri, batalkan, atau undi ulang)')
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addSubcommand(sub =>
      sub
        .setName('create')
        .setDescription('Buat giveaway baru dengan durasi 1 sampai 24 jam')
        .addStringOption(opt =>
          opt
            .setName('hadiah')
            .setDescription('Nama hadiah giveaway')
            .setRequired(true)
            .setMaxLength(120)
        )
        .addIntegerOption(opt =>
          opt
            .setName('durasi')
            .setDescription('Durasi giveaway dalam jam (1 - 24)')
            .setRequired(true)
            .setMinValue(1)
            .setMaxValue(24)
        )
        .addIntegerOption(opt =>
          opt
            .setName('pemenang')
            .setDescription('Jumlah pemenang (1 - 10, default: 1)')
            .setRequired(false)
            .setMinValue(1)
            .setMaxValue(10)
        )
        .addChannelOption(opt =>
          opt
            .setName('channel')
            .setDescription('Channel tujuan pengumuman giveaway (default: channel ini)')
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
            .setRequired(false)
        )
        .addStringOption(opt =>
          opt
            .setName('catatan')
            .setDescription('Catatan atau informasi tambahan (opsional)')
            .setRequired(false)
            .setMaxLength(300)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName('end')
        .setDescription('Akhiri giveaway lebih cepat dan langsung undi pemenang')
        .addStringOption(opt =>
          opt
            .setName('id')
            .setDescription('ID giveaway yang ingin diakhiri')
            .setRequired(true)
            .setAutocomplete(true)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName('cancel')
        .setDescription('Batalkan giveaway yang sedang berlangsung')
        .addStringOption(opt =>
          opt
            .setName('id')
            .setDescription('ID giveaway yang ingin dibatalkan')
            .setRequired(true)
            .setAutocomplete(true)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName('reroll')
        .setDescription('Undi ulang pemenang dari giveaway yang sudah selesai')
        .addStringOption(opt =>
          opt
            .setName('id')
            .setDescription('ID giveaway yang sudah selesai')
            .setRequired(true)
            .setAutocomplete(true)
        )
        .addIntegerOption(opt =>
          opt
            .setName('jumlah')
            .setDescription('Jumlah pemenang baru yang diundi (opsional)')
            .setRequired(false)
            .setMinValue(1)
            .setMaxValue(10)
        )
    )
    .addSubcommand(sub =>
      sub
        .setName('list')
        .setDescription('Lihat daftar giveaway yang sedang aktif di server ini')
    ),

  async autocomplete(interaction) {
    if (!interaction.guild) return interaction.respond([]);

    const sub = interaction.options.getSubcommand(false);
    const focused = String(interaction.options.getFocused() || '').trim().toLowerCase();
    const list = getGuildGiveaways(interaction.guild.id);

    const targetStatus = sub === 'reroll' ? 'ended' : 'active';
    const filtered = list
      .filter(g => g.status === targetStatus)
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
      .filter(g => {
        if (!focused) return true;
        return g.id.toLowerCase().includes(focused) || g.prize.toLowerCase().includes(focused);
      })
      .slice(0, 25)
      .map(g => {
        const prefix = `${g.id} — `;
        const suffix = ` (${(g.participants || []).length} peserta)`;
        const maxPrizeLen = Math.max(10, 100 - prefix.length - suffix.length);
        const prizeText = g.prize.length > maxPrizeLen
          ? `${g.prize.slice(0, maxPrizeLen - 3)}...`
          : g.prize;
        return {
          name: `${prefix}${prizeText}${suffix}`,
          value: g.id
        };
      });

    return interaction.respond(filtered);
  },

  async execute(interaction, client) {
    if (!interaction.guild) {
      return interaction.reply({
        content: 'Perintah ini hanya dapat digunakan di dalam server.',
        flags: MessageFlags.Ephemeral
      });
    }

    if (!(await isOwnerOrMod(interaction, client))) {
      return interaction.reply({
        content: 'Akses ditolak. Perintah ini hanya tersedia untuk Owner Bot atau Moderator server.',
        flags: MessageFlags.Ephemeral
      });
    }

    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guild.id;

    // === CREATE ===
    if (sub === 'create') {
      const prize = interaction.options.getString('hadiah', true);
      const durationHours = interaction.options.getInteger('durasi', true);
      const winnerCount = interaction.options.getInteger('pemenang') ?? 1;
      const targetChannel = interaction.options.getChannel('channel') || interaction.channel;
      const description = interaction.options.getString('catatan') || '';

      const botMember = interaction.guild.members.me;
      const perms = targetChannel.permissionsFor(botMember);
      if (
        !perms ||
        !perms.has(PermissionFlagsBits.ViewChannel) ||
        !perms.has(PermissionFlagsBits.SendMessages) ||
        !perms.has(PermissionFlagsBits.AttachFiles)
      ) {
        return interaction.reply({
          content: `Bot tidak memiliki izin yang cukup di <#${targetChannel.id}> (membutuhkan izin View Channel, Send Messages, dan Attach Files).`,
          flags: MessageFlags.Ephemeral
        });
      }

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const { giveaway, message } = await createGiveaway({
        client,
        guild: interaction.guild,
        channel: targetChannel,
        hostUser: interaction.user,
        prize,
        durationHours,
        winnerCount,
        description
      });

      const endUnix = Math.floor(giveaway.endAt / 1000);
      return interaction.editReply({
        content: [
          `Giveaway berhasil dibuat di <#${targetChannel.id}>.`,
          `• Hadiah: **${giveaway.prize}**`,
          `• Durasi: **${durationHours} jam** (berakhir <t:${endUnix}:R>)`,
          `• Pemenang: **${winnerCount} orang**`,
          `• ID: \`${giveaway.id}\``,
          `• Tautan: ${message.url}`
        ].join('\n'),
        embeds: []
      });
    }

    // === END ===
    if (sub === 'end') {
      const giveawayId = interaction.options.getString('id', true).trim().toUpperCase();
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const res = await finalizeGiveaway(client, guildId, giveawayId, {
        triggeredBy: interaction.user,
        isManualEnd: true
      });

      if (!res.success) {
        const messages = {
          NOT_FOUND: `Giveaway dengan ID \`${giveawayId}\` tidak ditemukan.`,
          ALREADY_ENDED: `Giveaway \`${giveawayId}\` sudah selesai sebelumnya.`,
          CANCELLED: `Giveaway \`${giveawayId}\` sudah dibatalkan.`,
          ALREADY_PROCESSING: `Giveaway \`${giveawayId}\` sedang dalam proses pengundian.`,
          NOT_ACTIVE: `Giveaway \`${giveawayId}\` tidak berada dalam status aktif.`
        };
        return interaction.editReply({
          content: messages[res.reason] || `Gagal mengakhiri giveaway \`${giveawayId}\`.`,
          embeds: []
        });
      }

      const winnerMentions = res.winners.length > 0
        ? res.winners.map(w => `<@${w.id}>`).join(', ')
        : 'Tidak ada peserta yang memenuhi syarat';

      return interaction.editReply({
        content: `Giveaway \`${res.giveaway.id}\` telah diakhiri. Pemenang: ${winnerMentions}.`,
        embeds: []
      });
    }

    // === CANCEL ===
    if (sub === 'cancel') {
      const giveawayId = interaction.options.getString('id', true).trim().toUpperCase();
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const res = await cancelGiveaway(client, guildId, giveawayId, interaction.user);

      if (!res.success) {
        const messages = {
          NOT_FOUND: `Giveaway dengan ID \`${giveawayId}\` tidak ditemukan.`,
          ALREADY_ENDED: `Giveaway \`${giveawayId}\` sudah selesai dan tidak dapat dibatalkan.`,
          ALREADY_CANCELLED: `Giveaway \`${giveawayId}\` sudah dibatalkan sebelumnya.`,
          ALREADY_PROCESSING: `Giveaway \`${giveawayId}\` sedang dalam proses pengundian.`,
          NOT_ACTIVE: `Giveaway \`${giveawayId}\` tidak berada dalam status aktif.`
        };
        return interaction.editReply({
          content: messages[res.reason] || `Gagal membatalkan giveaway \`${giveawayId}\`.`,
          embeds: []
        });
      }

      return interaction.editReply({
        content: `Giveaway \`${res.giveaway.id}\` (**${res.giveaway.prize}**) telah dibatalkan.`,
        embeds: []
      });
    }

    // === REROLL ===
    if (sub === 'reroll') {
      const giveawayId = interaction.options.getString('id', true).trim().toUpperCase();
      const count = interaction.options.getInteger('jumlah');
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      const res = await rerollGiveaway(client, guildId, giveawayId, count, interaction.user);

      if (!res.success) {
        const messages = {
          NOT_FOUND: `Giveaway dengan ID \`${giveawayId}\` tidak ditemukan.`,
          NOT_ENDED: `Giveaway \`${giveawayId}\` belum berstatus selesai.`,
          ALREADY_PROCESSING: `Giveaway \`${giveawayId}\` sedang diproses.`,
          NO_REMAINING_CANDIDATES: `Tidak ada peserta tersisa yang memenuhi syarat untuk diundi ulang pada giveaway \`${giveawayId}\`.`
        };
        return interaction.editReply({
          content: messages[res.reason] || `Gagal mengundi ulang giveaway \`${giveawayId}\`.`,
          embeds: []
        });
      }

      return interaction.editReply({
        content: `Undian ulang giveaway \`${res.giveaway.id}\` selesai. Pemenang baru: ${res.winners.map(w => `<@${w.id}>`).join(', ')}.`,
        embeds: []
      });
    }

    // === LIST ===
    if (sub === 'list') {
      const activeList = getGuildGiveaways(guildId)
        .filter(g => g.status === 'active')
        .sort((a, b) => a.endAt - b.endAt);

      if (activeList.length === 0) {
        return interaction.reply({
          content: 'Tidak ada giveaway yang sedang berlangsung di server ini.',
          flags: MessageFlags.Ephemeral
        });
      }

      const lines = activeList.slice(0, 15).map((gw, idx) => {
        const endUnix = Math.floor(gw.endAt / 1000);
        return (
          `${idx + 1}. **${gw.prize}** (ID: \`${gw.id}\`)\n` +
          `   Channel: <#${gw.channelId}> • Peserta: **${gw.participants.length}** • Pemenang: **${gw.winnerCount}** • Berakhir: <t:${endUnix}:R>`
        );
      });

      return interaction.reply({
        content: `**DAFTAR GIVEAWAY AKTIF (${activeList.length})**\n\n${lines.join('\n\n')}`,
        flags: MessageFlags.Ephemeral
      });
    }
  }
};
