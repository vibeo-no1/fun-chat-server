// Fun Chat — naya halka server (purana Vibeo server app se hataya gaya).
// Bina kisi badi library ke: sirf Node.js ke andar wale hisse.
// Login sirf Google + Gmail OTP. Guest ka koi server account nahi banta.
// Pakki database (2026-12-25): DATABASE_URL (Neon Postgres) set ho to
// poora data wahi rehta hai, redeploy par DP/naam/room nahi udta.
// DATABASE_URL na ho to purani JSON file (DB_PATH) hi chalegi —
// Render free par wo har redeploy par reset hoti hai, ye sach hai.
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
// Neon connection line sirf Render Environment me rehti hai,
// chat/photo/code me kabhi nahi. DATABASE_URL_TEST sirf test ke
// liye hai (nakli Neon endpoint), asli deploy me kabhi set nahi.
const DATABASE_URL = process.env.DATABASE_URL || '';
const DATABASE_URL_TEST = process.env.DATABASE_URL_TEST || '';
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

// Lucky Gift 30 (user 2026-12-25): chote 10 ki keemat
// 1,000 se 10,000 Coin, luxury 20 ki keemat 20,000 se
// 100,000 Coin. Photo server ke gifts_lucky/ folder se load
// hogi (app me bundle nahi). Probability owner ne abhi nahi
// di, isliye Lucky bhejna BAND rahega (neeche send guard) —
// catalog/price/photo taiyaar hai, coin nahi katega.
const LUCKY_GIFTS = [
  ['lucky_clover_coin', 'Lucky Clover Coin', 'normal-lucky-clover-coin', 1000, 'lucky_normal'],
  ['lucky_dice', 'Lucky Dice', 'normal-lucky-dice', 2000, 'lucky_normal'],
  ['lucky_horseshoe', 'Lucky Horseshoe', 'normal-lucky-horseshoe', 3000, 'lucky_normal'],
  ['lucky_red_envelope', 'Lucky Red Envelope', 'normal-lucky-red-envelope', 4000, 'lucky_normal'],
  ['fortune_cat', 'Fortune Cat', 'normal-fortune-cat', 5000, 'lucky_normal'],
  ['golden_lucky_egg', 'Golden Lucky Egg', 'normal-golden-lucky-egg', 6000, 'lucky_normal'],
  ['treasure_chest', 'Treasure Chest', 'normal-treasure-chest', 7000, 'lucky_normal'],
  ['magic_lamp', 'Magic Lamp', 'normal-magic-lamp', 8000, 'lucky_normal'],
  ['lucky_star_wand', 'Lucky Star Wand', 'normal-lucky-star-wand', 9000, 'lucky_normal'],
  ['jade_coin_charm', 'Jade Coin Charm', 'normal-jade-coin-charm', 10000, 'lucky_normal'],
  ['golden_dragon_pearl', 'Golden Dragon Pearl', 'luxury-golden-dragon-pearl', 20000, 'lucky_luxury'],
  ['golden_phoenix', 'Golden Phoenix', 'luxury-golden-phoenix', 22000, 'lucky_luxury'],
  ['royal_peacock', 'Royal Peacock', 'luxury-royal-peacock', 24000, 'lucky_luxury'],
  ['golden_lion_king', 'Golden Lion King', 'luxury-golden-lion-king', 26000, 'lucky_luxury'],
  ['golden_elephant', 'Golden Elephant', 'luxury-golden-elephant', 28000, 'lucky_luxury'],
  ['crystal_castle', 'Crystal Castle', 'luxury-crystal-castle', 30000, 'lucky_luxury'],
  ['luxury_yacht', 'Luxury Yacht', 'luxury-luxury-yacht', 35000, 'lucky_luxury'],
  ['luxury_sports_car', 'Luxury Sports Car', 'luxury-luxury-sports-car', 40000, 'lucky_luxury'],
  ['private_jet', 'Private Jet', 'luxury-private-jet', 45000, 'lucky_luxury'],
  ['diamond_crown', 'Diamond Crown', 'luxury-diamond-crown', 50000, 'lucky_luxury'],
  ['ruby_necklace', 'Ruby Necklace', 'luxury-ruby-necklace', 55000, 'lucky_luxury'],
  ['emerald_ring', 'Emerald Ring', 'luxury-emerald-ring', 60000, 'lucky_luxury'],
  ['golden_trophy', 'Golden Trophy', 'luxury-golden-trophy', 65000, 'lucky_luxury'],
  ['money_tree', 'Money Tree', 'luxury-money-tree', 70000, 'lucky_luxury'],
  ['crystal_palace', 'Crystal Palace', 'luxury-crystal-palace', 75000, 'lucky_luxury'],
  ['rainbow_unicorn', 'Rainbow Unicorn', 'luxury-rainbow-unicorn', 80000, 'lucky_luxury'],
  ['golden_rocket', 'Golden Rocket', 'luxury-golden-rocket', 85000, 'lucky_luxury'],
  ['diamond_watch', 'Diamond Watch', 'luxury-diamond-watch', 90000, 'lucky_luxury'],
  ['champagne_tower', 'Champagne Tower', 'luxury-champagne-tower', 95000, 'lucky_luxury'],
  ['golden_lucky_key', 'Golden Lucky Key', 'luxury-golden-lucky-key', 100000, 'lucky_luxury'],
].map(([id, name, file, coin, category]) => ({
  id: `gift:${id}`, name, priceCoin: coin, priceDiamond: coin / 2,
  category, assetUrl: `gifts_lucky/${file}.png`, enabled: true,
}));
GIFTS.push(...LUCKY_GIFTS);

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
  // 10 Entry Effect (user 2026-12-25, point 26): Admin panel par
  // Entry Effects option nahi tha. App Store ENTRY EFFECTS tab
  // kind='entry' mangta hai (store_page.dart), isliye catalog
  // kind wahi hai; metadata category 'entry_effect' hai.
  // Photo server par pehle se maujood clear PNG (gifts_20 /
  // gifts_lucky) hi reuse hai — nayi photo upload nahi, aur
  // /assets allowlist me ye pehle se khulti hain. Keemat
  // 10,000-100,000 Coin, Admin baad me badal sakta hai.
  const entryEffects = [
    ['rocket_entry', 'Rocket Entry', 'gifts_20/rocket.png', 10000],
    ['royal_crown_entry', 'Royal Crown Entry', 'gifts_20/crown.png', 15000],
    ['sports_car_entry', 'Sports Car Entry', 'gifts_20/car.png', 20000],
    ['castle_entry', 'Castle Entry', 'gifts_20/castle.png', 25000],
    ['golden_rocket_entry', 'Golden Rocket Entry',
      'gifts_lucky/luxury-golden-rocket.png', 30000],
    ['royal_peacock_entry', 'Royal Peacock Entry',
      'gifts_lucky/luxury-royal-peacock.png', 40000],
    ['golden_phoenix_entry', 'Golden Phoenix Entry',
      'gifts_lucky/luxury-golden-phoenix.png', 50000],
    ['crystal_castle_entry', 'Crystal Castle Entry',
      'gifts_lucky/luxury-crystal-castle.png', 60000],
    ['private_jet_entry', 'Private Jet Entry',
      'gifts_lucky/luxury-private-jet.png', 75000],
    ['diamond_crown_entry', 'Diamond Crown Entry',
      'gifts_lucky/luxury-diamond-crown.png', 100000],
  ];
  for (const [id, name, assetKey, price] of entryEffects) {
    items.push({
      id: `entry:${id}`, kind: 'entry', name,
      asset_key: assetKey,
      price_coin: price, price_diamond: price / 2, status: 'published',
      metadata: { pack: 'entry_effect_10', category: 'entry_effect' },
    });
  }
  // 5 Free Wallpaper (fix 2026-12-25): Store WALLPAPER tab
  // kind='wallpaper' mangta hai, par server catalog me ek bhi
  // wallpaper seed nahi tha — isliye image show nahi hoti thi.
  // Photo server ke wallpapers/ folder me hai (app wali 5 free
  // wallpaper hi), keemat Free, Admin baad me badal sakta hai.
  for (let i = 1; i <= 5; i++) {
    items.push({
      id: `wallpaper:wallpapers/free_wallpaper_${i}`,
      kind: 'wallpaper', name: `Wallpaper ${i}`,
      asset_key: `wallpapers/free_wallpaper_${i}.webp`,
      price_coin: 0, price_diamond: 0, status: 'published',
      metadata: { pack: 'wallpaper_free_5', category: 'free_wallpaper' },
    });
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

// Game Records table + result DP: chaaro game ek hi asli record.
// Sirf settle hue round aayenge — spinning round ka result
// records/winners me pehle nahi dikhega.
function gameRecords(settled, cycle, slot, phase, outcomeFn) {
  // Aakhri 15 round, har round ek line: result item, us round
  // ka sabse bada winner (DP+naam), uski jeet coin. Chal raha
  // spinning round nahi aayega — result pehle nahi dikhega.
  const lastSlot = phase === 'result' ? slot : slot - 1;
  return Array.from({ length: 15 }, (_, i) => {
    const round = lastSlot - i;
    const top = roundWinners(settled, round)[0] || null;
    return { round, winner: outcomeFn(round).id,
      winnerName: top ? top.name : '',
      winnerAvatarUrl: top ? top.avatarUrl : '',
      win: top ? top.payout : 0,
      at: (round + 1) * cycle };
  });
}
function roundWinners(settled, round) {
  const map = {};
  for (const b of settled) {
    if (b.round !== round || !(b.payout > 0)) continue;
    map[b.userId] = (map[b.userId] || 0) + b.payout;
  }
  return Object.entries(map).map(([userId, payout]) => {
    const u = (db.users || []).find((x) => x.id === userId);
    return { name: u ? u.name : 'Fun Chat User',
      avatarUrl: u ? (u.avatarUrl || '') : '', payout };
  }).sort((a, b) => b.payout - a.payout).slice(0, 3);
}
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
  const settledNow = [];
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
    settledNow.push(bet);
    db.gameLog = db.gameLog || [];
    db.gameLog.push({ id: uid(), userId: bet.userId, game: 'food_wheel',
      amount: bet.amount, payout: bet.payout, outcome: bet.outcome,
      winner: winner.id, round: bet.round,
      createdAt: now() });
    changed = true;
  }
  // Jackpot: har round ka bacha (kul bet - kul payout)
  // >0 ho tabhi bache ka 5% pool me (legal+ON par hi).
  jackpotContributeRounds('food_wheel', settledNow);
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
  const settledNow = [];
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
    settledNow.push(bet);
    db.gameLog = db.gameLog || [];
    db.gameLog.push({ id: uid(), userId: bet.userId, game: 'greedy_pro',
      amount: bet.amount, payout: bet.payout, outcome: bet.outcome,
      winner: winner.id, round: bet.round,
      createdAt: now() });
    changed = true;
  }
  // Jackpot: har round ka bacha (kul bet - kul payout)
  // >0 ho tabhi bache ka 5% pool me (legal+ON par hi).
  jackpotContributeRounds('greedy_pro', settledNow);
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
  const settledNow = [];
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
    settledNow.push(bet);
    db.gameLog = db.gameLog || [];
    db.gameLog.push({ id: uid(), userId: bet.userId, game: 'greedy_lion',
      amount: bet.amount, payout: bet.payout, outcome: bet.outcome,
      winner: winner.id, round: bet.round,
      createdAt: now() });
    changed = true;
  }
  // Jackpot: har round ka bacha (kul bet - kul payout)
  // >0 ho tabhi bache ka 5% pool me (legal+ON par hi).
  jackpotContributeRounds('greedy_lion', settledNow);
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
  const settledNow = [];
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
    settledNow.push(bet);
    db.gameLog = db.gameLog || [];
    db.gameLog.push({ id: uid(), userId: bet.userId, game: 'bounty_racing',
      amount: bet.amount, payout: bet.payout, outcome: bet.outcome,
      winner: winner.id, round: bet.round,
      createdAt: now() });
    changed = true;
  }
  // Jackpot: har round ka bacha (kul bet - kul payout)
  // >0 ho tabhi bache ka 5% pool me (legal+ON par hi).
  jackpotContributeRounds('bounty_racing', settledNow);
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

// Jackpot per-game pool keys (loadDb se pehle chahiye).
const JACKPOT_GAMES = ['food_wheel', 'greedy_pro', 'greedy_lion',
  'bounty_racing'];
