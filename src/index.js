require('dotenv').config();

// Auto-clean common env vars from accidental surrounding quotes and whitespace
['DISCORD_TOKEN', 'CLIENT_ID', 'PREFIX', 'DEFAULT_VOLUME'].forEach((key) => {
  if (process.env[key]) {
    process.env[key] = process.env[key].trim().replace(/^["']|["']$/g, '').trim();
  }
});

const dns = require('dns');
if (dns.setDefaultResultOrder) {
  dns.setDefaultResultOrder('ipv4first');
}
const fs = require('fs');
const path = require('path');
const { isNetscapeCookiesFile } = require('./utils/cookies');

// Set YTDLP_DIR to point to committed standalone binaries inside bin/
process.env.YTDLP_DIR = path.join(process.cwd(), 'bin');

// Anti-crash handlers
process.on('unhandledRejection', (reason, promise) => {
  const msg = reason?.message || String(reason || '');
  if (msg.includes('Cannot perform IP discovery - socket closed')) {
    console.warn('⚠️ [Voice] Transient UDP socket closed during IP discovery (auto-reconnecting).');
    return;
  }
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception:', err);
});


// Automatically find yt-dlp and ffmpeg in WinGet Packages and add them to PATH
const wingetPackagesPath = 'C:\\Users\\ASUS\\AppData\\Local\\Microsoft\\WinGet\\Packages';
if (fs.existsSync(wingetPackagesPath)) {
  try {
    const dirs = fs.readdirSync(wingetPackagesPath);
    const addedPaths = [];

    // Find yt-dlp dir
    const ytdlpDir = dirs.find(d => d.includes('yt-dlp.yt-dlp'));
    if (ytdlpDir) {
      addedPaths.push(path.join(wingetPackagesPath, ytdlpDir));
    }

    // Find ffmpeg dir
    const ffmpegPkgDir = dirs.find(d => d.includes('yt-dlp.FFmpeg'));
    if (ffmpegPkgDir) {
      const ffmpegSubDirs = fs.readdirSync(path.join(wingetPackagesPath, ffmpegPkgDir));
      if (ffmpegSubDirs.length > 0) {
        addedPaths.push(path.join(wingetPackagesPath, ffmpegPkgDir, ffmpegSubDirs[0], 'bin'));
      }
    }

    // Find Deno dir (required JS runtime for yt-dlp YouTube signature decryption)
    const denoDir = dirs.find(d => d.includes('DenoLand.Deno'));
    if (denoDir) {
      addedPaths.push(path.join(wingetPackagesPath, denoDir));
    }

    if (addedPaths.length > 0) {
      process.env.PATH = `${addedPaths.join(';')};${process.env.PATH}`;
      console.log('✅ Auto-configured PATH with binaries:', addedPaths);
    }
  } catch (err) {
    console.error('⚠️ Failed to auto-configure PATH:', err);
  }
}


const { Client, GatewayIntentBits, Collection, PermissionFlagsBits, AuditLogEvent, EmbedBuilder } = require('discord.js');
const storage = require('./utils/storage');
const circuitBreaker = require('./utils/circuitBreaker');
const proxyRotator = require('./utils/proxyRotator');
const { DisTube } = require('distube');
const { SpotifyPlugin } = require('@distube/spotify');
const { SoundCloudPlugin } = require('@distube/soundcloud');
const { YtDlpPlugin } = require('@distube/yt-dlp');
const { YouTubePlugin } = require('@distube/youtube');

const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const http = require('http');

// Stream concurrency limiter — max 1 concurrent yt-dlp stream to reduce YouTube detection
let activeStreams = 0;
const MAX_CONCURRENT_STREAMS = 1;
const streamQueue = [];

// Inisialisasi proxy rotator dari environment variables
proxyRotator.init();

let proxyServerPort = 0;

function startProxyServer() {
  const server = http.createServer(async (req, res) => {
    const parsedUrl = new URL(req.url, `http://${req.headers.host}`);
    if (parsedUrl.pathname === '/stream') {
      const videoUrl = parsedUrl.searchParams.get('url');
      if (!videoUrl) {
        res.writeHead(400);
        return res.end('Missing url parameter');
      }

      const songTitle = parsedUrl.searchParams.get('title') || '';
      const preferredProxy = parsedUrl.searchParams.get('proxy') || '';
      const isYouTube = /(?:youtube\.com|youtu\.be)/i.test(videoUrl);

      console.log(`🔌 [Proxy Server] Streaming: "${videoUrl}" ${songTitle ? `("${songTitle}")` : ''}`);

      let headersSent = false;
      let activeProcess = null;
      let isClientClosed = false;

      req.on('close', () => {
        isClientClosed = true;
        console.log(`🔌 [Proxy Server] Connection closed for: "${videoUrl}"`);
        if (activeProcess && !activeProcess.killed) {
          activeProcess.kill('SIGKILL');
        }
      });

      const ytdlpPath = process.platform === 'win32'
        ? path.join(process.cwd(), 'bin', 'yt-dlp.exe')
        : 'yt-dlp';

      const cookiesTxtPath = path.join(process.cwd(), 'cookies.txt');
      const cookiesExist = isNetscapeCookiesFile(cookiesTxtPath);
      const cookiesEnabled = cookiesExist && (process.env.USE_YOUTUBE_COOKIES !== 'false');
      const cookiesArg = cookiesEnabled ? cookiesTxtPath.replace(/\\/g, '/') : null;

      // Buat daftar strategi percobaan streaming
      const attempts = [];

      if (isYouTube) {
        // Attempt 0: Preferred proxy yang terbukti sukses saat resolve (jika ada) + cookies
        if (preferredProxy) {
          attempts.push({
            label: 'Preferred proxy from resolve + cookies',
            proxy: preferredProxy,
            cookies: cookiesArg,
            extractorArgs: 'youtube:player_client=android;youtube:player_skip=webpage,configs;youtubetab:skip=authcheck',
            noPluginDirs: false,
            targetUrl: videoUrl,
          });
        }

        // Attempt 1: Proxy dari rotator + cookies + Android client
        attempts.push({
          label: 'Rotated proxy + cookies + Android client',
          proxy: proxyRotator.getProxy() || preferredProxy || null,
          cookies: cookiesArg,
          extractorArgs: 'youtube:player_client=android;youtube:player_skip=webpage,configs;youtubetab:skip=authcheck',
          noPluginDirs: false,
          targetUrl: videoUrl,
        });

        // Attempt 2: Rotated proxy TANPA cookies (antisipasi jika cookie terblokir)
        attempts.push({
          label: 'Rotated proxy without cookies + Android client',
          proxy: proxyRotator.getProxy(),
          cookies: null,
          extractorArgs: 'youtube:player_client=android;youtube:player_skip=webpage,configs;youtubetab:skip=authcheck',
          noPluginDirs: false,
          targetUrl: videoUrl,
        });

        // Attempt 3: Rotated proxy + iOS client
        attempts.push({
          label: 'Rotated proxy + iOS client',
          proxy: proxyRotator.getProxy(),
          cookies: null,
          extractorArgs: 'youtube:player_client=ios;youtube:player_skip=webpage,configs;youtubetab:skip=authcheck',
          noPluginDirs: false,
          targetUrl: videoUrl,
        });

        // Attempt 4: Ultimate Fallback - Stream dari SoundCloud jika YouTube memblokir semua proxy
        if (songTitle) {
          const cleanScQuery = songTitle
            .replace(/\(Official.*?\)/gi, '')
            .replace(/\[Official.*?\]/gi, '')
            .replace(/Official\s+Audio/gi, '')
            .replace(/Official\s+Music\s+Video/gi, '')
            .replace(/Official\s+Video/gi, '')
            .replace(/Music\s+Video/gi, '')
            .replace(/\(Audio\)/gi, '')
            .replace(/\[Audio\]/gi, '')
            .replace(/\(Lyric.*?\)/gi, '')
            .replace(/\[Lyric.*?\]/gi, '')
            .replace(/[^\p{L}\p{N}\s]/gu, ' ')
            .replace(/\s+/g, ' ')
            .trim();

          const scQuery = cleanScQuery || songTitle;
          attempts.push({
            label: `SoundCloud fallback stream: "scsearch1:${scQuery}"`,
            proxy: null, // SoundCloud tidak butuh proxy
            cookies: null,
            extractorArgs: null,
            noPluginDirs: true,
            targetUrl: `scsearch1:${scQuery}`,
          });
        }
      } else {
        // Non-YouTube (SoundCloud / Direct Link)
        attempts.push({
          label: 'Direct non-YouTube stream',
          proxy: null,
          cookies: null,
          extractorArgs: null,
          noPluginDirs: true,
          targetUrl: videoUrl,
        });
      }

      // Eksekusi percobaan satu per satu hingga berhasil mengeluarkan audio data
      for (let i = 0; i < attempts.length; i++) {
        if (isClientClosed) break;

        const attempt = attempts[i];
        console.log(`⚡ [Proxy Server] Mencoba stream [${i + 1}/${attempts.length}]: ${attempt.label}${attempt.proxy ? ` (Proxy: ${proxyRotator._maskProxy(attempt.proxy)})` : ''}`);

        const flags = {
          format: "bestaudio/best",
          userAgent: USER_AGENT,
          retries: 2,
          fragmentRetries: 2,
          socketTimeout: 10,
          output: '-'
        };

        if (attempt.proxy) {
          flags.proxy = attempt.proxy;
        }
        if (attempt.cookies) {
          flags.cookies = attempt.cookies;
        }
        if (attempt.extractorArgs) {
          flags.extractorArgs = attempt.extractorArgs;
          flags.jsRuntimes = 'node';
        }
        if (attempt.noPluginDirs) {
          flags.noPluginDirs = true;
        }

        const args = formatFlags(flags);
        args.push(attempt.targetUrl);

        const success = await new Promise((resolveAttempt) => {
          let hasReceivedData = false;
          let errBuffer = '';

          const proc = spawn(ytdlpPath, args);
          activeProcess = proc;

          proc.stdout.once('data', (chunk) => {
            if (isClientClosed) {
              proc.kill('SIGKILL');
              return resolveAttempt(false);
            }

            hasReceivedData = true;
            headersSent = true;
            if (attempt.proxy) proxyRotator.recordSuccess(attempt.proxy);
            console.log(`✅ [Proxy Server] Audio stream dimulai dengan sukses (${attempt.label})!`);

            res.writeHead(200, {
              'Content-Type': 'audio/webm',
              'Transfer-Encoding': 'chunked'
            });

            res.write(chunk);
            proc.stdout.pipe(res);
          });

          proc.stderr.on('data', (data) => {
            const msg = data.toString();
            errBuffer += msg;
            if (msg.includes('ERROR:')) {
              console.warn(`⚠️ [Proxy Server Attempt ${i + 1}] yt-dlp error: ${msg.trim().split('\n')[0]}`);
            }
          });

          proc.on('error', (err) => {
            console.error(`❌ [Proxy Server Attempt ${i + 1}] spawn error:`, err.message);
            resolveAttempt(false);
          });

          proc.on('close', (code) => {
            if (hasReceivedData) {
              // Stream sudah jalan dan selesai secara normal
              if (!res.writableEnded) res.end();
              resolveAttempt(true);
            } else {
              // Gagal sebelum mengirim data apapun
              if (attempt.proxy) {
                proxyRotator.recordFailure(attempt.proxy, errBuffer);
              }
              console.warn(`⚠️ [Proxy Server Attempt ${i + 1}] Exit code ${code} tanpa output audio.`);
              resolveAttempt(false);
            }
          });
        });

        if (success || headersSent) {
          return;
        }
      }

      // Jika semua percobaan gagal dan belum ada data terkirim
      if (!headersSent && !isClientClosed) {
        console.error(`❌ [Proxy Server] Semua ${attempts.length} percobaan stream gagal untuk: "${videoUrl}"`);
        res.writeHead(500);
        res.end('All streaming attempts failed');
      }
    } else {
      res.writeHead(404);
      res.end('Not found');
    }
  });

  server.listen(0, '127.0.0.1', () => {
    proxyServerPort = server.address().port;
    console.log(`🔌 [Proxy Server] Local stream proxy running on http://127.0.0.1:${proxyServerPort}`);
  });
}

startProxyServer();


const { Agent: UndiciAgent } = require('undici');

// Custom undici Agent untuk Discord REST
// Menghindari socket reuse yang sudah di-close oleh Cloudflare/Discord edge (penyebab utama "This operation was aborted")
const restAgent = new UndiciAgent({
  keepAliveTimeout: 10_000,
  keepAliveMaxTimeout: 15_000,
  pipelining: 0
});

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,   // Required for guildMemberAdd event (welcome feature)
    GatewayIntentBits.GuildPresences, // Required for online status in /userinfo
    GatewayIntentBits.GuildInvites,   // Required for invite tracking (inviteCreate, inviteDelete, guildMemberAdd tracking)
  ],
  rest: {
    agent: restAgent,
    timeout: 60_000, // 60s timeout to prevent AbortError on image uploads
    retries: 5,      // Tingkatkan retry internal REST discord.js ke 5 kali
  },
});

