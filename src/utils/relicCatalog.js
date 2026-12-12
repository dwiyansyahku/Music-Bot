/**
 * Master Relic Catalog (368 Collectible Artifacts across 7 Tiers)
 * - TRANSCENDENT: 33 (3 existing + 30 new) — Limited 1-of-1 per Server
 * - ANCIENT:      38 (8 existing + 30 new) — Limited 1-of-1 per Server
 * - MYTHIC:       35 (5 existing + 30 new)
 * - LEGENDARY:    56 (6 existing + 50 new)
 * - EPIC:         66 (16 existing + 50 new)
 * - RARE:         68 (18 existing + 50 new)
 * - COMMON:       72 (22 existing + 50 new)
 *
 * Setiap relik memiliki warna HEX unik yang berbeda satu sama lain.
 */

function hslToInt(h, s, l) {
  const normH = ((h % 360) + 360) % 360;
  const normS = Math.max(15, Math.min(100, s)) / 100;
  const normL = Math.max(25, Math.min(82, l)) / 100;
  const k = n => (n + normH / 30) % 12;
  const a = normS * Math.min(normL, 1 - normL);
  const f = n => normL - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const r = Math.round(255 * f(0));
  const g = Math.round(255 * f(8));
  const b = Math.round(255 * f(4));
  return (r << 16) + (g << 8) + b;
}

