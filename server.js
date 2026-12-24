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
// Admin role keys (optional): set karo to Wallet Admin / Moderator
// alag key se chalega. Na set ho to sirf Super Admin (ADMIN_KEY).
const WALLET_ADMIN_KEY = process.env.WALLET_ADMIN_KEY || '';
const MODERATOR_KEY = process.env.MODERATOR_KEY || '';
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

// Broad ke main screen wale 20 naye gift (user 2026-12-24):
// purane 7 gift hata kar yahi 20 replace hue. Sab ki keemat
// 20,000 se 50,000 Coin ke beech, photo server ke gifts_20/
// folder me clear transparent PNG (shadow nahi, design same),
// wahi photo app ke andar bhi hai taaki udaan turant dikhe.
const GIFTS = [
  ['rose', 'Rose', 20000], ['heart', 'Heart', 25000],
  ['crown', 'Crown', 35000], ['car', 'Car', 45000],
  ['rocket', 'Rocket', 40000], ['castle', 'Castle', 50000],
  ['diamond', 'Diamond', 48000], ['perfume', 'Perfume', 24000],
  ['watch', 'Watch', 38000], ['handbag', 'Handbag', 30000],
  ['ring', 'Ring', 42000], ['necklace', 'Necklace', 36000],
  ['sunglasses', 'Sunglasses', 22000], ['champagne', 'Champagne', 28000],
  ['gift_box', 'Gift Box', 26000], ['lipstick', 'Lipstick', 21000],
  ['heel', 'Heel', 23000], ['wallet', 'Wallet', 27000],
  ['key', 'Key', 32000], ['suitcase', 'Suitcase', 34000],
].map(([id, name, coin]) => ({
  id: `gift:${id}`, name, priceCoin: coin, priceDiamond: coin / 2,
  category: 'popular',
  assetUrl: `gifts_20/${id}.png`, enabled: true,
}));

// 40 LUXURY gift (user 2026-12-24): Festival 10, Army 10,
// Ladies Dress 10, Teddy 5, Couple 5. Full-screen animated
// effect ke sath jayenge. Default keemat 100,000 Coin hai —
// asli keemat user Admin > Gifts se khud lagayega, Admin
// badle to app gift box me wahi keemat dikhegi. Photo server
// ke gifts_luxury/ folder me clear transparent PNG (shadow
// nahi), wahi photo app ke andar bhi hai.
const LUXURY_GIFTS = [
  ['diwali_diya', 'Diwali Diya', 'luxury_festival'],
  ['holi_thali', 'Holi Thali', 'luxury_festival'],
  ['rakhi', 'Rakhi', 'luxury_festival'],
  ['eid_lantern', 'Eid Lantern', 'luxury_festival'],
  ['christmas_tree', 'Christmas Tree', 'luxury_festival'],
  ['pongal_pot', 'Pongal Pot', 'luxury_festival'],
  ['onam_boat', 'Onam Boat', 'luxury_festival'],
  ['durga_puja', 'Durga Puja', 'luxury_festival'],
  ['ganesh', 'Ganesh', 'luxury_festival'],
  ['lohri', 'Lohri', 'luxury_festival'],
  ['army_helmet', 'Army Helmet', 'luxury_army'],
  ['army_tank', 'Army Tank', 'luxury_army'],
  ['fighter_jet', 'Fighter Jet', 'luxury_army'],
  ['navy_ship', 'Navy Ship', 'luxury_army'],
  ['army_medal', 'Army Medal', 'luxury_army'],
  ['parachute_soldier', 'Parachute Soldier', 'luxury_army'],
  ['army_truck', 'Army Truck', 'luxury_army'],
  ['army_helicopter', 'Army Helicopter', 'luxury_army'],
  ['flag_salute', 'Flag Salute', 'luxury_army'],
  ['amar_jawan', 'Amar Jawan', 'luxury_army'],
  ['red_saree', 'Red Saree', 'luxury_dress'],
  ['lehenga_choli', 'Lehenga Choli', 'luxury_dress'],
  ['evening_gown', 'Evening Gown', 'luxury_dress'],
  ['salwar_suit', 'Salwar Suit', 'luxury_dress'],
  ['bridal_dress', 'Bridal Dress', 'luxury_dress'],
  ['cocktail_dress', 'Cocktail Dress', 'luxury_dress'],
  ['anarkali_dress', 'Anarkali Dress', 'luxury_dress'],
  ['party_frock', 'Party Frock', 'luxury_dress'],
  ['silk_saree', 'Silk Saree', 'luxury_dress'],
  ['princess_gown', 'Princess Gown', 'luxury_dress'],
  ['pink_rose_teddy', 'Pink Rose Teddy', 'luxury_teddy'],
  ['princess_teddy', 'Princess Teddy', 'luxury_teddy'],
  ['royal_teddy', 'Royal Teddy', 'luxury_teddy'],
  ['angel_teddy', 'Angel Teddy', 'luxury_teddy'],
  ['balloon_teddy', 'Balloon Teddy', 'luxury_teddy'],
  ['couple_ring', 'Couple Ring', 'luxury_couple'],
  ['heart_lock', 'Heart Lock', 'luxury_couple'],
  ['couple_heart', 'Couple Heart', 'luxury_couple'],
  ['couple_mugs', 'Couple Mugs', 'luxury_couple'],
  ['wedding_couple', 'Wedding Couple', 'luxury_couple'],
] .map(([id, name, category]) => ({
  id: `gift:${id}`, name, priceCoin: 100000, priceDiamond: 50000,
  category, assetUrl: `gifts_luxury/${id}.png`, enabled: true,
}));
GIFTS.push(...LUXURY_GIFTS);

function seedContent() {
  const items = [];
  for (let i = 1; i <= 20; i++) {
    const n = String(i).padStart(2, '0');
    items.push({
      id: `frame:vip_frames/VIP_Frame_${n}`, kind: 'frame',
      name: `VIP Frame ${n}`, asset_key: `vip_frames/VIP_Frame_${n}.png`,
      price_coin: 50000, price_diamond: 25000, status: 'published',
      metadata: { pack: 'vip_frame_20', category: 'vip_frame' },
    });
  }
  // 30 Frame (user 2026-12-23): checker photo ki 5 line ke hisaab
  // se keemat — upar wali line 5,000 Coin, fir 10,000 / 15,000 /
  // 20,000 / 25,000 Coin. Photo server ke frames_30/ folder me hai.
  const frame30Rows = [
    [5000, [['CuteAnimal', 1], ['CuteAnimal', 2], ['CuteAnimal', 3],
      ['CuteAnimal', 4], ['CuteAnimal', 5], ['Fire', 1]]],
    [10000, [['Fire', 2], ['Fire', 3], ['Fire', 4], ['Fire', 5],
      ['Flower', 1], ['Flower', 2]]],
    [15000, [['Flower', 3], ['Flower', 4], ['Flower', 5],
      ['Flower', 6], ['Flower', 7], ['Flower', 8]]],
    [20000, [['Flower', 9], ['Flower', 10], ['Love', 1], ['Love', 2],
      ['Love', 3], ['Love', 4]]],
    [25000, [['Love', 5], ['Love', 6], ['Love', 7], ['Love', 8],
      ['Love', 9], ['Love', 10]]],
  ];
  const frame30Names = {
    CuteAnimal: 'Cute Animal', Fire: 'Fire', Flower: 'Flower', Love: 'Love',
  };
  for (const [price, row] of frame30Rows) {
    for (const [folder, i] of row) {
      const n = String(i).padStart(2, '0');
      items.push({
        id: `frame:frames_30/${folder}/Frame_${folder}_${n}`, kind: 'frame',
        name: `${frame30Names[folder]} Frame ${n}`,
        asset_key: `frames_30/${folder}/Frame_${folder}_${n}.png`,
        price_coin: price, price_diamond: price / 2, status: 'published',
        metadata: { pack: 'frame_30', category: folder.toLowerCase() },
      });
    }
  }
  // 30 Chat Bubble server par (user 2026-12-23): Flower 10,000,
  // Fire 15,000, CuteAnimal (Animal) 20,000, Love 50,000 Coin.
  // Photo server ke chat_bubbles_premium/ folder me hai.
  const bubbles = [
    ['Flower', 10, 10000], ['Fire', 5, 15000],
    ['CuteAnimal', 5, 20000], ['Love', 10, 50000],
  ];
  const bubbleNames = {
    Flower: 'Flower', Fire: 'Fire', CuteAnimal: 'Cute Animal', Love: 'Love',
  };
  // Sample design (user 2026-12-24): background saaf halka
  // rang usi bubble ke rang ka, sirf chhota icon right-neeche
  // kone par fixed size. Photo ab icon-only clear PNG hai.
  const bubbleColors = {
    Flower_01: ['#FBE5E4', '#60120E'],
    Flower_02: ['#FBE4E8', '#602C34'],
    Flower_03: ['#F4E4FB', '#4C1860'],
    Flower_04: ['#FBF5E4', '#604A0E'],
    Flower_05: ['#F1F8FD', '#0C516B'],
    Flower_06: ['#FBEEE4', '#60320E'],
    Flower_07: ['#E4F1FB', '#0E3C60'],
    Flower_08: ['#FBE4E9', '#60323C'],
    Flower_09: ['#EEE4FB', '#402360'],
    Flower_10: ['#FBE4E5', '#600E13'],
    Fire_01: ['#FBE7E4', '#601A0E'],
    Fire_02: ['#FBE6E4', '#60160E'],
    Fire_03: ['#FBE7E4', '#601F16'],
    Fire_04: ['#FBEFE4', '#60360E'],
    Fire_05: ['#E4E9FB', '#0E2060'],
    CuteAnimal_01: ['#F1F8FD', '#0C516B'],
    CuteAnimal_02: ['#F1F8FD', '#0C516B'],
    CuteAnimal_03: ['#FBE4E6', '#603538'],
    CuteAnimal_04: ['#FBEDE4', '#602F0E'],
    CuteAnimal_05: ['#FBEDE4', '#603417'],
    Love_01: ['#FBE5E4', '#60201F'],
    Love_02: ['#FBE4EA', '#602E3B'],
    Love_03: ['#FBF2E4', '#604D2D'],
    Love_04: ['#ECF0FB', '#354260'],
    Love_05: ['#FBECE4', '#604535'],
    Love_06: ['#E4F0FB', '#354C60'],
    Love_07: ['#FBE5E4', '#60100E'],
    Love_08: ['#FBE4EC', '#601932'],
    Love_09: ['#FBE4E6', '#60161D'],
    Love_10: ['#FBE4E9', '#60323D'],
  };
  // Halke rang wale bubble par comment kaala padhega, baaki par safed.
  const bubbleDarkText = new Set([
    'Flower_05', 'Flower_08', 'CuteAnimal_01', 'CuteAnimal_03',
    'Love_03', 'Love_04', 'Love_05', 'Love_10',
  ]);
  for (const [folder, count, price] of bubbles) {
    for (let i = 1; i <= count; i++) {
      const n = String(i).padStart(2, '0');
      items.push({
        id: `bubble:chat_bubbles_premium/${folder}/${folder}_${n}`,
        kind: 'chat_bubble', name: `${bubbleNames[folder]} Bubble ${n}`,
        asset_key: `chat_bubbles_premium/${folder}/${folder}_${n}.png`,
        price_coin: price, price_diamond: price / 2, status: 'published',
        metadata: {
          pack: 'chat_bubble_30_premium',
          category: folder.toLowerCase(),
          dark_text: true,
          bg_color: (bubbleColors[`${folder}_${n}`] || [])[0] || '#EAF4FB',
          text_color: (bubbleColors[`${folder}_${n}`] || [])[1] || '#0D5468',
        },
      });
    }
  }
  return items;
}

const GAME_ITEMS = {
  greedy_cafe: ['Coffee', 'Tea', 'Cake', 'Cookie', 'Juice', 'Shake', 'Pizza', 'Burger'],
  greedy_lion: ['Pizza', 'Samosa', 'Biscuit', 'Popcorn', 'Grapes', 'Cabbage', 'Corn', 'Cherry'],
  garden_greedy: ['Apple', 'Mango', 'Banana', 'Grapes', 'Orange', 'Papaya', 'Guava', 'Melon'],
  speed_prediction: ['Car', 'Bike', 'Bus', 'Truck', 'Train', 'Boat', 'Plane', 'Cycle'],
  // Food Wheel (HTML wala): 8 food item + Salad/Pizza combo alag.
  food_wheel: ['Sausage', 'Skewer', 'Chicken', 'Steak', 'Tomato', 'Corn', 'Broccoli', 'Carrot'],
  // Greedy Pro: 8 pod (user ke naye item 2026-12-23),
  // Pizza/Salad bonus round alag.
  greedy_pro: ['Watermelon', 'Pineapple', 'Mango', 'Peas', 'Sheep', 'Cow', 'Buffalo', 'Elephant'],
  // Bounty Racing (HTML wala): 10 car zone, 12 outer track slot.
  bounty_racing: ['Volkswagen', 'BMW', 'Mercedes-Benz', 'Jaguar',
    'Ferrari', 'Lamborghini', 'Bugatti', 'Bentley', 'Porsche',
    'Land Rover'],
};
// Food Wheel ke pakke niyam (HTML + rule photo): veg 5X, meat
// 10/15/25/45X, Salad (koi bhi veg) 1.25X, Pizza (koi bhi meat) 4.37X.
const FOOD_WHEEL = [
  { id: 'sausage', name: 'Sausage', mult: 10, type: 'meat', weight: 10 },
  { id: 'skewer', name: 'Skewer', mult: 15, type: 'meat', weight: 7 },
  { id: 'chicken', name: 'Chicken', mult: 25, type: 'meat', weight: 5 },
  { id: 'steak', name: 'Steak', mult: 45, type: 'meat', weight: 2 },
  { id: 'tomato', name: 'Tomato', mult: 5, type: 'veg', weight: 19 },
  { id: 'corn', name: 'Corn', mult: 5, type: 'veg', weight: 19 },
  { id: 'broccoli', name: 'Broccoli', mult: 5, type: 'veg', weight: 19 },
  { id: 'carrot', name: 'Carrot', mult: 5, type: 'veg', weight: 19 },
];
const FOOD_COMBOS = [
  { id: 'salad', name: 'Salad', mult: 1.25, type: 'veg' },
  { id: 'pizza', name: 'Pizza', mult: 4.37, type: 'meat' },
];
// Round: 30 second ka chakkar — 20s bet, 6s spin, 4s result.
const FW_CYCLE = 30000, FW_BET_MS = 20000, FW_SPIN_MS = 26000;
function fwRound(nowMs) {
  const slot = Math.floor(nowMs / FW_CYCLE);
  const off = nowMs - slot * FW_CYCLE;
  return { slot, off,
    phase: off < FW_BET_MS ? 'betting' : (off < FW_SPIN_MS ? 'spinning' : 'result') };
}
// Result server ke secret se banta hai — app pehle se nahi jaan sakta,
// aur har round ka result hamesha wahi rehta hai (history pakki).
function fwOutcome(slot) {
  const h = crypto.createHmac('sha256', SECRET)
    .update(`food-wheel:${slot}`).digest();
  const total = FOOD_WHEEL.reduce((a, f) => a + f.weight, 0);
  let r = h.readUInt32BE(0) % total;
  for (const f of FOOD_WHEEL) { if (r < f.weight) return f; r -= f.weight; }
  return FOOD_WHEEL[0];
}
function fwPayout(bet, winner) {
  if (bet.outcome === winner.id) return bet.amount * winner.mult;
  const combo = FOOD_COMBOS.find((c) => c.id === bet.outcome);
  if (combo && combo.type === winner.type) {
    return Math.floor(bet.amount * combo.mult);
  }
  return 0;
}
// Bet ka samay khatm hue round ka hisaab: jeet coin wallet me,
// gameLog me record. Ek bet ek hi baar settle hoga.
function settleFoodWheel() {
  if (!Array.isArray(db.foodWheelBets)) db.foodWheelBets = [];
  const { slot, phase } = fwRound(Date.now());
  let changed = false;
  for (const bet of db.foodWheelBets) {
    if (bet.settled) continue;
    if (bet.round > slot) continue;
    if (bet.round === slot && phase === 'betting') continue;
    const winner = fwOutcome(bet.round);
    bet.settled = true;
    bet.winner = winner.id;
    bet.payout = fwPayout(bet, winner);
    const u = (db.users || []).find((x) => x.id === bet.userId);
    if (u && bet.payout > 0) changeCoin(u, bet.payout, 'game_win', '', '', bet.id || '');
    db.gameLog = db.gameLog || [];
    db.gameLog.push({ id: uid(), userId: bet.userId, game: 'food_wheel',
      amount: bet.amount, payout: bet.payout, outcome: bet.outcome,
      winner: winner.id, round: bet.round, createdAt: now() });
    changed = true;
  }
  if (changed) saveDb();
  return changed;
}
// Greedy Pro ke naye item (user, 2026-12-23): fruit x5
// (Tarbooj/Ananas/Aam/Matar), animal x10/15/25/45
// (Bhed/Gay/Bhains/Hathi). Har round 3% Salad bonus (saaray
// fruit jeetein) aur 3% Pizza bonus (saaray animal jeetein);
// baki 94% me ek item weight se aata hai.
const GREEDY_PRO = [
  { id: 'watermelon', name: 'Watermelon', mult: 5, type: 'fruit', weight: 19 },
  { id: 'pineapple', name: 'Pineapple', mult: 5, type: 'fruit', weight: 19 },
  { id: 'mango', name: 'Mango', mult: 5, type: 'fruit', weight: 19 },
  { id: 'peas', name: 'Peas', mult: 5, type: 'fruit', weight: 19 },
  { id: 'sheep', name: 'Sheep', mult: 10, type: 'animal', weight: 10 },
  { id: 'cow', name: 'Cow', mult: 15, type: 'animal', weight: 7 },
  { id: 'buffalo', name: 'Buffalo', mult: 25, type: 'animal', weight: 5 },
  { id: 'elephant', name: 'Elephant', mult: 45, type: 'animal', weight: 2 },
];
// Round: 34 second ka chakkar — 25s choose, 6s spin, 3s result.
const GP_CYCLE = 34000, GP_BET_MS = 25000, GP_SPIN_MS = 31000;
function gpRound(nowMs) {
  const slot = Math.floor(nowMs / GP_CYCLE);
  const off = nowMs - slot * GP_CYCLE;
  return { slot, off,
    phase: off < GP_BET_MS ? 'betting' : (off < GP_SPIN_MS ? 'spinning' : 'result') };
}
// Result server ke secret se — app pehle se nahi jaan sakta, aur
// har round ka result hamesha wahi rehta hai (history pakki).
function gpOutcome(slot) {
  const h = crypto.createHmac('sha256', SECRET)
    .update(`greedy-pro:${slot}`).digest();
  const roll = h.readUInt32BE(0) % 10000;
  if (roll < 300) return { id: 'salad', name: 'Salad', type: 'fruit' };
  if (roll < 600) return { id: 'pizza', name: 'Pizza', type: 'animal' };
  const total = GREEDY_PRO.reduce((a, f) => a + f.weight, 0);
  let r = h.readUInt32BE(4) % total;
  for (const f of GREEDY_PRO) { if (r < f.weight) return f; r -= f.weight; }
  return GREEDY_PRO[0];
}
function gpPayout(bet, winner) {
  const food = GREEDY_PRO.find((f) => f.id === bet.outcome);
  if (!food) return 0;
  if (winner.id === food.id) return bet.amount * food.mult;
  // Bonus round: Salad me saaray fruit, Pizza me saaray animal
  // apne multiplier se jeette hain (HTML wala niyam).
  if ((winner.id === 'salad' && food.type === 'fruit') ||
      (winner.id === 'pizza' && food.type === 'animal')) {
    return bet.amount * food.mult;
  }
  return 0;
}
function dubaiDay(ms) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai',
    year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(ms));
}
// Bet ka samay khatm hue round ka hisaab: jeet coin wallet me,
// gameLog me record. Ek bet ek hi baar settle hoga.
function settleGreedyPro() {
  if (!Array.isArray(db.greedyProBets)) db.greedyProBets = [];
  const { slot, phase } = gpRound(Date.now());
  let changed = false;
  for (const bet of db.greedyProBets) {
    if (bet.settled) continue;
    if (bet.round > slot) continue;
    if (bet.round === slot && phase === 'betting') continue;
    const winner = gpOutcome(bet.round);
    bet.settled = true;
    bet.winner = winner.id;
    bet.payout = gpPayout(bet, winner);
    const u = (db.users || []).find((x) => x.id === bet.userId);
    if (u && bet.payout > 0) changeCoin(u, bet.payout, 'game_win', '', '', bet.id || '');
    db.gameLog = db.gameLog || [];
    db.gameLog.push({ id: uid(), userId: bet.userId, game: 'greedy_pro',
      amount: bet.amount, payout: bet.payout, outcome: bet.outcome,
      winner: winner.id, round: bet.round, createdAt: now() });
    changed = true;
  }
  if (changed) saveDb();
  return changed;
}

