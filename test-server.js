// Naye server ka khud ka test: chala kar login-session, room, seat,
// chat, gift, wallet, store, admin sab check karta hai.
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const crypto = require('crypto');
const os = require('os');
const path = require('path');

const DB = path.join(os.tmpdir(), `fun-chat-test-${Date.now()}.json`);
const SECRET = 'test-secret';
const user = {
  id: 'user-1', funId: 'FC1001', email: 'test@gmail.com', googleSub: 'g1',
  name: 'Test User', avatarUrl: '', level: 1, vipLevel: 0,
  coin: 1000000, diamond: 0, gems: 0, following: [], inventory: [],
  dailyDay: 0, dailyDate: '', banned: false, createdAt: new Date().toISOString(),
};
fs.writeFileSync(DB, JSON.stringify({
  users: [user, { ...user, id: 'guest-1', funId: 'FC1002', name: 'Guest User' },
    { ...user, id: 'fresh-1', funId: 'FC8888', email: 'fresh@gmail.com',
      googleSub: 'g-fresh', name: 'Fresh User', avatarUrl: '', handle: '',
      bio: '', coin: 0, diamond: 0, gems: 0 },
    { ...user, id: 'old-1', funId: 'FC7777', email: 'old@gmail.com',
      googleSub: 'g-old', name: 'Old Invitee', coin: 0, diamond: 0,
      gems: 0 }], rooms: [], giftLog: [], direct: [], reports: [],
  // Purana pending invite record (schedule se pehle ka, 4 din purana)
  // + purani single-coin Admin setting: schedule isse tutna nahi chahiye.
  inviteRecords: [{ id: 'invite-old-1', inviterId: 'user-1',
    inviteeId: 'old-1', code: 'FC1001', coin: 0, status: 'pending',
    createdAt: new Date(Date.now() - 4 * 24 * 3600000).toISOString(),
    rewardedAt: '' }],
  inviteReward: { enabled: true, coin: 5000 },
  otps: {}, refresh: {}, idempotency: {}, seq: 2000, sessions: { 'sess-guest': { userId: 'guest-1', deviceId: 'test-device', createdAt: new Date().toISOString(), revoked: false } },
}));
const b64u = (x) => Buffer.from(x).toString('base64url');
const head = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
const body = b64u(JSON.stringify({
  sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600,
}));
const sig = crypto.createHmac('sha256', SECRET)
  .update(`${head}.${body}`).digest('base64url');
const token = `${head}.${body}.${sig}`;

