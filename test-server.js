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
  coin: 100000, diamond: 0, gems: 0, following: [], inventory: [],
  dailyDay: 0, dailyDate: '', banned: false, createdAt: new Date().toISOString(),
};
fs.writeFileSync(DB, JSON.stringify({
  users: [user, { ...user, id: 'guest-1', funId: 'FC1002', name: 'Guest User' }], rooms: [], giftLog: [], direct: [], reports: [],
  otps: {}, refresh: {}, idempotency: {}, seq: 2000,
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
    check('me + wallet', r.json.user.funId === 'FC1001' && r.json.balance.coin === 100000);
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
    check('room bana 12 seat', !!roomId && r.json.room.seatCount === 12);
    check('chatroom DP = profile DP', r.json.room.avatarUrl.startsWith('data:image/'));
    r = await call('POST', `/api/rooms/${roomId}/join`, {});
    check('join owner', r.json.role === 'owner');
    r = await call('GET', `/api/rooms/${roomId}/seats`);
    check('12 seat list', Array.isArray(r.json) && r.json.length === 12);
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
    check('gift coin kata', r.json.balance.coin === 99950);
    // PK Battle teeno mode server par asal shuru + gift score
    r = await call('POST', `/api/rooms/${roomId}/battles`,
      { mode: 'team', teamSize: 4, durationMinutes: 2 });
    check('team battle shuru', r.status === 201 &&
      r.json.battle.mode === 'team' && r.json.battle.teamSize === 4);
    const teamBattleId = r.json.battle.id;
    // Host battle se bahar: Host ko gift score me nahi judega.
    await call('POST', '/api/gifts/send', {
      receiverId: user.id, giftId: 'gift:rose', qty: 1,
      currency: 'coin', context: 'battle', roomId,
    });
    r = await call('GET', `/api/rooms/${roomId}/battles/active`);
    check('host battle se bahar score 0', r.json.battle.scoreA === 0);
    // Guest seat 3 (red) par baithe user ko gift scoreA me judega.
    await call('POST', `/api/rooms/${roomId}/seats/3/assign`,
      { userId: 'guest-1' });
    await call('POST', '/api/gifts/send', {
      receiverId: 'guest-1', giftId: 'gift:rose', qty: 1,
      currency: 'coin', context: 'battle', roomId,
    });
    r = await call('GET', `/api/rooms/${roomId}/battles/active`);
    check('team battle guest gift scoreA', r.json.battle.scoreA > 0);
    r = await call('POST',
      `/api/rooms/${roomId}/battles/${teamBattleId}/settle`, {});
    check('team battle band', r.json.battle.status === 'finished');
    r = await call('POST', `/api/rooms/${roomId}/battles`,
      { mode: 'every_user', durationMinutes: 1 });
    check('every user battle shuru', r.status === 201 &&
      r.json.battle.mode === 'every_user');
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
    check('every user host bahar, guest ka score',
      !r.json.battle.userScores[user.id] &&
      r.json.battle.userScores['guest-1'].score > 0);
    await call('POST', `/api/rooms/${roomId}/battles/${everyId}/settle`, {});
    r = await call('POST', `/api/rooms/${roomId}/battles`,
      { mode: 'other_room', opponentRoomId: 'nahi-hai', durationMinutes: 10 });
    check('other room galat select band', r.status === 400);
    r = await call('GET', '/api/content/manifest?kind=frame');
    check('draft frame nahi dikhta', r.json.items.length === 0);
    r = await call('PATCH',
      `/api/admin/content/${encodeURIComponent('frame:vip_frames/VIP_Frame_01')}`,
      { status: 'published' }, { 'X-Admin-Key': 'test-admin' });
    check('admin published', r.json.status === 'published');
    r = await call('GET', '/api/content/manifest?kind=frame');
    check('published frame dikhta', r.json.items.length === 1 &&
      r.json.items[0].price_coin === 50000);
    r = await call('POST', '/api/me/store/purchase',
      { itemId: 'frame:vip_frames/VIP_Frame_01', kind: 'frame', currency: 'coin' });
    check('frame khareeda 50000 kata', r.json.amountPaid === 50000);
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
    check('game ON + naya minBet multiplier',
      r.json.minBet === 200 && r.json.rules.items[0].multiplier === 5);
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
    r = await call('GET', '/api/admin/dashboard', null, { 'X-Admin-Key': 'galat' });
    check('galat admin key band', r.status === 401);
  } finally {
    child.kill();
    fs.rmSync(DB, { force: true });
  }
})();