// Greedy Lion ke naye item (user, 2026-12-23): snack X45/X25/X15/X10
// (Pizza/Samosa/Biscuit/Popcorn), veg/fruit X5 (Angur/Patta Gobhi/
// Makka/Cherry). Har round 3.5% Salad bonus (saaray veg/fruit
// jeetein) aur 2.5% Pizza bonus (saaray snack jeetein); baki
// 94% me ek food weight se aata hai. Bonus ki id 'pizza_bonus' hai
// taaki Pizza item (X45) se takraye nahi.
const GREEDY_LION = [
  { id: 'pizza', name: 'Pizza', mult: 45, type: 'snack', weight: 2 },
  { id: 'samosa', name: 'Samosa', mult: 25, type: 'snack', weight: 4 },
  { id: 'biscuit', name: 'Biscuit', mult: 15, type: 'snack', weight: 7 },
  { id: 'popcorn', name: 'Popcorn', mult: 10, type: 'snack', weight: 11 },
  { id: 'grapes', name: 'Grapes', mult: 5, type: 'veg', weight: 19 },
  { id: 'cabbage', name: 'Cabbage', mult: 5, type: 'veg', weight: 19 },
  { id: 'corn', name: 'Corn', mult: 5, type: 'veg', weight: 19 },
  { id: 'cherry', name: 'Cherry', mult: 5, type: 'veg', weight: 19 },
];
// Round: 30 second ka chakkar — 20s bet, 6s spin, 4s result.
const GL_CYCLE = 30000, GL_BET_MS = 20000, GL_SPIN_MS = 26000;
function glRound(nowMs) {
  const slot = Math.floor(nowMs / GL_CYCLE);
  const off = nowMs - slot * GL_CYCLE;
  return { slot, off,
    phase: off < GL_BET_MS ? 'betting' : (off < GL_SPIN_MS ? 'spinning' : 'result') };
}
function glOutcome(slot) {
  const h = crypto.createHmac('sha256', SECRET)
    .update(`greedy-lion:${slot}`).digest();
  const roll = h.readUInt32BE(0) % 10000;
  if (roll < 350) return { id: 'salad', name: 'Salad', type: 'veg' };
  if (roll < 600) return { id: 'pizza_bonus', name: 'Pizza', type: 'snack' };
  const total = GREEDY_LION.reduce((a, f) => a + f.weight, 0);
  let r = h.readUInt32BE(4) % total;
  for (const f of GREEDY_LION) { if (r < f.weight) return f; r -= f.weight; }
  return GREEDY_LION[0];
}
function glPayout(bet, winner) {
  const food = GREEDY_LION.find((f) => f.id === bet.outcome);
  if (!food) return 0;
  if (winner.id === food.id) return bet.amount * food.mult;
  if ((winner.id === 'salad' && food.type === 'veg') ||
      (winner.id === 'pizza_bonus' && food.type === 'snack')) {
    return bet.amount * food.mult;
  }
  return 0;
}
function settleGreedyLion() {
  if (!Array.isArray(db.greedyLionBets)) db.greedyLionBets = [];
  const { slot, phase } = glRound(Date.now());
  let changed = false;
  for (const bet of db.greedyLionBets) {
    if (bet.settled) continue;
    if (bet.round > slot) continue;
    if (bet.round === slot && phase === 'betting') continue;
    const winner = glOutcome(bet.round);
    bet.settled = true;
    bet.winner = winner.id;
    bet.payout = glPayout(bet, winner);
    const u = (db.users || []).find((x) => x.id === bet.userId);
    if (u && bet.payout > 0) changeCoin(u, bet.payout, 'game_win', '', '', bet.id || '');
    db.gameLog = db.gameLog || [];
    db.gameLog.push({ id: uid(), userId: bet.userId, game: 'greedy_lion',
      amount: bet.amount, payout: bet.payout, outcome: bet.outcome,
      winner: winner.id, round: bet.round, createdAt: now() });
    changed = true;
  }
  if (changed) saveDb();
  return changed;
}

// Bounty Racing ke pakke niyam (HTML): 10 car zone grid order me,
// multiplier X2 se X100 tak, weight HTML wala (kul 101.6, isliye
// x100 karke integer rakha hai; chance weight ke hisaab se banta hai).
const BOUNTY_RACING = [
  { id: 'vw', name: 'Volkswagen', mult: 2, weight: 4950, prob: '49%~50%' },
  { id: 'bmw', name: 'BMW', mult: 5, weight: 1950, prob: '19%~20%' },
  { id: 'benz', name: 'Mercedes-Benz', mult: 8, weight: 1250, prob: '12%~13%' },
  { id: 'jaguar', name: 'Jaguar', mult: 18, weight: 550, prob: '5%~6%' },
  { id: 'ferrari', name: 'Ferrari', mult: 66, weight: 175, prob: '1.5%~2%' },
  { id: 'lambo', name: 'Lamborghini', mult: 50, weight: 250, prob: '2%~3%' },
  { id: 'bugatti', name: 'Bugatti', mult: 100, weight: 105, prob: '1%~1.1%' },
  { id: 'bentley', name: 'Bentley', mult: 88, weight: 130, prob: '1.1%~1.5%' },
  { id: 'porsche', name: 'Porsche', mult: 30, weight: 350, prob: '3%~4%' },
  { id: 'landrover', name: 'Land Rover', mult: 20, weight: 450, prob: '4%~5%' },
];
// Round: 40 second ka chakkar — 30s selection (HTML), 6s spin,
// 4s result. Result server ke secret se banta hai.
const BR_CYCLE = 40000, BR_BET_MS = 30000, BR_SPIN_MS = 36000;
function brRound(nowMs) {
  const slot = Math.floor(nowMs / BR_CYCLE);
  const off = nowMs - slot * BR_CYCLE;
  return { slot, off,
    phase: off < BR_BET_MS ? 'betting' : (off < BR_SPIN_MS ? 'spinning' : 'result') };
}
function brOutcome(slot) {
  const h = crypto.createHmac('sha256', SECRET)
    .update(`bounty-racing:${slot}`).digest();
  const total = BOUNTY_RACING.reduce((a, f) => a + f.weight, 0);
  let r = h.readUInt32BE(0) % total;
  for (const f of BOUNTY_RACING) { if (r < f.weight) return f; r -= f.weight; }
  return BOUNTY_RACING[0];
}
function settleBountyRacing() {
  if (!Array.isArray(db.bountyRacingBets)) db.bountyRacingBets = [];
  const { slot, phase } = brRound(Date.now());
  let changed = false;
  for (const bet of db.bountyRacingBets) {
    if (bet.settled) continue;
    if (bet.round > slot) continue;
    if (bet.round === slot && phase === 'betting') continue;
    const winner = brOutcome(bet.round);
    bet.settled = true;
    bet.winner = winner.id;
    bet.payout = bet.outcome === winner.id ? bet.amount * winner.mult : 0;
    const u = (db.users || []).find((x) => x.id === bet.userId);
    if (u && bet.payout > 0) changeCoin(u, bet.payout, 'game_win', '', '', bet.id || '');
    db.gameLog = db.gameLog || [];
    db.gameLog.push({ id: uid(), userId: bet.userId, game: 'bounty_racing',
      amount: bet.amount, payout: bet.payout, outcome: bet.outcome,
      winner: winner.id, round: bet.round, createdAt: now() });
    changed = true;
  }
  if (changed) saveDb();
  return changed;
}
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
    defaultGame('food_wheel', 'Food Wheel'),
    defaultGame('greedy_pro', 'Greedy Pro'),
    defaultGame('bounty_racing', 'Bounty Racing'),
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
      walletTx: [], auditLog: [], securityAlerts: [], sessions: {},
      usedRefresh: {}, deviceAccounts: {}, blocked: {}, deviceBans: {},
      followRequests: [], dmAccepted: [], dmIgnored: [],
      idempotency: {}, seq: 1000,
      luckyGift: { enabled: false, probabilities: null },
    };
    saveDb();
    }
  }
  if (!db.gifts || !db.gifts.length) db.gifts = GIFTS;
  if (!db.content) db.content = seedContent();
  // 20 VIP Frame Store FRAME section me (user 2026-12-23):
  // photo server ke vip_frames/ folder me hai, keemat 50,000 Coin,
  // Admin me Published. Ek baar ki migration hai — uske baad Admin
  // Draft/Disabled kare to server restart par wapas Published nahi hoga.
  if (!db.vipFramesPublishedV1) {
    for (const seed of seedContent().filter(
      (c) => c.metadata && c.metadata.pack === 'vip_frame_20')) {
      const item = db.content.find((c) => c.id === seed.id);
      if (!item) db.content.push(seed);
      else {
        item.name = seed.name; item.asset_key = seed.asset_key;
        item.price_coin = 50000; item.price_diamond = 25000;
        item.metadata = seed.metadata;
        if (item.status !== 'disabled') item.status = 'published';
      }
    }
    db.vipFramesPublishedV1 = true;
    saveDb();
  }
  // 30 Frame server par (user 2026-12-23): line ke hisaab se
  // 5,000 / 10,000 / 15,000 / 20,000 / 25,000 Coin, Published.
  // Ek baar ki migration — baad me Admin Draft/Disabled ya keemat
  // badle to server restart par wapas nahi hoga.
  if (!db.frame30PublishedV1) {
    for (const seed of seedContent().filter(
      (c) => c.metadata && c.metadata.pack === 'frame_30')) {
      const item = db.content.find((c) => c.id === seed.id);
      if (!item) db.content.push(seed);
      else {
        item.name = seed.name; item.asset_key = seed.asset_key;
        item.price_coin = seed.price_coin;
        item.price_diamond = seed.price_diamond;
        item.metadata = seed.metadata;
        if (item.status !== 'disabled') item.status = 'published';
      }
    }
    db.frame30PublishedV1 = true;
    saveDb();
  }
  // 30 Chat Bubble server par (user 2026-12-23): Flower 10,000,
  // Fire 15,000, Animal 20,000, Love 50,000 Coin, Published.
  // Ek baar ki migration — baad me Admin Draft/Disabled ya keemat
  // badle to server restart par wapas nahi hoga.
  if (!db.bubble30PublishedV1) {
    for (const seed of seedContent().filter(
      (c) => c.metadata && c.metadata.pack === 'chat_bubble_30_premium')) {
      const item = db.content.find((c) => c.id === seed.id);
      if (!item) db.content.push(seed);
      else {
        item.name = seed.name; item.asset_key = seed.asset_key;
        item.price_coin = seed.price_coin;
        item.price_diamond = seed.price_diamond;
        item.metadata = seed.metadata;
        if (item.status !== 'disabled') item.status = 'published';
      }
    }
    db.bubble30PublishedV1 = true;
    saveDb();
  }
  // Bubble photo se 'Hello everyone' hataya (user 2026-12-24):
  // comment bubble ke andar dikhega. Sirf dark_text metadata
  // taaza hoga, Admin ki keemat/status nahi badlegi.
  if (!db.bubbleCleanV2) {
    for (const seed of seedContent().filter(
      (c) => c.metadata && c.metadata.pack === 'chat_bubble_30_premium')) {
      const item = db.content.find((c) => c.id === seed.id);
      if (item) {
        item.metadata = { ...(item.metadata || {}),
          dark_text: !!(seed.metadata && seed.metadata.dark_text) };
      }
    }
    db.bubbleCleanV2 = true;
    saveDb();
  }
  // Bubble sample design (user 2026-12-24): saaf halka
  // background + chhota fixed icon. Sirf rang metadata taaza
  // hoga, Admin ki keemat/status nahi badlegi.
  if (!db.bubbleSampleV3) {
    for (const seed of seedContent().filter(
      (c) => c.metadata && c.metadata.pack === 'chat_bubble_30_premium')) {
      const item = db.content.find((c) => c.id === seed.id);
      if (item) {
        item.metadata = { ...(item.metadata || {}),
          dark_text: true,
          bg_color: seed.metadata.bg_color,
          text_color: seed.metadata.text_color };
      }
    }
    db.bubbleSampleV3 = true;
    saveDb();
  }
  // 20 naye gift (user 2026-12-24): purane gift poori tarah hata
  // kar yahi 20, keemat 20,000-50,000 Coin. Ek baar ki migration
  // hai — baad me Admin keemat badle ya OFF kare to server restart
  // par wapas nahi hoga. Gift log/history purana waise hi rahega.
  if (!db.gifts20V1) {
    db.gifts = GIFTS.map((g) => ({ ...g }));
    db.gifts20V1 = true;
    saveDb();
  }
  // 40 luxury gift (user 2026-12-24): ek baar ki migration.
  // Purane 20 gift ki Admin wali keemat/ON-OFF waise hi rahegi,
  // sirf category/photo taaza hogi; 40 luxury naye judenge.
  // Baad me Admin keemat badle to restart par wapas nahi hoga.
  if (!db.giftsLuxury40V1) {
    for (const seed of GIFTS) {
      const old = db.gifts.find((g) => g.id === seed.id);
      if (old) {
        old.name = seed.name;
        old.category = seed.category;
        old.assetUrl = seed.assetUrl;
      } else {
        db.gifts.push({ ...seed });
      }
    }
    db.giftsLuxury40V1 = true;
    saveDb();
  }
  // Naye Admin control ke hisse: purane data par bhi apne aap ban jayein.
  for (const k of ['notices', 'announcements', 'banners',
    'agencyTransfers', 'gmailUnlocks', 'adminLog']) {
    if (!Array.isArray(db[k])) db[k] = [];
  }
  if (!Array.isArray(db.games) || !db.games.length) db.games = seedGames();
  for (const g of seedGames()) ensureGame(g.id, g.name, g.items);
  if (!db.otps) db.otps = {};
  if (!db.refresh) db.refresh = {};
  // Security system (2026-12-24): naye hisse purane data par bhi.
  for (const k of ['walletTx', 'auditLog', 'securityAlerts',
    'followRequests', 'dmAccepted', 'dmIgnored']) {
    if (!Array.isArray(db[k])) db[k] = [];
  }
  for (const k of ['sessions', 'usedRefresh', 'deviceAccounts', 'blocked', 'deviceBans']) {
    if (!db[k] || typeof db[k] !== 'object') db[k] = {};
  }
  if (!db.idempotency || typeof db.idempotency !== 'object') db.idempotency = {};
  // Lucky Gift: exact probability owner ne nahi di (sirf multiplier
  // kul 8-10%). Purani Admin setting ho to wahi rakho, na ho to
  // default BAND rahega jab tak Owner/Admin probability set na kare.
  if (!db.luckyGift || typeof db.luckyGift !== 'object') {
    db.luckyGift = { enabled: false, probabilities: null };
  }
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
function makeRoomPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const dk = crypto.scryptSync(String(pw), salt, 32).toString('hex');
  return `scrypt:${salt}:${dk}`;
}
function checkRoomPassword(pw, stored) {
  if (String(stored).startsWith('scrypt:')) {
    const [, salt, dk] = String(stored).split(':');
    const got = crypto.scryptSync(String(pw), salt, 32).toString('hex');
    return got.length === dk.length &&
      crypto.timingSafeEqual(Buffer.from(got), Buffer.from(dk));
  }
  return hash(pw) === stored; // purana hash, agli baar badalne par naya
}
const b64u = (buf) => Buffer.from(buf).toString('base64url');


// ---------- Security helpers (2026-12-24 audit) ----------
const safeEq = (a, b) => {
  const x = Buffer.from(String(a || '')); const y = Buffer.from(String(b || ''));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
};
function securityAlert(kind, detail) {
  db.securityAlerts = db.securityAlerts || [];
  db.securityAlerts.push({ id: uid(), kind, detail: String(detail || '').slice(0, 300), at: now() });
  if (db.securityAlerts.length > 500) db.securityAlerts = db.securityAlerts.slice(-500);
}
function auditLog(actor, action, targetId, oldValue, newValue, status) {
  db.auditLog = db.auditLog || [];
  db.auditLog.push({
    id: uid(), actor: String(actor || '').slice(0, 80), action,
    targetId: targetId || '', oldValue: oldValue ?? null,
    newValue: newValue ?? null, status: status || 'success', at: now(),
  });
  if (db.auditLog.length > 2000) db.auditLog = db.auditLog.slice(-2000);
}
// Wallet ka permanent record: har coin badlav yaha likha jayega.
function recordTx(user, type, amount, prev, reason, adminId, refId, meta) {
  if (!user || !amount) return null;
  db.walletTx = db.walletTx || [];
  const m = meta || {};
  const tx = {
    id: uid(), userId: user.id, funId: user.funId || '', type,
    currency: m.currency || 'coin',
    senderId: m.senderId || '', receiverId: m.receiverId || '',
    giftId: m.giftId || '', giftName: m.giftName || '',
    giftCoinPrice: m.giftCoinPrice || 0,
    gemsAmount: m.gemsAmount || 0,
    coinsDeducted: m.coinsDeducted || 0,
    coinsReturned: m.coinsReturned || 0,
    previousBalance: prev, amount,
    newBalance: m.currency === 'gems' ? (user.gems || 0) : (user.coin || 0),
    adminId: adminId || '', reason: String(reason || '').slice(0, 200),
    refId: refId || '', status: 'SUCCESS', createdAt: now(),
  };
  db.walletTx.push(tx);
  if (db.walletTx.length > 20000) db.walletTx = db.walletTx.slice(-20000);
  return tx;
}
function changeCoin(user, delta, type, reason, adminId, refId, meta) {
  const prev = user.coin || 0;
  user.coin = Math.max(0, prev + delta);
  return recordTx(user, type, user.coin - prev, prev, reason, adminId, refId, meta);
}
// Gems ledger: 1 Coin gift value = 10 Gems receiver ko.
function changeGems(user, delta, type, reason, refId, meta) {
  const prev = user.gems || 0;
  user.gems = Math.max(0, prev + delta);
  return recordTx(user, type, user.gems - prev, prev, reason, '', refId,
    { ...(meta || {}), currency: 'gems' });
}
function securityAlert(kind, userId, detail) {
  db.securityAlerts = db.securityAlerts || [];
  db.securityAlerts.push({ id: uid(), kind, userId: userId || '',
    detail: String(detail || '').slice(0, 200), at: now() });
  if (db.securityAlerts.length > 2000) {
    db.securityAlerts = db.securityAlerts.slice(-2000);
  }
}
const LUCKY_KEYS = ['p10','p20','p30','p40','p50','p60','p70','p80',
  'p90','p100','x2','x3','x5'];
function luckyConfigValid(cfg) {
  if (!cfg || !cfg.probabilities) return false;
  let sum = 0; let mult = 0;
  for (const k of LUCKY_KEYS) {
    const v = Number(cfg.probabilities[k]);
    if (!Number.isFinite(v) || v < 0 || v > 100) return false;
    sum += v;
    if (k[0] === 'x') mult += v;
  }
  return Math.abs(sum - 100) < 0.001 && mult >= 8 && mult <= 10;
}
// Rate limit: IP/user ke hisaab se, memory me (server restart par reset).
const rateBuckets = new Map();
function rateLimited(key, limit, windowMs) {
  const t = Date.now();
  const arr = (rateBuckets.get(key) || []).filter((x) => t - x < windowMs);
  arr.push(t);
  rateBuckets.set(key, arr);
  if (rateBuckets.size > 10000) rateBuckets.clear();
  return arr.length > limit;
}
const clientIp = (req) => String(req.headers['x-forwarded-for'] || '')
  .split(',')[0].trim() || (req.socket && req.socket.remoteAddress) || 'unknown';
