const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');
const fs = require('fs');

// Daftarkan font sistem (Windows & Linux) agar teks standar maupun simbol Unicode ter-render rapi
if (typeof GlobalFonts !== 'undefined' && GlobalFonts.registerFromPath) {
  const fontCandidates = [
    'C:\\Windows\\Fonts\\segoeui.ttf',
    'C:\\Windows\\Fonts\\segoeuib.ttf',
    'C:\\Windows\\Fonts\\seguisym.ttf',
    'C:\\Windows\\Fonts\\seguiemj.ttf',
    'C:\\Windows\\Fonts\\seguihis.ttf',
    'C:\\Windows\\Fonts\\cambria.ttc',
    'C:\\Windows\\Fonts\\arial.ttf',
    'C:\\Windows\\Fonts\\arialbd.ttf',
    'C:\\Windows\\Fonts\\msyh.ttc',
    'C:\\Windows\\Fonts\\malgun.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
    '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf'
  ];

  for (const fp of fontCandidates) {
    if (fs.existsSync(fp)) {
      try {
        GlobalFonts.registerFromPath(fp);
      } catch (_) {}
    }
  }
}

const FONT_FAMILY = '"Segoe UI", "Segoe UI Symbol", "Segoe UI Emoji", "Segoe UI Historic", "Cambria Math", "DejaVu Sans", "Liberation Sans", "Arial", "Microsoft YaHei", "Malgun Gothic", sans-serif';

// Ukuran Canvas maksimal standar Full HD 16:9 agar tampil penuh dan tajam di preview Discord
const CANVAS_WIDTH = 1920;
const CANVAS_HEIGHT = 1080;

/**
 * Normalisasi nama agar karakter dekoratif Unicode tidak menjadi kotak tofu.
 */
function normalizeDisplayName(name, fallback = 'Member', maxLen = 32) {
  if (!name || typeof name !== 'string') return fallback;
  let cleaned = name
    .normalize('NFKD')
    .replace(/[\uD83C][\uDDE6-\uDDFF][\uD83C][\uDDE6-\uDDFF]/g, '')
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, '')
    .trim();

  if (!cleaned) return fallback;
  const chars = Array.from(cleaned);
  return chars.length > maxLen ? `${chars.slice(0, maxLen - 1).join('')}...` : cleaned;
}

/**
 * Potong satu baris teks agar muat di maxWidth piksel.
 */
function truncateText(ctx, text, maxWidth) {
  if (!text) return '';
  if (ctx.measureText(text).width <= maxWidth) return text;
  const chars = Array.from(text);
  while (chars.length > 0 && ctx.measureText(`${chars.join('')}...`).width > maxWidth) {
    chars.pop();
  }
  return chars.length > 0 ? `${chars.join('')}...` : '...';
}

/**
 * Bungkus teks menjadi beberapa baris sesuai maxWidth dan maxLines.
 */
function wrapText(ctx, text, maxWidth, maxLines = 2) {
  if (!text) return [];
  const words = text.trim().split(/\s+/);
  const lines = [];
  let current = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        current = word;
      } else {
        lines.push(truncateText(ctx, word, maxWidth));
        current = '';
      }
      if (lines.length >= maxLines) {
        break;
      }
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }

  if (lines.length > 0) {
    const lastIdx = lines.length - 1;
    lines[lastIdx] = truncateText(ctx, lines[lastIdx], maxWidth);
  }

  return lines;
}

/**
 * Unduh buffer gambar secara aman dengan timeout ketat.
 */
async function fetchImageBuffer(url, timeoutMs = 4000) {
  if (!url || typeof url !== 'string' || !/^https?:\/\//i.test(url)) return null;
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'QumpruyDiscordBot/1.0',
        'Accept': 'image/png,image/webp,image/jpeg,image/*;q=0.9'
      },
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!res.ok) return null;
    const arr = await res.arrayBuffer();
    return Buffer.from(arr);
  } catch (_) {
    return null;
  }
}

/**
 * Format timestamp UTC ke string WIB (UTC+7).
 */