const EXISTING_RELICS = [
  // === TRANSCENDENT (3 Existing) ===
  {
    id: 'transcendent_blade',
    tier: 'TRANSCENDENT',
    rate: 0.01,
    stars: '★★★★★★★',
    tag: '✦',
    name: 'Pedang Pemutus Realitas Genesis',
    badge: 'Genesis Creator',
    title: 'Omniverse Sovereign',
    desc: 'Pedang transenden yang ditempa dari percikan ledakan Big Bang pertama. Mampu membelah realitas multisemesta.',
    recycleStardust: 3500
  },
  {
    id: 'transcendent_orb',
    tier: 'TRANSCENDENT',
    rate: 0.01,
    stars: '★★★★★★★',
    tag: '✦',
    name: 'Bola Singularitas Tak Terhingga',
    badge: 'Infinite Luminary',
    title: 'Avatar of Creation',
    desc: 'Bola gravitasi transenden bercahaya prismatik yang menampung inti triliunan galaksi di dalam genggaman.',
    recycleStardust: 3500
  },
  {
    id: 'transcendent_wings',
    tier: 'TRANSCENDENT',
    rate: 0.01,
    stars: '★★★★★★★',
    tag: '✦',
    name: 'Sayap Cahaya Seraphim Astral',
    badge: 'Seraph of Omnipresence',
    title: 'Lord of Celestial Heavens',
    desc: 'Sayap cahaya murni pelindung surga kosmik yang melipat dimensi ruang untuk berpindah seketika.',
    recycleStardust: 3500
  },

  // === ANCIENT (8 Existing) ===
  {
    id: 'ancient_ring',
    tier: 'ANCIENT',
    rate: 0.04,
    stars: '★★★★★★',
    tag: '•',
    name: 'Cincin Keabadian Primordial',
    badge: 'Primordial Sovereign',
    title: 'The Primordial God',
    desc: 'Artefak purba yang ditempa sebelum terciptanya bintang-bintang. Memiliki gravitasi semesta mutlak.',
    recycleStardust: 1500
  },
  {
    id: 'ancient_crown',
    tier: 'ANCIENT',
    rate: 0.04,
    stars: '★★★★★★',
    tag: '•',
    name: 'Mahkota Dewa Semesta',
    badge: 'Astral Overlord',
    title: 'Lord of All Realities',
    desc: 'Mahkota kosmik yang hanya bisa disentuh oleh entitas tertinggi penguasa multisemesta.',
    recycleStardust: 1500
  },
  {
    id: 'ancient_heart',
    tier: 'ANCIENT',
    rate: 0.04,
    stars: '★★★★★★',
    tag: '•',
    name: 'Jantung Supernova Gelap',
    badge: 'Cataclysmic Entity',
    title: 'Void Destroyer',
    desc: 'Pecahan inti galaksi purba yang menyerap seluruh cahaya dan materi di sekitarnya.',
    recycleStardust: 1500
  },
  {
    id: 'ancient_grimoire',
    tier: 'ANCIENT',
    rate: 0.04,
    stars: '★★★★★★',
    tag: '•',
    name: 'Kitab Takdir Akasik',
    badge: 'Keeper of Eternity',
    title: 'Fate Architect',
    desc: 'Naskah abadi yang mencatat takdir dan garis kehidupan setiap jiwa di alam eksistensi.',
    recycleStardust: 1500
  },
  {
    id: 'ancient_spear',
    tier: 'ANCIENT',
    rate: 0.04,
    stars: '★★★★★★',
    tag: '•',
    name: 'Tombak Kehancuran Dimensi',
    badge: 'Dimension Sunderer',
    title: 'The Void Piercer',
    desc: 'Tombak primordial yang mampu menembus batas ruang dan merobek dimensi hampa mutlak.',
    recycleStardust: 1500
  },
  {
    id: 'ancient_hourglass',
    tier: 'ANCIENT',
    rate: 0.04,
    stars: '★★★★★★',
    tag: '•',
    name: 'Jam Pasir Waktu Kronos',
    badge: 'Master of Timelines',
    title: 'Eternity Weaver',
    desc: 'Jam pasir purba berisi pasir nebula emas yang mengontrol perputaran roda masa lalu dan masa depan.',
    recycleStardust: 1500
  },
  {
    id: 'ancient_chalice',
    tier: 'ANCIENT',
    rate: 0.04,
    stars: '★★★★★★',
    tag: '•',
    name: 'Cawan Nebula Purba',
    badge: 'Astral Nectar Keeper',
    title: 'Font of Immortality',
    desc: 'Cawan suci yang memuat sari pati bintang awal alam semesta pembawa berkah kehidupan abadi.',
    recycleStardust: 1500
  },
  {
    id: 'ancient_eye',
    tier: 'ANCIENT',
    rate: 0.04,
    stars: '★★★★★★',
    tag: '•',
    name: 'Mata Kebenaran Kosmik',
    badge: 'Omniscient Gaze',
    title: 'The All-Seeing God',
    desc: 'Mata pusaka purba yang menyaksikan kelahiran jutaan galaksi dan takdir seluruh eksistensi.',
    recycleStardust: 1500
  },

  // === MYTHIC (5 Existing) ===
  {
    id: 'mythic_aegis',
    tier: 'MYTHIC',
    rate: 1.5,
    stars: '★★★★★',
    tag: '•',
    name: 'Cosmic Aegis of Infinity',
    badge: 'Supreme Celestial',
    title: 'Lord of Infinity',
    desc: 'Pusaka kosmik primordial yang memancarkan energi tak terbatas.',
    recycleStardust: 500
  },
  {
    id: 'mythic_dragon',
    tier: 'MYTHIC',
    rate: 1.5,
    stars: '★★★★★',
    tag: '•',
    name: 'Aura of the Celestial Dragon',
    badge: 'Dragon Sovereign',
    title: 'Cosmic Dragon',
    desc: 'Aura naga langit legendaris yang menggetarkan seisi galaksi.',
    recycleStardust: 500
  },
  {
    id: 'mythic_vinyl',
    tier: 'MYTHIC',
    rate: 1.5,
    stars: '★★★★★',
    tag: '•',
    name: 'Genesis Vinyl of Eternity',
    badge: 'Master of Harmonies',
    title: 'Eternal Maestro',
    desc: 'Piringan hitam mitos yang memutar melodi awal mula alam semesta.',
    recycleStardust: 500
  },
  {
    id: 'mythic_scythe',
    tier: 'MYTHIC',
    rate: 1.5,
    stars: '★★★★★',
    tag: '•',
    name: 'Sabit Kematian Gerhana Kosmik',
    badge: 'Eclipse Reaper',
    title: 'Harbinger of Eclipse',
    desc: 'Sabit raksasa beraura gerhana bulan merah yang mampu memotong koneksi jiwa musuh.',
    recycleStardust: 500
  },
  {
    id: 'mythic_phoenix',
    tier: 'MYTHIC',
    rate: 1.5,
    stars: '★★★★★',
    tag: '•',
    name: 'Bulu Phoenix Abadi Surya',
    badge: 'Solar Rebirth',
    title: 'Immortal Phoenix',
    desc: 'Bulu emas abadi yang bangkit dari kobaran api inti bintang surya terpanas.',
    recycleStardust: 500
  },

  // === LEGENDARY (6 Existing) ===
  {
    id: 'legendary_excalibur',
    tier: 'LEGENDARY',
    rate: 5,
    stars: '★★★★★',
    tag: '•',
    name: 'Pedang Cahaya Bintang Excalibur',
    badge: 'Radiant Champion',
    title: 'Swordmaster of Stars',
    desc: 'Pedang suci ksatria langit berbilah kristal fajar yang memancarkan kilau harapan abadi.',
    recycleStardust: 300
  },
  {
    id: 'leg_crown',
    tier: 'LEGENDARY',
    rate: 5,
    stars: '★★★★★',
    tag: '•',
    name: 'Crown of Destiny',
    badge: 'Sultan Mpruy',
    title: 'Sovereign of Luck',
    desc: 'Mahkota takdir berbalut emas murni. Kamu mendapatkan status kehormatan legenda!',
    recycleStardust: 200
  },
  {
    id: 'leg_star',
    tier: 'LEGENDARY',
    rate: 5,
    stars: '★★★★★',
    tag: '•',
    name: 'Celestial Star Relic',
    badge: 'Bintang Takdir',
    title: 'Chosen by Cosmos',
    desc: 'Semesta tersenyum padamu! Hoki seribu tahun telah tercurahkan kepadamu.',
    recycleStardust: 200
  },
  {
    id: 'leg_excalibur',
    tier: 'LEGENDARY',
    rate: 5,
    stars: '★★★★★',
    tag: '•',
    name: 'Excalibur of the Dawn',
    badge: 'Dawnblade Master',
    title: 'Blade of Light',
    desc: 'Pedang suci fajar yang menerangi jalan menuju kejayaan dan kehormatan server.',
    recycleStardust: 200
  },
  {
    id: 'leg_phoenix',
    tier: 'LEGENDARY',
    rate: 5,
    stars: '★★★★★',
    tag: '•',
    name: 'Phoenix Flame Quill',
    badge: 'Immortal Scribe',
    title: 'Reborn Phoenix',
    desc: 'Pena berbulu burung phoenix abadi yang menorehkan sejarah abadi.',
    recycleStardust: 200
  },
  {
    id: 'leg_chrono',
    tier: 'LEGENDARY',
    rate: 5,
    stars: '★★★★★',
    tag: '•',
    name: 'Chrono Scepter',
    badge: 'Time Traveler',
    title: 'Master of Chronos',
    desc: 'Tongkat pengendali waktu yang membekukan detik-detik keberuntunganmu.',
    recycleStardust: 200
  },

  // === EPIC (16 Existing) ===
  {
    id: 'epic_orb',
    tier: 'EPIC',
    rate: 18,
    stars: '★★★★☆',
    tag: '•',
    name: 'Amethyst Crystal Orb',
    badge: 'Gacha Lord',
    title: 'Aura of Fortune',
    desc: 'Aura mistis menyelimutimu. Tingkat keberuntunganmu di atas rata-rata!',
    recycleStardust: 75
  },
  {
    id: 'epic_shield',
    tier: 'EPIC',
    rate: 18,
    stars: '★★★★☆',
    tag: '•',
    name: 'Midnight Guardian Shield',
    badge: 'Guardian Angel',
    title: 'Night Watcher',
    desc: 'Simbol ketangguhan begadang di voice channel sampai subuh tanpa henti.',
    recycleStardust: 75
  },
  {
    id: 'epic_cloak',
    tier: 'EPIC',
    rate: 18,
    stars: '★★★★☆',
    tag: '•',
    name: 'Shadow Assassin Cloak',
    badge: 'Ghost Walker',
    title: 'Silent Phantom',
    desc: 'Jubah misterius yang membuatmu bergerak lincah dan elegan di server.',
    recycleStardust: 75
  },
  {
    id: 'epic_dagger',
    tier: 'EPIC',
    rate: 18,
    stars: '★★★★☆',
    tag: '•',
    name: 'Frostfire Dagger',
    badge: 'Frost Vanguard',
    title: 'Twin Elementalist',
    desc: 'Belati bertuah es dan api yang membekukan musuh sekaligus membakarnya.',
    recycleStardust: 75
  },
  {
    id: 'epic_cyber',
    tier: 'EPIC',
    rate: 18,
    stars: '★★★★☆',
    tag: '•',
    name: 'Cyberpunk Hologram Key',
    badge: 'Netrunner Elite',
    title: 'Cyber Sovereign',
    desc: 'Kunci enkripsi hologram untuk membobol brankas rahasia dunia siber.',
    recycleStardust: 75
  },
  {
    id: 'epic_harp',
    tier: 'EPIC',
    rate: 18,
    stars: '★★★★☆',
    tag: '•',
    name: 'Thunderstorm Harp',
    badge: 'Storm Bard',
    title: 'Thunderstruck',
    desc: 'Harpa petir yang menghasilkan alunan musik berdentum dahsyat.',
    recycleStardust: 75
  },
  {
    id: 'epic_grimoire',
    tier: 'EPIC',
    rate: 18,
    stars: '★★★★☆',
    tag: '•',
    name: 'Tome of the Forgotten Eclipse',
    badge: 'Umbral Sage',
    title: 'Eclipse Scholar',
    desc: 'Buku mantra kuno yang menyingkap misteri gerhana abadi.',
    recycleStardust: 75
  },
  {
    id: 'epic_mirror',
    tier: 'EPIC',
    rate: 18,
    stars: '★★★★☆',
    tag: '•',
    name: 'Mirror of Infinite Reflections',
    badge: 'Illusion Master',
    title: 'Soul Reflector',
    desc: 'Cermin ajaib yang merefleksikan dimensi paralel tanpa batas.',
    recycleStardust: 75
  },
  {
    id: 'epic_gauntlet',
    tier: 'EPIC',
    rate: 18,
    stars: '★★★★☆',
    tag: '•',
    name: 'Titanium Gauntlet of Might',
    badge: 'Titan Breaker',
    title: 'Ironclad Juggernaut',
    desc: 'Sarung tangan titanium yang mampu menghancurkan batu meteor.',
    recycleStardust: 75
  },
  {
    id: 'epic_lantern',
    tier: 'EPIC',
    rate: 18,
    stars: '★★★★☆',
    tag: '•',
    name: 'Spectral Soul Lantern',
    badge: 'Lantern Keeper',
    title: 'Spirit Guide',
    desc: 'Lentera arwah yang memandu jiwa pengelana melintasi kabut malam.',
    recycleStardust: 75
  },
  {
    id: 'epic_mask',
    tier: 'EPIC',
    rate: 18,
    stars: '★★★★☆',
    tag: '•',
    name: 'Masquerade of the Silver Phantom',
    badge: 'Phantom Masquerade',
    title: 'Faceless Enigma',
    desc: 'Topeng perak penuh teka-teki yang menyamarkan identitas sejati pemakainya.',
    recycleStardust: 75
  },
  {
    id: 'epic_bow',
    tier: 'EPIC',
    rate: 18,
    stars: '★★★★☆',
    tag: '•',
    name: 'Windwalker Gale Bow',
    badge: 'Gale Whisperer',
    title: 'Tempest Archer',
    desc: 'Busur panah badai yang meluncurkan anak panah secepat hembusan angin topan.',
    recycleStardust: 75
  },
  {
    id: 'epic_chalice',
    tier: 'EPIC',
    rate: 18,
    stars: '★★★★☆',
    tag: '•',
    name: 'Chalice of Liquid Starlight',
    badge: 'Celestial Cupbearer',
    title: 'Starlight Alchemist',
    desc: 'Cawan pualam berisi embun cahaya bintang penenang jiwa.',
    recycleStardust: 75
  },
  {
    id: 'epic_astrolabe',
    tier: 'EPIC',
    rate: 18,
    stars: '★★★★☆',
    tag: '•',
    name: 'Ancient Brass Astrolabe',
    badge: 'Cosmic Cartographer',
    title: 'Constellation Cartographer',
    desc: 'Alat penunjuk rasi bintang antik untuk navigasi antar semesta.',
    recycleStardust: 75
  },
  {
    id: 'epic_rune',
    tier: 'EPIC',
    rate: 18,
    stars: '★★★★☆',
    tag: '•',
    name: 'Obsidian Rune of Destruction',
    badge: 'Obsidian Warlock',
    title: 'Rune Calamity',
    desc: 'Batu rune obsidian berukir aksara sihir berdaya hancur tinggi.',
    recycleStardust: 75
  },
  {
    id: 'epic_pendulum',
    tier: 'EPIC',
    rate: 18,
    stars: '★★★★☆',
    tag: '•',
    name: 'Voidwalker Echo Pendulum',
    badge: 'Void Diver',
    title: 'Echo Weaver',
    desc: 'Bandul mistis yang berayun menembus batas ruang dan waktu.',
    recycleStardust: 75
  },

  // === RARE (18 Existing) ===
  {
    id: 'rare_clover',
    tier: 'RARE',
    rate: 35,
    stars: '★★★☆☆',
    tag: '•',
    name: 'Four-Leaf Clover Token',
    badge: 'Lucky Explorer',
    title: 'Blessed Soul',
    desc: 'Jimat keberuntungan untuk menghadapi hari-hari penuh tugas dan tantangan.',
    recycleStardust: 25
  },
  {
    id: 'rare_coffee',
    tier: 'RARE',
    rate: 35,
    stars: '★★★☆☆',
    tag: '•',
    name: 'Eternal Espresso Cup',
    badge: 'Kafein Booster',
    title: 'Coffee Aficionado',
    desc: 'Secangkir kopi yang tak pernah dingin untuk menemanimu ngobrol santai.',
    recycleStardust: 25
  },
  {
    id: 'rare_gamepad',
    tier: 'RARE',
    rate: 35,
    stars: '★★★☆☆',
    tag: '•',
    name: 'Golden Gamepad Artifact',
    badge: 'Pro Gamer',
    title: 'Squad MVP',
    desc: 'Simbol pemain clutch paling andal dan berprestasi di seluruh server.',
    recycleStardust: 25
  },
  {
    id: 'rare_cassette',
    tier: 'RARE',
    rate: 35,
    stars: '★★★☆☆',
    tag: '•',
    name: 'Neon Cassette Tape',
    badge: 'Retro Vibe',
    title: 'Synthwave Nomad',
    desc: 'Kaset pita neon berisikan lagu-lagu nostalgia 80-an yang syahdu.',
    recycleStardust: 25
  },
  {
    id: 'rare_compass',
    tier: 'RARE',
    rate: 35,
    stars: '★★★☆☆',
    tag: '•',
    name: 'Starlight Compass',
    badge: 'Astral Navigator',
    title: 'Wayfarer',
    desc: 'Kompas bercahaya bintang yang selalu menuntunmu ke arah yang tepat.',
    recycleStardust: 25
  },
  {
    id: 'rare_bookmark',
    tier: 'RARE',
    rate: 35,
    stars: '★★★☆☆',
    tag: '•',
    name: 'Enchanted Bookmark',
    badge: 'Lore Keeper',
    title: 'Scholar of Whispers',
    desc: 'Pembatas buku sihir yang mengingat setiap lembar kisah server.',
    recycleStardust: 25
  },
  {
    id: 'rare_conch',
    tier: 'RARE',
    rate: 35,
    stars: '★★★☆☆',
    tag: '•',
    name: 'Whispering Conch',
    badge: 'Ocean Listener',
    title: 'Deep Sea Echo',
    desc: 'Kerang laut mistis yang membisikkan rahasia gelombang suara samudra.',
    recycleStardust: 25
  },
  {
    id: 'rare_prism',
    tier: 'RARE',
    rate: 35,
    stars: '★★★☆☆',
    tag: '•',
    name: 'Prismatic Crystal Shard',
    badge: 'Prism Weaver',
    title: 'Spectrum Artist',
    desc: 'Prisma kristal yang membiaskan cahaya redup menjadi pelangi memukau.',
    recycleStardust: 25
  },
  {
    id: 'rare_dice',
    tier: 'RARE',
    rate: 35,
    stars: '★★★☆☆',
    tag: '•',
    name: 'Enchanted Obsidian Dice',
    badge: 'Dice Gambler',
    title: 'High Roller',
    desc: 'Dadu hitam bertuah yang selalu membawa keberuntungan bagi pelemparnya.',
    recycleStardust: 25
  },
  {
    id: 'rare_magnifier',
    tier: 'RARE',
    rate: 35,
    stars: '★★★☆☆',
    tag: '•',
    name: 'Detective Brass Monocle',
    badge: 'Master Sleuth',
    title: 'Truth Seeker',
    desc: 'Kaca pembesar kuno yang menyingkap petunjuk tersembunyi.',
    recycleStardust: 25
  },
  {
    id: 'rare_quill',
    tier: 'RARE',
    rate: 35,
    stars: '★★★☆☆',
    tag: '•',
    name: 'Midnight Silver Inkpot',
    badge: 'Poet of Shadows',
    title: 'Ink Scribe',
    desc: 'Tempat tinta perak berisi cairan hitam berkilau untuk menulis puisi malam.',
    recycleStardust: 25
  },
  {
    id: 'rare_fossil',
    tier: 'RARE',
    rate: 35,
    stars: '★★★☆☆',
    tag: '•',
    name: 'Amber Trilobite Fossil',
    badge: 'Fossil Hunter',
    title: 'Ancient Paleontologist',
    desc: 'Fosil trilobita purba yang terperangkap sempurna di dalam getah ambar.',
    recycleStardust: 25
  },
  {
    id: 'rare_hourglass',
    tier: 'RARE',
    rate: 35,
    stars: '★★★☆☆',
    tag: '•',
    name: 'Miniature Sand Hourglass',
    badge: 'Sand Watcher',
    title: 'Patience Virtuoso',
    desc: 'Jam pasir kecil berisi butiran pasir emas penanda kesabaran.',
    recycleStardust: 25
  },
  {
    id: 'rare_feather',
    tier: 'RARE',
    rate: 35,
    stars: '★★★☆☆',
    tag: '•',
    name: 'Gilded Falcon Feather',
    badge: 'Falcon Talon',
    title: 'Sky Wanderer',
    desc: 'Bulu elang berlapis emas simbol kebebasan di angkasa.',
    recycleStardust: 25
  },
  {
    id: 'rare_crystal',
    tier: 'RARE',
    rate: 35,
    stars: '★★★☆☆',
    tag: '•',
    name: 'Glowing Quartz Geode',
    badge: 'Gemstone Crafter',
    title: 'Mineral Whisperer',
    desc: 'Geoda kuarsa alami yang memancarkan pendaran cahaya lembut.',
    recycleStardust: 25
  },
  {
    id: 'rare_telescope',
    tier: 'RARE',
    rate: 35,
    stars: '★★★☆☆',
    tag: '•',
    name: 'Pocket Brass Telescope',
    badge: 'Sky Scout',
    title: 'Horizon Watcher',
    desc: 'Teropong saku kuningan untuk memandang batas cakrawala.',
    recycleStardust: 25
  },
  {
    id: 'rare_bell',
    tier: 'RARE',
    rate: 35,
    stars: '★★★☆☆',
    tag: '•',
    name: 'Windchime of Harmony',
    badge: 'Zen Master',
    title: 'Serene Melodist',
    desc: 'Genta angin yang berdentang merdu saat tertiup angin sepoi-sepoi.',
    recycleStardust: 25
  },
  {
    id: 'rare_map',
    tier: 'RARE',
    rate: 35,
    stars: '★★★☆☆',
    tag: '•',
    name: 'Old Parchment Treasure Map',
    badge: 'Trailblazer',
    title: 'Fortune Seeker',
    desc: 'Peta harta karun usang bertanda silang merah penuh misteri.',
    recycleStardust: 25
  },

  // === COMMON (22 Existing) ===
  {
    id: 'com_fishbone',
    tier: 'COMMON',
    rate: 40.45,
    stars: '★★☆☆☆',
    tag: '•',
    name: 'Mysterious Fish Bone',
    badge: null,
    title: null,
    desc: 'Hanya tulang sisa makan siang. Jangan patah arang, coba lagi besok!',
    recycleStardust: 10
  },
  {
    id: 'com_sock',
    tier: 'COMMON',
    rate: 40.45,
    stars: '★★☆☆☆',
    tag: '•',
    name: 'Vintage Cozy Sock',
    badge: null,
    title: null,
    desc: 'Wangi-wangi nostalgia. Lumayan untuk menghangatkan malam di kamar.',
    recycleStardust: 10
  },
  {
    id: 'com_paper',
    tier: 'COMMON',
    rate: 40.45,
    stars: '★★☆☆☆',
    tag: '•',
    name: 'Lucky Fortune Paper',
    badge: null,
    title: null,
    desc: 'Catatan kecil bertuliskan: "Hari esok pasti akan jauh lebih cerah!"',
    recycleStardust: 10
  },
  {
    id: 'com_coin',
    tier: 'COMMON',
    rate: 40.45,
    stars: '★★☆☆☆',
    tag: '•',
    name: 'Rusty Copper Coin',
    badge: null,
    title: null,
    desc: 'Koin tembaga kuno berkarat. Bisa dilebur menjadi Stardust murni!',
    recycleStardust: 10
  },
  {
    id: 'com_tea',
    tier: 'COMMON',
    rate: 40.45,
    stars: '★★☆☆☆',
    tag: '•',
    name: 'Warm Green Tea Cup',
    badge: null,
    title: null,
    desc: 'Secangkir teh hijau hangat yang menenangkan pikiran setelah lelah beraktivitas.',
    recycleStardust: 10
  },
  {
    id: 'com_lint',
    tier: 'COMMON',
    rate: 40.45,
    stars: '★★☆☆☆',
    tag: '•',
    name: 'Pocket Lint of Wisdom',
    badge: null,
    title: null,
    desc: 'Gumpalan benang di kantong celana. Katanya membawa hoki tersembunyi.',
    recycleStardust: 10
  },
  {
    id: 'com_donut',
    tier: 'COMMON',
    rate: 40.45,
    stars: '★★☆☆☆',
    tag: '•',
    name: 'Half-Eaten Donut',
    badge: null,
    title: null,
    desc: 'Donat cokelat meses yang tersisa separuh. Masih manis dan renyah kok!',
    recycleStardust: 10
  },
  {
    id: 'com_battery',
    tier: 'COMMON',
    rate: 40.45,
    stars: '★★☆☆☆',
    tag: '•',
    name: 'Pixelated Battery',
    badge: null,
    title: null,
    desc: 'Baterai 8-bit tua dengan sisa daya 1%. Masih bisa dipakai nyalakan lampu senter.',
    recycleStardust: 10
  },
  {
    id: 'com_tape',
    tier: 'COMMON',
    rate: 40.45,
    stars: '★★☆☆☆',
    tag: '•',
    name: 'Duct Tape of Destiny',
    badge: null,
    title: null,
    desc: 'Lakban serbaguna yang mampu merekatkan hubungan yang hampir retak.',
    recycleStardust: 10
  },
  {
    id: 'com_duck',
    tier: 'COMMON',
    rate: 40.45,
    stars: '★★☆☆☆',
    tag: '•',
    name: 'Squeaky Rubber Duck',
    badge: null,
    title: null,
    desc: 'Bebek karet kuning berbunyi kwek-kwek untuk teman curhat dan debugging.',
    recycleStardust: 10
  },
  {
    id: 'com_pencil',
    tier: 'COMMON',
    rate: 40.45,
    stars: '★★☆☆☆',
    tag: '•',
    name: 'Sharpened Wooden Pencil',
    badge: null,
    title: null,
    desc: 'Pensil kayu runcing 2B. Siap dipakai untuk mencatat ide cemerlang.',
    recycleStardust: 10
  },
  {
    id: 'com_stapler',
    tier: 'COMMON',
    rate: 40.45,
    stars: '★★☆☆☆',
    tag: '•',
    name: 'Mini Blue Stapler',
    badge: null,
    title: null,
    desc: 'Hekter kecil warna biru. Selalu setia merapikan lembaran kertas yang berserakan.',
    recycleStardust: 10
  },
  {
    id: 'com_eraser',
    tier: 'COMMON',
    rate: 40.45,
    stars: '★★☆☆☆',
    tag: '•',
    name: 'Scented Strawberry Eraser',
    badge: null,
    title: null,
    desc: 'Penghapus wangi stroberi yang manis. Menghapus kesalahan tanpa bekas.',
    recycleStardust: 10
  },
  {
    id: 'com_button',
    tier: 'COMMON',
    rate: 40.45,
    stars: '★★☆☆☆',
    tag: '•',
    name: 'Loose Mother-of-Pearl Button',
    badge: null,
    title: null,
    desc: 'Kancing kemeja kulit kerang yang terlepas. Mengkilap saat terkena cahaya.',
    recycleStardust: 10
  },
  {
    id: 'com_keychain',
    tier: 'COMMON',
    rate: 40.45,
    stars: '★★☆☆☆',
    tag: '•',
    name: 'Fuzzy Dice Keychain',
    badge: null,
    title: null,
    desc: 'Gantungan kunci dadu berbulu lembut untuk kunci loker atau kamar.',
    recycleStardust: 10
  },
  {
    id: 'com_origami',
    tier: 'COMMON',
    rate: 40.45,
    stars: '★★☆☆☆',
    tag: '•',
    name: 'Folded Origami Crane',
    badge: null,
    title: null,
    desc: 'Bangau kertas lipat buatan tangan simbol doa dan harapan baik.',
    recycleStardust: 10
  },
  {
    id: 'com_sticker',
    tier: 'COMMON',
    rate: 40.45,
    stars: '★★☆☆☆',
    tag: '•',
    name: 'Peeling Hologram Sticker',
    badge: null,
    title: null,
    desc: 'Stiker hologram lawas yang ujungnya mulai mengelupas.',
    recycleStardust: 10
  },
  {
    id: 'com_mug',
    tier: 'COMMON',
    rate: 40.45,
    stars: '★★☆☆☆',
    tag: '•',
    name: 'Cracked Ceramic Mug',
    badge: null,
    title: null,
    desc: 'Cangkir keramik retak sedikit tapi masih setia menemani kopi pagi.',
    recycleStardust: 10
  },
  {
    id: 'com_marble',
    tier: 'COMMON',
    rate: 40.45,
    stars: '★★☆☆☆',
    tag: '•',
    name: 'Swirly Glass Marble',
    badge: null,
    title: null,
    desc: 'Kelereng kaca bermotif pusaran warna warni kenangan masa kecil.',
    recycleStardust: 10
  },
  {
    id: 'com_yarn',
    tier: 'COMMON',
    rate: 40.45,
    stars: '★★☆☆☆',
    tag: '•',
    name: 'Tangled Red Yarn',
    badge: null,
    title: null,
    desc: 'Gulungan benang wol merah yang sedikit kusut tapi hangat.',
    recycleStardust: 10
  },
  {
    id: 'com_paperclip',
    tier: 'COMMON',
    rate: 40.45,
    stars: '★★☆☆☆',
    tag: '•',
    name: 'Twisted Silver Paperclip',
    badge: null,
    title: null,
    desc: 'Klip kertas perak yang dibengkokkan jadi hiasan kawat sederhana.',
    recycleStardust: 10
  },
  {
    id: 'com_pebble',
    tier: 'COMMON',
    rate: 40.45,
    stars: '★★☆☆☆',
    tag: '•',
    name: 'Smooth River Pebble',
    badge: null,
    title: null,
    desc: 'Batu kerikil sungai halus yang nyaman digenggam di telapak tangan.',
    recycleStardust: 10
  }
];