const child = spawn('node', ['server.js'], {
  cwd: __dirname,
  env: {
    ...process.env, PORT: '18101', DB_PATH: DB,
    JWT_SECRET: SECRET, ADMIN_KEY: 'test-admin',
    MODERATOR_KEY: 'test-mod', WALLET_ADMIN_KEY: 'test-wallet',
    // Voice test ke nakli LiveKit keys — asli keys kabhi test me nahi.
    LIVEKIT_URL: 'wss://test.livekit.cloud',
    LIVEKIT_API_KEY: 'test-key', LIVEKIT_API_SECRET: 'test-voice-secret',
  },
});
const base = 'http://127.0.0.1:18101';
async function call(method, p, data, headers = {}) {
  const r = await fetch(base + p, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`, ...headers,
    },
    body: data ? JSON.stringify(data) : undefined,
  });
  const json = await r.json().catch(() => ({}));
  return { status: r.status, json };
}
function check(name, ok) {
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`);
  if (!ok) process.exitCode = 1;
}
(async () => {
  await new Promise((r) => setTimeout(r, 700));
  try {
    let r = await call('GET', '/health');
    check('health', r.json.ok === true);
    r = await call('GET', '/api/me');
    check('me + wallet', r.json.user.funId === 'FC1001' && r.json.balance.coin === 1000000);
    r = await call('PATCH', '/api/me/profile', {
      displayName: 'ʀᴏꜱᴇ ʜᴀʀᴛ 💖', handle: '@rosehart', bio: 'Music lover',
      avatarUrl: 'data:image/png;base64,iVBORw0KGgo=',
      coverUrl: 'data:image/png;base64,iVBORw0KGgo=',
    });
    check('profile fancy naam handle bio dp banner',
      r.json.user.name.includes('💖') && r.json.user.handle === 'rosehart' &&
      r.json.user.bio === 'Music lover' &&
      r.json.user.avatarUrl.startsWith('data:image/') &&
      r.json.user.coverUrl.startsWith('data:image/'));
    r = await call('POST', '/api/rooms', { name: 'Test Room', hashtag: 'Fun', seatCount: 12 });
    const roomId = r.json.room.id;
    check('room bana 14 seat', !!roomId && r.json.room.seatCount === 14);
    check('chatroom DP = profile DP', r.json.room.avatarUrl.startsWith('data:image/'));
    r = await call('POST', `/api/rooms/${roomId}/join`, {});
    check('join owner', r.json.role === 'owner');
    r = await call('GET', `/api/rooms/${roomId}/seats`);
    check('14 seat list', Array.isArray(r.json) && r.json.length === 14);
    // Voice: host seat par hai, mic on — bol sakta hai, sirf mic.
    r = await call('POST', `/api/rooms/${roomId}/voice-token`, {});
    const vHead = r.json.token.split('.')[0];
    const vBody = r.json.token.split('.')[1];
    const vClaims = JSON.parse(Buffer.from(vBody, 'base64url').toString());
    const vSig = crypto.createHmac('sha256', 'test-voice-secret')
      .update(`${vHead}.${vBody}`).digest('base64url');
    check('voice token host bol sakta hai mic-only',
      r.json.configured === true && r.json.canPublish === true &&
      r.json.url === 'wss://test.livekit.cloud' &&
      vClaims.iss === 'test-key' && vClaims.sub === user.id &&
      vClaims.video.room === `funchat-${roomId}` &&
      vClaims.video.canPublish === true &&
      vClaims.video.canPublishSources.join() === 'microphone' &&
      r.json.token.split('.')[2] === vSig);
    // Bina seat wala sirf sun sakta hai, bol nahi sakta.
    const gBody = b64u(JSON.stringify({
      sub: 'guest-1', exp: Math.floor(Date.now() / 1000) + 3600,
    }));
    const gSig = crypto.createHmac('sha256', SECRET)
      .update(`${head}.${gBody}`).digest('base64url');
    r = await call('POST', `/api/rooms/${roomId}/voice-token`, {},
      { Authorization: `Bearer ${head}.${gBody}.${gSig}` });
    const gClaims = JSON.parse(Buffer.from(
      r.json.token.split('.')[1], 'base64url').toString());
    check('voice token bina seat sirf sun sakta hai',
      r.json.canPublish === false &&
      gClaims.video.canPublish === false &&
      gClaims.video.canSubscribe === true &&
      gClaims.video.canPublishSources.length === 0);
    // Mic band karte hi naya token bolne nahi dega.
    await call('POST', `/api/rooms/${roomId}/mute`, { muted: true });
    r = await call('POST', `/api/rooms/${roomId}/voice-token`, {});
    check('mic band to voice token listen-only',
      r.json.canPublish === false);
    await call('POST', `/api/rooms/${roomId}/mute`, { muted: false });
    r = await call('POST', `/api/rooms/${roomId}/chat`, { body: 'Hello' });
    check('chat bheja', r.json.body === 'Hello');
    r = await call('POST', '/api/gifts/send', {
      receiverId: user.id, giftId: 'gift:rose', qty: 1,
      currency: 'coin', context: 'room', roomId,
    });
    check('self gift coin kata 20000 rose gems 200000 mile',
      r.json.balance.coin === 980000 && r.json.balance.gems === 200000 &&
      r.json.selfGift === true && r.json.gemsCredit === 200000);
    // 20 naye gift: purana gaya, keemat 20,000-50,000, photo server par.
    r = await call('GET', '/api/gifts');
    check('20 purane gift + 40 luxury + 30 lucky gift catalog me',
      Array.isArray(r.json) && r.json.length === 90 &&
      r.json.filter((g) => g.category === 'popular').length === 20 &&
      r.json.filter((g) => g.category === 'popular')
        .every((g) => g.priceCoin >= 20000 && g.priceCoin <= 50000 &&
          g.asset_url.includes('/assets/gifts_20/')) &&
      r.json.filter((g) => g.category.startsWith('luxury_')).length === 40 &&
      ['luxury_festival', 'luxury_army', 'luxury_dress']
        .every((c) => r.json.filter((g) => g.category === c).length === 10) &&
      ['luxury_teddy', 'luxury_couple']
        .every((c) => r.json.filter((g) => g.category === c).length === 5) &&
      r.json.filter((g) => g.category.startsWith('luxury_'))
        .every((g) => g.asset_url.includes('/assets/gifts_luxury/')) &&
      !r.json.some((g) => g.id === 'gift:kiss'));
    const giftPhoto = await fetch(base + '/assets/gifts_20/castle.png');
    check('castle gift photo server se khulti hai PNG',
      giftPhoto.status === 200 &&
      (giftPhoto.headers.get('content-type') || '').includes('image/png'));
    const badGift = await fetch(base + '/assets/gifts_20/kiss.png');
    check('purana kiss gift photo band 404', badGift.status === 404);
    const luxPhoto = await fetch(base + '/assets/gifts_luxury/royal_teddy.png');
    check('luxury teddy photo server se khulti hai PNG',
      luxPhoto.status === 200 &&
      (luxPhoto.headers.get('content-type') || '').includes('image/png'));
    // Admin se luxury keemat badlo, app catalog me wahi dikhe, coin wahi kate.
    await call('PATCH', '/api/admin/gifts/' +
      encodeURIComponent('gift:royal_teddy'),
      { priceCoin: 123456 }, { 'X-Admin-Key': 'test-admin' });
    r = await call('GET', '/api/gifts');
    check('admin wali luxury keemat catalog me dikhi',
      r.json.find((g) => g.id === 'gift:royal_teddy').priceCoin === 123456);
    r = await call('POST', '/api/gifts/send', {
      receiverId: user.id, giftId: 'gift:royal_teddy', qty: 1,
      currency: 'coin', context: 'room', roomId,
    });
    check('luxury gift admin keemat se coin kata',
      r.json.balance.coin === 980000 - 123456 &&
      r.json.gemsCredit === 1234560);
    // PK Battle teeno mode server par asal shuru + gift score
    r = await call('POST', `/api/rooms/${roomId}/battles`,
      { mode: 'team', teamSize: 4, durationMinutes: 2 });
    check('team battle shuru', r.status === 201 &&
      r.json.battle.mode === 'team' && r.json.battle.teamSize === 4);
    const teamBattleId = r.json.battle.id;
    // Host ko gift bhi battle me count hoga (coin gayab nahi).
    await call('POST', '/api/gifts/send', {
      receiverId: user.id, giftId: 'gift:rose', qty: 1,
      currency: 'coin', context: 'battle', roomId,
    });
    r = await call('GET', `/api/rooms/${roomId}/battles/active`);
    check('host ko gift battle count scoreA', r.json.battle.scoreA > 0);
    // Guest seat 3 (red) par baithe user ko gift scoreA me judega.
    await call('POST', `/api/rooms/${roomId}/seats/3/assign`,
      { userId: 'guest-1' });
    await call('POST', '/api/gifts/send', {
      receiverId: 'guest-1', giftId: 'gift:rose', qty: 1,
      currency: 'coin', context: 'battle', roomId,
    });
    r = await call('GET', `/api/rooms/${roomId}/battles/active`);
    check('team battle guest gift scoreA', r.json.battle.scoreA > 0);
    // Har ID ko mila gift coin usi ID par (user 2026-12-25):
    // host ko 20,000 aur guest ko 20,000 alag-alag dikhega.
    const recvOf = (battle, id) => (battle.receivedByUser || [])
      .find((x) => x.userId === id);
    check('battle received host ID par 20000 coin',
      recvOf(r.json.battle, user.id).coin === 20000);
    check('battle received guest ID par 20000 coin',
      recvOf(r.json.battle, 'guest-1').coin === 20000);
    // ALL gift: app har recipient ko alag bhejta hai — dono ID
    // par apna coin judega. Client nakli number bheje to bhi
    // server apna hisaab hi rakhega.
    await call('POST', '/api/gifts/send', {
      receiverId: user.id, giftId: 'gift:rose', qty: 1, roomId,
      battleReceivedCoin: 999999999, receivedByUser: [{ coin: 1 }],
    });
    r = await call('POST', '/api/gifts/send', {
      receiverId: 'guest-1', giftId: 'gift:rose', qty: 2, roomId,
    });
    check('gift jawab me receiver ka kul battle coin',
      r.json.battleGift === true && r.json.battleId === teamBattleId &&
      r.json.battleReceivedCoin === 60000);
    // Luxury gift bhi usi ID par judega (100,000 coin).
    await call('POST', '/api/gifts/send', {
      receiverId: 'guest-1', giftId: 'gift:angel_teddy', qty: 1, roomId,
    });
    r = await call('GET', `/api/rooms/${roomId}/battles/active`);
    check('ALL + qty + luxury received hisaab sahi, nakli number band',
      recvOf(r.json.battle, user.id).coin === 40000 &&
      recvOf(r.json.battle, 'guest-1').coin === 160000);
    r = await call('POST',
      `/api/rooms/${roomId}/battles/${teamBattleId}/settle`, {});
    check('team battle band', r.json.battle.status === 'finished');
    check('battle result gifters naam coin ke sath',
      Array.isArray(r.json.battle.giftersA) &&
      r.json.battle.giftersA.length > 0 &&
      r.json.battle.giftersA[0].userId === user.id &&
      r.json.battle.giftersA[0].coin > 0 &&
      r.json.battle.giftersA[0].name.length > 0);
    check('battle result room naam owner taraf',
      r.json.battle.leftRoomName === 'Test Room');
    check('battle khatam par received hisaab waisa hi raha',
      recvOf(r.json.battle, 'guest-1').coin === 160000 &&
      recvOf(r.json.battle, user.id).coin === 40000);
    r = await call('POST', `/api/rooms/${roomId}/battles`,
      { mode: 'every_user', durationMinutes: 1 });
    check('every user battle shuru', r.status === 201 &&
      r.json.battle.mode === 'every_user');
    check('naya battle received hisaab 0 se reset',
      Array.isArray(r.json.battle.receivedByUser) &&
      r.json.battle.receivedByUser.length === 0);
    const everyId = r.json.battle.id;
    await call('POST', '/api/gifts/send', {
      receiverId: user.id, giftId: 'gift:rose', qty: 1,
      currency: 'coin', context: 'battle', roomId,
    });
    await call('POST', '/api/gifts/send', {
      receiverId: 'guest-1', giftId: 'gift:rose', qty: 1,
      currency: 'coin', context: 'battle', roomId,
    });
    r = await call('GET', `/api/rooms/${roomId}/battles/active`);
    check('every user host + guest dono ka score count',
      r.json.battle.userScores[user.id].score > 0 &&
      r.json.battle.userScores['guest-1'].score > 0);
    check('every user received dono ID par 20000-20000',
      recvOf(r.json.battle, user.id).coin === 20000 &&
      recvOf(r.json.battle, 'guest-1').coin === 20000);
    await call('POST', `/api/rooms/${roomId}/battles/${everyId}/settle`, {});
    r = await call('POST', `/api/rooms/${roomId}/battles`,
      { mode: 'other_room', opponentRoomId: 'nahi-hai', durationMinutes: 10 });
    check('other room galat select band', r.status === 400);
    r = await call('GET', '/api/content/manifest?kind=frame');
    const vipFrames = r.json.items.filter(
      (i) => i.metadata && i.metadata.pack === 'vip_frame_20');
    check('20 VIP frame published 50000 coin photo ke sath',
      vipFrames.length === 20 &&
      vipFrames.every((i) => i.price_coin === 50000 &&
        i.status === 'published' &&
        i.asset_url.endsWith('.png') &&
        i.asset_url.includes('/assets/vip_frames/')));
    const frame30 = r.json.items.filter(
      (i) => i.metadata && i.metadata.pack === 'frame_30');
    const priceOf = (key) => {
      const it = frame30.find((i) => i.asset_key === key);
      return it ? it.price_coin : -1;
    };
    check('30 frame published line ke hisaab se keemat',
      frame30.length === 30 &&
      frame30.every((i) => i.status === 'published' &&
        i.asset_url.includes('/assets/frames_30/')) &&
      // Upar wali line 5k, fir 10k / 15k / 20k / 25k.
      priceOf('frames_30/CuteAnimal/Frame_CuteAnimal_01.png') === 5000 &&
      priceOf('frames_30/Fire/Frame_Fire_01.png') === 5000 &&
      priceOf('frames_30/Fire/Frame_Fire_02.png') === 10000 &&
      priceOf('frames_30/Flower/Frame_Flower_02.png') === 10000 &&
      priceOf('frames_30/Flower/Frame_Flower_03.png') === 15000 &&
      priceOf('frames_30/Flower/Frame_Flower_08.png') === 15000 &&
      priceOf('frames_30/Flower/Frame_Flower_09.png') === 20000 &&
      priceOf('frames_30/Love/Frame_Love_04.png') === 20000 &&
      priceOf('frames_30/Love/Frame_Love_05.png') === 25000 &&
      priceOf('frames_30/Love/Frame_Love_10.png') === 25000 &&
      [5000, 10000, 15000, 20000, 25000].every((p) =>
        frame30.filter((i) => i.price_coin === p).length === 6));
    const framePhoto = await fetch(vipFrames[0].asset_url);
    const frameBytes = Buffer.from(await framePhoto.arrayBuffer());
    check('frame photo server se khulti hai PNG',
      framePhoto.status === 200 && frameBytes.length > 10000 &&
      frameBytes[0] === 0x89 && frameBytes[1] === 0x50);
    const frame30Photo = await fetch(frame30[0].asset_url);
    const frame30Bytes = Buffer.from(await frame30Photo.arrayBuffer());
    check('30 frame photo server se khulti hai PNG',
      frame30Photo.status === 200 && frame30Bytes.length > 10000 &&
      frame30Bytes[0] === 0x89 && frame30Bytes[1] === 0x50);
    r = await call('GET', '/api/admin/content', null,
      { 'X-Admin-Key': 'test-admin' });
    check('admin me frame photo + published dikha',
      r.json.filter((i) => i.kind === 'frame').length === 50 &&
      r.json.filter((i) => i.kind === 'frame')
        .every((i) => i.status === 'published' && i.asset_url));
    r = await call('PATCH',
      `/api/admin/content/${encodeURIComponent('frame:vip_frames/VIP_Frame_01')}`,
      { status: 'published' }, { 'X-Admin-Key': 'test-admin' });
    check('admin published', r.json.status === 'published');
    r = await call('POST', '/api/me/store/purchase',
      { itemId: 'frame:vip_frames/VIP_Frame_01', kind: 'frame', currency: 'coin' });
    check('frame khareeda 50000 kata', r.json.amountPaid === 50000);
    r = await call('POST', '/api/me/store/purchase',
      { itemId: 'frame:frames_30/CuteAnimal/Frame_CuteAnimal_01',
        kind: 'frame', currency: 'coin' });
    check('30 frame wala 5000 coin me khareeda', r.json.amountPaid === 5000);
    r = await call('GET', '/api/content/manifest?kind=chat_bubble');
    const bubbles30 = r.json.items.filter(
      (i) => i.metadata && i.metadata.pack === 'chat_bubble_30_premium');
    const bubblePriceOf = (key) => {
      const it = bubbles30.find((i) => i.asset_key === key);
      return it ? it.price_coin : -1;
    };
    check('30 chat bubble published category keemat', bubbles30.length === 30 &&
      bubbles30.every((i) => i.status === 'published' &&
        i.asset_url.includes('/assets/chat_bubbles_premium/')) &&
      bubblePriceOf('chat_bubbles_premium/Flower/Flower_01.png') === 10000 &&
      bubblePriceOf('chat_bubbles_premium/Flower/Flower_10.png') === 10000 &&
      bubblePriceOf('chat_bubbles_premium/Fire/Fire_01.png') === 15000 &&
      bubblePriceOf('chat_bubbles_premium/Fire/Fire_05.png') === 15000 &&
      bubblePriceOf('chat_bubbles_premium/CuteAnimal/CuteAnimal_01.png') === 20000 &&
      bubblePriceOf('chat_bubbles_premium/CuteAnimal/CuteAnimal_05.png') === 20000 &&
      bubblePriceOf('chat_bubbles_premium/Love/Love_01.png') === 50000 &&
      bubblePriceOf('chat_bubbles_premium/Love/Love_10.png') === 50000 &&
      bubbles30.filter((i) => i.price_coin === 10000).length === 10 &&
      bubbles30.filter((i) => i.price_coin === 15000).length === 5 &&
      bubbles30.filter((i) => i.price_coin === 20000).length === 5 &&
      bubbles30.filter((i) => i.price_coin === 50000).length === 10 &&
      bubbles30.every((i) => i.metadata.bg_color &&
        i.metadata.text_color));
    const bubblePhoto = await fetch(bubbles30[0].asset_url);
    const bubbleBytes = Buffer.from(await bubblePhoto.arrayBuffer());
    check('chat bubble photo server se khulti hai PNG',
      bubblePhoto.status === 200 && bubbleBytes.length > 10000 &&
      bubbleBytes[0] === 0x89 && bubbleBytes[1] === 0x50);
    // 50 3D Audio Emoji server par animated GIF.
    const emojiBase = bubbles30[0].asset_url.split('/assets/')[0];
    const emojiPaths = [
      ...Array.from({ length: 20 }, (_, i) =>
        `Love/Love_${String(i + 1).padStart(2, '0')}.gif`),
      ...['Kiss', 'Angry', 'Fight'].flatMap((c) =>
        Array.from({ length: 10 }, (_, i) =>
          `${c}/${c}_${String(i + 1).padStart(2, '0')}.gif`)),
    ];
    let emojiOk = 0;
    for (const ep of emojiPaths) {
      const er = await fetch(`${emojiBase}/assets/audio_emoji_3d/${ep}`);
      const eb = Buffer.from(await er.arrayBuffer());
      // GIF89a + animation ke liye ek se zyada frame (0x21 0xF9).
      const frames = eb.toString('latin1').split('\x21\xf9').length - 1;
      if (er.status === 200 && eb.length > 10000 &&
        eb.toString('ascii', 0, 6) === 'GIF89a' && frames > 1 &&
        (er.headers.get('content-type') || '').includes('image/gif')) {
        emojiOk++;
      }
    }
    check('50 3d audio emoji server par animated gif', emojiOk === 50);
    const badEmoji = await fetch(
      `${emojiBase}/assets/audio_emoji_3d/Love/Love_21.gif`);
    check('galat audio emoji band', badEmoji.status === 404);
    r = await call('POST', '/api/me/store/purchase',
      { itemId: 'bubble:chat_bubbles_premium/Flower/Flower_01',
        kind: 'chat_bubble', currency: 'coin' });
    check('flower bubble 10000 coin me khareeda', r.json.amountPaid === 10000);
    // Bubble equip: khareeda hua select hoga, comment bubble ke
    // andar jayega, dusre ko bhi wahi bubble dikhega.
    r = await call('POST', '/api/me/bubble/equip',
      { itemId: 'bubble:chat_bubbles_premium/Love/Love_01' });
    check('bina khareede bubble equip nahi hota', r.status === 404);
    r = await call('POST', '/api/me/bubble/equip',
      { itemId: 'bubble:chat_bubbles_premium/Flower/Flower_01' });
    check('khareeda bubble equip hua',
      r.json.equippedBubbleId ===
        'bubble:chat_bubbles_premium/Flower/Flower_01');
    r = await call('GET', '/api/me/inventory?kind=chat_bubble');
    check('inventory me equipped bubble dikha',
      r.json.some((i) => i.equipped === true &&
        i.itemId === 'bubble:chat_bubbles_premium/Flower/Flower_01'));
    r = await call('POST', `/api/rooms/${roomId}/chat`,
      { body: 'Mera comment bubble ke andar' });
    check('comment ke sath bubble gaya',
      (r.json.bubbleUrl || '').includes(
        '/assets/chat_bubbles_premium/Flower/Flower_01.png') &&
      r.json.bubbleDarkText === true &&
      r.json.bubbleBg === '#FBE5E4' &&
      r.json.bubbleTextColor === '#60120E');
    r = await call('GET', `/api/rooms/${roomId}/chat`);
    check('dusre user ko chat me bubble dikhega',
      r.json.some((m) => m.body === 'Mera comment bubble ke andar' &&
        (m.bubbleUrl || '').includes('Flower_01.png') &&
        m.bubbleBg === '#FBE5E4'));
    // Comment limit 150 character (user 2026-12-24).
    r = await call('POST', `/api/rooms/${roomId}/chat`,
      { body: 'A'.repeat(200) });
    check('comment 150 character par rukta hai',
      r.json.body.length === 150);
    r = await call('POST', `/api/rooms/${roomId}/chat`,
      { body: '[sticker:test]' });
    // Point 18 (2026-12-25): equipped bubble sticker ka
    // background banta hai.
    check('sticker token par equipped bubble background lagta hai',
      (r.json.bubbleUrl || '').includes('Flower_01.png') &&
      r.json.bubbleBg === '#FBE5E4');
    r = await call('POST', '/api/me/bubble/equip', { itemId: '' });
    check('bubble hataya gaya', r.json.equippedBubbleId === '');
    r = await call('POST', `/api/rooms/${roomId}/chat`,
      { body: 'Normal comment' });
    check('bubble bina normal comment', !r.json.bubbleUrl);
    r = await call('POST', '/api/auth/email-otp/request', { email: 'a@gmail.com' });
    check('gmail setup na ho to saaf error', r.status === 503);
    // Leaderboard: naam/DP/broad gifting se, click ke liye ID sath
    r = await call('GET', '/api/leaderboard/top_gifter?period=daily');
    check('top gifter ID ke sath', r.json.rankings.length > 0 &&
      r.json.rankings[0].userId === user.id && r.json.rankings[0].score > 0);
    r = await call('GET', '/api/leaderboard/top_chat_room?period=daily');
    check('top broad roomId ke sath', r.json.rankings.length > 0 &&
      r.json.rankings[0].roomId === roomId &&
      r.json.rankings[0].name === 'Test Room' &&
      r.json.rankings[0].userId === user.id);
    r = await call('GET', '/api/leaderboard/top_battle_supporter?period=daily');
    check('top battle sirf battle gift', r.json.rankings.length > 0 &&
      r.json.rankings[0].userId === user.id);
    r = await call('GET', '/api/leaderboard/top_gifter?period=today');
    check('leaderboard today gift hai', r.json.rankings.length > 0);
    r = await call('GET', '/api/leaderboard/top_gifter?period=yesterday');
    check('leaderboard yesterday kal ka gift nahi', r.json.rankings.length === 0);
    r = await call('GET', '/api/leaderboard/top_gifter?period=7day');
    check('leaderboard 7 day gift hai', r.json.rankings.length > 0);
    r = await call('GET', `/api/rooms/${roomId}/battles/active`);
    check('battle patti host naam monthly rank',
      r.json.battle.leftHostName.includes('💖') &&
      r.json.battle.leftMonthlyRank === 1);
    r = await call('GET', '/api/leaderboard/top_cp?period=daily');
    check('top cp abhi khali nakli nahi',
      Array.isArray(r.json.rankings) && r.json.rankings.length === 0);
    // Entry Effects (point 26, 2026-12-25): Store ENTRY EFFECTS
    // tab kind='entry' mangta hai, 10 published item photo+keemat
    // ke sath; 'entry_effect' naam se bhi wahi list.
    r = await call('GET', '/api/content/manifest?kind=entry');
    const entryFx = r.json.items;
    check('10 entry effect published keemat photo ke sath',
      entryFx.length === 10 &&
      entryFx.every((i) => i.kind === 'entry' &&
        i.status === 'published' && i.price_coin >= 10000 &&
        i.price_coin <= 100000 && i.asset_url.endsWith('.png') &&
        i.metadata && i.metadata.category === 'entry_effect') &&
      entryFx.some((i) => i.id === 'entry:rocket_entry' &&
        i.price_coin === 10000) &&
      entryFx.some((i) => i.id === 'entry:diamond_crown_entry' &&
        i.price_coin === 100000));
    r = await call('GET', '/api/content/manifest?kind=entry_effect');
    check('entry_effect naam se bhi wahi 10 entry effect',
      r.json.items.length === 10 &&
      r.json.items.every((i) => i.kind === 'entry'));
    const entryPhoto = await fetch(entryFx[0].asset_url);
    const entryBytes = Buffer.from(await entryPhoto.arrayBuffer());
    check('entry effect photo server se khulti hai PNG',
      entryPhoto.status === 200 && entryBytes.length > 1000 &&
      entryBytes[0] === 0x89 && entryBytes[1] === 0x50);
    // Admin Entry Effects tab wala data + price save + draft/published.
    r = await call('GET', '/api/admin/content', null,
      { 'X-Admin-Key': 'test-admin' });
    check('admin content me 10 entry effect dikhe',
      r.json.filter((i) => i.kind === 'entry').length === 10);
    r = await call('PATCH',
      `/api/admin/content/${encodeURIComponent('entry:rocket_entry')}`,
      { priceCoin: 12000 }, { 'X-Admin-Key': 'test-admin' });
    check('admin entry effect price save hua',
      r.json.price_coin === 12000 && r.json.price_diamond === 6000);
    r = await call('PATCH',
      `/api/admin/content/${encodeURIComponent('entry:rocket_entry')}`,
      { status: 'draft' }, { 'X-Admin-Key': 'test-admin' });
    r = await call('GET', '/api/content/manifest?kind=entry');
    check('admin draft entry effect app se hata',
      r.json.items.length === 9 &&
      !r.json.items.some((i) => i.id === 'entry:rocket_entry'));
    r = await call('PATCH',
      `/api/admin/content/${encodeURIComponent('entry:rocket_entry')}`,
      { status: 'disabled' }, { 'X-Admin-Key': 'test-admin' });
    r = await call('GET', '/api/content/manifest?kind=entry');
    check('admin disabled entry effect app me nahi',
      r.json.items.length === 9);
    r = await call('PATCH',
      `/api/admin/content/${encodeURIComponent('entry:rocket_entry')}`,
      { status: 'published' }, { 'X-Admin-Key': 'test-admin' });
    r = await call('POST', '/api/me/store/purchase',
      { itemId: 'entry:rocket_entry', kind: 'entry', currency: 'coin' });
    check('entry effect khareeda admin wali keemat 12000 kata',
      r.json.amountPaid === 12000);
    r = await call('GET', '/api/me/inventory?kind=entry');
    check('inventory me khareeda entry effect dikha',
      r.json.some((i) => i.itemId === 'entry:rocket_entry' &&
        i.kind === 'entry'));
    // ---- Naye Admin control ----
    const AK = { 'X-Admin-Key': 'test-admin' };
    r = await call('POST', '/api/admin/official-messages',
      { title: 'Event', body: 'Aaj event hai', target: 'all' }, AK);
    check('admin official message bheja', r.status === 201);
    r = await call('GET', '/api/announcements');
    check('app me official message aaya unread',
      r.json.items.length === 1 && r.json.items[0].unread === true);
    r = await call('POST', '/api/admin/notices',
      { title: 'Notice', body: 'Sirf tumhare liye', target: 'FC1001' }, AK);
    check('admin notice ek user ko bheja', r.status === 201);
    r = await call('GET', '/api/notifications');
    check('app me system notice aaya', r.json.items.length === 1);
    await call('POST', '/api/notifications/read-all', {});
    r = await call('GET', '/api/announcements');
    check('padhne ke baad unread hata', r.json.items[0].unread === false);
    r = await call('POST', '/api/admin/banners',
      { title: 'Aaj ka Banner', subtitle: 'Roz wala', buttonText: 'Join',
        action: 'event', sort: 1 }, AK);
    check('admin home banner banaya', r.status === 201);
    const bannerId = r.json.id;
    r = await call('GET', '/api/banners');
    check('home banner app ko mila', r.json.items.length === 1 &&
      r.json.items[0].title === 'Aaj ka Banner');
    r = await call('POST', '/api/admin/banners',
      { imageUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
        imageOnly: true, action: 'none', sort: 0 }, AK);
    check('direct photo upload banner bina title bana',
      r.status === 201 && r.json.imageOnly === true &&
      r.json.imageUrl.startsWith('data:image/jpeg'));
    const photoBannerId = r.json.id;
    r = await call('GET', '/api/banners');
    check('photo banner app ko fix size photo ke sath mila',
      r.json.items.some((b) => b.id === photoBannerId && b.imageOnly));
    r = await call('POST', '/api/admin/banners',
      { imageUrl: 'data:text/html;base64,PHNjcmlwdD4=' }, AK);
    check('galat photo type band', r.status === 400);
    await call('DELETE', `/api/admin/banners/${photoBannerId}`, null, AK);
    await call('PATCH', `/api/admin/banners/${bannerId}`,
      { active: false }, AK);
    r = await call('GET', '/api/banners');
    check('banner OFF karne par home se hata', r.json.items.length === 0);
    r = await call('PATCH', '/api/admin/games/greedy_lion',
      { enabled: false, minBet: 200, multiplier: 5 }, AK);
    check('admin game band + setting', r.json.enabled === false &&
      r.json.minBet === 200 && r.json.multiplier === 5);
    r = await call('GET', '/api/games/greedy_lion/current');
    check('band game app me nahi khulta coin nahi katega', r.status === 403);
    await call('PATCH', '/api/admin/games/greedy_lion',
      { enabled: true }, AK);
    r = await call('GET', '/api/games/greedy_lion/current');
    check('game ON + naya minBet, lion multiplier pakke HTML wale',
      r.json.minBet === 200 && r.json.rules.items[0].id === 'pizza' &&
      r.json.rules.items[0].multiplier === 45 &&
      r.json.rules.items[7].id === 'cherry' &&
      r.json.rules.items[0].multiplier === 45 &&
      r.json.rules.items.length === 8 &&
      r.json.rules.bonuses.length === 2 &&
      r.json.history.length === 10 &&
      r.json.globalHistory.length === 15 &&
      typeof r.json.jackpotPool === 'number' && !!r.json.phase);
    // Naya game app se register hote hi Admin control apne aap,
    // aur Admin ki purani setting register se overwrite nahi hoti.
    r = await call('POST', '/api/games/register', { games: [
      { id: 'greedy_tiger', name: 'Greedy Tiger', items: ['Tiger', 'Lion'] },
      { id: 'greedy_lion', name: 'Greedy Lion' },
      { id: 'ludo', name: 'Ludo' },
    ] });
    check('naya game register par control apne aap bana',
      r.json.added >= 2 &&
      r.json.items.some((g) => g.id === 'greedy_tiger' && g.enabled) &&
      r.json.items.some((g) => g.id === 'ludo'));
    r = await call('GET', '/api/admin/games', null, AK);
    check('admin me naya game dikha, purani setting waisi',
      r.json.some((g) => g.id === 'greedy_tiger') &&
      r.json.find((g) => g.id === 'greedy_lion').minBet === 200);
    r = await call('GET', '/api/games/greedy_tiger/current');
    check('naya game app me khulta hai apne items ke sath',
      r.json.rules.items[0].name === 'Tiger');
    // Food Wheel: 8 item + Salad/Pizza, Admin control apne aap,
    // bet par server coin katega, galat item par nahi katega.
    r = await call('GET', '/api/admin/games', null, AK);
    check('food wheel admin control apne aap bana',
      r.json.some((g) => g.id === 'food_wheel' && g.enabled));
    r = await call('GET', '/api/games/food_wheel/current');
    check('food wheel 8 item salad pizza history jackpotPool apna',
      r.json.rules.items.length === 8 &&
      r.json.rules.combos.length === 2 &&
      r.json.rules.items[3].multiplier === 45 &&
      r.json.history.length === 10 && !!r.json.phase &&
      typeof r.json.jackpotPool === 'number');
    check('food wheel winner spinning me pehle show nahi',
      r.json.phase === 'result' ||
      (!r.json.lastSettlement || r.json.lastSettlement.round < r.json.round));
    const fwCoin = r.json.balance.coin;
    const fwJackpot = r.json.jackpotPool;
    if (r.json.phase === 'betting') {
      r = await call('POST', '/api/games/food_wheel/bets',
        { selections: [{ outcome: 'carrot', amount: 3000 },
          { outcome: 'salad', amount: 3000 }] });
      check('food wheel bet coin kata, bet par jackpot pool nahi badha',
        r.json.ok === true && r.json.balance.coin === fwCoin - 6000 &&
        r.json.jackpotPool === fwJackpot);
      r = await call('GET', '/api/games/food_wheel/current');
      check('food wheel mere bet dikhe',
        r.json.myBets.carrot === 3000 && r.json.myBets.salad === 3000);
    } else {
      r = await call('POST', '/api/games/food_wheel/bets',
        { selections: [{ outcome: 'carrot', amount: 3000 }] });
      check('food wheel bet band samay coin nahi kata', r.status === 400);
    }
    r = await call('POST', '/api/games/food_wheel/bets',
      { selections: [{ outcome: 'galat', amount: 3000 }] });
    check('food wheel galat item band', r.status === 400);
    // Greedy Pro: 8 pod + Pizza/Salad bonus, Admin control apne
    // aap, bet par server coin katega, jackpot pool bet par nahi
    // badhega (sirf settle par bache ka 5%, legal+ON par).
    r = await call('GET', '/api/admin/games', null, AK);
    check('greedy pro admin control apne aap bana',
      r.json.some((g) => g.id === 'greedy_pro' && g.enabled));
    r = await call('GET', '/api/games/greedy_pro/current');
    check('greedy pro 8 pod naye item bonus history jackpot',
      r.json.rules.items.length === 8 &&
      r.json.rules.items[0].id === 'watermelon' &&
      r.json.rules.items[0].multiplier === 5 &&
      r.json.rules.items[4].id === 'sheep' &&
      r.json.rules.items[4].multiplier === 10 &&
      r.json.rules.items[7].id === 'elephant' &&
      r.json.rules.items[7].multiplier === 45 &&
      r.json.rules.bonuses.length === 2 &&
      r.json.history.length >= 10 && r.json.records.length >= 10 &&
      typeof r.json.jackpotPool === 'number' &&
      Array.isArray(r.json.leaderboard) &&
      Array.isArray(r.json.records) && !!r.json.phase);
    check('greedy pro winner history me pehle nahi aata',
      r.json.phase === 'result'
        ? r.json.history[0].round === r.json.round
        : r.json.history[0].round === r.json.round - 1);
    const gpCoin = r.json.balance.coin;
    const gpJackpot = r.json.jackpotPool;
    if (r.json.phase === 'betting') {
      r = await call('POST', '/api/games/greedy_pro/bets',
        { selections: [{ outcome: 'peas', amount: 1000 },
          { outcome: 'elephant', amount: 1000 }] });
      check('greedy pro bet coin kata, bet par jackpot 25% nahi judta',
        r.json.ok === true && r.json.balance.coin === gpCoin - 2000 &&
        r.json.jackpotPool === gpJackpot);
      r = await call('GET', '/api/games/greedy_pro/current');
      check('greedy pro mere bet dikhe',
        r.json.myBets.peas === 1000 && r.json.myBets.elephant === 1000);
    } else {
      r = await call('POST', '/api/games/greedy_pro/bets',
        { selections: [{ outcome: 'peas', amount: 1000 }] });
      check('greedy pro bet band samay coin nahi kata', r.status === 400);
    }
    r = await call('POST', '/api/games/greedy_pro/bets',
      { selections: [{ outcome: 'pizza', amount: 1000 }] });
    check('greedy pro pizza par bet band (bonus hai)', r.status === 400);
    r = await call('POST', '/api/games/greedy_pro/bets',
      { selections: [{ outcome: 'galat', amount: 1000 }] });
    check('greedy pro galat item band', r.status === 400);
    // Greedy Lion (HTML convert): 8 booth + Salad/Pizza bonus,
    // bet par server coin, jackpot bet par nahi, bonus par band.
    r = await call('GET', '/api/games/greedy_lion/current');
    const glCoin = r.json.balance.coin;
    const glJackpot = r.json.jackpotPool;
    if (r.json.phase === 'betting') {
      r = await call('POST', '/api/games/greedy_lion/bets',
        { selections: [{ outcome: 'corn', amount: 3000 },
          { outcome: 'pizza', amount: 3000 }] });
      check('greedy lion bet coin kata, bet par jackpot 25% nahi judta',
        r.json.ok === true && r.json.balance.coin === glCoin - 6000 &&
        r.json.jackpotPool === glJackpot);
      r = await call('GET', '/api/games/greedy_lion/current');
      check('greedy lion mere bet dikhe',
        r.json.myBets.corn === 3000 && r.json.myBets.pizza === 3000);
    } else {
      r = await call('POST', '/api/games/greedy_lion/bets',
        { selections: [{ outcome: 'corn', amount: 3000 }] });
      check('greedy lion bet band samay coin nahi kata', r.status === 400);
    }
    r = await call('POST', '/api/games/greedy_lion/bets',
      { selections: [{ outcome: 'salad', amount: 3000 }] });
    check('greedy lion salad par bet band (bonus hai)', r.status === 400);
    r = await call('POST', '/api/games/greedy_lion/bets',
      { selections: [{ outcome: 'galat', amount: 3000 }] });
    check('greedy lion galat item band', r.status === 400);
    // Bounty Racing (HTML convert): 10 car zone, bet par server
    // coin, jackpot bet par nahi, galat item band, OFF par band.
    r = await call('GET', '/api/games/bounty_racing/current');
    check('bounty racing 10 zone + history + jackpot mila',
      r.json.rules.items.length === 10 &&
      r.json.rules.items[0].id === 'vw' &&
      r.json.rules.items[0].multiplier === 2 &&
      r.json.rules.items[6].id === 'bugatti' &&
      r.json.rules.items[6].multiplier === 100 &&
      r.json.history.length === 10 &&
      typeof r.json.jackpotPool === 'number' && !!r.json.phase);
    const brCoin = r.json.balance.coin;
    const brJackpot = r.json.jackpotPool;
    if (r.json.phase === 'betting') {
      r = await call('POST', '/api/games/bounty_racing/bets',
        { selections: [{ outcome: 'vw', amount: 3000 },
          { outcome: 'bugatti', amount: 2000 }] });
      check('bounty racing bet coin kata, bet par jackpot 20% nahi judta',
        r.json.ok === true && r.json.balance.coin === brCoin - 5000 &&
        r.json.jackpotPool === brJackpot);
      r = await call('GET', '/api/games/bounty_racing/current');
      check('bounty racing mere bet dikhe',
        r.json.myBets.vw === 3000 && r.json.myBets.bugatti === 2000);
    } else {
      r = await call('POST', '/api/games/bounty_racing/bets',
        { selections: [{ outcome: 'vw', amount: 3000 }] });
      check('bounty racing bet band samay coin nahi kata', r.status === 400);
    }
    r = await call('POST', '/api/games/bounty_racing/bets',
      { selections: [{ outcome: 'galat', amount: 3000 }] });
    check('bounty racing galat item band', r.status === 400);
    r = await call('GET', '/api/admin/games', null, AK);
    check('bounty racing admin control apne aap bana',
      r.json.some((g) => g.id === 'bounty_racing' &&
        g.items.length === 10));
    await call('PATCH', '/api/admin/games/bounty_racing',
      { enabled: false }, AK);
    r = await call('GET', '/api/games/bounty_racing/current');
    check('bounty racing admin OFF par game band', r.status === 403);
    await call('PATCH', '/api/admin/games/bounty_racing',
      { enabled: true }, AK);
    // GAME RECORDS: chaaro game 15 round, result+winner DP+win,
    // spinning round ka result records me pehle nahi.
    for (const gid of ['food_wheel', 'greedy_pro', 'greedy_lion',
      'bounty_racing']) {
      r = await call('GET', `/api/games/${gid}/current`);
      const recs = r.json.records || [];
      check(`${gid} records 15 round winner DP win ke sath`,
        recs.length === 15 &&
        recs.every((x) => x.round && x.winner &&
          typeof x.winnerName === 'string' &&
          typeof x.winnerAvatarUrl === 'string' &&
          typeof x.win === 'number') &&
        recs[0].round === (r.json.phase === 'result'
          ? r.json.round : r.json.round - 1) &&
        Array.isArray(r.json.biggestWinners) &&
        typeof r.json.biggestRound === 'number');
    }
    r = await call('POST', '/api/admin/games', { name: 'Greedy Panda' }, AK);
    check('admin se add game control bana', r.json.id === 'greedy_panda');
    r = await call('GET', '/api/me');
    check('apni ID par email aata hai backup pehchan ke liye',
      r.json.user.email === 'test@gmail.com');
    const savedDb = JSON.parse(fs.readFileSync(DB, 'utf8'));
    check('profile details turant file me save',
      savedDb.users[0].handle === 'rosehart' &&
      savedDb.games.some((g) => g.id === 'greedy_tiger'));
    r = await call('POST', '/api/agency/transfer',
      { userId: 'FC1002', amount: 100 });
    check('agency na ho to transfer band', r.status === 403);
    r = await call('POST', `/api/admin/users/${user.id}/make-agency`,
      { agencyName: 'Test Agency' }, AK);
    check('admin ne agency banaya', r.json.user.isAgency === true);
    r = await call('GET', '/api/me');
    check('app me agency dikha', r.json.user.isAgency === true);
    const coinBefore = r.json.balance.coin;
    r = await call('POST', '/api/agency/transfer',
      { userId: 'FC1002', amount: 1000 });
    check('agency coin transfer hua kata',
      r.json.ok === true && r.json.balance.coin === coinBefore - 1000);
    r = await call('GET', '/api/admin/agencies', null, AK);
    check('admin agency list + transfer record',
      r.json.agencies.length === 1 && r.json.transfers.length === 1);
    r = await call('POST', '/api/admin/gmail-unlock',
      { email: 'test@gmail.com' }, AK);
    check('gmail lock hata', r.json.ok === true &&
      r.json.oldFunId === 'FC1001');
    r = await call('GET', '/api/admin/users', null, AK);
    check('purane account se gmail hata',
      r.json.find((u) => u.funId === 'FC1001').email === '');
    r = await call('GET', '/api/admin/user-lookup?q=FC1002', null, AK);
    check('coin dalna lookup naam dp wallet',
      r.json.user.name === 'Guest User' && 'avatarUrl' in r.json.user &&
      typeof r.json.user.balance.coin === 'number');
    r = await call('GET', '/api/admin/user-lookup?q=FC9999', null, AK);
    check('coin dalna lookup galat id 404', r.status === 404);
    r = await call('POST', '/api/admin/wallet/adjust',
      { userId: 'FC1002', amount: 500, reason: 'Test coin' }, AK);
    check('coin dalna jawab me naam dp',
      r.json.user.name === 'Guest User' && 'avatarUrl' in r.json.user);
    r = await call('POST', '/api/admin/banners',
      { title: 'Mega Event', subtitle: 'Aaj raat',
        details: 'Pura details: inaam 10000 coin, raat 9 baje.',
        action: 'event', active: true }, AK);
    check('event banner bana details ke sath',
      r.status === 201 && r.json.details.includes('Pura details'));
    r = await call('GET', '/api/announcements');
    check('event inbox official me pura details',
      JSON.stringify(r.json).includes('Pura details'));
    r = await call('GET', `/api/rooms/${roomId}/seats`);
    check('room me 14 seat host cohost 12 guest',
      Array.isArray(r.json) && r.json.length === 14);
    r = await call('GET', '/api/admin/dashboard', null, { 'X-Admin-Key': 'galat' });
    check('galat admin key band', r.status === 401);

    // ---------- Security system tests (2026-12-24) ----------
    const noAuth = { Authorization: '' };
    r = await call('POST', '/api/gifts/send',
      { receiverId: 'guest-1', giftId: 'gift:rose', qty: 1 }, noAuth);
    check('security guest gift band', r.status === 401);
    r = await call('GET', '/api/me', null, { Authorization: 'Bearer galat.token.yaha' });
    check('security nakli token band', r.status === 401);
    const expBody = b64u(JSON.stringify({ sub: user.id, exp: 1000 }));
    const expSig = crypto.createHmac('sha256', SECRET)
      .update(`${head}.${expBody}`).digest('base64url');
    r = await call('GET', '/api/me', null,
      { Authorization: `Bearer ${head}.${expBody}.${expSig}` });
    check('security expired token band', r.status === 401);
    r = await call('POST', '/api/admin/wallet/adjust',
      { userId: 'FC1002', amount: 100 }, AK);
    check('security admin coin bina reason band', r.status === 400);
    r = await call('POST', '/api/admin/wallet/adjust',
      { userId: 'FC1002', amount: -999999999, reason: 'test' }, AK);
    check('security negative balance band', r.status === 400);
    r = await call('POST', '/api/admin/wallet/adjust',
      { userId: 'FC1002', amount: 100, reason: 'mod test' },
      { 'X-Admin-Key': 'test-mod' });
    check('security moderator coin nahi de sakta', r.status === 403);
    r = await call('GET', '/api/admin/reports', null,
      { 'X-Admin-Key': 'test-mod' });
    check('security moderator report dekh sakta', r.status === 200);
    r = await call('GET', '/api/me/wallet/transactions');
    check('security apni wallet history dikhi',
      Array.isArray(r.json.items) && r.json.items.length > 0 &&
      r.json.items.every((t) => t.userId === user.id));
    const balBeforeDup = (await call('GET', '/api/me/wallet')).json.coin;
    const dupHeaders = { 'Idempotency-Key': 'security-dup-1' };
    r = await call('POST', '/api/gifts/send',
      { receiverId: 'guest-1', giftId: 'gift:rose', qty: 1 }, dupHeaders);
    const dupFirst = r.json.balance.coin;
    r = await call('POST', '/api/gifts/send',
      { receiverId: 'guest-1', giftId: 'gift:rose', qty: 1 }, dupHeaders);
    check('security duplicate gift dobara coin nahi kata',
      dupFirst === balBeforeDup - 20000 && r.json.balance.coin === dupFirst);
    r = await call('PATCH', '/api/me/profile',
      { userId: 'guest-1', displayName: 'Hacked Name' });
    const guestAfter = await call('GET', '/api/users/guest-1');
    check('security dusre ka profile edit band (IDOR)',
      guestAfter.json.name === 'Guest User');
    r = await call('GET', '/api/admin/audit-logs', null, AK);
    check('security admin audit log + alert record',
      Array.isArray(r.json.items) && r.json.items.length > 0 &&
      Array.isArray(r.json.alerts));
    const guestBody = b64u(JSON.stringify({
      sub: 'guest-1', sid: 'sess-guest',
      exp: Math.floor(Date.now() / 1000) + 3600,
    }));
    const guestSig = crypto.createHmac('sha256', SECRET)
      .update(`${head}.${guestBody}`).digest('base64url');
    const guestAuth = { Authorization: `Bearer ${head}.${guestBody}.${guestSig}` };
    r = await call('GET', '/api/me', null, guestAuth);
    check('security session token chala', r.status === 200);
    r = await call('POST', '/api/auth/logout', {}, guestAuth);
    check('security logout ho gaya', r.json.ok === true);
    r = await call('GET', '/api/me', null, guestAuth);
    check('security logout ke baad purana token band', r.status === 401);

    // ---------- Account rules tests (2026-12-24) ----------
    r = await call('PATCH', '/api/me/profile', { handle: 'rosehart' });
    check('account wahi username dobara chal gaya',
      r.json.user.handle === 'rosehart');
    r = await call('PATCH', '/api/me/profile', { handle: 'partner_two' });
    check('account username 15 din se pehle band', r.status === 400);
    r = await call('PATCH', '/api/me/profile', { email: 'new@gmail.com' });
    check('account email user khud nahi badal sakta', r.status === 403);
    r = await call('POST', '/api/admin/email-change',
      { userId: 'FC1002', newEmail: 'guest-new@gmail.com' }, AK);
    check('account email change bina wajah band', r.status === 400);
    r = await call('POST', '/api/admin/email-change',
      { userId: 'FC1002', newEmail: 'guest-new@gmail.com',
        reason: 'ownership verified' }, AK);
    check('account email official team ne badla', r.status === 200);
    // Fun ID change (point 25, 2026-12-25): Admin ID badle,
    // purani ID alias rahe, room/invite/ledger na tootein.
    // Test ke baad ID wapas FC1001 kar di jati hai.
    r = await call('POST', '/api/admin/fun-id-change',
      { funId: 'FC1001', newFunId: 'FC9001' }, AK);
    check('id change bina wajah band', r.status === 400);
    r = await call('POST', '/api/admin/fun-id-change',
      { funId: 'FC1001', newFunId: 'XYZ123', reason: 'test' }, AK);
    check('id change galat format band', r.status === 400);
    r = await call('POST', '/api/admin/fun-id-change',
      { funId: 'FC1001', newFunId: 'FC1002', reason: 'test' }, AK);
    check('id change dusre ki ID band', r.status === 400);
    r = await call('GET', '/api/admin/rooms', null, AK);
    const roomCode = r.json[0] && r.json[0].publicCode;
    r = await call('POST', '/api/admin/fun-id-change',
      { funId: 'FC1001', newFunId: roomCode, reason: 'test' }, AK);
    check('id change room wali ID band', r.status === 400);
    r = await call('POST', '/api/admin/fun-id-change',
      { funId: 'FC1001', newFunId: 'FC9001', reason: 'test' },
      { 'X-Admin-Key': 'test-mod' });
    check('id change moderator nahi kar sakta', r.status === 403);
    r = await call('GET', '/api/me');
    const coinBeforeIdChange = r.json.balance.coin;
    r = await call('POST', '/api/admin/fun-id-change',
      { funId: 'FC1001', newFunId: 'fc9001', reason: 'khaas ID test' }, AK);
    check('admin ne Fun ID FC1001 se FC9001 ki, ledger+invite update',
      r.status === 200 && r.json.oldFunId === 'FC1001' &&
      r.json.newFunId === 'FC9001' &&
      r.json.previousFunIds.includes('FC1001') &&
      r.json.updated.walletTx > 0 && r.json.updated.inviteRecords >= 1);
    r = await call('GET', '/api/me');
    check('nayi ID profile+invite link me, coin waisa hi',
      r.json.user.funId === 'FC9001' &&
      r.json.user.previousFunIds.includes('FC1001') &&
      r.json.user.inviteLink.includes('/invite?code=FC9001') &&
      r.json.balance.coin === coinBeforeIdChange);
    r = await call('GET', '/api/admin/user-lookup?q=FC1001', null, AK);
    check('purani ID search se wahi user nayi ID ke sath mila',
      r.json.user.id === 'user-1' && r.json.user.funId === 'FC9001');
    r = await call('GET', '/api/admin/rooms', null, AK);
    check('id change ke baad room host wahi raha',
      r.json.some((room) => room.id === roomId &&
        room.hostId === 'user-1'));
    r = await call('GET',
      '/api/admin/wallet/transactions?q=FC9001', null, AK);
    check('ledger record nayi ID par aa gaye',
      r.json.items.length > 0 &&
      r.json.items.every((t) => t.funId === 'FC9001'));
    r = await call('GET', '/api/admin/audit-logs', null, AK);
    check('id change audit log me wajah ke sath',
      r.json.items.some((a) => a.action === 'fun_id_change' &&
        a.oldValue === 'FC1001' && a.newValue &&
        a.newValue.funId === 'FC9001' &&
        a.newValue.reason === 'khaas ID test'));
    r = await call('POST', '/api/admin/fun-id-change',
      { funId: 'FC8888', newFunId: 'FC1001', reason: 'test' }, AK);
    check('purani ID dusre user ko nahi milti', r.status === 400);
    r = await call('POST', '/api/admin/fun-id-change',
      { funId: 'FC9001', newFunId: 'FC1001', reason: 'test wapas' }, AK);
    check('apni purani ID par wapas ho gaya',
      r.status === 200 && r.json.newFunId === 'FC1001' &&
      r.json.previousFunIds.includes('FC9001'));
    r = await call('GET', '/api/me');
    check('wapas FC1001 profile+invite link me',
      r.json.user.funId === 'FC1001' &&
      r.json.user.inviteLink.includes('/invite?code=FC1001'));
    r = await call('POST', '/api/admin/users/guest-1/ban',
      { durationHours: 24, reason: 'test temporary' }, AK);
    check('account temporary ban status',
      r.json.status === 'temporarily_suspended');
    r = await call('POST', '/api/gifts/send',
      { receiverId: 'guest-1', giftId: 'gift:rose', qty: 1 });
    check('account main user gift bhej sakta hai (ban dusre par hai)',
      r.status === 200);
    r = await call('POST', '/api/admin/users/guest-1/unban', {}, AK);
    check('account unban par status active', r.json.status === 'active');
    r = await call('POST', '/api/admin/device-ban',
      { deviceId: 'bad-device-1', reason: 'test' }, AK);
    check('account device ban laga', r.json.deviceBanned === true);
    r = await call('POST', '/api/admin/device-ban',
      { deviceId: 'bad-device-1', banned: false }, AK);
    check('account device unban hua', r.json.deviceBanned === false);
    r = await call('GET', '/api/me');
    check('account status active + creation time record',
      r.json.user.status === 'active' && !!r.json.user.createdAt);
    r = await call('POST', '/api/me/delete-account', {},
      { Authorization: '' });
    check('account guest delete nahi kar sakta', r.status === 401);
    // ---------- Profile & Privacy tests (2026-12-24) ----------
    const gBody2 = b64u(JSON.stringify({
      sub: 'guest-1', exp: Math.floor(Date.now() / 1000) + 3600,
    }));
    const gSig2 = crypto.createHmac('sha256', SECRET)
      .update(`${head}.${gBody2}`).digest('base64url');
    const guestAuth2 = { Authorization: `Bearer ${head}.${gBody2}.${gSig2}` };
    const noAuthP = { Authorization: '' };
    r = await call('PATCH', '/api/me/profile', {
      gender: 'Female', birthday: '2000-01-15', country: 'India',
      language: 'Hindi',
      privacy: { showBirthday: false, showAge: false },
    });
    check('profile gender birthday country language save',
      r.json.user.gender === 'Female' && r.json.user.country === 'India' &&
      r.json.user.language === 'Hindi' && r.json.user.age >= 24);
    r = await call('GET', '/api/users/user-1', null, noAuthP);
    check('profile hidden birthday age API se bhi nahi',
      r.json.birthday === '' && r.json.age === null &&
      r.json.gender === 'Female' && r.json.country === 'India');
    r = await call('PATCH', '/api/me/profile',
      { bio: 'visit www.example.com' });
    check('profile bio link band', r.status === 400);
    r = await call('PATCH', '/api/me/profile', { avatarUrl: '' });
    check('profile DP remove default', r.json.user.avatarUrl === '');
    r = await call('PATCH', '/api/me/profile',
      { avatarUrl: 'data:image/png;base64,iVBORw0KGgo=', coverUrl: '' });
    check('profile DP wapas + background remove',
      r.json.user.avatarUrl.startsWith('data:image/') &&
      r.json.user.coverUrl === '');
    r = await call('PATCH', '/api/me/profile',
      { privacy: { locked: true } });
    check('profile locked on', r.json.user.privacy.locked === true);
    r = await call('POST', '/api/inbox/user-1',
      { body: 'hello locked' }, guestAuth2);
    check('locked profile bina mutual message band', r.status === 403);
    r = await call('POST', '/api/users/user-1/follow', {}, guestAuth2);
    check('locked profile follow request gaya, seedha follow nahi',
      r.json.requested === true && !r.json.following);
    r = await call('GET', '/api/users/user-1', null, guestAuth2);
    check('locked profile private bio dusre ko nahi',
      r.json.bio === '' && r.json.followRequested === true);
    r = await call('GET', '/api/me/follow-requests');
    check('follow request list owner ko dikhi',
      r.json.items.some((x) => x.user.id === 'guest-1'));
    r = await call('POST', '/api/me/follow-requests/guest-1/reject', {});
    check('follow request reject', r.json.ok === true);
    r = await call('GET', '/api/users/user-1', null, guestAuth2);
    check('reject ke baad follow nahi, request bhi gayi',
      r.json.isFollowing === false && r.json.followRequested === false);
    r = await call('POST', '/api/me/follow-requests/guest-1/reject', {});
    check('reject dobara nahi hota (request nahi mili)', r.status === 404);
    r = await call('GET', '/api/me/follow-requests');
    check('reject ke baad request list khali',
      !r.json.items.some((x) => x.user.id === 'guest-1'));
    r = await call('POST', '/api/users/user-1/follow', {}, guestAuth2);
    r = await call('POST', '/api/me/follow-requests/guest-1/accept', {});
    check('follow request accept', r.json.ok === true);
    r = await call('POST', '/api/me/follow-requests/guest-1/accept', {});
    check('accept dobara nahi hota (request nahi mili)', r.status === 404);
    r = await call('GET', '/api/me/follow-requests', null, guestAuth2);
    check('dusre ki request list me apni request nahi dikhti',
      !r.json.items.some((x) => x.user.id === 'user-1'));
    r = await call('GET', '/api/users/user-1', null, guestAuth2);
    check('accept ke baad bhi mutual bina private band',
      r.json.bio === '' && r.json.isFollowing === true);
    r = await call('POST', '/api/users/guest-1/follow', {});
    r = await call('GET', '/api/users/user-1', null, guestAuth2);
    check('mutual follow par private dikha, hidden age phir bhi nahi',
      r.json.bio !== '' && r.json.age === null && r.json.isMutual === true);
    r = await call('PATCH', '/api/me/profile',
      { privacy: { locked: false } });
    r = await call('POST', '/api/users/guest-1/block', {});
    check('block ho gaya', r.json.ok === true);
    r = await call('POST', '/api/users/user-1/follow', {}, guestAuth2);
    check('blocked user follow nahi kar sakta', r.status === 403);
    r = await call('POST', '/api/inbox/user-1',
      { body: 'blocked msg' }, guestAuth2);
    check('blocked user message nahi bhej sakta', r.status === 403);
    r = await call('POST', '/api/users/guest-1/unblock', {});
    r = await call('GET', '/api/users/user-1', null, guestAuth2);
    check('unblock par follow apne aap wapas nahi',
      r.json.isFollowing === false);
    r = await call('POST', '/api/inbox/user-1',
      { body: 'hello unknown' }, guestAuth2);
    check('public profile message unknown state me gaya',
      r.status === 201 && r.json.state === 'unknown');
    r = await call('GET', '/api/inbox');
    check('inbox me unknown conversation dikhi',
      r.json.some((x) => x.peerId === 'guest-1' && x.state === 'unknown'));
    r = await call('POST', '/api/inbox/guest-1/accept', {});
    check('owner accept par conversation normal',
      r.json.state === 'accepted');
    r = await call('POST', '/api/users/guest-1/report',
      { category: 'Spam', reason: 'spam test' });
    check('report category ke sath gaya', r.json.ok === true);
    r = await call('GET', '/api/admin/reports', null, AK);
    check('report admin panel pahuncha',
      r.json.some((x) => x.category === 'Spam' &&
        x.targetId === 'guest-1'));
    const pngPhoto = 'data:image/png;base64,' +
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';
    r = await call('POST', '/api/users/guest-1/report',
      { category: 'Harassment', reason: 'photo saboot', photo: pngPhoto });
    check('report photo saboot ke sath gaya, jawab me photo wapas nahi',
      r.json.ok === true && r.json.hasPhoto === true && !r.json.photo);
    r = await call('GET', '/api/admin/reports', null, AK);
    check('admin reports me photo dikha',
      r.json.some((x) => x.hasPhoto === true && x.photo === pngPhoto &&
        x.targetName.includes('Guest')));
    r = await call('GET', '/api/admin/reports', null,
      { Authorization: 'Bearer nakli' });
    check('bina admin key photo wali report nahi khulti',
      r.status !== 200);
    r = await call('POST', '/api/users/guest-1/report',
      { category: 'Spam', photo: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' });
    check('report gif photo band (sirf jpeg/png/webp)', r.status === 400);
    r = await call('POST', '/api/users/guest-1/report',
      { category: 'Spam', photo: 'data:image/png;base64,' +
        Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]).toString('base64') });
    check('report nakli type wali photo band (magic check)',
      r.status === 400);
    const bigPhoto = 'data:image/png;base64,' + Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(1500001),
    ]).toString('base64');
    r = await call('POST', '/api/users/guest-1/report',
      { category: 'Spam', photo: bigPhoto });
    check('report 1.5MB se badi photo band', r.status === 400);
    r = await call('GET', '/api/users/guest-1', null, noAuthP);
    check('badge server se mila gift coin par',
      ['10K','20K','50K','70K','100K'].includes(r.json.badge) &&
      !!r.json.badgeColor);
    r = await call('PATCH', '/api/me/profile',
      { privacy: { showGifts: false } }, guestAuth2);
    r = await call('GET', '/api/users/guest-1/received-gifts');
    check('gift display hide par dusre ko nahi', r.status === 403);
    r = await call('PATCH', '/api/me/profile',
      { privacy: { showGifts: true } }, guestAuth2);
    r = await call('GET', '/api/users/guest-1/received-gifts');
    check('gift display show par asli count',
      Array.isArray(r.json) && r.json.length > 0);
    r = await call('GET', '/api/me');
    check('profile followers following count server se',
      typeof r.json.user.followersCount === 'number' &&
      typeof r.json.user.followingCount === 'number');

    // ---------- Chatroom management tests (2026-12-24) ----------
    r = await call('POST', '/api/rooms', { name: 'Dusra Room' });
    check('chatroom ek ID dusra room nahi, wahi room mila',
      r.json.room.id === roomId);
    r = await call('POST', `/api/rooms/${roomId}/staff/moderators`,
      { userId: 'guest-1' }, guestAuth2);
    check('chatroom moderator sirf owner lagayega', r.status === 403);
    r = await call('POST', `/api/rooms/${roomId}/staff/moderators`,
      { userId: 'guest-1' });
    check('chatroom moderator laga', r.json.moderators.includes('guest-1'));
    r = await call('PATCH', `/api/rooms/${roomId}/settings`,
      { name: 'Hacked Room' }, guestAuth2);
    check('chatroom settings sirf owner badlega', r.status === 403);
    r = await call('POST', `/api/music/rooms/${roomId}/control`,
      { action: 'play' }, guestAuth2);
    check('chatroom music moderator nahi, owner/cohost hi', r.status === 403);
    r = await call('POST', `/api/rooms/${roomId}/staff/cohosts`,
      { userId: 'guest-1' });
    check('chatroom cohost laga moderator se hata',
      r.json.cohosts.includes('guest-1') &&
      !r.json.moderators.includes('guest-1'));
    r = await call('POST', `/api/music/rooms/${roomId}/control`,
      { action: 'play' }, guestAuth2);
    check('chatroom music cohost chala sakta', r.status === 200);
    r = await call('POST', `/api/rooms/${roomId}/staff/cohosts/remove`,
      { userId: 'guest-1' });
    check('chatroom cohost hataya', !r.json.cohosts.includes('guest-1'));
    // Staff mute: khud unmute band.
    await call('POST', `/api/rooms/${roomId}/seats/3/assign`,
      { userId: 'guest-1' });
    await call('POST', `/api/rooms/${roomId}/mute`,
      { userId: 'guest-1', muted: true });
    r = await call('POST', `/api/rooms/${roomId}/mute`,
      { muted: false }, guestAuth2);
    check('chatroom staff mute khud unmute band', r.status === 403);
    r = await call('POST', `/api/rooms/${roomId}/mute`,
      { userId: 'guest-1', muted: false });
    check('chatroom staff unmute kar sakta', r.status === 200);
    // Bina seat gift band, coin nahi katega.
    await call('POST', `/api/rooms/${roomId}/seats/3/remove`, {});
    const balNoSeat = (await call('GET', '/api/me/wallet')).json.coin;
    r = await call('POST', '/api/gifts/send', {
      receiverId: 'guest-1', giftId: 'gift:rose', qty: 1, roomId,
    });
    const balAfterNoSeat = (await call('GET', '/api/me/wallet')).json.coin;
    check('chatroom bina seat gift band coin nahi kata',
      r.status === 403 && balAfterNoSeat === balNoSeat);
    // Control team seat par na ho to seat lock (backend).
    await call('POST', `/api/rooms/${roomId}/join`, {}, guestAuth2);
    await call('POST', `/api/rooms/${roomId}/leave`, {});
    r = await call('GET', `/api/rooms/${roomId}/control`, null, guestAuth2);
    check('chatroom control team na ho seat lock dikha',
      r.json.seatsLocked === true);
    r = await call('POST', `/api/rooms/${roomId}/seats/4`, {}, guestAuth2);
    check('chatroom seat lock par normal user seat nahi lega',
      r.status === 403);
    await call('POST', `/api/rooms/${roomId}/join`, {});
    r = await call('POST', `/api/rooms/${roomId}/seats/4`, {}, guestAuth2);
    check('chatroom owner wapas aate hi seat khuli', r.status === 200);
    // Pehla gift aa chuka: room permanent, delete band.
    r = await call('DELETE', `/api/rooms/${roomId}`);
    check('chatroom gift ke baad room permanent delete band',
      r.status === 403);
    // Ban sirf usi room me, unban sirf owner.
    r = await call('POST', `/api/rooms/${roomId}/ban`,
      { userId: 'guest-1', reason: 'test' });
    check('chatroom room ban laga', r.json.ok === true);
    r = await call('POST', `/api/rooms/${roomId}/join`, {}, guestAuth2);
    check('chatroom ban user dobara entry band', r.status === 403);
    r = await call('POST', `/api/rooms/${roomId}/unban`,
      { userId: 'guest-1' }, guestAuth2);
    check('chatroom unban sirf owner karega', r.status === 403);
    r = await call('POST', `/api/rooms/${roomId}/unban`,
      { userId: 'guest-1' });
    check('chatroom owner unban kar sakta', r.json.ok === true);
    // Bina gift wala room delete ho sakta hai.
    r = await call('POST', '/api/rooms', { name: 'Guest Room' },
      guestAuth2);
    const guestRoomId = r.json.room.id;
    r = await call('DELETE', `/api/rooms/${guestRoomId}`, null, guestAuth2);
    check('chatroom bina gift room delete ho gaya', r.json.ok === true);
    // Coin-Gems-Lucky system (2026-12-24)
    r = await call('GET', '/api/me/wallet');
    check('wallet coin+gems+totals+conversion rate',
      typeof r.json.coin === 'number' && typeof r.json.gems === 'number' &&
      r.json.conversion.gems === 1000000 &&
      r.json.conversion.coins === 600000 &&
      r.json.gemsClaimStep === 0 &&
      r.json.luckyGiftEnabled === false);
    // Earn Gems naya hisaab (2026-12-25): 1000K Gems = 600K Coin,
    // claim ek ke baad ek, ho gaya to dobara nahi.
    if (r.json.gems < 1000000) {
      await call('POST', '/api/admin/wallet/adjust', {
        userId: user.funId, amount: 200000, reason: 'gems test',
      }, { 'X-Admin-Key': 'test-admin' });
      await call('POST', '/api/gifts/send', {
        receiverId: user.id, giftId: 'gift:castle', qty: 2, roomId,
      });
      r = await call('GET', '/api/me/wallet');
    }
    const gemsBefore = r.json.gems;
    const coinBeforeConv = r.json.coin;
    r = await call('POST', '/api/me/wallet/convert-gems',
      { gems: 100000 }, { 'Idempotency-Key': 'conv-test-old' });
    check('purana 100K gems claim band', r.status === 400);
    r = await call('POST', '/api/me/wallet/convert-gems',
      { gems: 1000000 }, { 'Idempotency-Key': 'conv-test-1' });
    check('gems conversion 1000K gems = 600K coin',
      r.json.ok === true && r.json.coinsAdded === 600000 &&
      r.json.gemsClaimStep === 1 &&
      r.json.balance.gems === gemsBefore - 1000000 &&
      r.json.balance.coin === coinBeforeConv + 600000);
    r = await call('POST', '/api/me/wallet/convert-gems',
      { gems: 1000000 }, { 'Idempotency-Key': 'conv-test-1' });
    check('duplicate conversion dobara coin nahi',
      r.json.balance.coin === coinBeforeConv + 600000);
    r = await call('POST', '/api/me/wallet/convert-gems',
      { gems: 1000000 }, { 'Idempotency-Key': 'conv-test-2' });
    check('claim ho gaya milestone dobara nahi, agla 2000K',
      r.status === 400);
    r = await call('POST', '/api/gifts/send', {
      receiverId: user.id, giftId: 'gift:rose', qty: 1, roomId,
      lucky: true,
    });
    check('lucky probability set nahi to lucky band coin nahi kata',
      r.status === 403);
    // Lucky Gift 30 catalog (user 2026-12-25): chote 10
    // 1,000-10,000, luxury 20 20,000-100,000, photo server se.
    r = await call('GET', '/api/gifts');
    const luckyCat = (Array.isArray(r.json) ? r.json : [])
      .filter((g) => String(g.category || '').startsWith('lucky_'));
    const luckyNormal = luckyCat.filter((g) => g.category === 'lucky_normal');
    const luckyLuxury = luckyCat.filter((g) => g.category === 'lucky_luxury');
    check('lucky catalog 30 server se load', luckyCat.length === 30 &&
      luckyNormal.length === 10 && luckyLuxury.length === 20);
    check('lucky chote price 1000 se 10000',
      Math.min(...luckyNormal.map((g) => g.priceCoin)) === 1000 &&
      Math.max(...luckyNormal.map((g) => g.priceCoin)) === 10000);
    check('lucky luxury price 20000 se 100000',
      Math.min(...luckyLuxury.map((g) => g.priceCoin)) === 20000 &&
      Math.max(...luckyLuxury.map((g) => g.priceCoin)) === 100000);
    check('lucky photo server asset_url', luckyCat.every((g) =>
      String(g.asset_url || '').includes('/assets/gifts_lucky/')));
    const coinBeforeLuckyCat = (await call('GET', '/api/me/wallet')).json.coin;
    r = await call('POST', '/api/gifts/send', {
      receiverId: user.id, giftId: 'gift:lucky_clover_coin', qty: 1, roomId,
    });
    check('lucky gift probability bina band, coin nahi kata',
      r.status === 403 &&
      (await call('GET', '/api/me/wallet')).json.coin === coinBeforeLuckyCat);
    r = await call('POST', '/api/admin/lucky-gift', {
      enabled: true,
      probabilities: { p10: 20, p20: 10, p30: 10, p40: 10, p50: 10,
        p60: 10, p70: 10, p80: 5, p90: 3, p100: 3,
        x2: 5, x3: 3, x5: 1 },
    }, { 'X-Admin-Key': 'test-admin' });
    check('admin lucky probability set multiplier 9 percent',
      r.json.ok === true);
    r = await call('POST', '/api/admin/lucky-gift', {
      enabled: true,
      probabilities: { p10: 100, p20: 0, p30: 0, p40: 0, p50: 0,
        p60: 0, p70: 0, p80: 0, p90: 0, p100: 0,
        x2: 0, x3: 0, x5: 0 },
    }, { 'X-Admin-Key': 'test-admin' });
    check('multiplier 8-10 se bahar probability band', r.status === 400);
    const coinBeforeLucky = (await call('GET', '/api/me/wallet')).json.coin;
    r = await call('POST', '/api/gifts/send', {
      receiverId: user.id, giftId: 'gift:rose', qty: 1, roomId,
      lucky: true, result: 'x5',
    });
    check('client lucky result bhejna band tamper',
      r.status === 400 &&
      (await call('GET', '/api/me/wallet')).json.coin === coinBeforeLucky);
    r = await call('POST', '/api/gifts/send', {
      receiverId: user.id, giftId: 'gift:rose', qty: 1, roomId,
      lucky: true,
    }, { 'Idempotency-Key': 'lucky-test-1' });
    const luckyBal = r.json.balance.coin;
    check('self lucky gift server result formula sahi',
      r.json.lucky === true && !!r.json.luckyResult &&
      (r.json.luckyResult[0] === 'x'
        ? r.json.gemsCredit === 0
        : r.json.gemsCredit === (20000 - r.json.returnedCoins) * 10) &&
      luckyBal === coinBeforeLucky - 20000 + r.json.returnedCoins);
    r = await call('POST', '/api/gifts/send', {
      receiverId: user.id, giftId: 'gift:rose', qty: 1, roomId,
      lucky: true,
    }, { 'Idempotency-Key': 'lucky-test-1' });
    check('duplicate lucky dobara payout nahi',
      r.json.balance.coin === luckyBal);
    // Lucky gift battle me lage to ID par pura gift coin
    // (20,000) dikhega, lucky return kitna bhi aaye.
    r = await call('POST', `/api/rooms/${roomId}/battles`,
      { mode: 'team', teamSize: 2, durationMinutes: 2 });
    const luckyBattleId = r.json.battle.id;
    r = await call('POST', '/api/gifts/send', {
      receiverId: user.id, giftId: 'gift:rose', qty: 1, roomId,
      lucky: true,
    });
    check('lucky gift battle received pura 20000 coin',
      r.json.battleReceivedCoin === 20000);
    r = await call('GET', `/api/rooms/${roomId}/battles/active`);
    check('lucky received ID par server hisaab me hai',
      (r.json.battle.receivedByUser || [])
        .find((x) => x.userId === user.id).coin === 20000);
    await call('POST',
      `/api/rooms/${roomId}/battles/${luckyBattleId}/settle`, {});
    r = await call('GET', '/api/me/wallet/transactions');
    check('ledger me SELF_GIFT GEMS_CONVERSION SELF_LUCKY_GIFT record',
      ['SELF_GIFT', 'GEMS_CONVERSION', 'SELF_LUCKY_GIFT']
        .every((t) => r.json.items.some((x) => x.type === t &&
          x.status === 'SUCCESS')));
    r = await call('POST', '/api/me/wallet/play-purchase',
      { productId: 'coins_100' });
    check('play billing abhi active nahi coin nahi mila', r.status === 501);
    // Same Gmail recovery (2026-12-24 defect): server data udne par
    // khali nayi ID par signed snapshot se purani ID/DP/Coin wapas.
    const fBody = b64u(JSON.stringify({
      sub: 'fresh-1', exp: Math.floor(Date.now() / 1000) + 3600,
    }));
    const fSig = crypto.createHmac('sha256', SECRET)
      .update(`${head}.${fBody}`).digest('base64url');
    const freshAuth = { Authorization: `Bearer ${head}.${fBody}.${fSig}` };
    const snapPayload = {
      v: 1, email: 'fresh@gmail.com', sub: 'g-fresh', funId: 'FC1007',
      name: 'Purana Naam', handle: 'purana_handle', bio: 'purani bio',
      avatarUrl: 'https://example.com/dp.png', coverUrl: '',
      coin: 75000, diamond: 0, gems: 5000, iat: Date.now(),
    };
    const snapBody = b64u(JSON.stringify(snapPayload));
    const snapSig = crypto.createHmac('sha256', SECRET)
      .update(`snapshot.${snapBody}`).digest('base64url');
    const snap = `${snapBody}.${snapSig}`;
    r = await call('POST', '/api/me/restore-snapshot',
      { snapshot: `${snapBody}.nakli-sign` }, freshAuth);
    check('nakli snapshot sign band coin nahi mila', r.status === 400);
    r = await call('POST', '/api/me/restore-snapshot',
      { snapshot: snap }, freshAuth);
    check('same gmail khali ID par purani ID DP coin gems wapas',
      r.json.restored === true && r.json.user.funId === 'FC1007' &&
      r.json.user.avatarUrl === 'https://example.com/dp.png' &&
      r.json.balance.coin === 75000 && r.json.balance.gems === 5000);
    r = await call('POST', '/api/me/restore-snapshot',
      { snapshot: snap }, freshAuth);
    check('dobara restore par coin double nahi',
      r.json.restored === false && r.json.balance.coin === 75000);
    r = await call('GET', '/api/me', null, freshAuth);
    check('me jawab me signed snapshot milta hai',
      typeof r.json.snapshot === 'string' &&
      r.json.snapshot.split('.').length === 2 &&
      r.json.user.funId === 'FC1007');
    // Treasure target (2026-12-24): Box 1 = 10,000, Box 2 = 20,000,
    // har box +10,000, Box 10 = 100,000, fir chakkar Box 1 se.
    r = await call('POST', '/api/rooms', { name: 'Treasure Room', hashtag: 'Fun' }, freshAuth);
    const treasureRoomId = r.json.room.id;
    r = await call('GET', `/api/rooms/${treasureRoomId}/treasure`, null, freshAuth);
    check('treasure pehla box 0/10000',
      r.json.currentBox === 1 && r.json.filledCoin === 0 &&
      r.json.fillCost === 10000);
    const coinBeforeTreasure = (await call('GET', '/api/me/wallet', null, freshAuth)).json.coin;
    await call('POST', '/api/gifts/send', {
      receiverId: 'fresh-1', giftId: 'gift:rose', qty: 1, roomId: treasureRoomId,
    }, freshAuth);
    r = await call('GET', `/api/rooms/${treasureRoomId}/treasure`, null, freshAuth);
    check('treasure 20000 gift se box1 bhara box2 10000/20000',
      r.json.currentBox === 2 && r.json.filledCoin === 10000 &&
      r.json.fillCost === 20000 &&
      r.json.pendingBursts.length === 1 &&
      r.json.pendingBursts[0].boxNo === 1);
    const burstId = r.json.pendingBursts[0].burstId;
    r = await call('POST', `/api/treasure/bursts/${burstId}/claim`, {}, freshAuth);
    check('treasure claim 1000 coin + free frame/bubble',
      r.json.ok === true && r.json.coin === 1000 &&
      !!r.json.rewardItemName &&
      r.json.balance.coin === coinBeforeTreasure - 20000 + 1000);
    r = await call('POST', `/api/treasure/bursts/${burstId}/claim`, {}, freshAuth);
    check('treasure claim dobara coin nahi',
      r.json.alreadyClaimed === true &&
      r.json.balance.coin === coinBeforeTreasure - 20000 + 1000);
    // Poora chakkar: Box 2 se Box 10 (100,000) tak bhar kar wapas
    // Box 1 par aana chahiye. Bacha target: 10k + 30k+...+100k.
    const coinBeforeCycle = (await call('GET', '/api/me/wallet', null, freshAuth)).json.coin;
    if (coinBeforeCycle < 600000) {
      await call('POST', '/api/admin/wallet/adjust', {
        userId: 'FC1007', amount: 900000, reason: 'treasure test',
      }, { 'X-Admin-Key': 'test-admin' });
    }
    await call('POST', '/api/gifts/send', {
      receiverId: 'fresh-1', giftId: 'gift:castle', qty: 11,
      roomId: treasureRoomId,
    }, freshAuth);
    r = await call('GET', `/api/rooms/${treasureRoomId}/treasure`, null, freshAuth);
    // 550,000 me Box 2-10 (530,000) + naya Box 1 (10,000) bhara,
    // bacha 10,000 naye Box 2 (20,000) me gaya.
    check('treasure box10 100000 ke baad chakkar wapas box1 se',
      r.json.currentBox === 2 && r.json.fillCost === 20000 &&
      r.json.filledCoin === 10000 &&
      r.json.pendingBursts.some((b) => b.boxNo === 10));
    // Treasure popup: kis kis ko kya mila record me hai.
    r = await call('GET', `/api/rooms/${treasureRoomId}/treasure`, null, freshAuth);
    check('treasure lastBurst + claims kis ko kya mila',
      !!r.json.lastBurst && Array.isArray(r.json.recentBursts) &&
      r.json.recentBursts.some((b) => (b.claims || [])
        .some((c) => c.userId === 'fresh-1' && c.coin === 1000)));
    // Ek combined live call: seat + chat + battle + treasure.
    r = await call('GET', `/api/rooms/${treasureRoomId}/live`, null, freshAuth);
    check('live ek call me seat/chat/battle/treasure',
      Array.isArray(r.json.seats) && Array.isArray(r.json.chat) &&
      'battle' in r.json && !!r.json.treasure &&
      r.json.treasure.currentBox === 2);
    // Broad Level: is broad me kul 570K gift coin = Lv10,
    // agla Lv11 kul 660K par, 90K baki.
    r = await call('GET', `/api/rooms/${treasureRoomId}/broad-level`, null, freshAuth);
    check('broad level 570K par Lv10, agla 660K, 90K baki',
      r.json.level === 10 && r.json.nextLevel === 11 &&
      r.json.totalCoin === 570000 && r.json.nextNeed === 660000 &&
      r.json.remainingCoin === 90000);
    // Daily Broad Task: 5 din chakkar, aaj ka hi target/gift x.
    r = await call('GET', `/api/rooms/${treasureRoomId}/daily-task`, null, freshAuth);
    check('daily broad task aaj ka target + gift x + reward',
      r.json.cycleDay >= 1 && r.json.cycleDay <= 5 &&
      [100000, 250000, 500000].includes(r.json.targetCoins) &&
      [10000, 20000, 50000].includes(r.json.rewardCoins) &&
      r.json.giftQty * r.json.giftPrice >= r.json.targetCoins &&
      r.json.leftCoins === Math.max(0, r.json.targetCoins - r.json.doneCoins));
    const taskInfo = r.json;
    r = await call('POST', `/api/rooms/${treasureRoomId}/daily-task/claim`, {});
    check('daily task claim sirf host karega', r.status === 403);
    r = await call('POST', `/api/rooms/${treasureRoomId}/daily-task/claim`, {}, freshAuth);
    if (taskInfo.complete) {
      check('daily task host claim coin + wallpaper jawab',
        r.json.ok === true && r.json.coin === taskInfo.rewardCoins &&
        'wallpaper' in r.json);
      r = await call('POST', `/api/rooms/${treasureRoomId}/daily-task/claim`, {}, freshAuth);
      check('daily task dobara claim band', r.status === 400);
    } else {
      check('daily task adhura claim band coin nahi', r.status === 400);
    }
    // Level hisaab: Lv1 10K, Lv2 kul 30K, Lv3 kul 60K ...
    // Fresh ne 20K + 550K = 570K gift kiya: Lv10 kul 550K par
    // khula, Lv11 kul 660K par khulega.
    r = await call('GET', '/api/me', null, freshAuth);
    check('level 570K gift coin par Lv10 icon ke sath',
      r.json.user.level === 10 &&
      r.json.user.levelCoinSent === 570000 &&
      r.json.user.levelNextNeed === 660000 &&
      r.json.user.levelIcon === 'level_icons/level_010.png');
    r = await call('GET', '/assets/level_icons/level_100.png');
    check('level 100 PNG server se khulta hai', r.status === 200);
    r = await call('GET', '/assets/level_icons/level_101.png');
    check('level 101 PNG band hai', r.status === 404);
    // Agency list + Join request: Admin agency banaye, user
    // request bheje, Admin ko dikhe, approve par member bane.
    r = await call('POST', '/api/admin/users/fresh-1/make-agency',
      { agencyName: 'Fresh Agency' }, { 'X-Admin-Key': 'test-admin' });
    check('admin ne agency banayi', r.json.user.isAgency === true);
    r = await call('GET', '/api/agencies');
    const freshAgency = r.json.items.find((x) => x.name === 'Fresh Agency');
    check('agency list naam DP ke sath aayi',
      !!freshAgency && 'avatarUrl' in freshAgency);
    const agencyId = freshAgency.id;
    r = await call('POST', `/api/agencies/${agencyId}/join-request`, {});
    check('join request pending gayi', r.json.status === 'pending');
    const joinReqId = r.json.request.id;
    r = await call('POST', `/api/agencies/${agencyId}/join-request`, {});
    check('join request dobara wahi pending', r.json.request.id === joinReqId);
    r = await call('GET', '/api/admin/agencies', null,
      { 'X-Admin-Key': 'test-admin' });
    check('admin ko join request dikhi',
      r.json.joinRequests.some((x) => x.id === joinReqId &&
        x.status === 'pending'));
    r = await call('POST',
      `/api/admin/agency-join-requests/${joinReqId}/approve`, {},
      { 'X-Admin-Key': 'test-admin' });
    check('admin approve par request approved', r.json.request.status === 'approved');
    r = await call('GET', '/api/agencies');
    const joinedAgency = r.json.items.find((x) => x.id === agencyId);
    check('approve ke baad joined dikha', joinedAgency.joined === true &&
      joinedAgency.memberCount === 1);
    // Badge logo: Admin ID search karke lagaye/hataye.
    const me = (await call('GET', '/api/me')).json.user;
    r = await call('POST', '/api/admin/badge-logo',
      { query: me.funId || me.id, badgeLogo: 'best-host' },
      { 'X-Admin-Key': 'test-admin' });
    check('admin badge lagaya', r.json.badgeLogo === 'best-host' &&
      r.json.user.badgeLogoIcon === 'badge_logos/best-host.png');
    r = await call('GET', '/api/me');
    check('profile me badge dikha', r.json.user.badgeLogo === 'best-host');
    r = await call('POST', '/api/admin/badge-logo',
      { userId: me.id, badgeLogo: 'couple' },
      { 'X-Admin-Key': 'test-admin' });
    check('CP badge band hai', r.status === 400);
    const asset = await fetch(`${base}/assets/badge_logos/best-host.png`);
    check('badge PNG server se khula', asset.status === 200 &&
      (await asset.arrayBuffer()).byteLength > 1000);
    r = await call('POST', '/api/admin/badge-logo',
      { userId: me.id, badgeLogo: '' },
      { 'X-Admin-Key': 'test-admin' });
    check('admin badge hataya', r.json.badgeLogo === '');
    // CP / Best Friend exchange: request, accept, date save.
    const coinBeforeCp = (await call('GET', '/api/me')).json.balance.coin;
    r = await call('POST', '/api/users/fresh-1/relation-request',
      { kind: 'cp' });
    check('CP request pending gayi', r.json.status === 'pending');
    r = await call('POST', '/api/users/fresh-1/relation-request',
      { kind: 'best_friend' });
    check('Best Friend request pending gayi', r.json.status === 'pending');
    r = await call('GET', '/api/me/relation-requests', null, freshAuth);
    check('dusre ko dono request dikhi', r.json.items.length === 2);
    r = await call('POST',
      `/api/me/relation-requests/${me.id}/cp/accept`, {}, freshAuth);
    check('CP accept par date save hui',
      r.json.status === 'accepted' &&
      /^\d{2}\.\d{2}\.\d{4}$/.test(r.json.relation.date) &&
      r.json.relation.partnerId === me.id);
    check('CP accept par sender se 50000 coin kata',
      r.json.chargedCoin === 50000 &&
      (await call('GET', '/api/me')).json.balance.coin ===
        coinBeforeCp - 50000);
    const cpDays = (Date.parse(r.json.relation.expiresAt) - Date.now()) /
      (24 * 60 * 60 * 1000);
    check('CP 10 din baad auto expire hoga', cpDays > 9.9 && cpDays <= 10);
    r = await call('POST',
      `/api/me/relation-requests/${me.id}/best_friend/reject`, {}, freshAuth);
    check('Best Friend reject par sender se 25000 coin kata',
      r.json.status === 'rejected' && r.json.chargedCoin === 25000 &&
      (await call('GET', '/api/me')).json.balance.coin ===
        coinBeforeCp - 75000);
    r = await call('POST', '/api/users/fresh-1/relation-request',
      { kind: 'best_friend' });
    r = await call('POST',
      `/api/me/relation-requests/${me.id}/best_friend/accept`, {}, freshAuth);
    check('Best Friend accept hua', r.json.status === 'accepted' &&
      r.json.chargedCoin === 50000);
    r = await call('GET', '/api/me');
    check('profile me CP + Best Friend partner naam ke sath',
      r.json.user.cp.partnerId === 'fresh-1' &&
      r.json.user.bestFriend.partnerId === 'fresh-1' &&
      !!r.json.user.cp.date);
    r = await call('GET', '/api/users/fresh-1');
    check('dusri profile me bhi CP ulta dikha',
      r.json.cp.partnerId === me.id);
    r = await call('POST', '/api/users/fresh-1/relation-request',
      { kind: 'cp' });
    check('dusra CP band hai', r.status === 400);
    const relAsset = await fetch(
      `${base}/assets/relation_assets/cp-popup.webp`);
    check('CP popup photo server se khuli', relAsset.status === 200 &&
      (await relAsset.arrayBuffer()).byteLength > 1000);
    const bfAsset = await fetch(
      `${base}/assets/relation_assets/best-friend-profile.webp`);
    check('Best Friend profile photo server se khuli',
      bfAsset.status === 200);
    r = await call('POST', '/api/me/relation/cp/remove', {}, freshAuth);
    check('dusra user CP cancel kar sakta hai, coin wapas nahi',
      r.json.ok === true && !r.json.user.cp &&
      (await call('GET', '/api/me')).json.balance.coin ===
        coinBeforeCp - 125000);
    r = await call('GET', '/api/me');
    check('cancel ke baad sender ki ID se bhi CP gaya', !r.json.user.cp);
    // Ludo free inaam: 1st 5000 / 2nd 2000, idempotent, cap.
    let coinMark = (await call('GET', '/api/me')).json.balance.coin;
    r = await call('POST', '/api/ludo/reward',
      { matchId: 'ludo-match-0001', place: 1 });
    check('ludo 1st par 5000 coin wallet me',
      r.json.ok === true && r.json.coin === 5000 &&
      r.json.balance.coin === coinMark + 5000);
    r = await call('POST', '/api/ludo/reward',
      { matchId: 'ludo-match-0001', place: 1 });
    check('ludo wahi match dobara inaam nahi (idempotent)',
      r.json.alreadyClaimed === true &&
      r.json.balance.coin === coinMark + 5000);
    r = await call('POST', '/api/ludo/reward',
      { matchId: 'ludo-match-0002', place: 3 });
    check('ludo place 3 band', r.status === 400);
    r = await call('POST', '/api/ludo/reward',
      { matchId: 'x', place: 1 });
    check('ludo galat matchId band', r.status === 400);
    r = await call('POST', '/api/ludo/reward',
      { matchId: 'ludo-match-0001', place: 1 }, guestAuth2);
    check('ludo ek match me dusra 1st band', r.status === 409);
    const guestCoinMark =
      (await call('GET', '/api/me', null, guestAuth2)).json.balance.coin;
    r = await call('POST', '/api/ludo/reward',
      { matchId: 'ludo-match-0001', place: 2 }, guestAuth2);
    check('ludo 2nd par 2000 coin',
      r.json.coin === 2000 &&
      r.json.balance.coin === guestCoinMark + 2000);
    let ludoCapStatus = 0;
    for (let i = 2; i <= 7; i += 1) {
      const rr = await call('POST', '/api/ludo/reward',
        { matchId: `ludo-match-000${i}`, place: 1 });
      ludoCapStatus = rr.status;
    }
    check('ludo din ka cap 30000 coin ke baad band',
      ludoCapStatus === 429 &&
      (await call('GET', '/api/me')).json.balance.coin ===
        coinMark + 30000);

    // Coin Chest: server-verified progress + claim.
    r = await call('GET', '/api/coin-chest');
    const chestById = Object.fromEntries(
      r.json.chests.map((c) => [c.id, c]));
    const taskById = Object.fromEntries(
      r.json.tasks.map((t) => [t.id, t]));
    check('coin chest status: free/daily + task list',
      chestById.free_chest.claimable === true &&
      chestById.free_chest.coin === 1000 &&
      taskById.gift_users.verified === true &&
      typeof taskById.gift_users.progress === 'number' &&
      taskById.on_mic.verified === false &&
      taskById.on_mic.progress === null &&
      taskById.win_coins_games.verified === true &&
      typeof taskById.win_coins_games.progress === 'number' &&
      taskById.gift_new_users.verified === true &&
      taskById.mutual_gift_senders.verified === true);
    coinMark = (await call('GET', '/api/me')).json.balance.coin;
    r = await call('POST', '/api/coin-chest/claim',
      { chestId: 'free_chest' });
    check('free chest claim 1000 coin',
      r.json.coin === 1000 && r.json.balance.coin === coinMark + 1000);
    r = await call('POST', '/api/coin-chest/claim',
      { chestId: 'free_chest' });
    check('free chest dobara claim nahi (idempotent)',
      r.json.alreadyClaimed === true &&
      r.json.balance.coin === coinMark + 1000);
    r = await call('POST', '/api/coin-chest/claim',
      { chestId: 'daily_chest' });
    check('daily chest daily-login se pehle band', r.status === 400);
    await call('POST', '/api/me/daily-login', {});
    coinMark = (await call('GET', '/api/me')).json.balance.coin;
    r = await call('POST', '/api/coin-chest/claim',
      { chestId: 'daily_chest' });
    check('daily chest daily-login ke baad 2000 coin',
      r.json.coin === 2000 && r.json.balance.coin === coinMark + 2000);
    await call('POST', '/api/gifts/send',
      { receiverId: 'fresh-1', giftId: 'gift:rose', qty: 1 });
    r = await call('GET', '/api/coin-chest');
    const giftTask = r.json.tasks.find((t) => t.id === 'gift_users');
    check('gift users progress asli gift log se',
      giftTask.progress >= 2 && giftTask.steps[0].claimable === true);
    coinMark = (await call('GET', '/api/me')).json.balance.coin;
    r = await call('POST', '/api/coin-chest/claim',
      { chestId: 'gift_users_1' });
    check('gift users step1 claim 3000 coin',
      r.json.coin === 3000 && r.json.balance.coin === coinMark + 3000);
    r = await call('POST', '/api/coin-chest/claim',
      { chestId: 'gift_users_1' });
    check('task step dobara claim nahi', r.json.alreadyClaimed === true);
    r = await call('POST', '/api/coin-chest/claim',
      { chestId: 'on_mic_1' });
    check('bina server data wala task claim band (fake nahi)',
      r.status === 400);
    r = await call('POST', '/api/coin-chest/claim',
      { chestId: 'nakli_chest' });
    check('nakli chest claim band', r.status === 404);
    r = await call('POST', '/api/coin-chest/claim',
      { chestId: 'gift_users_3' });
    check('adhoora task step claim band', r.status === 400);

    // Invite schedule ON: Day1 20000 / Day3 30000 / Day5 50000.
    // Purana pending record (4 din purana, legacy coin setting ke
    // sath) migrate hua; invitee active (/api/me) hote hi teeno
    // milestone inviter ko, dobara activity par dobara nahi.
    const coinBeforeInvite =
      (await call('GET', '/api/me')).json.balance.coin;
    const oBody = b64u(JSON.stringify({
      sub: 'old-1', exp: Math.floor(Date.now() / 1000) + 3600,
    }));
    const oSig = crypto.createHmac('sha256', SECRET)
      .update(`${head}.${oBody}`).digest('base64url');
    const oldAuth = { Authorization: `Bearer ${head}.${oBody}.${oSig}` };
    r = await call('GET', '/api/me', null, oldAuth);
    check('purana invitee active hua', r.json.user.funId === 'FC7777');
    r = await call('GET', '/api/me');
    check('purana pending migrate: Day1+3+5 kul 100000 inviter ko',
      r.json.balance.coin === coinBeforeInvite + 100000);
    await call('GET', '/api/me', null, oldAuth);
    r = await call('GET', '/api/me');
    check('invite milestone dobara nahi milta (idempotent)',
      r.json.balance.coin === coinBeforeInvite + 100000);
    // Naya claim: Day1 turant, Day3/Day5 pending.
    r = await call('POST', '/api/invite/claim', { code: 'FC1001' }, freshAuth);
    check('invite claim Day1 20000 turant, Day3/5 pending',
      r.json.claimed === true && r.json.status === 'partial' &&
      r.json.milestones.length === 3 &&
      r.json.milestones[0].status === 'paid' &&
      r.json.milestones[0].coin === 20000 &&
      !!r.json.milestones[0].paidAt &&
      r.json.milestones[1].status === 'pending' &&
      r.json.milestones[1].coin === 30000 &&
      r.json.milestones[2].coin === 50000 &&
      r.json.milestones[1].dueDate > r.json.milestones[0].dueDate &&
      r.json.milestones[2].dueDate > r.json.milestones[1].dueDate);
    r = await call('POST', '/api/invite/claim', { code: 'FC1001' }, freshAuth);
    check('invite dobara claim nahi hota', r.json.claimed === false);
    await call('GET', '/api/me', null, freshAuth);
    r = await call('GET', '/api/me');
    check('Day3 se pehle activity par Day3 inaam nahi',
      r.json.balance.coin === coinBeforeInvite + 120000);
    r = await call('GET', '/api/me/invites');
    check('ID me invite earned/pending/schedule show',
      r.json.inviteCount === 2 &&
      r.json.inviteCoinEarned === 120000 &&
      r.json.inviteTotalEarned === 120000 &&
      r.json.invitePendingCoin === 80000 &&
      r.json.invitePending === 1 &&
      r.json.schedule.map((x) => x.coin).join() === '20000,30000,50000' &&
      r.json.inviteLink.includes('/invite?code=FC1001') &&
      r.json.items.length === 2 &&
      r.json.items.some((x) => x.milestones &&
        x.milestones.every((m) => m.status === 'paid')));
    // Purana single-coin Admin setting schedule ko nahi todega.
    r = await call('POST', '/api/admin/invite-reward',
      { enabled: false, coin: 5000 }, { 'x-admin-key': 'test-admin' });
    check('admin purana coin setting schedule nahi todta',
      r.json.ok === true &&
      r.json.schedule.map((x) => x.coin).join() === '20000,30000,50000' &&
      r.json.inviteReward.enabled === true);
    r = await call('GET', '/api/admin/invite-reward', null,
      { 'x-admin-key': 'test-admin' });
    check('admin invite schedule + earned/pending show',
      r.json.schedule.length === 3 && r.json.paidCoin === 120000 &&
      r.json.pendingCoin === 80000 && r.json.totalInvites === 2);
    r = await call('GET', '/api/me');
    check('invite inaam wallet me sahi kul',
      r.json.balance.coin === coinBeforeInvite + 120000);
    r = await call('GET', '/api/me/wallet/transactions');
    const txTypes = (r.json.items || r.json).map((t) => t.type);
    check('ledger me LUDO_REWARD + COIN_CHEST + INVITE_REWARD entry',
      txTypes.includes('LUDO_REWARD') &&
      txTypes.includes('COIN_CHEST') &&
      txTypes.includes('INVITE_REWARD'));
    // Chatroom link niyam: dusri app band, apna link chalega.
    r = await call('POST', `/api/rooms/${roomId}/chat`,
      { body: 'join https://chat.whatsapp.com/abc' });
    check('dusri app ka link chatroom me band', r.status === 403);
    r = await call('POST', `/api/rooms/${roomId}/chat`,
      { body: 'mera broad https://fun-chat.pages.dev/room?id=' + roomId });
    check('Fun Chat broad link chatroom me chalega', r.status === 201);

    // Jackpot default BAND: legal approval bina ON nahi, pool 0.
    // Upar game bet settle hue, fir bhi pool me kuch nahi kata.
    r = await call('GET', '/api/jackpot');
    check('jackpot default band pool 0 winnerCount 2 popup nahi',
      r.json.enabled === false && r.json.legalApproved === false &&
      r.json.pool === 0 && r.json.totalPool === 0 &&
      r.json.legacyPool === 0 && r.json.winnerCount === 2 &&
      r.json.myPendingPopup === null && r.json.history.length === 0 &&
      r.json.period.totalBet === 0 && r.json.period.poolAdd === 0 &&
      ['food_wheel', 'greedy_pro', 'greedy_lion', 'bounty_racing',
        'legacy'].every((g) => r.json.pools[g].pool === 0 &&
        r.json.pools[g].period.poolAdd === 0));
    r = await call('GET', '/api/jackpot?game=greedy_pro');
    check('jackpot ?game=greedy_pro usi game ka pool 0 total ke sath',
      r.json.game === 'greedy_pro' && r.json.pool === 0 &&
      r.json.totalPool === 0 && r.json.pools.food_wheel.pool === 0);
    r = await call('GET', '/api/jackpot?game=galat_game');
    check('jackpot galat game 400', r.status === 400);
    r = await call('GET', '/api/admin/jackpot', null, AK);
    check('admin jackpot default band legal false warning ke sath',
      r.json.jackpot.enabled === false &&
      r.json.jackpot.legalApproved === false &&
      r.json.jackpot.pool === 0 &&
      r.json.warning.includes('Legal approval'));
    r = await call('POST', '/api/admin/jackpot',
      { enabled: true, legalApproved: false }, AK);
    check('legal bina jackpot ON band (400)', r.status === 400);
    r = await call('POST', '/api/admin/jackpot', { enabled: true }, AK);
    check('sirf enabled se bhi legal bina ON band', r.status === 400);
    r = await call('GET', '/api/admin/jackpot', null, AK);
    check('ON ki koshish ke baad bhi band pool 0',
      r.json.jackpot.enabled === false && r.json.jackpot.pool === 0);
    r = await call('POST', '/api/admin/jackpot',
      { legalApproved: true, enabled: false, intervalMinutes: 60,
        prizeLimit: 5000, minPool: 100, winnerCount: 2 }, AK);
    check('legal ON par bhi enabled bina band rahega',
      r.json.ok === true && r.json.jackpot.enabled === false &&
      r.json.jackpot.legalApproved === true);
    r = await call('POST', '/api/admin/jackpot/draw', {}, AK);
    check('band jackpot par manual draw bhi band', r.status === 400);
    r = await call('POST', '/api/admin/jackpot',
      { legalApproved: false }, AK);
    check('legal hatate hi jackpot band default par wapas',
      r.json.jackpot.enabled === false &&
      r.json.jackpot.legalApproved === false &&
      r.json.jackpot.pool === 0);
    r = await call('GET', '/api/admin/jackpot', null,
      { 'x-admin-key': 'test-mod' });
    check('moderator jackpot nahi dekh sakta', r.status === 403);
    r = await call('POST', '/api/jackpot/ack', {});
    check('pending popup na ho to ack idempotent ok',
      r.json.ok === true && r.json.acked === false);

    // Jackpot ON+Legal (alag test server): har round bacha =
    // kul bet - kul payout, bacha>0 tabhi bache ka 5% pool me.
    // Round A: bet 100000, payout 20000, bacha 80000, pool 4000.
    // Round B: bet 10000, payout 50000, bacha 0, pool 0.
    const FW = [['sausage', 10, 10], ['skewer', 15, 7],
      ['chicken', 25, 5], ['steak', 45, 2], ['tomato', 5, 19],
      ['corn', 5, 19], ['broccoli', 5, 19], ['carrot', 5, 19]];
    const fwWin = (slot) => {
      const h = crypto.createHmac('sha256', SECRET)
        .update(`food-wheel:${slot}`).digest();
      let x = h.readUInt32BE(0) % 100;
      for (const f of FW) { if (x < f[2]) return f; x -= f[2]; }
      return FW[0];
    };
    let slotA = Math.floor(Date.now() / 30000) - 10;
    while (fwWin(slotA)[1] !== 5) slotA -= 1;
    let slotB = slotA - 1;
    while (fwWin(slotB)[1] !== 5) slotB -= 1;
    const mkToken = (id) => {
      const b = b64u(JSON.stringify({ sub: id,
        exp: Math.floor(Date.now() / 1000) + 3600 }));
      const sg = crypto.createHmac('sha256', SECRET)
        .update(`${head}.${b}`).digest('base64url');
      return `${head}.${b}.${sg}`;
    };
    const jpUsers = ['user-1', 'guest-1', 'fresh-1', 'old-1']
      .map((id, i) => ({ ...user, id,
        funId: ['FC1001', 'FC1002', 'FC8888', 'FC7777'][i],
        email: `${id}@gmail.com`, googleSub: `g-${id}`,
        name: `JP ${id}`, coin: 100000, gems: 0, diamond: 0 }));
    const startJp = async (dbObj, port) => {
      const dbPath = path.join(os.tmpdir(),
        `fun-chat-jp-${port}-${Date.now()}.json`);
      fs.writeFileSync(dbPath, JSON.stringify(dbObj));
      const ch = spawn('node', ['server.js'], { cwd: __dirname,
        env: { ...process.env, PORT: String(port), DB_PATH: dbPath,
          JWT_SECRET: SECRET, ADMIN_KEY: 'test-admin' } });
      await new Promise((res2) => setTimeout(res2, 700));
      const callX = async (method, pth, data, headers = {}) => {
        const rr = await fetch(`http://127.0.0.1:${port}${pth}`, {
          method,
          headers: { 'Content-Type': 'application/json',
            Authorization: `Bearer ${mkToken('user-1')}`, ...headers },
          body: data ? JSON.stringify(data) : undefined });
        return { status: rr.status,
          json: await rr.json().catch(() => ({})) };
      };
      return { ch, dbPath, callX };
    };
    const balOf = async (srv, id) =>
      (await srv.callX('GET', '/api/me', null,
        { Authorization: `Bearer ${mkToken(id)}` })).json.balance.coin;
    const jpBase = { users: jpUsers, rooms: [], giftLog: [],
      direct: [], reports: [], otps: {}, refresh: {},
      idempotency: {}, seq: 3000, sessions: {} };
    const jp1 = await startJp({ ...jpBase,
      foodWheelBets: [
        { id: 'jp-b1', userId: 'user-1', round: slotA,
          outcome: fwWin(slotA)[0], amount: 1000,
          settled: false, payout: 0, createdAt: new Date().toISOString() },
        { id: 'jp-b2', userId: 'guest-1', round: slotA,
          outcome: fwWin(slotA)[0], amount: 3000,
          settled: false, payout: 0, createdAt: new Date().toISOString() },
        { id: 'jp-b3', userId: 'fresh-1', round: slotA,
          outcome: 'sausage', amount: 96000,
          settled: false, payout: 0, createdAt: new Date().toISOString() },
        { id: 'jp-b4', userId: 'old-1', round: slotB,
          outcome: fwWin(slotB)[0], amount: 10000,
          settled: false, payout: 0, createdAt: new Date().toISOString() },
      ],
      jackpot: { enabled: true, legalApproved: true,
        intervalMinutes: 60, prizeLimit: 2800, minPool: 100,
        winnerCount: 3, pool: 0,
        periodStartAt: new Date(Date.now() - 3600000).toISOString(),
        lastDrawAt: '',
        nextDrawAt: new Date(Date.now() + 3600000).toISOString(),
        period: { totalBet: 0, totalPayout: 0, remaining: 0,
          poolAdd: 0, betCount: 0 },
        contributions: [], history: [] },
    }, 18102);
    try {
      r = await jp1.callX('GET', '/api/admin/jackpot', null, AK);
      check('jackpot ON+legal settle se pehle pool 0',
        r.json.jackpot.enabled === true && r.json.jackpot.pool === 0);
      await jp1.callX('GET', '/api/me/wallet');
      r = await jp1.callX('GET', '/api/admin/jackpot', null, AK);
      const jpPeriod = r.json.jackpot.period;
      check('round bache ka 5% pool: bet110000 payout70000 bacha80000 pool4000',
        r.json.jackpot.pool === 4000 &&
        jpPeriod.totalBet === 110000 &&
        jpPeriod.totalPayout === 70000 &&
        jpPeriod.remaining === 80000 && jpPeriod.poolAdd === 4000 &&
        jpPeriod.betCount === 4 &&
        r.json.jackpot.eligibleCount === 3 &&
        r.json.contributions.length === 2 &&
        r.json.contributions.some((c) => c.remaining === 80000 &&
          c.poolAdd === 4000 && c.totalBet === 100000 &&
          c.totalPayout === 20000) &&
        r.json.contributions.some((c) => c.remaining === 0 &&
          c.poolAdd === 0 && c.totalPayout === 50000) &&
        r.json.contributions.every((c) => c.game === 'food_wheel') &&
        r.json.jackpot.pools.food_wheel.pool === 4000 &&
        r.json.jackpot.pools.greedy_pro.pool === 0 &&
        r.json.jackpot.pools.greedy_lion.pool === 0 &&
        r.json.jackpot.pools.bounty_racing.pool === 0 &&
        r.json.jackpot.pools.legacy.pool === 0 &&
        r.json.jackpot.totalPool === 4000);
      r = await jp1.callX('GET', '/api/jackpot?game=food_wheel');
      check('?game=food_wheel pool 4000, greedy ka pool alag 0',
        r.json.pool === 4000 && r.json.totalPool === 4000 &&
        r.json.period.remaining === 80000);
      r = await jp1.callX('GET', '/api/jackpot?game=greedy_pro');
      check('?game=greedy_pro pool 0 (food ka coin idhar nahi aaya)',
        r.json.pool === 0 && r.json.totalPool === 4000 &&
        r.json.history.length === 0);
      r = await jp1.callX('GET', '/api/games/food_wheel/current');
      check('food wheel current jackpotPool usi game ka 4000',
        r.json.jackpotPool === 4000);
      r = await jp1.callX('GET', '/api/games/greedy_pro/current');
      check('greedy pro current jackpotPool apna 0',
        r.json.jackpotPool === 0);
      const balBefore = {};
      for (const id of ['user-1', 'guest-1', 'fresh-1', 'old-1']) {
        balBefore[id] = await balOf(jp1, id);
      }
      r = await jp1.callX('POST', '/api/admin/jackpot/draw', {}, AK);
      const shareBy = Object.fromEntries(
        (r.json.draw.winners || []).map((w) => [w.funId, w]));
      check('manual draw prize limit 2800 winning anupaat 200/600/2000 pool bacha1200',
        r.json.ok === true && r.json.draw.game === 'food_wheel' &&
        r.json.draws.length === 1 &&
        r.json.results.filter((x) => x.ok).length === 1 &&
        r.json.draw.prize === 2800 &&
        r.json.draw.distributed === 2800 &&
        r.json.draw.poolBefore === 4000 &&
        r.json.draw.poolAfter === 1200 &&
        r.json.draw.totalBet === 110000 &&
        r.json.draw.totalPayout === 70000 &&
        r.json.draw.remaining === 80000 &&
        r.json.draw.poolAdd === 4000 &&
        shareBy.FC1001.share === 200 && shareBy.FC1001.bet === 1000 &&
        shareBy.FC1001.multiplier === 5 &&
        shareBy.FC1001.winningAmount === 5000 &&
        shareBy.FC1002.share === 600 &&
        shareBy.FC1002.winningAmount === 15000 &&
        shareBy.FC7777.share === 2000 &&
        shareBy.FC7777.winningAmount === 50000 &&
        !shareBy.FC8888);
      check('winner wallet auto credit, haarne wala waisa hi',
        await balOf(jp1, 'user-1') === balBefore['user-1'] + 200 &&
        await balOf(jp1, 'guest-1') === balBefore['guest-1'] + 600 &&
        await balOf(jp1, 'old-1') === balBefore['old-1'] + 2000 &&
        await balOf(jp1, 'fresh-1') === balBefore['fresh-1']);
      r = await jp1.callX('GET', '/api/me/wallet/transactions');
      check('ledger me JACKPOT_WIN entry 200',
        r.json.items.some((t) => t.type === 'JACKPOT_WIN' &&
          t.amount === 200));
      r = await jp1.callX('GET', '/api/jackpot');
      check('winner pending popup + history hisaab saaf',
        r.json.myPendingPopup.share === 200 &&
        r.json.myPendingPopup.game === 'food_wheel' &&
        r.json.history[0].game === 'food_wheel' &&
        r.json.history[0].prize === 2800 &&
        r.json.history[0].remaining === 80000 &&
        r.json.pool === 1200 && r.json.totalPool === 1200 &&
        r.json.pools.food_wheel.pool === 1200);
      r = await jp1.callX('GET', '/api/jackpot', null,
        { Authorization: `Bearer ${mkToken('fresh-1')}` });
      check('haarne wale ko popup nahi', r.json.myPendingPopup === null);
      r = await jp1.callX('POST', '/api/jackpot/ack', {});
      check('popup ack ho gaya', r.json.acked === true);
      r = await jp1.callX('GET', '/api/jackpot');
      check('ack ke baad popup band', r.json.myPendingPopup === null);
      r = await jp1.callX('POST', '/api/admin/jackpot/draw', {}, AK);
      check('naye period me eligible na ho to draw band pool waisa',
        r.status === 400);
      r = await jp1.callX('GET', '/api/admin/jackpot', null, AK);
      check('limit se upar wala coin pool me pada raha 1200',
        r.json.jackpot.pool === 1200 &&
        r.json.history.length === 1);
    } finally {
      jp1.ch.kill(); fs.rmSync(jp1.dbPath, { force: true });
    }
    // Interval auto draw + rounding bacha pool me: pool 5000,
    // winning 100/200 anupaat share 1666/3333, 1 coin pool me.
    const jp2 = await startJp({ ...jpBase,
      gameLog: [
        { id: 'jp-g1', userId: 'user-1', game: 'food_wheel',
          amount: 50, payout: 100,
          createdAt: new Date(Date.now() - 3600000).toISOString() },
        { id: 'jp-g2', userId: 'guest-1', game: 'greedy_pro',
          amount: 100, payout: 200,
          createdAt: new Date(Date.now() - 3600000).toISOString() },
      ],
      jackpot: { enabled: true, legalApproved: true,
        intervalMinutes: 60, prizeLimit: 10000, minPool: 100,
        winnerCount: 2, pool: 5000,
        periodStartAt: new Date(Date.now() - 7200000).toISOString(),
        lastDrawAt: '',
        nextDrawAt: new Date(Date.now() - 60000).toISOString(),
        period: { totalBet: 110000, totalPayout: 70000,
          remaining: 80000, poolAdd: 4000, betCount: 4 },
        contributions: [], history: [] },
    }, 18103);
    try {
      r = await jp2.callX('GET', '/api/jackpot');
      check('interval poora auto draw rounding 1 coin pool me bacha',
        r.json.history.length === 1 &&
        r.json.history[0].game === 'legacy' &&
        r.json.history[0].prize === 5000 &&
        r.json.history[0].distributed === 4999 &&
        r.json.history[0].poolAfter === 1 && r.json.pool === 1 &&
        r.json.totalPool === 1 && r.json.legacyPool === 1 &&
        r.json.pools.legacy.pool === 1 &&
        r.json.pools.food_wheel.pool === 0 &&
        r.json.pools.greedy_pro.pool === 0 &&
        r.json.myPendingPopup.share === 1666 &&
        r.json.myPendingPopup.game === 'legacy' &&
        Date.parse(r.json.nextDrawAt) > Date.now());
      r = await jp2.callX('GET', '/api/me', null,
        { Authorization: `Bearer ${mkToken('guest-1')}` });
      check('auto draw dusra winner wallet 3333',
        r.json.balance.coin === 103333);
    } finally {
      jp2.ch.kill(); fs.rmSync(jp2.dbPath, { force: true });
    }

    // Per-game pool alag (jp3): purana global pool legacy me,
    // purane bet-time counter apne game pool me, settle par bache
    // ka 5% sirf usi game me, draw per game aur all alag-alag.
    // Greedy bet 20000 payout 0 -> greedy pool +1000.
    // Bounty bet 10000 payout 0 -> bounty pool +500.
    const GP_ITEMS = [['watermelon', 'fruit', 19], ['pineapple', 'fruit', 19],
      ['mango', 'fruit', 19], ['peas', 'fruit', 19],
      ['sheep', 'animal', 10], ['cow', 'animal', 7],
      ['buffalo', 'animal', 5], ['elephant', 'animal', 2]];
    const gpWin = (slot) => {
      const h = crypto.createHmac('sha256', SECRET)
        .update(`greedy-pro:${slot}`).digest();
      const roll = h.readUInt32BE(0) % 10000;
      if (roll < 300) return 'salad';
      if (roll < 600) return 'pizza';
      let x = h.readUInt32BE(4) % 100;
      for (const f of GP_ITEMS) { if (x < f[2]) return f[0]; x -= f[2]; }
      return 'watermelon';
    };
    const gpSlot = Math.floor(Date.now() / 34000) - 10;
    const gpWinner = gpWin(gpSlot);
    const gpLose = gpWinner === 'salad' ? 'sheep'
      : gpWinner === 'pizza' ? 'watermelon'
        : GP_ITEMS.find((f) => f[0] !== gpWinner)[0];
    const BR_ITEMS = [['vw', 4950], ['bmw', 1950], ['benz', 1250],
      ['jaguar', 550], ['ferrari', 175], ['lambo', 250],
      ['bugatti', 105], ['bentley', 130], ['porsche', 350],
      ['landrover', 450]];
    const brSlot = Math.floor(Date.now() / 40000) - 10;
    const brHash = crypto.createHmac('sha256', SECRET)
      .update(`bounty-racing:${brSlot}`).digest();
    let brX = brHash.readUInt32BE(0) % 10160;
    let brWinner = 'vw';
    for (const f of BR_ITEMS) {
      if (brX < f[1]) { brWinner = f[0]; break; } brX -= f[1];
    }
    const brLose = BR_ITEMS.find((f) => f[0] !== brWinner)[0];
    const jpAgo = new Date(Date.now() - 7200000).toISOString();
    const jpWinAt = new Date(Date.now() - 3600000).toISOString();
    const jpPoolSeed = (pool) => ({ pool, periodStartAt: jpAgo,
      lastDrawAt: '',
      nextDrawAt: new Date(Date.now() + 3600000).toISOString(),
      period: { totalBet: 0, totalPayout: 0, remaining: 0,
        poolAdd: 0, betCount: 0 } });
    const jp3 = await startJp({ ...jpBase,
      greedyProJackpot: 400, greedyLionJackpot: 250,
      gameLog: [
        { id: 'jp3-g1', userId: 'user-1', game: 'food_wheel',
          amount: 200, payout: 1000, createdAt: jpWinAt },
        { id: 'jp3-g2', userId: 'guest-1', game: 'greedy_pro',
          amount: 400, payout: 2000, createdAt: jpWinAt },
        { id: 'jp3-g3', userId: 'fresh-1', game: 'greedy_lion',
          amount: 100, payout: 500, createdAt: jpWinAt },
        { id: 'jp3-g4', userId: 'old-1', game: 'bounty_racing',
          amount: 100, payout: 200, createdAt: jpWinAt },
      ],
      greedyProBets: [{ id: 'jp3-b1', userId: 'fresh-1',
        round: gpSlot, outcome: gpLose, amount: 20000,
        settled: false, payout: 0, createdAt: jpWinAt }],
      bountyRacingBets: [{ id: 'jp3-b2', userId: 'fresh-1',
        round: brSlot, outcome: brLose, amount: 10000,
        settled: false, payout: 0, createdAt: jpWinAt }],
      jackpot: { enabled: true, legalApproved: true,
        intervalMinutes: 60, prizeLimit: 10000, minPool: 1000,
        winnerCount: 1,
        // Purana global pool/period: legacy me jana chahiye.
        pool: 7000, periodStartAt: jpAgo, lastDrawAt: '',
        nextDrawAt: new Date(Date.now() + 3600000).toISOString(),
        period: { totalBet: 5000, totalPayout: 1000,
          remaining: 4000, poolAdd: 200, betCount: 2 },
        pools: { food_wheel: jpPoolSeed(2000),
          greedy_pro: jpPoolSeed(2000), greedy_lion: jpPoolSeed(0),
          bounty_racing: jpPoolSeed(0) },
        contributions: [], history: [] },
    }, 18104);
    try {
      // /api/jackpot settle chalata hai: greedy +1000, bounty +500.
      r = await jp3.callX('GET', '/api/jackpot');
      const jp3Pools = r.json.pools;
      check('per-game pool alag: food2000 greedy3400 lion250 bounty500 legacy7000 total13150',
        jp3Pools.food_wheel.pool === 2000 &&
        jp3Pools.greedy_pro.pool === 3400 &&
        jp3Pools.greedy_lion.pool === 250 &&
        jp3Pools.bounty_racing.pool === 500 &&
        jp3Pools.legacy.pool === 7000 &&
        jp3Pools.legacy.period.totalBet === 5000 &&
        r.json.pool === 13150 && r.json.totalPool === 13150 &&
        r.json.legacyPool === 7000 &&
        jp3Pools.greedy_pro.period.remaining === 20000 &&
        jp3Pools.greedy_pro.period.poolAdd === 1000 &&
        jp3Pools.bounty_racing.period.poolAdd === 500 &&
        jp3Pools.food_wheel.period.poolAdd === 0);
      r = await jp3.callX('GET', '/api/jackpot?game=bounty_racing');
      check('?game=bounty_racing pool 500 total 13150 history khaali',
        r.json.pool === 500 && r.json.totalPool === 13150 &&
        r.json.history.length === 0);
      for (const [gid, want] of [['food_wheel', 2000],
        ['greedy_pro', 3400], ['greedy_lion', 250],
        ['bounty_racing', 500]]) {
        r = await jp3.callX('GET', `/api/games/${gid}/current`);
        check(`${gid} current jackpotPool apna ${want}`,
          r.json.jackpotPool === want);
      }
      r = await jp3.callX('GET', '/api/admin/jackpot?game=greedy_pro',
        null, AK);
      check('admin ?game=greedy_pro contrib sirf greedy ki',
        r.json.jackpot.pool === 3400 &&
        r.json.contributions.length === 1 &&
        r.json.contributions[0].game === 'greedy_pro' &&
        r.json.contributions[0].poolAdd === 1000);
      const jp3UserBefore = await balOf(jp3, 'user-1');
      r = await jp3.callX('POST', '/api/admin/jackpot/draw',
        { game: 'galat_game' }, AK);
      check('admin draw galat game 400', r.status === 400);
      r = await jp3.callX('POST', '/api/admin/jackpot/draw',
        { game: 'greedy_lion' }, AK);
      check('admin draw chhota pool (lion 250<1000) band, coin waisa',
        r.status === 400);
      r = await jp3.callX('POST', '/api/admin/jackpot/draw',
        { game: 'food_wheel' }, AK);
      check('admin draw sirf food_wheel: 2000 food winner ko, baki pool waisi',
        r.json.ok === true && r.json.draw.game === 'food_wheel' &&
        r.json.draw.distributed === 2000 &&
        r.json.draw.winners[0].funId === 'FC1001' &&
        r.json.jackpot.pool === 0 &&
        r.json.jackpot.totalPool === 11150 &&
        r.json.jackpot.pools.greedy_pro.pool === 3400 &&
        r.json.jackpot.pools.legacy.pool === 7000);
      check('food draw ka coin wallet me aaya',
        await balOf(jp3, 'user-1') === jp3UserBefore + 2000);
      r = await jp3.callX('POST', '/api/admin/jackpot/draw',
        { game: 'all' }, AK);
      const jp3DrawGames = (r.json.draws || []).map((d) => d.game);
      check('admin draw all: greedy+legacy bante, lion/bounty chhote pool par ruke',
        r.json.ok === true &&
        jp3DrawGames.includes('greedy_pro') &&
        jp3DrawGames.includes('legacy') &&
        !jp3DrawGames.includes('greedy_lion') &&
        !jp3DrawGames.includes('bounty_racing') &&
        r.json.draws.find((d) => d.game === 'greedy_pro')
          .distributed === 3400 &&
        r.json.draws.find((d) => d.game === 'greedy_pro')
          .winners[0].funId === 'FC1002' &&
        r.json.draws.find((d) => d.game === 'legacy')
          .distributed === 7000 &&
        r.json.results.find((x) => x.game === 'greedy_lion').ok === false &&
        r.json.results.find((x) => x.game === 'bounty_racing').ok === false &&
        r.json.jackpot.pools.greedy_pro.pool === 0 &&
        r.json.jackpot.pools.legacy.pool === 0 &&
        r.json.jackpot.pools.greedy_lion.pool === 250 &&
        r.json.jackpot.pools.bounty_racing.pool === 500 &&
        r.json.jackpot.totalPool === 750 &&
        r.json.jackpot.pool === 750);
      r = await jp3.callX('GET', '/api/jackpot?game=greedy_pro');
      check('greedy history me sirf greedy draw, popup greedy winner ko',
        r.json.history.length === 1 &&
        r.json.history[0].game === 'greedy_pro');
      r = await jp3.callX('GET', '/api/jackpot?game=greedy_pro', null,
        { Authorization: `Bearer ${mkToken('guest-1')}` });
      check('greedy winner popup game ke sath 3400',
        r.json.myPendingPopup.game === 'greedy_pro' &&
        r.json.myPendingPopup.share === 3400);
    } finally {
      jp3.ch.kill(); fs.rmSync(jp3.dbPath, { force: true });
    }
  } finally {
    child.kill();
    fs.rmSync(DB, { force: true });
  }
})();