// Idempotency: wahi key dobara aaye to wahi jawab, coin dobara nahi katega.
function idemGet(req, scope) {
  const key = String(req.headers['idempotency-key'] || '').slice(0, 128);
  if (!key) return null;
  const rec = (db.idempotency || {})[`${scope}:${key}`];
  return rec && rec.exp > Date.now() ? rec : null;
}
function idemPut(req, scope, status, json) {
  const key = String(req.headers['idempotency-key'] || '').slice(0, 128);
  if (!key) return;
  db.idempotency = db.idempotency || {};
  db.idempotency[`${scope}:${key}`] = { status, json, exp: Date.now() + 24 * 3600 * 1000 };
  const keys = Object.keys(db.idempotency);
  if (keys.length > 5000) for (const k of keys.slice(0, 1000)) delete db.idempotency[k];
}
function signJwt(userId, sid) {
  const head = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const t = Math.floor(Date.now() / 1000);
  const body = b64u(JSON.stringify({
    sub: userId, sid: sid || '', iat: t, exp: t + 7 * 24 * 3600,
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
  if (!safeEq(sig, parts[2])) return null;
  try {
    const head = JSON.parse(Buffer.from(parts[0], 'base64url').toString());
    if (head.alg !== 'HS256') return null;
    const body = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
    if (!body.sub || !body.exp || body.exp < Date.now() / 1000) return null;
    // Naya token session ke sath: logout/ban par session band to
    // purana access token bhi usi pal band.
    if (body.sid) {
      const sess = (db.sessions || {})[body.sid];
      if (!sess || sess.revoked || sess.userId !== body.sub) return null;
      return { userId: body.sub, sid: body.sid };
    }
    return { userId: body.sub, sid: '' }; // purana token, expiry tak
  } catch (_) { return null; }
}
function revokeSession(sid) {
  if (!sid) return;
  if (db.sessions && db.sessions[sid]) db.sessions[sid].revoked = true;
  for (const [k, v] of Object.entries(db.refresh || {})) {
    if (v && typeof v === 'object' && v.sid === sid) delete db.refresh[k];
  }
}
function revokeAllSessions(userId) {
  for (const [sid, sess] of Object.entries(db.sessions || {})) {
    if (sess.userId === userId) sess.revoked = true;
  }
  for (const [k, v] of Object.entries(db.refresh || {})) {
    const owner = v && typeof v === 'object' ? v.userId : v;
    if (owner === userId) delete db.refresh[k];
  }
}
const deviceIdOf = (body) => String(
  (body && body.device && body.device.deviceId) || (body && body.deviceId) || '')
  .replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
// 1 device = max 2 Gmail account. Teesra account usi device par band.
function deviceAccountAllowed(user, deviceId) {
  if (!deviceId) return true;
  db.deviceAccounts = db.deviceAccounts || {};
  const list = db.deviceAccounts[deviceId] || [];
  if (!list.includes(user.id) && list.length >= 2) return false;
  if (!list.includes(user.id)) { list.push(user.id); db.deviceAccounts[deviceId] = list; }
  return true;
}
// ---------- Account rules (2026-12-24) ----------
// Temporary ban samay khatam hote hi apne aap hat jayega.
function refreshBan(u) {
  if (u && u.banned && u.banExpiresAt &&
      Date.parse(u.banExpiresAt) <= Date.now()) {
    u.banned = false; u.banType = ''; u.banReason = '';
    u.banExpiresAt = '';
    auditLog('system', 'temporary_ban_expired', u.id, true, false);
  }
  return u;
}
const isBanned = (u) => !!(refreshBan(u) && u.banned);
// Deletion: 7 din recovery window, uske baad login band,
// 30 din retention ke baad personal data anonymize.
function refreshDeletion(u) {
  if (!u || !u.deleteRequestedAt || u.anonymizedAt) return u;
  const t = Date.parse(u.deleteRequestedAt);
  if (Date.now() - t > 30 * 24 * 3600 * 1000) {
    u.name = 'Deleted User'; u.handle = ''; u.bio = '';
    u.email = ''; u.googleSub = ''; u.avatarUrl = ''; u.coverUrl = '';
    u.anonymizedAt = now();
    revokeAllSessions(u.id);
    auditLog('system', 'account_anonymized_30d', u.id, null, null);
  }
  return u;
}
const deletionExpired = (u) => !!(u && u.deleteRequestedAt &&
  Date.now() - Date.parse(u.deleteRequestedAt) > 7 * 24 * 3600 * 1000);
function accountStatus(u) {
  refreshBan(u); refreshDeletion(u);
  if (!u) return 'deleted';
  if (u.anonymizedAt) return 'deleted';
  if (u.deleteRequestedAt) return 'deletion_pending';
  if (u.recoveryPending) return 'recovery_pending';
  if (u.banned && u.banType === 'temporary') return 'temporarily_suspended';
  if (u.banned) return 'officially_banned';
  return 'active';
}
const deviceBanned = (deviceId) => !!(deviceId &&
  (db.deviceBans || {})[deviceId]);
// Account recovery snapshot (2026-12-24 defect fix): server data
// redeploy par ud jaye to same Gmail par nayi khali ID ban jati thi
// — profile pic aur Coin gayab. Ab server har login/me par ek
// SIGNED snapshot deta hai (ID, DP, naam, Coin/Gems/Diamond) jo
// phone rakhta hai. Nayi khali ID par wahi snapshot wapas aane se
// purani ID/DP/Coin laut aata hai. Sign server ke secret se hai —
// app/user nakli snapshot bana kar Coin nahi badha sakta, aur
// restore sirf bilkul khali nayi ID par ek baar hota hai.
function accountSnapshot(user) {
  const payload = {
    v: 1, email: String(user.email || '').toLowerCase(),
    sub: user.googleSub || '', funId: user.funId || '',
    name: user.name || '', handle: user.handle || '',
    bio: user.bio || '',
    avatarUrl: String(user.avatarUrl || '').length <= 400000
      ? (user.avatarUrl || '') : '',
    coverUrl: String(user.coverUrl || '').length <= 400000
      ? (user.coverUrl || '') : '',
    gender: user.gender || '', birthday: user.birthday || '',
    country: user.country || '', language: user.language || '',
    level: user.level || 1, vipLevel: user.vipLevel || 0,
    coin: user.coin || 0, diamond: user.diamond || 0,
    gems: user.gems || 0, iat: Date.now(),
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SECRET)
    .update(`snapshot.${body}`).digest('base64url');
  return `${body}.${sig}`;
}
function verifySnapshot(snap) {
  const parts = String(snap || '').split('.');
  if (parts.length !== 2) return null;
  const want = crypto.createHmac('sha256', SECRET)
    .update(`snapshot.${parts[0]}`).digest('base64url');
  if (!safeEq(parts[1], want)) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(parts[0], 'base64url').toString('utf8'));
    return payload && payload.v === 1 ? payload : null;
  } catch (_) { return null; }
}
function issueTokens(user, deviceId, keepSid) {
  db.sessions = db.sessions || {};
  const sid = keepSid || uid();
  if (!keepSid) {
    // 1 ID = max 2 device: teesra device aaye to sabse purana
    // session band (genuine user lock nahi hoga).
    const mine = Object.entries(db.sessions)
      .filter(([, x]) => x.userId === user.id && !x.revoked)
      .sort((a, b) => String(a[1].createdAt).localeCompare(String(b[1].createdAt)));
    const devices = new Set(mine.map(([, x]) => x.deviceId || 'unknown'));
    if (deviceId && !devices.has(deviceId)) {
      while (devices.size >= 2 && mine.length) {
        const [oldSid, old] = mine.shift();
        revokeSession(oldSid);
        devices.delete(old.deviceId || 'unknown');
      }
    }
    db.sessions[sid] = {
      userId: user.id, deviceId: deviceId || '', createdAt: now(),
      lastAt: now(), revoked: false,
    };
  } else if (db.sessions[sid]) {
    db.sessions[sid].lastAt = now();
  }
  const refreshToken = crypto.randomBytes(32).toString('base64url');
  db.refresh[hash(refreshToken)] = {
    userId: user.id, sid, deviceId: deviceId || '',
    exp: Date.now() + 30 * 24 * 3600 * 1000,
  };
  saveDb();
  return { accessToken: signJwt(user.id, sid), refreshToken,
    user: pubUser(user, true), balance: balance(user),
    snapshot: accountSnapshot(user) };
}
// ---------- Profile & Privacy (user 2026-12-24) ----------
// Badge tier server hi deta hai: mile hue gift ke kul coin par.
// 10K Blue, 20K Brown, 50K Pink, 70K Light Gold, 100K Gold.
function receivedGiftCoin(u) {
  return (db.giftLog || []).reduce((sum, g) =>
    g.receiverId === u.id ? sum + (g.coinValue || 0) : sum, 0);
}
function badgeFor(u) {
  const total = receivedGiftCoin(u);
  const tiers = [
    [100000, '100K', 'Gold'], [70000, '70K', 'Light Gold'],
    [50000, '50K', 'Pink'], [20000, '20K', 'Brown'],
    [10000, '10K', 'Blue'],
  ];
  for (const [need, label, color] of tiers) {
    if (total >= need) return { label, color, receivedGiftCoin: total };
  }
  return { label: '', color: '', receivedGiftCoin: total };
}
function privacyOf(u) {
  const p = (u && u.privacy) || {};
  return {
    showAge: p.showAge !== false,
    showBirthday: p.showBirthday !== false,
    showGender: p.showGender !== false,
    showCountry: p.showCountry !== false,
    showLanguage: p.showLanguage !== false,
    showGifts: p.showGifts !== false,
    locked: !!p.locked,
    messagePermission: ['everyone', 'mutual', 'none']
      .includes(p.messagePermission) ? p.messagePermission : 'everyone',
    followPermission: p.followPermission === 'none' ? 'none' : 'everyone',
  };
}
function ageOf(birthday) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(birthday || ''));
  if (!m) return null;
  const b = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  const t = new Date();
  let age = t.getUTCFullYear() - b.getUTCFullYear();
  if (t.getUTCMonth() < b.getUTCMonth() ||
      (t.getUTCMonth() === b.getUTCMonth() &&
       t.getUTCDate() < b.getUTCDate())) age -= 1;
  return age >= 0 && age <= 120 ? age : null;
}
function follows(a, b) {
  return !!a && !!b && (a.following || []).includes(b.id);
}
function mutualFollow(a, b) { return follows(a, b) && follows(b, a); }
function isBlockedEither(a, b) {
  const bl = db.blocked || {};
  return ((bl[a.id] || []).includes(b.id)) ||
    ((bl[b.id] || []).includes(a.id));
}
function pubUser(u, own, viewer) {
  if (!u) return null;
  const priv = privacyOf(u);
  const isOwn = !!own || (viewer && viewer.id === u.id);
  const mutual = viewer ? mutualFollow(viewer, u) : false;
  // Locked profile: mutual follow na ho to private jaankari API
  // se bhi nahi jayegi. Hidden field bhi API me nahi aayega.
  const canPrivate = isOwn || !priv.locked || mutual;
  const show = (flag) => isOwn || (canPrivate && flag);
  const badge = badgeFor(u);
  return {
    id: u.id, funId: u.funId, name: u.name, handle: u.handle || '',
    bio: canPrivate ? (u.bio || '') : '',
    avatarUrl: u.avatarUrl || '',
    coverUrl: canPrivate ? (u.coverUrl || '') : '',
    level: u.level || 1, vipLevel: u.vipLevel || 0, isPro: !!u.isPro,
    isAgency: !!u.isAgency, agencyName: u.agencyName || '',
    equippedBubbleId: u.equippedBubbleId || '',
    gender: show(priv.showGender) ? (u.gender || '') : '',
    birthday: show(priv.showBirthday) ? (u.birthday || '') : '',
    age: show(priv.showAge) ? ageOf(u.birthday) : null,
    country: show(priv.showCountry) ? (u.country || '') : '',
    language: show(priv.showLanguage) ? (u.language || '') : '',
    locked: priv.locked,
    badge: badge.label, badgeColor: badge.color,
    followersCount: db.users
      .filter((x) => (x.following || []).includes(u.id)).length,
    followingCount: (u.following || []).length,
    isFollowing: viewer ? follows(viewer, u) : false,
    followRequested: viewer ? (db.followRequests || [])
      .some((r) => r.fromId === viewer.id && r.toId === u.id) : false,
    isMutual: mutual,
    // Email sirf apni ID ko (dusro ki profile me nahi).
    ...(isOwn ? { email: u.email || '', status: accountStatus(u),
      createdAt: u.createdAt || '', privacy: priv,
      receivedGiftCoin: badge.receivedGiftCoin,
      deleteRequestedAt: u.deleteRequestedAt || '' } : {}),
  };
}
function balance(u) {
  return { coin: u.coin || 0, diamond: u.diamond || 0, gems: u.gems || 0 };
}
function findOrCreateUser({ email, name, avatarUrl, googleSub }) {
  // Same Gmail = wahi purani ID. Email hamesha chhote akshar me,
  // milan bhi case-insensitive — bade/chhote akshar ke farak se
  // nayi khali ID (DP/Coin gayab) nahi banni chahiye.
  email = String(email || '').trim().toLowerCase();
  let u = (googleSub && db.users.find((x) => x.googleSub === googleSub)) ||
    (email && db.users.find((x) =>
      String(x.email || '').trim().toLowerCase() === email)) || null;
  if (!u) {
    db.seq += 1;
    let funId = `FC${db.seq}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    while (db.users.some((x) => x.funId === funId)) {
      funId = `FC${db.seq}${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    }
    u = {
      id: uid(), funId,
      email: email || '', googleSub: googleSub || '',
      name: name || 'Fun Chat User', handle: '', bio: '',
      avatarUrl: avatarUrl || '', coverUrl: '',
      level: 1, vipLevel: 0, coin: 0, diamond: 0, gems: 0,
      following: [], inventory: [], dailyDay: 0, dailyDate: '',
      banned: false, banType: '', banReason: '', banExpiresAt: '',
      handleChangedAt: '', handleHistory: [], deleteRequestedAt: '',
      gender: '', birthday: '', country: '', language: '', privacy: {},
      isAgency: false, agencyName: '', createdAt: now(),
    };
    db.users.push(u);
  } else {
    if (name) u.name = u.name || name;
    if (avatarUrl && !u.avatarUrl) u.avatarUrl = avatarUrl;
    if (googleSub && !u.googleSub) u.googleSub = googleSub;
    // Email sirf Official Team badlegi — login se email apne aap nahi badlega.
    if (email && !u.email) u.email = email;
    else if (u.email) u.email = String(u.email).trim().toLowerCase();
  }
  saveDb();
  return u;
}