function buildTierItems(tier, rate, stars, tag, recycleStardust, prefix, entries) {
  return entries.map(([name, badge, title, desc], idx) => ({
    id: `${prefix}_${String(idx + 1).padStart(2, '0')}`,
    tier,
    rate,
    stars,
    tag,
    name,
    badge: badge || null,
    title: title || null,
    desc,
    recycleStardust
  }));
}

// === +30 NEW TRANSCENDENT RELICS ===
const NEW_TRANSCENDENT = buildTierItems(
  'TRANSCENDENT',
  0.01,
  '★★★★★★★',
  '✦',
  3500,
  'trans_n',
  [
    ['Singgasana Kosmik Genesis Alpha', 'Alpha Monarch', 'Sovereign of First Light', 'Takhta bercahaya putih-cyan yang berdiri di atas titik awal terciptanya ruang dan waktu.'],
    ['Jubah Nebulosa Omniversal', 'Omniversal Weaver', 'Master of Infinite Threads', 'Jubah transenden yang ditenun dari benang takdir miliaran semesta paralel.'],
    ['Cincin Kebenaran Absolut', 'Absolute Arbiter', 'Keeper of Cosmic Law', 'Cincin mutlak yang menyelaraskan hukum fisika di seluruh dimensi eksistensi.'],
    ['Kristal Jantung Awal Semesta', 'Core Awakening', 'Heart of the Cosmos', 'Inti kristal murni yang berdenyut seirama dengan napas kelahiran bintang pertama.'],
    ['Mahkota Bintang Kembar Eon', 'Eon Crowned', 'Emperor of Dual Suns', 'Mahkota transenden bertatahkan dua matahari purba yang tak pernah padam.'],
    ['Tongkat Penggaris Dimensi Nol', 'Zero Point Sage', 'Architect of Nothingness', 'Tongkat kekuasaan yang mampu menulis ulang koordinat dimensi dari titik nol.'],
    ['Lonceng Kebangkitan Astral', 'Astral Herald', 'Voice Beyond Stars', 'Dentangannya menembus kehampaan ruang hampa dan membangunkan konstelasi tertidur.'],
    ['Perisai Aegis Multisemesta', 'Bastion of Realms', 'Shield of the Multiverse', 'Perisai energi prismatik yang menahan hantaman supernova paling dahsyat.'],
    ['Pena Penulis Takdir Primordial', 'Prime Chronicler', 'Scribe of Existence', 'Setiap goresan tintanya melahirkan garis waktu baru di kitab semesta.'],
    ['Teropong Mata Infiniti', 'Infinity Seer', 'Gazer of All Futures', 'Lensa kosmik yang melihat seribu kemungkinan masa depan dalam satu kedipan.'],
    ['Genta Harmoni Galaksi', 'Galactic Resonator', 'Conductor of Spheres', 'Menghasilkan simfoni gravitasi yang menjaga keseimbangan orbit planet-planet.'],
    ['Pedang Kilat Fajar Kekal', 'Eternal Dawnblade', 'Wielder of Genesis', 'Bilah cahaya keemasan-biru yang membelah kabut kegelapan abadi.'],
    ['Kalung Tetesan Embun Surga', 'Celestial Dew', 'Blessed of the Heavens', 'Butiran cahaya cair suci yang memulihkan energi kehidupan yang nyaris sirna.'],
    ['Kompas Arah Tak Terbatas', 'Boundless Pathfinder', 'Navigator of Infinity', 'Jarum kompas bercahaya astral yang selalu menunjuk jalan menuju kejayaan sejati.'],
    ['Cermin Dimensi Cakrawala', 'Horizon Mirror', 'Reflection of Eternity', 'Memantulkan bayangan sejati jiwa dan melipatgandakan aura penggunanya.'],
    ['Bara Api Penciptaan Agung', 'Genesis Flame', 'Keeper of First Fire', 'Nyala api biru kosmik yang tidak membakar raga melainkan memurnikan jiwa.'],
    ['Kunci Gerbang Surga Ketujuh', 'Seventh Keybearer', 'Guardian of the Gate', 'Kunci kristal bercahaya tujuh warna pembuka portal menuju alam transenden.'],
    ['Batu Penjuru Langit Kosmik', 'Sky Keystone', 'Pillar of Creation', 'Monolit melayang mini yang menjaga keutuhan struktur langit semesta.'],
    ['Seruling Angin Primordial', 'Wind of Origin', 'Chanter of Cosmos', 'Tiupannya memanggil badai bintang lembut yang menyapu segala rintangan.'],
    ['Gelang Gravitasi Quasar', 'Quasar Sovereign', 'Master of Pulsars', 'Gelang energi berkecepatan cahaya dari pusat lubang hitam bercahaya paling terang.'],
    ['Lentera Penuntun Jiwa Abadi', 'Soul Illuminator', 'Beacon of Eternity', 'Sinarnya menuntun para pengembara dimensi melewati lorong waktu tanpa batas.'],
    ['Tombak Meteorit Parallaks', 'Parallax Lancer', 'Striker Across Time', 'Serangannya tiba lebih dulu sebelum gerakan tangan terlihat oleh mata fana.'],
    ['Piringan Bintang Zenith', 'Zenith Star', 'Apex of Heavens', 'Cakram emas-cyan yang berputar di titik puncak tertinggi langit semesta.'],
    ['Piala Berkah Keabadian', 'Eternal Chalice', 'Cupbearer of Gods', 'Menampung nektar kosmik yang memberi ketenangan batin dan fokus sempurna.'],
    ['Topeng Sang Pengamat Tunggal', 'Sole Observer', 'Witness of Realities', 'Topeng bercahaya bintang bagi mereka yang mengamati tarian galaksi dari kejauhan.'],
    ['Rantai Penjaga Ruang Waktu', 'Chrono Warden', 'Binder of Epochs', 'Rantai cahaya suci yang mengikat retakan dimensi agar tidak runtuh.'],
    ['Sarung Tangan Pembentuk Nebula', 'Nebula Shaper', 'Creator of Worlds', 'Mampu menggenggam awan debu bintang dan membentuknya menjadi gugus rasi baru.'],
    ['Kitab Rahasia Kosmos Putih', 'White Cosmos Sage', 'Keeper of Pure Lore', 'Lembaran cahaya murni berisi kebijaksanaan paling awal sebelum kegelapan ada.'],
    ['Sayap Malaikat Aurora Borealis', 'Aurora Seraph', 'Dancer of Polar Skies', 'Sayap tipis berendar aurora tujuh warna yang berkilau indah di malam abadi.'],
    ['Segel Agung Penguasa Omega', 'Omega Sealbearer', 'Master of the End', 'Segel transenden terakhir yang menandai puncak tertinggi kekuasaan di server.']
  ]
);

