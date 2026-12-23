// Fun Chat — naya halka server (purana Vibeo server app se hataya gaya).
// Bina kisi badi library ke: sirf Node.js ke andar wale hisse.
// Login sirf Google + Gmail OTP. Guest ka koi server account nahi banta.
// Data ek JSON file me rehta hai (DB_PATH). Bade scale par database
// lagega — deploy guide me saaf likha hai, jhootha daava nahi.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

const PORT = process.env.PORT || 8080;
// Render free par app folder har redeploy par reset hota hai — isiliye
// ID details ud jate the. Persistent disk laga ho (/var/data) to data
// wahi rakho; DB_PATH env se apni jagah bhi de sakte ho.
const DB_PATH = process.env.DB_PATH ||
  (fs.existsSync('/var/data') ? '/var/data/fun-chat-data.json'
    : path.join(__dirname, 'data.json'));
const JWT_SECRET = process.env.JWT_SECRET || '';
const ADMIN_KEY = process.env.ADMIN_KEY || '';
const GOOGLE_WEB_CLIENT_ID = process.env.GOOGLE_WEB_CLIENT_ID || '';
const BREVO_API_KEY = process.env.BREVO_API_KEY || '';
const EMAIL_FROM = process.env.EMAIL_FROM || '';
const ASSET_BASE_URL = (process.env.ASSET_BASE_URL || '').replace(/\/$/, '');
// Voice (LiveKit): teeno env server par hi rehte hain, app me kabhi
// nahi. User khud Render Environment me dalega, chat/photo me nahi.
// Free Build plan: 5,000 participant-minute/month, 100 ek sath
// connection — limit khatm to awaaz band, bill nahi aata.
const LIVEKIT_URL = (process.env.LIVEKIT_URL || '').replace(/\/$/, '');
const LIVEKIT_API_KEY = process.env.LIVEKIT_API_KEY || '';
const LIVEKIT_API_SECRET = process.env.LIVEKIT_API_SECRET || '';
const livekitConfigured = () =>
  !!(LIVEKIT_URL && LIVEKIT_API_KEY && LIVEKIT_API_SECRET);
// Vibeo wale hi LiveKit project se takrao na ho, isliye alag naam.
const livekitRoomName = (roomId) => `funchat-${roomId}`;
function livekitJwt(claims) {
  const head = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
    .toString('base64url');
  const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const sig = crypto.createHmac('sha256', LIVEKIT_API_SECRET)
    .update(`${head}.${body}`).digest('base64url');
  return `${head}.${body}.${sig}`;
}
// Seat par baitha + mic on = bol sakta hai (sirf microphone).
// Bina seat / mic band = sirf sun sakta hai.
function mintVoiceToken(room, user) {
  const seat = room.seats.find((s) => s.userId === user.id);
  const canPublish = !!(seat && !seat.isMuted);
  const now = Math.floor(Date.now() / 1000);
  const token = livekitJwt({
    iss: LIVEKIT_API_KEY, sub: String(user.id), name: user.name || undefined,
    nbf: now, exp: now + 2 * 3600,
    video: {
      room: livekitRoomName(room.id), roomJoin: true,
      canPublish, canSubscribe: true, canPublishData: false,
      canPublishSources: canPublish ? ['microphone'] : [],
    },
  });
  return { token, url: LIVEKIT_URL, canPublish };
}
// Kick/ban/mute par LiveKit se turant band: app band ho ya badla hua
// ho, tab bhi awaaz rukegi. Fail ho to room ka kaam nahi rukta —
// app apni seat poll (1 second) se bhi mic band kar deta hai.
function livekitAdmin(method, payload) {
  if (!livekitConfigured()) return;
  const now = Math.floor(Date.now() / 1000);
  const adminToken = livekitJwt({
    iss: LIVEKIT_API_KEY, sub: 'fun-chat-server',
    nbf: now, exp: now + 600,
    video: { roomAdmin: true, room: payload.room },
  });
  const httpUrl = LIVEKIT_URL.replace(/^wss:/, 'https:')
    .replace(/^ws:/, 'http:');
  fetch(`${httpUrl}/twirp/livekit.RoomService/${method}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify(payload),
  }).catch(() => {});
}
function voiceRemove(room, userId) {
  if (!userId) return;
  livekitAdmin('RemoveParticipant',
    { room: livekitRoomName(room.id), identity: String(userId) });
}
function voiceMute(room, userId) {
  if (!userId) return;
  livekitAdmin('UpdateParticipant', {
    room: livekitRoomName(room.id), identity: String(userId),
    permission: {
      canSubscribe: true, canPublish: false, canPublishData: false,
    },
  });
}
const CORS_ORIGIN = process.env.CORS_ORIGIN || '*';

if (!JWT_SECRET) {
  console.error('JWT_SECRET set karo (server settings me, apne hath se).');
  if (process.env.NODE_ENV === 'production') process.exit(1);
}
const SECRET = JWT_SECRET || 'dev-only-change-me';

const GIFTS = [
  ['rose', 'Rose', 100], ['heart', 'Heart', 500], ['kiss', 'Kiss', 1000],
  ['crown', 'Crown', 5000], ['car', 'Car', 10000],
  ['rocket', 'Rocket', 25000], ['castle', 'Castle', 50000],
].map(([id, name, coin]) => ({
  id: `gift:${id}`, name, priceCoin: coin, priceDiamond: coin / 2,
  category: 'popular', assetUrl: '', enabled: true,
}));

function seedContent() {
  const items = [];
  for (let i = 1; i <= 20; i++) {
    const n = String(i).padStart(2, '0');
    items.push({
      id: `frame:vip_frames/VIP_Frame_${n}`, kind: 'frame',
      name: `VIP Frame ${n}`, asset_key: `vip_frames/VIP_Frame_${n}.png`,
      price_coin: 50000, price_diamond: 25000, status: 'draft',
      metadata: { pack: 'vip_frame_20', category: 'vip_frame' },
    });
  }
  const bubbles = [['Flower', 10], ['Love', 10], ['CuteAnimal', 5], ['Fire', 5]];
  for (const [folder, count] of bubbles) {
    for (let i = 1; i <= count; i++) {
      const n = String(i).padStart(2, '0');
      items.push({
        id: `bubble:chat_bubbles_premium/${folder}/${folder}_${n}`,
        kind: 'chat_bubble', name: `${folder} Bubble ${n}`,
        asset_key: `chat_bubbles_premium/${folder}/${folder}_${n}.png`,
        price_coin: 25000, price_diamond: 12500, status: 'draft',
        metadata: { pack: 'chat_bubble_30_premium', category: 'premium_chat_bubble' },
      });
    }
  }
  return items;
}

const GAME_ITEMS = {
  greedy_cafe: ['Coffee', 'Tea', 'Cake', 'Cookie', 'Juice', 'Shake', 'Pizza', 'Burger'],
  greedy_lion: ['Lion', 'Tiger', 'Elephant', 'Monkey', 'Panda', 'Rabbit', 'Fox', 'Bear'],
  garden_greedy: ['Apple', 'Mango', 'Banana', 'Grapes', 'Orange', 'Papaya', 'Guava', 'Melon'],
  speed_prediction: ['Car', 'Bike', 'Bus', 'Truck', 'Train', 'Boat', 'Plane', 'Cycle'],
};
function defaultGame(id, name, items) {
  return {
    id, name: name || id, enabled: true,
    minBet: 100, maxBet: 1000000, multiplier: 8, maxSelections: 6,
    items: Array.isArray(items) && items.length ? items.slice(0, 12)
      : (GAME_ITEMS[id] || ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight']),
    autoRegistered: true, createdAt: new Date().toISOString(),
  };
}
function seedGames() {
  return [
    defaultGame('greedy_cafe', 'Greedy Cafe'),
    defaultGame('greedy_lion', 'Greedy Lion'),
    defaultGame('garden_greedy', 'Greedy Fruits'),
    defaultGame('speed_prediction', 'Greedy Animals'),
  ];
}
// Naya game app me aate hi uska Admin control apne aap ban jata hai:
// app apni game list (manifest) bhejta hai, jo game server par nahi
// hai wo default setting ke sath jud jata hai. Admin ki badli hui
// setting (ON/OFF, coin, multiplier) kabhi overwrite nahi hoti.
function ensureGame(id, name, items) {
  const gid = String(id || '').trim().toLowerCase()
    .replace(/[^a-z0-9_-]/g, '').slice(0, 60);
  if (!gid) return null;
  if (!Array.isArray(db.games)) db.games = [];
  let g = db.games.find((x) => x.id === gid);
  if (!g) {
    g = defaultGame(gid, String(name || '').trim().slice(0, 60), items);
    db.games.push(g);
  } else {
    if (name && String(name).trim()) g.name = String(name).trim().slice(0, 60);
    if (Array.isArray(items) && items.length) {
      g.items = items.map((x) => String(x).slice(0, 30)).slice(0, 12);
    }
    if (!Array.isArray(g.items) || !g.items.length) {
      g.items = GAME_ITEMS[gid] || defaultGame(gid).items;
    }
  }
  return g;
}

let db;
function loadDb() {
  try {
    db = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
  } catch (_) {
    try {
      // Asli file kharab ho to pichli sahi copy (backup) se uthao —
      // ID details ek kharab write se na udein.
      db = JSON.parse(fs.readFileSync(`${DB_PATH}.bak`, 'utf8'));
    } catch (_) {
    db = {
      users: [], rooms: [], gifts: GIFTS, content: seedContent(),
      giftLog: [], direct: [], reports: [], otps: {}, refresh: {},
      notices: [], announcements: [], banners: [], games: seedGames(),
      agencyTransfers: [], gmailUnlocks: [], adminLog: [],
      idempotency: {}, seq: 1000,
    };
    saveDb();
    }
  }
  if (!db.gifts || !db.gifts.length) db.gifts = GIFTS;
  if (!db.content) db.content = seedContent();
  // Naye Admin control ke hisse: purane data par bhi apne aap ban jayein.
  for (const k of ['notices', 'announcements', 'banners',
    'agencyTransfers', 'gmailUnlocks', 'adminLog']) {
    if (!Array.isArray(db[k])) db[k] = [];
  }
  if (!Array.isArray(db.games) || !db.games.length) db.games = seedGames();
  for (const g of seedGames()) ensureGame(g.id, g.name, g.items);
  if (!db.otps) db.otps = {};
  if (!db.refresh) db.refresh = {};
}
// Turant, pakka save: pehle debounce tha — server band/redeploy ho
// jaye to aakhri badlav (DP, naam, coin) file me pahuncha hi nahi
// tha. Ab har badlav usi pal disk par, backup copy ke sath.
function saveDb() {
  try {
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
    const tmp = `${DB_PATH}.tmp`;
    const fd = fs.openSync(tmp, 'w');
    fs.writeSync(fd, JSON.stringify(db));
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    if (fs.existsSync(DB_PATH)) {
      try { fs.copyFileSync(DB_PATH, `${DB_PATH}.bak`); } catch (_) {}
    }
    fs.renameSync(tmp, DB_PATH);
  } catch (e) {
    console.error('Data save nahi hua:', e.message);
  }
}
loadDb();

const uid = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const hash = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const b64u = (buf) => Buffer.from(buf).toString('base64url');

function signJwt(userId) {
  const head = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64u(JSON.stringify({
    sub: userId, exp: Math.floor(Date.now() / 1000) + 7 * 24 * 3600,
  }));
  const sig = crypto.createHmac('sha256', SECRET)
    .update(`${head}.${body}`).digest('base64url');
  return `${head}.${body}.${sig}`;
}
function verifyJwt(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const sig = crypto.createHmac('sha256', SECRET)
    .update(`${parts[0]}.${parts[1]}`).digest('base64url');
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(parts[2]))) return null;
  try {
    const body = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
    if (body.exp < Date.now() / 1000) return null;
    return body.sub;
  } catch (_) { return null; }
}
function issueTokens(user) {
  const refreshToken = crypto.randomBytes(32).toString('base64url');
  db.refresh[hash(refreshToken)] = user.id;
  saveDb();
  return { accessToken: signJwt(user.id), refreshToken, user: pubUser(user, true) };
}
function pubUser(u, own) {
  return {
    id: u.id, funId: u.funId, name: u.name, handle: u.handle || '',
    bio: u.bio || '', avatarUrl: u.avatarUrl || '',
    coverUrl: u.coverUrl || '',
    level: u.level || 1, vipLevel: u.vipLevel || 0, isPro: !!u.isPro,
    isAgency: !!u.isAgency, agencyName: u.agencyName || '',
    // Email sirf apni ID ko (dusro ki profile me nahi) — app isi se
    // pehchanta hai ki backup details isi ID ke hain.
    ...(own ? { email: u.email || '' } : {}),
  };
}
function balance(u) {
  return { coin: u.coin || 0, diamond: u.diamond || 0, gems: u.gems || 0 };
}
function findOrCreateUser({ email, name, avatarUrl, googleSub }) {
  let u = db.users.find((x) =>
    (googleSub && x.googleSub === googleSub) ||
    (email && x.email === email));
  if (!u) {
    db.seq += 1;
    u = {
      id: uid(), funId: `FC${db.seq}${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      email: email || '', googleSub: googleSub || '',
      name: name || 'Fun Chat User', handle: '', bio: '',
      avatarUrl: avatarUrl || '', coverUrl: '',
      level: 1, vipLevel: 0, coin: 0, diamond: 0, gems: 0,
      following: [], inventory: [], dailyDay: 0, dailyDate: '',
      banned: false, isAgency: false, agencyName: '', createdAt: now(),
    };
    db.users.push(u);
  } else {
    if (name) u.name = u.name || name;
    if (avatarUrl && !u.avatarUrl) u.avatarUrl = avatarUrl;
    if (googleSub) u.googleSub = googleSub;
    if (email) u.email = email;
  }
  saveDb();
  return u;
}