const JACKPOT_POOL_KEYS = [...JACKPOT_GAMES, 'legacy'];
let db;
// sourceData diya jaye (Neon se aaya data) to wahi db banta hai aur
// neeche wali saari migration usi par chalti hai. Na diya jaye to
// purani file se uthata hai.
function loadDb(sourceData) {
  if (sourceData && typeof sourceData === 'object') {
    db = sourceData;
  } else try {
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
      agencyTransfers: [], agencyJoinRequests: [], gmailUnlocks: [], adminLog: [],
      walletTx: [], auditLog: [], securityAlerts: [], sessions: {},
      usedRefresh: {}, deviceAccounts: {}, blocked: {}, deviceBans: {},
      followRequests: [], dmAccepted: [], dmIgnored: [],
      relationRequests: [], relations: [], inviteRecords: [],
      inviteReward: { enabled: true, coin: 100000 },
      ludoRewards: [], coinChestClaims: [],
      idempotency: {}, seq: 1000,
      luckyGift: { enabled: false, probabilities: null },
      jackpot: defaultJackpot(),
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
  // 10 Entry Effect (user 2026-12-25, point 26): purane data par
  // bhi ek baar Published jud jayein, taaki Admin panel ke Entry
  // Effects tab aur app Store ENTRY EFFECTS tab dono me dikhein.
  // Ek baar ki migration — baad me Admin Draft/Disabled kare ya
  // keemat badle to server restart par wapas nahi hoga.
  if (!db.entryEffectsPublishedV1) {
    for (const seed of seedContent().filter(
      (c) => c.metadata && c.metadata.pack === 'entry_effect_10')) {
      const item = db.content.find((c) => c.id === seed.id);
      if (!item) db.content.push(seed);
      else {
        item.kind = seed.kind; item.name = seed.name;
        item.asset_key = seed.asset_key; item.metadata = seed.metadata;
        if (!(item.price_coin > 0)) {
          item.price_coin = seed.price_coin;
          item.price_diamond = seed.price_diamond;
        }
        if (item.status !== 'disabled') item.status = 'published';
      }
    }
    db.entryEffectsPublishedV1 = true;
    saveDb();
  }
  // 5 Free Wallpaper (fix 2026-12-25): purane data par bhi ek
  // baar Published jud jayein, taaki Store WALLPAPER tab me
  // image dikhe. Ek baar ki migration — baad me Admin
  // Draft/Disabled kare ya keemat badle to restart par wapas
  // nahi hoga.
  if (!db.wallpaperFree5PublishedV1) {
    for (const seed of seedContent().filter(
      (c) => c.metadata && c.metadata.pack === 'wallpaper_free_5')) {
      const item = db.content.find((c) => c.id === seed.id);
      if (!item) db.content.push(seed);
      else {
        item.kind = seed.kind; item.name = seed.name;
        item.asset_key = seed.asset_key; item.metadata = seed.metadata;
        if (item.status !== 'disabled') item.status = 'published';
      }
    }
    db.wallpaperFree5PublishedV1 = true;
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

  // Lucky Gift 30 (user 2026-12-25): ek baar ki migration.
  // Purane gift ki Admin keemat/ON-OFF waise hi rahegi; Lucky
  // 30 naye judenge upar wali keemat ke sath. Baad me Admin
  // keemat badle to restart par wapas nahi hoga.
  if (!db.giftsLucky30V1) {
    for (const seed of LUCKY_GIFTS) {
      const old = db.gifts.find((g) => g.id === seed.id);
      if (old) {
        old.name = seed.name; old.category = seed.category;
        old.assetUrl = seed.assetUrl; old.priceCoin = seed.priceCoin;
        old.priceDiamond = seed.priceDiamond;
        if (old.enabled === undefined) old.enabled = true;
      } else {
        db.gifts.push({ ...seed });
      }
    }
    db.giftsLucky30V1 = true;
    saveDb();
  }
  // Naye Admin control ke hisse: purane data par bhi apne aap ban jayein.
  for (const k of ['notices', 'announcements', 'banners',
    'agencyTransfers', 'agencyJoinRequests', 'gmailUnlocks', 'adminLog']) {
    if (!Array.isArray(db[k])) db[k] = [];
  }
  if (!Array.isArray(db.games) || !db.games.length) db.games = seedGames();
  for (const g of seedGames()) ensureGame(g.id, g.name, g.items);
  if (!db.otps) db.otps = {};
  if (!db.refresh) db.refresh = {};
  // Security system (2026-12-24): naye hisse purane data par bhi.
  for (const k of ['walletTx', 'auditLog', 'securityAlerts',
    'followRequests', 'dmAccepted', 'dmIgnored',
    'relationRequests', 'relations']) {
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
  // Jackpot default BAND (legal approval bina ON nahi, pool bhi
  // nahi katega). Purana data ho to setting/pool/history waisa
  // rahega, bas legal-bina enabled khud band ho jayega.
  ensureJackpot();
  // Invite inaam schedule ON (owner faisla 2026-12-25):
  // Day1 20,000 / Day3 30,000 / Day5 50,000 Coin inviter ko.
  // Purana single-coin Admin setting is schedule ko nahi todega:
  // purani rakam sirf legacy record me rahegi, payment schedule se.
  if (!Array.isArray(db.inviteRecords)) db.inviteRecords = [];
  if (db.inviteReward && typeof db.inviteReward === 'object' &&
      Number(db.inviteReward.coin) > 0 &&
      Number(db.inviteReward.coin) !== 100000 &&
      !db.inviteRewardLegacy) {
    db.inviteRewardLegacy = { enabled: !!db.inviteReward.enabled,
      coin: Number(db.inviteReward.coin) || 0 };
  }
  db.inviteReward = { enabled: true, coin: 100000,
    schedule: inviteSchedule() };
  // Purane pending/rewarded record schedule milestones me migrate
  // (sirf structure yaha; coin payment activity/claim par hoga,
  // kyuki loadDb ke samay uid/now taiyar nahi hote).
  for (const rec of db.inviteRecords) migrateInviteRecord(rec);
  if (!Array.isArray(db.ludoRewards)) db.ludoRewards = [];
  if (!Array.isArray(db.coinChestClaims)) db.coinChestClaims = [];
}
// Turant, pakka save: pehle debounce tha — server band/redeploy ho
// jaye to aakhri badlav (DP, naam, coin) file me pahuncha hi nahi
// tha. Ab har badlav usi pal disk par, backup copy ke sath.
// DATABASE_URL ho to wahi badlav Neon me bhi jata hai (neeche) —
// file sirf cache/fallback hai, asli pakki jagah Neon hai.
let lastBackupAt = 0;
function saveDb() {
  try {
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
    const tmp = `${DB_PATH}.tmp`;
    const fd = fs.openSync(tmp, 'w');
    fs.writeSync(fd, JSON.stringify(db));
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    // Speed (user: app slow): poori DB ki backup copy har save par
    // server ko rok deti thi. Asli save har baar pakka hota hai,
    // backup copy 60 second me ek baar hi banti hai.
    if (fs.existsSync(DB_PATH) && Date.now() - lastBackupAt > 60000) {
      lastBackupAt = Date.now();
      try { fs.copyFileSync(DB_PATH, `${DB_PATH}.bak`); } catch (_) {}
    }
    fs.renameSync(tmp, DB_PATH);
  } catch (e) {
    console.error('Data save nahi hua:', e.message);
  }
  neonScheduleSave();
}

// ---------- Pakki database: Neon Postgres (2026-12-25) ----------
// Koi nayi library nahi: Neon ka SQL-over-HTTP rasta hai —
// POST https://api.<region>.aws.neon.tech/sql, connection line
// Neon-Connection-String header me. Poora data ek hi table ki ek
// hi row me JSON bankar rehta hai (fun_chat_state, id='main').
// User badhne par table-by-table alag karna hoga, abhi yehi halka
// aur pakka rasta hai.
const neonEnabled = () => !!(DATABASE_URL || DATABASE_URL_TEST);
let neonRev = null;      // Neon row ka revision jo humne dekha hai
let neonReady = false;   // start par Neon se data milne ke baad hi save
let neonDirty = false;   // Neon me bhejna baki hai
let neonSaving = false;  // ek samay par ek hi save chalega
let neonTimer = null;
let neonFirstDirtyAt = 0;
let neonRetryMs = 1000;
let neonRetryPending = false;

function neonEndpoint() {
  if (DATABASE_URL_TEST) return DATABASE_URL_TEST;
  const host = new URL(DATABASE_URL).hostname;
  const labels = host.split('.');
  labels[0] = 'api'; // ep-xxxx[-pooler].region... -> api.region...
  return `https://${labels.join('.')}/sql`;
}
async function neonQuery(query, params) {
  const res = await fetch(neonEndpoint(), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Neon-Connection-String': DATABASE_URL || 'postgresql://test:test@test/test',
    },
    body: JSON.stringify({ query, params: params || [] }),
    signal: AbortSignal.timeout(20000),
  });
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch (_) {}
  if (!res.ok) {
    // Connection line kabhi log me nahi — sirf status aur Neon ka
    // error message (usme password nahi hota).
    const msg = (body && (body.message || body.error)) || text.slice(0, 200);
    throw new Error(`Neon HTTP ${res.status}: ${msg}`);
  }
  return (body && body.rows) || [];
}
// Start par: table banao, row ho to wahi data asli hai. Row na ho
// to jo data file me hai (purana DP/room) wahi pehli baar Neon me
// chala jayega — kuch gayab nahi hoga.
async function neonInit() {
  await neonQuery(
    'CREATE TABLE IF NOT EXISTS fun_chat_state (' +
    'id text PRIMARY KEY, data jsonb NOT NULL, ' +
    'rev bigint NOT NULL DEFAULT 1, ' +
    'updated_at timestamptz NOT NULL DEFAULT now())', []);
  const rows = await neonQuery(
    "SELECT data, rev FROM fun_chat_state WHERE id = 'main'", []);
  if (rows.length && rows[0].data) {
    neonRev = Number(rows[0].rev) || 1;
    loadDb(rows[0].data);
    neonReady = true;
    saveDb(); // file cache taaza + migration ka badlav Neon me bhi
    console.log('Pakki database (Neon) se data uth gaya, rev', neonRev);
    return;
  }
  const ins = await neonQuery(
    "INSERT INTO fun_chat_state (id, data) VALUES ('main', $1::jsonb) " +
    'ON CONFLICT (id) DO NOTHING RETURNING rev',
    [JSON.stringify(db)]);
  if (ins.length) {
    neonRev = Number(ins[0].rev) || 1;
    neonReady = true;
    console.log('Pakki database (Neon) me pehli baar data gaya, rev', neonRev);
    return;
  }
  // Beech me dusri copy ne row bana di — wahi asli data hai.
  const again = await neonQuery(
    "SELECT data, rev FROM fun_chat_state WHERE id = 'main'", []);
  if (!again.length || !again[0].data) throw new Error('Neon row nahi mili');
  neonRev = Number(again[0].rev) || 1;
  loadDb(again[0].data);
  neonReady = true;
  saveDb();
  console.log('Pakki database (Neon) se data uth gaya, rev', neonRev);
}
// Har badlav par turant poora data bhejna Neon ka free compute
// kha jayega. Isliye badlav jama hote hain: aakhri badlav ke
// 400ms baad, aur zyada se zyada 3 second ruk kar, ek hi save
// jata hai. Coin/DP wala badlav bhi isi me aata hai — redeploy
// ke samay SIGTERM par aakhri save bhejne ki koshish hoti hai.
function neonScheduleSave() {
  if (!neonEnabled() || !neonReady) return;
  if (!neonDirty) neonFirstDirtyAt = Date.now();
  neonDirty = true;
  if (neonTimer) clearTimeout(neonTimer);
  const wait = Math.max(0,
    Math.min(400, neonFirstDirtyAt + 3000 - Date.now()));
  neonTimer = setTimeout(() => { neonFlush().catch(() => {}); }, wait);
  if (neonTimer.unref) neonTimer.unref();
}
async function neonFlush() {
  if (!neonEnabled() || !neonReady || neonSaving || !neonDirty) return;
  neonSaving = true;
  neonDirty = false;
  try {
    const rows = await neonQuery(
      "UPDATE fun_chat_state SET data = $1::jsonb, rev = rev + 1, " +
      "updated_at = now() WHERE id = 'main' AND rev = $2 RETURNING rev",
      [JSON.stringify(db), neonRev]);
    if (rows.length) {
      neonRev = Number(rows[0].rev);
      neonRetryMs = 1000;
    } else {
      // Dusri copy (purana redeploy wala server) aage nikal gayi.
      // Usko kuchalna nahi hai — Neon wala taaza data hi asli hai.
      console.error('Neon rev takraav: taaza data wapas utha raha hu');
      const fresh = await neonQuery(
        "SELECT data, rev FROM fun_chat_state WHERE id = 'main'", []);
      if (fresh.length && fresh[0].data) {
        neonRev = Number(fresh[0].rev) || neonRev;
        loadDb(fresh[0].data);
      }
    }
  } catch (e) {
    neonDirty = true;
    neonRetryPending = true;
    console.error('Neon save nahi hua, dobara koshish hogi:', e.message);
    const wait = neonRetryMs;
    neonRetryMs = Math.min(neonRetryMs * 2, 30000);
    if (neonTimer) clearTimeout(neonTimer);
    neonTimer = setTimeout(() => {
      neonRetryPending = false;
      neonFlush().catch(() => {});
    }, wait);
    if (neonTimer.unref) neonTimer.unref();
  } finally {
    neonSaving = false;
    // Save chalte samay naya badlav aaya ho to turant ek aur save.
    // Error wali retry apne samay par hi chalegi, jaldi nahi.
    if (neonDirty && !neonRetryPending) {
      if (neonTimer) clearTimeout(neonTimer);
      neonTimer = setTimeout(() => { neonFlush().catch(() => {}); }, 50);
      if (neonTimer.unref) neonTimer.unref();
    }
  }
}
// Redeploy/band hone par aakhri badlav Neon tak pahuncha do.
let neonShuttingDown = false;
async function neonShutdown(signal) {
  if (neonShuttingDown) return;
  neonShuttingDown = true;
  try {
    if (neonTimer) clearTimeout(neonTimer);
    if (neonEnabled() && neonReady) {
      neonDirty = true;
      neonRetryPending = false;
      const deadline = Date.now() + 4000;
      while ((neonDirty || neonSaving) && Date.now() < deadline) {
        await neonFlush();
        if (neonDirty || neonSaving) {
          await new Promise((r) => setTimeout(r, 100));
        }
      }
    }
  } catch (_) {}
  console.log(`Server band ho raha hai (${signal}), data save karke.`);
  process.exit(0);
}
process.on('SIGTERM', () => neonShutdown('SIGTERM'));
process.on('SIGINT', () => neonShutdown('SIGINT'));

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

// ---------- Jackpot (2026-12-25, per-game pool) ----------
// CRITICAL legal niyam: default BAND. Jab tak Admin legalApproved
// =true AUR enabled=true dono na kare, pool me ek coin bhi nahi
// katega/jama nahi hoga aur draw bhi nahi hoga.
// Har game ka jackpot ALAG pool hai (owner niyam): usi game me
// khele coin se usi game ka pool banta hai, draw bhi usi game ke
// players me hota hai. Food Wheel ka coin Greedy ke pool me kabhi
// nahi jayega.
// Hisaab: har round me bacha = kul bet - kul payout; bacha >0 ho
// tabhi bache ka 5% usi game ke pool me, bacha <=0 (zyada coin
// win hue) to pool me 0. Bet ke samay purana 25%/20% pool jod
// hata diya hai — double nahi hoga, sirf yahi 5% bache wala rule.
// Purana global pool (db.jackpot.pool) aur purane bet-time counter
// (greedyProJackpot wagera) migration me gayab nahi hote: global
// wala 'legacy' pool me alag pada rehta hai (total me dikhta hai,
// admin draw game=legacy/all se bant sakta hai), aur har purana
// game counter usi game ke pool me jud jata hai.
// Draw par usi game ke eligible recent players (is period me
// jeetne wale, winningAmount>0) me se winnerCount (default 2)
// random winner; inaam prize=min(pool, prizeLimit) unke winning
// amount (bet x multiplier = payout) ke anupaat me bantta hai.
// Prize limit se upar wala aur rounding ka bacha coin usi game
// ke pool me pada rehta hai, gayab nahi hota.
function defaultJackpotPeriod() {
  return { totalBet: 0, totalPayout: 0, remaining: 0,
    poolAdd: 0, betCount: 0 };
}
function defaultJackpotPool() {
  return { pool: 0, periodStartAt: '', lastDrawAt: '',
    nextDrawAt: '', period: defaultJackpotPeriod() };
}
function defaultJackpot() {
  const pools = {};
  for (const g of JACKPOT_POOL_KEYS) pools[g] = defaultJackpotPool();
  return {
    enabled: false, legalApproved: false,
    intervalMinutes: 1440, prizeLimit: 100000, minPool: 1000,
    winnerCount: 2, pools, contributions: [], history: [],
  };
}
function jackpotOn(j) { return !!(j && j.enabled && j.legalApproved); }
function ensureJackpot() {
  if (!db.jackpot || typeof db.jackpot !== 'object') {
    db.jackpot = defaultJackpot();
  }
  const j = db.jackpot; const d = defaultJackpot();
  j.enabled = j.enabled === true;
  j.legalApproved = j.legalApproved === true;
  // Legal approval bina enabled reh hi nahi sakta (purana/tamper
  // data ho to bhi server khud band kar dega).
  if (j.enabled && !j.legalApproved) j.enabled = false;
  const intIn = (v, def, min, max) => {
    const n = Math.floor(Number(v));
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : def;
  };
  j.intervalMinutes = intIn(j.intervalMinutes, d.intervalMinutes, 1, 43200);
  j.prizeLimit = intIn(j.prizeLimit, d.prizeLimit, 0, 1000000000);
  j.minPool = intIn(j.minPool, d.minPool, 1, 1000000000);
  j.winnerCount = intIn(j.winnerCount, d.winnerCount, 1, 20);
  if (!j.pools || typeof j.pools !== 'object') j.pools = {};
  for (const g of JACKPOT_POOL_KEYS) {
    if (!j.pools[g] || typeof j.pools[g] !== 'object') {
      j.pools[g] = defaultJackpotPool();
    }
    const p = j.pools[g];
    p.pool = Math.max(0, Math.floor(Number(p.pool) || 0));
    for (const k of ['periodStartAt', 'lastDrawAt', 'nextDrawAt']) {
      if (typeof p[k] !== 'string') p[k] = '';
    }
    if (!p.period || typeof p.period !== 'object') {
      p.period = defaultJackpotPeriod();
    }
    for (const k of Object.keys(defaultJackpotPeriod())) {
      p.period[k] = Math.max(0, Math.floor(Number(p.period[k]) || 0));
    }
  }
  // Migration: purana EK global pool/period/date 'legacy' pool me
  // chala jata hai — coin gayab nahi hota, total me dikhta hai.
  // Top-level purane field hata diye jate hain taaki dobara na jude.
  if (j.pool !== undefined || j.period !== undefined ||
      j.periodStartAt !== undefined || j.lastDrawAt !== undefined ||
      j.nextDrawAt !== undefined) {
    const legacy = j.pools.legacy;
    legacy.pool += Math.max(0, Math.floor(Number(j.pool) || 0));
    if (j.period && typeof j.period === 'object') {
      for (const k of Object.keys(defaultJackpotPeriod())) {
        legacy.period[k] +=
          Math.max(0, Math.floor(Number(j.period[k]) || 0));
      }
    }
    for (const k of ['periodStartAt', 'lastDrawAt', 'nextDrawAt']) {
      if (!legacy[k] && typeof j[k] === 'string') legacy[k] = j[k];
    }
    delete j.pool; delete j.period;
    delete j.periodStartAt; delete j.lastDrawAt; delete j.nextDrawAt;
  }
  // Migration: purane bet-time counter (25%/20% wale) usi game ke
  // pool me jud jate hain, fir counter hat jata hai (double nahi).
  for (const [field, game] of [
    ['foodWheelJackpot', 'food_wheel'],
    ['greedyProJackpot', 'greedy_pro'],
    ['greedyLionJackpot', 'greedy_lion'],
    ['bountyRacingJackpot', 'bounty_racing'],
  ]) {
    if (db[field] !== undefined) {
      j.pools[game].pool +=
        Math.max(0, Math.floor(Number(db[field]) || 0));
      delete db[field];
    }
  }
  if (!Array.isArray(j.contributions)) j.contributions = [];
  if (!Array.isArray(j.history)) j.history = [];
  // Purane record par game na ho to wo global zamane ka hai: legacy.
  for (const c of j.contributions) if (!c.game) c.game = 'legacy';
  for (const h of j.history) if (!h.game) h.game = 'legacy';
  if (jackpotOn(j)) {
    for (const g of JACKPOT_POOL_KEYS) {
      const p = j.pools[g];
      if (!p.periodStartAt) p.periodStartAt = new Date().toISOString();
      if (!p.nextDrawAt) {
        p.nextDrawAt = new Date(Date.now() +
          j.intervalMinutes * 60000).toISOString();
      }
    }
  }
  return j;
}
function jackpotPoolAmount(game) {
  const j = ensureJackpot();
  return j.pools[game] ? j.pools[game].pool : 0;
}
function jackpotTotalPool(j) {
  return JACKPOT_POOL_KEYS.reduce((a, g) => a + j.pools[g].pool, 0);
}
// Har round ka hisaab, sirf usi game ke pool me: bacha
// (remaining) = kul bet - kul payout. Bacha >0 ho tabhi bache ka
// 5% pool me; bacha <=0 to 0. Cumulative hisaab hai
// (floor(period remaining x 5%)) taaki chhote-chhote floor se
// coin gayab na ho. Band/legal-bina ho to kuch nahi katega,
// period hisaab bhi nahi badhega.
function jackpotContributeRounds(game, settledBets) {
  const j = ensureJackpot();
  if (!jackpotOn(j) || !settledBets.length ||
      !JACKPOT_GAMES.includes(game)) return 0;
  const p = j.pools[game];
  const byRound = {};
  for (const bet of settledBets) {
    if (!byRound[bet.round]) byRound[bet.round] = [];
    byRound[bet.round].push(bet);
  }
  let added = 0;
  for (const [round, bets] of Object.entries(byRound)) {
    const totalBet = bets.reduce((a, b) =>
      a + Math.max(0, Math.floor(Number(b.amount) || 0)), 0);
    const totalPayout = bets.reduce((a, b) =>
      a + Math.max(0, Math.floor(Number(b.payout) || 0)), 0);
    const remaining = Math.max(0, totalBet - totalPayout);
    p.period.totalBet += totalBet;
    p.period.totalPayout += totalPayout;
    p.period.remaining += remaining;
    p.period.betCount += bets.length;
    const target = Math.floor(p.period.remaining * 0.05);
    const add = Math.max(0, target - p.period.poolAdd);
    p.period.poolAdd += add;
    p.pool += add;
    added += add;
    j.contributions.push({
      id: uid(), game, round: Number(round), betCount: bets.length,
      totalBet, totalPayout, remaining, poolAdd: add,
      createdAt: now(),
    });
  }
  if (j.contributions.length > 1000) {
    j.contributions = j.contributions.slice(-1000);
  }
  return added;
}
// Us game ke is period ke players + unki jeet ka hisaab. Legacy
// pool ke liye chaaro game ke players (purana global period).
// Eligible sirf wahi jinka winningAmount>0 hai, kyunki inaam
// winning amount (bet x multiplier) ke anupaat me bantta hai.
function jackpotPlayers(game) {
  const j = ensureJackpot();
  if (!JACKPOT_POOL_KEYS.includes(game)) return [];
  const since = j.pools[game].periodStartAt
    ? Date.parse(j.pools[game].periodStartAt) : 0;
  const map = {};
  for (const g of db.gameLog || []) {
    if (game === 'legacy'
      ? !JACKPOT_GAMES.includes(g.game) : g.game !== game) continue;
    const at = Date.parse(g.createdAt || '');
    if (since && (!Number.isFinite(at) || at < since)) continue;
    const amount = Math.max(0, Math.floor(Number(g.amount) || 0));
    const payout = Math.max(0, Math.floor(Number(g.payout) || 0));
    if (!map[g.userId]) {
      map[g.userId] = { userId: g.userId, totalBet: 0, betCount: 0,
        winningBet: 0, winningAmount: 0 };
    }
    const row = map[g.userId];
    row.totalBet += amount; row.betCount += 1;
    if (payout > 0) { row.winningBet += amount; row.winningAmount += payout; }
  }
  return Object.values(map).filter((row) => {
    if (!(row.winningAmount > 0)) return false;
    const u = (db.users || []).find((x) => x.id === row.userId);
    return !!u && !u.anonymizedAt;
  });
}
function jackpotDrawOne(manual, game) {
  const j = ensureJackpot();
  if (!jackpotOn(j)) {
    return { ok: false, game,
      error: 'Jackpot band hai. Legal approval ke bina draw nahi hoga.' };
  }
  const p = j.pools[game];
  if (p.pool < j.minPool) {
    return { ok: false, game,
      error: `${game} pool ${p.pool} hai, kam-se-kam ${j.minPool} chahiye. Draw nahi hua, pool waisa hi raha.` };
  }
  const eligible = jackpotPlayers(game);
  if (!eligible.length) {
    return { ok: false, game,
      error: `${game} ke is period me jeetne wala koi eligible player nahi hai. Draw nahi hua, pool waisa hi raha.` };
  }
  const poolBefore = p.pool;
  const prize = j.prizeLimit > 0 ? Math.min(poolBefore, j.prizeLimit)
    : poolBefore;
  // Random winner bina dohraaye (crypto random).
  const bag = eligible.slice(); const picked = [];
  const count = Math.min(j.winnerCount, bag.length);
  for (let i = 0; i < count; i += 1) {
    picked.push(bag.splice(crypto.randomInt(bag.length), 1)[0]);
  }
  const totalWinning = picked.reduce((a, w) => a + w.winningAmount, 0);
  const drawId = uid(); const drawnAt = now();
  let distributed = 0;
  const winners = picked.map((w) => {
    const u = (db.users || []).find((x) => x.id === w.userId);
    // Floor share: rounding ka bacha coin usi pool me rahega.
    const share = totalWinning > 0
      ? Math.floor(prize * w.winningAmount / totalWinning) : 0;
    distributed += share;
    if (u && share > 0) {
      changeCoin(u, share, 'JACKPOT_WIN',
        'Jackpot inaam (winning amount ke anupaat me)', '', drawId,
        { game });
    }
    return {
      userId: w.userId, name: u ? u.name : '',
      funId: u ? (u.funId || '') : '',
      avatarUrl: u ? (u.avatarUrl || '') : '',
      bet: w.winningBet,
      multiplier: w.winningBet > 0
        ? Math.round((w.winningAmount / w.winningBet) * 100) / 100 : 0,
      winningAmount: w.winningAmount, share, popupAckedAt: '',
    };
  });
  p.pool = poolBefore - distributed;
  const entry = {
    id: drawId, game, drawnAt, manual: !!manual,
    periodStartAt: p.periodStartAt,
    totalBet: p.period.totalBet,
    totalPayout: p.period.totalPayout,
    remaining: p.period.remaining,
    netRemaining: p.period.totalBet - p.period.totalPayout,
    betCount: p.period.betCount,
    poolAdd: p.period.poolAdd,
    poolBefore, prize, distributed, poolAfter: p.pool,
    prizeLimit: j.prizeLimit, winnerCount: j.winnerCount,
    eligibleCount: eligible.length, winners,
  };
  j.history.push(entry);
  if (j.history.length > 200) j.history = j.history.slice(-200);
  p.lastDrawAt = drawnAt;
  p.periodStartAt = drawnAt;
  p.period = defaultJackpotPeriod();
  p.nextDrawAt = new Date(Date.now() +
    j.intervalMinutes * 60000).toISOString();
  saveDb();
  return { ok: true, game, entry };
}
// game diya ho to sirf usi game ka draw; game na ho/'all' ho to
// har pool (4 game + legacy) alag-alag draw hoga — jo pool taiyar
// hai wo bant jayega, jo nahi uska kaaran results me milega aur
// uska coin waisa hi pada rahega. Ek bhi draw na ho to ok=false.
function jackpotDraw(manual, game) {
  if (game && game !== 'all') {
    if (!JACKPOT_POOL_KEYS.includes(game)) {
      return { ok: false, game,
        error: `Galat game: ${game}. Game ${JACKPOT_POOL_KEYS.join('/')} ya all rakho.` };
    }
    const r = jackpotDrawOne(manual, game);
    return { ...r, entry: r.entry || null,
      entries: r.ok ? [r.entry] : [],
      results: [{ game, ok: r.ok,
        ...(r.ok ? { drawId: r.entry.id } : { error: r.error }) }] };
  }
  const entries = []; const results = [];
  for (const g of JACKPOT_POOL_KEYS) {
    const r = jackpotDrawOne(manual, g);
    if (r.ok) {
      entries.push(r.entry);
      results.push({ game: g, ok: true, drawId: r.entry.id });
    } else {
      results.push({ game: g, ok: false, error: r.error });
    }
  }
  if (!entries.length) {
    return { ok: false, entry: null, entries, results,
      error: 'Kisi bhi game ka draw nahi hua. ' +
        results.map((r) => r.error).join(' ') };
  }
  return { ok: true, entry: entries[0], entries, results };
}
// Interval poora ho to har due pool ka apne aap draw. Pool kam /
// eligible na ho to us pool ka draw rukega aur nextDrawAt due hi
// rahega — pool bharte hi agle check par draw ho jayega, coin
// gayab nahi hoga. Dusre game ka draw isse nahi rukega.
function jackpotMaybeDraw() {
  const j = ensureJackpot();
  if (!jackpotOn(j)) return null;
  const entries = [];
  for (const g of JACKPOT_POOL_KEYS) {
    const p = j.pools[g];
    if (!p.nextDrawAt || Date.now() < Date.parse(p.nextDrawAt)) continue;
    const r = jackpotDrawOne(false, g);
    if (r.ok) entries.push(r.entry);
  }
  return entries.length ? entries : null;
}
function pubJackpotHistory(entry) {
  return {
    id: entry.id, game: entry.game || 'legacy',
    drawnAt: entry.drawnAt, manual: !!entry.manual,
    totalBet: entry.totalBet || 0,
    totalPayout: entry.totalPayout || 0,
    remaining: entry.remaining || 0,
    netRemaining: entry.netRemaining || 0,
    poolAdd: entry.poolAdd || 0,
    poolBefore: entry.poolBefore || 0, prize: entry.prize || 0,
    distributed: entry.distributed || 0,
    poolAfter: entry.poolAfter || 0,
    eligibleCount: entry.eligibleCount || 0,
    winners: (entry.winners || []).map((w) => ({
      name: w.name, funId: w.funId, avatarUrl: w.avatarUrl,
      bet: w.bet, multiplier: w.multiplier,
      winningAmount: w.winningAmount, share: w.share,
    })),
  };
}
// pools map me har game (+legacy) ka alag pool/period/eligible;
// pool bina game ke kul total hai, game diya ho to usi game ka
// pool (totalPool me hamesha kul). period bhi usi hisaab se.
function jackpotStatus(game) {
  const j = ensureJackpot();
  const on = jackpotOn(j);
  const pools = {};
  for (const g of JACKPOT_POOL_KEYS) {
    const p = j.pools[g];
    pools[g] = {
      game: g, pool: p.pool,
      periodStartAt: p.periodStartAt, lastDrawAt: p.lastDrawAt,
      nextDrawAt: on ? p.nextDrawAt : '',
      period: { ...p.period },
      eligibleCount: on ? jackpotPlayers(g).length : 0,
    };
  }
  const totalPool = jackpotTotalPool(j);
  const sel = JACKPOT_POOL_KEYS.includes(game) ? pools[game] : null;
  const aggPeriod = defaultJackpotPeriod();
  for (const g of JACKPOT_POOL_KEYS) {
    for (const k of Object.keys(aggPeriod)) {
      aggPeriod[k] += j.pools[g].period[k];
    }
  }
  const nextDraws = JACKPOT_POOL_KEYS
    .map((g) => j.pools[g].nextDrawAt).filter(Boolean).sort();
  const lastDraws = JACKPOT_POOL_KEYS
    .map((g) => j.pools[g].lastDrawAt).filter(Boolean).sort();
  const periodStarts = JACKPOT_POOL_KEYS
    .map((g) => j.pools[g].periodStartAt).filter(Boolean).sort();
  return {
    enabled: on, legalApproved: j.legalApproved,
    status: on ? 'on' : 'off',
    intervalMinutes: j.intervalMinutes, prizeLimit: j.prizeLimit,
    minPool: j.minPool, winnerCount: j.winnerCount,
    game: sel ? game : 'all',
    pool: sel ? sel.pool : totalPool, totalPool,
    legacyPool: j.pools.legacy.pool, pools,
    periodStartAt: sel ? sel.periodStartAt
      : (periodStarts[0] || ''),
    lastDrawAt: sel ? sel.lastDrawAt
      : (lastDraws[lastDraws.length - 1] || ''),
    nextDrawAt: on ? (sel ? sel.nextDrawAt : (nextDraws[0] || '')) : '',
    period: sel ? { ...sel.period } : aggPeriod,
    eligibleCount: sel ? sel.eligibleCount
      : JACKPOT_GAMES.reduce((a, g) => a + pools[g].eligibleCount, 0),
  };
}

// ---------- Invite / Broad link (2026-12-25) ----------
const WEBSITE_BASE = (process.env.WEBSITE_URL ||
  'https://fun-chat.pages.dev').replace(/\/$/, '');
// Invite schedule (owner faisla): Day1 = claim/login wala din,
// Day3 = claim ke 2 din baad, Day5 = claim ke 4 din baad (Dubai
// date). Day1 claim par turant; Day3/Day5 tab jab invitee us din
// ya uske baad pehli baar app active ho (authenticated /api/me
// ya login) — beech me ek din miss ho jaye to inaam khatam nahi,
// agli activity par mil jayega. Har milestone sirf ek baar
// (idempotent), ledger me INVITE_REWARD entry ke sath.
function inviteSchedule() {
  return [
    { day: 1, coin: 20000 },
    { day: 3, coin: 30000 },
    { day: 5, coin: 50000 },
  ];
}
function refreshInviteRecord(rec) {
  const ms = Array.isArray(rec.milestones) ? rec.milestones : [];
  rec.coin = ms.filter((m) => m.status === 'paid')
    .reduce((a, m) => a + (m.coin || 0), 0);
  rec.totalEarned = rec.coin;
  rec.totalPending = ms.filter((m) => m.status !== 'paid')
    .reduce((a, m) => a + (m.coin || 0), 0);
  rec.pendingCoin = rec.totalPending;
  rec.status = ms.length && ms.every((m) => m.status === 'paid')
    ? 'rewarded' : (rec.coin > 0 ? 'partial' : 'pending');
  return rec;
}
// Purana record (single coin / pending) -> schedule milestones.
// Purana rewarded: jo coin mil chuka wahi Day1 paid mana jayega
// (dobara nahi), Day3/Day5 schedule se pending rahenge.
// Purana pending: poora schedule, Day1 claim ho chuka hai isliye
// agli sweep/activity par turant milega.
function migrateInviteRecord(rec) {
  if (!rec || typeof rec !== 'object') return rec;
  if (Array.isArray(rec.milestones) && rec.milestones.length) {
    return refreshInviteRecord(rec);
  }
  const claimDate = dubaiDate(rec.createdAt) || dubaiDate();
  const oldCoin = Number(rec.coin) || 0;
  const wasRewarded = rec.status === 'rewarded' && oldCoin > 0;
  rec.milestones = inviteSchedule().map((sch) => ({
    day: sch.day,
    coin: wasRewarded && sch.day === 1 ? oldCoin : sch.coin,
    status: wasRewarded && sch.day === 1 ? 'paid' : 'pending',
    paidAt: wasRewarded && sch.day === 1
      ? (rec.rewardedAt || rec.createdAt || '') : '',
    dueDate: shiftDate(claimDate, sch.day - 1),
  }));
  if (!wasRewarded) rec.rewardedAt = '';
  return refreshInviteRecord(rec);
}
function inviteStats(u) {
  const recs = (db.inviteRecords || []).filter((r) => r.inviterId === u.id);
  for (const r of recs) migrateInviteRecord(r);
  const earned = recs.reduce((a, r) => a + (r.totalEarned || 0), 0);
  const pendingCoin = recs.reduce((a, r) => a + (r.totalPending || 0), 0);
  return {
    inviteCode: u.funId || '',
    inviteLink: `${WEBSITE_BASE}/invite?code=${encodeURIComponent(u.funId || '')}`,
    inviteCount: recs.length,
    inviteCoinEarned: earned,
    inviteTotalEarned: earned,
    invitePendingCoin: pendingCoin,
    inviteTotalPending: pendingCoin,
    invitePending: recs.filter((r) => (r.totalPending || 0) > 0).length,
    rewardEnabled: true,
    rewardCoin: inviteSchedule().reduce((a, x) => a + x.coin, 0),
    inviteSchedule: inviteSchedule(),
    schedule: inviteSchedule(),
  };
}
// Ek record ke due milestone pay karo. activeDate diya ho to
// Day3/Day5 bhi (invitee active hai); na ho to sirf Day1, kyuki
// Day1 ki shart (claim/login) pehle hi poori ho chuki hai.
function processInviteRecord(rec, activeDate) {
  migrateInviteRecord(rec);
  const inviter = db.users.find((x) => x.id === rec.inviterId);
  if (!inviter) return 0;
  let paidCoin = 0;
  for (const m of rec.milestones) {
    if (m.status === 'paid') continue;
    const due = m.day === 1 ||
      (activeDate && m.dueDate && activeDate >= m.dueDate);
    if (!due) continue;
    m.status = 'paid';
    m.paidAt = now();
    paidCoin += m.coin;
    changeCoin(inviter, m.coin, 'INVITE_REWARD',
      `Invite reward Day ${m.day}`, '', `${rec.id}:day${m.day}`,
      { receiverId: rec.inviteeId });
  }
  if (paidCoin) {
    rec.lastPaidAt = now();
    refreshInviteRecord(rec);
    if (rec.status === 'rewarded') rec.rewardedAt = rec.lastPaidAt;
  }
  return paidCoin;
}
// Purane pending ka Day1: inviter/admin ke dekhne par bhi mil
// jaye, invitee ke wapas aane ka intezaar Day1 par nahi.
function payInviteDay1s() {
  let paid = 0;
  for (const rec of db.inviteRecords || []) {
    if (processInviteRecord(rec, null) > 0) paid += 1;
  }
  if (paid) saveDb();
  return paid;
}
// Invitee app active hua (login ya authenticated /api/me):
// due Day3/Day5 milestone inviter ko turant.
function touchInviteeActivity(user) {
  if (!user) return 0;
  const today = dubaiDate();
  let changed = false;
  if (user.lastActiveDate !== today) {
    user.lastActiveDate = today;
    changed = true;
  }
  let paidCoin = 0;
  for (const rec of db.inviteRecords || []) {
    if (rec.inviteeId === user.id) {
      paidCoin += processInviteRecord(rec, today);
    }
  }
  if (paidCoin || changed) saveDb();
  return paidCoin;
}
// Naya user invite code se aaya: record + Day1 inaam turant,
// Day3/Day5 invitee ki us din ki activity par.
function claimInvite(user, codeRaw) {
  const code = String(codeRaw || '').trim().toUpperCase();
  if (!code || !user) return null;
  if ((db.inviteRecords || []).some((r) => r.inviteeId === user.id)) return null;
  // Sirf naya account (7 din ke andar) invite code laga sakta hai —
  // purani ID baad me kisi ka code laga kar inaam nahi le sakti.
  const ageMs = Date.now() - Date.parse(user.createdAt || 0);
  if (!(ageMs >= 0 && ageMs < 7 * 24 * 3600000)) return null;
  // Purana invite link (purani Fun ID wala code) bhi usi inviter
  // par jayega — ID badalne se purane link nahi tutenge.
  const inviter = db.users.find((x) =>
    String(x.funId || '').toUpperCase() === code ||
    previousFunIdsOf(x).some(
      (old) => String(old).toUpperCase() === code));
  if (!inviter || inviter.id === user.id) return null;
  const claimDate = dubaiDate();
  const rec = { id: uid(), inviterId: inviter.id, inviteeId: user.id,
    code, coin: 0, status: 'pending', createdAt: now(), rewardedAt: '',
    milestones: inviteSchedule().map((sch) => ({
      day: sch.day, coin: sch.coin, status: 'pending', paidAt: '',
      dueDate: shiftDate(claimDate, sch.day - 1),
    })) };
  db.inviteRecords.push(rec);
  user.invitedBy = inviter.id;
  processInviteRecord(rec, claimDate);
  saveDb();
  return rec;
}
// Report photo saboot: sirf jpeg/png/webp data URL, zyada se
// zyada 1.5MB asli photo, file ke pehle bytes (magic) bhi type
// se milne chahiye — nakli type likh kar kuch aur nahi bheja
// ja sakta. Photo sirf Admin reports me dikhegi, kisi user ko nahi.
function validateReportPhoto(raw) {
  if (raw === undefined || raw === null || raw === '') return { photo: '' };
  const text = String(raw);
  const m = text.match(
    /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!m) return { error: 'Report photo must be a JPEG, PNG or WebP image.' };
  let buf;
  try { buf = Buffer.from(m[2], 'base64'); } catch (_) {
    return { error: 'Report photo could not be read.' };
  }
  if (!buf.length) return { error: 'Report photo could not be read.' };
  if (buf.length > 1500000) {
    return { error: 'Report photo is too large. Maximum 1.5 MB.' };
  }
  const magicOk = m[1] === 'jpeg'
    ? (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)
    : m[1] === 'png'
      ? (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e &&
         buf[3] === 0x47)
      : (buf.toString('ascii', 0, 4) === 'RIFF' &&
         buf.toString('ascii', 8, 12) === 'WEBP');
  if (!magicOk) return { error: 'Report photo file does not match its type.' };
  return { photo: text };
}
// ---------- Coin Chest (server-verified, 2026-12-25) ----------
// Progress sirf asli server data se: gift log, game_win ledger,
// daily-login claim. Jis task ka data server par hai hi nahi
// (room/mic time, photo like, room me aane wale) uska progress
// null + verified:false — fake number kabhi nahi, claim bhi nahi.
// Har claim din/task/step par ek hi baar, ledger COIN_CHEST.
function coinChestProgress(user) {
  const today = dubaiDate();
  const giftsToday = (db.giftLog || []).filter((g) =>
    g.senderId === user.id && g.receiverId !== user.id &&
    dubaiDate(g.createdAt) === today);
  const giftUsers = new Set(giftsToday.map((g) => g.receiverId));
  const weekAgo = Date.now() - 7 * 24 * 3600000;
  const giftNewUserCoin = giftsToday.reduce((a, g) => {
    const receiver = db.users.find((x) => x.id === g.receiverId);
    const created = receiver ? Date.parse(receiver.createdAt || 0) : 0;
    return a + (created >= weekAgo ? (g.coinValue || 0) : 0);
  }, 0);
  const sentTo = giftUsers;
  const receivedFrom = new Set((db.giftLog || [])
    .filter((g) => g.receiverId === user.id &&
      g.senderId !== user.id && dubaiDate(g.createdAt) === today)
    .map((g) => g.senderId));
  const mutual = [...sentTo].filter((id) => receivedFrom.has(id)).length;
  const gameWinCoin = (db.walletTx || [])
    .filter((t) => t.userId === user.id && t.type === 'game_win' &&
      (t.amount || 0) > 0 && dubaiDate(t.createdAt) === today)
    .reduce((a, t) => a + t.amount, 0);
  return {
    today, giftUsers: giftUsers.size, giftNewUserCoin, mutual,
    gameWinCoin,
    // Daily-login claim ki date UTC se likhi jati hai (purana
    // system), isliye wahi date se milan.
    dailyClaimed: user.dailyDate ===
      new Date().toISOString().slice(0, 10),
  };
}
function coinChestStatus(user) {
  const prog = coinChestProgress(user);
  const claims = (db.coinChestClaims || []).filter((c) =>
    c.userId === user.id && c.date === prog.today);
  const claimedIds = new Set(claims.map((c) => c.chestId));
  const step = (taskId, n, target, coin, progress) => ({
    step: n, chestId: `${taskId}_${n}`, target, coin,
    complete: progress !== null && progress >= target,
    claimed: claimedIds.has(`${taskId}_${n}`),
    claimable: progress !== null && progress >= target &&
      !claimedIds.has(`${taskId}_${n}`),
  });
  const task = (id, title, unit, progress, steps) => ({
    id, title, unit, verified: progress !== null, progress,
    steps: steps.map(([target, coin], i) =>
      step(id, i + 1, target, coin, progress)),
  });
  const noData = 'Server par iska data abhi nahi hai, isliye ' +
    'progress/claim band hai — fake progress nahi dikhaya jata.';
  const tasks = [
    task('active_in_room', 'Active in Room', 'minutes', null,
      [[2, 3000], [10, 5000], [20, 8000]]),
    task('on_mic', 'On MIC', 'minutes', null,
      [[5, 3000], [15, 5000], [25, 8000]]),
    task('like_photos', 'Like Your Favorite Photos', 'people', null,
      [[10, 10000], [20, 20000], [30, 30000]]),
    task('active_new_room', 'Active in New Room', 'minutes', null,
      [[2, 3000], [10, 5000], [20, 8000]]),
    task('win_coins_games', 'Win Coins in Games', 'coins',
      prog.gameWinCoin, [[5000, 3000], [30000, 5000], [100000, 8000]]),
    task('host_first_mic', 'Host on First MIC', 'minutes', null,
      [[5, 1000], [15, 3000], [30, 5000]]),
    task('gift_users', 'Gift Users', 'people', prog.giftUsers,
      [[2, 3000], [5, 5000], [15, 12000]]),
    task('users_on_mic_your_room', 'Users on Mic in Your Room',
      'people', null, [[5, 3000], [15, 5000], [30, 20000]]),
    task('users_entering_your_room', 'Users Entering Your Room',
      'people', null, [[10, 3000], [20, 5000], [50, 20000]]),
    task('gift_new_users', 'Gift New Users', 'coins',
      prog.giftNewUserCoin, [[5000, 10000], [20000, 30000], [50000, 60000]]),
    task('mutual_gift_senders', 'Mutual Gift Senders', 'people',
      prog.mutual, [[1, 5000], [5, 10000], [15, 40000]]),
  ];
  for (const t of tasks) if (!t.verified) t.note = noData;
  const chest = (id, title, coin, progress, target, note) => ({
    id, chestId: id, title, coin, progress, target,
    verified: progress !== null,
    complete: progress !== null && progress >= target,
    claimed: claimedIds.has(id),
    claimable: progress !== null && progress >= target &&
      !claimedIds.has(id),
    ...(note ? { note } : {}),
  });
  const chests = [
    // Free Chest: aaj app active (ye status/claim hi saboot hai).
    chest('free_chest', 'Free Chest', 1000, 1, 1),
    chest('daily_chest', 'Daily Chest', 2000,
      prog.dailyClaimed ? 1 : 0, 1,
      prog.dailyClaimed ? '' :
        'Pehle aaj ka Daily Reward claim karo, fir Daily Chest khulega.'),
    chest('silver_chest', 'Silver Chest', 0, null, 1, noData),
    chest('gold_chest', 'Gold Chest', 0, null, 1, noData),
    chest('task_chest', 'Task Chest', 0, null, 1,
      'Task ke step alag-alag claim hote hain (neeche tasks).'),
    chest('super_chest', 'Super Chest', 0, null, 1, noData),
  ];
  return { ok: true, date: prog.today, balance: balance(user),
    chests, tasks,
    claimedToday: claims.map((c) => ({ chestId: c.chestId,
      coin: c.coin, createdAt: c.createdAt })) };
}
// Chatroom me sirf Fun Chat ke link chalenge, dusri app/site ke nahi.
function hasForeignLink(text) {
  const t = String(text || '');
  const urls = t.match(/(?:https?:\/\/|www\.|[a-z0-9-]+\.(?:com|in|net|org|io|me|app|dev|xyz|link|site|online|co|gg|tv)\b)[^\s]*/gi) || [];
  for (const raw of urls) {
    let host = raw.toLowerCase()
      .replace(/^https?:\/\//, '').replace(/^www\./, '')
      .split(/[/?#]/)[0];
    if (host === 'fun-chat.pages.dev' ||
        host.endsWith('.fun-chat.pages.dev') ||
        host === 'fun-chat-server-n49g.onrender.com') continue;
    return true;
  }
  // Dusri app ke scheme link (whatsapp://, tg:// aadi) bhi band.
  // http/https upar host se check ho chuka, funchat:// apna hai.
  const schemes = t.match(/\b([a-z][a-z0-9+.-]*):\/\//gi) || [];
  for (const sc of schemes) {
    const name = sc.replace(/:\/\/$/, '').toLowerCase();
    if (name !== 'http' && name !== 'https' && name !== 'funchat') {
      return true;
    }
  }
  return false;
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
    level: refreshLevel(user).level, vipLevel: user.vipLevel || 0,
    lifetimeGiftCoinSent: user.lifetimeGiftCoinSent || 0,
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
// Level hisaab (user 2026-12-24): gift me lagaya kul coin.
// Lv1=10K, Lv2 aur 20K (kul 30K), Lv3 aur 30K (kul 60K) ...
// Lv100 kul 50,500,000 coin par. Level account ke sath hamesha
// rehta hai, kabhi neeche nahi jata.
function levelNeed(level) { return 10000 * level * (level + 1) / 2; }
function sentGiftCoin(u) {
  const fromLog = (db.giftLog || []).reduce((sum, g) =>
    g.senderId === u.id ? sum + (g.coinValue || 0) : sum, 0);
  return Math.max(fromLog, u.lifetimeGiftCoinSent || 0);
}
function levelOf(u) {
  const total = sentGiftCoin(u);
  let level = 0;
  while (level < 100 && total >= levelNeed(level + 1)) level += 1;
  // Ek baar khula level hamesha account ke sath rahega.
  level = Math.max(level, Math.min(100, u.levelUnlocked || 0));
  return { level, total,
    nextNeed: level >= 100 ? levelNeed(100) : levelNeed(level + 1),
    icon: level > 0
      ? `level_icons/level_${String(level).padStart(3, '0')}.png` : '' };
}
function refreshLevel(u) {
  const info = levelOf(u);
  u.lifetimeGiftCoinSent = Math.max(u.lifetimeGiftCoinSent || 0, info.total);
  u.levelUnlocked = Math.max(u.levelUnlocked || 0, info.level);
  u.level = info.level;
  return info;
}
function receivedGiftCoin(u) {
  return (db.giftLog || []).reduce((sum, g) =>
    g.receiverId === u.id ? sum + (g.coinValue || 0) : sum, 0);
}
// Badge logo (user ke bheje 8 clear PNG, CP cancel): Admin Panel
// se ID search karke lagta/hatta hai, profile/comment/leaderboard
// me level ke saamne dikhta hai.
const BADGE_LOGOS = {
  'best-chit-chat-host': 'BEST CHIT CHAT HOST',
  'best-gaming-host': 'BEST GAMING HOST',
  'best-gamer': 'BEST GAMER',
  'best-user': 'BEST USER',
  'best-host': 'BEST HOST',
  'room-owner': 'ROOM OWNER',
  'official': 'OFFICIAL',
  'agency-owner': 'AGENCY OWNER',
};
function badgeLogoOf(u) {
  const id = (u && u.badgeLogo) || '';
  return BADGE_LOGOS[id] ? id : '';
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
// CP / Best Friend (user 2026-12-24): exchange request dusra
// accept kare tabhi relation banta hai, exchange date save hoti
// hai. Ek ID ka ek CP aur ek Best Friend hi ho sakta hai.
const RELATION_KINDS = ['cp', 'best_friend'];
// User 2026-12-25: accept par bhejne wale se 50,000 Coin,
// reject par 25,000 Coin katega. Relation 10 din rahega,
// fir dono ID se apne aap hat jayega.
const RELATION_ACCEPT_COIN = 50000;
const RELATION_REJECT_COIN = 25000;
const RELATION_DAYS = 10;
function relationExpiry(rel) {
  if (rel.expiresAt) return Date.parse(rel.expiresAt);
  const created = Date.parse(rel.createdAt || '');
  return Number.isFinite(created)
    ? created + RELATION_DAYS * 24 * 60 * 60 * 1000 : NaN;
}
function pruneExpiredRelations() {
  if (!Array.isArray(db.relations)) return;
  const before = db.relations.length;
  db.relations = db.relations.filter((r) => {
    const expiry = relationExpiry(r);
    return !Number.isFinite(expiry) || expiry > Date.now();
  });
  if (db.relations.length !== before) saveDb();
}
function relationOf(u, kind) {
  if (!u) return null;
  pruneExpiredRelations();
  const rel = (db.relations || []).find((r) => r.kind === kind &&
    (r.userA === u.id || r.userB === u.id));
  if (!rel) return null;
  const partner = userById(rel.userA === u.id ? rel.userB : rel.userA);
  if (!partner) return null;
  const expiry = relationExpiry(rel);
  return {
    kind, partnerId: partner.id, partnerFunId: partner.funId || '',
    partnerName: partner.name || '', partnerAvatarUrl: partner.avatarUrl || '',
    date: rel.date || '', createdAt: rel.createdAt || '',
    expiresAt: Number.isFinite(expiry) ? new Date(expiry).toISOString() : '',
  };
}
function relationDateDubai() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dubai', day: '2-digit', month: '2-digit', year: 'numeric',
  }).formatToParts(new Date());
  const g = (t) => parts.find((x) => x.type === t).value;
  return `${g('day')}.${g('month')}.${g('year')}`;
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
  const lvl = refreshLevel(u);
  return {
    id: u.id, funId: u.funId, name: u.name, handle: u.handle || '',
    bio: canPrivate ? (u.bio || '') : '',
    avatarUrl: u.avatarUrl || '',
    coverUrl: canPrivate ? (u.coverUrl || '') : '',
    level: lvl.level, levelIcon: lvl.icon,
    levelCoinSent: lvl.total, levelNextNeed: lvl.nextNeed,
    vipLevel: u.vipLevel || 0, isPro: !!u.isPro,
    isAgency: !!u.isAgency, agencyName: u.agencyName || '',
    agencyId: u.agencyId || '', joinedAgencyName: u.joinedAgencyName || '',
    equippedBubbleId: u.equippedBubbleId || '',
    gender: show(priv.showGender) ? (u.gender || '') : '',
    birthday: show(priv.showBirthday) ? (u.birthday || '') : '',
    age: show(priv.showAge) ? ageOf(u.birthday) : null,
    country: show(priv.showCountry) ? (u.country || '') : '',
    language: show(priv.showLanguage) ? (u.language || '') : '',
    locked: priv.locked,
    badge: badge.label, badgeColor: badge.color,
    badgeLogo: badgeLogoOf(u),
    badgeLogoName: BADGE_LOGOS[badgeLogoOf(u)] || '',
    badgeLogoIcon: badgeLogoOf(u)
      ? `badge_logos/${badgeLogoOf(u)}.png` : '',
    cp: relationOf(u, 'cp'),
    bestFriend: relationOf(u, 'best_friend'),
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
      deleteRequestedAt: u.deleteRequestedAt || '',
      previousFunIds: previousFunIdsOf(u),
      ...inviteStats(u) } : {}),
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
    while (funIdOwner(funId, '')) {
      funId = `FC${db.seq}${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    }
    u = {
      id: uid(), funId,
      email: email || '', googleSub: googleSub || '',
      name: name || 'Fun Chat User', handle: '', bio: '',
      avatarUrl: avatarUrl || '', coverUrl: '',
      level: 0, levelUnlocked: 0, lifetimeGiftCoinSent: 0,
      vipLevel: 0, coin: 0, diamond: 0, gems: 0,
      following: [], inventory: [], dailyDay: 0, dailyDate: '',
      banned: false, banType: '', banReason: '', banExpiresAt: '',
      handleChangedAt: '', handleHistory: [], deleteRequestedAt: '',
      gender: '', birthday: '', country: '', language: '', privacy: {},
      isAgency: false, agencyName: '', agencyId: '', joinedAgencyName: '', createdAt: now(),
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
    treasure: { currentBox: 1, filledCoin: 0, fillCost: 10000, bursts: [] },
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
// Treasure box target (user 2026-12-24): Box 1 = 10,000 Coin,
// Box 2 = 20,000, aise hi har box 10,000 badh kar Box 10 =
// 100,000. Box 10 ke baad chakkar wapas Box 1 se. Purane room
// (1,000/2,000... wala target, ya Box 11-20) yahi se naye
// hisaab par aa jate hain, bhara hua coin aur claim bacha rehta hai.
function treasureTarget(boxNo) { return 10000 * boxNo; }
function normalizeTreasure(room) {
  if (!room.treasure || typeof room.treasure !== 'object') {
    room.treasure = { currentBox: 1, filledCoin: 0, fillCost: 10000, bursts: [] };
  }
  const t = room.treasure;
  const box = parseInt(t.currentBox, 10);
  t.currentBox = Number.isFinite(box) && box >= 1
    ? ((box - 1) % 10) + 1 : 1;
  t.filledCoin = Math.max(0, parseInt(t.filledCoin, 10) || 0);
  t.bursts = Array.isArray(t.bursts) ? t.bursts : [];
  t.fillCost = treasureTarget(t.currentBox);
  // Free Rewards me asli photo dikhe aur wahi bahar mile
  // (user 2026-12-25): agle box ka reward set pehle se pakka
  // rakha hai — preview me wahi 2 Frame + 3 Chat Bubble ki
  // photo dikhegi, claim par wahi item milega, icon nahi.
  if (!treasureRewardSetValid(t.nextRewardItems)) {
    t.nextRewardItems = treasureMakeRewardSet();
  }
  // Purane hisaab se bhara coin naye target se zyada ho gaya ho
  // to box bhar kar claim ke liye khul jayega, coin gayab nahi hoga.
  while (t.filledCoin >= t.fillCost) {
    t.filledCoin -= t.fillCost;
    t.bursts.push({
      burstId: uid(), boxNo: t.currentBox, roomId: room.id,
      claimedBy: [], claims: [], openedAt: now(),
      rewardItems: t.nextRewardItems,
    });
    t.nextRewardItems = treasureMakeRewardSet();
    t.currentBox = (t.currentBox % 10) + 1;
    t.fillCost = treasureTarget(t.currentBox);
  }
  return t;
}
// Treasure burst ki saaf jaankari: kis kis ko kya mila (popup).
const TREASURE_MAX_CLAIMERS = 10;
function burstInfo(req, b) {
  const claims = (b.claims || []).map((c) => ({
    userId: c.userId, name: c.name, avatarUrl: c.avatarUrl || '',
    coin: c.coin || treasureTarget(b.boxNo),
    itemName: c.itemName || '',
    itemKind: c.itemKind || '',
    items: Array.isArray(c.items) ? c.items : [],
  }));
  return {
    burstId: b.burstId, boxNo: b.boxNo, openedAt: b.openedAt || '',
    rewardCoin: treasureTarget(b.boxNo),
    maxClaimers: TREASURE_MAX_CLAIMERS,
    claimsLeft: Math.max(0, TREASURE_MAX_CLAIMERS - claims.length),
    rewardItems: treasureRewardRows(req, b.rewardItems),
    claims,
  };
}
// Treasure reward (user 2026-12-25): har box me alag style ke
// random 2 Frame + 3 Chat Bubble free. Style = category
// (Flower/Fire/Love/CuteAnimal/VIP), ek style se ek hi item.
// Set box khulne se pehle pakka hota hai taaki Free Rewards
// me dikhi asli photo wale item hi claim par milein.
function treasureRandomItems(kind, count) {
  const pool = (db.content || []).filter((c) =>
    c.kind === kind && c.status === 'published');
  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const picked = [];
  const usedStyles = new Set();
  const styleOf = (c) =>
    String((c.metadata && c.metadata.category) || c.id);
  for (const pass of [0, 1]) {
    for (const c of shuffled) {
      if (picked.length >= count) break;
      if (picked.some((x) => x.id === c.id)) continue;
      if (pass < 1 && usedStyles.has(styleOf(c))) continue;
      picked.push(c);
      usedStyles.add(styleOf(c));
    }
    if (picked.length >= count) break;
  }
  return picked;
}
function treasureMakeRewardSet() {
  return [
    ...treasureRandomItems('frame', 2),
    ...treasureRandomItems('chat_bubble', 3),
  ].map((c) => c.id);
}
function treasureRewardSetValid(ids) {
  if (!Array.isArray(ids) || ids.length !== 5) return false;
  const items = ids.map((id) =>
    (db.content || []).find((c) => c.id === id &&
      c.status === 'published'));
  return items.every(Boolean) &&
    items.filter((c) => c.kind === 'frame').length === 2 &&
    items.filter((c) => c.kind === 'chat_bubble').length === 3 &&
    new Set(ids).size === 5;
}
function treasureRewardRows(req, ids) {
  if (!Array.isArray(ids)) return [];
  return ids.map((id) => {
    const c = (db.content || []).find((x) => x.id === id);
    if (!c) return null;
    return {
      itemId: c.id, id: c.id, name: c.name, kind: c.kind,
      style: String((c.metadata && c.metadata.category) || ''),
      category: String((c.metadata && c.metadata.category) || ''),
      asset_key: c.asset_key || '',
      assetUrl: req ? contentAssetUrl(req, c) : '',
      asset_url: req ? contentAssetUrl(req, c) : '',
      metadata: c.metadata || {},
    };
  }).filter(Boolean);
}
function treasureInfo(req, room, meId) {
  const t = room.treasure;
  const last = t.bursts.length ? t.bursts[t.bursts.length - 1] : null;
  return {
    currentBox: t.currentBox, filledCoin: t.filledCoin,
    fillCost: t.fillCost,
    // Agle box ke pakke reward ki asli photo — Free Rewards
    // me yahi dikhega, claim par yahi milega.
    rewardItems: treasureRewardRows(req, t.nextRewardItems),
    pendingBursts: t.bursts
      .filter((b) => !(b.claimedBy || []).includes(meId) &&
        (b.claimedBy || []).length < TREASURE_MAX_CLAIMERS)
      .map((b) => ({
        burstId: b.burstId, boxNo: b.boxNo,
        rewardCoin: treasureTarget(b.boxNo),
        claimsLeft: TREASURE_MAX_CLAIMERS - (b.claimedBy || []).length,
      })),
    lastBurst: last ? burstInfo(req, last) : null,
    // Popup ke liye: jin burst par claim hua hai wo pehle,
    // fir aakhri burst — kis kis ko kya mila hamesha dikhe.
    recentBursts: [
      ...t.bursts.filter((b) => (b.claims || []).length).slice(-4),
      ...(last && !(last.claims || []).length ? [last] : []),
    ].map((b) => burstInfo(req, b)),
  };
}
// Broad Level (user 2026-12-25): user level jaisa hisaab, broad
// me lage kul gift coin par. Lv1=10K, har level +10K kadam
// (levelNeed wahi purana). Reward preview store ke asli sabse
// saste paid wallpaper/frame se — server par level-reward
// config abhi nahi hai, isliye nakli claim nahi banta.
function broadLevelInfo(req, room) {
  const total = (db.giftLog || []).reduce((sum, g) =>
    g.roomId === room.id ? sum + (g.coinValue || 0) : sum, 0);
  let level = 0;
  while (level < 100 && total >= levelNeed(level + 1)) level += 1;
  const currentNeed = levelNeed(level);
  const nextNeed = level >= 100 ? levelNeed(100) : levelNeed(level + 1);
  const preview = (kind) => {
    const item = (db.content || [])
      .filter((c) => c.kind === kind && c.status === 'published' &&
        (c.price_coin || 0) > 0)
      .sort((a, b) => (a.price_coin || 0) - (b.price_coin || 0))[0];
    return item ? {
      id: item.id, name: item.name, priceCoin: item.price_coin || 0,
      assetUrl: contentAssetUrl(req, item),
    } : null;
  };
  return {
    level, nextLevel: Math.min(100, level + 1), totalCoin: total,
    currentNeed, nextNeed,
    remainingCoin: Math.max(0, nextNeed - total),
    progress: nextNeed > currentNeed
      ? Math.max(0, Math.min(1, (total - currentNeed) /
          (nextNeed - currentNeed))) : 1,
    wallpaper: preview('wallpaper'), frame: preview('frame'),
  };
}
// Daily Broad Task (user 2026-12-25): 5 din ka chakkar —
// 2 din 100K, 2 din 250K, 1 din 500K gift coin target.
// Saamne wahi gift jo marna hai uske x ke sath: 100K par
// Rose x5, 250K par Castle x5, 500K par Castle x10
// (keemat catalog se, x = target / keemat upar ki ore).
// Host ko free coin (10K / 20K / 50K) + paid wallpaper free.
const DAILY_TASK_CYCLE = [
  { targetCoins: 100000, rewardCoins: 10000, giftId: 'gift:rose' },
  { targetCoins: 100000, rewardCoins: 10000, giftId: 'gift:rose' },
  { targetCoins: 250000, rewardCoins: 20000, giftId: 'gift:castle' },
  { targetCoins: 250000, rewardCoins: 20000, giftId: 'gift:castle' },
  { targetCoins: 500000, rewardCoins: 50000, giftId: 'gift:castle' },
];
function dailyTaskInfo(room) {
  const today = dubaiDate();
  const [y, m, d] = today.split('-').map(Number);
  const epochDay = Math.floor(Date.UTC(y, m - 1, d) / 86400000);
  const cycleDay = ((epochDay % 5) + 5) % 5; // 0..4
  const plan = DAILY_TASK_CYCLE[cycleDay];
  const gift = (db.gifts || []).find((g) => g.id === plan.giftId) ||
    (db.gifts || []).filter((g) => g.enabled !== false &&
      !String(g.category || '').startsWith('lucky_'))
      .sort((a, b) => (a.priceCoin || 0) - (b.priceCoin || 0))[0];
  const price = gift ? (gift.priceCoin || 0) : 0;
  const giftQty = price > 0 ? Math.ceil(plan.targetCoins / price) : 0;
  let doneCoins = 0; let doneQty = 0;
  for (const g of db.giftLog || []) {
    if (g.roomId === room.id && gift && g.giftId === gift.id &&
        dubaiDate(g.createdAt) === today) {
      doneCoins += g.coinValue || 0;
      doneQty += g.qty || 1;
    }
  }
  return {
    date: today, cycleDay: cycleDay + 1, cycleDays: 5,
    targetCoins: plan.targetCoins, rewardCoins: plan.rewardCoins,
    giftId: gift ? gift.id : '', giftName: gift ? gift.name : '',
    giftPrice: price, giftQty, doneCoins, doneQty,
    leftCoins: Math.max(0, plan.targetCoins - doneCoins),
    leftQty: Math.max(0, giftQty - doneQty),
    complete: doneCoins >= plan.targetCoins,
    claimed: room.dailyTaskClaimDate === today,
    hostId: room.hostId,
  };
}
// Earn Gems (user 2026-12-25): 1000K Gems se shuru, sab me ek
// 0 extra — 1,000,000 Gems = 600,000 Coin. Claim ek ke baad
// ek: jo claim ho gaya dobara nahi, agla hi khulega.
const GEMS_STEP = 1000000;
function gemsClaimStepOf(u) {
  if (!Number.isFinite(u.gemsClaimStep)) {
    const converted = (db.walletTx || [])
      .filter((t) => t.userId === u.id && t.type === 'GEMS_CONVERSION' &&
        t.currency === 'gems')
      .reduce((a, t) => a - (t.amount || 0), 0);
    u.gemsClaimStep = Math.floor(converted / GEMS_STEP);
  }
  return u.gemsClaimStep;
}
function ensureSeats(room) {
  if (!room) return room;
  normalizeTreasure(room);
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
// Fun ID badalna (user 2026-12-25, point 25): andar ki asli ID
// (u.id, uuid) kabhi nahi badalti — room host/members/seats,
// relations, invites, ledger, gift log sab usi se jude hain, isliye
// wo apne aap sahi rehte hain. Fun ID sirf public pehchan hai.
// Purani Fun ID previousFunIds me alias bankar rehti hai: purana
// invite link / purani ID search usi user par jayegi, aur purani
// ID kisi dusre user ko kabhi nahi milegi (nakal rokne ke liye).
const FUN_ID_RE = /^FC[A-Z0-9]{1,10}$/;
function previousFunIdsOf(u) {
  return (u && Array.isArray(u.previousFunIds)) ? u.previousFunIds : [];
}
function funIdOwner(funId, exceptUserId) {
  const want = String(funId || '').trim().toUpperCase();
  if (!want) return null;
  return db.users.find((u) => u.id !== exceptUserId &&
    (String(u.funId || '').toUpperCase() === want ||
     previousFunIdsOf(u).some(
       (x) => String(x).toUpperCase() === want))) || null;
}
// Admin kisi user ko ID / Fun ID / pura naam / email — kisi se bhi dhundh sake.
// Purani Fun ID (alias) se bhi wahi user milega.
function findUserRef(ref) {
  const q = String(ref || '').trim();
  if (!q) return null;
  const low = q.toLowerCase();
  const up = q.toUpperCase();
  return db.users.find((u) => u.id === q ||
      String(u.funId || '').toUpperCase() === up) ||
    db.users.find((u) => previousFunIdsOf(u).some(
      (x) => String(x).toUpperCase() === up)) ||
    db.users.find((u) => u.name === q ||
      (u.email && u.email.toLowerCase() === low)) || null;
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
    roomName: room.name || '',
  };
}
// Battle me gifting karne wale ka naam/DP/coin — result popup ki
// top gifters list ke liye. Side A = scoreA wali taraf, B = scoreB.
function addBattleGifter(b, side, sender, coin, room) {
  if (!side || !sender) return;
  const key = side === 'B' ? 'giftersB' : 'giftersA';
  b[key] = b[key] || {};
  const row = b[key][sender.id] || {
    userId: sender.id, name: sender.name,
    avatarUrl: sender.avatarUrl || '', coin: 0,
    roomId: room ? room.id : '', roomName: room ? room.name : '',
  };
  row.name = sender.name;
  row.avatarUrl = sender.avatarUrl || '';
  row.coin += coin;
  if (room) { row.roomId = room.id; row.roomName = room.name; }
  b[key][sender.id] = row;
}
function battleGifters(map) {
  return Object.values(map || {})
    .sort((x, y) => y.coin - x.coin).slice(0, 10);
}
// Battle ke dauran har ID ko mila gift coin ka kul hisaab
// (user 2026-12-25): jis ID par gift lage, usi ID/seat ke paas
// itne coin dikhenge. Server hi ginata hai — client ka bheja
// number kabhi nahi mana jata. Normal + luxury + lucky, teeno
// ka pura gift coin (price x qty) judta hai, lucky return/gems
// se hisaab nahi badalta. ALL gift me app har recipient ko alag
// bhejta hai, isliye har ID par apna coin jud jata hai.
function ensureBattleReceived(b) {
  if (b.receivedByUser && typeof b.receivedByUser === 'object' &&
      !Array.isArray(b.receivedByUser)) return b.receivedByUser;
  // Purana chalta battle (is hisaab se pehle shuru hua): pehle
  // ke battle gift giftLog se bhar do, coin gayab na ho.
  const map = {};
  const ends = Date.parse(b.endsAt);
  const mins = parseInt(b.durationMinutes, 10) || 0;
  const start = Number.isNaN(ends) ? 0 : ends - mins * 60000;
  for (const g of db.giftLog || []) {
    if (!g.battleGift) continue;
    if (g.roomId !== b.roomAId && g.roomId !== b.roomBId) continue;
    const at = Date.parse(g.createdAt);
    if (Number.isNaN(at) || at < start ||
        (!Number.isNaN(ends) && at > ends)) continue;
    const receiver = userById(g.receiverId);
    const row = map[g.receiverId] || {
      userId: g.receiverId, name: receiver ? receiver.name : '',
      coin: 0, roomId: g.roomId,
    };
    row.coin += g.coinValue || 0;
    map[g.receiverId] = row;
  }
  b.receivedByUser = map;
  return map;
}
function addBattleReceived(b, receiver, coin, room) {
  const map = ensureBattleReceived(b);
  const row = map[receiver.id] || {
    userId: receiver.id, name: receiver.name, coin: 0,
    roomId: room ? room.id : '',
  };
  row.name = receiver.name;
  row.coin += coin;
  if (room) row.roomId = room.id;
  map[receiver.id] = row;
  return row.coin;
}
// Sirf is room ki ID ka hisaab app ko jayega — dusre room battle
// me dusri taraf ki ID is room ki seat par dikhti hi nahi.
function battleReceivedList(b, roomId) {
  return Object.values(ensureBattleReceived(b))
    .filter((row) => !roomId || row.roomId === roomId)
    .sort((x, y) => y.coin - x.coin);
}
function finishBattle(b) {
  if (!b || b.status !== 'active') return b;
  ensureBattleReceived(b);
  b.status = 'finished';
  b.finishedAt = now();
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
    leftMonthlyRank: left.monthlyRank, leftRoomName: left.roomName,
    rightHostName: right.hostName, rightHostAvatarUrl: right.hostAvatarUrl,
    rightMonthlyRank: right.monthlyRank, rightRoomName: right.roomName,
    // Apni taraf ke gifters hamesha giftersA me (dusre room ko swap).
    giftersA: battleGifters(swapped ? b.giftersB : b.giftersA),
    giftersB: battleGifters(swapped ? b.giftersA : b.giftersB),
    // Har ID ko is battle me mila kul gift coin (seat par dikhega).
    receivedByUser: battleReceivedList(b, room.id),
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
      // 2.6MB: report photo saboot (1.5MB photo = ~2MB base64)
      // bhi aa jaye, usse bada request band.
      if (raw.length > 2600000) { tooBig = true; raw = ''; }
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
      level: levelOf(x.user).level, score: x.score,
      badgeLogo: badgeLogoOf(x.user),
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
    // App halki rakhne ke liye gifts_20 (20), gifts_luxury (40),
    // wallpapers (5), stickers_hindi (110: cricket/funny/gussa/
    // ladai/love 01..20, indian_festival 01..10), game_logos (11
    // exact file) aur logos/agency_logo.png bhi sirf exact naam
    // se khulte hain — traversal/unknown naam 404.
    const frameAsset = pathName.match(
      /^\/assets\/(vip_frames\/VIP_Frame_(?:0[1-9]|1[0-9]|20)\.png|frames_30\/(?:Flower\/Frame_Flower_(?:0[1-9]|10)|Love\/Frame_Love_(?:0[1-9]|10)|CuteAnimal\/Frame_CuteAnimal_0[1-5]|Fire\/Frame_Fire_0[1-5])\.png|chat_bubbles_premium\/(?:Flower\/Flower_(?:0[1-9]|10)|Love\/Love_(?:0[1-9]|10)|CuteAnimal\/CuteAnimal_0[1-5]|Fire\/Fire_0[1-5])\.png|audio_emoji_3d\/(?:Love\/Love_(?:0[1-9]|1[0-9]|20)|Kiss\/Kiss_(?:0[1-9]|10)|Angry\/Angry_(?:0[1-9]|10)|Fight\/Fight_(?:0[1-9]|10))\.gif|gifts_luxury\/(?:diwali_diya|holi_thali|rakhi|eid_lantern|christmas_tree|pongal_pot|onam_boat|durga_puja|ganesh|lohri|army_helmet|army_tank|fighter_jet|navy_ship|army_medal|parachute_soldier|army_truck|army_helicopter|flag_salute|amar_jawan|red_saree|lehenga_choli|evening_gown|salwar_suit|bridal_dress|cocktail_dress|anarkali_dress|party_frock|silk_saree|princess_gown|pink_rose_teddy|princess_teddy|royal_teddy|angel_teddy|balloon_teddy|couple_ring|heart_lock|couple_heart|couple_mugs|wedding_couple)\.png|level_icons\/level_(?:00[1-9]|0[1-9][0-9]|100)\.png|badge_logos\/(?:best-chit-chat-host|best-gaming-host|best-gamer|best-user|best-host|room-owner|official|agency-owner)\.png|relation_assets\/(?:cp-popup|cp-profile|best-friend-popup|best-friend-profile)\.webp|wallpapers\/free_wallpaper_[1-5]\.webp|gifts_lucky\/(?:normal-lucky-clover-coin|normal-lucky-dice|normal-lucky-horseshoe|normal-lucky-red-envelope|normal-fortune-cat|normal-golden-lucky-egg|normal-treasure-chest|normal-magic-lamp|normal-lucky-star-wand|normal-jade-coin-charm|luxury-golden-dragon-pearl|luxury-golden-phoenix|luxury-royal-peacock|luxury-golden-lion-king|luxury-golden-elephant|luxury-crystal-castle|luxury-luxury-yacht|luxury-luxury-sports-car|luxury-private-jet|luxury-diamond-crown|luxury-ruby-necklace|luxury-emerald-ring|luxury-golden-trophy|luxury-money-tree|luxury-crystal-palace|luxury-rainbow-unicorn|luxury-golden-rocket|luxury-diamond-watch|luxury-champagne-tower|luxury-golden-lucky-key)\.png|gifts_20\/(?:rose|heart|crown|car|rocket|castle|diamond|perfume|watch|handbag|ring|necklace|sunglasses|champagne|gift_box|lipstick|heel|wallet|key|suitcase)\.png|stickers_hindi\/(?:cricket\/cricket_(?:0[1-9]|1[0-9]|20)|funny\/funny_(?:0[1-9]|1[0-9]|20)|gussa\/gussa_(?:0[1-9]|1[0-9]|20)|ladai\/ladai_(?:0[1-9]|1[0-9]|20)|love\/love_(?:0[1-9]|1[0-9]|20)|indian_festival\/indian_festival_(?:0[1-9]|10))\.webp|game_logos\/(?:bounty_racing\.webp|food_wheel\.webp|food_wheel_name\.png|fun_chat_racing_name\.png|grady_lion_name\.png|grady_pro_name\.png|greedy_lion\.webp|greedy_pro\.webp|jackpot_coin\.webp|jackpot_logo\.webp|jackpot_wheel\.webp)|logos\/agency_logo\.png)$/);
    if (frameAsset && method === 'GET') {
      const file = path.join(__dirname, ...frameAsset[1].split('/'));
      try {
        const data = fs.readFileSync(file);
        const isGif = frameAsset[1].endsWith('.gif');
        res.writeHead(200, {
          'Content-Type': isGif ? 'image/gif'
            : frameAsset[1].endsWith('.webp') ? 'image/webp' : 'image/png',
          // Server wali photo badalti nahi — gifts/wallpaper/
          // sticker/game logo/agency logo par 1 saal immutable
          // cache, app dobara download nahi karegi. Audio Emoji
          // GIF 7 din, baki 1 din.
          'Cache-Control': ['level_icons/', 'badge_logos/',
            'relation_assets/', 'gifts_20/', 'gifts_luxury/',
            'wallpapers/', 'stickers_hindi/', 'game_logos/',
            'logos/'].some((p) => frameAsset[1].startsWith(p))
            ? 'public, max-age=31536000, immutable'
            : isGif ? 'public, max-age=604800' : 'public, max-age=86400',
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
      claimInvite(user, body.inviteCode || body.code);
      touchInviteeActivity(user);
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
      claimInvite(user, body.inviteCode || body.code);
      touchInviteeActivity(user);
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
    // Invite: apna code/link + kitna invite, kitna coin mila.
    if (pathName === '/api/me/invites' && method === 'GET') {
      if (!needAuth()) return;
      payInviteDay1s();
      touchInviteeActivity(me);
      const items = (db.inviteRecords || [])
        .filter((r) => r.inviterId === me.id)
        .slice().reverse().map((r) => {
          migrateInviteRecord(r);
          const u = db.users.find((x) => x.id === r.inviteeId);
          return { id: r.id, name: u ? u.name : '', funId: u ? u.funId : '',
            avatarUrl: u ? (u.avatarUrl || '') : '', coin: r.coin || 0,
            totalEarned: r.totalEarned || 0,
            totalPending: r.totalPending || 0,
            milestones: r.milestones,
            status: r.status, createdAt: r.createdAt };
        });
      return send(res, 200, { ok: true, ...inviteStats(me), items });
    }
    // Naya user pehli baar code lagaye (app deep link se bhejta hai).
    if (pathName === '/api/invite/claim' && method === 'POST') {
      if (!needAuth()) return;
      if (rateLimited(`invite:${me.id}`, 10, 3600000)) {
        return err(res, 429, 'Too many tries. Please wait.');
      }
      const rec = claimInvite(me, body.code || body.inviteCode);
      if (!rec) touchInviteeActivity(me);
      return send(res, 200, { ok: true, claimed: !!rec,
        status: rec ? rec.status : '',
        milestones: rec ? rec.milestones : [],
        schedule: inviteSchedule() });
    }
    if (pathName === '/api/me' && method === 'GET') {
      if (!needAuth()) return;
      // App active: invite Day3/Day5 due ho to inviter ko turant.
      touchInviteeActivity(me);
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
      // Admin ne Fun ID badli ho to phone ke purane snapshot se
      // purani ID wapas nahi aayegi (previousFunIds wala guard).
      if (snap.funId && snap.funId !== me.funId &&
          !previousFunIdsOf(me).some(
            (x) => String(x).toUpperCase() ===
              String(snap.funId).toUpperCase()) &&
          !funIdOwner(snap.funId, me.id)) {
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
      if (snap.level) { me.level = snap.level;
        me.levelUnlocked = Math.max(me.levelUnlocked || 0, snap.level); }
      if (snap.lifetimeGiftCoinSent) me.lifetimeGiftCoinSent =
        Math.max(me.lifetimeGiftCoinSent || 0, snap.lifetimeGiftCoinSent);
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
        conversion: { gems: GEMS_STEP, coins: GEMS_STEP * 6 / 10 },
        gemsClaimStep: gemsClaimStepOf(me),
        luckyGiftEnabled: !!(db.luckyGift && db.luckyGift.enabled &&
          luckyConfigValid(db.luckyGift)),
        snapshot: accountSnapshot(me),
      });
    }
    // Gems -> Coins (user 2026-12-25): 1000K Gems = 600K Coins,
    // ek ke baad ek claim — jo ho gaya dobara nahi milega.
    if (pathName === '/api/me/wallet/convert-gems' && method === 'POST') {
      if (!needAuth()) return;
      if (rateLimited(`convert:${me.id}`, 20, 60000)) {
        return err(res, 429, 'Too many conversions. Please wait a little.');
      }
      const convIdem = idemGet(req, `convert:${me.id}`);
      if (convIdem) return send(res, convIdem.status, convIdem.json);
      const gems = parseInt(body.gems, 10) || 0;
      const step = gemsClaimStepOf(me);
      const nextTarget = (step + 1) * GEMS_STEP;
      if (gems !== nextTarget) {
        return err(res, 400,
          `Next claim is ${nextTarget.toLocaleString('en-IN')} Gems. ` +
          'Claimed milestones cannot be claimed again.');
      }
      if ((me.gems || 0) < gems) {
        return err(res, 400, 'Not enough Gems. Nothing was converted.');
      }
      const coins = gems * 6 / 10;
      me.gemsClaimStep = step + 1;
      changeGems(me, -gems, 'GEMS_CONVERSION', 'Gems to Coins', '',
        { gemsAmount: gems });
      changeCoin(me, coins, 'GEMS_CONVERSION', 'Gems to Coins', '', '',
        { gemsAmount: gems });
      if (gems >= 50000000) {
        securityAlert('large_gems_conversion', me.id, `${gems} gems`);
      }
      const out = { ok: true, gemsConverted: gems, coinsAdded: coins,
        gemsClaimStep: me.gemsClaimStep, balance: balance(me) };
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
// Ludo free inaam (owner faisla): 1st 5,000 / 2nd 2,000 Coin.
    // Ludo abhi same-device local game hai, isliye result client
    // bhejta hai aur server usi par bharosa karta hai — isiliye
    // sakht limit: ek match ek user ek baar, ek match me ek hi
    // 1st aur ek hi 2nd (sab users me), din me zyada se zyada
    // 10 match aur 30,000 Coin, ghante me 20 try.
    if (pathName === '/api/ludo/reward' && method === 'POST') {
      if (!needAuth()) return;
      const matchId = String(body.matchId || '').trim();
      const place = Number(body.place);
      if (!/^[A-Za-z0-9_-]{8,80}$/.test(matchId)) {
        return err(res, 400, 'Match ID sahi nahi hai.');
      }
      if (place !== 1 && place !== 2) {
        return err(res, 400, 'Place sirf 1 ya 2 hoga.');
      }
      if (rateLimited(`ludo:${me.id}`, 20, 3600000)) {
        return err(res, 429, 'Bahut zyada try. Thoda ruko.');
      }
      db.ludoRewards = db.ludoRewards || [];
      const mine = db.ludoRewards.find((r) =>
        r.userId === me.id && r.matchId === matchId);
      if (mine) {
        return send(res, 200, { ok: true, alreadyClaimed: true,
          matchId, place: mine.place, coin: mine.coin,
          balance: balance(me) });
      }
      const samePlace = db.ludoRewards.find((r) =>
        r.matchId === matchId && r.place === place);
      if (samePlace) {
        return err(res, 409,
          'Is match ki ye place pehle hi claim ho chuki hai.');
      }
      const today = dubaiDate();
      const todayMine = db.ludoRewards.filter((r) =>
        r.userId === me.id && r.date === today);
      const coin = place === 1 ? 5000 : 2000;
      if (todayMine.length >= 10 ||
          todayMine.reduce((a, r) => a + r.coin, 0) + coin > 30000) {
        return err(res, 429,
          'Aaj ka Ludo inaam limit poora ho gaya. Kal fir khelo.');
      }
      const rec = { id: uid(), userId: me.id, matchId, place, coin,
        date: today, createdAt: now() };
      db.ludoRewards.push(rec);
      changeCoin(me, coin, 'LUDO_REWARD',
        `Ludo free reward place ${place}`, '', matchId);
      saveDb();
      return send(res, 200, { ok: true, alreadyClaimed: false,
        matchId, place, coin, balance: balance(me) });
    }
    // Coin Chest: status (asli progress) + claim (sirf
    // server-verified complete par, din/task/step ek baar).
    if (pathName === '/api/coin-chest' && method === 'GET') {
      if (!needAuth()) return;
      return send(res, 200, coinChestStatus(me));
    }
    if (pathName === '/api/coin-chest/claim' && method === 'POST') {
      if (!needAuth()) return;
      const chestId = String(body.chestId || '').trim();
      if (!/^[a-z0-9_]{3,60}$/.test(chestId)) {
        return err(res, 400, 'Chest ID sahi nahi hai.');
      }
      if (rateLimited(`chest:${me.id}`, 30, 3600000)) {
        return err(res, 429, 'Bahut zyada try. Thoda ruko.');
      }
      const status = coinChestStatus(me);
      const units = [...status.chests,
        ...status.tasks.flatMap((t) => t.steps.map((st) =>
          ({ ...st, verified: t.verified, progress: t.progress })))];
      const unit = units.find((u) => u.chestId === chestId);
      if (!unit) return err(res, 404, 'Ye chest nahi mila.');
      if (!unit.verified) {
        return err(res, 400,
          'Ye chest abhi server se connected nahi hai, claim band hai.');
      }
      if (unit.claimed) {
        const prev = (db.coinChestClaims || []).find((c) =>
          c.userId === me.id && c.chestId === chestId &&
          c.date === status.date);
        return send(res, 200, { ok: true, alreadyClaimed: true,
          chestId, coin: prev ? prev.coin : unit.coin,
          balance: balance(me) });
      }
      if (!unit.complete) {
        return err(res, 400,
          `Task poora nahi hai. Progress ${unit.progress}/${unit.target}.`);
      }
      db.coinChestClaims = db.coinChestClaims || [];
      db.coinChestClaims.push({ id: uid(), userId: me.id, chestId,
        coin: unit.coin, date: status.date, createdAt: now() });
      changeCoin(me, unit.coin, 'COIN_CHEST',
        `Coin Chest ${chestId}`, '', `${chestId}:${status.date}`);
      saveDb();
      return send(res, 200, { ok: true, alreadyClaimed: false,
        chestId, coin: unit.coin, balance: balance(me) });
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
      const kindRaw = url.searchParams.get('kind') ||
        (pathName.endsWith('frames') ? 'frame' : '');
      const kind = kindRaw === 'entry_effect' ? 'entry' : kindRaw;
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
      // App Store ENTRY EFFECTS tab kind='entry' mangta hai;
      // 'entry_effect' naam se mange to bhi wahi list milegi.
      const kindRaw = url.searchParams.get('kind') || '';
      const kind = kindRaw === 'entry_effect' ? 'entry' : kindRaw;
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
      // Lucky catalog wala gift sirf Lucky system se jayega.
      // Probability set/enabled na ho to coin katauti bilkul
      // nahi — normal gift bana kar bhi nahi bhej sakte.
      const isLuckyGift = String(gift.category || '').startsWith('lucky_');
      const lucky = body.lucky === true || isLuckyGift;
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
      const treasureOpened = [];
      let battleGift = false;
      let battleReceivedCoin = 0;
      let giftBattleId = '';
      if (room) {
        room.treasure.filledCoin += total;
        while (room.treasure.filledCoin >= room.treasure.fillCost) {
          room.treasure.filledCoin -= room.treasure.fillCost;
          const openedBurst = {
            burstId: uid(), boxNo: room.treasure.currentBox,
            roomId: room.id, claimedBy: [], claims: [],
            openedAt: now(),
            rewardItems: room.treasure.nextRewardItems,
          };
          room.treasure.nextRewardItems = treasureMakeRewardSet();
          room.treasure.bursts.push(openedBurst);
          treasureOpened.push({
            burstId: openedBurst.burstId, boxNo: openedBurst.boxNo,
          });
          // Purane burst list bina seema badhti thi (DB slow):
          // aakhri 50 hi rakho, naya claim hamesha inhi me hota hai.
          if (room.treasure.bursts.length > 50) {
            room.treasure.bursts = room.treasure.bursts.slice(-50);
          }
          room.treasure.currentBox =
            (room.treasure.currentBox % 10) + 1;
          room.treasure.fillCost =
            treasureTarget(room.treasure.currentBox);
        }
        if (room.battle && room.battle.status === 'active' &&
            Date.parse(room.battle.endsAt) >= Date.now()) {
          battleGift = true;
          const b = room.battle;
          const seat = room.seats.find((s) => s.userId === receiver.id);
          // Gift kis taraf count hoga — wahi taraf gifter bhi judega.
          let side = null;
          if (b.mode === 'other_room') {
            if (room.id === b.roomAId) side = 'A';
            else if (room.id === b.roomBId) side = 'B';
            if (side === 'A') b.scoreA += total;
            else if (side === 'B') b.scoreB += total;
            // Dono room ek hi battle object dekhte hain.
            for (const r of db.rooms) {
              if (r.id === b.roomAId || r.id === b.roomBId) r.battle = b;
            }
          } else if (b.mode === 'every_user') {
            // Coin battle me count hoga chahe gift kisi ko bhi jaye —
            // Host ko bheja gift gayab nahi hoga.
            if (seat) {
              side = 'A';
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
              side = 'A';
            } else {
              const guestNo = seat.seatNo - 2;
              if (guestNo <= size) side = 'A';
              else if (guestNo <= size * 2) side = 'B';
            }
            if (side === 'A') b.scoreA += total;
            else if (side === 'B') b.scoreB += total;
          } else {
            // Bina seat wale user ko gift bhi host side count.
            side = 'A';
            b.scoreA += total;
          }
          addBattleGifter(b, side, me, total, room);
          // Jis ID ko gift mila, usi ID ka kul coin badha —
          // mode/side jo bhi ho, Host/Co-Host samet sab par.
          battleReceivedCoin =
            addBattleReceived(b, receiver, total, room);
          giftBattleId = b.id;
        }
      }
      me.lifetimeGiftCoinSent =
        Math.max(me.lifetimeGiftCoinSent || 0, sentGiftCoin(me)) + total;
      const lvlAfter = refreshLevel(me);
      db.giftLog.push({
        id: uid(), senderId: me.id, receiverId: receiver.id,
        giftId: gift.id, giftName: gift.name, qty, coinValue: total,
        roomId: body.roomId || '', battleGift, createdAt: now(),
      });
      const giftOut = { ok: true, balance: balance(me),
        battleGift, battleId: giftBattleId, battleReceivedCoin,
        selfGift, lucky, luckyResult, returnedCoins, gemsCredit,
        receiverGems: receiver.gems || 0,
        level: lvlAfter.level, levelIcon: lvlAfter.icon,
        levelCoinSent: lvlAfter.total, levelNextNeed: lvlAfter.nextNeed,
        treasureOpened };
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
        // Dusri application/site ka link chatroom me kaam nahi
        // karega — sirf Fun Chat ke apne link (invite/room) chalenge.
        if (!/^\[(sticker|emoji|audio-emoji|gift-fly|hindi-sticker):/.test(text) &&
            hasForeignLink(text)) {
          return err(res, 403,
            'Only Fun Chat links work in the chatroom.');
        }
        const msg = { id: uid(), userId: me.id, body: text, createdAt: now() };
        // Equip wala chat bubble comment ke sath jayega taaki
        // dusre user ko bhi wahi bubble + comment dikhe.
        // Sticker ka background bhi wahi bubble hoga (user
        // 2026-12-25); sirf audio-emoji/gift token par nahi.
        const isToken = /^\[(audio-emoji|gift-fly):/.test(text);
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
        return send(res, 200, treasureInfo(req, room, me.id));
      }
      // Speed (user: app slow): seat + comment + battle + treasure
      // ek hi call me — pehle har second 2-3 alag call jati thi.
      if (sub === '/live' && method === 'GET') {
        if (!(room.bans || []).includes(me.id)) {
          room.members[me.id] = now();
        }
        if (cleanupRoom(room)) saveDb();
        return send(res, 200, {
          seats: room.seats,
          chat: room.chat.slice(-80).map((m) => {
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
          }),
          battle: battleForRoom(room),
          treasure: treasureInfo(req, room, me.id),
        });
      }
      if (sub === '/broad-level' && method === 'GET') {
        return send(res, 200, broadLevelInfo(req, room));
      }
      if (sub === '/daily-task' && method === 'GET') {
        return send(res, 200, dailyTaskInfo(room));
      }
      if (sub === '/daily-task/claim' && method === 'POST') {
        if (room.hostId !== me.id) {
          return err(res, 403,
            'Only the Host can claim the Daily Broad Task reward.');
        }
        const info = dailyTaskInfo(room);
        if (info.claimed) {
          return err(res, 400, 'Already claimed today.');
        }
        if (!info.complete) {
          return err(res, 400,
            'Daily Broad Task is not complete yet. No coins were added.');
        }
        room.dailyTaskClaimDate = info.date;
        changeCoin(me, info.rewardCoins, 'reward', 'Daily Broad Task');
        // Host ko paid wallpaper free: store ka sabse sasta paid
        // wallpaper jo abhi uske paas nahi hai, inventory me.
        me.inventory = me.inventory || [];
        const wp = (db.content || [])
          .filter((c) => c.kind === 'wallpaper' &&
            c.status === 'published' && (c.price_coin || 0) > 0 &&
            !me.inventory.some((i) => i.itemId === c.id))
          .sort((a, b) => (a.price_coin || 0) - (b.price_coin || 0))[0];
        if (wp) {
          me.inventory.push({ itemId: wp.id, kind: wp.kind, at: now() });
        }
        saveDb();
        return send(res, 200, {
          ok: true, coin: info.rewardCoins, balance: balance(me),
          wallpaper: wp ? {
            id: wp.id, name: wp.name, priceCoin: wp.price_coin || 0,
            assetUrl: contentAssetUrl(req, wp),
          } : null,
          task: dailyTaskInfo(room),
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
          scoreA: 0, scoreB: 0, userScores: {}, giftersA: {}, giftersB: {},
          receivedByUser: {},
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
          // Ye sab chiz sirf 10 user ko milegi (user 2026-12-25):
          // 11ve user ko claim nahi milega.
          if (burst.claimedBy.length >= TREASURE_MAX_CLAIMERS) {
            return err(res, 409,
              'Treasure reward already given to 10 users.');
          }
          burst.claimedBy.push(me.id);
          // Coin jitne box me ho wo: Box 1 = 10,000 ... Box 10 =
          // 100,000, har claim karne wale 10 user ko pura.
          const rewardCoin = treasureTarget(burst.boxNo);
          changeCoin(me, rewardCoin, 'reward', 'Treasure box');
          // Alag style ke random 2 Frame + 3 Chat Bubble free —
          // wahi set jo Free Rewards me photo ke sath dikha tha,
          // sab 10 user ko wahi milega.
          me.inventory = me.inventory || [];
          if (!treasureRewardSetValid(burst.rewardItems)) {
            burst.rewardItems = treasureMakeRewardSet();
          }
          const rewardItems = burst.rewardItems.map((id) =>
            db.content.find((c) => c.id === id)).filter(Boolean);
          for (const item of rewardItems) {
            if (!me.inventory.some((i) => i.itemId === item.id)) {
              me.inventory.push({
                itemId: item.id, kind: item.kind, at: now(),
              });
            }
          }
          const itemRows = treasureRewardRows(req, burst.rewardItems);
          // Kis kis ko kya mila — sab ko popup me dikhega.
          burst.claims = burst.claims || [];
          burst.claims.push({
            userId: me.id, name: me.name, avatarUrl: me.avatarUrl || '',
            coin: rewardCoin,
            itemName: itemRows.map((i) => i.name).join(' + '),
            itemKind: 'treasure_reward',
            items: itemRows,
            at: now(),
          });
          saveDb();
          return send(res, 200, {
            ok: true, coin: rewardCoin, balance: balance(me),
            rewardItems: itemRows,
            rewardItemId: itemRows.length ? itemRows[0].itemId : '',
            rewardItemKind: itemRows.length ? itemRows[0].kind : '',
            rewardItemName: itemRows.map((i) => i.name).join(' + '),
            claimsLeft: Math.max(0,
              TREASURE_MAX_CLAIMERS - burst.claimedBy.length),
            burst: burstInfo(req, burst),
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
          (u.name.toLowerCase().includes(q) ||
           String(u.funId || '').toLowerCase() === q ||
           previousFunIdsOf(u).some(
             (x) => String(x).toLowerCase() === q)))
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
    // CP / Best Friend exchange: request bhejo, dusra accept kare
    // tab relation + exchange date (Asia/Dubai) save hogi.
    const relReqMatch = pathName.match(
      /^\/api\/users\/([^/]+)\/relation-request$/);
    if (relReqMatch && method === 'POST') {
      if (!needAuth()) return;
      const target = userById(relReqMatch[1]);
      const kind = String(body.kind || '');
      if (!target) return err(res, 404, 'User not found.');
      if (!RELATION_KINDS.includes(kind)) {
        return err(res, 400, 'Wrong relation type.');
      }
      if (target.id === me.id) {
        return err(res, 400, 'You cannot send this request to yourself.');
      }
      if (isBlockedEither(me, target)) {
        return err(res, 403, 'You cannot send this request to this user.');
      }
      if (relationOf(me, kind)) {
        return err(res, 400, kind === 'cp'
          ? 'You already have a CP.' : 'You already have a Best Friend.');
      }
      if (relationOf(target, kind)) {
        return err(res, 400, kind === 'cp'
          ? 'This user already has a CP.'
          : 'This user already has a Best Friend.');
      }
      if ((me.coin || 0) < RELATION_ACCEPT_COIN) {
        return err(res, 400,
          'Not enough coins. You need 50,000 coins to send this request.');
      }
      db.relationRequests = db.relationRequests || [];
      let req = db.relationRequests.find((r) => r.kind === kind &&
        r.fromId === me.id && r.toId === target.id);
      if (!req) {
        if (db.relationRequests.some((r) => r.kind === kind &&
            r.fromId === target.id && r.toId === me.id)) {
          return err(res, 400,
            'This user already sent you this request. Please accept it from your profile.');
        }
        req = { id: uid(), kind, fromId: me.id, toId: target.id,
          createdAt: now() };
        db.relationRequests.push(req);
        saveDb();
      }
      return send(res, 200, { ok: true, status: 'pending', request: req,
        acceptCoin: RELATION_ACCEPT_COIN, rejectCoin: RELATION_REJECT_COIN });
    }
    if (pathName === '/api/me/relation-requests' && method === 'GET') {
      if (!needAuth()) return;
      return send(res, 200, {
        items: (db.relationRequests || [])
          .filter((r) => r.toId === me.id)
          .map((r) => ({ id: r.id, kind: r.kind, createdAt: r.createdAt,
            user: pubUser(userById(r.fromId), false, me) }))
          .filter((x) => x.user),
        sent: (db.relationRequests || [])
          .filter((r) => r.fromId === me.id)
          .map((r) => ({ id: r.id, kind: r.kind, createdAt: r.createdAt,
            user: pubUser(userById(r.toId), false, me) }))
          .filter((x) => x.user),
      });
    }
    const relAnsMatch = pathName.match(
      /^\/api\/me\/relation-requests\/([^/]+)\/(cp|best_friend)\/(accept|reject)$/);
    if (relAnsMatch && method === 'POST') {
      if (!needAuth()) return;
      const from = userById(relAnsMatch[1]);
      const kind = relAnsMatch[2];
      const req = (db.relationRequests || []).find((r) =>
        r.kind === kind && r.fromId === relAnsMatch[1] && r.toId === me.id);
      if (!from || !req) return err(res, 404, 'Request not found.');
      if (relAnsMatch[3] === 'reject') {
        db.relationRequests = db.relationRequests.filter((r) => r !== req);
        changeCoin(from, -RELATION_REJECT_COIN,
          kind === 'cp' ? 'CP_REJECT' : 'BEST_FRIEND_REJECT',
          kind === 'cp' ? 'Couple' : 'Best Friend', '', me.id,
          { senderId: from.id, receiverId: me.id, kind,
            coinsDeducted: RELATION_REJECT_COIN });
        auditLog(me.id, `relation_${kind}_reject`, from.id, null,
          String(RELATION_REJECT_COIN));
        saveDb();
        return send(res, 200, { ok: true, status: 'rejected',
          chargedCoin: RELATION_REJECT_COIN });
      }
      if (isBlockedEither(me, from) || relationOf(me, kind) ||
          relationOf(from, kind)) {
        return err(res, 400, 'This exchange cannot be completed now.');
      }
      if ((from.coin || 0) < RELATION_ACCEPT_COIN) {
        return err(res, 400,
          'The sender does not have 50,000 coins right now.');
      }
      db.relationRequests = db.relationRequests.filter((r) => r !== req);
      changeCoin(from, -RELATION_ACCEPT_COIN,
        kind === 'cp' ? 'CP_ACCEPT' : 'BEST_FRIEND_ACCEPT',
        kind === 'cp' ? 'Couple' : 'Best Friend', '', me.id,
        { senderId: from.id, receiverId: me.id, kind,
          coinsDeducted: RELATION_ACCEPT_COIN });
      const rel = { id: uid(), kind, userA: from.id, userB: me.id,
        date: relationDateDubai(), createdAt: now(),
        expiresAt: new Date(Date.now() +
          RELATION_DAYS * 24 * 60 * 60 * 1000).toISOString() };
      db.relations = db.relations || [];
      db.relations.push(rel);
      // Is kind ki bachi hui saari pending request dono taraf se khatam.
      db.relationRequests = db.relationRequests.filter((r) =>
        !(r.kind === kind &&
          [r.fromId, r.toId].some((id) => id === me.id || id === from.id)));
      auditLog(me.id, `relation_${kind}_accept`, from.id, null, rel.date);
      saveDb();
      return send(res, 200, { ok: true, status: 'accepted',
        chargedCoin: RELATION_ACCEPT_COIN,
        relation: relationOf(me, kind), user: pubUser(me, true, me) });
    }
    const relRemoveMatch = pathName.match(
      /^\/api\/me\/relation\/(cp|best_friend)\/remove$/);
    if (relRemoveMatch && method === 'POST') {
      if (!needAuth()) return;
      const kind = relRemoveMatch[1];
      const before = relationOf(me, kind);
      db.relations = (db.relations || []).filter((r) =>
        !(r.kind === kind && (r.userA === me.id || r.userB === me.id)));
      auditLog(me.id, `relation_${kind}_remove`,
        before ? before.partnerId : '', null, null);
      saveDb();
      return send(res, 200, { ok: true, user: pubUser(me, true, me) });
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
    // Agency list + Join request: asli agency ID server se,
    // Join dabane par request server par save hoti hai, Admin
    // approve kare tabhi member banta hai — nakli join nahi.
    if (pathName === '/api/agencies' && method === 'GET') {
      if (!needAuth()) return;
      const items = db.users.filter((u) => u.isAgency).map((u) => {
        const req = (db.agencyJoinRequests || []).find(
          (r) => r.userId === me.id && r.agencyId === u.id &&
            r.status === 'pending');
        return {
          id: u.id, funId: u.funId,
          name: u.agencyName || u.name, ownerName: u.name,
          avatarUrl: u.avatarUrl || '',
          memberCount: db.users.filter((x) => x.agencyId === u.id).length,
          joined: me.agencyId === u.id,
          requested: !!req,
        };
      });
      return send(res, 200, { items, myAgencyId: me.agencyId || '' });
    }
    const agencyJoin = pathName.match(
      /^\/api\/agencies\/([^/]+)\/join-request$/);
    if (agencyJoin && method === 'POST') {
      if (!needAuth()) return;
      const agency = db.users.find(
        (u) => u.id === decodeURIComponent(agencyJoin[1]) && u.isAgency);
      if (!agency) return err(res, 404, 'Agency not found.');
      if (agency.id === me.id) {
        return err(res, 400, 'This is your own agency.');
      }
      if (me.agencyId === agency.id) {
        return send(res, 200, { ok: true, status: 'joined' });
      }
      if (me.agencyId) {
        return err(res, 400,
          'You are already in an agency. Leave it first from Admin.');
      }
      let req = (db.agencyJoinRequests || []).find(
        (r) => r.userId === me.id && r.agencyId === agency.id &&
          r.status === 'pending');
      if (!req) {
        req = {
          id: uid(), userId: me.id, userFunId: me.funId,
          userName: me.name, userAvatarUrl: me.avatarUrl || '',
          agencyId: agency.id, agencyFunId: agency.funId,
          agencyName: agency.agencyName || agency.name,
          status: 'pending', createdAt: now(), decidedAt: '',
        };
        db.agencyJoinRequests.push(req);
        auditLog(me.id, 'agency_join_request', agency.id, req.id, null);
        saveDb();
      }
      return send(res, 200, { ok: true, status: 'pending', request: req,
        acceptCoin: RELATION_ACCEPT_COIN, rejectCoin: RELATION_REJECT_COIN });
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
        const photoCheck = validateReportPhoto(
          body.photo ?? body.photoDataUrl ?? body.evidencePhoto);
        if (photoCheck.error) return err(res, 400, photoCheck.error);
        db.reports = db.reports || [];
        const report = {
          id: uid(), reporterId: me.id, targetId: target.id,
          category,
          reason: String(body.reason || category).slice(0, 300),
          evidence: String(body.evidence || '').slice(0, 500),
          photo: photoCheck.photo,
          hasPhoto: !!photoCheck.photo,
          resolved: false, createdAt: now(),
        };
        db.reports.push(report);
        auditLog(me.id, 'user_report', target.id, null, category);
        saveDb();
        // Photo jawab me wapas nahi bhejte — sirf Admin dekhega.
        return send(res, 200, { ok: true, id: report.id,
          hasPhoto: report.hasPhoto });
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
              level: host ? levelOf(host).level : 0,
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
          const fwSettled = (db.foodWheelBets || []).filter((b) => b.settled);
          const fwMySettled = fwSettled.filter((b) => b.userId === me.id &&
            (phase === 'result' || b.round < slot));
          const fwMyRound = myPast ? myPast.round : -1;
          return send(res, 200, {
            roundId: `food_wheel-${slot}`, round: slot, phase,
            serverNow: Date.now(),
            betEndsAt: new Date(slot * FW_CYCLE + FW_BET_MS).toISOString(),
            endsAt: new Date((slot + 1) * FW_CYCLE).toISOString(),
            minBet: (cfg && cfg.minBet) || 100,
            maxBet: (cfg && cfg.maxBet) || 1000000,
            balance: balance(me),
            jackpotPool: jackpotPoolAmount('food_wheel'),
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
            records: gameRecords(fwSettled, FW_CYCLE, slot, phase, fwOutcome),
            biggestWinners: roundWinners(fwSettled, fwMyRound),
            biggestRound: fwMyRound,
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
            jackpotPool: jackpotPoolAmount('food_wheel'),
            balance: balance(me) });
        }
        return err(res, 404, 'Not found.');
      }
      // Greedy Pro: asli round wala game. Coin server katega,
      // result server dega, jeet wallet me server dalega.
      // Jackpot Pool is game ka alag pool hai — round settle par
      // bache ka 5% judta hai (legal+ON par), bet par kuch nahi.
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
          // Spinning round ke winner pehle nahi — sirf result
          // phase ya pichhle round ke winner DP ke sath aayenge.
          const winnerRound = phase === 'result'
            ? (myLastRound >= 0 ? myLastRound : slot)
            : (myLastRound >= 0 && myLastRound < slot
              ? myLastRound : slot - 1);
          const biggestWinners = roundWinners(settled, winnerRound);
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
          const records = gameRecords(settled, GP_CYCLE, slot, phase, gpOutcome);
          const lastSlot = phase === 'result' ? slot : slot - 1;
          return send(res, 200, {
            roundId: `greedy_pro-${slot}`, round: slot, phase,
            serverNow: Date.now(),
            betEndsAt: new Date(slot * GP_CYCLE + GP_BET_MS).toISOString(),
            endsAt: new Date((slot + 1) * GP_CYCLE).toISOString(),
            minBet: (cfg && cfg.minBet) || 100,
            maxBet: (cfg && cfg.maxBet) || 1000000,
            balance: balance(me),
            jackpotPool: jackpotPoolAmount('greedy_pro'),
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
            history: Array.from({ length: 10 }, (_, i) => {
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
            biggestRound: winnerRound,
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
            jackpotPool: jackpotPoolAmount('greedy_pro'),
            balance: balance(me) });
        }
        return err(res, 404, 'Not found.');
      }

      // Greedy Lion: asli round wala game (HTML convert). Coin
      // server katega, result server dega, jeet wallet me server
      // dalega. Jackpot Pool is game ka alag pool hai.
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
          // Spinning round ke winner pehle nahi — sirf result
          // phase ya pichhle round ke winner DP ke sath aayenge.
          const winnerRound = phase === 'result'
            ? (myLastRound >= 0 ? myLastRound : slot)
            : (myLastRound >= 0 && myLastRound < slot
              ? myLastRound : slot - 1);
          const biggestWinners = roundWinners(settled, winnerRound);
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
          const records = gameRecords(settled, GL_CYCLE, slot, phase, glOutcome);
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
            jackpotPool: jackpotPoolAmount('greedy_lion'),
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
            biggestRound: winnerRound,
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
            jackpotPool: jackpotPoolAmount('greedy_lion'),
            balance: balance(me) });
        }
        return err(res, 404, 'Not found.');
      }

      // Bounty Racing: asli round wala game (HTML convert). Coin
      // server katega, result server dega, jeet wallet me server
      // dalega. Jackpot Pool is game ka alag pool hai.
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
          // Spinning round ke winner pehle nahi — sirf result
          // phase ya pichhle round ke winner DP ke sath aayenge.
          const winnerRound = phase === 'result'
            ? (myLastRound >= 0 ? myLastRound : slot)
            : (myLastRound >= 0 && myLastRound < slot
              ? myLastRound : slot - 1);
          const biggestWinners = roundWinners(settled, winnerRound);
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
          const records = gameRecords(settled, BR_CYCLE, slot, phase, brOutcome);
          const lastSlot = phase === 'betting' ? slot - 1 : slot;
          return send(res, 200, {
            roundId: `bounty_racing-${slot}`, round: slot, phase,
            serverNow: Date.now(),
            betEndsAt: new Date(slot * BR_CYCLE + BR_BET_MS).toISOString(),
            endsAt: new Date((slot + 1) * BR_CYCLE).toISOString(),
            minBet: (cfg && cfg.minBet) || 100,
            maxBet: (cfg && cfg.maxBet) || 1000000,
            balance: balance(me),
            jackpotPool: jackpotPoolAmount('bounty_racing'),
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
            biggestWinners,
            biggestRound: winnerRound,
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
            jackpotPool: jackpotPoolAmount('bounty_racing'),
            balance: balance(me) });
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


    // ---------- Jackpot (user) ----------
    // Default BAND hai: legal approval + Admin ON dono bina pool
    // me kuch nahi katega aur draw nahi hoga. Popup ke liye
    // winner ka pending notice yahi milega, ack par band hoga.
    if (pathName === '/api/jackpot' && method === 'GET') {
      if (!needAuth()) return;
      const jpGame = url.searchParams.get('game') || '';
      if (jpGame && !JACKPOT_POOL_KEYS.includes(jpGame)) {
        return err(res, 400,
          `Galat game: ${jpGame}. Game ${JACKPOT_POOL_KEYS.join('/')} rakho.`);
      }
      settleFoodWheel(); settleGreedyPro();
      settleGreedyLion(); settleBountyRacing();
      jackpotMaybeDraw();
      const j = ensureJackpot();
      let myPendingPopup = null;
      for (let i = j.history.length - 1; i >= 0; i -= 1) {
        const h = j.history[i];
        if (jpGame && (h.game || 'legacy') !== jpGame) continue;
        const w = (h.winners || []).find((x) =>
          x.userId === me.id && x.share > 0 && !x.popupAckedAt);
        if (w) {
          myPendingPopup = {
            id: h.id, game: h.game || 'legacy',
            drawnAt: h.drawnAt, share: w.share,
            prize: w.share, bet: w.bet, multiplier: w.multiplier,
            winningAmount: w.winningAmount,
            totalBet: h.totalBet || 0,
            totalPayout: h.totalPayout || 0,
            remaining: h.remaining || 0, poolAdd: h.poolAdd || 0,
          };
          break;
        }
      }
      return send(res, 200, {
        ok: true, ...jackpotStatus(jpGame || undefined),
        history: j.history
          .filter((h) => !jpGame || (h.game || 'legacy') === jpGame)
          .slice(-20).reverse().map(pubJackpotHistory),
        myPendingPopup, balance: balance(me),
      });
    }
    if ((pathName === '/api/jackpot/ack' ||
        pathName === '/api/jackpot/popup-ack') && method === 'POST') {
      if (!needAuth()) return;
      const j = ensureJackpot();
      const wantId = String(body.id || body.drawId || '');
      let acked = false;
      for (let i = j.history.length - 1; i >= 0; i -= 1) {
        const h = j.history[i];
        if (wantId && h.id !== wantId) continue;
        const w = (h.winners || []).find((x) =>
          x.userId === me.id && x.share > 0 && !x.popupAckedAt);
        if (w) { w.popupAckedAt = now(); acked = true; break; }
        if (wantId) break;
      }
      if (acked) saveDb();
      return send(res, 200, { ok: true, acked,
        myPendingPopup: null, balance: balance(me) });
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
          previousFunIds: previousFunIdsOf(u),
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
      // Badge logo lagana/hatana: Admin ID search karke badge chune.
      // Invite inaam schedule ON (owner faisla): Day1 20,000 /
      // Day3 30,000 / Day5 50,000. Purana single-coin setting
      // schedule ko nahi badlega — POST aaye to bhi schedule
      // waisa hi rahega, sirf Day1 pending sweep chalega.
      if (pathName === '/api/admin/invite-reward' && method === 'GET') {
        payInviteDay1s();
        const recs = db.inviteRecords || [];
        for (const r of recs) migrateInviteRecord(r);
        return send(res, 200, { ok: true,
          inviteReward: { enabled: true, coin: 100000,
            schedule: inviteSchedule() },
          schedule: inviteSchedule(),
          totalInvites: recs.length,
          pending: recs.filter((r) => (r.totalPending || 0) > 0).length,
          pendingCoin: recs.reduce((a, r) => a + (r.totalPending || 0), 0),
          paidCoin: recs.reduce((a, r) => a + (r.totalEarned || 0), 0) });
      }
      if (pathName === '/api/admin/invite-reward' && method === 'POST') {
        if (adminRole !== 'super_admin') {
          return err(res, 403, 'Only Super Admin can set invite reward.');
        }
        // Legacy single-coin rakam record me rahegi, schedule par
        // asar nahi — Day1/3/5 rakam owner ke faisle se fixed hai.
        const legacyCoin = Math.floor(Number(body.coin) || 0);
        if (legacyCoin >= 0 && legacyCoin <= 10000000) {
          db.inviteRewardLegacy = { enabled: !!body.enabled,
            coin: legacyCoin };
        }
        db.inviteReward = { enabled: true, coin: 100000,
          schedule: inviteSchedule() };
        const paid = payInviteDay1s();
        auditLog(adminId, 'invite_reward_set', '', null,
          { schedule: inviteSchedule(), paid });
        saveDb();
        return send(res, 200, { ok: true,
          inviteReward: db.inviteReward, schedule: inviteSchedule(),
          paid,
          note: 'Invite schedule fixed hai: Day1 20000, Day3 30000, Day5 50000.' });
      }
      if (pathName === '/api/admin/badge-logo' && method === 'POST') {
        const target = userById(body.userId || '') ||
          findUserRef(body.query || body.funId || '');
        if (!target) return err(res, 404, 'User not found.');
        const badge = String(body.badgeLogo || '').trim();
        if (badge && !BADGE_LOGOS[badge]) {
          return err(res, 400, 'Badge sahi chuno.');
        }
        const before = badgeLogoOf(target);
        target.badgeLogo = badge;
        auditLog(adminId, 'badge-logo', target.id, before, badge);
        saveDb();
        return send(res, 200, { ok: true, user: pubUser(target),
          badgeLogo: badge, badgeLogoName: BADGE_LOGOS[badge] || '' });
      }
      if (pathName === '/api/admin/badge-logos' && method === 'GET') {
        return send(res, 200, { badges: Object.entries(BADGE_LOGOS)
          .map(([id, name]) => ({ id, name,
            icon: `badge_logos/${id}.png` })) });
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
      // Fun ID change sirf Super Admin (user 2026-12-25, point 25):
      // nayi ID FC se shuru, unique (kisi ki purani ID bhi nahi),
      // reason zaroori, audit record pakka. Andar ki asli ID
      // (uuid) nahi badalti, isliye room/relation/invite/ledger
      // ke asli jod waise hi rehte hain; jaha Fun ID ki copy
      // rakhi hai (wallet ledger, agency transfer/request, invite
      // code) waha nayi ID likh jati hai. Purani ID alias bankar
      // rehti hai — purana invite link/search usi user par jayega.
      if (pathName === '/api/admin/fun-id-change' && method === 'POST') {
        if (adminRole !== 'super_admin') {
          return err(res, 403, 'Only Super Admin can change a Fun ID.');
        }
        const target = userById(body.userId || '') ||
          findUserRef(body.userId || body.funId || body.query ||
            body.currentFunId || '');
        if (!target) return err(res, 404, 'User not found.');
        const newFunId = String(body.newFunId || body.newId || '')
          .trim().toUpperCase();
        const reason = String(body.reason || '').trim().slice(0, 200);
        if (!FUN_ID_RE.test(newFunId)) {
          return err(res, 400,
            'Nayi Fun ID FC se shuru karo, uske baad 1-10 akshar/ank ' +
            '(jaise FC1002). Kuch nahi badla.');
        }
        if (!reason) {
          return err(res, 400,
            'ID badalne ki wajah (reason) likhna zaroori hai. Kuch nahi badla.');
        }
        const oldFunId = String(target.funId || '').toUpperCase();
        if (newFunId === oldFunId) {
          return err(res, 400, 'Ye ID pehle se isi user ki hai. Kuch nahi badla.');
        }
        if (funIdOwner(newFunId, target.id)) {
          return err(res, 400,
            'Ye Fun ID dusre user ki hai ya uski purani ID hai. ' +
            'Dusri ID chuno, kuch nahi badla.');
        }
        if ((db.rooms || []).some((r) =>
            String(r.publicCode || '').toUpperCase() === newFunId)) {
          return err(res, 400,
            'Ye ID ek room ki ID hai. Dusri ID chuno, kuch nahi badla.');
        }
        // Apni hi purani ID par wapas jana hai to alias se hatakar
        // wahi phir asli ID banegi.
        target.previousFunIds = previousFunIdsOf(target)
          .filter((x) => String(x).toUpperCase() !== newFunId);
        if (oldFunId && !target.previousFunIds.some(
            (x) => String(x).toUpperCase() === oldFunId)) {
          target.previousFunIds.push(oldFunId);
        }
        target.funId = newFunId;
        target.funIdChangedAt = now();
        // Fun ID ki copy wale record nayi ID par.
        const updated = { walletTx: 0, agencyTransfers: 0,
          agencyJoinRequests: 0, inviteRecords: 0 };
        for (const t of db.walletTx || []) {
          if (t.userId === target.id) { t.funId = newFunId; updated.walletTx += 1; }
        }
        for (const t of db.agencyTransfers || []) {
          let hit = false;
          if (t.fromId === target.id) { t.fromFunId = newFunId; hit = true; }
          if (t.toId === target.id) { t.toFunId = newFunId; hit = true; }
          if (hit) updated.agencyTransfers += 1;
        }
        for (const t of db.agencyJoinRequests || []) {
          let hit = false;
          if (t.userId === target.id) { t.userFunId = newFunId; hit = true; }
          if (t.agencyId === target.id) { t.agencyFunId = newFunId; hit = true; }
          if (hit) updated.agencyJoinRequests += 1;
        }
        for (const t of db.inviteRecords || []) {
          if (t.inviterId === target.id &&
              String(t.code || '').toUpperCase() === oldFunId) {
            t.code = newFunId; updated.inviteRecords += 1;
          }
        }
        auditLog(adminId, 'fun_id_change', target.id, oldFunId,
          { funId: newFunId, reason, updated });
        saveDb();
        return send(res, 200, { ok: true, oldFunId, newFunId,
          funId: newFunId, previousFunIds: target.previousFunIds,
          inviteCode: newFunId, updated,
          user: { ...pubUser(target, true), balance: balance(target) } });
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

      // Jackpot setting/draw: sirf Super Admin. Legal approval
      // bina ON karne ki koshish server rokega (400), pool bhi
      // tab tak nahi katega jab tak dono ON na hon.
      if (pathName === '/api/admin/jackpot' && method === 'GET') {
        const jpGame = url.searchParams.get('game') || '';
        if (jpGame && !JACKPOT_POOL_KEYS.includes(jpGame)) {
          return err(res, 400,
            `Galat game: ${jpGame}. Game ${JACKPOT_POOL_KEYS.join('/')} rakho.`);
        }
        jackpotMaybeDraw();
        const j = ensureJackpot();
        return send(res, 200, {
          ok: true, jackpot: jackpotStatus(jpGame || undefined),
          warning: 'Legal approval bina Jackpot ON mat karo. ' +
            'legalApproved + enabled dono ON hone par hi pool ' +
            'katega aur draw hoga.',
          contributions: j.contributions
            .filter((c) => !jpGame || c.game === jpGame)
            .slice(-50).reverse(),
          history: j.history
            .filter((h) => !jpGame || (h.game || 'legacy') === jpGame)
            .slice(-50).reverse().map(pubJackpotHistory),
        });
      }
      if (pathName === '/api/admin/jackpot' && method === 'POST') {
        if (adminRole !== 'super_admin') {
          return err(res, 403, 'Only Super Admin can set Jackpot.');
        }
        const j = ensureJackpot();
        const next = {
          enabled: typeof body.enabled === 'boolean'
            ? body.enabled : j.enabled,
          legalApproved: typeof body.legalApproved === 'boolean'
            ? body.legalApproved : j.legalApproved,
          intervalMinutes: body.intervalMinutes !== undefined
            ? Math.floor(Number(body.intervalMinutes)) : j.intervalMinutes,
          prizeLimit: body.prizeLimit !== undefined
            ? Math.floor(Number(body.prizeLimit)) : j.prizeLimit,
          minPool: body.minPool !== undefined
            ? Math.floor(Number(body.minPool)) : j.minPool,
          winnerCount: body.winnerCount !== undefined
            ? Math.floor(Number(body.winnerCount)) : j.winnerCount,
        };
        if (!Number.isFinite(next.intervalMinutes) ||
            next.intervalMinutes < 1 || next.intervalMinutes > 43200) {
          return err(res, 400, 'Interval 1 se 43200 minute ke beech rakho.');
        }
        if (!Number.isFinite(next.prizeLimit) ||
            next.prizeLimit < 0 || next.prizeLimit > 1000000000) {
          return err(res, 400, 'Prize limit sahi rakho (0 = koi limit nahi).');
        }
        if (!Number.isFinite(next.minPool) ||
            next.minPool < 1 || next.minPool > 1000000000) {
          return err(res, 400, 'Min pool 1 ya usse zyada rakho.');
        }
        if (!Number.isFinite(next.winnerCount) ||
            next.winnerCount < 1 || next.winnerCount > 20) {
          return err(res, 400, 'Winner count 1 se 20 ke beech rakho.');
        }
        if (body.enabled === true && !next.legalApproved) {
          return err(res, 400,
            'Legal approval bina Jackpot ON nahi hoga. Pehle ' +
            'legal approval pakka karo, fir legalApproved ON karo.');
        }
        const wasOn = jackpotOn(j);
        const intervalChanged = next.intervalMinutes !== j.intervalMinutes;
        Object.assign(j, next);
        // Legal approval hataya to Jackpot khud band.
        if (!j.legalApproved) j.enabled = false;
        if (jackpotOn(j) && !wasOn) {
          // Naya period har game ke liye yahi se: purane khel
          // eligible nahi honge, hisaab saaf shuru hoga. Har pool
          // me pada coin (legacy samet) waisa hi rahega.
          for (const g of JACKPOT_POOL_KEYS) {
            j.pools[g].periodStartAt = now();
            j.pools[g].period = defaultJackpotPeriod();
            j.pools[g].nextDrawAt = new Date(Date.now() +
              j.intervalMinutes * 60000).toISOString();
          }
        } else if (jackpotOn(j) && intervalChanged) {
          for (const g of JACKPOT_POOL_KEYS) {
            j.pools[g].nextDrawAt = new Date(Date.now() +
              j.intervalMinutes * 60000).toISOString();
          }
        } else if (!jackpotOn(j)) {
          for (const g of JACKPOT_POOL_KEYS) {
            j.pools[g].nextDrawAt = '';
          }
        }
        auditLog(adminId, 'jackpot_config', '', wasOn,
          JSON.stringify(jackpotStatus()));
        saveDb();
        return send(res, 200, { ok: true, jackpot: jackpotStatus() });
      }
      if (pathName === '/api/admin/jackpot/draw' && method === 'POST') {
        if (adminRole !== 'super_admin') {
          return err(res, 403, 'Only Super Admin can draw Jackpot.');
        }
        // body.game: ek game (food_wheel/greedy_pro/greedy_lion/
        // bounty_racing/legacy) ya 'all'/khaali = har pool alag.
        const jpGame = String(body.game || 'all');
        if (jpGame !== 'all' && !JACKPOT_POOL_KEYS.includes(jpGame)) {
          return err(res, 400,
            `Galat game: ${jpGame}. Game ${JACKPOT_POOL_KEYS.join('/')} ya all rakho.`);
        }
        settleFoodWheel(); settleGreedyPro();
        settleGreedyLion(); settleBountyRacing();
        const r = jackpotDraw(true, jpGame);
        if (!r.ok) return err(res, 400, r.error);
        for (const entry of r.entries) {
          auditLog(adminId, 'jackpot_manual_draw', entry.id, null,
            JSON.stringify(pubJackpotHistory(entry)));
        }
        saveDb();
        return send(res, 200, { ok: true,
          draw: pubJackpotHistory(r.entry),
          draws: r.entries.map(pubJackpotHistory),
          results: r.results,
          jackpot: jackpotStatus(
            jpGame === 'all' ? undefined : jpGame) });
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
        return send(res, 200, (db.reports || []).map((r) => {
          const reporter = userById(r.reporterId);
          const target = userById(r.targetId);
          return { ...r, hasPhoto: !!(r.photo || r.hasPhoto),
            reporterName: reporter
              ? `${reporter.name} (${reporter.funId || ''})` : '',
            targetName: target
              ? `${target.name} (${target.funId || ''})` : '' };
        }));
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
          joinRequests: (db.agencyJoinRequests || [])
            .slice(-100).reverse(),
        });
      }
      const adminJoin = pathName.match(
        /^\/api\/admin\/agency-join-requests\/([^/]+)\/(approve|reject)$/);
      if (adminJoin && method === 'POST') {
        const req = (db.agencyJoinRequests || []).find(
          (r) => r.id === decodeURIComponent(adminJoin[1]));
        if (!req) return err(res, 404, 'Join request not found.');
        if (req.status !== 'pending') {
          return err(res, 400, 'This request is already decided.');
        }
        const member = userById(req.userId);
        const agency = userById(req.agencyId);
        if (!member || !agency || !agency.isAgency) {
          return err(res, 404, 'User or agency not found.');
        }
        if (adminJoin[2] === 'approve') {
          member.agencyId = agency.id;
          member.joinedAgencyName = agency.agencyName || agency.name;
          req.status = 'approved';
        } else {
          req.status = 'rejected';
        }
        req.decidedAt = now();
        auditLog(adminId, `agency_join_${req.status}`, member.id, req.id, null);
        saveDb();
        return send(res, 200, { ok: true, request: req });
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

// DATABASE_URL ho to pehle Neon se asli data uthao, tabhi server
// kholo. Neon na mile to purane/file data se chalna khatarnak hai:
// naya badlav Neon wale asli data ko kuchal sakta hai. Isliye kuch
// baar koshish karke server band ho jata hai, Render khud dobara
// chalayega. DATABASE_URL galat dala ho to Render Logs me saaf
// dikhega — sahi karke redeploy karna hoga, data Neon me surakshit
// rahega.
async function startServer() {
  if (neonEnabled()) {
    let lastErr = null;
    for (let attempt = 1; attempt <= 5; attempt++) {
      try {
        await neonInit();
        lastErr = null;
        break;
      } catch (e) {
        lastErr = e;
        console.error(
          `Neon database nahi mili (koshish ${attempt}/5):`, e.message);
        if (attempt < 5) {
          await new Promise((r) => setTimeout(r, attempt * 2000));
        }
      }
    }
    if (lastErr) {
      console.error('DATABASE_URL check karo (Render Environment). ' +
        'Data bachane ke liye server band ho raha hai.');
      process.exit(1);
    }
  } else {
    console.log('DATABASE_URL nahi hai — data file me hai, ' +
      'redeploy par ud sakta hai.');
  }
  server.listen(PORT, () => {
    console.log(`Fun Chat server chal raha hai port ${PORT} par`);
  });
}
startServer();
// Jackpot interval draw: har minute check, lekin sirf tab jab
// legalApproved + enabled dono ON hon (band ho to kuch nahi).
const jackpotTimer = setInterval(() => {
  try { jackpotMaybeDraw(); } catch (e) { console.error(e); }
}, 60000);
if (jackpotTimer.unref) jackpotTimer.unref();