// === +30 NEW ANCIENT RELICS ===
const NEW_ANCIENT = buildTierItems(
  'ANCIENT',
  0.04,
  '★★★★★★',
  '•',
  1500,
  'anc_n',
  [
    ['Trisula Samudra Kosmik', 'Abyssal Emperor', 'Ruler of Astral Seas', 'Trisula purba bercahaya nila yang mengendalikan pasang surut samudra nebula.'],
    ['Mahkota Gerhana Bulan Darah', 'Crimson Sovereign', 'Lord of Blood Moon', 'Mahkota perak gelap yang bersinar terang saat bulan merah berada di puncaknya.'],
    ['Jubah Kabut Void Abadi', 'Void Phantom', 'Walker of the Abyss', 'Jubah gelap bertabur debu bintang yang membuat pemakainya tak tersentuh serangan.'],
    ['Bola Petir Badai Purba', 'Storm Primordial', 'Tempest Deity', 'Bola energi petir ungu yang menyimpan amukan badai jutaan tahun silam.'],
    ['Pedang Besi Bintang Jatuh', 'Starfall Knight', 'Forger of Meteors', 'Ditempa dari inti meteor pertama yang jatuh ke tanah para dewa kuno.'],
    ['Cermin Takdir Kelam', 'Shadow Seer', 'Prophet of Dusk', 'Memperlihatkan bayangan masa lalu yang terlupakan dan rahasia takdir kuno.'],
    ['Amulet Jantung Naga Purba', 'Ancient Wyrm', 'Heir of Dragons', 'Batu delima raksasa yang masih menyimpan detak jantung hangat naga pertama.'],
    ['Belati Pemecah Ruang Hampa', 'Rift Assassin', 'Slicer of Void', 'Bilahan obsidian tipis yang meninggalkan retakan dimensi di setiap ayunan.'],
    ['Tongkat Sihir Pohon Dunia', 'Worldtree Elder', 'Keeper of Roots', 'Ranting suci dari pohon kehidupan pertama yang tidak pernah layu dimakan zaman.'],
    ['Lonceng Pemanggil Badai Surya', 'Solar Herald', 'Caller of Flares', 'Suaranya memicu ledakan badai matahari yang menerangi kegelapan galaksi.'],
    ['Perisai Batu Monolit Kuno', 'Ancient Bastion', 'Unbreakable Pillar', 'Perisai berat berukir rune tua yang tidak tergores oleh senjata fana mana pun.'],
    ['Kalung Matahari Tengah Malam', 'Midnight Sun', 'Bearer of Paradox', 'Benda mustahil yang memancarkan sinar matahari hangat di tengah malam pekat.'],
    ['Genta Kristal Keheningan', 'Silent Arbiter', 'Master of Stillness', 'Sekali berdentang, seluruh kebisingan dunia mereda menjadi kedamaian mutlak.'],
    ['Sarung Tangan Penghancur Bulan', 'Moonbreaker', 'Titan of Crater', 'Artefak berat para raksasa langit yang konon mampu meretakkan bulan kuno.'],
    ['Kunci Brankas Waktu Hilang', 'Lost Vaultkeeper', 'Finder of Eras', 'Membuka pintu ruang rahasia tempat arsip peradaban kuno disimpan aman.'],
    ['Pena Bulu Gagak Kosmik', 'Raven Chronicler', 'Scribe of Shadows', 'Bulu gagak raksasa berwarna ungu metalik pengukir sejarah malam.'],
    ['Panah Cahaya Konstelasi', 'Starlight Archer', 'Hunter of Constellations', 'Anak panah energi murni yang melesat lurus mengikuti garis rasi bintang.'],
    ['Topeng Penjaga Kuil Purba', 'Temple Guardian', 'Watcher of Ruins', 'Topeng perunggu emas milik penjaga gerbang kuil langit yang terlupakan.'],
    ['Batu Rune Api Abadi', 'Eternal Ember', 'Flame Keeper', 'Batu lava mengkristal yang tetap berpijar merah meski direndam es kutub.'],
    ['Terompet Perang Para Titan', 'Titan Trumpeter', 'Awakener of Giants', 'Suara menggelegarnya membangkitkan semangat juang seribu prajurit bayangan.'],
    ['Cawan Embun Malam Abadi', 'Nightdew Keeper', 'Alchemist of Dusk', 'Cawan kristal hitam berisi embun bintang yang memberi ketajaman pikiran.'],
    ['Kompas Pelayar Awan Langit', 'Skyfarer Captain', 'Helm of Clouds', 'Digunakan oleh para kapten kapal terbang zaman kuno menembus badai langit.'],
    ['Sabuk Kekuatan Raksasa Langit', 'Sky Giant', 'Strength of Old', 'Ikat pinggang logam astral yang melipatgandakan ketahanan fisik pemiliknya.'],
    ['Kristal Gema Masa Lalu', 'Echo Keeper', 'Listener of Ages', 'Menyimpan suara dan tawa para legenda zaman purba di dalam rongganya.'],
    ['Tongkat Penghakim Bintang', 'Star Judge', 'Arbiter of Fate', 'Tongkat keadilan langit yang menimbang kehormatan setiap pejuang arena.'],
    ['Gelang Api Ungu Kuno', 'Violet Flame', 'Dancer of Ash', 'Gelang berkobar api ungu misterius yang membakar keraguan dalam hati.'],
    ['Lentera Kabut Perbatasan', 'Borderline Guide', 'Ferryman of Mist', 'Lentera tua dengan nyala api biru dingin penerang jalan antar dunia.'],
    ['Piringan Waktu Gerhana', 'Eclipse Disc', 'Turner of Ages', 'Cakram batu berukir siklus matahari dan bulan yang memutar nasib baik.'],
    ['Tombak Es Kutub Semesta', 'Absolute Zero', 'Frost Sovereign', 'Tombak kristal bening bersuhu nol mutlak yang membekukan waktu di ujungnya.'],
    ['Segel Takdir Raja Kuno', 'Ancient King', 'Heir of First Crown', 'Stempel kerajaan pertama yang konon berdiri sebelum era peradaban manusia.']
  ]
);

