const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createServer, DATA_FILE } = require('../server');

let server; let base;
function request(method, route, body, cookie) {
  return new Promise((resolve, reject) => {
    const req = http.request(`${base}${route}`, { method, headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) } }, res => {
      let text = ''; res.on('data', chunk => { text += chunk; }); res.on('end', () => resolve({ status: res.statusCode, body: text ? JSON.parse(text) : null, cookie: res.headers['set-cookie']?.[0] }));
    }); req.on('error', reject); if (body) req.write(JSON.stringify(body)); req.end();
  });
}
test.before(async () => { if (fs.existsSync(DATA_FILE)) fs.unlinkSync(DATA_FILE); server = createServer(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => { server.close(); if (fs.existsSync(DATA_FILE)) fs.unlinkSync(DATA_FILE); const dir = path.dirname(DATA_FILE); if (fs.existsSync(dir) && !fs.readdirSync(dir).length) fs.rmdirSync(dir); });

test('registers, rejects weak passwords, and prevents duplicate emails', async () => {
  assert.equal((await request('POST', '/api/auth/register', { email: 'test@example.com', password: 'short' })).status, 400);
  assert.equal((await request('POST', '/api/auth/register', { email: 'test@example.com', password: 'correct horse battery staple' })).status, 201);
  assert.equal((await request('POST', '/api/auth/register', { email: 'test@example.com', password: 'correct horse battery staple' })).status, 409);
});
test('logs in, protects onboarding, persists profile, and returns dashboard', async () => {
  await request('POST', '/api/auth/register', { email: 'user@example.com', password: 'correct horse battery staple' });
  assert.equal((await request('GET', '/api/dashboard')).status, 401);
  const login = await request('POST', '/api/auth/login', { email: 'user@example.com', password: 'correct horse battery staple' });
  assert.equal(login.status, 200); assert.match(login.cookie, /HttpOnly/);
  const cookie = login.cookie.split(';')[0];
  assert.equal((await request('POST', '/api/onboarding', { girlfriendName: 'Mira', anniversary: '2024-01-01' }, cookie)).status, 200);
  const dashboard = await request('GET', '/api/dashboard', null, cookie);
  assert.equal(dashboard.status, 200); assert.equal(dashboard.body.user.profile.girlfriendName, 'Mira'); assert.equal(typeof dashboard.body.stats.daysTogether, 'number');
  assert.equal((await request('POST', '/api/auth/logout', null, cookie)).status, 200);
  assert.equal((await request('GET', '/api/dashboard', null, cookie)).status, 401);
});
test('diary CRUD is authenticated, searchable, and user-owned', async () => {
  await request('POST', '/api/auth/register', { email: 'diary@example.com', password: 'correct horse battery staple' });
  const login = await request('POST', '/api/auth/login', { email: 'diary@example.com', password: 'correct horse battery staple' });
  const cookie = login.cookie.split(';')[0];
  const unauthenticated = await request('POST', '/api/diary', { category: 'personal', title: 'Food', value: 'Pasta' });
  assert.equal(unauthenticated.status, 401);
  const created = await request('POST', '/api/diary', { category: 'likes', title: 'Favourite flower', value: 'Lavender', visibility: 'private', entryDate: '2026-12-19' }, cookie);
  assert.equal(created.status, 201); const entryId = created.body.entry.id;
  const found = await request('GET', '/api/diary?q=lavender&category=likes', null, cookie);
  assert.equal(found.body.entries.length, 1); assert.equal(found.body.entries[0].id, entryId); assert.equal(found.body.entries[0].visibility, 'private');
  assert.equal((await request('PUT', `/api/diary/${entryId}`, { category: 'dreams', title: 'Dream destination', value: 'Kyoto', visibility: 'shared' }, cookie)).status, 200);
  assert.equal((await request('DELETE', `/api/diary/${entryId}`, null, cookie)).status, 200);
  assert.equal((await request('GET', '/api/diary', null, cookie)).body.entries.length, 0);
});
test('important dates and memories persist with validation and ownership', async () => {
  await request('POST', '/api/auth/register', { email: 'timeline@example.com', password: 'correct horse battery staple' });
  const login = await request('POST', '/api/auth/login', { email: 'timeline@example.com', password: 'correct horse battery staple' });
  const cookie = login.cookie.split(';')[0];
  assert.equal((await request('POST', '/api/important-dates', { title: 'Her birthday', eventDate: '2027-04-20', type: 'birthday', repeatsAnnually: true }, cookie)).status, 201);
  assert.equal((await request('POST', '/api/important-dates', { title: 'Broken date', eventDate: 'not-a-date', type: 'custom' }, cookie)).status, 400);
  const memory = await request('POST', '/api/memories', { title: 'First date', story: 'We talked until the cafe closed.', memoryDate: '2026-01-15' }, cookie);
  assert.equal(memory.status, 201);
  assert.equal((await request('GET', '/api/important-dates', null, cookie)).body.events[0].repeatsAnnually, true);
  assert.equal((await request('GET', '/api/memories', null, cookie)).body.memories[0].title, 'First date');
  assert.equal((await request('DELETE', `/api/memories/${memory.body.memory.id}`, null, cookie)).status, 200);
});
test('reminders, wishlist, and apology department persist per account', async () => {
  await request('POST', '/api/auth/register', { email: 'modules@example.com', password: 'correct horse battery staple' });
  const login = await request('POST', '/api/auth/login', { email: 'modules@example.com', password: 'correct horse battery staple' });
  const cookie = login.cookie.split(';')[0];
  assert.equal((await request('POST', '/api/reminders', { title: 'Order flowers', reminderDate: '2027-04-19', notes: 'Lavender bouquet' }, cookie)).status, 201);
  const wish = await request('POST', '/api/wishlist', { productName: 'Lavender set', category: 'skincare', priority: 'high', surpriseMode: true }, cookie);
  assert.equal(wish.status, 201); assert.equal(wish.body.item.surpriseMode, true);
  assert.equal((await request('POST', '/api/wishlist', { productName: '', category: 'other' }, cookie)).status, 400);
  assert.equal((await request('POST', '/api/apology/slap', {}, cookie)).body.virtualSlaps, 1);
  const apology = await request('POST', '/api/apologies', { title: 'I should have listened', text: 'I am sorry for dismissing your feelings.', action: 'I will listen before defending myself.', followUpDate: '2027-01-05' }, cookie);
  assert.equal(apology.status, 201);
  const summary = await request('GET', '/api/apology/summary', null, cookie);
  assert.equal(summary.body.virtualSlaps, 1); assert.equal(summary.body.apologies.length, 1);
  assert.equal((await request('DELETE', `/api/wishlist/${wish.body.item.id}`, null, cookie)).status, 200);
});
test('cards, AI retrieval, long-distance settings, and private cycle consent work', async () => {
  await request('POST', '/api/auth/register', { email: 'advanced@example.com', password: 'correct horse battery staple' });
  const login = await request('POST', '/api/auth/login', { email: 'advanced@example.com', password: 'correct horse battery staple' });
  const cookie = login.cookie.split(';')[0];
  await request('POST', '/api/diary', { category: 'likes', title: 'Favourite flower', value: 'Lavender' }, cookie);
  const card = await request('POST', '/api/cards', { category: 'birthday', recipientName: 'Mira', senderName: 'Sam', message: 'You make ordinary days beautiful.' }, cookie);
  assert.equal(card.status, 201); assert.match(card.body.shareText, /Mira/);
  const ai = await request('POST', '/api/assistant/ask', { question: 'What is her favourite flower?' }, cookie);
  assert.equal(ai.status, 200); assert.match(ai.body.answer, /Lavender/); assert.ok(ai.body.factsUsed.length >= 1);
  assert.equal((await request('PUT', '/api/long-distance', { enabled: true, partnerTimeZone: 'Asia/Calcutta', countdownTitle: 'Reunion', countdownDate: '2027-02-14' }, cookie)).status, 200);
  assert.equal((await request('GET', '/api/long-distance', null, cookie)).body.settings.enabled, true);
  assert.equal((await request('POST', '/api/cycle-tracker/cycles', { startDate: '2027-01-01' }, cookie)).status, 403);
  assert.equal((await request('POST', '/api/cycle-tracker/consent', { consent: true }, cookie)).status, 200);
  assert.equal((await request('POST', '/api/cycle-tracker/cycles', { startDate: '2027-01-01', cycleLength: 28, duration: 5 }, cookie)).status, 201);
  assert.equal((await request('DELETE', '/api/cycle-tracker', null, cookie)).status, 200);
  assert.equal((await request('GET', '/api/cycle-tracker', null, cookie)).body.enabled, false);
});
test('health and security boundaries stay intact', async () => {
  const health = await request('GET', '/api/health'); assert.equal(health.status, 200); assert.equal(health.body.ok, true);
  assert.equal((await request('GET', '/api/theme')).status, 401);
  await request('POST', '/api/auth/register', { email: 'theme@example.com', password: 'correct horse battery staple' });
  const login = await request('POST', '/api/auth/login', { email: 'theme@example.com', password: 'correct horse battery staple' });
  const cookie = login.cookie.split(';')[0];
  assert.equal((await request('PUT', '/api/theme', { theme: 'not-supported' }, cookie)).status, 400);
  const theme = await request('PUT', '/api/theme', { theme: 'lavender', blur: 18, opacity: .8 }, cookie);
  assert.equal(theme.status, 200); assert.equal(theme.body.theme.theme, 'lavender');
  assert.match(login.cookie, /HttpOnly/); assert.match(login.cookie, /SameSite=Lax/);
});
test('verification, password reset, export, and deletion are protected', async () => {
  await request('POST', '/api/auth/register', { email: 'security@example.com', password: 'correct horse battery staple' });
  const login = await request('POST', '/api/auth/login', { email: 'security@example.com', password: 'correct horse battery staple' });
  const cookie = login.cookie.split(';')[0];
  assert.equal((await request('POST', '/api/auth/verify/request', {}, cookie)).status, 202);
  assert.equal((await request('POST', '/api/auth/password-reset/request', { email: 'security@example.com' })).status, 202);
  const exportResponse = await request('GET', '/api/account/export', null, cookie);
  assert.equal(exportResponse.status, 200); assert.equal(exportResponse.body.user.email, 'security@example.com'); assert.equal(exportResponse.body.user.passwordHash, undefined);
  const deletion = await request('POST', '/api/account/delete', { confirm: 'DELETE' }, cookie);
  assert.equal(deletion.status, 200);
  assert.equal((await request('GET', '/api/account/export', null, cookie)).status, 401);
});