function pubRoom(r) {
  const host = db.users.find((u) => u.id === r.hostId);
  return {
    id: r.id, publicCode: r.publicCode, name: r.name,
    onlineCount: freshMemberIds(r).length,
    moderators: r.moderators || [], cohosts: r.cohosts || [],
    controlPresent: controlPresent(r),
    seatsLocked: !controlPresent(r),
    firstGiftAt: r.firstGiftAt || '', permanent: !!r.firstGiftAt,
    hostId: r.hostId, hostName: host ? host.name : '',
    avatarUrl: (host && host.avatarUrl) || r.avatarUrl || '', language: r.language || '',
    hashtag: r.hashtag || '', isLive: true, seatCount: 14,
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
    commentsEnabled: true, members: {}, bans: [], moderators: [],
    cohosts: [], firstGiftAt: '', banLog: [],
    seats: Array.from({ length: 14 }, (_, i) => ({
      seatNo: i + 1, userId: null, isMuted: false, isLocked: false,
      isCohost: i === 1,
    })),
    chat: [], battle: null,
    treasure: { currentBox: 1, filledCoin: 0, fillCost: 1000, bursts: [] },
    music: { playing: false, volume: 50, currentIndex: 0, queue: [] },
    createdAt: now(),
  };
  r.seats[0].userId = host.id;
  r.members[host.id] = now();
  auditLog(host.id, 'room_create', r.id, null, r.name);
  db.rooms.push(r);
  saveDb();
  return r;
}
// Host + Co-Host + 12 guest seat = 14. Purane room (12 seat wale)
// me seat 13-14 apne aap jud jayegi, warna 6v6 battle ki blue
// team ki aakhri 2 seat server par hoti hi nahi thi aur un par
// gift count nahi hota tha.
function ensureSeats(room) {
  if (!room) return room;
  room.moderators = room.moderators || [];
  room.cohosts = room.cohosts || [];
  room.bans = room.bans || [];
  room.banLog = room.banLog || [];
  room.members = room.members || {};
  if (!('firstGiftAt' in room)) {
    const g = (db.giftLog || []).find((x) => x.roomId === room.id);
    room.firstGiftAt = g ? g.createdAt : '';
  }
  room.seats = room.seats || [];
  while (room.seats.length < 14) {
    const no = room.seats.length + 1;
    room.seats.push({ seatNo: no, userId: null, isMuted: false,
      isLocked: false, isCohost: no === 2 });
  }
  // Purana room: seat 2 par baitha user hi co-host mana jayega.
  const s2 = room.seats[1];
  if (s2 && s2.userId && s2.userId !== room.hostId &&
      !room.cohosts.includes(s2.userId) &&
      !room.moderators.includes(s2.userId)) {
    room.cohosts.push(s2.userId);
  }
  return room;
}
// Disconnect: 2 minute se heartbeat nahi aaya to member gaya mana
// jayega, uski seat khali ho jayegi (Owner seat 1 pakki rehti hai).
const MEMBER_FRESH_MS = 120000;
function freshMemberIds(room) {
  const t = Date.now();
  return Object.keys(room.members || {}).filter((id) => {
    const at = Date.parse(room.members[id]);
    return !Number.isNaN(at) && t - at < MEMBER_FRESH_MS;
  });
}
function cleanupRoom(room) {
  const fresh = new Set(freshMemberIds(room));
  let changed = false;
  for (const id of Object.keys(room.members || {})) {
    if (!fresh.has(id)) { delete room.members[id]; changed = true; }
  }
  for (const seat of room.seats || []) {
    if (seat.userId && seat.seatNo !== 1 && !fresh.has(seat.userId)) {
      seat.userId = null; seat.isMuted = false; seat.mutedByStaff = false;
      changed = true;
    }
  }
  return changed;
}
function staffIds(room) {
  return [room.hostId, ...(room.moderators || []),
    ...(room.cohosts || [])];
}
// Control Team (Owner+2 Mod+2 Co-host) me se kam se kam ek
// host/control seat (seat 1-2 ya koi bhi seat) par baitha aur
// online ho, tabhi normal seat khulegi. Warna seat lock (backend).
function controlPresent(room) {
  const fresh = new Set(freshMemberIds(room));
  const staff = new Set(staffIds(room));
  return (room.seats || []).some((seat) =>
    seat.userId && staff.has(seat.userId) && fresh.has(seat.userId));
}
const roomById = (id) => ensureSeats(db.rooms.find((r) => r.id === id));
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
    imageOnly: b.imageOnly === true, details: b.details || '',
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
  if ((room.moderators || []).includes(userId)) return 'moderator';
  if ((room.cohosts || []).includes(userId)) return 'cohost';
  return 'member';
}
function canManage(room, userId) {
  return roleOf(room, userId) !== 'member';
}
function canMusic(room, userId) {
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
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store',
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
    let raw = ''; let tooBig = false;
    req.on('data', (c) => {
      raw += c;
      if (raw.length > 1600000) { tooBig = true; raw = ''; }
    });
    req.on('end', () => {
      if (tooBig) return resolve({ __tooBig: true });
      if (!raw) return resolve({});
      try { resolve(JSON.parse(raw)); }
      catch (_) { resolve({ __badJson: true }); }
    });
    req.on('error', () => resolve({ __badJson: true }));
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

// Content photo ka pura address: ASSET_BASE_URL set ho to wahi,
// warna isi server se (vip_frames/ folder server par hi hai).
function giftAssetUrl(req, gift) {
  if (!gift.assetUrl) return '';
  if (ASSET_BASE_URL) return `${ASSET_BASE_URL}/${gift.assetUrl}`;
  const proto = String(req.headers['x-forwarded-proto'] || 'http')
    .split(',')[0].trim();
  const host = req.headers.host || '';
  return host ? `${proto}://${host}/assets/${gift.assetUrl}` : '';
}
function contentAssetUrl(req, item) {
  if (!item.asset_key) return '';
  if (ASSET_BASE_URL) return `${ASSET_BASE_URL}/${item.asset_key}`;
  const proto = String(req.headers['x-forwarded-proto'] || 'http')
    .split(',')[0].trim();
  const host = req.headers.host || '';
  return host ? `${proto}://${host}/assets/${item.asset_key}` : '';
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const pathName = url.pathname.replace(/\/$/, '') || '/';
  const method = req.method;
  if (method === 'OPTIONS') return send(res, 200, { ok: true });
  const body = (method === 'GET' || method === 'DELETE') ? {} : await readBody(req);

  const authHeader = req.headers.authorization || '';
  const authInfo = verifyJwt(authHeader.replace(/^Bearer /, ''));
  const userId = authInfo ? authInfo.userId : null;
  const me = userId ? userById(userId) : null;
  const ip = clientIp(req);
  if (body && body.__tooBig) return err(res, 413, 'Request is too large.');
  if (body && body.__badJson) return err(res, 400, 'Wrong request format.');
  if (rateLimited(`all:${ip}`, 900, 60000)) {
    return err(res, 429, 'Too many requests. Please wait a little.');
  }
  const needAuth = () => {
    if (!me) { err(res, 401, 'Please login first.'); return false; }
    refreshBan(me); refreshDeletion(me);
    if (me.anonymizedAt || deletionExpired(me)) {
      err(res, 403, 'This account is deleted.'); return false;
    }
    return true;
  };
  // Official/temporary ban: chatroom interactive sab band,
  // baki app features (profile, wallet, history) chalte rahenge.
  const needInteractive = () => {
    if (!needAuth()) return false;
    if (isBanned(me)) {
      err(res, 403, me.banType === 'temporary'
        ? 'Your account is temporarily suspended from chatrooms.'
        : 'Your account is banned from chatrooms.');
      return false;
    }
    return true;
  };
  const adminKeyGiven = String(req.headers['x-admin-key'] || '');
  const adminRole = (ADMIN_KEY && safeEq(adminKeyGiven, ADMIN_KEY)) ? 'super_admin'
    : (WALLET_ADMIN_KEY && safeEq(adminKeyGiven, WALLET_ADMIN_KEY)) ? 'wallet_admin'
    : (MODERATOR_KEY && safeEq(adminKeyGiven, MODERATOR_KEY)) ? 'moderator' : '';
  const isAdmin = !!adminRole;
  const adminId = adminRole
    ? `${adminRole}:${String(req.headers['x-admin-id'] || 'panel').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40)}`
    : '';

  try {
    // ---------- Health ----------
    if (pathName === '/' || pathName === '/health') {
      return send(res, 200, {
        ok: true, app: 'Fun Chat Server', version: '1.0.0',
        database: 'ok', time: now(), voice: livekitConfigured(),
        durableStorage: DB_PATH.startsWith('/var/data') || !!process.env.DB_PATH,
      });
    }

    // ---------- Frame / Chat Bubble / Audio Emoji / Gift photo (server par) ----------
    // Sirf vip_frames/VIP_Frame_01..20.png, frames_30,
    // chat_bubbles_premium ke Flower/Love 01..10, CuteAnimal/Fire
    // 01..05 aur audio_emoji_3d ke 50 animated GIF (Love 01..20,
    // Kiss/Angry/Fight 01..10) — koi aur file nahi khulti.
    const frameAsset = pathName.match(
      /^\/assets\/(vip_frames\/VIP_Frame_(?:0[1-9]|1[0-9]|20)\.png|frames_30\/(?:Flower\/Frame_Flower_(?:0[1-9]|10)|Love\/Frame_Love_(?:0[1-9]|10)|CuteAnimal\/Frame_CuteAnimal_0[1-5]|Fire\/Frame_Fire_0[1-5])\.png|chat_bubbles_premium\/(?:Flower\/Flower_(?:0[1-9]|10)|Love\/Love_(?:0[1-9]|10)|CuteAnimal\/CuteAnimal_0[1-5]|Fire\/Fire_0[1-5])\.png|audio_emoji_3d\/(?:Love\/Love_(?:0[1-9]|1[0-9]|20)|Kiss\/Kiss_(?:0[1-9]|10)|Angry\/Angry_(?:0[1-9]|10)|Fight\/Fight_(?:0[1-9]|10))\.gif|gifts_luxury\/(?:diwali_diya|holi_thali|rakhi|eid_lantern|christmas_tree|pongal_pot|onam_boat|durga_puja|ganesh|lohri|army_helmet|army_tank|fighter_jet|navy_ship|army_medal|parachute_soldier|army_truck|army_helicopter|flag_salute|amar_jawan|red_saree|lehenga_choli|evening_gown|salwar_suit|bridal_dress|cocktail_dress|anarkali_dress|party_frock|silk_saree|princess_gown|pink_rose_teddy|princess_teddy|royal_teddy|angel_teddy|balloon_teddy|couple_ring|heart_lock|couple_heart|couple_mugs|wedding_couple)\.png|gifts_20\/(?:rose|heart|crown|car|rocket|castle|diamond|perfume|watch|handbag|ring|necklace|sunglasses|champagne|gift_box|lipstick|heel|wallet|key|suitcase)\.png)$/);
    if (frameAsset && method === 'GET') {
      const file = path.join(__dirname, ...frameAsset[1].split('/'));
      try {
        const data = fs.readFileSync(file);
        const isGif = frameAsset[1].endsWith('.gif');
        res.writeHead(200, {
          'Content-Type': isGif ? 'image/gif' : 'image/png',
          // Audio Emoji GIF badalte nahi — 7 din cache, dobara
          // khulne par turant dikhenge.
          'Cache-Control': isGif
            ? 'public, max-age=604800' : 'public, max-age=86400',
          'Access-Control-Allow-Origin': CORS_ORIGIN,
        });
        return res.end(data);
      } catch (_) {
        return err(res, 404, 'Photo not found.');
      }
    }

    // ---------- Login: sirf Google + Gmail ----------
    if (pathName === '/api/auth/google' && method === 'POST') {
      if (rateLimited(`auth:${ip}`, 60, 15 * 60000)) {
        return err(res, 429, 'Too many login tries. Please wait a little.');
      }
      const idToken = String(body.idToken || '');
      if (!idToken) return err(res, 400, 'Google login token missing.');
      const r = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
      if (!r.ok) return err(res, 401, 'Google login could not be verified.');
      const info = await r.json();
      if (!['accounts.google.com', 'https://accounts.google.com'].includes(info.iss) ||
          !info.sub || !info.email ||
          (info.exp && Number(info.exp) * 1000 < Date.now())) {
        return err(res, 401, 'Google login could not be verified.');
      }
      if (GOOGLE_WEB_CLIENT_ID && info.aud !== GOOGLE_WEB_CLIENT_ID) {
        return err(res, 401, 'Google login could not be verified.');
      }
      if (!GOOGLE_WEB_CLIENT_ID) {
        securityAlert('google_aud_not_set',
          'GOOGLE_WEB_CLIENT_ID env set nahi hai, aud check band hai.');
      }
      if (info.email_verified !== 'true' && info.email_verified !== true) {
        return err(res, 401, 'Google email is not verified.');
      }
      const user = findOrCreateUser({
        email: info.email, name: info.name,
        avatarUrl: info.picture, googleSub: info.sub,
      });
      const devId = deviceIdOf(body);
      if (deviceBanned(devId)) {
        securityAlert('device_ban_login_try', user.funId);
        return err(res, 403, 'This device is banned.');
      }
      refreshDeletion(user);
      if (user.anonymizedAt || deletionExpired(user)) {
        return err(res, 403, 'This account is deleted.');
      }
      if (user.deleteRequestedAt) {
        // 7 din ke andar login = account recover.
        user.deleteRequestedAt = '';
        auditLog(user.id, 'account_recovered_login', user.id, null, null);
      }
      if (!deviceAccountAllowed(user, devId)) {
        securityAlert('device_account_limit', user.funId);
        return err(res, 403, 'This device already has 2 accounts. Please use one of them.');
      }
      auditLog(user.id, 'login_google', user.id, null, devId ? 'device' : 'no-device');
      return send(res, 200, issueTokens(user, devId));
    }
    if (pathName === '/api/auth/email-otp/request' && method === 'POST') {
      const email = String(body.email || '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
        return err(res, 400, 'Please enter a correct Gmail address.');
      }
      if (rateLimited(`otp-req:${ip}:${email}`, 5, 3600000) ||
          rateLimited(`otp-ip:${ip}`, 20, 3600000)) {
        return err(res, 429, 'Too many login codes. Please wait a little.');
      }
      if (!BREVO_API_KEY || !EMAIL_FROM) {
        return err(res, 503,
          'Gmail login is not set up on the server yet. Please use Google login.');
      }
      const code = String(crypto.randomInt(100000, 1000000));
      db.otps[email] = {
        hash: hash(`${SECRET}:${email}:${code}`),
        exp: Date.now() + 10 * 60 * 1000, tries: 0,
      };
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
      if (rateLimited(`otp-verify:${ip}:${email}`, 10, 15 * 60000)) {
        return err(res, 429, 'Too many tries. Please wait a little.');
      }
      rec.tries = (rec.tries || 0) + 1;
      if (rec.tries > 5) {
        delete db.otps[email]; saveDb();
        securityAlert('otp_locked', email.split('@')[0]);
        return err(res, 429, 'Too many wrong codes. Please request a new code.');
      }
      if (!safeEq(hash(`${SECRET}:${email}:${code}`), rec.hash)) {
        saveDb();
        return err(res, 400, 'Wrong login code.');
      }
      delete db.otps[email];
      const user = findOrCreateUser({ email, name: email.split('@')[0] });
      const devId = deviceIdOf(body);
      if (deviceBanned(devId)) {
        securityAlert('device_ban_login_try', user.funId);
        return err(res, 403, 'This device is banned.');
      }
      refreshDeletion(user);
      if (user.anonymizedAt || deletionExpired(user)) {
        return err(res, 403, 'This account is deleted.');
      }
      if (user.deleteRequestedAt) {
        user.deleteRequestedAt = '';
        auditLog(user.id, 'account_recovered_login', user.id, null, null);
      }
      if (!deviceAccountAllowed(user, devId)) {
        return err(res, 403, 'This device already has 2 accounts. Please use one of them.');
      }
      auditLog(user.id, 'login_otp', user.id, null, devId ? 'device' : 'no-device');
      return send(res, 200, issueTokens(user, devId));
    }
    if (pathName === '/api/auth/refresh' && method === 'POST') {
      if (rateLimited(`refresh:${ip}`, 120, 15 * 60000)) {
        return err(res, 429, 'Too many requests. Please wait a little.');
      }
      const key = hash(body.refreshToken || '');
      const rec = db.refresh[key];
      if (!rec) {
        // Purana (rotation ho chuka) refresh token dobara aaya =
        // chori ka sanket: us user ke saare session band.
        const used = (db.usedRefresh || {})[key];
        if (used && used.exp > Date.now()) {
          revokeAllSessions(used.userId);
          securityAlert('refresh_reuse', used.userId);
          saveDb();
        }
        return err(res, 401, 'Session expired. Please login again.');
      }
      const ownerId = typeof rec === 'object' ? rec.userId : rec;
      const sid = typeof rec === 'object' ? rec.sid : '';
      const exp = typeof rec === 'object' ? rec.exp : 0;
      delete db.refresh[key];
      db.usedRefresh = db.usedRefresh || {};
      db.usedRefresh[key] = { userId: ownerId, exp: Date.now() + 30 * 24 * 3600 * 1000 };
      const user = userById(ownerId);
      if (!user || user.anonymizedAt || deletionExpired(user) || (exp && exp < Date.now()) ||
          (sid && db.sessions[sid] && db.sessions[sid].revoked)) {
        saveDb();
        return err(res, 401, 'Session expired. Please login again.');
      }
      const devId = deviceIdOf(body) ||
        (typeof rec === 'object' ? rec.deviceId : '') || '';
      return send(res, 200, issueTokens(user, devId, sid || undefined));
    }
    if (pathName === '/api/auth/logout' && method === 'POST') {
      // Logout = ye session server par band, purana access +
      // refresh token dono usi pal bekaar.
      if (authInfo && authInfo.sid) revokeSession(authInfo.sid);
      if (body.refreshToken) {
        const rec = db.refresh[hash(body.refreshToken)];
        if (rec && typeof rec === 'object' && rec.sid) revokeSession(rec.sid);
        delete db.refresh[hash(body.refreshToken)];
      }
      if (me) auditLog(me.id, 'logout', me.id, null, null);
      saveDb();
      return send(res, 200, { ok: true });
    }
    if (pathName === '/api/auth/logout-all' && method === 'POST') {
      if (!needAuth()) return;
      revokeAllSessions(me.id);
      auditLog(me.id, 'logout_all', me.id, null, null);
      saveDb();
      return send(res, 200, { ok: true });
    }

    // ---------- Me / wallet ----------
    if (pathName === '/api/me' && method === 'GET') {
      if (!needAuth()) return;
      return send(res, 200, { user: pubUser(me, true),
        balance: balance(me), snapshot: accountSnapshot(me) });
    }
    // Server data udne ke baad same Gmail ki khali nayi ID par
    // purani ID/DP/Coin wapas (signed snapshot se, sirf ek baar,
    // sirf bilkul khali account par — chalte account ka balance
    // isse kabhi nahi badlega).
    if (pathName === '/api/me/restore-snapshot' && method === 'POST') {
      if (!needAuth()) return;
      if (rateLimited(`restore:${me.id}`, 10, 3600000)) {
        return err(res, 429, 'Too many restore tries. Please wait.');
      }
      const snap = verifySnapshot(body.snapshot);
      if (!snap) {
        securityAlert('snapshot_bad_sign', me.funId);
        return err(res, 400, 'Recovery data could not be verified.');
      }
      const sameGmail = snap.email &&
        snap.email === String(me.email || '').toLowerCase();
      const sameSub = snap.sub && me.googleSub && snap.sub === me.googleSub;
      if (!sameGmail && !sameSub) {
        securityAlert('snapshot_wrong_account', me.funId);
        return err(res, 403, 'Recovery data is for a different account.');
      }
      const hasTx = (db.walletTx || []).some((t) => t.userId === me.id);
      const fresh = !hasTx && !(me.coin || 0) && !(me.gems || 0) &&
        !(me.diamond || 0) && !me.restoredAt;
      if (!fresh) {
        return send(res, 200, { ok: true, restored: false,
          user: pubUser(me, true), balance: balance(me),
          snapshot: accountSnapshot(me) });
      }
      if (snap.funId && snap.funId !== me.funId &&
          !db.users.some((x) => x.id !== me.id && x.funId === snap.funId)) {
        me.funId = snap.funId;
      }
      if (snap.name) me.name = snap.name;
      if (snap.handle && !db.users.some((x) => x.id !== me.id &&
          String(x.handle || '').toLowerCase() ===
            String(snap.handle).toLowerCase())) {
        me.handle = snap.handle;
      }
      if (snap.bio) me.bio = snap.bio;
      if (snap.avatarUrl) me.avatarUrl = snap.avatarUrl;
      if (snap.coverUrl) me.coverUrl = snap.coverUrl;
      if (snap.gender) me.gender = snap.gender;
      if (snap.birthday) me.birthday = snap.birthday;
      if (snap.country) me.country = snap.country;
      if (snap.language) me.language = snap.language;
      if (snap.level) me.level = snap.level;
      if (snap.vipLevel) me.vipLevel = snap.vipLevel;
      me.restoredAt = now();
      if (snap.coin > 0) {
        changeCoin(me, snap.coin, 'ACCOUNT_RESTORE',
          'Server data recovery (same Gmail)', '', '', {});
      }
      if (snap.gems > 0) {
        changeGems(me, snap.gems, 'ACCOUNT_RESTORE',
          'Server data recovery (same Gmail)', '', {});
      }
      if (snap.diamond > 0) {
        const prev = me.diamond || 0;
        me.diamond = prev + snap.diamond;
        recordTx(me, 'ACCOUNT_RESTORE', snap.diamond, prev,
          'Server data recovery (same Gmail)', '', '',
          { currency: 'diamond' });
      }
      auditLog(me.id, 'account_restore_snapshot', me.id,
        null, me.funId);
      saveDb();
      return send(res, 200, { ok: true, restored: true,
        user: pubUser(me, true), balance: balance(me),
        snapshot: accountSnapshot(me) });
    }
    if (pathName === '/api/me/wallet' && method === 'GET') {
      settleFoodWheel();
      settleGreedyPro();
      settleGreedyLion();
      settleBountyRacing();
      if (!needAuth()) return;
      const txs = (db.walletTx || []).filter((t) => t.userId === me.id);
      const sum = (f) => txs.filter(f)
        .reduce((a, t) => a + (t.amount || 0), 0);
      return send(res, 200, {
        ...balance(me),
        totalCoinReceived: sum((t) => t.currency !== 'gems' && t.amount > 0),
        totalCoinSpent: -sum((t) => t.currency !== 'gems' && t.amount < 0),
        totalCoinAdded: sum((t) => t.type === 'ADMIN_COIN_ADD' ||
          t.type === 'admin_coin_add'),
        totalCoinConverted: sum((t) => t.type === 'GEMS_CONVERSION' &&
          t.currency !== 'gems'),
        totalGemsEarned: sum((t) => t.currency === 'gems' && t.amount > 0),
        totalGemsConverted: -sum((t) => t.type === 'GEMS_CONVERSION' &&
          t.currency === 'gems'),
        conversion: { gems: 1000000, coins: 60000 },
        luckyGiftEnabled: !!(db.luckyGift && db.luckyGift.enabled &&
          luckyConfigValid(db.luckyGift)),
        snapshot: accountSnapshot(me),
      });
    }
    // Gems -> Coins: 1,000,000 Gems = 60,000 Coins, atomic, duplicate band.
    if (pathName === '/api/me/wallet/convert-gems' && method === 'POST') {
      if (!needAuth()) return;
      if (rateLimited(`convert:${me.id}`, 20, 60000)) {
        return err(res, 429, 'Too many conversions. Please wait a little.');
      }
      const convIdem = idemGet(req, `convert:${me.id}`);
      if (convIdem) return send(res, convIdem.status, convIdem.json);
      const gems = parseInt(body.gems, 10) || 0;
      if (gems < 100000 || gems % 100000 !== 0) {
        return err(res, 400,
          'Convert at least 100,000 Gems, in multiples of 100,000.');
      }
      if ((me.gems || 0) < gems) {
        return err(res, 400, 'Not enough Gems. Nothing was converted.');
      }
      const coins = gems * 6 / 100;
      changeGems(me, -gems, 'GEMS_CONVERSION', 'Gems to Coins', '',
        { gemsAmount: gems });
      changeCoin(me, coins, 'GEMS_CONVERSION', 'Gems to Coins', '', '',
        { gemsAmount: gems });
      if (gems >= 5000000) {
        securityAlert('large_gems_conversion', me.id, `${gems} gems`);
      }
      const out = { ok: true, gemsConverted: gems, coinsAdded: coins,
        balance: balance(me) };
      idemPut(req, `convert:${me.id}`, 200, out);
      saveDb();
      return send(res, 200, out);
    }
    // Future Play Billing sirf taiyaari: abhi active nahi, coin nahi milega.
    if (pathName === '/api/me/wallet/play-purchase' && method === 'POST') {
      if (!needAuth()) return;
      return err(res, 501,
        'Google Play Billing is not active yet. No coins were added.');
    }
    if (pathName === '/api/me/wallet/transactions' && method === 'GET') {
      if (!needAuth()) return;
      return send(res, 200, {
        items: (db.walletTx || []).filter((t) => t.userId === me.id)
          .slice(-100).reverse(),
      });
    }
    if (pathName === '/api/me/profile' && method === 'PATCH') {
      if (!needAuth()) return;
      // Fancy text: akshar gin kar kaato, emoji aadha na kate.
      const cut = (v, n) => Array.from(String(v || '').trim()).slice(0, n).join('');
      const name = cut(body.displayName, 40);
      if (name) me.name = name;
      if (body.email !== undefined &&
          String(body.email).trim().toLowerCase() !==
            String(me.email || '').toLowerCase()) {
        return err(res, 403,
          'Linked email can only be changed by the Official Team.');
      }
      if (body.handle !== undefined) {
        const newHandle = cut(String(body.handle).replace(/^@+/, ''), 30);
        if (newHandle && newHandle.toLowerCase() !==
            String(me.handle || '').toLowerCase()) {
          if (!/^[a-zA-Z0-9_.-]+$/.test(newHandle) ||
              /^(admin|official|funchat|fun_chat|support|moderator)$/i
                .test(newHandle)) {
            return err(res, 400, 'This username is not allowed.');
          }
          if (db.users.some((x) => x.id !== me.id &&
              String(x.handle || '').toLowerCase() ===
                newHandle.toLowerCase())) {
            return err(res, 400, 'This username is already taken.');
          }
          const last = me.handleChangedAt
            ? Date.parse(me.handleChangedAt) : 0;
          if (me.handle && last &&
              Date.now() - last < 15 * 24 * 3600 * 1000) {
            return err(res, 400,
              'Username can be changed only once in 15 days.');
          }
          me.handleHistory = me.handleHistory || [];
          me.handleHistory.push({
            oldHandle: me.handle || '', newHandle, at: now(),
          });
          me.handle = newHandle;
          me.handleChangedAt = now();
          auditLog(me.id, 'username_change', me.id,
            me.handleHistory[me.handleHistory.length - 1].oldHandle,
            newHandle);
        }
      }
      if (body.bio !== undefined) {
        const bio = cut(body.bio, 160);
        if (/https?:\/\/|www\./i.test(bio)) {
          return err(res, 400, 'Links are not allowed in bio.');
        }
        me.bio = bio;
      }
      if (body.gender !== undefined) {
        const g = String(body.gender || '').trim();
        if (!['', 'Male', 'Female', 'Other'].includes(g)) {
          return err(res, 400, 'Please choose a valid gender.');
        }
        me.gender = g;
      }
      if (body.birthday !== undefined) {
        const b = String(body.birthday || '').trim();
        if (b && (!/^\d{4}-\d{2}-\d{2}$/.test(b) ||
            ageOf(b) === null || Date.parse(b) > Date.now())) {
          return err(res, 400, 'Please choose a valid birthday.');
        }
        me.birthday = b;
      }
      if (body.country !== undefined) me.country = cut(body.country, 40);
      if (body.language !== undefined) me.language = cut(body.language, 40);
      if (body.privacy !== undefined &&
          body.privacy && typeof body.privacy === 'object') {
        const p = privacyOf(me);
        for (const k of ['showAge', 'showBirthday', 'showGender',
          'showCountry', 'showLanguage', 'showGifts', 'locked']) {
          if (typeof body.privacy[k] === 'boolean') p[k] = body.privacy[k];
        }
        if (['everyone', 'mutual', 'none']
            .includes(body.privacy.messagePermission)) {
          p.messagePermission = body.privacy.messagePermission;
        }
        if (['everyone', 'none'].includes(body.privacy.followPermission)) {
          p.followPermission = body.privacy.followPermission;
        }
        me.privacy = p;
        auditLog(me.id, 'privacy_update', me.id, null,
          p.locked ? 'locked' : 'public');
      }
      const img = (v, max) => typeof v === 'string' &&
        v.length <= max &&
        (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=\s]+$/.test(v) ||
          v.startsWith('https://'));
      if (body.avatarUrl === '') {
        me.avatarUrl = '';
        for (const r of db.rooms) if (r.hostId === me.id) r.avatarUrl = '';
      } else if (body.avatarUrl !== undefined && img(body.avatarUrl, 900000)) {
        me.avatarUrl = body.avatarUrl;
        // Profile DP hi chatroom DP hai: apne sab broad me wahi DP.
        for (const r of db.rooms) if (r.hostId === me.id) r.avatarUrl = me.avatarUrl;
      }
      if (body.coverUrl === '') me.coverUrl = '';
      else if (body.coverUrl !== undefined && img(body.coverUrl, 1600000)) {
        me.coverUrl = body.coverUrl;
      }
      auditLog(me.id, 'profile_update', me.id, null, null);
      saveDb();
      return send(res, 200, { user: pubUser(me, true) });
    }
    // Account delete request: 7 din recovery, 30 din retention.
    if (pathName === '/api/me/delete-account' && method === 'POST') {
      if (!needAuth()) return;
      if (!me.deleteRequestedAt) {
        me.deleteRequestedAt = now();
        auditLog(me.id, 'account_delete_request', me.id, null,
          me.deleteRequestedAt);
      }
      const requestedAt = me.deleteRequestedAt;
      revokeAllSessions(me.id);
      saveDb();
      return send(res, 200, {
        ok: true, status: 'deletion_pending', deleteRequestedAt: requestedAt,
        message: 'Login within 7 days to recover your account.',
      });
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
      if (coin) changeCoin(me, coin, 'reward', 'Daily login reward');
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
        .map((i) => ({
          itemId: i.itemId, kind: i.kind,
          active: true,
          equipped: i.kind === 'chat_bubble' &&
            i.itemId === (me.equippedBubbleId || ''),
        })));
    }
    // Khareeda hua chat bubble select/equip (user 2026-12-24):
    // equip wala bubble chatroom comment par lagega, comment
    // uske andar dikhega. Khali itemId = bubble hatana.
    if (pathName === '/api/me/bubble/equip' && method === 'POST') {
      if (!needAuth()) return;
      const itemId = String(body.itemId || '');
      if (!itemId) {
        me.equippedBubbleId = '';
        saveDb();
        return send(res, 200, { ok: true, equippedBubbleId: '' });
      }
      const item = db.content.find((c) => c.id === itemId &&
        c.kind === 'chat_bubble');
      const owned = (me.inventory || []).some((i) => i.itemId === itemId);
      if (!item || !owned) {
        return err(res, 404,
          'Buy this chat bubble first, then tap Use.');
      }
      me.equippedBubbleId = itemId;
      saveDb();
      return send(res, 200, { ok: true, equippedBubbleId: itemId });
    }
    if (pathName === '/api/me/store/purchase' && method === 'POST') {
      if (!needAuth()) return;
      const idemHit = idemGet(req, `store:${me.id}`);
      if (idemHit) return send(res, idemHit.status, idemHit.json);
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
      changeCoin(me, -price, 'store_purchase', item.name, '', item.id);
      me.inventory = me.inventory || [];
      me.inventory.push({ itemId: item.id, kind: item.kind, at: now() });
      const out = {
        alreadyOwned: false, amountPaid: price, balance: balance(me),
      };
      idemPut(req, `store:${me.id}`, 200, out);
      saveDb();
      return send(res, 200, out);
    }

    // ---------- Content / gifts catalog ----------
    if (pathName === '/api/content/manifest' && method === 'GET') {
      const kind = url.searchParams.get('kind') || '';
      const items = db.content
        .filter((c) => c.status === 'published' && (!kind || c.kind === kind))
        .map((c) => ({
          ...c,
          asset_url: contentAssetUrl(req, c),
        }));
      return send(res, 200, { items });
    }
    if (pathName === '/api/gifts' && method === 'GET') {
      return send(res, 200, db.gifts
        .filter((g) => g.enabled !== false)
        .map((g) => ({ ...g, asset_url: giftAssetUrl(req, g) })));
    }
    if (pathName === '/api/gifts/send' && method === 'POST') {
      if (!needInteractive()) return;
      if (rateLimited(`gift:${me.id}`, 120, 60000)) {
        return err(res, 429, 'Too many gifts too fast. Please wait a little.');
      }
      const giftIdem = idemGet(req, `gift:${me.id}`);
      if (giftIdem) return send(res, giftIdem.status, giftIdem.json);
      const gift = db.gifts.find((g) => g.id === body.giftId);
      const receiver = userById(body.receiverId);
      const qty = Math.max(1, Math.min(500, parseInt(body.qty, 10) || 1));
      if (!gift || gift.enabled === false) {
        return err(res, 404, 'This gift is not available yet. No coins were deducted.');
      }
      if (!receiver) return err(res, 404, 'Receiver not found.');
      const giftRoom = body.roomId ? roomById(body.roomId) : null;
      if (body.roomId && !giftRoom) {
        return err(res, 404, 'Room not found. No coins were deducted.');
      }
      // Room gift sirf seat par baithe user ko milega.
      if (giftRoom &&
          !giftRoom.seats.some((s) => s.userId === receiver.id)) {
        return err(res, 403,
          'Gift can only be sent to a seated user. No coins were deducted.');
      }
      if (giftRoom && (giftRoom.bans || []).includes(me.id)) {
        return err(res, 403, 'You are banned from this room.');
      }
      const total = gift.priceCoin * qty;
      if ((me.coin || 0) < total) {
        return err(res, 400, 'Not enough coins. No coins were deducted.');
      }
      const selfGift = receiver.id === me.id;
      const lucky = body.lucky === true;
      let returnedCoins = 0;
      let gemsCredit = total * 10;
      let luckyResult = null;
      if (lucky) {
        if (body.result !== undefined || body.returnedCoins !== undefined ||
            body.gems !== undefined) {
          securityAlert('lucky_tamper_try', me.id, gift.id);
          return err(res, 400, 'Lucky result is decided by the server.');
        }
        if (!db.luckyGift || !db.luckyGift.enabled ||
            !luckyConfigValid(db.luckyGift)) {
          return err(res, 403,
            'Lucky Gift is not enabled yet. No coins were deducted.');
        }
        const roll = crypto.randomInt(0, 1000000) / 10000;
        let acc = 0;
        for (const k of LUCKY_KEYS) {
          acc += Number(db.luckyGift.probabilities[k]);
          if (roll < acc) { luckyResult = k; break; }
        }
        if (!luckyResult) luckyResult = 'p10';
        if (luckyResult[0] === 'x') {
          returnedCoins = total * parseInt(luckyResult.slice(1), 10);
          gemsCredit = 0;
        } else {
          const pct = parseInt(luckyResult.slice(1), 10);
          returnedCoins = Math.floor(total * pct / 100);
          gemsCredit = (total - returnedCoins) * 10;
        }
      }
      const txType = lucky
        ? (selfGift ? 'SELF_LUCKY_GIFT' : 'LUCKY_GIFT')
        : (selfGift ? 'SELF_GIFT' : 'NORMAL_GIFT');
      const meta = { senderId: me.id, receiverId: receiver.id,
        giftId: gift.id, giftName: gift.name, giftCoinPrice: total,
        gemsAmount: gemsCredit, coinsDeducted: total,
        coinsReturned: returnedCoins };
      changeCoin(me, -total, txType, gift.name, '', gift.id, meta);
      if (returnedCoins > 0) {
        changeCoin(me, returnedCoins, txType, gift.name, '', gift.id, meta);
      }
      if (gemsCredit > 0) {
        changeGems(receiver, gemsCredit, txType, gift.name, gift.id, meta);
      }
      if (selfGift && rateLimited(`selfgift:${me.id}`, 30, 60000)) {
        securityAlert('rapid_self_gifting', me.id, gift.id);
      }
      const room = giftRoom;
      if (room && !room.firstGiftAt) room.firstGiftAt = now();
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
            // Coin battle me count hoga chahe gift kisi ko bhi jaye —
            // Host ko bheja gift gayab nahi hoga.
            if (seat) {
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
          } else if (seat) {
            const size = b.teamSize || 6;
            if (seat.seatNo <= 2) {
              // Host/Co-Host battle seat se bahar hai, lekin unko
              // bheja gift host side (scoreA) me count hoga —
              // coin battle me gayab nahi hoga.
              b.scoreA += total;
            } else {
              const guestNo = seat.seatNo - 2;
              if (guestNo <= size) b.scoreA += total;
              else if (guestNo <= size * 2) b.scoreB += total;
            }
          } else {
            // Bina seat wale user ko gift bhi host side count.
            b.scoreA += total;
          }
        }
      }
      db.giftLog.push({
        id: uid(), senderId: me.id, receiverId: receiver.id,
        giftId: gift.id, giftName: gift.name, qty, coinValue: total,
        roomId: body.roomId || '', battleGift, createdAt: now(),
      });
      const giftOut = { ok: true, balance: balance(me),
        selfGift, lucky, luckyResult, returnedCoins, gemsCredit,
        receiverGems: receiver.gems || 0 };
      idemPut(req, `gift:${me.id}`, 200, giftOut);
      saveDb();
      return send(res, 200, giftOut);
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
      if (!needInteractive()) return;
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
      if (method === 'POST' && sub !== '/leave' && isBanned(me)) {
        return err(res, 403, 'Your account is banned from chatrooms.');
      }
      if (sub === '' && method === 'DELETE') {
        if (room.hostId !== me.id) {
          return err(res, 403, 'Only the room Owner can delete this room.');
        }
        const gifted = room.firstGiftAt ||
          db.giftLog.some((g) => g.roomId === room.id);
        if (gifted) {
          return err(res, 403,
            'This room has received a gift and is permanent. It cannot be deleted.');
        }
        auditLog(me.id, 'room_delete', room.id, room.name, null);
        db.rooms = db.rooms.filter((r) => r.id !== room.id);
        saveDb();
        return send(res, 200, { ok: true });
      }
      const staffMatch = sub.match(
        /^\/staff\/(moderators|cohosts)(\/(remove))?$/);
      if (staffMatch && method === 'POST') {
        if (room.hostId !== me.id) {
          return err(res, 403, 'Only the room Owner can appoint staff.');
        }
        const list = staffMatch[1] === 'moderators'
          ? room.moderators : room.cohosts;
        const other = staffMatch[1] === 'moderators'
          ? room.cohosts : room.moderators;
        const target = userById(body.userId);
        if (!target) return err(res, 404, 'User not found.');
        if (staffMatch[3]) {
          const i = list.indexOf(target.id);
          if (i >= 0) list.splice(i, 1);
          auditLog(me.id, 'room_staff_remove', target.id,
            staffMatch[1], room.id);
        } else {
          if (target.id === room.hostId) {
            return err(res, 400, 'The Owner is already in control.');
          }
          if ((room.bans || []).includes(target.id)) {
            return err(res, 403, 'This user is banned from this room.');
          }
          if (!list.includes(target.id) && list.length >= 2) {
            return err(res, 403,
              staffMatch[1] === 'moderators'
                ? 'Only 2 Moderators can be appointed.'
                : 'Only 2 Co-Hosts can be appointed.');
          }
          const oi = other.indexOf(target.id);
          if (oi >= 0) other.splice(oi, 1);
          if (!list.includes(target.id)) list.push(target.id);
          auditLog(me.id, 'room_staff_appoint', target.id,
            room.id, staffMatch[1]);
        }
        saveDb();
        return send(res, 200, { ok: true, room: pubRoom(room),
          moderators: room.moderators, cohosts: room.cohosts });
      }
      if (sub === '/unban' && method === 'POST') {
        if (room.hostId !== me.id) {
          return err(res, 403, 'Only the room Owner can remove a room ban.');
        }
        room.bans = (room.bans || []).filter((id) => id !== body.userId);
        room.banLog.push({ userId: body.userId, action: 'unban',
          by: me.id, at: now() });
        auditLog(me.id, 'room_unban', body.userId, room.id, null);
        saveDb();
        return send(res, 200, { ok: true });
      }
      if (sub === '/join' && method === 'POST') {
        if ((room.bans || []).includes(me.id)) {
          return err(res, 403, 'You are banned from this room.');
        }
        if (room.passwordHash && room.hostId !== me.id &&
            !checkRoomPassword(body.password || '', room.passwordHash)) {
          return err(res, 403, 'Wrong room password.');
        }
        cleanupRoom(room);
        room.members[me.id] = now();
        saveDb();
        return send(res, 200, { role: roleOf(room, me.id),
          controlPresent: controlPresent(room), room: pubRoom(room) });
      }
      if (sub === '/leave' && method === 'POST') {
        delete room.members[me.id];
        for (const s of room.seats) if (s.userId === me.id && room.hostId !== me.id) s.userId = null;
        saveDb();
        return send(res, 200, { ok: true });
      }
      if (sub === '/seats' && method === 'GET') {
        // Poll hi heartbeat hai: app har second seats mangta hai.
        if (!(room.bans || []).includes(me.id)) {
          room.members[me.id] = now();
        }
        if (cleanupRoom(room)) saveDb();
        return send(res, 200, room.seats);
      }
      if (sub === '/control' && method === 'GET') {
        room.members[me.id] = now();
        cleanupRoom(room);
        return send(res, 200, {
          role: roleOf(room, me.id),
          moderators: room.moderators, cohosts: room.cohosts,
          controlPresent: controlPresent(room),
          seatsLocked: !controlPresent(room),
          permanent: !!room.firstGiftAt, room: pubRoom(room),
        });
      }
      if ((room.bans || []).includes(me.id) && method === 'POST') {
        return err(res, 403, 'You are banned from this room.');
      }
      const seatMatch = sub.match(/^\/seats\/(\d+)(\/(remove|assign|lock))?$/);
      if (seatMatch && method === 'POST') {
        const seat = room.seats[parseInt(seatMatch[1], 10) - 1];
        if (!seat) return err(res, 404, 'Seat not found.');
        const action = seatMatch[3] || '';
        cleanupRoom(room);
        room.members[me.id] = now();
        if (action === 'remove') {
          if (!canManage(room, me.id) && seat.userId !== me.id) {
            return err(res, 403, 'Only room staff can do this.');
          }
          if (seat.userId === room.hostId && me.id !== room.hostId) {
            return err(res, 403, 'The Owner cannot be removed from the seat.');
          }
          if (roleOf(room, me.id) !== 'owner' && seat.userId &&
              seat.userId !== me.id &&
              roleOf(room, seat.userId) !== 'member') {
            return err(res, 403, 'Only the Owner can remove room staff.');
          }
          voiceMute(room, seat.userId);
          seat.userId = null; seat.mutedByStaff = false;
        } else if (action === 'assign') {
          if (!canManage(room, me.id)) return err(res, 403, 'Only room staff can do this.');
          if (!controlPresent(room) &&
              roleOf(room, body.userId) === 'member') {
            return err(res, 403,
              'Seats are locked until the Owner, a Moderator or a Co-Host is seated.');
          }
          const assignTarget = userById(body.userId);
          if (!assignTarget || (room.bans || []).includes(body.userId)) {
            return err(res, 404, 'User not found.');
          }
          if (seat.seatNo === 1 && body.userId !== room.hostId) {
            return err(res, 403, 'Host seat is only for the Host.');
          }
          if (seat.userId && seat.userId !== body.userId) {
            voiceMute(room, seat.userId);
          }
          if (seat.seatNo === 2 &&
              roleOf(room, body.userId) === 'member') {
            return err(res, 403, 'The Co-Host seat is only for room staff.');
          }
          for (const s of room.seats) if (s.userId === body.userId) s.userId = null;
          seat.userId = body.userId; seat.mutedByStaff = false;
          room.members[body.userId] = room.members[body.userId] || now();
        } else if (action === 'lock') {
          if (!canManage(room, me.id)) return err(res, 403, 'Only room staff can do this.');
          seat.isLocked = !!body.locked;
          if (seat.isLocked) { voiceMute(room, seat.userId); seat.userId = null; }
        } else {
          if (seat.seatNo === 1 && me.id !== room.hostId) {
            return err(res, 403, 'Host seat is only for the Host.');
          }
          if (seat.seatNo === 2 && roleOf(room, me.id) === 'member') {
            return err(res, 403, 'The Co-Host seat is only for room staff.');
          }
          if (!controlPresent(room) &&
              roleOf(room, me.id) === 'member') {
            return err(res, 403,
              'Seats are locked until the Owner, a Moderator or a Co-Host is seated.');
          }
          if (seat.isLocked && !canManage(room, me.id)) return err(res, 403, 'This seat is locked.');
          if (seat.userId && seat.userId !== me.id) {
            return err(res, 409, 'This seat is already taken.');
          }
          for (const s of room.seats) if (s.userId === me.id) s.userId = null;
          seat.userId = me.id;
          seat.isMuted = false; seat.mutedByStaff = false;
        }
        room.members[me.id] = now();
        saveDb();
        return send(res, 200, { ok: true, seats: room.seats });
      }
      if (sub === '/chat' && method === 'GET') {
        return send(res, 200, room.chat.slice(-80).map((m) => {
          const bubble = m.bubbleId
            ? db.content.find((c) => c.id === m.bubbleId) : null;
          return {
            ...m,
            bubbleUrl: m.bubbleAssetKey
              ? contentAssetUrl(req, { asset_key: m.bubbleAssetKey }) : '',
            bubbleBg: m.bubbleBg || (bubble && bubble.metadata &&
              bubble.metadata.bg_color) || '',
            bubbleTextColor: m.bubbleTextColor || (bubble &&
              bubble.metadata && bubble.metadata.text_color) || '',
          };
        }));
      }
      if (sub === '/chat' && method === 'POST') {
        if ((room.bans || []).includes(me.id)) {
          return err(res, 403, 'You are banned from this room.');
        }
        if (room.commentsEnabled === false && !canManage(room, me.id)) {
          return err(res, 403, 'Comments are closed in this room.');
        }
        if (rateLimited(`chat:${me.id}`, 40, 60000)) {
          return err(res, 429, 'Too many messages too fast. Please wait a little.');
        }
        // Comment limit 150 character (user 2026-12-24).
        const text = String(body.body || '').trim().slice(0, 150);
        if (!text) return err(res, 400, 'Message is empty.');
        const msg = { id: uid(), userId: me.id, body: text, createdAt: now() };
        // Equip wala chat bubble comment ke sath jayega taaki
        // dusre user ko bhi wahi bubble + comment dikhe.
        // Sticker/gift/audio token par bubble nahi lagega.
        const isToken = /^\[(sticker|emoji|audio-emoji|gift-fly|hindi-sticker):/.test(text);
        if (!isToken && me.equippedBubbleId &&
            (me.inventory || []).some(
              (i) => i.itemId === me.equippedBubbleId)) {
          const bubble = db.content.find(
            (c) => c.id === me.equippedBubbleId &&
              c.kind === 'chat_bubble');
          if (bubble && bubble.asset_key) {
            msg.bubbleId = bubble.id;
            msg.bubbleAssetKey = bubble.asset_key;
            msg.bubbleDarkText = true;
            msg.bubbleBg = (bubble.metadata &&
              bubble.metadata.bg_color) || '#EAF4FB';
            msg.bubbleTextColor = (bubble.metadata &&
              bubble.metadata.text_color) || '#0D5468';
          }
        }
        room.chat.push(msg);
        if (room.chat.length > 500) room.chat = room.chat.slice(-500);
        room.members[me.id] = now();
        saveDb();
        return send(res, 201, {
          ...msg,
          bubbleUrl: msg.bubbleAssetKey
            ? contentAssetUrl(req, { asset_key: msg.bubbleAssetKey }) : '',
        });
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
          return err(res, 403, 'Only room staff can do this.');
        }
        if (targetId === room.hostId && me.id !== room.hostId) {
          return err(res, 403, 'The Owner cannot be muted by staff.');
        }
        if (roleOf(room, me.id) !== 'owner' && targetId !== me.id &&
            roleOf(room, targetId) !== 'member') {
          return err(res, 403, 'Only the Owner can mute room staff.');
        }
        const seat = room.seats.find((s) => s.userId === targetId);
        if (!seat) return err(res, 403, 'Only seated users have a mic.');
        // Staff ne mute kiya to user khud unmute nahi kar sakega.
        if (targetId === me.id && !body.muted && seat.mutedByStaff) {
          return err(res, 403,
            'Room staff muted you. Only room staff can unmute you.');
        }
        seat.isMuted = !!body.muted;
        seat.mutedByStaff = targetId !== me.id && !!body.muted;
        // Host mute kare to LiveKit par bhi bolna band. Unmute par
        // app naya token lekar khud jud jata hai.
        if (body.muted) voiceMute(room, targetId);
        saveDb();
        return send(res, 200, { ok: true });
      }
      if ((sub === '/kick' || sub === '/ban') && method === 'POST') {
        if (!canManage(room, me.id)) return err(res, 403, 'Only room staff can do this.');
        if (body.userId === room.hostId) {
          return err(res, 403, 'Host cannot be removed from the room.');
        }
        if (roleOf(room, me.id) !== 'owner' &&
            roleOf(room, body.userId) !== 'member') {
          return err(res, 403, 'Only the Owner can remove room staff.');
        }
        auditLog(me.id, sub === '/ban' ? 'room_ban' : 'room_kick',
          body.userId, room.id, null);
        delete room.members[body.userId];
        for (const s of room.seats) if (s.userId === body.userId) s.userId = null;
        if (sub === '/ban' && !room.bans.includes(body.userId)) {
          room.bans.push(body.userId);
          room.banLog.push({ userId: body.userId, action: 'ban',
            by: me.id, reason: String(body.reason || '').slice(0, 200),
            at: now() });
          room.moderators = room.moderators.filter((id) => id !== body.userId);
          room.cohosts = room.cohosts.filter((id) => id !== body.userId);
        }
        // Kick/ban = LiveKit room se turant bahar, awaaz usi pal band.
        voiceRemove(room, body.userId);
        saveDb();
        return send(res, 200, { ok: true });
      }
      if (sub === '/settings' && method === 'PATCH') {
        if (room.hostId !== me.id) return err(res, 403, 'Only the room Owner can change room settings.');
        if (typeof body.name === 'string' && body.name.trim()) room.name = body.name.trim().slice(0, 60);
        if (typeof body.announcement === 'string') room.announcement = body.announcement.slice(0, 200);
        if (typeof body.wallpaperUrl === 'string' &&
            (body.wallpaperUrl === '' || body.wallpaperUrl.startsWith('https://') ||
             /^data:image\/(png|jpeg|jpg|webp);base64,/.test(body.wallpaperUrl)) &&
            body.wallpaperUrl.length <= 1600000) {
          room.wallpaperUrl = body.wallpaperUrl;
        }
        if (typeof body.commentsEnabled === 'boolean') room.commentsEnabled = body.commentsEnabled;
        if (typeof body.locked === 'boolean') room.locked = body.locked;
        if (typeof body.password === 'string') {
          room.passwordHash = body.password
            ? makeRoomPassword(body.password.slice(0, 64)) : '';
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
          changeCoin(me, 1000, 'reward', 'Treasure box');
          // Treasure Gift free reward: app ke sabse saste FRAME /
          // Chat Bubble me se jo abhi tak nahi mila, wahi free
          // inventory me jayega (box number se baari-baari).
          me.inventory = me.inventory || [];
          const wantKind = burst.boxNo % 2 === 1 ? 'frame' : 'chat_bubble';
          const freeItem = db.content
            .filter((c) => c.kind === wantKind && c.status === 'published' &&
              !me.inventory.some((i) => i.itemId === c.id))
            .sort((a, b) => (a.price_coin || 0) - (b.price_coin || 0))[0] ||
            db.content
              .filter((c) => (c.kind === 'frame' || c.kind === 'chat_bubble') &&
                c.status === 'published' &&
                !me.inventory.some((i) => i.itemId === c.id))
              .sort((a, b) => (a.price_coin || 0) - (b.price_coin || 0))[0];
          if (freeItem) {
            me.inventory.push({ itemId: freeItem.id, kind: freeItem.kind, at: now() });
          }
          saveDb();
          return send(res, 200, {
            ok: true, coin: 1000, balance: balance(me),
            rewardItemId: freeItem ? freeItem.id : '',
            rewardItemKind: freeItem ? freeItem.kind : '',
            rewardItemName: freeItem ? freeItem.name : '',
          });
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
        .slice(0, 30).map((u) => pubUser(u)));
    }
    const userMatch = pathName.match(/^\/api\/users\/([^/]+)(\/(follow|unfollow|following|followers|received-gifts))?$/);
    if (userMatch) {
      const target = userById(userMatch[1]);
      if (!target) return err(res, 404, 'User not found.');
      const action = userMatch[3] || '';
      if (!action && method === 'GET') {
        return send(res, 200, pubUser(target, false, me));
      }
      if (!needAuth()) return;
      const priv = privacyOf(target);
      const canPrivate = target.id === me.id || !priv.locked ||
        mutualFollow(me, target);
      if (action === 'received-gifts' && method === 'GET') {
        if (!canPrivate || (target.id !== me.id && !priv.showGifts)) {
          return err(res, 403, 'This profile is locked.');
        }
        const by = {};
        for (const g of db.giftLog) {
          if (g.receiverId === target.id) {
            by[g.giftName] = (by[g.giftName] || 0) + g.qty;
          }
        }
        return send(res, 200, Object.entries(by)
          .map(([name, count]) => ({ name, count }))
          .sort((a, b) => b.count - a.count));
      }
      if (action === 'following' && method === 'GET') {
        if (!canPrivate) return err(res, 403, 'This profile is locked.');
        return send(res, 200, {
          following: (target.following || [])
            .map(userById).filter(Boolean)
            .map((u) => pubUser(u, false, me)),
        });
      }
      if (action === 'followers' && method === 'GET') {
        if (!canPrivate) return err(res, 403, 'This profile is locked.');
        return send(res, 200, {
          followers: db.users
            .filter((u) => (u.following || []).includes(target.id))
            .map((u) => pubUser(u, false, me)),
        });
      }
      if (action === 'follow' && method === 'POST') {
        if (target.id === me.id) {
          return err(res, 400, 'You cannot follow yourself.');
        }
        if (isBlockedEither(me, target)) {
          return err(res, 403, 'You cannot follow this user.');
        }
        if (rateLimited(`follow:${me.id}`, 60, 3600000)) {
          return err(res, 429, 'Too many follows. Please wait a little.');
        }
        me.following = me.following || [];
        if (me.following.includes(target.id)) {
          return send(res, 200, { ok: true, following: true });
        }
        // Locked profile: seedha follow nahi, request jayegi.
        // Accept + dono taraf follow tabhi mutual mana jayega.
        if (priv.locked) {
          if (priv.followPermission === 'none') {
            return err(res, 403, 'This user is not accepting follow requests.');
          }
          db.followRequests = db.followRequests || [];
          if (!db.followRequests.some((r) =>
              r.fromId === me.id && r.toId === target.id)) {
            db.followRequests.push({
              fromId: me.id, toId: target.id, createdAt: now(),
            });
          }
          saveDb();
          return send(res, 200, { ok: true, requested: true });
        }
        me.following.push(target.id);
        saveDb();
        return send(res, 200, { ok: true, following: true });
      }
      if (action === 'unfollow' && method === 'POST') {
        me.following = (me.following || []).filter((id) => id !== target.id);
        db.followRequests = (db.followRequests || []).filter((r) =>
          !(r.fromId === me.id && r.toId === target.id));
        saveDb();
        return send(res, 200, { ok: true });
      }
    }
    // Follow requests: locked profile wala accept/reject karega.
    if (pathName === '/api/me/follow-requests' && method === 'GET') {
      if (!needAuth()) return;
      return send(res, 200, {
        items: (db.followRequests || [])
          .filter((r) => r.toId === me.id)
          .map((r) => ({
            user: pubUser(userById(r.fromId), false, me),
            createdAt: r.createdAt,
          })).filter((x) => x.user),
      });
    }
    const frMatch = pathName.match(
      /^\/api\/me\/follow-requests\/([^/]+)\/(accept|reject)$/);
    if (frMatch && method === 'POST') {
      if (!needAuth()) return;
      const from = userById(frMatch[1]);
      const req = (db.followRequests || []).find((r) =>
        r.fromId === frMatch[1] && r.toId === me.id);
      if (!from || !req) return err(res, 404, 'Request not found.');
      db.followRequests = db.followRequests.filter((r) => r !== req);
      if (frMatch[2] === 'accept' && !isBlockedEither(me, from)) {
        from.following = from.following || [];
        if (!from.following.includes(me.id)) from.following.push(me.id);
      }
      auditLog(me.id, `follow_request_${frMatch[2]}`, from.id, null, null);
      saveDb();
      return send(res, 200, { ok: true });
    }
    if (pathName === '/api/me/blocked' && method === 'GET') {
      if (!needAuth()) return;
      return send(res, 200, {
        items: ((db.blocked || {})[me.id] || [])
          .map(userById).filter(Boolean)
          .map((u) => pubUser(u, false, me)),
      });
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
      const agencyIdem = idemGet(req, `agency:${me.id}`);
      if (agencyIdem) return send(res, agencyIdem.status, agencyIdem.json);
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
      changeCoin(me, -amount, 'agency_transfer_out', target.name);
      changeCoin(target, amount, 'agency_transfer_in', me.name);
      const rec = {
        id: uid(), fromId: me.id, fromFunId: me.funId, fromName: me.name,
        toId: target.id, toFunId: target.funId, toName: target.name,
        amount, createdAt: now(),
      };
      db.agencyTransfers.push(rec);
      auditLog(me.id, 'agency_transfer', target.id, null, amount);
      const agencyOut = {
        ok: true, amount, toName: target.name, toFunId: target.funId,
        balance: balance(me),
      };
      idemPut(req, `agency:${me.id}`, 200, agencyOut);
      saveDb();
      return send(res, 200, agencyOut);
    }
    if (pathName === '/api/room-invites' && method === 'GET') {
      if (!needAuth()) return;
      return send(res, 200, {
        items: db.roomInvites
          ? db.roomInvites.filter((n) => n.toId === me.id)
          : [],
      });
    }
    const blockMatch = pathName.match(/^\/api\/users\/([^/]+)\/(block|unblock|report)$/);
    if (blockMatch && method === 'POST') {
      if (!needAuth()) return;
      const target = userById(blockMatch[1]);
      if (!target || target.id === me.id) return err(res, 404, 'User not found.');
      db.blocked = db.blocked || {};
      const mine = db.blocked[me.id] || [];
      if (blockMatch[2] === 'block') {
        if (!mine.includes(target.id)) mine.push(target.id);
        db.blocked[me.id] = mine;
        // Block par dono taraf ka follow/request khatam.
        // Unblock par purani permission apne aap wapas nahi aayegi.
        me.following = (me.following || [])
          .filter((id) => id !== target.id);
        target.following = (target.following || [])
          .filter((id) => id !== me.id);
        db.followRequests = (db.followRequests || []).filter((r) =>
          !((r.fromId === me.id && r.toId === target.id) ||
            (r.fromId === target.id && r.toId === me.id)));
        auditLog(me.id, 'user_block', target.id, null, null);
      } else if (blockMatch[2] === 'unblock') {
        db.blocked[me.id] = mine.filter((x) => x !== target.id);
        auditLog(me.id, 'user_unblock', target.id, null, null);
      } else if (blockMatch[2] === 'report') {
        const categories = [
          'Fake Profile', 'Impersonation', 'Abusive Language',
          'Harassment', 'Spam', 'Inappropriate Profile Picture',
          'Inappropriate Background', 'Inappropriate Bio', 'Other',
        ];
        const category = categories.includes(body.category)
          ? body.category : 'Other';
        if (rateLimited(`report:${me.id}`, 20, 3600000)) {
          return err(res, 429, 'Too many reports. Please wait a little.');
        }
        db.reports = db.reports || [];
        db.reports.push({
          id: uid(), reporterId: me.id, targetId: target.id,
          category,
          reason: String(body.reason || category).slice(0, 300),
          evidence: String(body.evidence || '').slice(0, 500),
          resolved: false, createdAt: now(),
        });
        auditLog(me.id, 'user_report', target.id, null, category);
      }
      saveDb();
      return send(res, 200, { ok: true });
    }
    // Unknown message (user 2026-12-24): public profile par koi
    // bhi message bhej sakta hai, lekin jab tak owner reply ya
    // accept na kare, conversation Unknown/Unaccepted rahegi.
    // Sender ki pehchan server par rehti hai (abuse jaanch ke liye).
    const dmState = (ownerId, peerId) => {
      const owner = userById(ownerId);
      const peer = userById(peerId);
      if (owner && peer && mutualFollow(owner, peer)) return 'accepted';
      if ((db.dmAccepted || []).includes(`${ownerId}:${peerId}`)) {
        return 'accepted';
      }
      const replied = db.direct.some((m) =>
        m.fromId === ownerId && m.toId === peerId);
      if (replied) return 'accepted';
      if ((db.dmIgnored || []).includes(`${ownerId}:${peerId}`)) {
        return 'ignored';
      }
      return 'unknown';
    };
    if (pathName === '/api/inbox' && method === 'GET') {
      if (!needAuth()) return;
      const peers = {};
      for (const m of db.direct) {
        if (m.fromId !== me.id && m.toId !== me.id) continue;
        if ((m.deletedFor || []).includes(me.id)) continue;
        const peerId = m.fromId === me.id ? m.toId : m.fromId;
        peers[peerId] = m;
      }
      return send(res, 200, Object.entries(peers).map(([peerId, m]) => {
        const peer = userById(peerId);
        return {
          peerId, peerName: peer ? peer.name : '',
          peerAvatarUrl: peer ? peer.avatarUrl || '' : '',
          lastBody: m.body, unread: 0, lastAt: m.createdAt,
          state: dmState(me.id, peerId),
        };
      }).filter((r) => r.state !== 'ignored'));
    }
    const dmAction = pathName.match(
      /^\/api\/inbox\/([^/]+)\/(accept|ignore|delete)$/);
    if (dmAction && method === 'POST') {
      if (!needAuth()) return;
      const peerId = dmAction[1];
      if (!userById(peerId)) return err(res, 404, 'User not found.');
      const key = `${me.id}:${peerId}`;
      if (dmAction[2] === 'accept') {
        db.dmAccepted = db.dmAccepted || [];
        if (!db.dmAccepted.includes(key)) db.dmAccepted.push(key);
        db.dmIgnored = (db.dmIgnored || []).filter((x) => x !== key);
      } else if (dmAction[2] === 'ignore') {
        db.dmIgnored = db.dmIgnored || [];
        if (!db.dmIgnored.includes(key)) db.dmIgnored.push(key);
      } else {
        for (const m of db.direct) {
          if ((m.fromId === me.id && m.toId === peerId) ||
              (m.fromId === peerId && m.toId === me.id)) {
            m.deletedFor = m.deletedFor || [];
            if (!m.deletedFor.includes(me.id)) m.deletedFor.push(me.id);
          }
        }
      }
      auditLog(me.id, `dm_${dmAction[2]}`, peerId, null, null);
      saveDb();
      return send(res, 200, { ok: true, state: dmState(me.id, peerId) });
    }
    const inboxMatch = pathName.match(/^\/api\/inbox\/([^/]+)$/);
    if (inboxMatch) {
      if (!needAuth()) return;
      const peerId = inboxMatch[1];
      const peer = userById(peerId);
      if (method === 'GET') {
        return send(res, 200, db.direct
          .filter((m) =>
            ((m.fromId === me.id && m.toId === peerId) ||
            (m.fromId === peerId && m.toId === me.id)) &&
            !(m.deletedFor || []).includes(me.id))
          .slice(-100)
          .map((m) => ({
            id: m.id, userId: m.fromId, body: m.body,
            createdAt: m.createdAt, state: dmState(me.id, peerId),
          })));
      }
      if (method === 'POST') {
        if (!peer) return err(res, 404, 'User not found.');
        if (isBlockedEither(me, peer)) {
          return err(res, 403, 'You cannot message this user.');
        }
        const ppriv = privacyOf(peer);
        // Locked profile: message ke liye mutual follow zaroori.
        if ((ppriv.locked || ppriv.messagePermission === 'mutual') &&
            !mutualFollow(me, peer) &&
            dmState(peer.id, me.id) !== 'accepted') {
          return err(res, 403,
            'This profile is locked. Message needs mutual follow.');
        }
        if (ppriv.messagePermission === 'none' &&
            dmState(peer.id, me.id) !== 'accepted') {
          return err(res, 403, 'This user is not accepting messages.');
        }
        if (rateLimited(`dm:${me.id}`, 40, 60000)) {
          return err(res, 429, 'Too many messages too fast. Please wait a little.');
        }
        const text = String(body.body || '').trim().slice(0, 1000);
        if (!text) return err(res, 400, 'Message is empty.');
        const msg = {
          id: uid(), fromId: me.id, toId: peerId, body: text,
          createdAt: now(),
        };
        db.direct.push(msg);
        // Reply karte hi conversation normal (accepted) ho jati hai.
        db.dmIgnored = (db.dmIgnored || [])
          .filter((x) => x !== `${peerId}:${me.id}`);
        saveDb();
        return send(res, 201, {
          id: msg.id, userId: me.id, body: text,
          createdAt: msg.createdAt, state: dmState(peerId, me.id),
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
      const giftCoins = db.giftLog
        .filter((g) => g.senderId === me.id &&
          g.createdAt.slice(0, 10) === today)
        .reduce((sum, g) => sum + g.coinValue, 0);
      if (giftCoins < 50000) {
        return err(res, 400, 'Diary target is not complete yet. No coins were added.');
      }
      me.diaryDate = today;
      changeCoin(me, 5000, 'reward', 'Diary reward');
      saveDb();
      return send(res, 200, { ok: true, coin: 5000, balance: balance(me) });
    }
    const musicMatch = pathName.match(/^\/api\/music\/rooms\/([^/]+)(\/control)?$/);
    if (musicMatch) {
      const room = roomById(musicMatch[1]);
      if (!room) return err(res, 404, 'Room not found.');
      if (method === 'GET') return send(res, 200, room.music);
      if (!needAuth()) return;
      if (!canMusic(room, me.id)) {
        return err(res, 403, 'Only the Owner or Co-Host can control room music.');
      }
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
        const gid = String(g.id).trim().toLowerCase()
          .replace(/[^a-z0-9_-]/g, '').slice(0, 60);
        const existing = (db.games || []).find((x) => x.id === gid);
        if (existing) continue; // naam/items user badal nahi sakta
        const before = (db.games || []).length;
        ensureGame(gid, g.name, g.items);
        if ((db.games || []).length > before) added += 1;
      }
      saveDb();
      return send(res, 200, { ok: true, added, items: db.games || [] });
    }
    const gameMatch = pathName.match(/^\/api\/games\/([^/]+)\/(current|bets)$/);
    if (gameMatch) {
      if (gameMatch[2] === 'bets' && method === 'POST') {
        if (!needInteractive()) return;
      } else if (!needAuth()) return;
      const cfg = ensureGame(gameMatch[1]) || gameConfig(gameMatch[1]);
      if (cfg && cfg.enabled === false) {
        return err(res, 403, 'This game is closed right now. No coins were deducted.');
      }
      // Food Wheel: asli round wala game. Coin server katega,
      // result server dega, jeet wallet me server dalega.
      if (gameMatch[1] === 'food_wheel') {
        settleFoodWheel();
        const { slot, off, phase } = fwRound(Date.now());
        if (gameMatch[2] === 'current' && method === 'GET') {
          const bets = (db.foodWheelBets || [])
            .filter((b) => b.round === slot);
          const totals = {}; const mine = {};
          for (const b of bets) {
            totals[b.outcome] = (totals[b.outcome] || 0) + b.amount;
            if (b.userId === me.id) {
              mine[b.outcome] = (mine[b.outcome] || 0) + b.amount;
            }
          }
          // Winner pehle show nahi hoga: spinning ke beech chal
          // raha round settlement me nahi aayega — light rukne
          // (result) ke baad hi dikhega.
          const myPast = (db.foodWheelBets || [])
            .filter((b) => b.userId === me.id && b.settled &&
              (phase === 'result' || b.round < slot))
            .slice(-1)[0];
          // Winner pehle show nahi hoga: spinning ke beech
          // history me chal raha round nahi aayega, result
          // phase me hi aayega jab light ruk chuki hogi.
          const lastSlot = phase === 'result' ? slot : slot - 1;
          return send(res, 200, {
            roundId: `food_wheel-${slot}`, round: slot, phase,
            serverNow: Date.now(),
            betEndsAt: new Date(slot * FW_CYCLE + FW_BET_MS).toISOString(),
            endsAt: new Date((slot + 1) * FW_CYCLE).toISOString(),
            minBet: (cfg && cfg.minBet) || 100,
            maxBet: (cfg && cfg.maxBet) || 1000000,
            balance: balance(me),
            rules: { maxSelections: 10, items: FOOD_WHEEL.map((f) => ({
              id: f.id, name: f.name, multiplier: f.mult, type: f.type,
            })), combos: FOOD_COMBOS },
            totals, myBets: mine,
            // Spin ke beech me result khulta hai (HTML jaisa).
            winner: (phase === 'result' ||
              (phase === 'spinning' && off >= FW_BET_MS + 3000))
              ? fwOutcome(slot).id : '',
            history: Array.from({ length: 10 }, (_, i) => {
              const sl = lastSlot - i;
              return { round: sl, winner: fwOutcome(sl).id };
            }),
            lastSettlement: myPast ? {
              round: myPast.round, winner: myPast.winner,
              payout: (db.foodWheelBets || [])
                .filter((b) => b.userId === me.id && b.round === myPast.round)
                .reduce((a, b) => a + (b.payout || 0), 0),
              bet: (db.foodWheelBets || [])
                .filter((b) => b.userId === me.id && b.round === myPast.round)
                .reduce((a, b) => a + b.amount, 0),
            } : null,
          });
        }
        if (gameMatch[2] === 'bets' && method === 'POST') {
          if (phase !== 'betting') {
            return err(res, 400,
              'Betting is closed for this round. No coins were deducted.');
          }
          const selections = Array.isArray(body.selections)
            ? body.selections : [];
          const valid = new Set([...FOOD_WHEEL, ...FOOD_COMBOS]
            .map((f) => f.id));
          const minBet = (cfg && cfg.minBet) || 100;
          const maxBet = (cfg && cfg.maxBet) || 1000000;
          let total = 0;
          for (const sel of selections) {
            const amt = parseInt(sel.amount, 10) || 0;
            if (!valid.has(String(sel.outcome)) || amt <= 0) {
              return err(res, 400, 'Wrong selection. No coins were deducted.');
            }
            if (amt < minBet) {
              return err(res, 400, `Minimum bet is ${minBet} coins.`);
            }
            total += amt;
          }
          if (!selections.length || total > maxBet) {
            return err(res, 400,
              `Maximum bet is ${maxBet} coins. No coins were deducted.`);
          }
          if ((me.coin || 0) < total) return err(res, 400, 'Not enough coins.');
          changeCoin(me, -total, 'game_entry', (cfg && cfg.name) || gameMatch[1]);
          db.foodWheelBets = db.foodWheelBets || [];
          for (const sel of selections) {
            db.foodWheelBets.push({ id: uid(), userId: me.id, round: slot,
              outcome: String(sel.outcome),
              amount: parseInt(sel.amount, 10) || 0,
              settled: false, payout: 0, createdAt: now() });
          }
          // Purane settle hue bet saaf rakho, data phule nahi.
          if (db.foodWheelBets.length > 5000) {
            db.foodWheelBets = db.foodWheelBets.slice(-3000);
          }
          saveDb();
          return send(res, 200, { ok: true, round: slot, deducted: total,
            balance: balance(me) });
        }
        return err(res, 404, 'Not found.');
      }
      // Greedy Pro: asli round wala game. Coin server katega,
      // result server dega, jeet wallet me server dalega.
      // Jackpot Pool asli hai — har bet ka 25% pool me judta hai,
      // HTML wala nakli badhna (random) nahi hai.
      if (gameMatch[1] === 'greedy_pro') {
        settleGreedyPro();
        const { slot, off, phase } = gpRound(Date.now());
        if (gameMatch[2] === 'current' && method === 'GET') {
          const bets = (db.greedyProBets || [])
            .filter((b) => b.round === slot);
          const totals = {}; const mine = {};
          for (const b of bets) {
            totals[b.outcome] = (totals[b.outcome] || 0) + b.amount;
            if (b.userId === me.id) {
              mine[b.outcome] = (mine[b.outcome] || 0) + b.amount;
            }
          }
          // Winner pehle show nahi hoga: spinning ke beech chal
          // raha round history/settlement/leaderboard me nahi
          // aayega — light rukne (result) ke baad hi dikhega.
          const settled = (db.greedyProBets || []).filter((b) => b.settled &&
            (phase === 'result' || b.round < slot));
          const mySettled = settled.filter((b) => b.userId === me.id);
          const myLastRound = mySettled.length
            ? Math.max(...mySettled.map((b) => b.round)) : -1;
          const myLast = mySettled.filter((b) => b.round === myLastRound);
          // Biggest Winner: aakhri settle hue round ke asli top 3.
          const lastRound = settled.length
            ? Math.max(...settled.map((b) => b.round)) : -1;
          const bwMap = {};
          for (const b of settled.filter((x) => x.round === lastRound)) {
            if (b.payout > 0) {
              bwMap[b.userId] = (bwMap[b.userId] || 0) + b.payout;
            }
          }
          const biggestWinners = Object.entries(bwMap)
            .map(([userId, payout]) => {
              const u = (db.users || []).find((x) => x.id === userId);
              return { name: u ? u.name : 'Fun Chat User',
                avatarUrl: u ? (u.avatarUrl || '') : '', payout };
            })
            .sort((a, b) => b.payout - a.payout).slice(0, 3);
          // Winner Leaderboard (TODAY): aaj (Dubai din) ki asli jeet.
          const today = dubaiDay(Date.now());
          const lbMap = {};
          for (const g of (db.gameLog || [])) {
            if (g.game !== 'greedy_pro' || !(g.payout > 0)) continue;
            if (phase !== 'result' && g.round >= slot) continue;
            if (dubaiDay(Date.parse(g.createdAt) || 0) !== today) continue;
            lbMap[g.userId] = (lbMap[g.userId] || 0) + g.payout;
          }
          const lbAll = Object.entries(lbMap)
            .map(([userId, won]) => {
              const u = (db.users || []).find((x) => x.id === userId);
              return { userId, name: u ? u.name : 'Fun Chat User',
                avatarUrl: u ? (u.avatarUrl || '') : '', won };
            })
            .sort((a, b) => b.won - a.won);
          const myRank = lbAll.findIndex((x) => x.userId === me.id);
          // Mere records: aakhri 15 settle round ka bet/win.
          const recMap = {};
          for (const b of mySettled) {
            if (b.round === slot && phase !== 'result') continue;
            if (!recMap[b.round]) {
              recMap[b.round] = { round: b.round, winner: b.winner,
                bet: 0, win: 0 };
            }
            recMap[b.round].bet += b.amount;
            recMap[b.round].win += b.payout || 0;
          }
          const records = Object.values(recMap)
            .sort((a, b) => b.round - a.round).slice(0, 15);
          const lastSlot = phase === 'result' ? slot : slot - 1;
          return send(res, 200, {
            roundId: `greedy_pro-${slot}`, round: slot, phase,
            serverNow: Date.now(),
            betEndsAt: new Date(slot * GP_CYCLE + GP_BET_MS).toISOString(),
            endsAt: new Date((slot + 1) * GP_CYCLE).toISOString(),
            minBet: (cfg && cfg.minBet) || 100,
            maxBet: (cfg && cfg.maxBet) || 1000000,
            balance: balance(me),
            jackpotPool: db.greedyProJackpot || 0,
            wonToday: lbMap[me.id] || 0,
            rules: { maxSelections: 8, items: GREEDY_PRO.map((f) => ({
              id: f.id, name: f.name, multiplier: f.mult, type: f.type,
            })), bonuses: [
              { id: 'pizza', name: 'Pizza', type: 'animal' },
              { id: 'salad', name: 'Salad', type: 'fruit' },
            ] },
            totals, myBets: mine,
            // Spin ke beech me result khulta hai (HTML jaisa).
            winner: (phase === 'result' ||
              (phase === 'spinning' && off >= GP_BET_MS + 3000))
              ? gpOutcome(slot).id : '',
            history: Array.from({ length: 9 }, (_, i) => {
              const sl = lastSlot - i;
              return { round: sl, winner: gpOutcome(sl).id };
            }),
            lastSettlement: myLast.length ? {
              round: myLastRound, winner: myLast[0].winner,
              payout: myLast.reduce((a, b) => a + (b.payout || 0), 0),
              bet: myLast.reduce((a, b) => a + b.amount, 0),
              selected: [...new Set(myLast.map((b) => b.outcome))],
            } : null,
            biggestWinners,
            leaderboard: lbAll.slice(0, 10)
              .map(({ name, avatarUrl, won }) => ({ name, avatarUrl, won })),
            myRank: myRank < 0 ? 0 : myRank + 1,
            records,
          });
        }
        if (gameMatch[2] === 'bets' && method === 'POST') {
          if (phase !== 'betting') {
            return err(res, 400,
              'Betting is closed for this round. No coins were deducted.');
          }
          const selections = Array.isArray(body.selections)
            ? body.selections : [];
          const valid = new Set(GREEDY_PRO.map((f) => f.id));
          const minBet = (cfg && cfg.minBet) || 100;
          const maxBet = (cfg && cfg.maxBet) || 1000000;
          let total = 0;
          for (const sel of selections) {
            const amt = parseInt(sel.amount, 10) || 0;
            if (!valid.has(String(sel.outcome)) || amt <= 0) {
              return err(res, 400, 'Wrong selection. No coins were deducted.');
            }
            if (amt < minBet) {
              return err(res, 400, `Minimum bet is ${minBet} coins.`);
            }
            total += amt;
          }
          if (!selections.length || total > maxBet) {
            return err(res, 400,
              `Maximum bet is ${maxBet} coins. No coins were deducted.`);
          }
          if ((me.coin || 0) < total) return err(res, 400, 'Not enough coins.');
          changeCoin(me, -total, 'game_entry', (cfg && cfg.name) || gameMatch[1]);
          // Jackpot Pool: har bet ka 25% asli pool me.
          db.greedyProJackpot = (db.greedyProJackpot || 0) +
            Math.floor(total * 0.25);
          db.greedyProBets = db.greedyProBets || [];
          for (const sel of selections) {
            db.greedyProBets.push({ id: uid(), userId: me.id, round: slot,
              outcome: String(sel.outcome),
              amount: parseInt(sel.amount, 10) || 0,
              settled: false, payout: 0, createdAt: now() });
          }
          if (db.greedyProBets.length > 5000) {
            db.greedyProBets = db.greedyProBets.slice(-3000);
          }
          saveDb();
          return send(res, 200, { ok: true, round: slot, deducted: total,
            jackpotPool: db.greedyProJackpot, balance: balance(me) });
        }
        return err(res, 404, 'Not found.');
      }

      // Greedy Lion: asli round wala game (HTML convert). Coin
      // server katega, result server dega, jeet wallet me server
      // dalega. Jackpot Pool asli — har bet ka 25% pool me.
      if (gameMatch[1] === 'greedy_lion') {
        settleGreedyLion();
        const { slot, off, phase } = glRound(Date.now());
        if (gameMatch[2] === 'current' && method === 'GET') {
          const bets = (db.greedyLionBets || [])
            .filter((b) => b.round === slot);
          const totals = {}; const mine = {};
          for (const b of bets) {
            totals[b.outcome] = (totals[b.outcome] || 0) + b.amount;
            if (b.userId === me.id) {
              mine[b.outcome] = (mine[b.outcome] || 0) + b.amount;
            }
          }
          const settled = (db.greedyLionBets || []).filter((b) => b.settled);
          const mySettled = settled.filter((b) => b.userId === me.id);
          const myLastRound = mySettled.length
            ? Math.max(...mySettled.map((b) => b.round)) : -1;
          const myLast = mySettled.filter((b) => b.round === myLastRound);
          const lastRound = settled.length
            ? Math.max(...settled.map((b) => b.round)) : -1;
          const bwMap = {};
          for (const b of settled.filter((x) => x.round === lastRound)) {
            if (b.payout > 0) bwMap[b.userId] = (bwMap[b.userId] || 0) + b.payout;
          }
          const biggestWinners = Object.entries(bwMap)
            .map(([userId, payout]) => {
              const u = (db.users || []).find((x) => x.id === userId);
              return { name: u ? u.name : 'Fun Chat User',
                avatarUrl: u ? (u.avatarUrl || '') : '', payout };
            }).sort((a, b) => b.payout - a.payout).slice(0, 3);
          // Champion + Today's Revenue: aaj (Dubai din) ki asli jeet.
          const today = dubaiDay(Date.now());
          const lbMap = {};
          for (const g of (db.gameLog || [])) {
            if (g.game !== 'greedy_lion' || !(g.payout > 0)) continue;
            if (dubaiDay(Date.parse(g.createdAt) || 0) !== today) continue;
            lbMap[g.userId] = (lbMap[g.userId] || 0) + g.payout;
          }
          const lbAll = Object.entries(lbMap)
            .map(([userId, won]) => {
              const u = (db.users || []).find((x) => x.id === userId);
              return { userId, name: u ? u.name : 'Fun Chat User',
                avatarUrl: u ? (u.avatarUrl || '') : '', won };
            }).sort((a, b) => b.won - a.won);
          const myRank = lbAll.findIndex((x) => x.userId === me.id);
          // Meri history: aakhri 15 settle round.
          const recMap = {};
          for (const b of mySettled) {
            if (!recMap[b.round]) recMap[b.round] = { round: b.round,
              winner: b.winner, bet: 0, win: 0 };
            recMap[b.round].bet += b.amount;
            recMap[b.round].win += b.payout || 0;
          }
          const records = Object.values(recMap)
            .sort((a, b) => b.round - a.round).slice(0, 15);
          // Global History: har round ka asli winner count + bonus.
          const lastSlot = phase === 'betting' ? slot - 1 : slot;
          const globalHistory = Array.from({ length: 15 }, (_, i) => {
            const sl = lastSlot - i;
            const rb = settled.filter((b) => b.round === sl);
            const winners = new Set(rb.filter((b) => b.payout > 0)
              .map((b) => b.userId)).size;
            const bonus = rb.reduce((a, b) => a + (b.payout || 0), 0);
            return { round: sl, winner: glOutcome(sl).id, winners, bonus };
          });
          return send(res, 200, {
            roundId: `greedy_lion-${slot}`, round: slot, phase,
            serverNow: Date.now(),
            betEndsAt: new Date(slot * GL_CYCLE + GL_BET_MS).toISOString(),
            endsAt: new Date((slot + 1) * GL_CYCLE).toISOString(),
            minBet: (cfg && cfg.minBet) || 100,
            maxBet: (cfg && cfg.maxBet) || 1000000,
            balance: balance(me),
            jackpotPool: db.greedyLionJackpot || 0,
            wonToday: lbMap[me.id] || 0,
            rules: { maxSelections: 8, items: GREEDY_LION.map((f) => ({
              id: f.id, name: f.name, multiplier: f.mult, type: f.type,
            })), bonuses: [
              { id: 'salad', name: 'Salad', type: 'veg' },
              { id: 'pizza_bonus', name: 'Pizza', type: 'snack' },
            ] },
            totals, myBets: mine,
            winner: (phase === 'result' ||
              (phase === 'spinning' && off >= GL_BET_MS + 3000))
              ? glOutcome(slot).id : '',
            history: Array.from({ length: 10 }, (_, i) => {
              const sl = lastSlot - i;
              return { round: sl, winner: glOutcome(sl).id };
            }),
            globalHistory,
            champion: lbAll.length ? { name: lbAll[0].name,
              avatarUrl: lbAll[0].avatarUrl, won: lbAll[0].won } : null,
            lastSettlement: myLast.length ? {
              round: myLastRound, winner: myLast[0].winner,
              payout: myLast.reduce((a, b) => a + (b.payout || 0), 0),
              bet: myLast.reduce((a, b) => a + b.amount, 0),
              selected: [...new Set(myLast.map((b) => b.outcome))],
            } : null,
            biggestWinners,
            leaderboard: lbAll.slice(0, 10)
              .map(({ name, avatarUrl, won }) => ({ name, avatarUrl, won })),
            myRank: myRank < 0 ? 0 : myRank + 1,
            records,
          });
        }
        if (gameMatch[2] === 'bets' && method === 'POST') {
          if (phase !== 'betting') {
            return err(res, 400,
              'Betting is closed for this round. No coins were deducted.');
          }
          const selections = Array.isArray(body.selections) ? body.selections : [];
          const valid = new Set(GREEDY_LION.map((f) => f.id));
          const minBet = (cfg && cfg.minBet) || 100;
          const maxBet = (cfg && cfg.maxBet) || 1000000;
          let total = 0;
          for (const sel of selections) {
            const amt = parseInt(sel.amount, 10) || 0;
            if (!valid.has(String(sel.outcome)) || amt <= 0) {
              return err(res, 400, 'Wrong selection. No coins were deducted.');
            }
            if (amt < minBet) return err(res, 400, `Minimum bet is ${minBet} coins.`);
            total += amt;
          }
          if (!selections.length || total > maxBet) {
            return err(res, 400,
              `Maximum bet is ${maxBet} coins. No coins were deducted.`);
          }
          if ((me.coin || 0) < total) return err(res, 400, 'Not enough coins.');
          changeCoin(me, -total, 'game_entry', (cfg && cfg.name) || gameMatch[1]);
          db.greedyLionJackpot = (db.greedyLionJackpot || 0) +
            Math.floor(total * 0.25);
          db.greedyLionBets = db.greedyLionBets || [];
          for (const sel of selections) {
            db.greedyLionBets.push({ id: uid(), userId: me.id, round: slot,
              outcome: String(sel.outcome),
              amount: parseInt(sel.amount, 10) || 0,
              settled: false, payout: 0, createdAt: now() });
          }
          if (db.greedyLionBets.length > 5000) {
            db.greedyLionBets = db.greedyLionBets.slice(-3000);
          }
          saveDb();
          return send(res, 200, { ok: true, round: slot, deducted: total,
            jackpotPool: db.greedyLionJackpot, balance: balance(me) });
        }
        return err(res, 404, 'Not found.');
      }

      // Bounty Racing: asli round wala game (HTML convert). Coin
      // server katega, result server dega, jeet wallet me server
      // dalega. Jackpot Pool asli — har bet ka 20% pool me (HTML).
      if (gameMatch[1] === 'bounty_racing') {
        settleBountyRacing();
        const { slot, off, phase } = brRound(Date.now());
        if (gameMatch[2] === 'current' && method === 'GET') {
          const bets = (db.bountyRacingBets || [])
            .filter((b) => b.round === slot);
          const totals = {}; const mine = {};
          for (const b of bets) {
            totals[b.outcome] = (totals[b.outcome] || 0) + b.amount;
            if (b.userId === me.id) {
              mine[b.outcome] = (mine[b.outcome] || 0) + b.amount;
            }
          }
          const settled = (db.bountyRacingBets || []).filter((b) => b.settled);
          const mySettled = settled.filter((b) => b.userId === me.id);
          const myLastRound = mySettled.length
            ? Math.max(...mySettled.map((b) => b.round)) : -1;
          const myLast = mySettled.filter((b) => b.round === myLastRound);
          // Top winner of this round: aakhri settle round ke top 3.
          const lastRound = settled.length
            ? Math.max(...settled.map((b) => b.round)) : -1;
          const bwMap = {};
          for (const b of settled.filter((x) => x.round === lastRound)) {
            if (b.payout > 0) bwMap[b.userId] = (bwMap[b.userId] || 0) + b.payout;
          }
          const biggestWinners = Object.entries(bwMap)
            .map(([userId, payout]) => {
              const u = (db.users || []).find((x) => x.id === userId);
              return { name: u ? u.name : 'Fun Chat User',
                avatarUrl: u ? (u.avatarUrl || '') : '', payout };
            }).sort((a, b) => b.payout - a.payout).slice(0, 3);
          const today = dubaiDay(Date.now());
          const lbMap = {};
          for (const g of (db.gameLog || [])) {
            if (g.game !== 'bounty_racing' || !(g.payout > 0)) continue;
            if (dubaiDay(Date.parse(g.createdAt) || 0) !== today) continue;
            lbMap[g.userId] = (lbMap[g.userId] || 0) + g.payout;
          }
          const lbAll = Object.entries(lbMap)
            .map(([userId, won]) => {
              const u = (db.users || []).find((x) => x.id === userId);
              return { userId, name: u ? u.name : 'Fun Chat User',
                avatarUrl: u ? (u.avatarUrl || '') : '', won };
            }).sort((a, b) => b.won - a.won);
          const myRank = lbAll.findIndex((x) => x.userId === me.id);
          const recMap = {};
          for (const b of mySettled) {
            if (!recMap[b.round]) recMap[b.round] = { round: b.round,
              winner: b.winner, bet: 0, win: 0 };
            recMap[b.round].bet += b.amount;
            recMap[b.round].win += b.payout || 0;
          }
          const records = Object.values(recMap)
            .sort((a, b) => b.round - a.round).slice(0, 15);
          const lastSlot = phase === 'betting' ? slot - 1 : slot;
          return send(res, 200, {
            roundId: `bounty_racing-${slot}`, round: slot, phase,
            serverNow: Date.now(),
            betEndsAt: new Date(slot * BR_CYCLE + BR_BET_MS).toISOString(),
            endsAt: new Date((slot + 1) * BR_CYCLE).toISOString(),
            minBet: (cfg && cfg.minBet) || 100,
            maxBet: (cfg && cfg.maxBet) || 1000000,
            balance: balance(me),
            jackpotPool: db.bountyRacingJackpot || 0,
            wonToday: lbMap[me.id] || 0,
            rules: { maxSelections: 10, items: BOUNTY_RACING.map((f) => ({
              id: f.id, name: f.name, multiplier: f.mult, prob: f.prob,
            })) },
            totals, myBets: mine,
            winner: (phase === 'result' ||
              (phase === 'spinning' && off >= BR_BET_MS + 3000))
              ? brOutcome(slot).id : '',
            history: Array.from({ length: 10 }, (_, i) => {
              const sl = lastSlot - i;
              return { round: sl, winner: brOutcome(sl).id };
            }),
            lastSettlement: myLast.length ? {
              round: myLastRound, winner: myLast[0].winner,
              payout: myLast.reduce((a, b) => a + (b.payout || 0), 0),
              bet: myLast.reduce((a, b) => a + b.amount, 0),
              selected: [...new Set(myLast.map((b) => b.outcome))],
            } : null,
            biggestWinners, biggestRound: lastRound,
            leaderboard: lbAll.slice(0, 10)
              .map(({ name, avatarUrl, won }) => ({ name, avatarUrl, won })),
            myRank: myRank < 0 ? 0 : myRank + 1,
            records,
          });
        }
        if (gameMatch[2] === 'bets' && method === 'POST') {
          if (phase !== 'betting') {
            return err(res, 400,
              'Betting is closed for this round. No coins were deducted.');
          }
          const selections = Array.isArray(body.selections) ? body.selections : [];
          const valid = new Set(BOUNTY_RACING.map((f) => f.id));
          const minBet = (cfg && cfg.minBet) || 100;
          const maxBet = (cfg && cfg.maxBet) || 1000000;
          let total = 0;
          for (const sel of selections) {
            const amt = parseInt(sel.amount, 10) || 0;
            if (!valid.has(String(sel.outcome)) || amt <= 0) {
              return err(res, 400, 'Wrong selection. No coins were deducted.');
            }
            if (amt < minBet) return err(res, 400, `Minimum bet is ${minBet} coins.`);
            total += amt;
          }
          if (!selections.length || total > maxBet) {
            return err(res, 400,
              `Maximum bet is ${maxBet} coins. No coins were deducted.`);
          }
          if ((me.coin || 0) < total) return err(res, 400, 'Not enough coins.');
          changeCoin(me, -total, 'game_entry', (cfg && cfg.name) || gameMatch[1]);
          db.bountyRacingJackpot = (db.bountyRacingJackpot || 0) +
            Math.floor(total * 0.2);
          db.bountyRacingBets = db.bountyRacingBets || [];
          for (const sel of selections) {
            db.bountyRacingBets.push({ id: uid(), userId: me.id, round: slot,
              outcome: String(sel.outcome),
              amount: parseInt(sel.amount, 10) || 0,
              settled: false, payout: 0, createdAt: now() });
          }
          if (db.bountyRacingBets.length > 5000) {
            db.bountyRacingBets = db.bountyRacingBets.slice(-3000);
          }
          saveDb();
          return send(res, 200, { ok: true, round: slot, deducted: total,
            jackpotPool: db.bountyRacingJackpot, balance: balance(me) });
        }
        return err(res, 404, 'Not found.');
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
        changeCoin(me, -total, 'game_entry', (cfg && cfg.name) || gameMatch[1]);
        const slot = Math.floor(Date.now() / 60000);
        const outcome = String(slot % items.length);
        let payout = 0;
        for (const sel of selections) {
          if (String(sel.outcome) === outcome) {
            payout += (parseInt(sel.amount, 10) || 0) *
              ((cfg && cfg.multiplier) || 8);
          }
        }
        if (payout) changeCoin(me, payout, 'game_win', (cfg && cfg.name) || gameMatch[1]);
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
      if (!isAdmin) {
        if (rateLimited(`admin-fail:${ip}`, 10, 15 * 60000)) {
          securityAlert('admin_brute_force', ip);
          saveDb();
          return err(res, 429, 'Too many wrong Admin tries. Please wait a little.');
        }
        securityAlert('admin_unauthorized', `${ip} ${pathName}`);
        saveDb();
        return err(res, 401, 'Admin key is wrong.');
      }
      // Role permission: Moderator coin nahi chhu sakta, Wallet
      // Admin sirf coin/history, baaki sab Super Admin.
      const walletPaths = ['/api/admin/wallet/adjust',
        '/api/admin/wallet/transactions', '/api/admin/user-lookup',
        '/api/admin/dashboard', '/api/admin/users'];
      const moderatorPaths = ['/api/admin/dashboard', '/api/admin/users',
        '/api/admin/rooms', '/api/admin/reports'];
      const roleAllowed = adminRole === 'super_admin' ||
        (adminRole === 'wallet_admin' && walletPaths.some(
          (x) => pathName === x || pathName.startsWith(`${x}/`))) ||
        (adminRole === 'moderator' && moderatorPaths.some(
          (x) => pathName === x || pathName.startsWith(`${x}/`)) &&
          !pathName.includes('wallet'));
      if (!roleAllowed) {
        auditLog(adminId, 'admin_forbidden', pathName, null, null, 'failure');
        saveDb();
        return err(res, 403, 'This Admin role cannot do this work.');
      }
      if (method !== 'GET') {
        auditLog(adminId, `admin_${method.toLowerCase()}`,
          pathName, null, null);
      }
      if (pathName === '/api/admin/audit-logs' && method === 'GET') {
        return send(res, 200, {
          items: (db.auditLog || []).slice(-200).reverse(),
          alerts: (db.securityAlerts || []).slice(-100).reverse(),
        });
      }
      if (pathName === '/api/admin/wallet/transactions' && method === 'GET') {
        const target = findUserRef(url.searchParams.get('q') || '');
        const rows = (db.walletTx || [])
          .filter((t) => !target || t.userId === target.id);
        return send(res, 200, { items: rows.slice(-200).reverse() });
      }
      if (pathName === '/api/admin/dashboard' && method === 'GET') {
        return send(res, 200, {
          users: db.users.length, rooms: db.rooms.length,
          gifts: db.giftLog.length,
          coinsGifted: db.giftLog.reduce((s, g) => s + g.coinValue, 0),
          agencies: db.users.filter((u) => u.isAgency).length,
          banners: (db.banners || []).filter((b) => bannerLive(b)).length,
          officialMessages: (db.announcements || []).length,
          notices: (db.notices || []).length,
          securityAlerts: (db.securityAlerts || []).length,
          walletTransactions: (db.walletTx || []).length,
          durableStorage: DB_PATH.startsWith('/var/data') ||
            !!process.env.DB_PATH,
        });
      }
      if (pathName === '/api/admin/users' && method === 'GET') {
        return send(res, 200, db.users.map((u) => ({
          ...pubUser(u), email: u.email, balance: balance(u),
          banned: isBanned(u), status: accountStatus(u),
          banType: u.banType || '', banReason: u.banReason || '',
          banExpiresAt: u.banExpiresAt || '', isAgency: !!u.isAgency,
          agencyName: u.agencyName || '', createdAt: u.createdAt,
        })));
      }
      // Coin Dalna page: ID/naam dalte hi user ka naam + DP dikhane ke liye.
      if (pathName === '/api/admin/user-lookup' && method === 'GET') {
        const target = findUserRef(url.searchParams.get('q') || '');
        if (!target) return err(res, 404, 'User not found.');
        return send(res, 200, { user: {
          ...pubUser(target), email: target.email || '',
          balance: balance(target), banned: !!target.banned,
        } });
      }
      const adminUser = pathName.match(/^\/api\/admin\/users\/([^/]+)\/(ban|unban)$/);
      if (adminUser && method === 'POST') {
        const target = userById(adminUser[1]) ||
          findUserRef(decodeURIComponent(adminUser[1]));
        if (!target) return err(res, 404, 'User not found.');
        const wasBanned = isBanned(target);
        if (adminUser[2] === 'ban') {
          const hours = Math.max(0, Math.min(24 * 365,
            parseInt(body.durationHours, 10) || 0));
          target.banned = true;
          target.banType = hours > 0 ? 'temporary' : 'official';
          target.banReason = String(body.reason || '').trim().slice(0, 200);
          target.banExpiresAt = hours > 0
            ? new Date(Date.now() + hours * 3600 * 1000).toISOString() : '';
          target.bannedAt = now();
          // Chatroom se bahar, lekin login/profile/wallet chalega.
          for (const r of db.rooms) {
            voiceRemove(r, target.id);
            delete (r.members || {})[target.id];
            for (const seat of r.seats || []) {
              if (seat.userId === target.id && r.hostId !== target.id) {
                seat.userId = null;
              }
            }
          }
        } else {
          target.banned = false; target.banType = '';
          target.banReason = ''; target.banExpiresAt = '';
        }
        auditLog(adminId, adminUser[2], target.id, wasBanned,
          target.banned ? `${target.banType}:${target.banReason}` : false);
        saveDb();
        return send(res, 200, {
          ok: true, status: accountStatus(target),
          banType: target.banType, banExpiresAt: target.banExpiresAt,
        });
      }
      // Device ban: us device par sab ID + Guest login block.
      if (pathName === '/api/admin/device-ban' && method === 'POST') {
        const deviceId = deviceIdOf(body) ||
          String(body.deviceId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
        if (!deviceId) return err(res, 400, 'Device ID likho.');
        db.deviceBans = db.deviceBans || {};
        if (body.banned === false) delete db.deviceBans[deviceId];
        else {
          db.deviceBans[deviceId] = {
            reason: String(body.reason || '').trim().slice(0, 200),
            at: now(), by: adminId,
          };
          for (const [sid, sess] of Object.entries(db.sessions || {})) {
            if (sess.deviceId === deviceId) revokeSession(sid);
          }
        }
        auditLog(adminId, body.banned === false
          ? 'device_unban' : 'device_ban', deviceId, null, null);
        saveDb();
        return send(res, 200, { ok: true, deviceBanned: deviceBanned(deviceId) });
      }
      // Email change sirf Official Team (Admin): ownership verify
      // ka saboot reason me, purane session band, audit record.
      if (pathName === '/api/admin/email-change' && method === 'POST') {
        const target = findUserRef(body.userId || body.funId || body.email);
        const newEmail = String(body.newEmail || '').trim().toLowerCase();
        const reason = String(body.reason || '').trim().slice(0, 200);
        if (!target) return err(res, 404, 'User not found.');
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(newEmail)) {
          return err(res, 400, 'Naya email sahi likho.');
        }
        if (!reason) {
          return err(res, 400,
            'Ownership verification ki wajah (reason) likhna zaroori hai.');
        }
        if (db.users.some((x) => x.id !== target.id &&
            String(x.email || '').toLowerCase() === newEmail)) {
          return err(res, 400, 'Ye email dusri ID par pehle se hai.');
        }
        const oldEmail = target.email || '';
        target.email = newEmail;
        target.googleSub = '';
        revokeAllSessions(target.id);
        auditLog(adminId, 'email_change', target.id,
          oldEmail ? 'old-email' : '', `new-email:${reason}`);
        saveDb();
        return send(res, 200, { ok: true, funId: target.funId });
      }
      if (pathName === '/api/admin/wallet/adjust' && method === 'POST') {
        const target = findUserRef(body.userId);
        if (!target) return err(res, 404, 'User not found.');
        const amount = parseInt(body.amount, 10) || 0;
        const reason = String(body.reason || '').trim().slice(0, 200);
        if (!amount || Math.abs(amount) > 100000000) {
          return err(res, 400, 'Enter a correct coin amount.');
        }
        if (!reason) {
          return err(res, 400, 'Coin dene ki wajah (reason) likhna zaroori hai.');
        }
        const walletIdem = idemGet(req, `admin-wallet:${adminId}`);
        if (walletIdem) return send(res, walletIdem.status, walletIdem.json);
        const prev = target.coin || 0;
        if (prev + amount < 0) {
          return err(res, 400, 'User ke paas itne coin nahi hain. Kuch nahi kata.');
        }
        const tx = changeCoin(target, amount,
          amount > 0 ? 'ADMIN_COIN_ADD' : 'ADMIN_COIN_DEDUCT',
          reason, adminId);
        auditLog(adminId, 'wallet_adjust', target.id, prev, target.coin);
        if (Math.abs(amount) >= 1000000) {
          securityAlert('unusual_coin_change',
            `${adminId} ${target.funId} ${amount}`);
        }
        const out = {
          ok: true, balance: balance(target), transaction: tx,
          user: { ...pubUser(target), balance: balance(target) },
        };
        idemPut(req, `admin-wallet:${adminId}`, 200, out);
        saveDb();
        return send(res, 200, out);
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
        return send(res, 200, db.content.map((c) => ({
          ...c, asset_url: contentAssetUrl(req, c),
        })));
      }
      const adminContent = pathName.match(/^\/api\/admin\/content\/(.+)$/);
      if (adminContent && (method === 'PATCH' || method === 'POST')) {
        const item = db.content.find(
          (c) => c.id === decodeURIComponent(adminContent[1]));
        if (!item) return err(res, 404, 'Item not found.');
        if (body.status && ['published', 'draft', 'disabled'].includes(body.status)) {
          item.status = body.status;
        }
        const priceIn = typeof body.price_coin === 'number'
          ? body.price_coin : body.priceCoin;
        if (typeof priceIn === 'number' && Number.isFinite(priceIn)) {
          item.price_coin = Math.max(0, Math.min(100000000, Math.round(priceIn)));
          item.price_diamond = Math.round(item.price_coin / 2);
        }
        auditLog(adminId, 'content_update', item.id, null, item.price_coin);
        saveDb();
        return send(res, 200, item);
      }
      if (pathName === '/api/admin/lucky-gift' && method === 'GET') {
        return send(res, 200, { luckyGift: db.luckyGift,
          valid: luckyConfigValid(db.luckyGift) });
      }
      if (pathName === '/api/admin/lucky-gift' && method === 'POST') {
        if (adminRole !== 'super_admin') {
          return err(res, 403, 'Only Super Admin can set Lucky Gift.');
        }
        const cfg = { enabled: body.enabled === true,
          probabilities: body.probabilities || null };
        if (cfg.enabled && !luckyConfigValid(cfg)) {
          return err(res, 400,
            'Probabilities must total 100 and multipliers (2x+3x+5x) ' +
            'must total 8 to 10 percent.');
        }
        const oldCfg = JSON.stringify(db.luckyGift);
        db.luckyGift = cfg;
        auditLog(adminId, 'lucky_gift_config', '', oldCfg,
          JSON.stringify(cfg));
        saveDb();
        return send(res, 200, { ok: true, luckyGift: db.luckyGift });
      }
      if (pathName === '/api/admin/gifts' && method === 'GET') {
        return send(res, 200, db.gifts.map(
          (g) => ({ ...g, asset_url: giftAssetUrl(req, g) })));
      }
      const adminGift = pathName.match(/^\/api\/admin\/gifts\/(.+)$/);
      if (adminGift && (method === 'PATCH' || method === 'POST')) {
        const gift = db.gifts.find(
          (g) => g.id === decodeURIComponent(adminGift[1]));
        if (!gift) return err(res, 404, 'Gift not found.');
        if (typeof body.enabled === 'boolean') gift.enabled = body.enabled;
        if (typeof body.priceCoin === 'number' && Number.isFinite(body.priceCoin)) {
          gift.priceCoin = Math.max(1, Math.min(100000000, Math.round(body.priceCoin)));
          gift.priceDiamond = Math.round(gift.priceCoin / 2);
        }
        auditLog(adminId, 'gift_update', gift.id, null, gift.priceCoin);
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
            details: String(body.details || '').trim().slice(0, 2000),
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
          // Event wala banner Inbox (Official Message) me bhi jayega,
          // waha uska pura details milega.
          if (banner.action === 'event' && banner.active) {
            db.announcements = db.announcements || [];
            db.announcements.push({
              id: uid(), bannerId: banner.id,
              title: banner.title || 'Fun Chat Event',
              body: banner.details || banner.subtitle ||
                'Event ki poori jankari yaha hai.',
              imageUrl: banner.imageUrl || '', kind: 'official',
              userId: '', targetName: 'Sab users', readBy: [],
              createdAt: now(),
            });
          }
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
          if (typeof body.details === 'string') {
            banner.details = body.details.trim().slice(0, 2000);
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
          revokeAllSessions(target.id);
          auditLog(adminId, 'gmail_unlock', target.id, oldFunId, null);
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