// === +30 NEW MYTHIC RELICS ===
const NEW_MYTHIC = buildTierItems(
  'MYTHIC',
  1.5,
  '★★★★★',
  '•',
  500,
  'myth_n',
  [
    ['Mahkota Bintang Kutub Utara', 'Polaris Crown', 'Guiding Star', 'Mahkota kristal perak yang memancarkan sinar penunjuk arah di langit malam.'],
    ['Pedang Naga Api Crimson', 'Crimson Wyrm', 'Dragonblade Master', 'Bilah pedang bergerigi yang dialiri hawa panas nafas naga merah.'],
    ['Jubah Bulu Burung Surga', 'Heavenly Plume', 'Sky Sovereign', 'Jubah ringan berkilau warna-warni yang membuat langkah secepat angin.'],
    ['Cincin Meteorit Hitam', 'Meteorite Lord', 'Forged in Orbit', 'Cincin padat dari pecahan meteor besi murni yang jatuh di puncak gunung.'],
    ['Perisai Refleksi Bulan Purnama', 'Fullmoon Shield', 'Lunar Protector', 'Perisai bundar cemerlang yang memantulkan energi sihir lawan ke langit.'],
    ['Harpa Senar Cahaya Emas', 'Golden Bard', 'Maestro of Light', 'Alat musik surgawi yang setiap petikannya memancarkan ketenangan jiwa.'],
    ['Tongkat Es Abadi Glasilia', 'Glacial Sage', 'Queen of Frost', 'Tongkat berujung kristal salju abadi yang menciptakan badai salju lembut.'],
    ['Kalung Taring Serigala Langit', 'Fenrir Fang', 'Alpha of Wolves', 'Taring suci serigala penjaga bulan simbol keberanian tanpa rasa takut.'],
    ['Belati Racun Zamrud Mitos', 'Emerald Viper', 'Shadow Striker', 'Belati hijau berkilau yang sangat lincah dan tepat sasaran dalam duel.'],
    ['Sayap Kegelapan Gagak Mitos', 'Mythic Raven', 'Lord of Midnight', 'Sepasang sayap bulu hitam berkilau biru yang melesat senyap di kegelapan.'],
    ['Palu Petir Sang Dewa Guntur', 'Thunder Hammer', 'Storm Striker', 'Palu tempur kokoh yang mengundang sambaran petir setiap kali diayunkan.'],
    ['Lentera Kunang-Kunang Abadi', 'Eternal Firefly', 'Light in Dark', 'Wadah kaca sihir berisi ribuan kunang-kunang cahaya bintang yang menari.'],
    ['Topeng Rubah Ekor Sembilan', 'Kitsune Spirit', 'Trickster Sovereign', 'Topeng porselen berukir api biru milik roh rubah legendaris penjaga kuil.'],
    ['Busur Cahaya Fajar Keemasan', 'Golden Bow', 'Dawn Sniper', 'Busur melengkung anggun dengan tali panah terbuat dari benang cahaya.'],
    ['Kitab Nyanyian Para Malaikat', 'Choir of Angels', 'Sacred Singer', 'Manuskrip kuno berisi partitur melodi surgawi yang menenangkan badai.'],
    ['Sarung Tangan Cakar Singa Emas', 'Golden Lion', 'Pride Commander', 'Pelindung tangan berhiaskan kepala singa yang meningkatkan kekuatan pukulan.'],
    ['Jam Saku Roda Takdir', 'Fate Clockwork', 'Master of Gears', 'Jam saku mekanik rumit bertatahkan rubi yang menghitung detik kejayaan.'],
    ['Bola Kristal Ramalan Nebula', 'Nebula Oracle', 'Seer of Fate', 'Bola kaca ungu pekat berisi pusaran awan galaksi mini yang berputar pelan.'],
    ['Cawan Darah Anggur Surgawi', 'Celestial Vintage', 'Feast Sovereign', 'Piala anggur bangsawan langit berukir daun emas yang tak pernah kosong.'],
    ['Tombak Penembus Awan Hitam', 'Cloudpiercer', 'Sky Lancer', 'Tombak panjang ramping yang mampu membelah awan badai dengan satu tusukan.'],
    ['Genta Perak Pemanggil Hujan', 'Silver Raincaller', 'Mist Harmonist', 'Suara lembutnya menurunkan hujan sejuk pembawa kesegaran dan berkah.'],
    ['Segel Ksatria Meja Bundar', 'Roundtable Knight', 'Honor Bound', 'Medali kehormatan para ksatria penjaga kebenaran dan keadilan server.'],
    ['Kipas Angin Bulu Merak Emas', 'Golden Peacock', 'Graceful Noble', 'Kipas bangsawan yang mengibaskan angin sepoi penuh aura karisma.'],
    ['Batu Jiwa Pelangi Prismatic', 'Prismatic Soul', 'Keeper of Hues', 'Permata langka yang berkilau dalam tujuh spektrum cahaya sekaligus.'],
    ['Pedang Katana Sakura Mitos', 'Sakura Blade', 'Petal Swordsman', 'Katana tajam yang menebarkan kelopak bunga sakura bercahaya di setiap tebasan.'],
    ['Medalion Keseimbangan Yin Yang', 'Cosmic Balance', 'Harmony Master', 'Liontin kuno penyatu energi terang dan gelap dalam harmoni sempurna.'],
    ['Teropong Pelayaran Bintang', 'Star Captain', 'Astral Sailor', 'Instrumen emas navigasi antarbintang bagi penjelajah langit sejati.'],
    ['Mahkota Daun Laurel Kejayaan', 'Triumph Crown', 'Undefeated Victor', 'Rangkaian daun emas simbol kemenangan mutlak di arena pertarungan.'],
    ['Keris Pusaka Naga Langit', 'Sky Dragon Kris', 'Archipelago Legend', 'Senjata pusaka berlekuk indah tempaan empu langit bercahaya biru.'],
    ['Kristal Hati Bintang Kejora', 'Morningstar Heart', 'Herald of Dawn', 'Permata biru muda jernih yang bersinar paling terang sebelum matahari terbit.']
  ]
);

// === +50 NEW LEGENDARY RELICS ===
const NEW_LEGENDARY = buildTierItems(
  'LEGENDARY',
  5,
  '★★★★★',
  '•',
  200,
  'leg_n',
  [
    ['Pedang Kembar Fajar Senja', 'Twin Blade', 'Dusk & Dawn Knight', 'Sepasang pedang serasi yang memadukan cahaya pagi dan hangatnya senja.'],
    ['Mahkota Raja Padang Pasir', 'Desert Sultan', 'Lord of Dunes', 'Mahkota emas tua berhiaskan batu pirus simbol kejayaan oase kuno.'],
    ['Perisai Singa Perak', 'Silver Lion', 'Vanguard Defender', 'Perisai baja perak berukir kepala singa gagah penjaga gerbang utama.'],
    ['Busur Pemburu Bulan Sabit', 'Crescent Hunter', 'Moonlight Archer', 'Busur ramping berbentuk bulan sabit yang akurat di malam gelap.'],
    ['Tongkat Rubi Api Magma', 'Magma Mage', 'Pyromancer King', 'Tongkat kayu eboni dengan permata rubi merah membara di puncaknya.'],
    ['Jubah Bangsawan Kerajaan', 'Royal Noble', 'Duke of Cosmos', 'Jubah beludru mewah bersulam benang emas peninggalan keluarga kerajaan.'],
    ['Cincin Zamrud Hutan Abadi', 'Forest Warden', 'Emerald Guardian', 'Cincin hijau jernih yang memancarkan aura kesuburan dan ketenangan alam.'],
    ['Topi Kapten Bajak Laut Emas', 'Pirate Admiral', 'King of Seven Seas', 'Topi trikorn berlis emas milik kapten kapal legendaris penguasa lautan.'],
    ['Lentera Kristal Aurora', 'Aurora Keeper', 'Light Wanderer', 'Lentera berbingkai perak yang memancarkan cahaya hijau-biru menenangkan.'],
    ['Palu Tempa Kurcaci Agung', 'Master Smith', 'Forge Sovereign', 'Palu besi legendaris yang digunakan untuk menempa ribuan senjata terbaik.'],
    ['Kalung Safir Laut Dalam', 'Sapphire Tide', 'Ocean Baron', 'Kalung batu safir biru tua seindah kedalaman samudra yang tenang.'],
    ['Kacamata Penjelajah Waktu', 'Time Explorer', 'Steampunk Legend', 'Kacamata kuningan berlensa ganda peninggalan penjelajah lintas era.'],
    ['Belati Bayangan Bulan Baru', 'Newmoon Blade', 'Night Stalker', 'Belati baja hitam mengkilap tanpa pantulan cahaya sedikitpun.'],
    ['Piala Kemenangan Arena Emas', 'Arena Champion', 'Gladiator King', 'Piala berat berlapis emas murni hadiah utama turnamen antar bangsa.'],
    ['Gitar Listrik Petir Neon', 'Neon Rockstar', 'Stage Legend', 'Gitar ikonik yang menghasilkan distorsi memukau di setiap panggung server.'],
    ['Kompas Emas Sang Penakluk', 'Grand Conqueror', 'World Explorer', 'Kompas berukir peta dunia kuno penuntun jalan ekspedisi legendaris.'],
    ['Sayap Mekanik Steampunk', 'Clockwork Wing', 'Sky Engineer', 'Sayap kuningan penuh roda gigi presisi tinggi untuk terbang di atas awan.'],
    ['Topeng Emas Penari Malam', 'Golden Dancer', 'Midnight Noble', 'Topeng pesta topeng kerajaan berukir motif matahari dan bintang emas.'],
    ['Tombak Ksatria Pengawal Suci', 'Sacred Lancer', 'Paladin Vanguard', 'Tombak panjang bercahaya putih pelindung benteng suci server.'],
    ['Kitab Hukum Para Raja', 'Royal Jurist', 'Keeper of Order', 'Buku bersampul kulit emas berisi catatan kebijaksanaan para pemimpin besar.'],
    ['Sabuk Juara Tinju Kosmik', 'Cosmic Boxer', 'Heavyweight Champ', 'Sabuk kulit bertatahkan berlian simbol kekuatan tak tertandingi.'],
    ['Mikrofon Emas Penyiar Agung', 'Golden Voice', 'Voice Sovereign', 'Mikrofon klasik berbalut emas yang membuat suara jernih memikat hati.'],
    ['Helm Perang Spartan Legendaris', 'Spartan Hero', 'Shield Wall Leader', 'Helm perunggu berbulu merah milik komandan legiun tak kenal mundur.'],
    ['Cincin Berlian Cahaya Pagi', 'Morning Diamond', 'Beacon of Hope', 'Cincin bermata berlian murni yang membiaskan kilau fajar keemasan.'],
    ['Kapak Perang Viking Utara', 'Viking Jarl', 'Frost Axe Master', 'Kapak bermata ganda berukir aksara Nordik simbol keberanian sejati.'],
    ['Piano Kristal Miniatur Ajaib', 'Crystal Pianist', 'Virtuoso Maestro', 'Kotak musik piano kaca transparan yang memainkan sonata terindah.'],
    ['Bulu Sayap Garuda Emas', 'Golden Garuda', 'Nusantara Legend', 'Sehelai bulu keemasan lambang kegagahan, kesetiaan, dan kehormatan.'],
    ['Piringan Vinyl Emas Platinum', 'Platinum DJ', 'Sound Legend', 'Penghargaan musik tertinggi untuk lagu-lagu paling berkesan sepanjang masa.'],
    ['Teleskop Observatorium Kuno', 'Star Gazer', 'Royal Astronomer', 'Teleskop kuningan berukir rasi zodiak untuk memantau bintang jatuh.'],
    ['Kunci Kota Tua Kebijaksanaan', 'City Keeper', 'Grand Mayor', 'Kunci simbolis kehormatan dari gerbang kota metropolis paling megah.'],
    ['Pedang Rapier Perak Bangsawan', 'Silver Duelist', 'Fencing Master', 'Pedang tusuk ringan super cepat dengan gagang perak berukir bunga.'],
    ['Batu Opal Api Pelangi', 'Fire Opalist', 'Gem Sovereign', 'Batu permata langka dengan kilau api oranye dan hijau yang memikat.'],
    ['Suling Bambu Pendekar Angin', 'Bamboo Swordsman', 'Wandering Hero', 'Suling sederhana di tangan pendekar besar yang alunannya menghentikan pertikaian.'],
    ['Lencana Kehormatan Jenderal', 'Five-Star General', 'War Tactician', 'Medali bintang lima yang hanya diberikan kepada ahli strategi terbaik.'],
    ['Gelang Emas Naga Timur', 'Eastern Dragon', 'Jade Monarch', 'Gelang emas bermotif naga melingkar pembawa wibawa dan hoki besar.'],
    ['Jam Meja Marmer Abadi', 'Marble Chrono', 'Timeless Noble', 'Jam antik dari batu pualam putih berjarum emas yang berdetak presisi.'],
    ['Buku Harian Sang Penjelajah', 'Grand Journal', 'Lore Master', 'Catatan lengkap perjalanan melintasi tujuh benua dan seribu lautan.'],
    ['Perisai Es Kristal Utara', 'North Frost', 'Glacier Knight', 'Perisai bening sekuat baja dari es purba puncak gunung tertinggi.'],
    ['Sarung Tangan Ksatria Putih', 'White Paladin', 'Pure Heart', 'Pelindung tangan baja putih mengkilap simbol janji perlindungan.'],
    ['Cawan Kristal Ruby Kerajaan', 'Ruby Goblet', 'Royal Host', 'Gelas upacara perjamuan agung bertatahkan enam permata merah delima.'],
    ['Kipas Sutra Naga Emas', 'Dragon Fan', 'Silk Aristocrat', 'Kipas lipat sutra merah berlukiskan naga emas terbang menembus awan.'],
    ['Dadu Emas Keberuntungan Raja', 'Golden Gambler', 'High Stakes King', 'Sepasang dadu emas murni yang selalu berhenti di angka terbaik.'],
    ['Lonceng Kuil Gunung Suci', 'Temple Bell', 'Peace Bringer', 'Lonceng perunggu kecil pengingat ketenangan di tengah hiruk-pikuk dunia.'],
    ['Batu Karang Mutiara Ratu Laut', 'Sea Queen', 'Pearl Sovereign', 'Mutiara hitam besar bersinar pelangi dari dasar palung laut paling dalam.'],
    ['Panah Emas Dewa Asmara', 'Golden Cupid', 'Heart Keeper', 'Anak panah bersayap emas pembawa kehangatan persahabatan di komunitas.'],
    ['Mahkota Bunga Teratai Emas', 'Golden Lotus', 'Enlightened One', 'Hiasan kepala berbentuk kelopak teratai emas simbol kebijaksanaan.'],
    ['Rantai Jam Saku Bangsawan', 'Gentleman Lord', 'Victorian Legend', 'Aksesori klasik berkelas tinggi penanda ketepatan waktu dan wibawa.'],
    ['Bumerang Kayu Bertuah Emas', 'Sky Boomerang', 'Returning Ace', 'Senjata lempar berukir emas yang selalu kembali tepat ke genggaman pemiliknya.'],
    ['Lampu Minyak Jin Keberuntungan', 'Genie Master', 'Wish Granter', 'Lampu kuningan antik mengkilap yang konon menyimpan tiga harapan emas.'],
    ['Pena Emas Penulis Legenda', 'Legend Author', 'Story Weaver', 'Pena berujung emas murni untuk menuliskan kisah kejayaanmu sendiri.']
  ]
);