// Set higher listener limit to avoid WebSocketShard leak warning on voice reconnection
client.setMaxListeners(100);

client.commands = new Collection();
client.welcomeSettings = new Map(); // Per-guild welcome channel config: { channelId, enabled }
client.morningSettings = new Map(); // Per-guild morning reminder config: { channelId, enabled, hour, minute }
client.nightSettings = new Map();   // Per-guild night reminder config: { channelId, enabled, hour, minute }
client.afkUsers = new Map();        // Per-guild AFK user tracking: key=guildId_userId, value={ reason, timestamp, displayName }

const { setupCookies, getCookiesHealth } = require('./utils/cookies');
const loadedCookies = setupCookies();

// ============================================================
// Metadata Cache — hindari spawn yt-dlp berulang untuk URL sama
// TTL 30 menit agar mengurangi request ke YouTube secara signifikan
// ============================================================
const METADATA_CACHE_TTL = 30 * 60 * 1000; // 30 menit
const METADATA_CACHE_MAX_SIZE = 200;        // Maks 200 entri
const metadataCache = new Map();

// Cache menyimpan RAW JSON dari yt-dlp (bukan Song object),
// sehingga setiap request tetap membuat Song baru dengan options (member) yang benar.
function getCachedMetadata(url) {
  const entry = metadataCache.get(url);
  if (entry && Date.now() - entry.ts < METADATA_CACHE_TTL) {
    console.log(`📦 [Metadata Cache] HIT for: "${url}"`);
    // Pindahkan ke akhir Map agar LRU eviction benar (most recently used)
    metadataCache.delete(url);
    metadataCache.set(url, entry);
    return entry.data; // raw JSON info
  }
  // Hapus entri yang sudah expired
  if (entry) metadataCache.delete(url);
  return null;
}

function setCachedMetadata(url, data) {
  // Hapus dulu jika sudah ada agar posisi di Map ter-update (LRU)
  if (metadataCache.has(url)) metadataCache.delete(url);
  metadataCache.set(url, { data, ts: Date.now() });
  // Evict entri terlama (awal Map) jika melebihi batas
  if (metadataCache.size > METADATA_CACHE_MAX_SIZE) {
    const oldestKey = metadataCache.keys().next().value;
    metadataCache.delete(oldestKey);
  }
}

// Plugins - yt-dlp handles YouTube and 1000+ other sites
const ytPlugin = new YouTubePlugin({ cookies: loadedCookies });
const ytdlpPlugin = new YtDlpPlugin({ update: false });

const { Song, Playlist } = require('distube');
const { spawn } = require('child_process');

function formatFlags(flags) {
  const args = [];
  for (const [key, value] of Object.entries(flags)) {
    const flagName = '--' + key.replace(/([A-Z])/g, '-$1').toLowerCase();
    if (value === true) {
      args.push(flagName);
    } else if (value !== false && value !== null && value !== undefined) {
      args.push(flagName);
      args.push(String(value));
    }
  }
  return args;
}

