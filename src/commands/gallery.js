const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  ChannelType,
  AttachmentBuilder
} = require('discord.js');
const storage = require('../utils/storage');
const { isOwnerOrMod } = require('../utils/helpers');
const { sendModLog } = require('../utils/modlog');
const { createCanvas, loadImage } = require('@napi-rs/canvas');

const ALLOWED_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp'];
const ALLOWED_IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'heic', 'heif', 'bmp', 'jfif', 'tiff'];
const ALLOWED_VIDEO_EXTENSIONS = ['mp4', 'mov', 'webm', 'mkv', 'avi', 'flv', 'wmv', 'm4v', '3gp', '3g2', 'mpeg', 'mpg', 'ogv', 'ts'];
const MAX_FILE_SIZE = 8 * 1024 * 1024; // 8MB
const MAX_VIDEO_FILE_SIZE = 50 * 1024 * 1024; // 50MB
const MAX_BOT_VIDEO_UPLOAD_SIZE = 8 * 1024 * 1024; // 8MB safe threshold for bot re-upload

/**
 * Ekstrak ekstensi file dari nama file atau URL (mengabaikan query string / hash).
 */
function getMediaExtension(nameOrUrl) {
  if (!nameOrUrl || typeof nameOrUrl !== 'string') return '';
  const clean = nameOrUrl.split('?')[0].split('#')[0].trim();
  const lastSegment = clean.split('/').pop() || '';
  const dotIdx = lastSegment.lastIndexOf('.');
  if (dotIdx === -1) return '';
  return lastSegment.slice(dotIdx + 1).toLowerCase();
}

/**
 * Ekstrak seluruh media foto, video, dan caption dari sebuah Discord Message
 * (mendukung lampiran langsung, pesan forwarded via messageSnapshots, dan link CDN Discord).
 */
function extractGalleryMedia(message) {
  const images = [];
  const videos = [];
  const seenUrls = new Set();

  const addImage = (url, name = '', size = 0) => {
    const cleanUrl = (url || '').trim();
    if (!cleanUrl || seenUrls.has(cleanUrl)) return;
    seenUrls.add(cleanUrl);
    images.push({ url: cleanUrl, name, size });
  };

  const addVideo = (url, name = '', size = 0) => {
    const cleanUrl = (url || '').trim();
    if (!cleanUrl || seenUrls.has(cleanUrl)) return;
    seenUrls.add(cleanUrl);
    videos.push({ url: cleanUrl, name, size });
  };

  const classifyAttachment = (att) => {
    if (!att || !att.url) return;
    const ext = getMediaExtension(att.name || att.url);
    const contentType = (att.contentType || '').toLowerCase();

    if (contentType.startsWith('image/') || ALLOWED_IMAGE_EXTENSIONS.includes(ext)) {
      addImage(att.url, att.name || '', att.size || 0);
    } else if (contentType.startsWith('video/') || ALLOWED_VIDEO_EXTENSIONS.includes(ext)) {
      addVideo(att.url, att.name || '', att.size || 0);
    }
  };

  // 1. Lampiran langsung pada pesan
  if (message.attachments && typeof message.attachments.values === 'function') {
    for (const att of message.attachments.values()) {
      classifyAttachment(att);
    }
  }

  // 2. Lampiran & embed dari pesan yang di-forward (messageSnapshots)
  const snapshotContents = [];
  if (message.messageSnapshots && typeof message.messageSnapshots.values === 'function') {
    for (const snapshot of message.messageSnapshots.values()) {
      if (snapshot.content && snapshot.content.trim()) {
        snapshotContents.push(snapshot.content.trim());
      }
      if (snapshot.attachments && typeof snapshot.attachments.values === 'function') {
        for (const att of snapshot.attachments.values()) {
          classifyAttachment(att);
        }
      }
      if (Array.isArray(snapshot.embeds)) {
        for (const emb of snapshot.embeds) {
          if (emb?.video?.url) {
            addVideo(emb.video.url, '', 0);
          } else if (emb?.image?.url) {
            addImage(emb.image.url, '', 0);
          } else if (emb?.url) {
            const embExt = getMediaExtension(emb.url);
            if (ALLOWED_IMAGE_EXTENSIONS.includes(embExt)) {
              addImage(emb.url, '', 0);
            } else if (ALLOWED_VIDEO_EXTENSIONS.includes(embExt)) {
              addVideo(emb.url, '', 0);
            }
          }
        }
      }
    }
  }

  // 3. Link CDN Discord langsung di dalam teks pesan (jika bukan dari attachment)
  const rawContents = [message.content || '', ...snapshotContents].filter(Boolean);
  const cdnRegex = /https?:\/\/(?:cdn\.discordapp\.com|media\.discordapp\.net)\/attachments\/[^\s<>()]+/gi;
  for (const text of rawContents) {
    const matches = text.match(cdnRegex) || [];
    for (const rawUrl of matches) {
      const ext = getMediaExtension(rawUrl);
      if (ALLOWED_IMAGE_EXTENSIONS.includes(ext)) {
        addImage(rawUrl, '', 0);
      } else if (ALLOWED_VIDEO_EXTENSIONS.includes(ext)) {
        addVideo(rawUrl, '', 0);
      }
    }
  }

  let caption = (message.content || '').trim();
  if (!caption && snapshotContents.length > 0) {
    caption = snapshotContents.join('\n').trim();
  }
  // Bersihkan URL CDN jika caption hanya berisi link CDN yang sudah diekstrak
  if (caption) {
    const stripped = caption.replace(cdnRegex, '').trim();
    if (!stripped) caption = '';
  }

  return { images, videos, caption };
}

