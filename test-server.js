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
    r = await call('GET', '/api/admin/dashboard', null, { 'X-Admin-Key': 'galat' });
    check('galat admin key band', r.status === 401);
  } finally {
    child.kill();
    fs.rmSync(DB, { force: true });
  }
})();