function formatWIBDateTime(ts = Date.now()) {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const wib = new Date(ts + 7 * 60 * 60 * 1000);
  const day = String(wib.getUTCDate()).padStart(2, '0');
  const month = months[wib.getUTCMonth()];
  const year = wib.getUTCFullYear();
  const hour = String(wib.getUTCHours()).padStart(2, '0');
  const min = String(wib.getUTCMinutes()).padStart(2, '0');
  return `${day} ${month} ${year}, ${hour}:${min} WIB`;
}

/**
 * Gambar avatar lingkaran dengan border ring dan fallback inisial jika gambar gagal dimuat.
 */
async function drawCircleAvatar(ctx, { cx, cy, radius, imageBuffer, fallbackName, ringColor, ringWidth = 4 }) {
  ctx.save();

  // Lingkaran dasar
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.closePath();
  ctx.fillStyle = '#1E293B';
  ctx.fill();

  let drewImage = false;
  if (imageBuffer) {
    try {
      const img = await loadImage(imageBuffer);
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(img, cx - radius, cy - radius, radius * 2, radius * 2);
      ctx.restore();
      drewImage = true;
    } catch (_) {
      drewImage = false;
    }
  }

  if (!drewImage) {
    const initial = normalizeDisplayName(fallbackName, 'M', 2).charAt(0).toUpperCase() || 'M';
    ctx.fillStyle = '#E2E8F0';
    ctx.font = `700 ${Math.round(radius * 0.85)}px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(initial, cx, cy + 2);
    ctx.textBaseline = 'alphabetic';
  }

  // Ring luar
  ctx.beginPath();
  ctx.arc(cx, cy, radius + ringWidth / 2, 0, Math.PI * 2);
  ctx.strokeStyle = ringColor;
  ctx.lineWidth = ringWidth;
  ctx.stroke();

  ctx.restore();
}

/**
 * Render gambar Canvas pengumuman hasil giveaway (1920 x 1080 px).
 *
 * @param {Object} options
 * @param {string} options.giveawayId
 * @param {string} options.guildName
 * @param {string|null} [options.guildIconUrl]
 * @param {string} options.prize
 * @param {string} options.hostName
 * @param {number} options.participantCount
 * @param {number} [options.endedAt]
 * @param {boolean} [options.isReroll]
 * @param {Array<{ id: string, displayName: string, username: string, avatarUrl: string|null }>} options.winners
 * @returns {Promise<Buffer>}
 */
async function generateGiveawayResultCanvas({
  giveawayId,
  guildName,
  guildIconUrl = null,
  prize,
  hostName,
  participantCount = 0,
  endedAt = Date.now(),
  isReroll = false,
  winners = []
}) {
  const width = CANVAS_WIDTH;
  const height = CANVAS_HEIGHT;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  const accentColor = isReroll ? '#38BDF8' : '#F59E0B';
  const accentSoft = isReroll ? 'rgba(56, 189, 248, 0.16)' : 'rgba(245, 158, 11, 0.16)';
  const accentBorder = isReroll ? 'rgba(56, 189, 248, 0.48)' : 'rgba(245, 158, 11, 0.48)';
  const accentGlow = isReroll ? 'rgba(56, 189, 248, 0.20)' : 'rgba(245, 158, 11, 0.20)';

  // 1. Background dasar gelap minimalis
  const bgGrad = ctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, '#070A10');
  bgGrad.addColorStop(0.5, '#0B101B');
  bgGrad.addColorStop(1, '#06080E');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle architectural grid
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.024)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= width; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = 0; y <= height; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // Ambient glow lembut di bagian atas-tengah
  const topGlow = ctx.createRadialGradient(width / 2, 160, 40, width / 2, 240, 820);
  topGlow.addColorStop(0, accentGlow);
  topGlow.addColorStop(0.65, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = topGlow;
  ctx.fillRect(0, 0, width, height);

  // 2. Main container card
  const frameX = 48;
  const frameY = 48;
  const frameW = width - frameX * 2;
  const frameH = height - frameY * 2;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(frameX, frameY, frameW, frameH, 28);
  const cardGrad = ctx.createLinearGradient(frameX, frameY, frameX, frameY + frameH);
  cardGrad.addColorStop(0, 'rgba(18, 24, 38, 0.92)');
  cardGrad.addColorStop(1, 'rgba(10, 14, 23, 0.96)');
  ctx.fillStyle = cardGrad;
  ctx.fill();

  const borderGrad = ctx.createLinearGradient(frameX, frameY, frameX + frameW, frameY);
  borderGrad.addColorStop(0, 'rgba(255, 255, 255, 0.12)');
  borderGrad.addColorStop(0.5, accentBorder);
  borderGrad.addColorStop(1, 'rgba(255, 255, 255, 0.12)');
  ctx.strokeStyle = borderGrad;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  // Download semua avatar pemenang + ikon server secara paralel
  const [guildIconBuf, ...winnerAvatarBufs] = await Promise.all([
    fetchImageBuffer(guildIconUrl),
    ...winners.map(w => fetchImageBuffer(w.avatarUrl))
  ]);

  // 3. Header Bar
  const innerX = frameX + 56;
  const innerRight = frameX + frameW - 56;
  const headerCenterY = frameY + 64;

  let headerTextStartX = innerX;
  if (guildIconBuf) {
    await drawCircleAvatar(ctx, {
      cx: innerX + 26,
      cy: headerCenterY,
      radius: 26,
      imageBuffer: guildIconBuf,
      fallbackName: guildName,
      ringColor: 'rgba(255, 255, 255, 0.25)',
      ringWidth: 2
    });
    headerTextStartX = innerX + 70;
  } else {
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.roundRect(innerX, headerCenterY - 18, 6, 36, 3);
    ctx.fill();
    headerTextStartX = innerX + 22;
  }

  ctx.save();
  ctx.font = `700 24px ${FONT_FAMILY}`;
  ctx.fillStyle = accentColor;
  ctx.textAlign = 'left';
  const headerTag = isReroll ? 'UNDIAN ULANG GIVEAWAY' : 'HASIL GIVEAWAY';
  const cleanGuildName = normalizeDisplayName(guildName, 'SERVER', 36).toUpperCase();
  ctx.fillText(`${headerTag}  •  ${cleanGuildName}`, headerTextStartX, headerCenterY + 8);

  // Kanan header: Tanggal & ID
  const dateText = formatWIBDateTime(endedAt);
  ctx.font = `600 22px ${FONT_FAMILY}`;
  ctx.fillStyle = '#94A3B8';
  ctx.textAlign = 'right';
  ctx.fillText(`ID: ${giveawayId}  •  ${dateText}`, innerRight, headerCenterY + 8);
  ctx.restore();

  // Garis pemisah header
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(innerX, frameY + 116);
  ctx.lineTo(innerRight, frameY + 116);
  ctx.stroke();

  const cleanPrize = normalizeDisplayName(prize, 'Hadiah Giveaway', 140);
  const cleanHost = normalizeDisplayName(hostName, 'Admin', 32);

  // 4. Body Layout (Adaptif: 1 pemenang vs Multi-pemenang)
  if (winners.length === 1) {
    const winner = winners[0];
    const winnerBuf = winnerAvatarBufs[0];

    // Bagian Hadiah (Top Area)
    const prizeBoxX = innerX;
    const prizeBoxY = frameY + 148;
    const prizeBoxW = innerRight - innerX;
    const prizeBoxH = 166;

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(prizeBoxX, prizeBoxY, prizeBoxW, prizeBoxH, 20);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.font = `700 20px ${FONT_FAMILY}`;
    ctx.fillStyle = accentColor;
    ctx.textAlign = 'left';
    ctx.fillText('HADIAH', prizeBoxX + 36, prizeBoxY + 46);

    ctx.font = `700 44px ${FONT_FAMILY}`;
    ctx.fillStyle = '#F8FAFC';
    const prizeLines = wrapText(ctx, cleanPrize, prizeBoxW - 72, 2);
    let py = prizeBoxY + 102;
    for (const line of prizeLines) {
      ctx.fillText(line, prizeBoxX + 36, py);
      py += 50;
    }
    ctx.restore();

    // Kartu Spotlight Pemenang (Center Area)
    const spotX = innerX;
    const spotY = frameY + 344;
    const spotW = innerRight - innerX;
    const spotH = 492;

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(spotX, spotY, spotW, spotH, 24);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
    ctx.fill();
    ctx.strokeStyle = accentBorder;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();

    // Avatar Pemenang Besar
    const avatarCx = spotX + 230;
    const avatarCy = spotY + spotH / 2;
    await drawCircleAvatar(ctx, {
      cx: avatarCx,
      cy: avatarCy,
      radius: 142,
      imageBuffer: winnerBuf,
      fallbackName: winner.displayName || winner.username,
      ringColor: accentColor,
      ringWidth: 6
    });

    // Info Pemenang
    const infoX = spotX + 435;
    const infoMaxW = spotW - 485;

    ctx.save();
    // Badge PEMENANG
    const badgeW = isReroll ? 255 : 220;
    const badgeH = 42;
    const badgeY = spotY + 94;
    ctx.beginPath();
    ctx.roundRect(infoX, badgeY, badgeW, badgeH, 21);
    ctx.fillStyle = accentSoft;
    ctx.fill();
    ctx.strokeStyle = accentBorder;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.font = `700 20px ${FONT_FAMILY}`;
    ctx.fillStyle = accentColor;
    ctx.textAlign = 'center';
    ctx.fillText(isReroll ? 'PEMENANG REROLL' : 'PEMENANG', infoX + badgeW / 2, badgeY + 28);

    // Display Name
    ctx.textAlign = 'left';
    const winnerDisplay = normalizeDisplayName(winner.displayName || winner.username, 'Pemenang', 40);
    ctx.font = `700 62px ${FONT_FAMILY}`;
    ctx.fillStyle = '#FFFFFF';
    const nameLines = wrapText(ctx, winnerDisplay, infoMaxW, 2);
    if (nameLines.length > 1) {
      ctx.font = `700 50px ${FONT_FAMILY}`;
    }
    let nameY = badgeY + 114;
    for (const nLine of nameLines) {
      ctx.fillText(nLine, infoX, nameY);
      nameY += 60;
    }

    // Username
    const cleanUsername = normalizeDisplayName(winner.username, 'user', 32);
    ctx.font = `500 32px ${FONT_FAMILY}`;
    ctx.fillStyle = '#94A3B8';
    ctx.fillText(`@${cleanUsername}`, infoX, nameY + 4);

    // Garis pemisah tipis + Catatan klaim
    const noteY = spotY + spotH - 96;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(infoX, noteY - 34);
    ctx.lineTo(spotX + spotW - 48, noteY - 34);
    ctx.stroke();

    ctx.font = `500 24px ${FONT_FAMILY}`;
    ctx.fillStyle = '#CBD5E1';
    ctx.fillText(
      truncateText(ctx, `Hubungi penyelenggara (${cleanHost}) untuk konfirmasi klaim hadiah.`, infoMaxW),
      infoX,
      noteY + 6
    );
    ctx.restore();
  } else {
    // Multi-Winner Layout (2 - 10 pemenang)
    const prizeBarX = innerX;
    const prizeBarY = frameY + 142;
    const prizeBarW = innerRight - innerX;
    const prizeBarH = 112;

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(prizeBarX, prizeBarY, prizeBarW, prizeBarH, 18);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.font = `700 18px ${FONT_FAMILY}`;
    ctx.fillStyle = accentColor;
    ctx.textAlign = 'left';
    ctx.fillText(`HADIAH  •  ${winners.length} PEMENANG TERPILIH`, prizeBarX + 30, prizeBarY + 38);

    ctx.font = `700 36px ${FONT_FAMILY}`;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(truncateText(ctx, cleanPrize, prizeBarW - 60), prizeBarX + 30, prizeBarY + 86);
    ctx.restore();

    // Grid Pemenang
    const gridX = innerX;
    const gridY = frameY + 278;
    const gridW = innerRight - innerX;
    const gridH = 566;

    const count = winners.length;
    const cols = 2;
    const rows = Math.ceil(count / cols);
    const gapX = 28;
    const gapY = rows >= 5 ? 16 : rows === 4 ? 20 : 24;
    const cardW = (gridW - gapX * (cols - 1)) / cols;
    const cardH = (gridH - gapY * (rows - 1)) / rows;

    const avatarRadius = rows === 1 ? 105 : rows === 2 ? 72 : rows === 3 ? 52 : rows === 4 ? 40 : 34;
    const nameFontSize = rows === 1 ? 46 : rows === 2 ? 38 : rows === 3 ? 32 : rows === 4 ? 28 : 26;
    const userFontSize = rows === 1 ? 26 : rows === 2 ? 23 : rows === 3 ? 20 : 18;

    for (let idx = 0; idx < count; idx++) {
      const winner = winners[idx];
      const col = idx % cols;
      const row = Math.floor(idx / cols);

      // Jika jumlah ganjil dan ini item terakhir di baris terakhir, posisikan tetap rapi atau centered jika 1 baris?
      // Untuk 3,5,7,9 item di grid 2 kolom, centering item terakhir terlihat sangat seimbang.
      const isLastSingleItem = count % 2 === 1 && idx === count - 1;
      const itemX = isLastSingleItem
        ? gridX + (gridW - cardW) / 2
        : gridX + col * (cardW + gapX);
      const itemY = gridY + row * (cardH + gapY);

      ctx.save();
      ctx.beginPath();
      ctx.roundRect(itemX, itemY, cardW, cardH, rows >= 4 ? 16 : 22);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
      ctx.fill();
      ctx.strokeStyle = accentBorder;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();

      const padLeft = rows >= 4 ? 24 : 32;
      const avCx = itemX + padLeft + avatarRadius;
      const avCy = itemY + cardH / 2;

      await drawCircleAvatar(ctx, {
        cx: avCx,
        cy: avCy,
        radius: avatarRadius,
        imageBuffer: winnerAvatarBufs[idx],
        fallbackName: winner.displayName || winner.username,
        ringColor: accentColor,
        ringWidth: rows >= 4 ? 3 : 4
      });

      const textX = avCx + avatarRadius + (rows >= 4 ? 22 : 28);
      const textMaxW = itemX + cardW - textX - 78;

      ctx.save();
      ctx.textAlign = 'left';
      const wName = normalizeDisplayName(winner.displayName || winner.username, 'Pemenang', 30);
      const wUser = normalizeDisplayName(winner.username, 'user', 26);

      if (rows === 1) {
        ctx.font = `700 20px ${FONT_FAMILY}`;
        ctx.fillStyle = accentColor;
        ctx.fillText(`PEMENANG #${idx + 1}`, textX, avCy - 46);

        ctx.font = `700 ${nameFontSize}px ${FONT_FAMILY}`;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(truncateText(ctx, wName, textMaxW + 40), textX, avCy + 8);

        ctx.font = `500 ${userFontSize}px ${FONT_FAMILY}`;
        ctx.fillStyle = '#94A3B8';
        ctx.fillText(`@${wUser}`, textX, avCy + 48);
      } else {
        const nameBaseline = avCy - (userFontSize * 0.28);
        const userBaseline = avCy + (nameFontSize * 0.65);

        ctx.font = `700 ${nameFontSize}px ${FONT_FAMILY}`;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(truncateText(ctx, wName, textMaxW), textX, nameBaseline);

        ctx.font = `500 ${userFontSize}px ${FONT_FAMILY}`;
        ctx.fillStyle = '#94A3B8';
        ctx.fillText(truncateText(ctx, `@${wUser}`, textMaxW), textX, userBaseline);

        // Nomor urut di kanan kartu
        ctx.textAlign = 'right';
        ctx.font = `700 ${rows >= 4 ? 22 : 26}px ${FONT_FAMILY}`;
        ctx.fillStyle = accentColor;
        ctx.fillText(`#${idx + 1}`, itemX + cardW - 26, avCy + 8);
      }
      ctx.restore();
    }
  }

  // 5. Footer Bar
  const footerLineY = frameY + frameH - 104;
  const footerTextY = frameY + frameH - 46;

  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(innerX, footerLineY);
  ctx.lineTo(innerRight, footerLineY);
  ctx.stroke();

  ctx.font = `600 22px ${FONT_FAMILY}`;
  ctx.fillStyle = '#94A3B8';
  ctx.textAlign = 'left';
  ctx.fillText(
    `TOTAL PESERTA: ${participantCount.toLocaleString('id-ID')} MEMBER   •   PENYELENGGARA: ${cleanHost}`,
    innerX,
    footerTextY
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = '#64748B';
  ctx.fillText('SISTEM UNDIAN TERVERIFIKASI', innerRight, footerTextY);
  ctx.restore();

  return canvas.toBuffer('image/png');
}

module.exports = {
  CANVAS_WIDTH,
  CANVAS_HEIGHT,
  normalizeDisplayName,
  generateGiveawayResultCanvas
};