// === +50 NEW EPIC RELICS ===
const NEW_EPIC = buildTierItems(
  'EPIC',
  18,
  '★★★★☆',
  '•',
  75,
  'epic_n',
  [
    ['Kristal Lembayung Senja', 'Twilight Mage', 'Violet Dreamer', 'Batu kristal ungu kemerahan yang berkilau lembut saat matahari terbenam.'],
    ['Pedang Katana Baja Hitam', 'Black Blade', 'Night Ronin', 'Katana seimbang dengan bilah gelap elegan andalan para pendekar malam.'],
    ['Headset Studio Neon Ungu', 'Audioholic', 'Beat Producer', 'Perangkat audio beresolusi tinggi untuk menikmati setiap ketukan musik.'],
    ['Cincin Perak Bulan Sabit', 'Silver Moon', 'Lunar Scout', 'Cincin ramping berukir bulan sabit kecil dengan batu permata biru pucat.'],
    ['Jubah Hujan Sihir Pelangi', 'Storm Walker', 'Rain Chaser', 'Jubah tahan badai yang berkilauan warna pelangi saat terkena air hujan.'],
    ['Tombak Pendek Penjaga Hutan', 'Forest Guard', 'Woodland Ranger', 'Tombak ringan berujung daun perak simbol pelindung alam rimba.'],
    ['Gantungan Kunci Kristal Siber', 'Cyber Key', 'Digital Explorer', 'Chip transparan bercahaya neon tanda keanggotaan elit dunia digital.'],
    ['Buku Mantra Elemental Air', 'Water Mage', 'Tide Caster', 'Manuskrip berisi teknik pengendalian ombak dan kabut dingin.'],
    ['Belati Tulang Naga Muda', 'Drake Fang', 'Hunt Initiate', 'Belati tajam berukir rapi kebanggaan para pemburu petualang tangguh.'],
    ['Kacamata Hitam Detektif Kota', 'Noir Sleuth', 'City Detective', 'Kacamata ikonik para penyelidik misteri jalanan di malam hari.'],
    ['Tamborin Cahaya Festival', 'Festival Star', 'Rhythm Maker', 'Alat musik perkusi penuh pita warna yang memeriahkan suasana pesta.'],
    ['Batu Giok Hijau Keberuntungan', 'Jade Carrier', 'Harmony Seeker', 'Batu giok halus berukir simbol panjang umur dan kelancaran rezeki.'],
    ['Sarung Tangan Tinju Kulit Merah', 'Crimson Boxer', 'Ring Fighter', 'Sarung tangan latih tanding berbahan kulit asli penuh semangat juang.'],
    ['Lentera Kertas Terbang Malam', 'Lantern Flyer', 'Wish Sender', 'Lentera merah hangat yang membawa doa-doa baik terbang tinggi ke langit.'],
    ['Kompas Jarum Biru Magnetik', 'Magnetic Scout', 'North Finder', 'Kompas presisi dengan jarum bercahaya fosfor untuk navigasi malam.'],
    ['Topi Beret Pelukis Senja', 'Sunset Painter', 'Canvas Artist', 'Topi seniman klasik dengan noda cat warna-warni tanda kreativitas tinggi.'],
    ['Piala Perak Turnamen Komunitas', 'Silver Winner', 'Tournament Ace', 'Trofi mengkilap bukti kerja keras dan sportivitas di arena lomba.'],
    ['Botol Ramuan Energi Biru', 'Mana Sipper', 'Potion Crafter', 'Botol kaca mungil berisi cairan biru berkilau penyegar semangat instan.'],
    ['Helm Sepeda Balap Aerodinamis', 'Speed Rider', 'Velocity Ace', 'Pelindung kepala futuristik untuk melaju kencang melampaui batas angin.'],
    ['Batu Meteor Kecil Bermagnet', 'Star Fragment', 'Orbit Collector', 'Pecahan batu luar angkasa hitam yang terasa hangat saat digenggam.'],
    ['Seruling Perak Peri Hutan', 'Forest Flutist', 'Melody Whisperer', 'Menghasilkan nada tinggi yang jernih seperti gemericik air pegunungan.'],
    ['Perisai Kayu Oak Berlapis Besi', 'Ironwood Guard', 'Town Defender', 'Perisai kuat dari kayu ek tua yang diperkuat paku keling baja.'],
    ['Kartu Tarot Bintang Harapan', 'Star Reader', 'Arcana Student', 'Kartu bergambar benang emas yang melambangkan optimisme dan masa depan cerah.'],
    ['Sepatu Lari Bertenaga Pegas', 'Spring Runner', 'Dash Expert', 'Sepatu olahraga ringan dengan bantalan empuk untuk langkah super cepat.'],
    ['Cangkir Porselen Naga Biru', 'Porcelain Host', 'Tea Connoisseur', 'Cangkir teh halus buatan pengrajin keramik klasik dengan motif naga biru.'],
    ['Gembok Rahasia Baja Tahan Karat', 'Vault Keeper', 'Secret Holder', 'Gembok kombinasi tiga angka penjaga kotak harta karun pribadi.'],
    ['Kamera Analog Lensa Klasik', 'Film Photographer', 'Moment Catcher', 'Kamera retro pengabadi setiap kenangan indah bersama teman-teman server.'],
    ['Kalung Rantai Perak Minimalis', 'Silver Link', 'Urban Stylist', 'Aksesori bersih dan modern yang cocok dipadukan dengan gaya apa saja.'],
    ['Mikrofon Podcast Meja Studio', 'Podcaster Pro', 'Story Host', 'Mikrofon kondensor andalan saat mengisi acara ngobrol santai di voice.'],
    ['Pedang Kayu Latihan Samurais', 'Dojo Master', 'Bokken Disciple', 'Pedang kayu ek padat bertuah untuk melatih fokus, disiplin, dan ketenangan.'],
    ['Tas Ransel Ekspedisi Gunung', 'Summit Climber', 'Peak Seeker', 'Tas tangguh tahan air teman setia mendaki puncak tertinggi.'],
    ['Lampu Meja Neon Bulan Purnama', 'Moon Lamp', 'Night Thinker', 'Lampu cetak 3D berbentuk bulan yang memancarkan cahaya hangat di meja kerja.'],
    ['Senter Taktis Cahaya Terang', 'Path Illuminator', 'Cave Scout', 'Senter aluminium berkekuatan tinggi penembus kabut malam pekat.'],
    ['Gasing Besi Penyeimbang Energi', 'Spinning Ace', 'Balance Toy', 'Gasing presisi yang mampu berputar lama dengan tenang di atas meja.'],
    ['Dompet Kulit Pengembara Tua', 'Road Merchant', 'Coin Keeper', 'Dompet kulit coklat terawat tempat menyimpan token dan koin langka.'],
    ['Jam Tangan Kronograf Olahraga', 'Chrono Athlete', 'Time Keeper', 'Jam tangan tangguh tahan air dengan pengukur waktu akurat sampai milidetik.'],
    ['Lencana Klub Malam Begadang', 'Night Owl', '3AM Regular', 'Tanda pengenal resmi bagi mereka yang paling setia menemani obrolan larut malam.'],
    ['Kipas Meja Angin Sejuk Retro', 'Breeze Keeper', 'Chill Master', 'Kipas logam kecil berwarna mint yang menjaga kepala tetap dingin saat bermain.'],
    ['Topeng Kucing Festival Musim Panas', 'Neko Festival', 'Summer Spirit', 'Topeng plastik lukis tangan penuh keceriaan dari pasar malam musim panas.'],
    ['Kotak Musik Melodi Hujan', 'Rainy Melody', 'Nostalgia Soul', 'Kotak kayu kecil pemutar nada lembut yang menenangkan di hari hujan.'],
    ['Papan Catur Kayu Jati Ukir', 'Chess Tactician', 'Grand Strategist', 'Set catur ukiran tangan melambangkan kecerdasan taktis dan kesabaran.'],
    ['Kaos Oversize Edisi Terbatas', 'Streetwear Icon', 'Trend Setter', 'Pakaian santai berbahan katun tebal dengan desain grafis artistik.'],
    ['Gelang Kulit Kepang Pengembara', 'Wanderer Band', 'Free Spirit', 'Gelang kasual berlapis pengait baja tahan karat penuh kenangan perjalanan.'],
    ['Pena Kaligrafi Tinta Emas', 'Gold Calligrapher', 'Art Scribe', 'Pena berujung runcing untuk menulis undangan dan surat penting bergaya klasik.'],
    ['Botol Minum Termos Baja', 'Hydration Hero', 'Camp Steward', 'Menjaga air tetap dingin es atau hangat sempurna selama 24 jam penuh.'],
    ['Bantal Leher Awan Lembut', 'Cloud Sleeper', 'Comfort King', 'Bantal empuk berbentuk awan yang nyaman digunakan saat mendengarkan musik.'],
    ['Magnet Kulkas Peta Dunia', 'Globe Trotter', 'Pin Collector', 'Koleksi suvenir miniatur dari berbagai kota indah di seluruh penjuru bumi.'],
    ['Sapu Tangan Sutra Bordir Awal', 'Silk Monogram', 'Neat Noble', 'Kain halus berbordir huruf inisial emas tanda kehalusan budi pekerti.'],
    ['Keyboard Mekanik Switch Tactile', 'Keycap Enthusiast', 'Clack Master', 'Papan ketik responsif bersuara merdu sahabat terbaik saat mengetik cepat.'],
    ['Buku Sketsa Kertas Tebal', 'Sketch Wanderer', 'Line Artist', 'Buku gambar berisi sketsa bangunan fantasi dan desain relik impian.']
  ]
);

