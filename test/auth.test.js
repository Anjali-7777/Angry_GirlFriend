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