function executeYtdlpRaw(url, flags, timeoutMs = 120000) {
  // Gunakan executable global 'yt-dlp' hasil pip3 di Linux (Railway),
  // sedangkan di Windows gunakan bin/yt-dlp.exe local.
  const ytdlpPath = process.platform === 'win32'
    ? path.join(process.cwd(), 'bin', 'yt-dlp.exe')
    : 'yt-dlp';

  const cmdArgs = [url].concat(formatFlags(flags)).filter(Boolean);

  return new Promise((resolve, reject) => {
    console.log(`⚡ [executeYtdlpRaw] Spawning: "${ytdlpPath}" ${cmdArgs.join(' ')}`);
    const proc = spawn(ytdlpPath, cmdArgs);

    let stdout = '';
    let stderr = '';

    const timeout = setTimeout(() => {
      console.warn(`⚠️ [executeYtdlpRaw] Process timed out after ${timeoutMs}ms. Killing process pid: ${proc.pid}`);
      proc.kill('SIGKILL');
      reject(new Error(`yt-dlp resolution timed out after ${timeoutMs / 1000} seconds.`));
    }, timeoutMs);

    proc.stdout.on('data', (chunk) => {
      stdout += chunk;
    });

    proc.stderr.on('data', (chunk) => {
      stderr += chunk;
    });

    proc.on('close', (code) => {
      clearTimeout(timeout);
      if (code === 0) {
        try {
          const firstBrace = stdout.indexOf('{');
          const firstBracket = stdout.indexOf('[');
          let startIndex = -1;
          if (firstBrace !== -1 && firstBracket !== -1) {
            startIndex = Math.min(firstBrace, firstBracket);
          } else {
            startIndex = firstBrace !== -1 ? firstBrace : firstBracket;
          }
          const cleanOutput = startIndex !== -1 ? stdout.slice(startIndex) : stdout;
          resolve(JSON.parse(cleanOutput));
        } catch (err) {
          reject(new Error(`JSON Parse Error: ${err.message}. Original Output: ${stdout}`));
        }
      } else {
        reject(new Error(stderr.trim() || stdout.trim() || `Process exited with code ${code}`));
      }
    });

    proc.on('error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });
  });
}

async function customYtdlpJson(url, flags, timeoutMs = 120000) {
  try {
    const res = await executeYtdlpRaw(url, flags, timeoutMs);
    if (res && typeof res === 'object') res._workingProxy = flags.proxy || null;
    return res;
  } catch (err) {
    const errText = err.message || '';
    const errLower = errText.toLowerCase();

    // Laporkan kegagalan proxy yang digunakan agar bisa di-rotasi/cooldown
    const usedProxy = flags.proxy;
    if (usedProxy) {
      proxyRotator.recordFailure(usedProxy, errText);
    }

    // Retry on rate limit (429) with a short delay + PROXY BARU
    if (errLower.includes('429') || errLower.includes('too many requests')) {
      console.warn('⚠️ [Rate Limit] YouTube 429 terdeteksi. Tunggu 3 detik lalu retry dengan proxy berbeda...');
      await new Promise(r => setTimeout(r, 3000));
      const retryFlags = { ...flags };
      const newProxy = proxyRotator.getProxy();
      if (newProxy) {
        retryFlags.proxy = newProxy;
        console.log(`🔄 [Rate Limit] Retry dengan proxy baru: "${proxyRotator._maskProxy(newProxy)}"`);
      }
      const res = await executeYtdlpRaw(url, retryFlags, timeoutMs);
      if (res && typeof res === 'object') res._workingProxy = retryFlags.proxy || null;
      return res;
    }

    // Tangani error jika terjadi ketidakcocokan versi plugin yt-dlp (bgutil-ytdlp-pot-provider mismatch)
    if (errLower.includes('plugin and script major versions are mismatched')) {
      console.warn('⚠️ [yt-dlp Plugin] Version mismatch terdeteksi pada plugin yt-dlp. Mencoba ulang dengan mode --no-plugin-dirs...');
      const noPluginFlags = { ...flags };
      delete noPluginFlags.jsRuntimes;
      noPluginFlags.noPluginDirs = true;
      try {
        const res = await executeYtdlpRaw(url, noPluginFlags, timeoutMs);
        if (res && typeof res === 'object') res._workingProxy = noPluginFlags.proxy || null;
        return res;
      } catch (npErr) {
        console.warn('⚠️ [yt-dlp Plugin] Retry tanpa plugin gagal, melanjutkan ke fallback:', npErr.message?.split('\n')?.[0]);
      }
    }

    // 1. INSTANT FALLBACK UNTUK PENCARIAN (ytsearch):
    // Jika query pencarian terkena blokir bot-check / 429 di YouTube, LANGSUNG alihkan ke SoundCloud dalam 1-2 detik!
    // Jangan buang waktu 30 detik mencoba 8 client YouTube yang sama-sama terblokir di IP datacenter.
    if (url.startsWith('ytsearch') || url.startsWith('ytsearch1:')) {
      const rawQuery = url.replace(/^ytsearch[0-9]*:/, '').trim();

      // Bersihkan kata-kata seperti "Official Audio", "Official Music Video", "(Official ...)" agar SoundCloud akurat
      const cleanScQuery = rawQuery
        .replace(/\(Official.*?\)/gi, '')
        .replace(/\[Official.*?\]/gi, '')
        .replace(/Official\s+Audio/gi, '')
        .replace(/Official\s+Music\s+Video/gi, '')
        .replace(/Official\s+Video/gi, '')
        .replace(/Music\s+Video/gi, '')
        .replace(/\(Audio\)/gi, '')
        .replace(/\[Audio\]/gi, '')
        .replace(/\(Lyric.*?\)/gi, '')
        .replace(/\[Lyric.*?\]/gi, '')
        .replace(/\s+/g, ' ')
        .trim();

      const scUrl = `scsearch5:${cleanScQuery || rawQuery}`;
      console.log(`🌐 [Instant Smart Fallback] YouTube search terblokir/gagal. Langsung mengalihkan pencarian ke SoundCloud: "${scUrl}"...`);
      try {
        const scFlags = { ...flags };
        delete scFlags.cookies;
        delete scFlags.extractorArgs;
        delete scFlags.jsRuntimes;
        delete scFlags.proxy; // SoundCloud tidak perlu proxy — malah bikin timeout!
        scFlags.noPluginDirs = true;
        const scResult = await executeYtdlpRaw(scUrl, scFlags, Math.min(timeoutMs, 15000));

        if (scResult && Array.isArray(scResult.entries) && scResult.entries.length > 0) {
          const queryWords = new Set((cleanScQuery || rawQuery).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length > 1));

          let bestEntry = null;
          let bestScore = -1;

          for (const entry of scResult.entries) {
            const title = (entry.title || entry.fulltitle || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ');
            const titleWords = new Set(title.split(/\s+/).filter(w => w.length > 1));

            let matches = 0;
            for (const w of queryWords) {
              if (titleWords.has(w)) matches++;
            }
            const score = (2 * matches) / ((queryWords.size || 1) + (titleWords.size || 1));
            if (score > bestScore) {
              bestScore = score;
              bestEntry = entry;
            }
          }

          // Minimal 15% similarity atau single result
          if (bestEntry && (bestScore >= 0.15 || scResult.entries.length === 1)) {
            console.log(`✅ [Instant Smart Fallback] Match relevan ditemukan di SoundCloud: "${bestEntry.title}" (Score: ${(bestScore * 100).toFixed(0)}%)`);
            return bestEntry;
          } else if (scResult.entries[0]) {
            console.log(`✅ [Instant Smart Fallback] Menggunakan entri teratas SoundCloud: "${scResult.entries[0].title}"`);
            return scResult.entries[0];
          }
        } else if (scResult && !Array.isArray(scResult.entries)) {
          return scResult;
        }
      } catch (scErr) {
        console.warn('⚠️ [Instant Smart Fallback] SoundCloud fallback gagal:', scErr.message);
      }

      // Percobaan kedua SoundCloud: gunakan hanya kata kunci dasar (artis + judul ringkas tanpa simbol klan/grup)
      const basicKeywords = (cleanScQuery || rawQuery)
        .replace(/&/g, ' ')
        .replace(/[^a-zA-Z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter(w => w.length > 1)
        .slice(0, 4)
        .join(' ');

      if (basicKeywords && basicKeywords !== cleanScQuery) {
        try {
          const scUrl2 = `scsearch5:${basicKeywords}`;
          console.log(`🌐 [Instant Smart Fallback] Mencoba pencarian kata kunci ringkas SoundCloud: "${scUrl2}"...`);
          const scFlags2 = { ...flags, noPluginDirs: true };
          delete scFlags2.cookies;
          delete scFlags2.extractorArgs;
          delete scFlags2.jsRuntimes;
          delete scFlags2.proxy; // SoundCloud tidak perlu proxy
          const scResult2 = await executeYtdlpRaw(scUrl2, scFlags2, Math.min(timeoutMs, 10000));
          if (scResult2?.entries?.[0]) {
            console.log(`✅ [Instant Smart Fallback] Match ditemukan di SoundCloud (Ringkas): "${scResult2.entries[0].title}"`);
            return scResult2.entries[0];
          }
        } catch (_) {}
      }
    }

    // 2. MULTI-CLIENT FALLBACK UNTUK DIRECT VIDEO URL (HANYA UNTUK DIRECT URL, BUKAN YTSEARCH):
    // Setiap percobaan menggunakan PROXY BERBEDA agar tidak terblokir di IP yang sama!
    if (!url.startsWith('ytsearch') && (
      errLower.includes('rotated in the browser') || errLower.includes('cookies are no longer valid') ||
      errLower.includes('sign in') || errLower.includes('confirm you\'re not a bot') || errLower.includes('login_required')
    )) {
      console.warn('🔄 [Cookies Fallback] YouTube bot-check terdeteksi pada video URL. Mencoba multi-client fallback dengan rotasi proxy...');

      const fallbackClients = [
        'youtube:player_client=android;youtube:player_skip=webpage,configs;youtubetab:skip=authcheck',
        'youtube:player_client=ios;youtube:player_skip=webpage,configs;youtubetab:skip=authcheck',
        'youtube:player_client=android,ios;youtubetab:skip=authcheck',
        'youtube:player_client=tv_embedded,android;youtubetab:skip=authcheck'
      ];

      for (const clientArgs of fallbackClients) {
        // Coba TANPA cookies + PROXY BARU setiap percobaan
        const fallbackFlagsNoCookies = { ...flags };
        delete fallbackFlagsNoCookies.cookies;
        fallbackFlagsNoCookies.extractorArgs = clientArgs;

        // Rotasi proxy untuk setiap percobaan!
        const fallbackProxy = proxyRotator.getProxy();
        if (fallbackProxy) {
          fallbackFlagsNoCookies.proxy = fallbackProxy;
          console.log(`🔄 [Cookies Fallback] Mencoba client "${clientArgs}" dengan proxy: "${proxyRotator._maskProxy(fallbackProxy)}"...`);
        } else {
          delete fallbackFlagsNoCookies.proxy;
          console.log(`🔄 [Cookies Fallback] Mencoba client "${clientArgs}" tanpa proxy (semua di-cooldown)...`);
        }

        try {
          const result = await executeYtdlpRaw(url, fallbackFlagsNoCookies, Math.min(timeoutMs, 8000));
          if (fallbackProxy) proxyRotator.recordSuccess(fallbackProxy);
          if (result && typeof result === 'object') result._workingProxy = fallbackProxy || null;
          return result;
        } catch (fErr) {
          if (fallbackProxy) proxyRotator.recordFailure(fallbackProxy, fErr.message || '');
          console.warn(`⚠️ [Cookies Fallback] Client "${clientArgs}" gagal:`, fErr.message?.split('\n')?.[0] || fErr.message);
        }
      }
    }

    // 3. ULTIMATE SMART FALLBACK UNTUK DIRECT YOUTUBE URL:
    // Jika semua client YouTube terblokir di IP data center, ambil judul via YouTube oEmbed API publik (bebas blokir)
    // lalu alihkan pemutaran otomatis ke SoundCloud!
    if (/(?:youtube\.com|youtu\.be)/i.test(url) && !url.startsWith('ytsearch')) {
      console.log(`🌐 [oEmbed Fallback] Mengambil judul video via YouTube oEmbed API untuk pencarian SoundCloud...`);
      try {
        const videoIdMatch = url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|v\/))([a-zA-Z0-9_-]{11})/i);
        const cleanUrl = videoIdMatch ? `https://www.youtube.com/watch?v=${videoIdMatch[1]}` : url;
        const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(cleanUrl)}&format=json`;
        const oembedRes = await fetch(oembedUrl, {
          headers: { 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(4000)
        });

        if (oembedRes.ok) {
          const oembedData = await oembedRes.json();
          const videoTitle = oembedData.title;
          if (videoTitle) {
            // Bersihkan judul dari simbol/emoji/noise agar SoundCloud search akurat
            const cleanTitle = videoTitle
              .replace(/\(Official.*?\)/gi, '')
              .replace(/\[Official.*?\]/gi, '')
              .replace(/\(Music Video\)/gi, '')
              .replace(/\[Music Video\]/gi, '')
              .replace(/\(Audio\)/gi, '')
              .replace(/\[Audio\]/gi, '')
              .replace(/\(Lyric.*?\)/gi, '')
              .replace(/\[Lyric.*?\]/gi, '')
              .replace(/[^\p{L}\p{N}\s]/gu, ' ')
              .replace(/\s+/g, ' ')
              .trim();

            const searchKeywords = cleanTitle.split(' ').slice(0, 5).join(' ');
            console.log(`✅ [oEmbed Fallback] Judul video: "${videoTitle}" -> Kata Kunci: "${searchKeywords}". Mengalihkan ke SoundCloud...`);
            const scUrl = `scsearch5:${searchKeywords}`;
            const scFlags = { ...flags };
            delete scFlags.cookies;
            delete scFlags.extractorArgs;
            delete scFlags.jsRuntimes;
            delete scFlags.proxy; // SoundCloud tidak perlu proxy — menghindari timeout!
            scFlags.noPluginDirs = true;
            delete scFlags.verbose;
            scFlags.noPlaylist = false;

            const scResult = await executeYtdlpRaw(scUrl, scFlags, Math.min(timeoutMs, 15000));
            if (scResult && Array.isArray(scResult.entries) && scResult.entries.length > 0) {
              const best = scResult.entries[0];
              if (best) {
                console.log(`✅ [oEmbed Fallback] Lagu berhasil dialihkan ke SoundCloud: "${best.title}"`);
                return best;
              }
            } else if (scResult && !Array.isArray(scResult.entries)) {
              return scResult;
            }
          }
        }
      } catch (oeErr) {
        console.warn('⚠️ [oEmbed Fallback] oEmbed / SoundCloud fallback gagal:', oeErr.message);
      }
    }

    if (errLower.includes('sign in') || errLower.includes('login_required') ||
      errLower.includes('confirm you\'re not a bot')) {
      console.warn(`⚠️ [Auth Error] YouTube meminta login. Menggunakan mode unauthenticated android/SoundCloud fallback.`);
    }

    throw err;
  }
}


// Helper to convert yt-dlp info to DisTube Song
function createYtDlpSong(plugin, info, options) {
  const song = new Song({
    plugin,
    source: info.extractor || 'youtube',
    playFromSource: true,
    id: info.id,
    name: info.title || info.fulltitle,
    url: info.webpage_url || info.original_url || info.url || `https://www.youtube.com/watch?v=${info.id}`,
    isLive: info.is_live,
    thumbnail: info.thumbnail || info.thumbnails?.[0]?.url,
    duration: info.is_live ? 0 : info.duration,
    uploader: {
      name: info.uploader,
      url: info.uploader_url
    },
    views: info.view_count,
    likes: info.like_count,
    dislikes: info.dislike_count,
    reposts: info.repost_count,
    ageRestricted: Boolean(info.age_limit) && info.age_limit >= 18
  }, options);
  song.workingProxy = info._workingProxy || null;
  return song;
}