function pubRoom(r) {
  const host = db.users.find((u) => u.id === r.hostId);
  return {
    id: r.id, publicCode: r.publicCode, name: r.name,
    onlineCount: Object.keys(r.members || {}).length,
    hostId: r.hostId, hostName: host ? host.name : '',
    avatarUrl: (host && host.avatarUrl) || r.avatarUrl || '', language: r.language || '',
    hashtag: r.hashtag || '', isLive: true, seatCount: 12,
    wallpaperUrl: r.wallpaperUrl || '', announcement: r.announcement || '',
    isLocked: !!r.locked, passwordSet: !!r.passwordHash,
    commentsEnabled: r.commentsEnabled !== false,
  };
}
function newRoom(host, name, hashtag) {
  db.seq += 1;
  const r = {
    id: uid(), publicCode: `FC${db.seq}`, name, hashtag: hashtag || '',
    hostId: host.id, avatarUrl: '', language: '', wallpaperUrl: '',
    announcement: '', locked: false, passwordHash: '',
    commentsEnabled: true, members: {}, bans: [],
    seats: Array.from({ length: 12 }, (_, i) => ({
      seatNo: i + 1, userId: null, isMuted: false, isLocked: false,
      isCohost: i === 1,
    })),
    chat: [], battle: null,
    treasure: { currentBox: 1, filledCoin: 0, fillCost: 1000, bursts: [] },
    music: { playing: false, volume: 50, currentIndex: 0, queue: [] },
    createdAt: now(),
  };
  r.seats[0].userId = host.id;
  db.rooms.push(r);
  saveDb();
  return r;
}
const roomById = (id) => db.rooms.find((r) => r.id === id);
const userById = (id) => db.users.find((u) => u.id === id);
// Admin kisi user ko ID / Fun ID / pura naam / email — kisi se bhi dhundh sake.
function findUserRef(ref) {
  const q = String(ref || '').trim();
  if (!q) return null;
  const low = q.toLowerCase();
  return db.users.find((u) => u.id === q || u.funId === q ||
    u.name === q || (u.email && u.email.toLowerCase() === low)) || null;
}
// Official Message / System Notice: sab ko ya ek user ko.
// Padhna har user ka alag hisaab (readBy), ek ke padhne se dusre ka
// unread nahi hatega.
function pubNotice(n, meId) {
  const readBy = Array.isArray(n.readBy) ? n.readBy : [];
  return {
    id: n.id, title: n.title || '', body: n.body || '',
    imageUrl: n.imageUrl || '', kind: n.kind || '',
    userId: n.userId || '', targetName: n.targetName || '',
    createdAt: n.createdAt || '',
    unread: meId ? !readBy.includes(meId) : !!n.unread,
  };
}
function noticeForMe(n, meId) {
  return !n.userId || n.userId === meId;
}
function makeNotice(body, kind) {
  const title = String(body.title || '').trim().slice(0, 120);
  const text = String(body.body || body.message || '').trim().slice(0, 2000);
  if (!title || !text) return { error: 'Title aur message dono likho.' };
  let target = null;
  const ref = body.userId || body.funId || body.target || '';
  if (ref && String(ref).trim().toLowerCase() !== 'all') {
    target = findUserRef(ref);
    if (!target) return { error: 'Wo user nahi mila. Fun ID / naam / email check karo.' };
  }
  const imageUrl = String(body.imageUrl || '').trim();
  if (imageUrl && !imageUrl.startsWith('https://') &&
      !imageUrl.startsWith('data:image/')) {
    return { error: 'Photo ka link https:// se shuru hona chahiye.' };
  }
  return {
    item: {
      id: uid(), title, body: text, imageUrl: imageUrl.slice(0, 900000),
      kind, userId: target ? target.id : '',
      targetName: target ? target.name : 'Sab users',
      readBy: [], createdAt: now(),
    },
  };
}
function bannerLive(b, at) {
  if (b.active === false) return false;
  const t = at || Date.now();
  if (b.startsAt && Date.parse(b.startsAt) > t) return false;
  if (b.endsAt && Date.parse(b.endsAt) < t) return false;
  return true;
}
function pubBanner(b) {
  return {
    id: b.id, title: b.title || '', subtitle: b.subtitle || '',
    buttonText: b.buttonText || '', imageUrl: b.imageUrl || '',
    imageOnly: b.imageOnly === true,
    action: b.action || 'event', sort: b.sort || 0,
    active: b.active !== false, startsAt: b.startsAt || '',
    endsAt: b.endsAt || '', createdAt: b.createdAt || '',
  };
}
function gameConfig(id) {
  return (db.games || []).find((g) => g.id === id) || null;
}
function roleOf(room, userId) {
  if (room.hostId === userId) return 'owner';
  const seat = room.seats.find((s) => s.userId === userId);
  if (seat && seat.isCohost) return 'cohost';
  return 'member';
}
function canManage(room, userId) {
  const role = roleOf(room, userId);
  return role === 'owner' || role === 'cohost';
}
// PK Battle: teeno mode ka asal server hisaab.
// other_room: apne room ke gift scoreA, dusre room ke gift scoreB.
// team: Host/Co-Host (seat 1-2) battle se bahar. Pehli teamSize
// guest seat = Red, uske baad ki teamSize guest seat = Blue.
// every_user: har baithe user ka apna score.
// Leaderboard din Dubai time se: raat 12 baje reset.
function dubaiDate(value) {
  const d = value ? new Date(value) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(d);
}
function shiftDate(dateText, days) {
  const d = new Date(`${dateText}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function giftsForPeriod(period) {
  const today = dubaiDate();
  if (period === 'yesterday') {
    const y = shiftDate(today, -1);
    return db.giftLog.filter((g) => dubaiDate(g.createdAt) === y);
  }
  if (period === '7day' || period === '7days' || period === 'weekly') {
    const from = shiftDate(today, -6);
    return db.giftLog.filter((g) => {
      const d = dubaiDate(g.createdAt);
      return d >= from && d <= today;
    });
  }
  if (period === 'monthly' || period === 'month') {
    return db.giftLog.filter((g) => dubaiDate(g.createdAt).slice(0, 7) === today.slice(0, 7));
  }
  if (period === 'all') return db.giftLog;
  // today / daily (purana naam bhi)
  return db.giftLog.filter((g) => dubaiDate(g.createdAt) === today);
}
function monthlyRoomRank(roomId) {
  if (!roomId) return 0;
  const byRoom = {};
  for (const g of giftsForPeriod('monthly')) {
    if (g.roomId) byRoom[g.roomId] = (byRoom[g.roomId] || 0) + g.coinValue;
  }
  const sorted = Object.entries(byRoom).sort((a, b) => b[1] - a[1]);
  const i = sorted.findIndex(([id]) => id === roomId);
  return i < 0 ? 0 : i + 1;
}
function battleSide(roomId) {
  const room = roomId ? roomById(roomId) : null;
  if (!room) return { hostName: '', hostAvatarUrl: '', monthlyRank: 0 };
  const host = userById(room.hostId);
  return {
    hostName: host ? host.name : '',
    hostAvatarUrl: (host && host.avatarUrl) || room.avatarUrl || '',
    monthlyRank: monthlyRoomRank(room.id),
  };
}
function finishBattle(b) {
  if (!b || b.status !== 'active') return b;
  b.status = 'finished';
  if (b.mode === 'every_user') {
    const rows = Object.values(b.userScores || {})
      .sort((x, y) => y.score - x.score);
    b.winnerTeam = rows.length && rows[0].score > 0 &&
      (rows.length === 1 || rows[0].score > rows[1].score)
      ? rows[0].userId : 'draw';
  } else {
    b.winnerTeam = b.scoreA > b.scoreB ? 'A'
      : b.scoreB > b.scoreA ? 'B' : 'draw';
  }
  return b;
}
function battleForRoom(room) {
  const b = room.battle;
  if (!b) return null;
  if (b.status === 'active' && Date.parse(b.endsAt) < Date.now()) {
    finishBattle(b);
    // Dusre room wali copy bhi band karo.
    for (const r of db.rooms) {
      if (r.battle && r.battle.id === b.id && r !== room) {
        r.battle = b;
      }
    }
    saveDb();
  }
  // Dusre room ko apna score left (scoreA) dikhe. Dono side
  // chatroom host ki DP/naam + monthly ranking patti ke liye.
  const swapped = b.mode === 'other_room' && b.roomBId === room.id;
  const leftRoomId = swapped ? b.roomBId : (b.roomAId || room.id);
  const rightRoomId = swapped ? b.roomAId : b.roomBId;
  const left = battleSide(leftRoomId);
  const right = battleSide(rightRoomId);
  return {
    ...b,
    scoreA: swapped ? b.scoreB : b.scoreA,
    scoreB: swapped ? b.scoreA : b.scoreB,
    opponentRoomId: swapped ? b.roomAId : b.opponentRoomId,
    opponentRoomName: swapped ? b.roomAName : b.opponentRoomName,
    leftHostName: left.hostName, leftHostAvatarUrl: left.hostAvatarUrl,
    leftMonthlyRank: left.monthlyRank,
    rightHostName: right.hostName, rightHostAvatarUrl: right.hostAvatarUrl,
    rightMonthlyRank: right.monthlyRank,
  };
}

function send(res, status, data) {
  // Speed: bada jawab (DP photo data) gzip me jata hai, 1 click par
  // fatak khulta hai. Chhota jawab bina gzip ke hi tez hai.
  const body = JSON.stringify(data);
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': CORS_ORIGIN,
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, Idempotency-Key, X-Admin-Key',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  };
  const accept = (res.req && res.req.headers['accept-encoding']) || '';
  if (body.length > 1024 && /gzip/.test(accept)) {
    headers['Content-Encoding'] = 'gzip';
    res.writeHead(status, headers);
    return res.end(zlib.gzipSync(body));
  }
  res.writeHead(status, headers);
  res.end(body);
}
const err = (res, status, message) => send(res, status, { message });

function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 1e6) req.destroy(); });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch (_) { resolve({}); }
    });
  });
}

async function sendOtpEmail(email, code) {
  if (!BREVO_API_KEY || !EMAIL_FROM) return false;
  const r = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': BREVO_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sender: { email: EMAIL_FROM, name: 'Fun Chat' },
      to: [{ email }],
      subject: 'Fun Chat login code',
      textContent: `Your Fun Chat login code is ${code}. It is valid for 10 minutes.`,
    }),
  });
  return r.ok;
}

function rankRows(scoreByUser) {
  return Object.entries(scoreByUser)
    .map(([userId, score]) => ({ user: userById(userId), score }))
    .filter((x) => x.user)
    .sort((a, b) => b.score - a.score)
    .slice(0, 50)
    .map((x, i) => ({
      rank: i + 1, userId: x.user.id, funId: x.user.funId,
      name: x.user.name, avatarUrl: x.user.avatarUrl || '',
      level: x.user.level || 1, score: x.score,
    }));
}
function giftScores(filter) {
  const by = {};
  for (const g of db.giftLog) {
    if (filter && !filter(g)) continue;
    by[g.senderId] = (by[g.senderId] || 0) + g.coinValue;
  }
  return by;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const pathName = url.pathname.replace(/\/$/, '') || '/';
  const method = req.method;
  if (method === 'OPTIONS') return send(res, 200, { ok: true });
  const body = (method === 'GET' || method === 'DELETE') ? {} : await readBody(req);

  const authHeader = req.headers.authorization || '';
  const userId = verifyJwt(authHeader.replace(/^Bearer /, ''));
  const me = userId ? userById(userId) : null;
  const needAuth = () => {
    if (!me) { err(res, 401, 'Please login first.'); return false; }
    if (me.banned) { err(res, 403, 'This account is banned.'); return false; }
    return true;
  };
  const isAdmin = ADMIN_KEY &&
    req.headers['x-admin-key'] === ADMIN_KEY;

  try {
    // ---------- Health ----------
    if (pathName === '/' || pathName === '/health') {
      return send(res, 200, {
        ok: true, app: 'Fun Chat Server', version: '1.0.0',
        database: 'ok', time: now(), voice: livekitConfigured(),
      });
    }

    // ---------- Login: sirf Google + Gmail ----------
    if (pathName === '/api/auth/google' && method === 'POST') {
      const idToken = body.idToken || '';
      if (!idToken) return err(res, 400, 'Google login token missing.');
      const r = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
      if (!r.ok) return err(res, 401, 'Google login could not be verified.');
      const info = await r.json();
      if (GOOGLE_WEB_CLIENT_ID && info.aud !== GOOGLE_WEB_CLIENT_ID) {
        return err(res, 401, 'Google login could not be verified.');
      }
      if (info.email_verified !== 'true' && info.email_verified !== true) {
        return err(res, 401, 'Google email is not verified.');
      }
      const user = findOrCreateUser({
        email: info.email, name: info.name,
        avatarUrl: info.picture, googleSub: info.sub,
      });
      if (user.banned) return err(res, 403, 'This account is banned.');
      return send(res, 200, issueTokens(user));
    }
    if (pathName === '/api/auth/email-otp/request' && method === 'POST') {
      const email = String(body.email || '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        return err(res, 400, 'Please enter a correct Gmail address.');
      }
      if (!BREVO_API_KEY || !EMAIL_FROM) {
        return err(res, 503,
          'Gmail login is not set up on the server yet. Please use Google login.');
      }
      const code = String(crypto.randomInt(100000, 1000000));
      db.otps[email] = { hash: hash(code), exp: Date.now() + 10 * 60 * 1000, tries: 0 };
      saveDb();
      const sent = await sendOtpEmail(email, code);
      if (!sent) return err(res, 503, 'Login code could not be sent. Please try again.');
      return send(res, 200, { ok: true });
    }
    if (pathName === '/api/auth/email-otp/verify' && method === 'POST') {
      const email = String(body.email || '').trim().toLowerCase();
      const code = String(body.code || '').trim();
      const rec = db.otps[email];
      if (!rec || rec.exp < Date.now()) {
        return err(res, 400, 'Login code expired. Please request a new code.');
      }
      rec.tries += 1;
      if (rec.tries > 5) { delete db.otps[email]; saveDb(); }
      if (hash(code) !== rec.hash) return err(res, 400, 'Wrong login code.');
      delete db.otps[email];
      const user = findOrCreateUser({ email, name: email.split('@')[0] });
      if (user.banned) return err(res, 403, 'This account is banned.');
      return send(res, 200, issueTokens(user));
    }
    if (pathName === '/api/auth/refresh' && method === 'POST') {
      const key = hash(body.refreshToken || '');
      const uidFromRefresh = db.refresh[key];
      if (!uidFromRefresh) return err(res, 401, 'Session expired. Please login again.');
      delete db.refresh[key];
      const user = userById(uidFromRefresh);
      if (!user || user.banned) return err(res, 401, 'Session expired. Please login again.');
      return send(res, 200, issueTokens(user));
    }
    if (pathName === '/api/auth/logout' && method === 'POST') {
      return send(res, 200, { ok: true });
    }

    // ---------- Me / wallet ----------
    if (pathName === '/api/me' && method === 'GET') {
      if (!needAuth()) return;
      return send(res, 200, { user: pubUser(me, true), balance: balance(me) });
    }
    if (pathName === '/api/me/wallet' && method === 'GET') {
      if (!needAuth()) return;
      return send(res, 200, balance(me));
    }
    if (pathName === '/api/me/profile' && method === 'PATCH') {
      if (!needAuth()) return;
      // Fancy text: akshar gin kar kaato, emoji aadha na kate.
      const cut = (v, n) => Array.from(String(v || '').trim()).slice(0, n).join('');
      const name = cut(body.displayName, 40);
      if (name) me.name = name;
      if (body.handle !== undefined) {
        me.handle = cut(String(body.handle).replace(/^@+/, ''), 30);
      }
      if (body.bio !== undefined) me.bio = cut(body.bio, 160);
      const img = (v, max) => typeof v === 'string' &&
        v.length <= max &&
        (v.startsWith('data:image/') || v.startsWith('https://'));
      if (body.avatarUrl !== undefined && img(body.avatarUrl, 900000)) {
        me.avatarUrl = body.avatarUrl;
        // Profile DP hi chatroom DP hai: apne sab broad me wahi DP.
        for (const r of db.rooms) if (r.hostId === me.id) r.avatarUrl = me.avatarUrl;
      }
      if (body.coverUrl !== undefined && img(body.coverUrl, 1600000)) {
        me.coverUrl = body.coverUrl;
      }
      saveDb();
      return send(res, 200, { user: pubUser(me, true) });
    }
    if (pathName === '/api/me/daily-login' && method === 'POST') {
      if (!needAuth()) return;
      const today = new Date().toISOString().slice(0, 10);
      if (me.dailyDate === today) {
        return send(res, 200, {
          coin: 0, frame: false, cycleDay: me.dailyDay || 1,
          balance: balance(me), alreadyClaimed: true,
        });
      }
      me.dailyDay = ((me.dailyDay || 0) % 7) + 1;
      me.dailyDate = today;
      const rewards = [6000, 10000, 0, 15000, 20000, 0, 50000];
      const coin = rewards[me.dailyDay - 1];
      me.coin = (me.coin || 0) + coin;
      saveDb();
      return send(res, 200, {
        coin, frame: coin === 0, cycleDay: me.dailyDay, balance: balance(me),
      });
    }
    if (pathName === '/api/me/received-gifts' && method === 'GET') {
      if (!needAuth()) return;
      const by = {};
      for (const g of db.giftLog) {
        if (g.receiverId === me.id) by[g.giftName] = (by[g.giftName] || 0) + g.qty;
      }
      return send(res, 200, Object.entries(by)
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count));
    }
    if ((pathName === '/api/me/frames' || pathName === '/api/me/inventory') &&
        method === 'GET') {
      if (!needAuth()) return;
      const kind = url.searchParams.get('kind') ||
        (pathName.endsWith('frames') ? 'frame' : '');
      return send(res, 200, (me.inventory || [])
        .filter((i) => !kind || i.kind === kind)
        .map((i) => ({ itemId: i.itemId, kind: i.kind, active: true })));
    }
    if (pathName === '/api/me/store/purchase' && method === 'POST') {
      if (!needAuth()) return;
      const item = db.content.find((c) => c.id === body.itemId);
      if (!item || item.status !== 'published') {
        return err(res, 404, 'This item is not available yet. No coins were deducted.');
      }
      if ((me.inventory || []).some((i) => i.itemId === item.id)) {
        return send(res, 200, {
          alreadyOwned: true, amountPaid: 0, balance: balance(me),
        });
      }
      const price = item.price_coin || 0;
      if ((me.coin || 0) < price) {
        return err(res, 400, 'Not enough coins. No coins were deducted.');
      }
      me.coin -= price;
      me.inventory = me.inventory || [];
      me.inventory.push({ itemId: item.id, kind: item.kind, at: now() });
      saveDb();
      return send(res, 200, {
        alreadyOwned: false, amountPaid: price, balance: balance(me),
      });
    }

    // ---------- Content / gifts catalog ----------
    if (pathName === '/api/content/manifest' && method === 'GET') {
      const kind = url.searchParams.get('kind') || '';
      const items = db.content
        .filter((c) => c.status === 'published' && (!kind || c.kind === kind))
        .map((c) => ({
          ...c,
          asset_url: ASSET_BASE_URL ? `${ASSET_BASE_URL}/${c.asset_key}` : '',
        }));
      return send(res, 200, { items });
    }
    if (pathName === '/api/gifts' && method === 'GET') {
      return send(res, 200, db.gifts.filter((g) => g.enabled !== false));
    }
    if (pathName === '/api/gifts/send' && method === 'POST') {
      if (!needAuth()) return;
      const gift = db.gifts.find((g) => g.id === body.giftId);
      const receiver = userById(body.receiverId);
      const qty = Math.max(1, Math.min(500, parseInt(body.qty, 10) || 1));
      if (!gift || gift.enabled === false) {
        return err(res, 404, 'This gift is not available yet. No coins were deducted.');
      }
      if (!receiver) return err(res, 404, 'Receiver not found.');
      const total = gift.priceCoin * qty;
      if ((me.coin || 0) < total) {
        return err(res, 400, 'Not enough coins. No coins were deducted.');
      }
      me.coin -= total;
      receiver.coin = (receiver.coin || 0) + Math.floor(total / 2);
      const room = body.roomId ? roomById(body.roomId) : null;
      let battleGift = false;
      if (room) {
        room.treasure.filledCoin += total;
        while (room.treasure.filledCoin >= room.treasure.fillCost) {
          room.treasure.filledCoin -= room.treasure.fillCost;
          room.treasure.bursts.push({
            burstId: uid(), boxNo: room.treasure.currentBox,
            roomId: room.id, claimedBy: [],
          });
          room.treasure.currentBox =
            (room.treasure.currentBox % 20) + 1;
          room.treasure.fillCost = 1000 * room.treasure.currentBox;
        }
        if (room.battle && room.battle.status === 'active' &&
            Date.parse(room.battle.endsAt) >= Date.now()) {
          battleGift = true;
          const b = room.battle;
          const seat = room.seats.find((s) => s.userId === receiver.id);
          if (b.mode === 'other_room') {
            if (room.id === b.roomAId) b.scoreA += total;
            else if (room.id === b.roomBId) b.scoreB += total;
            // Dono room ek hi battle object dekhte hain.
            for (const r of db.rooms) {
              if (r.id === b.roomAId || r.id === b.roomBId) r.battle = b;
            }
          } else if (b.mode === 'every_user') {
            // Host/Co-Host Every User battle me bhi shamil nahi.
            if (seat && seat.seatNo > 2) {
              b.userScores = b.userScores || {};
              const row = b.userScores[receiver.id] ||
                { userId: receiver.id, name: receiver.name, score: 0 };
              row.name = receiver.name;
              row.score += total;
              b.userScores[receiver.id] = row;
              const rows = Object.values(b.userScores)
                .sort((x, y) => y.score - x.score);
              b.scoreA = rows[0] ? rows[0].score : 0;
              b.scoreB = rows[1] ? rows[1].score : 0;
            }
          } else if (seat && seat.seatNo > 2) {
            const size = b.teamSize || 6;
            const guestNo = seat.seatNo - 2;
            if (guestNo <= size) b.scoreA += total;
            else if (guestNo <= size * 2) b.scoreB += total;
          }
        }
      }
      db.giftLog.push({
        id: uid(), senderId: me.id, receiverId: receiver.id,
        giftId: gift.id, giftName: gift.name, qty, coinValue: total,
        roomId: body.roomId || '', battleGift, createdAt: now(),
      });
      saveDb();
      return send(res, 200, { ok: true, balance: balance(me) });
    }

    // ---------- Rooms ----------
    if (pathName === '/api/rooms' && method === 'GET') {
      return send(res, 200, db.rooms.map(pubRoom));
    }
    if (pathName === '/api/rooms/mine' && method === 'GET') {
      if (!needAuth()) return;
      return send(res, 200,
        db.rooms.filter((r) => r.hostId === me.id).map(pubRoom));
    }
    if (pathName === '/api/rooms' && method === 'POST') {
      if (!needAuth()) return;
      const existing = db.rooms.find((r) => r.hostId === me.id);
      if (existing) return send(res, 200, { room: pubRoom(existing) });
      const name = String(body.name || '').trim().slice(0, 60);
      if (!name) return err(res, 400, 'Room name is required.');
      const room = newRoom(me, name, String(body.hashtag || '').slice(0, 40));
      return send(res, 201, { room: pubRoom(room) });
    }

    const roomMatch = pathName.match(/^\/api\/rooms\/([^/]+)(\/.*)?$/);
    if (roomMatch) {
      const room = roomById(roomMatch[1]);
      if (!room) return err(res, 404, 'Room not found.');
      const sub = roomMatch[2] || '';
      if (sub === '' && method === 'GET') {
        return send(res, 200, { room: pubRoom(room) });
      }
      if (!needAuth()) return;
      if (sub === '/join' && method === 'POST') {
        if ((room.bans || []).includes(me.id)) {
          return err(res, 403, 'You are banned from this room.');
        }
        if (room.passwordHash && room.hostId !== me.id &&
            hash(body.password || '') !== room.passwordHash) {
          return err(res, 403, 'Wrong room password.');
        }
        room.members[me.id] = now();
        saveDb();
        return send(res, 200, { role: roleOf(room, me.id), room: pubRoom(room) });
      }
      if (sub === '/leave' && method === 'POST') {
        delete room.members[me.id];
        for (const s of room.seats) if (s.userId === me.id && room.hostId !== me.id) s.userId = null;
        saveDb();
        return send(res, 200, { ok: true });
      }
      if (sub === '/seats' && method === 'GET') {
        return send(res, 200, room.seats);
      }
      const seatMatch = sub.match(/^\/seats\/(\d+)(\/(remove|assign|lock))?$/);
      if (seatMatch && method === 'POST') {
        const seat = room.seats[parseInt(seatMatch[1], 10) - 1];
        if (!seat) return err(res, 404, 'Seat not found.');
        const action = seatMatch[3] || '';
        if (action === 'remove') {
          if (!canManage(room, me.id) && seat.userId !== me.id) {
            return err(res, 403, 'Only the Host or Co-Host can do this.');
          }
          voiceMute(room, seat.userId);
          seat.userId = null;
        } else if (action === 'assign') {
          if (!canManage(room, me.id)) return err(res, 403, 'Only the Host or Co-Host can do this.');
          if (seat.userId && seat.userId !== body.userId) {
            voiceMute(room, seat.userId);
          }
          for (const s of room.seats) if (s.userId === body.userId) s.userId = null;
          seat.userId = body.userId;
        } else if (action === 'lock') {
          if (!canManage(room, me.id)) return err(res, 403, 'Only the Host or Co-Host can do this.');
          seat.isLocked = !!body.locked;
          if (seat.isLocked) { voiceMute(room, seat.userId); seat.userId = null; }
        } else {
          if (seat.isLocked) return err(res, 403, 'This seat is locked.');
          if (seat.userId && seat.userId !== me.id) {
            return err(res, 409, 'This seat is already taken.');
          }
          for (const s of room.seats) if (s.userId === me.id) s.userId = null;
          seat.userId = me.id;
          seat.isMuted = false;
        }
        room.members[me.id] = now();
        saveDb();
        return send(res, 200, { ok: true, seats: room.seats });
      }
      if (sub === '/chat' && method === 'GET') {
        return send(res, 200, room.chat.slice(-80));
      }
      if (sub === '/chat' && method === 'POST') {
        const text = String(body.body || '').trim().slice(0, 250);
        if (!text) return err(res, 400, 'Message is empty.');
        const msg = { id: uid(), userId: me.id, body: text, createdAt: now() };
        room.chat.push(msg);
        if (room.chat.length > 500) room.chat = room.chat.slice(-500);
        room.members[me.id] = now();
        saveDb();
        return send(res, 201, msg);
      }
      if (sub === '/chat/clear' && method === 'POST') {
        if (!canManage(room, me.id)) return err(res, 403, 'Only the Host or Co-Host can do this.');
        room.chat = [];
        saveDb();
        return send(res, 200, { ok: true });
      }
      if (sub === '/mute' && method === 'POST') {
        const targetId = body.userId || me.id;
        if (targetId !== me.id && !canManage(room, me.id)) {
          return err(res, 403, 'Only the Host or Co-Host can do this.');
        }
        const seat = room.seats.find((s) => s.userId === targetId);
        if (seat) seat.isMuted = !!body.muted;
        // Host mute kare to LiveKit par bhi bolna band. Unmute par
        // app naya token lekar khud jud jata hai.
        if (body.muted) voiceMute(room, targetId);
        saveDb();
        return send(res, 200, { ok: true });
      }
      if ((sub === '/kick' || sub === '/ban') && method === 'POST') {
        if (!canManage(room, me.id)) return err(res, 403, 'Only the Host or Co-Host can do this.');
        delete room.members[body.userId];
        for (const s of room.seats) if (s.userId === body.userId) s.userId = null;
        if (sub === '/ban' && !room.bans.includes(body.userId)) {
          room.bans.push(body.userId);
        }
        // Kick/ban = LiveKit room se turant bahar, awaaz usi pal band.
        voiceRemove(room, body.userId);
        saveDb();
        return send(res, 200, { ok: true });
      }
      if (sub === '/settings' && method === 'PATCH') {
        if (!canManage(room, me.id)) return err(res, 403, 'Only the Host or Co-Host can do this.');
        if (typeof body.name === 'string' && body.name.trim()) room.name = body.name.trim().slice(0, 60);
        if (typeof body.announcement === 'string') room.announcement = body.announcement.slice(0, 200);
        if (typeof body.wallpaperUrl === 'string') room.wallpaperUrl = body.wallpaperUrl;
        if (typeof body.commentsEnabled === 'boolean') room.commentsEnabled = body.commentsEnabled;
        if (typeof body.locked === 'boolean') room.locked = body.locked;
        if (typeof body.password === 'string') {
          room.passwordHash = body.password ? hash(body.password) : '';
        }
        saveDb();
        return send(res, 200, { room: pubRoom(room) });
      }
      if (sub === '/voice-token' && method === 'POST') {
        if ((room.bans || []).includes(me.id)) {
          return err(res, 403, 'You are banned from this room.');
        }
        if (!livekitConfigured()) {
          // Keys server par nahi hain: jhootha token nahi, saaf jawab.
          const seat = room.seats.find((s) => s.userId === me.id);
          return send(res, 200, {
            canPublish: !!(seat && !seat.isMuted),
            configured: false, token: '', url: '',
          });
        }
        return send(res, 200, { configured: true, ...mintVoiceToken(room, me) });
      }
      if (sub === '/treasure' && method === 'GET') {
        return send(res, 200, {
          currentBox: room.treasure.currentBox,
          filledCoin: room.treasure.filledCoin,
          fillCost: room.treasure.fillCost,
          pendingBursts: room.treasure.bursts
            .filter((b) => !b.claimedBy.includes(me.id))
            .map((b) => ({ burstId: b.burstId, boxNo: b.boxNo })),
        });
      }
      if (sub === '/battles/active' && method === 'GET') {
        return send(res, 200, { battle: battleForRoom(room) });
      }
      if (sub === '/battles' && method === 'POST') {
        if (!canManage(room, me.id)) return err(res, 403, 'Only the Host or Co-Host can start a battle.');
        const mode = ['other_room', 'team', 'every_user'].includes(body.mode)
          ? body.mode : 'team';
        const allowed = mode === 'other_room' ? [10, 15, 30]
          : mode === 'team' ? [2, 5, 10] : [1, 3, 5];
        const minutes = allowed.includes(parseInt(body.durationMinutes, 10))
          ? parseInt(body.durationMinutes, 10) : allowed[0];
        if (room.battle && room.battle.status === 'active' &&
            Date.parse(room.battle.endsAt) >= Date.now()) {
          return err(res, 409, 'A battle is already running in this room.');
        }
        let opponent = null;
        if (mode === 'other_room') {
          opponent = roomById(String(body.opponentRoomId || ''));
          if (!opponent || opponent.id === room.id) {
            return err(res, 400, 'Please select another live room.');
          }
          if (opponent.battle && opponent.battle.status === 'active' &&
              Date.parse(opponent.battle.endsAt) >= Date.now()) {
            return err(res, 409, 'That room already has a battle running.');
          }
        }
        const teamSize = [2, 4, 6].includes(parseInt(body.teamSize, 10))
          ? parseInt(body.teamSize, 10) : 6;
        const battle = {
          id: uid(), status: 'active', mode,
          teamSize: mode === 'team' ? teamSize : null,
          durationMinutes: minutes,
          scoreA: 0, scoreB: 0, userScores: {},
          roomAId: room.id, roomAName: room.name,
          roomBId: opponent ? opponent.id : null,
          roomBName: opponent ? opponent.name : null,
          opponentRoomId: opponent ? opponent.id : null,
          opponentRoomName: opponent ? opponent.name : null,
          endsAt: new Date(Date.now() + minutes * 60000).toISOString(),
          winnerTeam: null,
        };
        room.battle = battle;
        if (opponent) opponent.battle = battle;
        saveDb();
        return send(res, 201, { battle: battleForRoom(room) });
      }
      const settle = sub.match(/^\/battles\/([^/]+)\/settle$/);
      if (settle && method === 'POST') {
        if (!canManage(room, me.id)) return err(res, 403, 'Only the Host or Co-Host can end a battle.');
        if (room.battle && room.battle.id === settle[1]) {
          finishBattle(room.battle);
          for (const r of db.rooms) {
            if (r.battle && r.battle.id === settle[1]) r.battle = room.battle;
          }
          saveDb();
        }
        return send(res, 200, { battle: battleForRoom(room) });
      }
      return err(res, 404, 'Not found.');
    }
    const claimMatch = pathName.match(/^\/api\/treasure\/bursts\/([^/]+)\/claim$/);
    if (claimMatch && method === 'POST') {
      if (!needAuth()) return;
      for (const room of db.rooms) {
        const burst = room.treasure.bursts.find((b) => b.burstId === claimMatch[1]);
        if (burst) {
          const seated = room.seats.some((s) => s.userId === me.id);
          if (!seated) return err(res, 403, 'Only seated users can claim the treasure.');
          if (burst.claimedBy.includes(me.id)) {
            return send(res, 200, { ok: true, alreadyClaimed: true, balance: balance(me) });
          }
          burst.claimedBy.push(me.id);
          me.coin = (me.coin || 0) + 1000;
          saveDb();
          return send(res, 200, { ok: true, coin: 1000, balance: balance(me) });
        }
      }
      return err(res, 404, 'Treasure not found.');
    }

    // ---------- Users / social / inbox ----------
    if (pathName === '/api/users/search' && method === 'GET') {
      if (!needAuth()) return;
      const q = (url.searchParams.get('q') || '').toLowerCase();
      return send(res, 200, db.users
        .filter((u) => u.id !== me.id &&
          (u.name.toLowerCase().includes(q) || u.funId.toLowerCase() === q))
        .slice(0, 30).map(pubUser));
    }
    const userMatch = pathName.match(/^\/api\/users\/([^/]+)(\/(follow|unfollow|following|followers))?$/);
    if (userMatch) {
      const target = userById(userMatch[1]);
      if (!target) return err(res, 404, 'User not found.');
      const action = userMatch[3] || '';
      if (!action && method === 'GET') return send(res, 200, pubUser(target));
      if (!needAuth()) return;
      if (action === 'following' && method === 'GET') {
        return send(res, 200, {
          following: (target.following || [])
            .map(userById).filter(Boolean).map(pubUser),
        });
      }
      if (action === 'followers' && method === 'GET') {
        return send(res, 200, {
          followers: db.users
            .filter((u) => (u.following || []).includes(target.id))
            .map(pubUser),
        });
      }
      if (action === 'follow' && method === 'POST') {
        me.following = me.following || [];
        if (!me.following.includes(target.id)) me.following.push(target.id);
        saveDb();
        return send(res, 200, { ok: true });
      }
      if (action === 'unfollow' && method === 'POST') {
        me.following = (me.following || []).filter((id) => id !== target.id);
        saveDb();
        return send(res, 200, { ok: true });
      }
    }
    // Message section: Official Message (announcements) aur System
    // Notice (notifications) Admin panel se bhejta hai — sab ko ya
    // ek user ko. Admin ne kuch na bheja ho to asli khali list.
    if (pathName === '/api/notifications' && method === 'GET') {
      if (!needAuth()) return;
      return send(res, 200, {
        items: (db.notices || []).filter((n) => noticeForMe(n, me.id))
          .slice().reverse().map((n) => pubNotice(n, me.id)),
      });
    }
    if (pathName === '/api/notifications/read-all' && method === 'POST') {
      if (!needAuth()) return;
      for (const n of [...(db.notices || []), ...(db.announcements || [])]) {
        if (noticeForMe(n, me.id)) {
          n.readBy = Array.isArray(n.readBy) ? n.readBy : [];
          if (!n.readBy.includes(me.id)) n.readBy.push(me.id);
        }
      }
      saveDb();
      return send(res, 200, { ok: true });
    }
    if (pathName === '/api/announcements' && method === 'GET') {
      if (!needAuth()) return;
      return send(res, 200, {
        items: (db.announcements || [])
          .filter((n) => noticeForMe(n, me.id))
          .slice().reverse().map((n) => pubNotice(n, me.id)),
      });
    }
    // Home banner: Admin panel se roz badla ja sakta hai. Login ke
    // bina bhi dikhe, isliye ye khula hai — sirf chalu (active) aur
    // date ke andar wale banner hi jayenge.
    if (pathName === '/api/banners' && method === 'GET') {
      return send(res, 200, {
        items: (db.banners || []).filter((b) => bannerLive(b))
          .sort((a, b) => (a.sort || 0) - (b.sort || 0))
          .map(pubBanner),
      });
    }
    // Agency Coin Transfer: sirf agency ID hi dusre user ko apne
    // wallet se Coin de sakti hai. Record server par rehta hai.
    if (pathName === '/api/agency/transfer' && method === 'POST') {
      if (!needAuth()) return;
      if (!me.isAgency) {
        return err(res, 403, 'Coin Transfer is only for agency IDs.');
      }
      const target = findUserRef(body.userId || body.funId || body.to);
      const amount = parseInt(body.amount, 10) || 0;
      if (!target) return err(res, 404, 'Receiver not found. Check the Fun ID.');
      if (target.id === me.id) return err(res, 400, 'You cannot transfer coins to yourself.');
      if (amount <= 0) return err(res, 400, 'Enter a correct coin amount.');
      if ((me.coin || 0) < amount) {
        return err(res, 400, 'Not enough coins in your agency wallet. Nothing was sent.');
      }
      me.coin -= amount;
      target.coin = (target.coin || 0) + amount;
      const rec = {
        id: uid(), fromId: me.id, fromFunId: me.funId, fromName: me.name,
        toId: target.id, toFunId: target.funId, toName: target.name,
        amount, createdAt: now(),
      };
      db.agencyTransfers.push(rec);
      saveDb();
      return send(res, 200, {
        ok: true, amount, toName: target.name, toFunId: target.funId,
        balance: balance(me),
      });
    }
    if (pathName === '/api/room-invites' && method === 'GET') {
      if (!needAuth()) return;
      return send(res, 200, {
        items: db.roomInvites
          ? db.roomInvites.filter((n) => n.toId === me.id)
          : [],
      });
    }
    if (pathName === '/api/inbox' && method === 'GET') {
      if (!needAuth()) return;
      const peers = {};
      for (const m of db.direct) {
        if (m.fromId !== me.id && m.toId !== me.id) continue;
        const peerId = m.fromId === me.id ? m.toId : m.fromId;
        peers[peerId] = m;
      }
      return send(res, 200, Object.entries(peers).map(([peerId, m]) => {
        const peer = userById(peerId);
        return {
          peerId, peerName: peer ? peer.name : '',
          peerAvatarUrl: peer ? peer.avatarUrl || '' : '',
          lastBody: m.body, unread: 0, lastAt: m.createdAt,
        };
      }));
    }
    const inboxMatch = pathName.match(/^\/api\/inbox\/([^/]+)$/);
    if (inboxMatch) {
      if (!needAuth()) return;
      const peerId = inboxMatch[1];
      if (method === 'GET') {
        return send(res, 200, db.direct
          .filter((m) =>
            (m.fromId === me.id && m.toId === peerId) ||
            (m.fromId === peerId && m.toId === me.id))
          .slice(-100)
          .map((m) => ({
            id: m.id, userId: m.fromId, body: m.body, createdAt: m.createdAt,
          })));
      }
      if (method === 'POST') {
        const text = String(body.body || '').trim().slice(0, 1000);
        if (!text) return err(res, 400, 'Message is empty.');
        const msg = {
          id: uid(), fromId: me.id, toId: peerId, body: text, createdAt: now(),
        };
        db.direct.push(msg);
        saveDb();
        return send(res, 201, {
          id: msg.id, userId: me.id, body: text, createdAt: msg.createdAt,
        });
      }
    }

    // ---------- Leaderboard / diary / music / games ----------
    const lbRoom = pathName.match(
      /^\/api\/leaderboard\/gifting\/rooms\/([^/]+)\/top-gifters$/);
    if (lbRoom && method === 'GET') {
      return send(res, 200, {
        gifters: rankRows(giftScores((g) => g.roomId === lbRoom[1])),
      });
    }
    const lbMatch = pathName.match(/^\/api\/leaderboard\/([^/]+)$/);
    if (lbMatch && method === 'GET') {
      const category = lbMatch[1];
      // Today / Yesterday / 7 Day: Dubai din ke hisaab se
      // gifting gini jati hai. Gifting badlegi to naam/DP/broad
      // apne aap badlenge; frame app me category+rank se pakke
      // hain, yaha se nahi aate.
      const gifts = giftsForPeriod(url.searchParams.get('period') || 'today');
      let rankings;
      if (category === 'top_receiver' || category === 'charm') {
        const by = {};
        for (const g of gifts) {
          by[g.receiverId] = (by[g.receiverId] || 0) + g.coinValue;
        }
        rankings = rankRows(by);
      } else if (category === 'top_chat_room' ||
          category === 'top_chatroom' || category === 'chatroom') {
        // Top broad: broad me hue gift ka kul. Naam/DP broad ke,
        // sath me roomId taki click par broad ke andar ja sake,
        // aur host ki ID bhi.
        const byRoom = {};
        for (const g of gifts) {
          if (g.roomId && roomById(g.roomId)) {
            byRoom[g.roomId] = (byRoom[g.roomId] || 0) + g.coinValue;
          }
        }
        rankings = Object.entries(byRoom)
          .map(([roomId, score]) => ({ room: roomById(roomId), score }))
          .filter((x) => x.room)
          .sort((a, b) => b.score - a.score)
          .slice(0, 50)
          .map((x, i) => {
            const host = userById(x.room.hostId);
            return {
              rank: i + 1, roomId: x.room.id,
              userId: x.room.hostId, funId: host ? host.funId : '',
              name: x.room.name,
              avatarUrl: (host ? host.avatarUrl || '' : '') || x.room.avatarUrl || '',
              level: host ? host.level || 1 : 1,
              subtitle: host ? host.name : '',
              score: x.score,
            };
          });
      } else if (category === 'top_battle_supporter' ||
          category === 'top_battle' || category === 'battle') {
        // Sirf battle chalte samay bheje gift gine jayenge.
        const by = {};
        for (const g of gifts) {
          if (g.battleGift) by[g.senderId] = (by[g.senderId] || 0) + g.coinValue;
        }
        rankings = rankRows(by);
      } else if (category === 'top_cp' || category === 'cp') {
        // CP system abhi bana nahi hai: nakli jodi nahi dikhayenge,
        // asli khali list. CP bante hi yaha dono ID ke sath aayega.
        rankings = [];
      } else {
        // top_gifter: gift bhejne wale ka kul.
        const by = {};
        for (const g of gifts) {
          by[g.senderId] = (by[g.senderId] || 0) + g.coinValue;
        }
        rankings = rankRows(by);
      }
      return send(res, 200, { rankings });
    }
    if (pathName === '/api/diary/progress' && method === 'GET') {
      if (!needAuth()) return;
      const today = new Date().toISOString().slice(0, 10);
      const giftCoins = db.giftLog
        .filter((g) => g.senderId === me.id &&
          g.createdAt.slice(0, 10) === today)
        .reduce((s, g) => s + g.coinValue, 0);
      return send(res, 200, {
        giftCoins, targetCoins: 50000,
        claimed: me.diaryDate === today, enabled: true,
      });
    }
    if (pathName === '/api/diary/claim' && method === 'POST') {
      if (!needAuth()) return;
      const today = new Date().toISOString().slice(0, 10);
      if (me.diaryDate === today) return err(res, 400, 'Already claimed today.');
      me.diaryDate = today;
      me.coin = (me.coin || 0) + 5000;
      saveDb();
      return send(res, 200, { ok: true, coin: 5000, balance: balance(me) });
    }
    const musicMatch = pathName.match(/^\/api\/music\/rooms\/([^/]+)(\/control)?$/);
    if (musicMatch) {
      const room = roomById(musicMatch[1]);
      if (!room) return err(res, 404, 'Room not found.');
      if (method === 'GET') return send(res, 200, room.music);
      if (!needAuth()) return;
      if (body.action === 'play') room.music.playing = true;
      if (body.action === 'pause') room.music.playing = false;
      if (body.action === 'next') room.music.currentIndex += 1;
      if (typeof body.volume === 'number') {
        room.music.volume = Math.max(0, Math.min(100, body.volume));
      }
      saveDb();
      return send(res, 200, room.music);
    }
    if (pathName === '/api/games' && method === 'GET') {
      if (!needAuth()) return;
      return send(res, 200, { items: db.games || [] });
    }
    // App apni saari game list bhejta hai — naya game aate hi uska
    // Admin control yahi apne aap ban jata hai, alag se kuch nahi
    // karna. Purani Admin setting waisi ki waisi rehti hai.
    if (pathName === '/api/games/register' && method === 'POST') {
      if (!needAuth()) return;
      const list = Array.isArray(body.games) ? body.games.slice(0, 50) : [];
      let added = 0;
      for (const g of list) {
        if (!g || !g.id) continue;
        const before = (db.games || []).length;
        ensureGame(g.id, g.name, g.items);
        if ((db.games || []).length > before) added += 1;
      }
      saveDb();
      return send(res, 200, { ok: true, added, items: db.games || [] });
    }
    const gameMatch = pathName.match(/^\/api\/games\/([^/]+)\/(current|bets)$/);
    if (gameMatch) {
      if (!needAuth()) return;
      const cfg = ensureGame(gameMatch[1]) || gameConfig(gameMatch[1]);
      if (cfg && cfg.enabled === false) {
        return err(res, 403, 'This game is closed right now. No coins were deducted.');
      }
      const items = (cfg && cfg.items) || GAME_ITEMS[gameMatch[1]] ||
        ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'];
      if (gameMatch[2] === 'current' && method === 'GET') {
        const slot = Math.floor(Date.now() / 60000);
        return send(res, 200, {
          roundId: `${gameMatch[1]}-${slot}`,
          endsAt: new Date((slot + 1) * 60000).toISOString(),
          minBet: (cfg && cfg.minBet) || 100,
          maxBet: (cfg && cfg.maxBet) || 1000000,
          rules: {
            maxSelections: (cfg && cfg.maxSelections) || 6,
            items: items.map((name, i) => ({
              id: String(i), name,
              multiplier: (cfg && cfg.multiplier) || 8,
            })),
          },
          lastResult: { outcome: String(slot % items.length) },
        });
      }
      if (gameMatch[2] === 'bets' && method === 'POST') {
        const selections = Array.isArray(body.selections) ? body.selections : [];
        const total = selections.reduce(
          (s, x) => s + Math.max(0, parseInt(x.amount, 10) || 0), 0);
        const minBet = (cfg && cfg.minBet) || 100;
        const maxBet = (cfg && cfg.maxBet) || 1000000;
        if (selections.length > ((cfg && cfg.maxSelections) || 6)) {
          return err(res, 400, 'Too many selections for this game.');
        }
        if (total < minBet) {
          return err(res, 400, `Minimum bet is ${minBet} coins.`);
        }
        if (total > maxBet) {
          return err(res, 400, `Maximum bet is ${maxBet} coins. No coins were deducted.`);
        }
        if ((me.coin || 0) < total) return err(res, 400, 'Not enough coins.');
        me.coin -= total;
        const slot = Math.floor(Date.now() / 60000);
        const outcome = String(slot % items.length);
        let payout = 0;
        for (const sel of selections) {
          if (String(sel.outcome) === outcome) {
            payout += (parseInt(sel.amount, 10) || 0) *
              ((cfg && cfg.multiplier) || 8);
          }
        }
        me.coin += payout;
        db.gameLog = db.gameLog || [];
        db.gameLog.push({
          id: uid(), userId: me.id, game: gameMatch[1],
          amount: total, payout, createdAt: now(),
        });
        saveDb();
        return send(res, 200, { ok: true, payout, balance: balance(me) });
      }
    }
    if (pathName === '/api/games/history' && method === 'GET') {
      if (!needAuth()) return;
      return send(res, 200,
        (db.gameLog || []).filter((g) => g.userId === me.id).slice(-100));
    }

    // ---------- Admin (Admin panel ke liye) ----------
    if (pathName.startsWith('/api/admin/')) {
      if (!isAdmin) return err(res, 401, 'Admin key is wrong.');
      if (pathName === '/api/admin/dashboard' && method === 'GET') {
        return send(res, 200, {
          users: db.users.length, rooms: db.rooms.length,
          gifts: db.giftLog.length,
          coinsGifted: db.giftLog.reduce((s, g) => s + g.coinValue, 0),
          agencies: db.users.filter((u) => u.isAgency).length,
          banners: (db.banners || []).filter((b) => bannerLive(b)).length,
          officialMessages: (db.announcements || []).length,
          notices: (db.notices || []).length,
        });
      }
      if (pathName === '/api/admin/users' && method === 'GET') {
        return send(res, 200, db.users.map((u) => ({
          ...pubUser(u), email: u.email, balance: balance(u),
          banned: !!u.banned, isAgency: !!u.isAgency,
          agencyName: u.agencyName || '', createdAt: u.createdAt,
        })));
      }
      const adminUser = pathName.match(/^\/api\/admin\/users\/([^/]+)\/(ban|unban)$/);
      if (adminUser && method === 'POST') {
        const target = userById(adminUser[1]);
        if (!target) return err(res, 404, 'User not found.');
        target.banned = adminUser[2] === 'ban';
        if (target.banned) {
          for (const r of db.rooms) voiceRemove(r, target.id);
        }
        saveDb();
        return send(res, 200, { ok: true });
      }
      if (pathName === '/api/admin/wallet/adjust' && method === 'POST') {
        const target = db.users.find((u) =>
          u.id === body.userId || u.funId === body.userId ||
          u.name === body.userId);
        if (!target) return err(res, 404, 'User not found.');
        const amount = parseInt(body.amount, 10) || 0;
        target.coin = Math.max(0, (target.coin || 0) + amount);
        saveDb();
        return send(res, 200, { ok: true, balance: balance(target) });
      }
      if (pathName === '/api/admin/rooms' && method === 'GET') {
        return send(res, 200, db.rooms.map(pubRoom));
      }
      const adminRoom = pathName.match(/^\/api\/admin\/rooms\/([^/]+)\/(close|lock|unlock)$/);
      if (adminRoom && method === 'POST') {
        const room = roomById(adminRoom[1]);
        if (!room) return err(res, 404, 'Room not found.');
        if (adminRoom[2] === 'close') {
          db.rooms = db.rooms.filter((r) => r.id !== room.id);
        } else {
          room.locked = adminRoom[2] === 'lock';
        }
        saveDb();
        return send(res, 200, { ok: true });
      }
      if (pathName === '/api/admin/content' && method === 'GET') {
        return send(res, 200, db.content);
      }
      const adminContent = pathName.match(/^\/api\/admin\/content\/(.+)$/);
      if (adminContent && (method === 'PATCH' || method === 'POST')) {
        const item = db.content.find(
          (c) => c.id === decodeURIComponent(adminContent[1]));
        if (!item) return err(res, 404, 'Item not found.');
        if (body.status) item.status = body.status;
        if (typeof body.price_coin === 'number') item.price_coin = body.price_coin;
        if (typeof body.priceCoin === 'number') item.price_coin = body.priceCoin;
        saveDb();
        return send(res, 200, item);
      }
      if (pathName === '/api/admin/gifts' && method === 'GET') {
        return send(res, 200, db.gifts);
      }
      const adminGift = pathName.match(/^\/api\/admin\/gifts\/(.+)$/);
      if (adminGift && (method === 'PATCH' || method === 'POST')) {
        const gift = db.gifts.find(
          (g) => g.id === decodeURIComponent(adminGift[1]));
        if (!gift) return err(res, 404, 'Gift not found.');
        if (typeof body.enabled === 'boolean') gift.enabled = body.enabled;
        if (typeof body.priceCoin === 'number') gift.priceCoin = body.priceCoin;
        saveDb();
        return send(res, 200, gift);
      }
      if (pathName === '/api/admin/reports' && method === 'GET') {
        return send(res, 200, db.reports || []);
      }
      const adminReport = pathName.match(/^\/api\/admin\/reports\/([^/]+)\/resolve$/);
      if (adminReport && method === 'POST') {
        const report = (db.reports || []).find((r) => r.id === adminReport[1]);
        if (report) report.resolved = true;
        saveDb();
        return send(res, 200, { ok: true });
      }
      // ---- Official Message / System Notice bhejna ----
      const adminMsg = pathName.match(
        /^\/api\/admin\/(official-messages|notices)(\/(.+))?$/);
      if (adminMsg) {
        const list = adminMsg[1] === 'official-messages'
          ? db.announcements : db.notices;
        const kind = adminMsg[1] === 'official-messages'
          ? 'official' : 'system';
        if (!adminMsg[3] && method === 'GET') {
          return send(res, 200, list.slice().reverse()
            .map((n) => pubNotice(n, null)));
        }
        if (!adminMsg[3] && method === 'POST') {
          const made = makeNotice(body, kind);
          if (made.error) return err(res, 400, made.error);
          list.push(made.item);
          saveDb();
          return send(res, 201, pubNotice(made.item, null));
        }
        if (adminMsg[3] && (method === 'DELETE' || method === 'POST')) {
          const id = decodeURIComponent(adminMsg[3]);
          const i = list.findIndex((n) => n.id === id);
          if (i < 0) return err(res, 404, 'Message not found.');
          list.splice(i, 1);
          saveDb();
          return send(res, 200, { ok: true });
        }
      }
      // ---- Home banner (roz wala) ----
      const adminBanner = pathName.match(/^\/api\/admin\/banners(\/(.+))?$/);
      if (adminBanner) {
        if (!adminBanner[2] && method === 'GET') {
          return send(res, 200, (db.banners || [])
            .slice().sort((a, b) => (a.sort || 0) - (b.sort || 0))
            .map(pubBanner));
        }
        if (!adminBanner[2] && method === 'POST') {
          const title = String(body.title || '').trim().slice(0, 80);
          const imageUrl = String(body.imageUrl || '').trim();
          // Direct upload wali photo (data:) ya https link — dono chalenge.
          // Photo ho to title khali chalega, image hi pura banner hai.
          if (!title && !imageUrl) {
            return err(res, 400, 'Photo upload karo ya banner ka title likho.');
          }
          if (imageUrl && !imageUrl.startsWith('https://') &&
              !/^data:image\/(jpeg|png|webp);base64,/.test(imageUrl)) {
            return err(res, 400, 'Photo upload karo ya https:// wala link dalo.');
          }
          if (imageUrl.length > 900000) {
            return err(res, 400, 'Photo bahut badi hai. Admin panel se upload karo, wo apne aap halki ho jayegi.');
          }
          const banner = {
            id: uid(), title,
            subtitle: String(body.subtitle || '').trim().slice(0, 120),
            buttonText: String(body.buttonText || '').trim().slice(0, 30),
            imageUrl,
            imageOnly: body.imageOnly === true,
            action: ['event', 'ludo', 'none'].includes(body.action)
              ? body.action : 'event',
            sort: parseInt(body.sort, 10) || 0,
            active: body.active !== false,
            startsAt: String(body.startsAt || ''),
            endsAt: String(body.endsAt || ''),
            createdAt: now(),
          };
          db.banners.push(banner);
          saveDb();
          return send(res, 201, pubBanner(banner));
        }
        if (adminBanner[2] && (method === 'PATCH' || method === 'POST')) {
          const banner = (db.banners || [])
            .find((b) => b.id === decodeURIComponent(adminBanner[2]));
          if (!banner) return err(res, 404, 'Banner not found.');
          if (typeof body.active === 'boolean') banner.active = body.active;
          if (typeof body.sort === 'number') banner.sort = body.sort;
          if (typeof body.title === 'string' && body.title.trim()) {
            banner.title = body.title.trim().slice(0, 80);
          }
          if (typeof body.subtitle === 'string') {
            banner.subtitle = body.subtitle.trim().slice(0, 120);
          }
          if (typeof body.buttonText === 'string') {
            banner.buttonText = body.buttonText.trim().slice(0, 30);
          }
          if (typeof body.imageOnly === 'boolean') {
            banner.imageOnly = body.imageOnly;
          }
          if (typeof body.imageUrl === 'string') {
            const img = body.imageUrl.trim();
            if (img && !img.startsWith('https://') &&
                !/^data:image\/(jpeg|png|webp);base64,/.test(img)) {
              return err(res, 400, 'Photo upload karo ya https:// wala link dalo.');
            }
            if (img.length > 900000) {
              return err(res, 400, 'Photo bahut badi hai.');
            }
            banner.imageUrl = img;
          }
          saveDb();
          return send(res, 200, pubBanner(banner));
        }
        if (adminBanner[2] && method === 'DELETE') {
          const i = (db.banners || [])
            .findIndex((b) => b.id === decodeURIComponent(adminBanner[2]));
          if (i < 0) return err(res, 404, 'Banner not found.');
          db.banners.splice(i, 1);
          saveDb();
          return send(res, 200, { ok: true });
        }
      }
      // ---- Game control ----
      if (pathName === '/api/admin/games' && method === 'GET') {
        return send(res, 200, db.games || []);
      }
      // Admin se bhi naya game control jod sakte ho (app me game
      // aane par ye apne aap bhi ban jata hai — upar register dekho).
      if (pathName === '/api/admin/games' && method === 'POST') {
        const name = String(body.name || '').trim().slice(0, 60);
        if (!name) return err(res, 400, 'Game ka naam likho.');
        const id = String(body.id || name).trim().toLowerCase()
          .replace(/\s+/g, '_');
        const game = ensureGame(id, name, body.items);
        if (!game) return err(res, 400, 'Game ka naam sahi likho.');
        saveDb();
        return send(res, 200, game);
      }
      const adminGame = pathName.match(/^\/api\/admin\/games\/(.+)$/);
      if (adminGame && (method === 'PATCH' || method === 'POST')) {
        const game = gameConfig(decodeURIComponent(adminGame[1]));
        if (!game) return err(res, 404, 'Game not found.');
        if (typeof body.enabled === 'boolean') game.enabled = body.enabled;
        const numField = (key, min, max) => {
          const v = parseInt(body[key], 10);
          if (Number.isFinite(v)) {
            game[key] = Math.max(min, Math.min(max, v));
          }
        };
        numField('minBet', 1, 100000000);
        numField('maxBet', 1, 1000000000);
        numField('multiplier', 1, 1000);
        numField('maxSelections', 1, 8);
        if (game.maxBet < game.minBet) game.maxBet = game.minBet;
        saveDb();
        return send(res, 200, game);
      }
      // ---- Agency banana / hatana ----
      if (pathName === '/api/admin/agencies' && method === 'GET') {
        return send(res, 200, {
          agencies: db.users.filter((u) => u.isAgency).map((u) => ({
            ...pubUser(u), email: u.email, balance: balance(u),
          })),
          transfers: (db.agencyTransfers || []).slice(-100).reverse(),
        });
      }
      const adminAgency = pathName.match(
        /^\/api\/admin\/users\/([^/]+)\/(make-agency|remove-agency)$/);
      if (adminAgency && method === 'POST') {
        const target = findUserRef(decodeURIComponent(adminAgency[1])) ||
          findUserRef(body.userId || body.funId || body.email);
        if (!target) return err(res, 404, 'User not found.');
        target.isAgency = adminAgency[2] === 'make-agency';
        if (target.isAgency) {
          target.agencyName = String(body.agencyName || target.name)
            .trim().slice(0, 60);
          target.agencySince = now();
        } else {
          target.agencyName = '';
        }
        saveDb();
        return send(res, 200, {
          ok: true, user: { ...pubUser(target), email: target.email },
        });
      }
      // ---- Gmail lock hatana ----
      // User ko Gmail issue ho to purane account se Gmail/Google
      // jod hata do: wahi Gmail se fir naya account ban sakega.
      // Purana account (coin/room) waisa hi rehta hai, bas us Gmail
      // se login nahi hoga. OTP lock bhi saaf, purane session band.
      if (pathName === '/api/admin/gmail-unlock' && method === 'POST') {
        const ref = body.userId || body.funId || body.email || body.target;
        const target = findUserRef(ref);
        const email = String(
          (target && target.email) || body.email || ref || '')
          .trim().toLowerCase();
        if (!target && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
          return err(res, 404,
            'User nahi mila. Fun ID, pura naam ya Gmail likho.');
        }
        if (email && db.otps) delete db.otps[email];
        let oldFunId = '';
        if (target) {
          oldFunId = target.funId;
          target.email = '';
          target.googleSub = '';
          target.gmailUnlockedAt = now();
          for (const k of Object.keys(db.refresh || {})) {
            if (db.refresh[k] === target.id) delete db.refresh[k];
          }
        }
        db.gmailUnlocks.push({
          id: uid(), email, oldUserId: target ? target.id : '',
          oldFunId, createdAt: now(),
        });
        saveDb();
        return send(res, 200, {
          ok: true, email, oldFunId,
          message: 'Gmail lock hat gaya. Ab is Gmail se naya account ban sakta hai.',
        });
      }
      if (pathName === '/api/admin/gmail-unlocks' && method === 'GET') {
        return send(res, 200, (db.gmailUnlocks || []).slice().reverse());
      }
      return err(res, 404, 'Not found.');
    }

    return err(res, 404, 'Not found.');
  } catch (e) {
    console.error(e);
    return err(res, 500, 'Server error. Please try again.');
  }
});

server.listen(PORT, () => {
  console.log(`Fun Chat server chal raha hai port ${PORT} par`);
});