// === +50 NEW RARE RELICS ===
const NEW_RARE = buildTierItems(
  'RARE',
  35,
  '★★★☆☆',
  '•',
  25,
  'rare_n',
  [
    ['Gelang Manik Bintang Laut', 'Ocean Friend', 'Beach Comber', 'Gelang sederhana berhias manik kerang biru peninggalan liburan pantai.'],
    ['Cangkir Matcha Keramik Hijau', 'Matcha Lover', 'Tea Whisker', 'Mangkuk teh hijau bubuk hangat beraroma menenangkan untuk sore hari.'],
    ['Lencana Kucing Hitam Beruntung', 'Black Cat', 'Lucky Charm', 'Pin enamel lucu bergambar kucing hitam membawa semanggi berdaun empat.'],
    ['Kaset Pita Mixtape 90-an', '90s Kid', 'Tape Collector', 'Kompilasi lagu pop dan rock terbaik masa lalu penuh kenangan manis.'],
    ['Batu Kecubung Kecil Alami', 'Amethyst Finder', 'Crystal Novice', 'Kristal ungu mentah temuan sungai yang berkilau saat terkena sinar matahari.'],
    ['Buku Saku Tebak-Tebakan Seru', 'Joke Master', 'Mood Lifter', 'Buku kecil berisi seribu lelucon receh pencair suasana di ruang obrolan.'],
    ['Gantungan Kunci Miniatur Gitar', 'Strum Fan', 'Acoustic Soul', 'Gantungan logam mini berbentuk gitar akustik bagi pencinta musik santai.'],
    ['Senter Genggam Dinamo Putar', 'Eco Scout', 'Dynamo Starter', 'Senter ramah lingkungan yang menyala cukup dengan memutar tuas tangan.'],
    ['Penghapus Karet Bentuk Astronot', 'Space Student', 'Orbit Dreamer', 'Penghapus lucu bergaya antariksawan yang menghiasi meja belajar.'],
    ['Stiker Glow in the Dark Bintang', 'Star Ceiling', 'Night Dreamer', 'Kumpulan bintang plastik yang berpijar hijau lembut saat lampu dimatikan.'],
    ['Koin Perak Tahun Antik', 'Coin Collector', 'Numismatist', 'Koin perak lama berkilau redup yang ditemukan di laci meja tua.'],
    ['Tatakan Gelas Kayu Pinus', 'Wood Crafter', 'Cozy Host', 'Alas gelas beraroma kayu alami melindungi meja dari bekas air dingin.'],
    ['Klip Kertas Emas Pita Kecil', 'Neat Planner', 'Desk Organizer', 'Penjepit dokumen berkilau rapi untuk menyusun jadwal acara harian.'],
    ['Bola Kaca Salju Miniatur Kota', 'Snowglobe Keeper', 'Winter Soul', 'Bola kaca berisi salju buatan yang turun perlahan saat digoyangkan.'],
    ['Penanda Halaman Magnetik Awan', 'Cloud Reader', 'Page Holder', 'Pembatas buku bermagnet yang tidak mudah terjatuh dari halaman novel.'],
    ['Sarung Tangan Rajut Hangat', 'Winter Knitter', 'Cozy Hands', 'Sarung tangan wol lembut buatan tangan untuk menghadapi malam berangin.'],
    ['Kacamata Baca Bingkai Bulat', 'Bookworm', 'Quiet Scholar', 'Kacamata bergaya klasik teman setia membaca cerita hingga tengah malam.'],
    ['Botol Kaca Pasir Pantai Warna', 'Sand Artist', 'Shore Memory', 'Botol mungil berisi lapisan pasir warna-warni dari pantai tropis.'],
    ['Cermin Saku Lipat Bermotif Bunga', 'Floral Mirror', 'Style Watcher', 'Cermin kecil praktis bermotif lukisan bunga sakura yang anggun.'],
    ['Peluit Wasit Logam Nyaring', 'Fair Referee', 'Game Keeper', 'Peluit stainless steel mengkilap penanda dimulainya permainan seru.'],
    ['Gunting Lipat Mini Praktis', 'Pocket Crafter', 'Handy Helper', 'Alat pemotong mini serbaguna yang aman dilipat masuk ke dalam kantong.'],
    ['Pita Pembungkus Kado Satin', 'Gift Wrapper', 'Kind Giver', 'Gulungan pita merah mengkilap untuk mempercantik hadiah bagi sahabat.'],
    ['Kartu Pos Pemandangan Pegunungan', 'Postcard Fan', 'Valley Sender', 'Kartu pos bergambar kabut pagi di lembah hijau nan asri dan sejuk.'],
    ['Dadu Kayu 6 Sisi Buatan Tangan', 'Board Gamer', 'Tabletop Pal', 'Dadu kayu jati ringan berujung tumpul sahabat permainan papan malam.'],
    ['Kotak Bekal Kayu Bento', 'Lunch Artist', 'Bento Maker', 'Wadah makanan rapi bersekat kayu yang menjaga rasa hidangan tetap segar.'],
    ['Bunga Kering Lavender Harum', 'Lavender Soul', 'Calm Keeper', 'Seikat lavender ungu kering beraroma lembut pengantar tidur nyenyak.'],
    ['Pin Enamel Pesawat Kertas', 'Paper Pilot', 'Sky Dreamer', 'Pin putih bersih simbol impian tinggi yang melayang bebas di udara.'],
    ['Kunci Pas Mini Gantungan Tas', 'Mini Mechanic', 'Fixer Pal', 'Alat perkakas mini untuk mengencangkan baut kecil kapan saja dibutuhkan.'],
    ['Cangkir Enamel Kemah Klasik', 'Campfire Pal', 'Trail Camper', 'Cangkir putih bergaris biru teman minum cokelat panas di depan api unggun.'],
    ['Batu Kerikil Bergambar Hati', 'Heart Stone', 'Warm Friend', 'Batu sungai alami dengan guratan garis menyerupai bentuk hati yang unik.'],
    ['Tali Sepatu Neon Bercahaya', 'Neon Runner', 'Night Jogger', 'Tali sepatu cerah mencolok yang tetap terlihat jelas di jalanan malam.'],
    ['Pensil Warna Ajaib Pelangi', 'Rainbow Drawer', 'Color Crafter', 'Satu batang pensil dengan ujung grafit beraneka warna dalam satu goresan.'],
    ['Dompet Koin Kanvas Bermotif', 'Coin Pouch', 'Market Goer', 'Kantong kecil beritsleting kuat tempat menyimpan recehan berharga.'],
    ['Kipas Lipat Bambu Polos', 'Bamboo Breeze', 'Summer Pal', 'Kipas tradisional ringan yang praktis dibawa saat cuaca sedang terik.'],
    ['Jam Pasir 3 Menit Teh Seduh', 'Tea Timer', 'Brew Master', 'Pengukur waktu akurat agar seduhan teh hitam terasa pas dan tidak pahit.'],
    ['Lonceng Kecil Kalung Kucing', 'Bell Ringer', 'Kitty Friend', 'Berbunyi ting-ting nyaring dan menggemaskan setiap kali tersentuh jari.'],
    ['Buku Catatan Kulit Saku', 'Pocket Notes', 'Idea Catcher', 'Buku tulis mini kertas bergaris untuk mencatat ide lagu atau lirik dadakan.'],
    ['Sendok Kayu Madu Alami', 'Honey Dipper', 'Sweet Tooth', 'Sendok berulir klasik untuk menuangkan madu bunga liar ke atas roti bakar.'],
    ['Lilin Aromaterapi Vanila Hangat', 'Candle Keeper', 'Cozy Room', 'Lilin kecil beraroma manis vanila yang menciptakan suasana ruang santai.'],
    ['Kunci Loker Antik Nomor Tujuh', 'Lucky Seven', 'Locker Keeper', 'Kunci kuningan tua bertuliskan angka 7 yang konon selalu membawa keberuntungan.'],
    ['Peta Rute Transportasi Kota', 'Metro Rider', 'City Navigator', 'Peta saku penuh garis warna rute kereta melintasi sudut kota ramai.'],
    ['Kain Lap Kacamata Mikrofiber', 'Clear Vision', 'Lens Cleaner', 'Kain super lembut bergambar galaksi untuk menjaga layar selalu bersih.'],
    ['Bola Pingpong Bintang Tiga', 'Pingpong Ace', 'Spin Player', 'Bola tenis meja ringan berpantulan tinggi andalan duel olahraga santai.'],
    ['Stempel Kayu Cap Jempol Bagus', 'Stamp Approval', 'Cheer Giver', 'Stempel bertinta merah cerah untuk memberi tanda setuju pada ide keren.'],
    ['Mainan Yoyo Kayu Klasik', 'Yoyo Trickster', 'Spin Novice', 'Mainan nostalgia berbahan kayu halus yang bisa melakukan trik berputar.'],
    ['Gelang Karet Festival Musik', 'Concert Goer', 'Live Fan', 'Tanda masuk konser kenangan malam penuh nyanyian bersama teman.'],
    ['Kotak Kacamata Keras Bermotif', 'Case Keeper', 'Safe Carrier', 'Pelindung kokoh bermotif retro menjaga lensa tetap aman di dalam tas.'],
    ['Tumbuhan Sukulen Mini dalam Pot', 'Desk Gardener', 'Green Thumb', 'Tanaman mungil tahan banting penghias sudut meja komputer yang sejuk.'],
    ['Bola Karet Pantul Warna Kosmik', 'Bouncy Star', 'Playful Spirit', 'Bola kecil bermotif nebula yang memantul super tinggi ke segala arah.'],
    ['Label Bagasi Kulit Petualang', 'Travel Tagger', 'Flight Ready', 'Penanda koper bergaya klasik siap menemani perjalanan liburan berikutnya.']
  ]
);