/**
 * Get date string in YYYY-MM-DD for WIB
 */
function getWIBDateString() {
  const now = new Date();
  const utc = now.getTime() + (now.getTimezoneOffset() * 60000);
  const wib = new Date(utc + (7 * 3600000));
  return `${wib.getFullYear()}-${String(wib.getMonth() + 1).padStart(2, '0')}-${String(wib.getDate()).padStart(2, '0')}`;
}



/**
 * Unduh dan verifikasi file gambar dari URL (Mendukung link direct gambar, Imgur, Pinterest, OpenGraph og:image, dll.)
 */
async function resolveAndDownloadImage(inputUrl) {
  let targetUrl = (inputUrl || '').trim();

  if (!/^https?:\/\/.+/i.test(targetUrl)) {
    throw new Error('Tautan tidak valid! Tautan harus diawali dengan http:// atau https://');
  }

  // 1. Tangani tautan Google Images redirect (https://www.google.com/imgres?imgurl=...)
  if (targetUrl.includes('google.com/imgres') || targetUrl.includes('google.com/url')) {
    try {
      const u = new URL(targetUrl);
      const realUrl = u.searchParams.get('imgurl') || u.searchParams.get('url');
      if (realUrl && /^https?:\/\//i.test(realUrl)) targetUrl = realUrl;
    } catch (_) {}
  }

  // 2. Tangani tautan Imgur page (https://imgur.com/xyz -> https://i.imgur.com/xyz.png)
  const imgurMatch = targetUrl.match(/^https?:\/\/(?:www\.)?imgur\.com\/([a-zA-Z0-9]+)$/);
  if (imgurMatch && !['gallery', 'a', 't', 'upload'].includes(imgurMatch[1])) {
    targetUrl = `https://i.imgur.com/${imgurMatch[1]}.png`;
  }

  const defaultHeaders = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
  };

  let res = null;
  try {
    res = await fetch(targetUrl, {
      headers: defaultHeaders,
      redirect: 'follow',
      signal: AbortSignal.timeout(30000)
    });
  } catch (netErr) {
    throw new Error(`Koneksi ke situs gagal (${netErr.message || 'Timeout / Server menolak koneksi'})`);
  }

  if (!res.ok) {
    throw new Error(`Situs menolak akses gambar (HTTP ${res.status}: ${res.statusText || 'Forbidden'})`);
  }

  let contentType = (res.headers.get('content-type') || '').toLowerCase();

  // 3. Jika URL mengembalikan halaman HTML (bukan file gambar langsung), ambil OpenGraph / Twitter Image
  if (contentType.includes('text/html') || contentType.includes('application/xhtml+xml')) {
    const html = await res.text();
    const ogMatch = html.match(/<meta[^>]+property=["']og:image(?::url)?["'][^>]+content=["']([^"']+)["']/i) ||
                    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image(?::url)?["']/i) ||
                    html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i) ||
                    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']twitter:image["']/i) ||
                    html.match(/<link[^>]+rel=["']image_src["'][^>]+href=["']([^"']+)["']/i);

    if (ogMatch && ogMatch[1]) {
      let resolvedUrl = ogMatch[1].replace(/&amp;/g, '&');
      if (resolvedUrl.startsWith('//')) {
        resolvedUrl = 'https:' + resolvedUrl;
      } else if (resolvedUrl.startsWith('/')) {
        const u = new URL(targetUrl);
        resolvedUrl = `${u.origin}${resolvedUrl}`;
      }

      try {
        res = await fetch(resolvedUrl, {
          headers: defaultHeaders,
          redirect: 'follow',
          signal: AbortSignal.timeout(30000)
        });
      } catch (ogErr) {
        throw new Error(`Gagal mengunduh gambar pratinjau situs (${ogErr.message})`);
      }

      if (!res.ok) {
        throw new Error(`Situs memblokir pratinjau gambar (HTTP ${res.status})`);
      }
      contentType = (res.headers.get('content-type') || '').toLowerCase();
    } else {
      throw new Error('Tautan tersebut adalah tautan halaman web (bukan gambar langsung) dan tidak memiliki gambar pratinjau.');
    }
  }

  if (!contentType.includes('image/')) {
    throw new Error(`Tautan tersebut bukan file gambar (Tipe: ${contentType || 'tidak diketahui'}). Gunakan link langsung berakhiran .png, .jpg, atau upload file.`);
  }

  const arrayBuffer = await res.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  if (buffer.length > MAX_FILE_SIZE) {
    const sizeMb = (buffer.length / (1024 * 1024)).toFixed(1);
    throw new Error(`Ukuran gambar terlalu besar (${sizeMb}MB). Batas maksimal adalah 8MB.`);
  }

  // Tentukan ekstensi
  let ext = 'png';
  if (contentType.includes('jpeg') || contentType.includes('jpg')) ext = 'jpg';
  else if (contentType.includes('png')) ext = 'png';
  else if (contentType.includes('webp')) ext = 'webp';
  else if (contentType.includes('gif')) ext = 'gif';

  return {
    buffer,
    contentType,
    ext,
    size: buffer.length
  };
}

/**
 * Kompresi dan optimasi ukuran buffer gambar sebelum di-upload ke Discord API
 * Mencegah timeout, socket hangup, atau error "other side closed"
 * @param {Buffer} buffer - Buffer gambar asli
 * @param {string} originalExt - Ekstensi asli (png, jpg, webp, gif)
 * @param {boolean} isMulti - True jika gambar ini bagian dari upload multi-image (kompresi agresif)
 */
async function optimizeImageBuffer(buffer, originalExt, isMulti = false) {
  // GIF tidak dikompresi (animasi rusak)
  if (originalExt === 'gif') {
    return { buffer, ext: originalExt };
  }

  // Multi-image: kompresi jika > 150KB agar total payload 3-4 foto sangat kecil (< 400KB)
  // Single image: kompresi jika > 1MB
  const sizeThreshold = isMulti ? 150 * 1024 : 1024 * 1024;
  if (buffer.length <= sizeThreshold) {
    return { buffer, ext: originalExt };
  }

  try {
    const img = await loadImage(buffer);
    const maxDim = isMulti ? 1200 : 1920; // 1200px sangat tajam untuk preview grid & fullscreen
    const quality = isMulti ? 75 : 85;     // 75% JPEG sangat ringan (~70-120KB per foto)
    let width = img.width;
    let height = img.height;

    if (width > maxDim || height > maxDim) {
      if (width > height) {
        height = Math.round((height * maxDim) / width);
        width = maxDim;
      } else {
        width = Math.round((width * maxDim) / height);
        height = maxDim;
      }
    }

    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, width, height);

    const optimizedBuffer = canvas.toBuffer('image/jpeg', quality);
    if (optimizedBuffer.length < buffer.length) {
      console.log(`[Gallery] Optimized image: ${(buffer.length / 1024).toFixed(0)}KB → ${(optimizedBuffer.length / 1024).toFixed(0)}KB`);
      return { buffer: optimizedBuffer, ext: 'jpg' };
    }
  } catch (optErr) {
    console.warn('[Gallery] Image optimization fallback to original:', optErr.message);
  }

  return { buffer, ext: originalExt };
}

/**
 * Cek apakah URL berasal dari Discord CDN (attachment yang sudah ada di server Discord)
 */
function isDiscordCdnUrl(url) {
  return /^https?:\/\/(cdn\.discordapp\.com|media\.discordapp\.net)\//i.test(url);
}

/**
 * Fungsi utama untuk mempublikasikan 1 atau banyak gambar ke Saluran Output Galeri.
 * TAMPILAN: Embed besar (full-width) dengan profil pengirim, caption, dan link ke pesan asli.
 * - 1 Foto: Embed tunggal dengan setImage (ukuran penuh).
 * - Multi Foto (>= 2): Mosaic Grid Discord native (Same URL trick).
 * Tidak menyimpan ke database — langsung kirim saja.
 */
async function publishGalleryPost(guild, user, member, inputUrls, caption, client, sourceMessage, options = {}) {
  const { forceUpload = false } = options;
  const guildId = guild.id;
  const settings = storage.read('settings') || {};
  const guildSettings = settings[guildId] || {};
  const galleryChannelId = guildSettings.galleryChannel;

  if (!galleryChannelId) {
    return {
      success: false,
      error: 'Saluran Galeri Output belum dikonfigurasi. Hubungi Admin untuk mengatur dengan `/gallery setchannel`.'
    };
  }

  const galleryChannel = (guild.channels?.cache ? guild.channels.cache.get(galleryChannelId) : null) ||
    await guild.channels?.fetch?.(galleryChannelId).catch(() => null) ||
    await client?.channels?.fetch?.(galleryChannelId).catch(() => null);

  if (!galleryChannel) {
    return {
      success: false,
      error: 'Saluran Galeri Output tidak ditemukan. Hubungi Admin.'
    };
  }

  const urlList = (Array.isArray(inputUrls) ? inputUrls : [inputUrls]).filter(u => typeof u === 'string' && u.trim().length > 0);
  if (urlList.length === 0) {
    return {
      success: false,
      error: 'Tidak ada gambar yang valid untuk diposting ke galeri.'
    };
  }

  // Batasi maksimal 10 foto per pesan
  const targetUrls = urlList.slice(0, 10);
  const displayName = member?.displayName || user?.username || 'Member';
  const avatarUrl = user?.displayAvatarURL ? user.displayAvatarURL({ dynamic: true, size: 256 }) : (member?.displayAvatarURL ? member.displayAvatarURL({ dynamic: true, size: 256 }) : null);
  const imageCount = targetUrls.length;
  const senderMention = user?.id ? `<@${user.id}>` : `**${displayName}**`;

  // Link ke pesan asli di channel upload (jika tersedia dan tidak akan dihapus)
  const sourceJumpUrl = sourceMessage
    ? `https://discord.com/channels/${guildId}/${sourceMessage.channel.id}/${sourceMessage.id}`
    : null;

  const row = sourceJumpUrl
    ? new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setLabel('Lihat Pesan Asli')
          .setStyle(ButtonStyle.Link)
          .setURL(sourceJumpUrl)
      )
    : null;

  let postedMsg = null;
  let sendError = null;

  // ============================================================
  // STRATEGI UTAMA: URL-based Embed Mosaic (kecuali jika forceUpload)
  // ============================================================
  if (!forceUpload) {
    try {
      if (imageCount === 1) {
        // Embed tunggal dengan gambar ukuran penuh (setImage = full-width)
        const embed = new EmbedBuilder()
          .setColor(0x2B2D31)
          .setAuthor({ name: displayName, iconURL: avatarUrl || undefined, url: sourceJumpUrl || undefined })
          .setImage(targetUrls[0])
          .setTimestamp();

        if (caption) embed.setDescription(caption);

        postedMsg = await galleryChannel.send({
          content: `📸 ${senderMention}`,
          embeds: [embed],
          components: row ? [row] : []
        });

      } else {
        // Multi-image: Same URL trick → Discord Mosaic Grid (maks 4 gambar per grup URL)
        const embeds = [];

        for (let i = 0; i < targetUrls.length; i++) {
          const groupIndex = Math.floor(i / 4);
          const sharedGroupUrl = sourceJumpUrl
            ? (groupIndex === 0 ? sourceJumpUrl : `${sourceJumpUrl}?g=${groupIndex}`)
            : targetUrls[groupIndex * 4];

          const embed = new EmbedBuilder()
            .setURL(sharedGroupUrl)
            .setImage(targetUrls[i]);

          if (i === 0) {
            embed.setColor(0x2B2D31)
              .setAuthor({ name: displayName, iconURL: avatarUrl || undefined, url: sourceJumpUrl || undefined })
              .setTimestamp();

            if (caption) embed.setDescription(caption);
          }

          embeds.push(embed);
        }

        postedMsg = await galleryChannel.send({
          content: `📸 ${senderMention}`,
          embeds,
          components: row ? [row] : []
        });
      }

      console.log(`[Gallery] Embed berhasil diposting (${imageCount} foto).`);

    } catch (urlErr) {
      console.warn(`[Gallery] URL-based gagal (${urlErr.message}), mencoba fallback upload file...`);
      sendError = urlErr;
      postedMsg = null;
    }
  }

  // ============================================================
  // UPLOAD / FALLBACK: Download + Upload file attachment
  // (Dipakai saat forceUpload=true atau saat URL embed gagal)
  // ============================================================
  if (!postedMsg) {
    try {
      const downloadedFiles = [];
      for (let idx = 0; idx < Math.min(imageCount, 4); idx++) {
        try {
          const dl = await resolveAndDownloadImage(targetUrls[idx]);
          const opt = await optimizeImageBuffer(dl.buffer, dl.ext, imageCount > 1);
          const fileName = `gallery_${Date.now()}_${idx + 1}.${opt.ext}`;
          downloadedFiles.push({
            attachment: new AttachmentBuilder(opt.buffer, { name: fileName }),
            fileName
          });
        } catch (dlErr) {
          console.warn(`[Gallery] Gagal download #${idx + 1}:`, dlErr.message);
        }
      }

      if (downloadedFiles.length > 0) {
        const attachments = downloadedFiles.map(df => df.attachment);
        const contentText = caption
          ? `📸 ${senderMention} membagikan ${downloadedFiles.length} foto:\n> ${caption.split('\n').join('\n> ')}`
          : `📸 ${senderMention} membagikan ${downloadedFiles.length > 1 ? `${downloadedFiles.length} foto` : 'foto'} ke galeri`;

        postedMsg = await galleryChannel.send({
          content: contentText,
          files: attachments,
          components: row ? [row] : []
        });
        sendError = null;
        console.log(`[Gallery] File upload berhasil (${downloadedFiles.length} foto).`);
      }
    } catch (uploadErr) {
      console.error('[Gallery] File upload gagal:', uploadErr.message);
      sendError = uploadErr;
      postedMsg = null;
    }
  }

  if (!postedMsg) {
    console.error('[Gallery Send Error]:', sendError?.message);
    return {
      success: false,
      error: `Gagal mengirim gambar ke saluran <#${galleryChannelId}>: ${sendError?.message || 'Network Timeout'}`
    };
  }

  // Berikan 2 reaksi apresiasi acak
  const RANDOM_EMOJIS = ['❤️', '🔥', '✨', '👏', '🎨', '⭐', '💖'];
  const chosenEmojis = [...RANDOM_EMOJIS].sort(() => 0.5 - Math.random()).slice(0, 2);
  for (const em of chosenEmojis) {
    await postedMsg.react(em).catch(() => {});
  }

  const jumpUrl = `https://discord.com/channels/${guildId}/${galleryChannel.id}/${postedMsg.id}`;
  return {
    success: true,
    messageId: postedMsg.id,
    channelId: galleryChannel.id,
    jumpUrl,
    photoCount: imageCount,
    remaining: null
  };
}

// Wrapper untuk kompatibilitas ke belakang
async function publishGalleryItem(guild, user, member, imageUrl, caption, client, sourceMessage) {
  return publishGalleryPost(guild, user, member, imageUrl, caption, client, sourceMessage);
}

/**
 * Fungsi untuk mempublikasikan video ke Saluran Output Galeri Video.
 * Sistem ringan & cepat — sama seperti photo-dump:
 * - Kirim embed dengan profil pengirim, caption, link ke pesan asli
 * - Video langsung dilampirkan sebagai file native (Discord auto-render player)
 * - TIDAK menyimpan ke database / gallery.json — murni fire & forget
 */
async function publishGalleryVideoPost(guild, user, member, inputUrls, caption, client, sourceMessage, options = {}) {
  const { forceUpload = false } = options;
  const guildId = guild.id;
  const settings = storage.read('settings') || {};
  const guildSettings = settings[guildId] || {};
  const galleryVideoChannelId = guildSettings.galleryVideoChannel;

  if (!galleryVideoChannelId) {
    return {
      success: false,
      error: 'Saluran Galeri Video Output belum dikonfigurasi. Hubungi Admin untuk mengatur dengan `/gallery setchannel video:#channel`.'
    };
  }

  const galleryVideoChannel = (guild.channels?.cache ? guild.channels.cache.get(galleryVideoChannelId) : null) ||
    await guild.channels?.fetch?.(galleryVideoChannelId).catch(() => null) ||
    await client?.channels?.fetch?.(galleryVideoChannelId).catch(() => null);

  if (!galleryVideoChannel) {
    return {
      success: false,
      error: 'Saluran Galeri Video Output tidak ditemukan. Hubungi Admin.'
    };
  }

  const mediaList = (Array.isArray(inputUrls) ? inputUrls : [inputUrls])
    .map(item => {
      if (typeof item === 'string') return { url: item.trim(), size: 0, name: '' };
      if (item && typeof item === 'object') return { url: (item.url || '').trim(), size: item.size || 0, name: item.name || '' };
      return null;
    })
    .filter(item => item && item.url.length > 0);

  if (mediaList.length === 0) {
    return {
      success: false,
      error: 'Tidak ada video yang valid untuk diposting ke galeri video.'
    };
  }

  const targetMedia = mediaList.slice(0, 5);
  const targetUrls = targetMedia.map(m => m.url);
  const displayName = member?.displayName || user?.username || 'Member';
  const videoCount = targetMedia.length;
  const senderMention = user?.id ? `<@${user.id}>` : `**${displayName}**`;

  // Link ke pesan asli di channel upload (jika tersedia)
  const sourceJumpUrl = sourceMessage
    ? `https://discord.com/channels/${guildId}/${sourceMessage.channel.id}/${sourceMessage.id}`
    : null;

  const row = sourceJumpUrl
    ? new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setLabel('Lihat Pesan Asli')
          .setStyle(ButtonStyle.Link)
          .setURL(sourceJumpUrl)
      )
    : null;

  let postedMsg = null;
  let sendError = null;

  // Cek total ukuran video agar tidak melebihi batas upload bot Discord (~8-10MB)
  const totalSize = targetMedia.reduce((sum, m) => sum + (m.size || 0), 0);
  const hasUnknownSize = targetMedia.some(m => !m.size);
  const shouldAttemptUpload = forceUpload
    ? (totalSize <= 20 * 1024 * 1024)
    : (!hasUnknownSize && totalSize > 0 && totalSize <= MAX_BOT_VIDEO_UPLOAD_SIZE);

  // Buat content text info pengirim (TANPA embed agar Discord render video inline)
  // Jika pakai embed + file attachment, Discord render video sbg link download
  let contentHeader = `🎬 ${senderMention} membagikan video`;
  if (caption) contentHeader += `\n> ${caption.split('\n').join('\n> ')}`;

  // 1. Upload video sebagai attachment jika ukuran aman (<= 8MB total) atau forceUpload
  if (shouldAttemptUpload) {
    try {
      const files = targetMedia.map((m, idx) => {
        const rawName = (m.name || '').trim();
        const ext = getMediaExtension(rawName) || getMediaExtension(m.url);
        const hasValidExt = ALLOWED_VIDEO_EXTENSIONS.includes(ext);
        const fileName = hasValidExt
          ? (rawName || `video_${Date.now()}_${idx + 1}.${ext}`)
          : `${rawName || `video_${Date.now()}_${idx + 1}`}.mp4`;
        return { attachment: m.url, name: fileName };
      });

      postedMsg = await galleryVideoChannel.send({
        content: contentHeader,
        files: files,
        components: row ? [row] : []
      });
    } catch (err) {
      console.warn(`[Gallery Video] Attachment upload gagal (${err.message}), fallback ke link...`);
      sendError = err;
      postedMsg = null;
    }
  }

  // 2. Kirim link video langsung (Discord merender native video player dari CDN link)
  if (!postedMsg) {
    try {
      const linksText = targetUrls.join('\n');

      postedMsg = await galleryVideoChannel.send({
        content: contentHeader + '\n' + linksText,
        components: row ? [row] : []
      });
      sendError = null;
    } catch (fbErr) {
      console.error('[Gallery Video] Fallback link post juga gagal:', fbErr.message);
      sendError = fbErr;
      postedMsg = null;
    }
  }

  if (!postedMsg) {
    return {
      success: false,
      error: `Gagal mengirim video ke saluran <#${galleryVideoChannelId}>: ${sendError?.message || 'Network / Upload Error'}`
    };
  }

  // Reaksi apresiasi
  const RANDOM_VIDEO_EMOJIS = ['🎬', '🔥', '✨', '👏', '🍿', '⭐', '💖', '🎉'];
  const chosenEmojis = [...RANDOM_VIDEO_EMOJIS].sort(() => 0.5 - Math.random()).slice(0, 2);
  for (const em of chosenEmojis) {
    await postedMsg.react(em).catch(() => {});
  }

  const jumpUrl = `https://discord.com/channels/${guildId}/${galleryVideoChannel.id}/${postedMsg.id}`;
  return {
    success: true,
    messageId: postedMsg.id,
    channelId: galleryVideoChannel.id,
    jumpUrl,
    videoCount
  };
}

module.exports = {
  publishGalleryPost,
  publishGalleryItem,
  publishGalleryVideoPost,
  extractGalleryMedia,
  data: new SlashCommandBuilder()
    .setName('gallery')
    .setDescription('Sistem Saluran Galeri Foto & Video (1 Saluran Input & 2 Saluran Output)')
    // Subcommand: submit
    .addSubcommand(sub =>
      sub
        .setName('submit')
        .setDescription('Kirim foto atau video ke saluran galeri server')
        .addAttachmentOption(opt =>
          opt
            .setName('file')
            .setDescription('File foto (PNG/JPG/GIF) atau video (MP4/MOV/WEBM) yang ingin dipajang')
            .setRequired(true)
        )
        .addStringOption(opt =>
          opt
            .setName('caption')
            .setDescription('Judul atau caption pelengkap')
            .setRequired(false)
            .setMaxLength(500)
        )
    )
    // Subcommand: setchannel (Admin only)
    .addSubcommand(sub =>
      sub
        .setName('setchannel')
        .setDescription('Atur saluran galeri (Channel 1: Upload, Channel 2: Foto, Channel 3: Video)')
        .addChannelOption(opt =>
          opt
            .setName('output')
            .setDescription('Channel 2: Saluran output pameran foto (anti-chat langsung, hanya reaksi)')
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(false)
        )
        .addChannelOption(opt =>
          opt
            .setName('video')
            .setDescription('Channel 3: Saluran output galeri khusus video (anti-chat langsung, hanya reaksi)')
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(false)
        )
        .addChannelOption(opt =>
          opt
            .setName('upload')
            .setDescription('Channel 1: Saluran upload foto & video (1 channel input untuk semua media)')
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(false)
        )
    )
    // Subcommand: config (Admin only)
    .addSubcommand(sub =>
      sub
        .setName('config')
        .setDescription('Lihat status saluran galeri (Upload, Foto, Video) dan statistik')
    )
    // Subcommand: delete (Admin only)
    .addSubcommand(sub =>
      sub
        .setName('delete')
        .setDescription('Hapus kiriman foto/video dari galeri berdasarkan ID pesan (Admin only)')
        .addStringOption(opt =>
          opt
            .setName('message_id')
            .setDescription('ID pesan Discord gambar/video galeri yang ingin dihapus')
            .setRequired(true)
        )
        .addStringOption(opt =>
          opt
            .setName('alasan')
            .setDescription('Alasan penghapusan media')
            .setRequired(false)
        )
    ),

  async execute(interaction, client) {
    const sub = interaction.options.getSubcommand();
    const guildId = interaction.guild.id;
    const settings = storage.read('settings') || {};
    const guildSettings = settings[guildId] || {};

    // ==========================================
    // 1. SUBCOMMAND: SUBMIT (Semua Member)
    // ==========================================
    if (sub === 'submit') {
      const attachment = interaction.options.getAttachment('file') || interaction.options.getAttachment('image');
      const caption = interaction.options.getString('caption')?.trim() || '';

      if (!attachment) {
        return interaction.reply({
          content: '❌ Harap lampirkan file foto atau video yang ingin dikirim ke galeri.',
          flags: MessageFlags.Ephemeral
        });
      }

      // Validasi Ekstensi / Format File
      const fileExt = (attachment.name?.split('.').pop() || '').toLowerCase();
      const contentType = attachment.contentType || '';
      const isImage = ALLOWED_IMAGE_EXTENSIONS.includes(fileExt) || contentType.startsWith('image/');
      const isVideo = ALLOWED_VIDEO_EXTENSIONS.includes(fileExt) || contentType.startsWith('video/');

      if (!isImage && !isVideo) {
        return interaction.reply({
          content: `❌ Format file tidak didukung! Format yang didukung:\n• **Foto/Gambar:** \`${ALLOWED_IMAGE_EXTENSIONS.join(', ').toUpperCase()}\`\n• **Video:** \`${ALLOWED_VIDEO_EXTENSIONS.join(', ').toUpperCase()}\``,
          flags: MessageFlags.Ephemeral
        });
      }

      // Validasi Ukuran File
      const maxSize = isVideo ? MAX_VIDEO_FILE_SIZE : MAX_FILE_SIZE;
      const maxSizeMb = isVideo ? '50MB' : '8MB';
      if (attachment.size > maxSize) {
        return interaction.reply({
          content: `❌ Ukuran ${isVideo ? 'video' : 'gambar'} terlalu besar (${(attachment.size / (1024 * 1024)).toFixed(1)}MB)! Batas maksimal adalah **${maxSizeMb}**.`,
          flags: MessageFlags.Ephemeral
        });
      }

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      let res = null;
      if (isVideo) {
        res = await publishGalleryVideoPost(
          interaction.guild,
          interaction.user,
          interaction.member,
          { url: attachment.url, name: attachment.name, size: attachment.size },
          caption,
          client
        );
      } else {
        res = await publishGalleryItem(
          interaction.guild,
          interaction.user,
          interaction.member,
          attachment.url,
          caption,
          client
        );
      }

      if (!res.success) {
        return interaction.editReply({ content: `❌ ${res.error}` });
      }

      const replyRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setLabel('Lihat Postingan')
          .setStyle(ButtonStyle.Link)
          .setURL(res.jumpUrl)
      );

      return interaction.editReply({
        content: `✨ ${isVideo ? 'Video' : 'Gambar'} karyamu berhasil dipajang di <#${res.channelId}>!`,
        components: [replyRow]
      });
    }

    // ==========================================
    // 2. SUBCOMMAND: SETCHANNEL (Admin Only)
    // ==========================================
    if (sub === 'setchannel') {
      const isAuthorized = await isOwnerOrMod(interaction, client);
      if (!isAuthorized && !interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({
          content: '❌ Perintah ini hanya dapat dijalankan oleh **Administrator** atau **Moderator**.',
          flags: MessageFlags.Ephemeral
        });
      }

      const outputChannel = interaction.options.getChannel('output') || interaction.options.getChannel('channel');
      const videoChannel = interaction.options.getChannel('video');
      const uploadChannel = interaction.options.getChannel('upload') || interaction.options.getChannel('panel');

      if (!outputChannel && !videoChannel && !uploadChannel) {
        return interaction.reply({
          content: '❌ Harap tentukan minimal salah satu saluran yang ingin diatur (`output`, `video`, atau `upload`).',
          flags: MessageFlags.Ephemeral
        });
      }

      if (!settings[guildId]) settings[guildId] = {};
      if (outputChannel) settings[guildId].galleryChannel = outputChannel.id;
      if (videoChannel) settings[guildId].galleryVideoChannel = videoChannel.id;
      if (uploadChannel) {
        settings[guildId].galleryUploadChannel = uploadChannel.id;
        settings[guildId].galleryPanelChannel = uploadChannel.id;
      }
      storage.write('settings', settings);

      let detailsText = '';
      if (uploadChannel) detailsText += `• Channel 1 (Upload Foto & Video): <#${uploadChannel.id}>\n`;
      if (outputChannel) detailsText += `• Channel 2 (Output Galeri Foto): <#${outputChannel.id}>\n`;
      if (videoChannel) detailsText += `• Channel 3 (Output Galeri Video): <#${videoChannel.id}>\n`;

      await sendModLog(interaction.guild, client, {
        action: 'SETCHANNEL',
        moderator: interaction.user,
        details: `Pengaturan Saluran Galeri diperbarui:\n${detailsText}`
      });

      const currentUploadId = settings[guildId].galleryUploadChannel || settings[guildId].galleryPanelChannel;
      const currentPhotoId = settings[guildId].galleryChannel;
      const currentVideoId = settings[guildId].galleryVideoChannel;

      const embed = new EmbedBuilder()
        .setColor(0x57F287)
        .setTitle('Konfigurasi Saluran Galeri Berhasil')
        .setDescription(
          `Pengaturan saluran galeri server telah berhasil diperbarui:\n\n` +
          `• **Channel 1 (Upload Foto & Video)**: ${currentUploadId ? `<#${currentUploadId}>` : '_Belum diatur_'}\n` +
          `  *(1 Saluran input terpadu. Member bebas chat & kirim foto/video di sini)*\n\n` +
          `• **Channel 2 (Output Galeri Foto)**: ${currentPhotoId ? `<#${currentPhotoId}>` : '_Belum diatur_'}\n` +
          `  *(Saluran pameran foto terkurasi. Anti-chat langsung, khusus pameran foto & reaksi)*\n\n` +
          `• **Channel 3 (Output Galeri Video)**: ${currentVideoId ? `<#${currentVideoId}>` : '_Belum diatur_'}\n` +
          `  *(Saluran pameran galeri video terkurasi. Anti-chat langsung, khusus video & reaksi)*\n\n` +
          `💡 **Alur Kerja**: Member cukup mengirim foto atau video di Channel 1, dan bot akan otomatis memilahnya ke Channel 2 (Foto) atau Channel 3 (Video)!`
        )
        .setTimestamp();

      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    // ==========================================
    // 3. SUBCOMMAND: CONFIG (Admin Only)
    // ==========================================
    if (sub === 'config') {
      const isAuthorized = await isOwnerOrMod(interaction, client);
      if (!isAuthorized && !interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({
          content: '❌ Perintah ini hanya dapat dijalankan oleh **Administrator** atau **Moderator**.',
          flags: MessageFlags.Ephemeral
        });
      }

      const galleryChannelId = guildSettings.galleryChannel;
      const galleryVideoChannelId = guildSettings.galleryVideoChannel;
      const uploadChannelId = guildSettings.galleryUploadChannel || guildSettings.galleryPanelChannel;

      const embed = new EmbedBuilder()
        .setColor(0x5865F2)
        .setTitle('Konfigurasi Saluran Galeri')
        .addFields(
          {
            name: 'Channel 1 (Upload Foto & Video)',
            value: uploadChannelId ? `<#${uploadChannelId}>\n_(1 Saluran input terpadu)_` : '_Belum diatur (`/gallery setchannel upload:#channel`)_',
            inline: false
          },
          {
            name: 'Channel 2 (Output Galeri Foto)',
            value: galleryChannelId ? `<#${galleryChannelId}>\n_(Terkurasi, khusus foto & reaksi)_` : '_Belum dikonfigurasi (`/gallery setchannel output:#channel`)_',
            inline: true
          },
          {
            name: 'Channel 3 (Output Galeri Video)',
            value: galleryVideoChannelId ? `<#${galleryVideoChannelId}>\n_(Terkurasi, khusus video & reaksi)_` : '_Belum dikonfigurasi (`/gallery setchannel video:#channel`)_',
            inline: true
          },
          {
            name: 'Sistem Pengiriman',
            value: '**Instan & Cepat (Direct Post)**',
            inline: true
          },
          {
            name: 'Batas Kuota',
            value: '**Tanpa Batas (Unlimited)**',
            inline: true
          }
        )
        .setFooter({ text: `${interaction.guild.name} • Gallery Management` })
        .setTimestamp();

      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    // ==========================================
    // 5. SUBCOMMAND: DELETE (Admin Only)
    // ==========================================
    if (sub === 'delete') {
      const isAuthorized = await isOwnerOrMod(interaction, client);
      if (!isAuthorized && !interaction.member.permissions.has(PermissionFlagsBits.ManageGuild)) {
        return interaction.reply({
          content: '❌ Perintah ini hanya dapat dijalankan oleh **Administrator** atau **Moderator**.',
          flags: MessageFlags.Ephemeral
        });
      }

      const messageId = interaction.options.getString('message_id').trim();
      const alasan = interaction.options.getString('alasan') || 'Dihapus oleh Moderator';

      const galleryChannelId = guildSettings.galleryChannel;
      const galleryVideoChannelId = guildSettings.galleryVideoChannel;

      await interaction.deferReply({ flags: MessageFlags.Ephemeral });

      try {
        let foundMsg = null;
        let foundChannel = null;

        const channelsToCheck = [galleryChannelId, galleryVideoChannelId, interaction.channelId].filter(Boolean);
        for (const chId of channelsToCheck) {
          const ch = interaction.guild.channels.cache.get(chId) || await interaction.guild.channels.fetch(chId).catch(() => null);
          if (ch) {
            const msg = await ch.messages.fetch(messageId).catch(() => null);
            if (msg) {
              foundMsg = msg;
              foundChannel = ch;
              break;
            }
          }
        }

        if (!foundMsg) {
          return interaction.editReply({
            content: `❌ Pesan dengan ID \`${messageId}\` tidak ditemukan di saluran galeri foto maupun video.`
          });
        }

        await foundMsg.delete();

        // Hapus dari data gallery jika tercatat
        const galleryData = storage.read('gallery') || {};
        if (galleryData[guildId]?.submissions) {
          const idx = galleryData[guildId].submissions.findIndex(s => s.messageId === messageId);
          if (idx !== -1) {
            galleryData[guildId].submissions.splice(idx, 1);
            storage.write('gallery', galleryData);
          }
        }

        await sendModLog(interaction.guild, client, {
          action: 'GALLERY_DELETE',
          moderator: interaction.user,
          reason: alasan,
          details: `Kiriman galeri di <#${foundChannel.id}> dengan ID Pesan \`${messageId}\` telah dihapus.`
        });

        return interaction.editReply({
          content: `✅ Postingan galeri dengan ID \`${messageId}\` di <#${foundChannel.id}> berhasil dihapus.`
        });
      } catch (err) {
        return interaction.editReply({
          content: `❌ Gagal menghapus postingan: ${err.message}`
        });
      }
    }
  }
};