// Override ytdlpPlugin.resolve to avoid passing deprecated --no-call-home option
ytdlpPlugin.resolve = async function (url, options) {
  console.log(`🌐 [ytdlpPlugin.resolve] Starting resolution for URL: "${url}"`);

  // Circuit breaker check — jangan request jika YouTube sedang blokir
  const cbCheck = circuitBreaker.canRequest();
  if (!cbCheck.allowed) {
    throw new Error(cbCheck.message);
  }

  const isYouTube = !url.startsWith('scsearch') && !url.includes('soundcloud.com');

  const flags = {
    dumpSingleJson: true,
    noWarnings: true,
    verbose: false,
    skipDownload: true,
    simulate: true,
    userAgent: USER_AGENT,
    retries: 3,
    fragmentRetries: 3,
    socketTimeout: 15,
    noPlaylist: true
  };

  if (isYouTube) {
    flags.jsRuntimes = 'node';
    flags.extractorArgs = 'youtube:player_client=android;youtube:player_skip=webpage,configs;youtubetab:skip=authcheck';
    const cookiesTxtPath = path.join(process.cwd(), 'cookies.txt');
    const cookiesExist = isNetscapeCookiesFile(cookiesTxtPath);
    const cookiesEnabled = cookiesExist && (process.env.USE_YOUTUBE_COOKIES !== 'false');
    if (cookiesEnabled) {
      flags.cookies = cookiesTxtPath.replace(/\\/g, '/');
      console.log(`🍪 [ytdlpPlugin.resolve] Passing cookies file: "${flags.cookies}"`);
    } else {
      console.log('ℹ️ [ytdlpPlugin.resolve] Resolving with Android client (unauthenticated mode).');
    }
  } else {
    flags.noPluginDirs = true;
  }

  const proxyUrl = proxyRotator.getProxy() || process.env.PROXY_URL || process.env.YTDL_PROXY || process.env.YTDLP_PROXY;
  if (proxyUrl) {
    flags.proxy = proxyUrl;
    console.log(`🌐 [ytdlpPlugin.resolve] Using proxy: "${proxyRotator._maskProxy(proxyUrl)}" (${proxyRotator.getHealthyCount()}/${proxyRotator.proxies.length} healthy)`);
  }

  // Smart playlist detection berdasarkan jenis URL YouTube:
  //
  // PLAYLIST (fetch banyak lagu):
  //   - list=PL...              → playlist buatan user
  //   - list=... + start_radio=1 → user aktif memulai radio/mix (e.g. list=RDMM&start_radio=1)
  //
  // SINGLE VIDEO (strip list=, main 1 lagu):
  //   - list=RD{videoId}       → YouTube auto-append mix ID saat copy link (tanpa start_radio)
  //   - list=LL/WL/FL/...      → liked/watch later/favorites, ada videoId di URL
  //
  // Contoh:
  //   https://youtu.be/Az94B3MNHBU?list=RDAz94B3MNHBU          → single video ✅
  //   https://youtube.com/watch?v=X&list=RDMM&start_radio=1    → playlist/mix ✅
  //   https://youtube.com/watch?v=X&list=PLxxxxxxxx             → user playlist ✅
  if (url.includes('list=')) {
    try {
      const parsedUrl = new URL(url);
      const listParam = parsedUrl.searchParams.get('list');
      const videoId = parsedUrl.searchParams.get('v') ||
        url.match(/youtu\.be\/([^?&#]+)/)?.[1];
      const isStartRadio = parsedUrl.searchParams.get('start_radio') === '1';

      if (listParam && listParam.startsWith('PL')) {
        // Playlist buatan user (e.g. PLxxxxxx) — fetch hingga 50 lagu
        flags.noPlaylist = false;    // Izinkan expand playlist
        flags.playlistEnd = 50;
        flags.flatPlaylist = true;
        console.log(`📜 [ytdlpPlugin.resolve] User playlist (${listParam}), limit 50 items.`);
      } else if (isStartRadio) {
        // User aktif mulai radio/mix (start_radio=1) — fetch sebagai playlist
        flags.noPlaylist = false;    // Izinkan expand mix
        flags.playlistEnd = 50;
        flags.flatPlaylist = true;
        console.log(`📣 [ytdlpPlugin.resolve] Radio/Mix aktif (${listParam}, start_radio=1), fetch as playlist.`);
      } else if (videoId) {
        // list= auto-ditambahkan YouTube saat copy link — strip, main 1 lagu saja
        // noPlaylist tetap true (default) untuk memastikan yt-dlp tidak expand
        url = `https://www.youtube.com/watch?v=${videoId}`;
        console.log(`🎵 [ytdlpPlugin.resolve] Auto-appended list= stripped (${listParam}), single video: ${videoId}`);
      } else {
        // Tidak ada videoId — treat sebagai playlist
        flags.noPlaylist = false;
        flags.playlistEnd = 50;
        flags.flatPlaylist = true;
        console.log(`📜 [ytdlpPlugin.resolve] Unknown playlist type (${listParam}), limit 50 items.`);
      }
    } catch {
      // URL parse gagal — fallback aman
      flags.noPlaylist = false;
      flags.playlistEnd = 50;
      flags.flatPlaylist = true;
    }
  }


  // Cache check dilakukan SETELAH normalisasi URL (list= stripping) agar key konsisten
  const cacheKey = url;
  const cachedInfo = getCachedMetadata(cacheKey);

  let info;
  if (cachedInfo) {
    info = cachedInfo;
  } else {
    console.log('⚡ [ytdlpPlugin.resolve] Executing yt-dlp process...');
    const startTime = Date.now();

    info = await customYtdlpJson(url, flags).catch((e2) => {
      console.error(`❌ [ytdlpPlugin.resolve] Execution failed after ${Date.now() - startTime}ms. Error:`, e2.stderr || e2);
      throw new Error(`${e2.stderr || e2}`);
    });

    console.log(`✅ [ytdlpPlugin.resolve] Execution completed successfully in ${Date.now() - startTime}ms`);
    circuitBreaker.recordSuccess();
    if (proxyUrl) proxyRotator.recordSuccess(proxyUrl);

    // Simpan RAW JSON ke cache (bukan Song object) — playlist & pencarian tidak di-cache
    if (!url.startsWith('ytsearch') && !Array.isArray(info.entries)) {
      setCachedMetadata(cacheKey, info);
    }
  }

  // Buat Song/Playlist baru setiap kali agar options (member, interaction) selalu benar
  if (Array.isArray(info.entries)) {
    if (info.entries.length === 0) throw new Error("The playlist is empty");
    console.log(`🎵 [ytdlpPlugin.resolve] Resolved as playlist with ${info.entries.length} songs`);
    return new Playlist({
      source: info.extractor,
      songs: info.entries.map((i) => createYtDlpSong(this, i, options)),
      id: info.id.toString(),
      name: info.title,
      url: info.webpage_url,
      thumbnail: info.thumbnails?.[0]?.url
    }, options);
  }

  console.log(`🎵 [ytdlpPlugin.resolve] Resolved as single song: "${info.title || info.fulltitle}"`);
  return createYtDlpSong(this, info, options);
};

ytdlpPlugin.getStreamURL = async function (song) {
  if (!song.url) {
    throw new Error("Cannot get stream URL from invalid song.");
  }

  // Circuit breaker check
  const cbCheck = circuitBreaker.canRequest();
  if (!cbCheck.allowed) {
    throw new Error(cbCheck.message);
  }

  const isYouTube = /(?:youtube\.com|youtu\.be)/i.test(song.url);

  // For non-YouTube sources (SoundCloud, Spotify resolutions, Bandcamp, direct links, etc.)
  // Resolve direct stream URL using yt-dlp without proxying to avoid ffmpeg proxy pipe issues
  if (!isYouTube) {
    try {
      console.log(`🌐 [ytdlpPlugin.getStreamURL] Fetching direct stream URL for non-YouTube song: "${song.name}"`);
      const directInfo = await executeYtdlpRaw(song.url, {
        dumpSingleJson: true,
        skipDownload: true,
        simulate: true,
        format: 'bestaudio/best',
        userAgent: USER_AGENT,
        noPlaylist: true,
        noPluginDirs: true
      });
      if (directInfo && directInfo.url) {
        console.log(`✅ [ytdlpPlugin.getStreamURL] Direct stream URL obtained for: "${song.name}"`);
        return directInfo.url;
      }
    } catch (err) {
      console.warn(`⚠️ [ytdlpPlugin.getStreamURL] Direct stream extraction failed for non-YouTube song, trying proxy fallback:`, err.message);
    }
  }

  const proxyParam = song.workingProxy ? `&proxy=${encodeURIComponent(song.workingProxy)}` : '';
  const titleParam = song.name ? `&title=${encodeURIComponent(song.name)}` : '';
  const ageRestrictedParam = song.ageRestricted ? '&ageRestricted=true' : '';
  const streamUrl = `http://127.0.0.1:${proxyServerPort}/stream?url=${encodeURIComponent(song.url)}${proxyParam}${titleParam}${ageRestrictedParam}`;
  console.log(`🔌 [ytdlpPlugin.getStreamURL] Proxying stream for "${song.name}" via port ${proxyServerPort}`);
  return streamUrl;
};

// Bypass ytdl-core stream extractor and use highly robust yt-dlp instead
ytPlugin.getStreamURL = async function (song) {
  return ytdlpPlugin.getStreamURL(song);
};

// Bypass ytdl-core metadata extractor and use highly robust yt-dlp instead
ytPlugin.resolve = async function (url, options) {
  return ytdlpPlugin.resolve(url, options);
};

// Custom autoplay: when queue.autoplay = true, search for a related song via yt-dlp.
// IMPORTANT: songs are created with song.plugin = ytdlpPlugin (via createYtDlpSong),
// so DisTube calls ytdlpPlugin.getRelatedSongs — we must override BOTH plugins.
async function autoplaySearch(song) {
  // Get the queue safely
  let queue = null;
  try {
    const guildId = song.member?.guild?.id ||
      song.metadata?.message?.guild?.id ||
      song.metadata?.interaction?.guild?.id ||
      song.guildId;

    if (guildId) {
      queue = client.distube.getQueue(guildId);
    }

    // If not found, try searching in active queues for a queue containing this song
    if (!queue && client.distube.queues?.collection) {
      queue = [...client.distube.queues.collection.values()].find(q =>
        q.songs.some(s => s.id === song.id) ||
        q.previousSongs.some(s => s.id === song.id)
      );
    }

    // Fallback: if there is only one active queue, use it
    if (!queue && client.distube.queues?.collection && client.distube.queues.collection.size === 1) {
      queue = [...client.distube.queues.collection.values()][0];
    }
  } catch (err) {
    console.error('⚠️ [Autoplay] Failed to fetch queue:', err.message);
  }

  if (!queue?.autoplay) {
    console.log('🔕 [Autoplay] getRelatedSongs dipanggil tapi autoplay off — skip.');
    return [];
  }

  const artist = song.uploader?.name || song.name.split(' ')[0] || 'popular';
  const searchQuery = `${artist} music track`;
  console.log(`🔄 [Autoplay] Mencari lagu serupa: "${searchQuery}"`);

  try {
    const resolved = await ytdlpPlugin.resolve(`ytsearch5:${searchQuery}`, {});
    if (resolved && resolved.songs && resolved.songs.length > 0) {
      // Filter out the currently playing song
      const availableSongs = resolved.songs.filter(s => s.url !== song.url && s.name !== song.name);

      if (availableSongs.length > 0) {
        // Pick a random song from the search results to provide variety
        const randomSong = availableSongs[Math.floor(Math.random() * availableSongs.length)];
        console.log(`✅ [Autoplay] Lagu serupa ditemukan: "${randomSong.name}"`);
        return [randomSong];
      }
    } else if (resolved && !resolved.songs) {
      // Fallback if it somehow resolved as a single song
      return [resolved];
    }
  } catch (err) {
    console.error('❌ [Autoplay] Gagal cari lagu serupa:', err.message);
  }
  return [];
}

ytPlugin.getRelatedSongs = autoplaySearch;
ytdlpPlugin.getRelatedSongs = autoplaySearch;


// Bypass broken ytsr search library and use highly robust yt-dlp search instead
ytPlugin.searchSong = async function (query, options) {
  try {
    console.log(`🔍 [yt-dlp Search] Searching for: "${query}"`);
    const resolved = await ytdlpPlugin.resolve(`ytsearch1:${query}`, options);
    if (resolved && Array.isArray(resolved.songs)) {
      return resolved.songs[0] || null;
    }
    return resolved;
  } catch (err) {
    console.error('⚠️ [yt-dlp Search] Error:', err.message);
    return null;
  }
};

const plugins = [
  ytPlugin,
  new SoundCloudPlugin(),
  ytdlpPlugin,
];

const spotifyId = process.env.SPOTIFY_CLIENT_ID;
const spotifySecret = process.env.SPOTIFY_CLIENT_SECRET;
const hasSpotifyCreds = spotifyId && spotifySecret &&
  spotifyId !== 'your_spotify_client_id_here' &&
  spotifySecret !== 'your_spotify_client_secret_here';

if (hasSpotifyCreds) {
  plugins.unshift(new SpotifyPlugin({
    api: {
      clientId: spotifyId,
      clientSecret: spotifySecret,
    },
  }));
  console.log('✅ Spotify plugin aktif dengan API credentials');
} else {
  plugins.unshift(new SpotifyPlugin());
  console.log('✅ Spotify plugin aktif (auto-credentials)');
}

client.stay247 = new Set();
client.stay247Settings = new Map();
client.autoplaySettings = new Map();
client.emptyTimeouts = new Map();
client._voiceConnecting = new Set();

// Build headers for FFmpeg from YT_COOKIES to bypass 403 Forbidden on HLS segments
// Build global HTTP headers for FFmpeg from YT_COOKIES to bypass 403 Forbidden on HLS segments
let ffmpegInputArgs = {};
if (process.env.YT_COOKIES) {
  try {
    let rawCookies = process.env.YT_COOKIES.trim();
    if (rawCookies.startsWith('"') && rawCookies.endsWith('"')) {
      rawCookies = rawCookies.substring(1, rawCookies.length - 1);
    } else if (rawCookies.startsWith("'") && rawCookies.endsWith("'")) {
      rawCookies = rawCookies.substring(1, rawCookies.length - 1);
    }
    rawCookies = rawCookies.replace(/\\"/g, '"').replace(/\\n/g, '\n').replace(/\\\\/g, '\\');
    const cookiesArray = JSON.parse(rawCookies);
    const cookiePairs = cookiesArray
      .map(c => `${c.name}=${c.value}`);
    if (cookiePairs.length > 0) {
      ffmpegInputArgs = {
        'headers': `User-Agent: ${USER_AGENT}\r\nCookie: ${cookiePairs.join('; ')}\r\nOrigin: https://www.youtube.com\r\nReferer: https://www.youtube.com/\r\n`
      };
    }
  } catch (err) {
    console.error('⚠️ [FFmpeg Helper] Gagal memformat cookies untuk FFmpeg headers:', err.message);
  }
}

const distubeOptions = {
  plugins,
  emitNewSongOnly: false,
  joinNewVoiceChannel: true,
  nsfw: false,
  emitAddSongWhenCreatingQueue: true,
  emitAddListWhenCreatingQueue: true,
};

if (Object.keys(ffmpegInputArgs).length > 0) {
  distubeOptions.ffmpeg = {
    args: {
      input: ffmpegInputArgs
    }
  };
  console.log('✅ [FFmpeg Helper] Konfigurasi header HTTP (User-Agent, Cookie, Origin, Referer) dipasang untuk bypass HLS 403');
}

client.distube = new DisTube(client, distubeOptions);

// Load Commands
const commandsPath = path.join(__dirname, 'commands');
for (const file of fs.readdirSync(commandsPath).filter(f => f.endsWith('.js'))) {
  const mod = require(path.join(commandsPath, file));
  // Support: single export, array export, dan named object export { cmd1, cmd2 }
  const rawCmds = Array.isArray(mod) ? mod : [mod];
  // Flatten named object exports (e.g., { birthday: {...}, ... })
  const cmds = rawCmds.flatMap(item => {
    if (item && item.data) return [item]; // standard single command
    if (item && typeof item === 'object') {
      return Object.values(item).filter(v => v && v.data && v.execute);
    }
    return [];
  });
  for (const cmd of cmds) {
    if (cmd.data && cmd.execute) {
      client.commands.set(cmd.data.name, cmd);
      console.log(`✅ Loaded: /${cmd.data.name}`);
    }
  }
}

// Load Events
const eventsPath = path.join(__dirname, 'events');
for (const file of fs.readdirSync(eventsPath).filter(f => f.endsWith('.js'))) {
  const event = require(path.join(eventsPath, file));
  if (event.once) {
    client.once(event.name, (...args) => event.execute(...args, client));
  } else {
    client.on(event.name, (...args) => event.execute(...args, client));
  }
}

// Track and debug voice connection states
const { getVoiceConnection } = require('@discordjs/voice');
const voiceTracker = require('./utils/voiceTracker');
client.on('voiceStateUpdate', (oldState, newState) => {
  const guildId = oldState.guild.id;

  // Track voice channel duration & companions
  voiceTracker.handleVoiceStateUpdate(oldState, newState, client);

  // Handle auto-delete dynamic voice channels when empty
  const { handleDynamicVoiceStateUpdate } = require('./utils/dynamicVoice');
  handleDynamicVoiceStateUpdate(oldState, newState, client).catch(err => {
    console.error('⚠️ [Dynamic Voice Error]:', err.message);
  });

  // =============================================
  // ENFORCE JAIL VOICE RULES
  // =============================================
  if (newState.channelId) {
    const guild = newState.guild || oldState.guild;
    const settings = storage.read('settings');
    const jailConfig = settings[guildId]?.jail;

    if (jailConfig && jailConfig.voiceChannelId) {
      const jailedData = storage.read('jail');
      const guildJails = jailedData[guildId] || {};
      const jailEntry = guildJails[newState.id];
      const isJailed = !!jailEntry;

      if (isJailed) {
        if (jailEntry.releaseTime && jailEntry.releaseTime <= Date.now()) {
          const { releaseFromJail } = require('./utils/helpers');
          releaseFromJail(guild, newState.id, client, true).catch(() => {});
        } else if (newState.channelId !== jailConfig.voiceChannelId) {
          // Tahanan coba masuk VC lain -> seret balik ke VC penjara!
          const member = newState.member;
          if (member) {
            member.voice.setChannel(jailConfig.voiceChannelId).catch(err => {
              console.error(`[Jail Enforcer] Gagal menyeret balik ${member.user.tag} ke VC penjara:`, err.message);
            });
          }
        }
      } else {
        // Warga biasa coba masuk VC penjara -> tendang keluar dari voice!
        if (newState.channelId === jailConfig.voiceChannelId) {
          const MOD_ROLE_ID = '1396257049884622899';
          const TRUSTED_USER_IDS = ['1363187094973055116'];
          const hasModPerms = newState.member?.permissions.has(PermissionFlagsBits.ModerateMembers) ||
            newState.member?.roles.cache.has(MOD_ROLE_ID) ||
            TRUSTED_USER_IDS.includes(newState.member?.id);
          if (!hasModPerms) {
            newState.disconnect('Bukan narapidana atau moderator/admin!').catch(err => {
              console.error(`[Jail Enforcer] Gagal menendang user non-jail dari VC penjara:`, err.message);
            });
            const { sendModLog } = require('./utils/modlog');
            sendModLog(guild, client, {
              action: 'VOICE_DISCONNECT',
              moderator: { id: client.user.id, username: 'Jail Guardian', tag: client.user.tag },
              target: newState.member?.user || { id: newState.id, tag: `User (${newState.id})` },
              reason: 'Masuk ke Voice Channel Penjara tanpa izin (Bukan narapidana/moderator)',
              details: `• **Saluran Penjara:** <#${jailConfig.voiceChannelId}>\n• **Tindakan:** Dikeluarkan (disconnect) paksa dari voice channel penjara.`,
              color: 0xED4245
            }).catch(() => {});
          }
        }
      }
    }
  }

  // Sapa member baru di Voice Channel dengan Suara AI Perempuan (Voice Welcome AI)
  const { handleVoiceWelcome } = require('./utils/voiceWelcome');
  handleVoiceWelcome(oldState, newState, client).catch(err => {
    console.error('⚠️ [Voice Welcome Error]:', err.message);
  });

  // If the bot itself leaves, clear any pending empty timeouts
  if (oldState.id === client.user.id && !newState.channelId) {
    if (client.emptyTimeouts && client.emptyTimeouts.has(guildId)) {
      clearTimeout(client.emptyTimeouts.get(guildId));
      client.emptyTimeouts.delete(guildId);
    }
  }

  // Empty Channel Handler:
  const botVoiceChannel = oldState.guild.members.me?.voice?.channel;
  if (botVoiceChannel) {
    const nonBotMembers = botVoiceChannel.members.filter(m => !m.user.bot);
    const is247 = client.stay247 && client.stay247.has(guildId);

    if (nonBotMembers.size === 0) {
      if (!is247) {
        if (!client.emptyTimeouts.has(guildId)) {
          const queue = client.distube.getQueue(guildId);
          if (queue && queue.textChannel) {
            queue.textChannel.send('🎵 **Voice channel kosong.** Bot akan keluar dalam 1 menit.').catch(() => { });
          }

          const timeout = setTimeout(async () => {
            const currentChannel = oldState.guild.members.me?.voice?.channel;
            if (currentChannel) {
              const currentNonBots = currentChannel.members.filter(m => !m.user.bot);
              const stillNot247 = !client.stay247?.has(guildId);
              if (currentNonBots.size === 0 && stillNot247) {
                const currentQueue = client.distube.getQueue(guildId);
                if (currentQueue) {
                  await currentQueue.stop().catch(() => { });
                  if (currentQueue.textChannel) {
                    currentQueue.textChannel.send('👋 **Bot keluar dari voice channel karena kosong.**').catch(() => { });
                  }
                }
                const disTubeVoice = client.distube.voices.get(guildId);
                if (disTubeVoice) disTubeVoice.leave();
              }
            }
            client.emptyTimeouts.delete(guildId);
          }, 60000);

          client.emptyTimeouts.set(guildId, timeout);
        }
      }
    } else {
      if (client.emptyTimeouts.has(guildId)) {
        clearTimeout(client.emptyTimeouts.get(guildId));
        client.emptyTimeouts.delete(guildId);

        const queue = client.distube.getQueue(guildId);
        if (queue && queue.textChannel) {
          queue.textChannel.send('🎵 **User bergabung kembali.** Otomatis keluar dibatalkan.').catch(() => { });
        }
      }
    }
  }

  // ─── 1. VOICE DISCONNECT TRACKER (Mendeteksi siapa yang mendisconnect member/bot) ───
  if (oldState.channelId && !newState.channelId) {
    (async () => {
      try {
        const guild = oldState.guild;
        if (!guild.members.me?.permissions.has(PermissionFlagsBits.ViewAuditLog)) return;

        // Beri jeda 700ms agar Discord selesai menulis entri ke Audit Log
        await new Promise(r => setTimeout(r, 700));

        const auditLogs = await guild.fetchAuditLogs({
          type: AuditLogEvent.MemberDisconnect,
          limit: 1
        }).catch(() => null);

        const entry = auditLogs?.entries.first();
        if (!entry) return;

        // Pastikan entri ini baru saja terjadi (dalam 6 detik terakhir)
        if (Date.now() - entry.createdTimestamp > 6000) return;

        // Validasi kecocokan target: target adalah user yang keluar, atau channelnya sama
        const matchesTarget = !entry.target || entry.target.id === oldState.id;
        const matchesChannel = !entry.extra?.channel || entry.extra.channel.id === oldState.channelId;
        if (!matchesTarget && !matchesChannel) return;

        // Deduplikasi agar tidak mencatat log ganda
        if (!client.processedDisconnectAudits) client.processedDisconnectAudits = new Set();
        const dedupeKey = `${entry.id}_${oldState.id}`;
        if (client.processedDisconnectAudits.has(dedupeKey)) return;
        client.processedDisconnectAudits.add(dedupeKey);
        setTimeout(() => client.processedDisconnectAudits?.delete(dedupeKey), 60000);

        const executor = entry.executor;
        if (!executor || executor.id === client.user.id) return;

        const isBotDisconnected = (oldState.id === client.user.id);
        const targetUser = oldState.member?.user || { id: oldState.id, tag: `User (${oldState.id})` };
        const channelName = oldState.channel?.name || `Voice Channel (${oldState.channelId})`;

        console.log(`🚨 [Voice Disconnect Tracker] ${targetUser.tag || targetUser.username} didisconnect paksa dari "${channelName}" oleh ${executor.tag} (${executor.id})`);

        // Kirim log ke Mod Log channel (/automod setlog)
        const { sendModLog } = require('./utils/modlog');
        await sendModLog(guild, client, {
          action: isBotDisconnected ? 'BOT_DEFENSE_DISCONNECT' : 'VOICE_DISCONNECT',
          moderator: executor,
          target: targetUser,
          reason: isBotDisconnected
            ? 'Memutuskan sambungan (disconnect) paksa bot dari Voice Channel'
            : 'Memutuskan sambungan (disconnect) paksa pengguna dari Voice Channel',
          details: `• **Saluran Voice:** <#${oldState.channelId}> (\`${channelName}\`)\n` +
            `• **Pelaku Disconnect:** <@${executor.id}> (\`${executor.tag}\`)\n` +
            `• **Korban Disconnect:** <@${oldState.id}> (\`${targetUser.tag || targetUser.username}\`)\n` +
            `• **Jumlah Pengguna Terkena:** ${entry.extra?.count || 1} orang` +
            (isBotDisconnected && client.stay247?.has(guildId) ? '\n• **Tindakan Pertahanan:** Bot otomatis masuk kembali (Mode 24/7).' : ''),
          color: isBotDisconnected ? 0xED4245 : 0xFEE75C
        });
      } catch (logErr) {
        console.warn('⚠️ [Voice Disconnect Tracker] Gagal membaca audit log disconnect:', logErr.message);
      }
    })();
  }

  // ─── 1.5. BOT VOICE IMMUNITY (AUTO-UNMUTE & UNDEAFEN GUARDIAN) ───
  if (newState.id === client.user.id && newState.channelId) {
    const { sendModLog } = require('./utils/modlog');
    if (newState.serverMute) {
      console.log(`🔊 [Voice Immunity] Bot di-Server Mute di "${newState.guild.name}". Melepaskan mute otomatis...`);
      newState.setMute(false, 'Auto-Recovery: Bot wajib dapat bersuara').catch(err => {
        console.warn('⚠️ [Voice Immunity] Gagal melepaskan server mute:', err.message);
      });
      sendModLog(newState.guild, client, {
        action: 'BOT_DEFENSE_IMMUNITY',
        moderator: { id: client.user.id, username: 'Voice Guardian', tag: client.user.tag },
        target: { id: client.user.id, username: client.user.username, tag: client.user.tag },
        reason: 'Percobaan Server Mute terhadap bot (Ditolak oleh sistem pertahanan)',
        details: `• **Saluran Voice:** <#${newState.channelId}>\n• **Tindakan Pertahanan:** Server Mute dilepaskan otomatis agar bot dapat bersuara.`,
        color: 0x5865F2
      }).catch(() => {});
    }
    if (newState.serverDeaf) {
      console.log(`🎧 [Voice Immunity] Bot di-Server Deafen di "${newState.guild.name}". Melepaskan deafen otomatis...`);
      newState.setDeaf(false, 'Auto-Recovery: Bot wajib dapat beroperasi normal').catch(err => {
        console.warn('⚠️ [Voice Immunity] Gagal melepaskan server deafen:', err.message);
      });
      sendModLog(newState.guild, client, {
        action: 'BOT_DEFENSE_IMMUNITY',
        moderator: { id: client.user.id, username: 'Voice Guardian', tag: client.user.tag },
        target: { id: client.user.id, username: client.user.username, tag: client.user.tag },
        reason: 'Percobaan Server Deafen terhadap bot (Ditolak oleh sistem pertahanan)',
        details: `• **Saluran Voice:** <#${newState.channelId}>\n• **Tindakan Pertahanan:** Server Deafen dilepaskan otomatis agar bot dapat beroperasi normal.`,
        color: 0x5865F2
      }).catch(() => {});
    }
    if (newState.selfMute) {
      newState.guild.members.me?.voice?.setMute(false).catch(() => { });
    }
  }

  // ─── 2. VOICE SERVER MUTE & SERVER DEAFEN TRACKER ───
  if (oldState.serverMute !== newState.serverMute || oldState.serverDeaf !== newState.serverDeaf) {
    (async () => {
      try {
        const guild = newState.guild;
        if (!guild.members.me?.permissions.has(PermissionFlagsBits.ViewAuditLog)) return;

        await new Promise(r => setTimeout(r, 700));

        const auditLogs = await guild.fetchAuditLogs({
          type: AuditLogEvent.MemberUpdate,
          limit: 1
        }).catch(() => null);

        const entry = auditLogs?.entries.first();
        if (!entry) return;

        if (Date.now() - entry.createdTimestamp > 6000) return;
        if (entry.target && entry.target.id !== newState.id) return;

        // Cek apakah entri ini memuat perubahan mute/deaf
        const hasMuteChange = entry.changes?.some(c => c.key === 'mute');
        const hasDeafChange = entry.changes?.some(c => c.key === 'deaf');
        if (!hasMuteChange && !hasDeafChange && oldState.serverMute === newState.serverMute && oldState.serverDeaf === newState.serverDeaf) return;

        if (!client.processedMuteAudits) client.processedMuteAudits = new Set();
        const dedupeKey = `${entry.id}_${newState.id}_${newState.serverMute}_${newState.serverDeaf}`;
        if (client.processedMuteAudits.has(dedupeKey)) return;
        client.processedMuteAudits.add(dedupeKey);
        setTimeout(() => client.processedMuteAudits?.delete(dedupeKey), 60000);

        const executor = entry.executor;
        if (!executor || executor.id === client.user.id) return;

        const targetUser = newState.member?.user || { id: newState.id, tag: `User (${newState.id})` };
        const channelName = newState.channel?.name || `Voice Channel (${newState.channelId})`;
        const { sendModLog } = require('./utils/modlog');

        // A. Perubahan Server Mute
        if (oldState.serverMute !== newState.serverMute) {
          const isMuted = newState.serverMute;
          console.log(`🎙️ [Voice Mute Tracker] ${targetUser.tag || targetUser.username} di-${isMuted ? 'Mute' : 'Unmute'} Server oleh ${executor.tag}`);
          await sendModLog(guild, client, {
            action: isMuted ? 'VOICE_SERVER_MUTE' : 'VOICE_SERVER_UNMUTE',
            moderator: executor,
            target: targetUser,
            reason: isMuted ? 'Server Mute di Voice Channel' : 'Server Unmute di Voice Channel',
            details: `• **Saluran Voice:** <#${newState.channelId}> (\`${channelName}\`)\n` +
              `• **Status:** ${isMuted ? '**Di-mute Server (Tidak dapat berbicara)**' : '**Di-unmute Server (Dapat berbicara kembali)**'}\n` +
              `• **Pelaku:** <@${executor.id}> (\`${executor.tag}\`)\n` +
              `• **Target:** <@${newState.id}> (\`${targetUser.tag || targetUser.username}\`)`,
            color: isMuted ? 0xFEE75C : 0x57F287
          });
        }

        // B. Perubahan Server Deafen
        if (oldState.serverDeaf !== newState.serverDeaf) {
          const isDeaf = newState.serverDeaf;
          console.log(`🎧 [Voice Deafen Tracker] ${targetUser.tag || targetUser.username} di-${isDeaf ? 'Deafen' : 'Undeafen'} Server oleh ${executor.tag}`);
          await sendModLog(guild, client, {
            action: isDeaf ? 'VOICE_SERVER_DEAF' : 'VOICE_SERVER_UNDEAF',
            moderator: executor,
            target: targetUser,
            reason: isDeaf ? 'Server Deafen di Voice Channel' : 'Server Undeafen di Voice Channel',
            details: `• **Saluran Voice:** <#${newState.channelId}> (\`${channelName}\`)\n` +
              `• **Status:** ${isDeaf ? '**Di-deafen Server (Tidak dapat mendengar/berbicara)**' : '**Di-undeafen Server (Dapat mendengar kembali)**'}\n` +
              `• **Pelaku:** <@${executor.id}> (\`${executor.tag}\`)\n` +
              `• **Target:** <@${newState.id}> (\`${targetUser.tag || targetUser.username}\`)`,
            color: isDeaf ? 0xED4245 : 0x57F287
          });
        }

      } catch (logErr) {
        console.warn('⚠️ [Voice Mute/Deaf Tracker] Gagal membaca audit log mute/deafen:', logErr.message);
      }
    })();
  }

  // ─── 3. VOICE MOVE TRACKER (Mendeteksi pemindahan member / bot) ───
  if (oldState.channelId && newState.channelId && oldState.channelId !== newState.channelId) {
    (async () => {
      try {
        const guild = newState.guild;
        let moverTag = null;
        let moverId = null;
        let moverObj = null;

        if (guild.members.me?.permissions.has(PermissionFlagsBits.ViewAuditLog)) {
          await new Promise(r => setTimeout(r, 700));
          const auditLogs = await guild.fetchAuditLogs({
            type: AuditLogEvent.MemberMove,
            limit: 1
          }).catch(() => null);

          const entry = auditLogs?.entries.first();
          if (entry && (Date.now() - entry.createdTimestamp < 6000)) {
            if (entry.executor && entry.executor.id !== client.user.id) {
              moverObj = entry.executor;
              moverId = entry.executor.id;
              moverTag = entry.executor.tag;
            }
          }
        }

        // Deduplikasi agar tidak mencatat log ganda per pemindahan
        if (!client.processedMoveAudits) client.processedMoveAudits = new Set();
        const dedupeKey = `${newState.id}_${oldState.channelId}_${newState.channelId}`;
        if (!client.processedMoveAudits.has(dedupeKey)) {
          client.processedMoveAudits.add(dedupeKey);
          setTimeout(() => client.processedMoveAudits?.delete(dedupeKey), 8000);

          // Catat HANYA jika member dipindahkan oleh orang lain yang berizin (permission Move Members / moderator):
          // Perpindahan mandiri oleh member biasa diabaikan agar tidak menimbulkan spam di mod log.
          if (newState.id !== client.user.id && moverObj) {
            const targetUser = newState.member?.user || { id: newState.id, tag: `User (${newState.id})` };
            const { sendModLog } = require('./utils/modlog');

            await sendModLog(guild, client, {
              action: 'VOICE_MOVE',
              moderator: moverObj,
              target: targetUser,
              reason: 'Member dipindahkan oleh pengguna dengan izin Move Members',
              details: `• **Dari Saluran:** <#${oldState.channelId}> (\`${oldState.channel?.name || oldState.channelId}\`)\n` +
                `• **Ke Saluran:** <#${newState.channelId}> (\`${newState.channel?.name || newState.channelId}\`)\n` +
                `• **Pelaku Pemindahan:** <@${moverId}> (\`${moverTag}\`)\n` +
                `• **Member Dipindahkan:** <@${newState.id}> (\`${targetUser.tag || targetUser.username}\`)\n` +
                `• **Wewenang:** Izin Move Members terdeteksi di Audit Log`,
              color: 0x5865F2
            });
          }
        }

        // Jika yang dipindahkan adalah bot musik dan 24/7 aktif: kembalikan ke channel 24/7
        if (oldState.id === client.user.id && client.stay247 && client.stay247.has(guildId)) {
          const designatedChannelId = client.stay247Settings?.get(guildId)?.channelId;
          if (designatedChannelId && newState.channelId !== designatedChannelId) {
            console.log(`🚨 [Anti-Move] Bot dipindahkan dari channel 24/7 ke ${newState.channelId} oleh ${moverTag || 'Unknown'}. Mengembalikan ke channel asal...`);

            await newState.member?.voice?.setChannel(designatedChannelId).catch(() => { });

            // Kirim HANYA ke Mod Log channel (/automod setlog), TIDAK ke chat umum!
            const { sendModLog } = require('./utils/modlog');
            await sendModLog(guild, client, {
              action: 'BOT_DEFENSE_MOVE',
              moderator: moverObj || { id: moverId || client.user.id, username: moverTag || 'Audit Log' },
              target: { id: client.user.id, username: client.user.username, tag: client.user.tag },
              reason: 'Bot dipindahkan dari saluran voice 24/7 yang semestinya',
              details: `• **Saluran Asal (24/7):** <#${designatedChannelId}>\n` +
                `• **Saluran Tujuan Pemindahan:** <#${newState.channelId}> (\`${newState.channel?.name || newState.channelId}\`)\n` +
                `• **Pelaku Pemindahan:** ${moverId ? `<@${moverId}> (\`${moverTag}\`)` : 'Tidak teridentifikasi di Audit Log'}\n` +
                `• **Tindakan Pertahanan:** Bot otomatis dikembalikan ke voice channel 24/7 (<#${designatedChannelId}>).`,
              color: 0xFEE75C
            });
          }
        }
      } catch (mErr) {
        console.warn('⚠️ [Voice Move Tracker] Error:', mErr.message);
      }
    })();
  }

  // 24/7 Enforcer: If the bot itself disconnects (or gets kicked) and 24/7 is enabled, force it to rejoin!
  if (oldState.id === client.user.id && oldState.channelId && !newState.channelId) {
    if (client.stay247 && client.stay247.has(guildId)) {
      console.log(`♻️ [24/7 Enforcer] Bot terputus dari voice channel di guild ${guildId}. Memaksa masuk kembali...`);

      // Inisialisasi retry counter per guild
      if (!client._enforcerRetries) client._enforcerRetries = new Map();
      const retryCount = client._enforcerRetries.get(guildId) || 0;

      if (retryCount >= 3) {
        console.warn(`♻️ [24/7 Enforcer] Sudah gagal 3x di guild ${guildId}. Menonaktifkan 24/7 sementara agar tidak spam.`);
        client.stay247.delete(guildId);
        client.stay247Settings?.delete(guildId);
        storage.saveGuildSetting(guildId, 'stay247', { enabled: false, channelId: null });
        client._enforcerRetries.delete(guildId);

        // Kirim notifikasi ke Mod Log (/automod setlog)
        const { sendModLog } = require('./utils/modlog');
        sendModLog(oldState.guild, client, {
          action: 'BOT_DEFENSE_DISCONNECT',
          moderator: { id: client.user.id, username: '24/7 Enforcer', tag: client.user.tag },
          target: { id: client.user.id, username: client.user.username, tag: client.user.tag },
          reason: 'Bot gagal reconnect 24/7 sebanyak 3x berturut-turut',
          details: '• **Tindakan Pertahanan:** Fitur 24/7 dinonaktifkan sementara untuk mencegah API spam.\n• **Solusi:** Gunakan `/q247` untuk mengaktifkan kembali jika voice channel sudah siap.',
          color: 0xED4245
        }).catch(() => {});
        return;
      }

      // Delay 5 detik sebelum reconnect untuk menghindari API spam
      setTimeout(async () => {
        if (!client.stay247.has(guildId)) return; // Sudah dinonaktifkan saat delay
        if (!client._voiceConnecting) client._voiceConnecting = new Set();
        if (client._voiceConnecting.has(guildId)) return; // Reconnect sudah berjalan oleh watchdog

        const savedChannelId = client.stay247Settings?.get(guildId)?.channelId;
        const targetId = oldState.channelId || savedChannelId;
        const channelToJoin = (targetId ? client.channels.cache.get(targetId) : null)
          || (targetId ? await client.channels.fetch(targetId).catch(() => null) : null)
          || oldState.channel;

        if (!channelToJoin) {
          console.log(`♻️ [24/7 Enforcer] Channel ${targetId} tidak ditemukan (mungkin dihapus). Menonaktifkan 24/7 untuk guild ini.`);
          client.stay247.delete(guildId);
          client.stay247Settings?.delete(guildId);
          storage.saveGuildSetting(guildId, 'stay247', { enabled: false, channelId: null });
          client._enforcerRetries.delete(guildId);
          return;
        }

        client._voiceConnecting.add(guildId);
        try {
          // Bersihkan ghost connection @discordjs/voice jika tidak dikelola oleh DisTube
          const ghostConn = getVoiceConnection(guildId);
          const disTubeVoice = client.distube.voices.get(guildId);
          if (ghostConn && !disTubeVoice) {
            console.log(`♻️ [24/7 Enforcer] Destroying unmanaged ghost voice connection di guild ${guildId}...`);
            ghostConn.destroy();
            await new Promise(r => setTimeout(r, 400));
          }
          await client.distube.voices.join(channelToJoin);
          console.log(`♻️ [24/7 Enforcer] Berhasil reconnect ke ${channelToJoin.name} di guild ${guildId}.`);
          client._enforcerRetries.set(guildId, 0); // Reset counter setelah berhasil
        } catch (err) {
          const attempt = (client._enforcerRetries.get(guildId) || 0) + 1;
          client._enforcerRetries.set(guildId, attempt);
          if (err.errorCode === 'VOICE_CONNECT_FAILED') {
            console.warn(`♻️ [24/7 Enforcer] Gagal reconnect (percobaan ${attempt}/3) ke guild ${guildId}: VOICE_CONNECT_FAILED — timeout 30s.`);
          } else {
            console.warn(`♻️ [24/7 Enforcer] Gagal reconnect (percobaan ${attempt}/3) ke guild ${guildId}:`, err.message);
          }
          // Reset retry counter setelah 2 menit agar tidak terblokir permanen
          setTimeout(() => {
            if ((client._enforcerRetries.get(guildId) || 0) > 0) {
              client._enforcerRetries.set(guildId, 0);
              console.log(`♻️ [24/7 Enforcer] Retry counter di-reset untuk guild ${guildId}.`);
            }
          }, 2 * 60 * 1000);
        } finally {
          client._voiceConnecting.delete(guildId);
        }
      }, 5000); // Tunggu 5 detik sebelum coba reconnect
    }
  }

  const connection = client.distube?.voices?.get(guildId)?.connection ||
    getVoiceConnection(guildId, client.user?.id) ||
    getVoiceConnection(guildId);
  if (connection && !connection.listenerAdded) {
    connection.listenerAdded = true;
    console.log(`[Voice Connection] Found connection for guild: ${guildId}. Attaching stateChange tracker.`);
    connection.on('stateChange', (oldVoiceState, newVoiceState) => {
      console.log(`[Voice Connection] State changed from "${oldVoiceState.status}" to "${newVoiceState.status}"`);
      if (newVoiceState.status === 'disconnected') {
        console.log(`[Voice Connection] Disconnected.`);
      }
    });
    connection.on('error', (err) => {
      const msg = err?.message || String(err || '');
      if (msg.includes('Cannot perform IP discovery - socket closed')) {
        console.warn(`⚠️ [Voice Connection] Socket UDP tertutup saat IP discovery (guild: ${guildId}).`);
      } else {
        console.warn(`⚠️ [Voice Connection] Error (guild: ${guildId}):`, msg);
      }
    });
  }
});

// ============================================================
// 24/7 VOICE WATCHDOG & SHARD AUTO-RECOVERY
// ============================================================
async function restore247Voice(guildId) {
  if (!client.stay247 || !client.stay247.has(guildId)) return;
  const config = client.stay247Settings?.get(guildId);
  if (!config || !config.enabled || !config.channelId) return;

  if (!client._voiceConnecting) client._voiceConnecting = new Set();
  if (client._voiceConnecting.has(guildId)) return;

  const guild = client.guilds.cache.get(guildId);
  if (!guild) return;

  const currentChannelId = guild.members.me?.voice?.channelId;
  const disTubeVoice = client.distube.voices.get(guildId);

  // Jika bot sudah di channel yang benar DAN dikelola oleh DisTube, tidak perlu reconnect
  if (currentChannelId === config.channelId && disTubeVoice) return;

  const channel = guild.channels.cache.get(config.channelId)
    || await guild.channels.fetch(config.channelId).catch(() => null);
  if (!channel) return;

  client._voiceConnecting.add(guildId);
  try {
    const ghostConn = getVoiceConnection(guildId);
    if (ghostConn && !disTubeVoice) {
      ghostConn.destroy();
      await new Promise(r => setTimeout(r, 400));
    }
    await client.distube.voices.join(channel);
    console.log(`🔊 [24/7 Watchdog] Berhasil menyambungkan kembali bot ke ${channel.name} (${guild.name})`);
  } catch (err) {
    console.warn(`⚠️ [24/7 Watchdog] Gagal reconnect ke ${channel.name} (${guild.name}):`, err.message);
  } finally {
    client._voiceConnecting.delete(guildId);
  }
}

async function checkAndRestoreAll247() {
  if (!client.stay247Settings || client.stay247Settings.size === 0) return;
  for (const guildId of client.stay247Settings.keys()) {
    await restore247Voice(guildId);
  }
}

// Event saat Shard resume/reconnect ke gateway Discord
client.on('shardResume', async (shardId) => {
  console.log(`📶 [Shard] Shard ${shardId} berhasil resume connection ke Discord.`);
  setTimeout(() => checkAndRestoreAll247().catch(() => { }), 3000);
});

client.on('shardReady', async (shardId) => {
  console.log(`📶 [Shard] Shard ${shardId} siap (ready).`);
  setTimeout(() => checkAndRestoreAll247().catch(() => { }), 3000);
});

// Watchdog timer: Cek dan pulihkan koneksi voice 24/7 setiap 3 menit
setInterval(() => {
  checkAndRestoreAll247().catch(() => { });
}, 3 * 60 * 1000);

// Debug logging disabled for performance

// DisTube Events
const { nowPlayingEmbed, addedToQueueEmbed, addedPlaylistEmbed, autoplayEmbed } = require('./utils/embeds');
const { createMusicControlRows } = require('./utils/musicButtons');

// Track lagu terakhir per guild untuk fitur autoplay
const lastSongPerGuild = new Map();

client.distube
  .on('playSong', async (queue, song) => {
    // Jangan kirim kartu "Sedang Diputar" jika lagu berasal dari Music Quiz (agar tidak membocorkan jawaban!)
    if (song.metadata?.isQuiz || queue.isQuiz) {
      if (queue._nowPlayingMsg) {
        queue._nowPlayingMsg.delete().catch(() => { });
        queue._nowPlayingMsg = null;
      }
      return;
    }

    // Simpan lagu yang sedang diputar sebagai "lagu terakhir" untuk autoplay
    lastSongPerGuild.set(queue.id, { name: song.name, uploader: song.uploader?.name });

    // Hapus pesan "Mencari..." dari slash command /play jika ada
    if (song.metadata?.interaction) {
      song.metadata.interaction.deleteReply().catch(() => { });
    }
    // Hapus pesan teks user (qp https://...) agar preview video hilang dan chat tetap bersih
    if (song.metadata?.message?.deletable) {
      song.metadata.message.delete().catch(() => { });
    }

    const embed = nowPlayingEmbed(song, queue);
    const rows = createMusicControlRows(queue);

    // Edit pesan NowPlaying yang sama (persistent) — simpan referensi di queue object
    if (queue._nowPlayingMsg) {
      try {
        await queue._nowPlayingMsg.edit({ embeds: [embed], components: rows });
        return;
      } catch {
        // Pesan dihapus atau tidak bisa diedit — kirim baru
        queue._nowPlayingMsg = null;
      }
    }

    // Kirim pesan baru dan simpan referensinya
    queue._nowPlayingMsg = await queue.textChannel?.send({ embeds: [embed], components: rows }).catch(() => null);
  })
  .on('addSong', (queue, song) => {
    // Jangan kirim notifikasi jika lagu berasal dari Music Quiz
    if (song.metadata?.isQuiz || queue.isQuiz) {
      return;
    }

    // Hanya tampilkan notifikasi jika lagu ditambahkan ke antrian yang SUDAH BERJALAN
    // (queue.songs.length > 1 artinya sudah ada lagu yang sedang diputar)
    if (queue.songs.length > 1) {
      queue.textChannel?.send({ embeds: [addedToQueueEmbed(song, queue)] }).catch(() => { });
    }
  })
  .on('addList', (queue, playlist) => {
    // Hanya tampilkan notifikasi jika playlist ditambahkan ke antrian yang SUDAH BERJALAN
    // (queue.songs.length > playlist.songs.length artinya ada lagu lain sebelumnya)
    if (queue.songs.length > playlist.songs.length) {
      queue.textChannel?.send({ embeds: [addedPlaylistEmbed(playlist, queue)] }).catch(() => { });
    }
  })
  .on('error', async (error, queue) => {
    console.error('DisTube Error:', error);

    const errMsg = error.message || '';
    const errLower = errMsg.toLowerCase();
    let userMsg = `❌ **Gagal memutar lagu ini.**`;

    // Circuit breaker: laporkan error
    const cbResult = circuitBreaker.recordError(errMsg);

    // Pesan error yang informatif berdasarkan jenis error
    if (circuitBreaker.isAuthError(errMsg)) {
      userMsg += `\n🍪 **YouTube membatasi bot.** Cookies mungkin expired atau terlalu banyak request.`;

      // Jika circuit breaker trip ATAU terlalu banyak error berturut → STOP queue, jangan skip
      if (cbResult.shouldStop) {
        userMsg += `\n\n${cbResult.message}`;
        userMsg += `\n⏹️ Antrian dihentikan otomatis untuk mencegah spam error.`;
        queue?.textChannel?.send(userMsg).catch(() => { });

        // Stop queue tanpa leave VC
        try {
          if (queue && queue.songs) queue.songs.length = 0;
          await queue?.stop().catch(() => { });
        } catch (_) { }
        return;
      }

      // Alert ke owner via DM (hanya sekali, saat pertama kali)
      const cbStatus = circuitBreaker.getStatus();
      if (cbStatus.consecutiveStreamErrors === 1) {
        try {
          if (!client.application.owner) await client.application.fetch();
          const owner = client.application.owner;
          const ownerId = owner?.id || owner?.members?.first()?.id;
          if (ownerId) {
            const ownerUser = await client.users.fetch(ownerId).catch(() => null);
            if (ownerUser) {
              ownerUser.send([
                `🚨 **[Bot Alert] YouTube Auth Error!**`,
                `Server: **${queue?.textChannel?.guild?.name || 'Unknown'}**`,
                `Error: \`${errMsg.slice(0, 200)}\``,
                `Cek cookies atau tunggu cooldown otomatis.`
              ].join('\n')).catch(() => { });
            }
          }
        } catch (alertErr) {
          console.warn('[Alert] Gagal kirim DM ke owner:', alertErr.message);
        }
      }
    } else if (errLower.includes('429') || errLower.includes('too many requests')) {
      userMsg += `\n⏳ YouTube membatasi request bot. Tunggu sebentar sebelum request lagu lagi.`;
    } else if (errLower.includes('video unavailable') || errLower.includes('not available')) {
      userMsg += `\n🚫 Video tidak tersedia atau diblokir di region server.`;
    } else if (errLower.includes('connect to the voice channel') || errLower.includes('voice_connect_failed')) {
      userMsg += `\n📶 Koneksi suara ke Discord gagal. Coba pindah ke voice channel lain atau ubah region voice channel.`;
    } else if (errLower.includes('age') || errLower.includes('age_restricted')) {
      userMsg += `\n🔞 Video dibatasi umur dan tidak bisa diputar.`;
    } else if (errMsg.length > 0) {
      userMsg += `\n\`${errMsg.slice(0, 150)}\``;
    }

    // Auto-skip HANYA jika bukan auth error (auth error → semua lagu berikutnya juga pasti gagal)
    if (!circuitBreaker.isAuthError(errMsg) && queue && queue.songs && queue.songs.length > 1) {
      userMsg += `\n⏩ Melanjutkan ke lagu berikutnya...`;
      try {
        await queue.skip();
      } catch (skipErr) {
        console.warn('[Error Handler] Gagal skip lagu:', skipErr.message);
      }
    }

    queue?.textChannel?.send(userMsg).catch(() => { });
  })
  .on('initQueue', (queue) => {
    const guildId = queue.textChannel?.guild?.id;
    const persistentAutoplay = client.autoplaySettings?.get(guildId) || false;
    queue.autoplay = persistentAutoplay;
    console.log(`🤖 [Autoplay] Antrean diinisialisasi untuk server: ${queue.textChannel?.guild?.name}. Autoplay: ${persistentAutoplay}`);
  })
  .on('finish', async (queue) => {
    if (typeof stopLiveProgressUpdater === 'function') {
      stopLiveProgressUpdater(queue);
    }
    // Jika sedang dalam sesi Music Quiz, abaikan notifikasi antrean selesai
    if (queue.isQuiz) return;

    // Update pesan NowPlaying — antrean selesai
    if (queue._nowPlayingMsg) {
      queue._nowPlayingMsg.edit({ embeds: [], content: '✅ **Antrean lagu telah selesai.**' }).catch(() => { });
      queue._nowPlayingMsg = null;
    }

    if (!queue.autoplay) {
      const lastUser = queue.previousSongs && queue.previousSongs.length > 0
        ? queue.previousSongs[queue.previousSongs.length - 1].user
        : null;

      if (client.stay247 && client.stay247.has(queue.textChannel?.guild?.id)) {
        const mention = lastUser ? `<@${lastUser.id}>, ` : '';
        queue.textChannel?.send(`✅ ${mention}**Antrean lagu telah selesai!** Bot tetap standby di voice channel (Mode 24/7).`);
      } else {
        queue.textChannel?.send('✅ **Antrean lagu telah selesai!** Bot akan keluar dalam 2 menit jika tidak ada lagu baru.');
        setTimeout(() => {
          if (queue.voice && !queue.playing && client.stay247 && !client.stay247.has(queue.textChannel?.guild?.id)) {
            queue.voice.leave();
            const mention = lastUser ? `<@${lastUser.id}>, ` : '';
            queue.textChannel?.send(`👋 ${mention}Bot telah keluar dari voice channel karena antrean lagu sudah habis.`);
          }
        }, 120000);
      }
    }
  })
  .on('disconnect', (queue) => {
    if (queue._stoppedByCmd) {
      queue._stoppedByCmd = false;
      if (queue._nowPlayingMsg) {
        queue._nowPlayingMsg.delete().catch(() => { });
        queue._nowPlayingMsg = null;
      }
      return;
    }
    if (queue._nowPlayingMsg) {
      queue._nowPlayingMsg.edit({ embeds: [], content: '👋 **Bot terputus dari voice channel.**' }).catch(() => { });
      queue._nowPlayingMsg = null;
    } else {
      queue.textChannel?.send('👋 **Bot terputus dari voice channel.**').catch(() => { });
    }
  })
  .on('empty', (queue) => {
    if (client.stay247 && client.stay247.has(queue.textChannel?.guild?.id)) {
      queue.textChannel?.send('🎵 **Voice channel kosong.** Bot tetap standby di sini (Mode 24/7).');
    } else {
      queue.textChannel?.send('🎵 **Voice channel kosong.** Bot akan keluar dalam 1 menit.');
      setTimeout(() => {
        const guild = queue.textChannel?.guild;
        const voiceChannel = guild?.members.me?.voice?.channel;
        if (voiceChannel && voiceChannel.members.filter(m => !m.user.bot).size === 0 && client.stay247 && !client.stay247.has(guild.id)) {
          if (queue.voice) queue.voice.leave();
          queue.textChannel?.send('👋 **Bot keluar dari voice channel karena kosong.**');
        }
      }, 60000);
    }
  });

if (!process.env.DISCORD_TOKEN) {
  console.error('❌ DISCORD_TOKEN tidak ditemukan di .env!');
  process.exit(1);
}

console.log('🤖 Logging in to Discord...');
client.login(process.env.DISCORD_TOKEN).catch(err => {
  console.error('❌ Login gagal:', err.message);
  process.exit(1);
});