// === +50 NEW COMMON RELICS ===
const NEW_COMMON = buildTierItems(
  'COMMON',
  40.45,
  '★★☆☆☆',
  '•',
  10,
  'com_n',
  [
    ['Tutup Botol Soda Bergigi', null, null, 'Koleksi tutup botol logam lawas yang ditemukan di dasar laci meja.'],
    ['Karet Gelang Merah Kuat', null, null, 'Benda kecil paling dicari saat butuh mengikat bungkus camilan sore.'],
    ['Sedotan Kertas Belang Biru', null, null, 'Sedotan ramah lingkungan yang sedikit basah tapi masih berfungsi baik.'],
    ['Struk Belanja Minimarket Panjang', null, null, 'Kertas panjang berisi daftar jajanan malam yang entah kenapa masih disimpan.'],
    ['Sendok Plastik Es Krim Kayu', null, null, 'Sendok kecil sisa menikmati es krim cokelat di hari yang terik.'],
    ['Kertas Lipat Bungkus Permen', null, null, 'Kertas foil mengkilap yang dilipat rapi menjadi bentuk bintang mungil.'],
    ['Baterai Jam Dinding Setengah Habis', null, null, 'Masih cukup kuat menggerakkan jarum detik sedikit lebih lambat.'],
    ['Isi Ulang Tinta Pulpen Biru', null, null, 'Tabung tinta plastik cadangan yang lupa dimasukkan ke badan pulpen.'],
    ['Jepitan Jemuran Kayu Kecil', null, null, 'Jepitan sederhana yang juga asyik dimainkan sambil melamun.'],
    ['Koin Logam Seratus Rupiah Kuno', null, null, 'Uang receh mengkilap kenangan jajan gorengan sepulang sekolah.'],
    ['Tisu Saku Motif Awan', null, null, 'Satu bungkus tisu kering penyelamat saat meja mendadak ketumpahan teh.'],
    ['Tusuk Gigi Bambu Bersih', null, null, 'Benda mungil berguna sehabis makan malam bersama teman-teman.'],
    ['Kertas Catatan Tempel Kuning', null, null, 'Sticky note bertuliskan pengingat: "Jangan lupa minum air putih!"'],
    ['Kancing Cadangan Kemeja Putih', null, null, 'Kancing plastik kecil di dalam plastik bening bawaan baju baru.'],
    ['Bungkus Teh Celup Melati', null, null, 'Kantong kertas harum yang baru saja diseduh dengan air hangat.'],
    ['Batu Koral Taman Berwarna Putih', null, null, 'Batu hias taman kecil yang licin dan sejuk saat disentuh jari.'],
    ['Pecahan Cangkang Telur Lukis', null, null, 'Sisa proyek kerajinan tangan waktu kecil yang masih tampak lucu.'],
    ['Tali Rafia Gulungan Pendek', null, null, 'Potongan tali plastik merah yang selalu muncul saat mengikat kardus.'],
    ['Penggaris Plastik Bening 15cm', null, null, 'Penggaris pendek sedikit retak di sudut yang masih lurus garisannya.'],
    ['Korek Api Kayu Batang Tunggal', null, null, 'Sebatang kayu korek belum menyala yang terselip di kotak saku.'],
    ['Bola Kapas Putih Lembut', null, null, 'Gumpalan kapas bersih empuk seperti awan mini di telapak tangan.'],
    ['Kantong Silika Gel Pengering', null, null, 'Paket kecil bertuliskan "Jangan Dimakan" dari dalam kotak sepatu baru.'],
    ['Label Harga Baju Tertinggal', null, null, 'Kartu karton tebal yang lupa digunting saat pertama kali memakai jaket.'],
    ['Serutan Pensil Plastik Mini', null, null, 'Rautan mungil warna hijau yang selalu menumpahkan serbuk kayu.'],
    ['Biji Kopi Panggang Tunggal', null, null, 'Satu butir biji kopi arabika harum yang jatuh di meja kedai.'],
    ['Kulit Kacang Tanah Kosong', null, null, 'Sisa camilan saat begadang menonton pertandingan seru semalam.'],
    ['Jepitan Rambut Hitam Sederhana', null, null, 'Penjepit kecil yang entah bagaimana selalu hilang lalu ditemukan lagi.'],
    ['Potongan Puzzle Hilang Satu', null, null, 'Satu keping gambar langit biru yang tak pernah ditemukan pasangannya.'],
    ['Kertas Kado Bekas Lipatan', null, null, 'Lembaran bermotif garis warna yang masih bisa dipakai untuk sampul buku.'],
    ['Paku Payung Kepala Merah', null, null, 'Pin papan mading untuk menempelkan poster jadwal piket mingguan.'],
    ['Gantungan Baju Kawat Bengkok', null, null, 'Hanger tipis yang ujungnya sedikit melengkung tapi tetap kuat.'],
    ['Sabun Batang Hotel Mungil', null, null, 'Sabun wangi berukuran mini sisa menginap saat perjalanan jauh.'],
    ['Kabel Karet Pengikat Earphone', null, null, 'Perekat kecil supaya kabel audio di tas tidak kusut melingkar.'],
    ['Sumpit Bambu Sekali Pakai', null, null, 'Sepasang sumpit mulus yang masih terbungkus kertas rapi.'],
    ['Kartu Nama Kedai Mie Ayam', null, null, 'Kartu promosi tempat makan favorit dengan catatan nomor pesan antar.'],
    ['Bunga Kertas Warna Merah Muda', null, null, 'Hiasan pesta ulang tahun kecil yang jatuh terselip di sudut sofa.'],
    ['Kertas Pembatas Buku Kasir', null, null, 'Potongan kertas tipis yang dipakai darurat menandai halaman bacaan.'],
    ['Tutup Pulpen Hilang Badannya', null, null, 'Tutup plastik biru yang entah di mana pulpen pasangannya sekarang berada.'],
    ['Ring Besi Gantungan Kunci Polos', null, null, 'Lingkaran kawat tipis siap menampung kunci rumah atau gantungan baru.'],
    ['Biji Ketapang Kering Pantai', null, null, 'Biji tanaman pesisir berbentuk unik yang terbawa angin ke pinggir jalan.'],
    ['Kertas Resep Masakan Robek', null, null, 'Setengah catatan cara membuat nasi goreng spesial ala anak kos.'],
    ['Pelindung Sudut Buku Plastik', null, null, 'Segitiga bening kecil agar ujung sampul buku catatan tidak tertekuk.'],
    ['Peniti Kecil Perak Mengkilap', null, null, 'Penolong setia dalam situasi darurat ketika kancing baju tiba-tiba lepas.'],
    ['Kaos Kaki Tunggal Tak Berpasangan', null, null, 'Entah ke mana pasangannya pergi setelah keluar dari mesin cuci.'],
    ['Sisa Kapur Tulis Putih Patah', null, null, 'Potongan pendek kapur papan tulis berdebu kenangan ruang kelas.'],
    ['Spons Cuci Piring Baru Kuning', null, null, 'Busa lembut bersih belum dipakai yang nyaman diremas-remas.'],
    ['Penutup Lensa Kamera Plastik', null, null, 'Tutup plastik hitam sederhana penjaga kaca agar bebas dari debu.'],
    ['Kertas Nota Laundry Kemarin', null, null, 'Bukti pengambilan baju bersih wangi yang siap diambil sore nanti.'],
    ['Daun Kering Bentuk Bintang', null, null, 'Sehelai daun musim kemarau renyah yang indah urat-uratnya.'],
    ['Kotak Korek Api Kosong Berlukis', null, null, 'Kotak kardus mungil bermotif klasik tempat menyimpan kancing atau manik.']
  ]
);

const RAW_GACHA_ITEMS = [
  ...EXISTING_RELICS.filter(i => i.tier === 'TRANSCENDENT'),
  ...NEW_TRANSCENDENT,
  ...EXISTING_RELICS.filter(i => i.tier === 'ANCIENT'),
  ...NEW_ANCIENT,
  ...EXISTING_RELICS.filter(i => i.tier === 'MYTHIC'),
  ...NEW_MYTHIC,
  ...EXISTING_RELICS.filter(i => i.tier === 'LEGENDARY'),
  ...NEW_LEGENDARY,
  ...EXISTING_RELICS.filter(i => i.tier === 'EPIC'),
  ...NEW_EPIC,
  ...EXISTING_RELICS.filter(i => i.tier === 'RARE'),
  ...NEW_RARE,
  ...EXISTING_RELICS.filter(i => i.tier === 'COMMON'),
  ...NEW_COMMON
];

/**
 * Berikan warna HEX yang dijamin 100% unik dan berbeda untuk setiap relik.
 * Menggunakan distribusi Golden Angle (137.508 deg) + penyesuaian S/L per tier + anti-collision Set.
 */
function assignUniqueColors(items) {
  const usedColors = new Set();

  const tierStyle = {
    TRANSCENDENT: { sMin: 82, sSpan: 18, lMin: 60, lSpan: 16, hueOffset: 180 },
    ANCIENT:      { sMin: 75, sSpan: 22, lMin: 48, lSpan: 18, hueOffset: 270 },
    MYTHIC:       { sMin: 78, sSpan: 20, lMin: 48, lSpan: 18, hueOffset: 325 },
    LEGENDARY:    { sMin: 76, sSpan: 22, lMin: 46, lSpan: 18, hueOffset: 42 },
    EPIC:         { sMin: 62, sSpan: 26, lMin: 45, lSpan: 18, hueOffset: 255 },
    RARE:         { sMin: 55, sSpan: 28, lMin: 44, lSpan: 20, hueOffset: 195 },
    COMMON:       { sMin: 24, sSpan: 34, lMin: 46, lSpan: 22, hueOffset: 15 }
  };

  return items.map((item, idx) => {
    const st = tierStyle[item.tier] || tierStyle.COMMON;
    let hue = (st.hueOffset + idx * 137.50776405) % 360;
    const sat = st.sMin + ((idx * 17) % (st.sSpan + 1));
    const light = st.lMin + ((idx * 13) % (st.lSpan + 1));

    let color = hslToInt(hue, sat, light);
    let safety = 0;
    while ((usedColors.has(color) || color === 0) && safety < 2000) {
      hue = (hue + 2.37) % 360;
      const altL = st.lMin + ((idx + safety) % (st.lSpan + 8));
      color = hslToInt(hue, sat, altL);
      safety++;
    }
    if (usedColors.has(color) || color === 0) {
      // Ultimate guaranteed fallback stepping integer
      color = 0x101010 + idx * 4321;
      while (usedColors.has(color)) color += 1;
    }

    usedColors.add(color);
    return {
      ...item,
      color
    };
  });
}

const GACHA_ITEMS = assignUniqueColors(RAW_GACHA_ITEMS);

module.exports = {
  GACHA_ITEMS
};
