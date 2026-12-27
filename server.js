const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { URL } = require('node:url');
const { rateLimit, securityHeaders, sameOrigin, resetToken } = require('./security');

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, 'data');
const DATA_FILE = path.join(DATA_DIR, 'store.json');
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function ensureStore() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify({ users: [], sessions: [] }, null, 2));
  }
}

function readStore() {
  ensureStore();
  try { return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); }
  catch { return { users: [], sessions: [] }; }
}

function writeStore(store) {
  ensureStore();
  const temp = `${DATA_FILE}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(store, null, 2));
  fs.renameSync(temp, DATA_FILE);
}

function id() { return crypto.randomUUID(); }
function now() { return new Date().toISOString(); }
function hash(value) { return crypto.createHash('sha256').update(value).digest('hex'); }
function passwordHash(password, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = crypto.pbkdf2Sync(password, salt, 120000, 32, 'sha256').toString('hex');
  return `pbkdf2$120000$${salt}$${derived}`;
}
function passwordMatches(password, stored) {
  const [, rounds, salt, expected] = String(stored).split('$');
  if (!rounds || !salt || !expected) return false;
  const actual = crypto.pbkdf2Sync(password, salt, Number(rounds), 32, 'sha256').toString('hex');
  return crypto.timingSafeEqual(Buffer.from(actual), Buffer.from(expected));
}

function cleanUser(user) {
  return { id: user.id, email: user.email, createdAt: user.createdAt, profile: user.profile || null };
}
function parseCookies(req) {
  return Object.fromEntries((req.headers.cookie || '').split(';').filter(Boolean).map(part => {
    const index = part.indexOf('=');
    return [part.slice(0, index).trim(), decodeURIComponent(part.slice(index + 1).trim())];
  }));
}
function sessionUser(req, store) {
  const token = parseCookies(req).ll_session;
  if (!token) return null;
  const session = store.sessions.find(item => item.tokenHash === hash(token) && item.expiresAt > Date.now());
  return session ? store.users.find(user => user.id === session.userId) : null;
}
function cookieHeader(token, maxAge) {
  return `ll_session=${encodeURIComponent(token)}; Max-Age=${maxAge}; Path=/; HttpOnly; SameSite=Lax${isProduction ? '; Secure' : ''}`;
}
function send(res, status, payload, headers = {}) {
  const body = payload === null ? '' : JSON.stringify(payload);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}
function sendFile(res, file, contentType) {
  res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'no-cache' });
  res.end(fs.readFileSync(path.join(ROOT, file)));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => { body += chunk; if (body.length > 100000) req.destroy(); });
    req.on('end', () => { try { resolve(body ? JSON.parse(body) : {}); } catch { reject(new Error('Invalid JSON')); } });
    req.on('error', reject);
  });
}
function text(value, max = 120) { return typeof value === 'string' ? value.trim().slice(0, max) : ''; }
function email(value) { return text(value, 254).toLowerCase(); }
function validPassword(value) { return typeof value === 'string' && value.length >= 8 && value.length <= 128; }
function daysTogether(startDate) {
  if (!startDate) return null;
  const start = new Date(`${startDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime())) return null;
  return Math.max(0, Math.floor((Date.now() - start.getTime()) / 86400000));
}
function nextBirthday(date) {
  if (!date) return null;
  const source = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(source.getTime())) return null;
  const today = new Date();
  let next = new Date(Date.UTC(today.getUTCFullYear(), source.getUTCMonth(), source.getUTCDate()));
  if (next.getTime() < Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())) next.setUTCFullYear(next.getUTCFullYear() + 1);
  return Math.ceil((next - new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()))) / 86400000);
}
const DIARY_CATEGORIES = new Set(['personal', 'dreams', 'likes', 'family', 'career', 'memory']);
const DIARY_VISIBILITY = new Set(['private', 'shared']);
function cleanDiary(entry) {
  return { id: entry.id, category: entry.category, title: entry.title, value: entry.value, entryDate: entry.entryDate || null, reminderDate: entry.reminderDate || null, visibility: entry.visibility, createdAt: entry.createdAt, updatedAt: entry.updatedAt };
}
function validateDiary(body) {
  const category = text(body.category, 20); const title = text(body.title, 120); const value = text(body.value, 2000);
  if (!DIARY_CATEGORIES.has(category)) return { error: 'Choose a valid diary category.' };
  if (!title || !value) return { error: 'A diary entry needs a title and some details.' };
  const visibility = text(body.visibility, 10) || 'private';
  if (!DIARY_VISIBILITY.has(visibility)) return { error: 'Choose private or shared visibility.' };
  return { entry: { category, title, value, entryDate: text(body.entryDate, 10) || null, reminderDate: text(body.reminderDate, 10) || null, visibility } };
}
const DATE_TYPES = new Set(['birthday', 'anniversary', 'first-meeting', 'first-date', 'family', 'exam', 'custom']);
function validDate(value) { return !value || /^\d{4}-\d{2}-\d{2}$/.test(value); }
function cleanDateEvent(event) { return { id: event.id, title: event.title, eventDate: event.eventDate, type: event.type, repeatsAnnually: event.repeatsAnnually, notes: event.notes, createdAt: event.createdAt, updatedAt: event.updatedAt }; }
function validateDateEvent(body) {
  const title = text(body.title, 120); const eventDate = text(body.eventDate, 10); const type = text(body.type, 20) || 'custom';
  if (!title || !validDate(eventDate)) return { error: 'A date needs a title and a valid date.' };
  if (!DATE_TYPES.has(type)) return { error: 'Choose a valid important-date type.' };
  return { event: { title, eventDate, type, repeatsAnnually: Boolean(body.repeatsAnnually), notes: text(body.notes, 1000) } };
}
function cleanMemory(memory) { return { id: memory.id, title: memory.title, story: memory.story, memoryDate: memory.memoryDate || null, createdAt: memory.createdAt, updatedAt: memory.updatedAt }; }
function validateMemory(body) {
  const title = text(body.title, 120); const story = text(body.story, 3000); const memoryDate = text(body.memoryDate, 10);
  if (!title || !story || !validDate(memoryDate)) return { error: 'A memory needs a title, story, and valid date if provided.' };
  return { memory: { title, story, memoryDate: memoryDate || null } };
}
const WISHLIST_CATEGORIES = new Set(['skincare', 'makeup', 'clothing', 'jewellery', 'electronics', 'books', 'food', 'experiences', 'travel', 'other']);
const WISHLIST_STATUSES = new Set(['want-to-buy', 'planning', 'purchased', 'gifted', 'postponed']);
function cleanReminder(item) { return { id: item.id, title: item.title, reminderDate: item.reminderDate, type: item.type, notes: item.notes, completed: item.completed, createdAt: item.createdAt }; }
function validateReminder(body) { const title=text(body.title,120), reminderDate=text(body.reminderDate,10), type=text(body.type,20)||'custom'; if(!title||!validDate(reminderDate))return {error:'A reminder needs a title and valid date.'}; return {reminder:{title,reminderDate,type,notes:text(body.notes,1000),completed:false}}; }
function cleanWishlist(item) { return { id:item.id, productName:item.productName, productUrl:item.productUrl, estimatedPrice:item.estimatedPrice, category:item.category, priority:item.priority, mentionedDate:item.mentionedDate, occasion:item.occasion, notes:item.notes, status:item.status, surpriseMode:item.surpriseMode, createdAt:item.createdAt, updatedAt:item.updatedAt }; }
function validateWishlist(body) { const productName=text(body.productName,140), category=text(body.category,20)||'other', status=text(body.status,20)||'want-to-buy', priority=text(body.priority,10)||'medium'; if(!productName||!WISHLIST_CATEGORIES.has(category)||!WISHLIST_STATUSES.has(status)||!['low','medium','high'].includes(priority))return {error:'Enter a product name and choose valid category, priority, and status.'}; return {item:{productName,productUrl:text(body.productUrl,500),estimatedPrice:text(body.estimatedPrice,30),category,priority,mentionedDate:text(body.mentionedDate,10)||null,occasion:text(body.occasion,120),notes:text(body.notes,1000),status,surpriseMode:Boolean(body.surpriseMode)}}; }
function cleanApology(item) { return { id:item.id, title:item.title, text:item.text, action:item.action, followUpDate:item.followUpDate, createdAt:item.createdAt }; }
function cleanCard(card) { return { id:card.id, category:card.category, template:card.template, recipientName:card.recipientName, senderName:card.senderName, message:card.message, accent:card.accent, createdAt:card.createdAt }; }
const CARD_CATEGORIES=new Set(['birthday','anniversary','apology','everyday']);
function validateCard(body){const category=text(body.category,20)||'everyday',messageValue=text(body.message,3000),recipientName=text(body.recipientName,80);if(!CARD_CATEGORIES.has(category)||!messageValue||!recipientName)return {error:'Choose a card category, recipient name, and message.'};return {card:{category,template:text(body.template,40)||'classic',recipientName,senderName:text(body.senderName,80),message:messageValue,accent:text(body.accent,20)||'rose'}};}
const THEMES=new Set(['soft-pink','lavender','midnight','cream','cherry','rose-gold','dark-romantic','pastel']);
function cleanTheme(theme){return {theme:theme.theme,accent:theme.accent,blur:theme.blur,opacity:theme.opacity,updatedAt:theme.updatedAt};}

async function handler(req, res) {
  Object.entries(securityHeaders()).forEach(([key, value]) => res.setHeader(key, value));
  if (!rateLimit(req, req.url.startsWith('/api/auth') ? 30 : 180)) return send(res, 429, { error: 'Too many requests. Please try again shortly.' });
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !sameOrigin(req)) return send(res, 403, { error: 'Cross-site request blocked.' });
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const store = readStore();
  const user = sessionUser(req, store);
  try {
    if (req.method === 'GET' && url.pathname === '/') return sendFile(res, 'index.html', 'text/html; charset=utf-8');
    if (req.method === 'GET' && url.pathname === '/style.css') return sendFile(res, 'style.css', 'text/css; charset=utf-8');
    if (req.method === 'GET' && url.pathname === '/script.js') { res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' }); return res.end(`${fs.readFileSync(path.join(ROOT, 'script.js'), 'utf8')}\n${fs.readFileSync(path.join(ROOT, 'modules.js'), 'utf8')}\n${fs.readFileSync(path.join(ROOT, 'advanced.js'), 'utf8')}\n${fs.readFileSync(path.join(ROOT, 'finishing.js'), 'utf8')}`); }
    if (req.method === 'GET' && url.pathname === '/api/health') return send(res, 200, { ok: true, service: 'loveledger' });
    if (req.method === 'POST' && url.pathname === '/api/auth/register') {
      const body = await readBody(req);
      const address = email(body.email);
      if (!/^\S+@\S+\.\S+$/.test(address)) return send(res, 400, { error: 'Enter a valid email address.' });
      if (!validPassword(body.password)) return send(res, 400, { error: 'Password must be 8–128 characters.' });
      if (store.users.some(item => item.email === address)) return send(res, 409, { error: 'An account with this email already exists.' });
      const created = { id: id(), email: address, passwordHash: passwordHash(body.password), createdAt: now(), profile: null };
      store.users.push(created); writeStore(store);
      return send(res, 201, { user: cleanUser(created), requiresOnboarding: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/auth/login') {
      const body = await readBody(req);
      const found = store.users.find(item => item.email === email(body.email));
      if (!found || !passwordMatches(body.password || '', found.passwordHash)) return send(res, 401, { error: 'Email or password is incorrect.' });
      const token = crypto.randomBytes(32).toString('base64url');
      store.sessions = store.sessions.filter(item => item.expiresAt > Date.now());
      store.sessions.push({ id: id(), userId: found.id, tokenHash: hash(token), expiresAt: Date.now() + 1000 * 60 * 60 * 24 * 14, createdAt: now() });
      writeStore(store);
      return send(res, 200, { user: cleanUser(found), requiresOnboarding: !found.profile }, { 'Set-Cookie': cookieHeader(token, 60 * 60 * 24 * 14) });
    }
    if (req.method === 'POST' && url.pathname === '/api/auth/logout') {
      const token = parseCookies(req).ll_session;
      store.sessions = store.sessions.filter(item => item.tokenHash !== hash(token || '')); writeStore(store);
      return send(res, 200, { ok: true }, { 'Set-Cookie': cookieHeader('', 0) });
    }
    if (req.method === 'POST' && url.pathname === '/api/auth/verify/request') {
      if (!user) return send(res, 401, { error: 'Authentication required.' });
      const token = resetToken(); user.verificationTokenHash = hash(token); writeStore(store);
      return send(res, 202, { message: 'If email delivery is configured, a verification message will be sent.' });
    }
    if (req.method === 'POST' && url.pathname === '/api/auth/verify/confirm') {
      const body = await readBody(req); const found = store.users.find(item => item.verificationTokenHash === hash(text(body.token, 200)));
      if (!found) return send(res, 400, { error: 'Verification token is invalid or expired.' });
      found.emailVerifiedAt = now(); found.verificationTokenHash = null; writeStore(store); return send(res, 200, { verified: true });
    }
    if (req.method === 'POST' && url.pathname === '/api/auth/password-reset/request') {
      const body = await readBody(req); const found = store.users.find(item => item.email === email(body.email));
      if (found) { const token = resetToken(); found.resetTokenHash = hash(token); found.resetTokenExpiresAt = Date.now() + 15 * 60 * 1000; writeStore(store); }
      return send(res, 202, { message: 'If that email belongs to an account, reset instructions will be sent.' });
    }
    if (req.method === 'POST' && url.pathname === '/api/auth/password-reset/confirm') {
      const body = await readBody(req); const found = store.users.find(item => item.resetTokenHash === hash(text(body.token, 200)) && item.resetTokenExpiresAt > Date.now());
      if (!found || !validPassword(body.password)) return send(res, 400, { error: 'Reset token or new password is invalid.' });
      found.passwordHash = passwordHash(body.password); found.resetTokenHash = null; found.resetTokenExpiresAt = null; store.sessions = store.sessions.filter(item => item.userId !== found.id); writeStore(store); return send(res, 200, { reset: true });
    }
    if (req.method === 'GET' && url.pathname === '/api/account/export') {
      if (!user) return send(res, 401, { error: 'Authentication required.' });
      const exported = { exportedAt: now(), user: { id: user.id, email: user.email, createdAt: user.createdAt, profile: user.profile }, diary: user.diary || [], importantDates: user.importantDates || [], memories: user.memories || [], reminders: user.reminders || [], wishlist: user.wishlist || [], apologies: user.apologies || [], cards: user.cards || [], longDistance: user.longDistance || null, theme: user.theme || null };
      return send(res, 200, exported, { 'Content-Disposition': 'attachment; filename="loveledger-export.json"' });
    }
    if ((req.method === 'DELETE' && url.pathname === '/api/account') || (req.method === 'POST' && url.pathname === '/api/account/delete')) {
      if (!user) return send(res, 401, { error: 'Authentication required.' });
      const body = await readBody(req); if (body.confirm !== 'DELETE') return send(res, 400, { error: 'Type DELETE to confirm account deletion.' });
      store.users = store.users.filter(item => item.id !== user.id); store.sessions = store.sessions.filter(item => item.userId !== user.id); writeStore(store); return send(res, 200, { deleted: true }, { 'Set-Cookie': cookieHeader('', 0) });
    }
    if (req.method === 'GET' && url.pathname === '/api/me') return send(res, user ? 200 : 401, user ? { user: cleanUser(user) } : { error: 'Authentication required.' });
    if (req.method === 'POST' && url.pathname === '/api/onboarding') {
      if (!user) return send(res, 401, { error: 'Authentication required.' });
      const body = await readBody(req);
      const girlfriendName = text(body.girlfriendName, 80);
      if (girlfriendName.length < 1) return send(res, 400, { error: "Tell us your girlfriend's name to personalize LoveLedger." });
      user.profile = { girlfriendName, nickname: text(body.nickname, 80), anniversary: text(body.anniversary, 10), favoriteColor: text(body.favoriteColor, 40), updatedAt: now() };
      writeStore(store); return send(res, 200, { user: cleanUser(user) });
    }
    if (url.pathname === '/api/diary' && req.method === 'GET') {
      if (!user) return send(res, 401, { error: 'Authentication required.' });
      const query = text(url.searchParams.get('q') || '', 120).toLowerCase();
      const category = text(url.searchParams.get('category') || '', 20);
      const entries = (user.diary || []).filter(entry => (!category || entry.category === category) && (!query || `${entry.title} ${entry.value}`.toLowerCase().includes(query))).map(cleanDiary).sort((a, b) => (b.entryDate || b.createdAt).localeCompare(a.entryDate || a.createdAt));
      return send(res, 200, { entries });
    }
    if (url.pathname === '/api/diary' && req.method === 'POST') {
      if (!user) return send(res, 401, { error: 'Authentication required.' });
      const body = await readBody(req); const validation = validateDiary(body); if (validation.error) return send(res, 400, { error: validation.error });
      const entry = { id: id(), ...validation.entry, createdAt: now(), updatedAt: now() }; user.diary = user.diary || []; user.diary.push(entry); writeStore(store); return send(res, 201, { entry: cleanDiary(entry) });
    }
    const diaryMatch = url.pathname.match(/^\/api\/diary\/([^/]+)$/);
    if (diaryMatch && ['PUT', 'DELETE'].includes(req.method)) {
      if (!user) return send(res, 401, { error: 'Authentication required.' });
      const entries = user.diary || []; const index = entries.findIndex(entry => entry.id === diaryMatch[1]); if (index < 0) return send(res, 404, { error: 'Diary entry not found.' });
      if (req.method === 'DELETE') { entries.splice(index, 1); user.diary = entries; writeStore(store); return send(res, 200, { ok: true }); }
      const body = await readBody(req); const validation = validateDiary(body); if (validation.error) return send(res, 400, { error: validation.error });
      entries[index] = { ...entries[index], ...validation.entry, updatedAt: now() }; writeStore(store); return send(res, 200, { entry: cleanDiary(entries[index]) });
    }
    if (url.pathname === '/api/important-dates' && req.method === 'GET') {
      if (!user) return send(res, 401, { error: 'Authentication required.' });
      return send(res, 200, { events: (user.importantDates || []).map(cleanDateEvent).sort((a, b) => a.eventDate.localeCompare(b.eventDate)) });
    }
    if (url.pathname === '/api/important-dates' && req.method === 'POST') {
      if (!user) return send(res, 401, { error: 'Authentication required.' });
      const validation = validateDateEvent(await readBody(req)); if (validation.error) return send(res, 400, { error: validation.error });
      const event = { id: id(), ...validation.event, createdAt: now(), updatedAt: now() }; user.importantDates = user.importantDates || []; user.importantDates.push(event); writeStore(store); return send(res, 201, { event: cleanDateEvent(event) });
    }
    const dateMatch = url.pathname.match(/^\/api\/important-dates\/([^/]+)$/);
    if (dateMatch && ['PUT', 'DELETE'].includes(req.method)) {
      if (!user) return send(res, 401, { error: 'Authentication required.' }); const events = user.importantDates || []; const index = events.findIndex(event => event.id === dateMatch[1]); if (index < 0) return send(res, 404, { error: 'Important date not found.' });
      if (req.method === 'DELETE') { events.splice(index, 1); writeStore(store); return send(res, 200, { ok: true }); }
      const validation = validateDateEvent(await readBody(req)); if (validation.error) return send(res, 400, { error: validation.error }); events[index] = { ...events[index], ...validation.event, updatedAt: now() }; writeStore(store); return send(res, 200, { event: cleanDateEvent(events[index]) });
    }
    if (url.pathname === '/api/memories' && req.method === 'GET') {
      if (!user) return send(res, 401, { error: 'Authentication required.' }); return send(res, 200, { memories: (user.memories || []).map(cleanMemory).sort((a, b) => (b.memoryDate || b.createdAt).localeCompare(a.memoryDate || a.createdAt)) });
    }
    if (url.pathname === '/api/memories' && req.method === 'POST') {
      if (!user) return send(res, 401, { error: 'Authentication required.' }); const validation = validateMemory(await readBody(req)); if (validation.error) return send(res, 400, { error: validation.error });
      const memory = { id: id(), ...validation.memory, createdAt: now(), updatedAt: now() }; user.memories = user.memories || []; user.memories.push(memory); writeStore(store); return send(res, 201, { memory: cleanMemory(memory) });
    }
    const memoryMatch = url.pathname.match(/^\/api\/memories\/([^/]+)$/);
    if (memoryMatch && req.method === 'DELETE') {
      if (!user) return send(res, 401, { error: 'Authentication required.' }); const memories = user.memories || []; const index = memories.findIndex(memory => memory.id === memoryMatch[1]); if (index < 0) return send(res, 404, { error: 'Memory not found.' }); memories.splice(index, 1); writeStore(store); return send(res, 200, { ok: true });
    }
    if (url.pathname === '/api/reminders' && req.method === 'GET') { if (!user) return send(res,401,{error:'Authentication required.'}); return send(res,200,{reminders:(user.reminders||[]).map(cleanReminder).sort((a,b)=>a.reminderDate.localeCompare(b.reminderDate))}); }
    if (url.pathname === '/api/reminders' && req.method === 'POST') { if (!user) return send(res,401,{error:'Authentication required.'}); const validation=validateReminder(await readBody(req)); if(validation.error)return send(res,400,{error:validation.error}); const item={id:id(),...validation.reminder,createdAt:now()}; user.reminders=user.reminders||[];user.reminders.push(item);writeStore(store);return send(res,201,{reminder:cleanReminder(item)}); }
    const reminderMatch=url.pathname.match(/^\/api\/reminders\/([^/]+)$/); if(reminderMatch&&req.method==='DELETE'){if(!user)return send(res,401,{error:'Authentication required.'});const items=user.reminders||[];const index=items.findIndex(item=>item.id===reminderMatch[1]);if(index<0)return send(res,404,{error:'Reminder not found.'});items.splice(index,1);writeStore(store);return send(res,200,{ok:true});}
    if (url.pathname === '/api/wishlist' && req.method === 'GET') { if(!user)return send(res,401,{error:'Authentication required.'}); return send(res,200,{items:(user.wishlist||[]).map(cleanWishlist).sort((a,b)=>({high:0,medium:1,low:2}[a.priority]-{high:0,medium:1,low:2}[b.priority]))}); }
    if (url.pathname === '/api/wishlist' && req.method === 'POST') { if(!user)return send(res,401,{error:'Authentication required.'});const validation=validateWishlist(await readBody(req));if(validation.error)return send(res,400,{error:validation.error});const item={id:id(),...validation.item,createdAt:now(),updatedAt:now()};user.wishlist=user.wishlist||[];user.wishlist.push(item);writeStore(store);return send(res,201,{item:cleanWishlist(item)}); }
    const wishlistMatch=url.pathname.match(/^\/api\/wishlist\/([^/]+)$/);if(wishlistMatch&&['PUT','DELETE'].includes(req.method)){if(!user)return send(res,401,{error:'Authentication required.'});const items=user.wishlist||[];const index=items.findIndex(item=>item.id===wishlistMatch[1]);if(index<0)return send(res,404,{error:'Wishlist item not found.'});if(req.method==='DELETE'){items.splice(index,1);writeStore(store);return send(res,200,{ok:true})}const validation=validateWishlist(await readBody(req));if(validation.error)return send(res,400,{error:validation.error});items[index]={...items[index],...validation.item,updatedAt:now()};writeStore(store);return send(res,200,{item:cleanWishlist(items[index])});}
    if (url.pathname === '/api/apology/summary' && req.method === 'GET') { if(!user)return send(res,401,{error:'Authentication required.'});return send(res,200,{virtualSlaps:user.virtualSlaps||0,apologies:(user.apologies||[]).map(cleanApology)}); }
    if (url.pathname === '/api/apology/slap' && req.method === 'POST') { if(!user)return send(res,401,{error:'Authentication required.'});user.virtualSlaps=(user.virtualSlaps||0)+1;writeStore(store);return send(res,201,{virtualSlaps:user.virtualSlaps,message:'Virtual only. No humans harmed.'}); }
    if (url.pathname === '/api/apologies' && req.method === 'POST') { if(!user)return send(res,401,{error:'Authentication required.'});const body=await readBody(req);const textValue=text(body.text,4000);if(!textValue)return send(res,400,{error:'Write an accountable apology first.'});const item={id:id(),title:text(body.title,120)||'A sincere apology',text:textValue,action:text(body.action,1000),followUpDate:text(body.followUpDate,10)||null,createdAt:now()};user.apologies=user.apologies||[];user.apologies.push(item);writeStore(store);return send(res,201,{apology:cleanApology(item)});}
    const apologyMatch=url.pathname.match(/^\/api\/apologies\/([^/]+)$/);if(apologyMatch&&req.method==='DELETE'){if(!user)return send(res,401,{error:'Authentication required.'});const items=user.apologies||[];const index=items.findIndex(item=>item.id===apologyMatch[1]);if(index<0)return send(res,404,{error:'Apology not found.'});items.splice(index,1);writeStore(store);return send(res,200,{ok:true});}
    if(url.pathname==='/api/cards'&&req.method==='GET'){if(!user)return send(res,401,{error:'Authentication required.'});return send(res,200,{cards:(user.cards||[]).map(cleanCard)});}
    if(url.pathname==='/api/cards'&&req.method==='POST'){if(!user)return send(res,401,{error:'Authentication required.'});const validation=validateCard(await readBody(req));if(validation.error)return send(res,400,{error:validation.error});const card={id:id(),...validation.card,createdAt:now()};user.cards=user.cards||[];user.cards.push(card);writeStore(store);return send(res,201,{card:cleanCard(card),shareText:`${card.recipientName}, ${card.message}\n\n— ${card.senderName||'Someone who cares about you'} 💗`});}
    if(url.pathname==='/api/cards/templates'&&req.method==='GET')return send(res,200,{templates:[{id:'soft-rose',name:'Soft Rose',category:'everyday'},{id:'birthday-sparkle',name:'Birthday Sparkle',category:'birthday'},{id:'our-journey',name:'Our Journey',category:'anniversary'},{id:'accountable-sorry',name:'Accountable Sorry',category:'apology'}]});
    if(url.pathname==='/api/assistant/ask'&&req.method==='POST'){if(!user)return send(res,401,{error:'Authentication required.'});const question=text((await readBody(req)).question,500);if(!question)return send(res,400,{error:'Ask a relationship question.'});const q=question.toLowerCase();const facts=[];(user.diary||[]).forEach(item=>{if(`${item.title} ${item.value}`.toLowerCase().split(' ').some(word=>word.length>3&&q.includes(word)))facts.push(`${item.title}: ${item.value}`)});if(q.includes('favourite')||q.includes('favorite'))facts.push(...(user.diary||[]).filter(item=>/favo[u]?rite/i.test(item.title)).map(item=>`${item.title}: ${item.value}`));let answer;if(facts.length)answer=`I found these saved facts: ${facts.slice(0,3).join(' · ')}. Use them as a thoughtful starting point, and ask her rather than assuming how she feels. 💗`;else if(q.includes('argument')||q.includes('sorry'))answer='Start with accountability: name what you did, listen without defending yourself, and offer one specific change. Do not pressure her to forgive you immediately.';else if(q.includes('happy')||q.includes('surprise'))answer='I do not know enough yet to personalize this. A small check-in, a favourite treat, or asking whether she wants company is a good low-pressure start.';else answer='I do not know that yet. Save a relevant detail in Her Handbook, or ask her directly with curiosity and care.';user.assistantHistory=user.assistantHistory||[];user.assistantHistory.push({id:id(),question,answer,createdAt:now()});writeStore(store);return send(res,200,{answer,factsUsed:facts.slice(0,3),saved:true});}
    if(url.pathname==='/api/assistant/history'&&req.method==='GET'){if(!user)return send(res,401,{error:'Authentication required.'});return send(res,200,{messages:(user.assistantHistory||[]).slice(-20)});}
    if(url.pathname==='/api/assistant/history'&&req.method==='DELETE'){if(!user)return send(res,401,{error:'Authentication required.'});user.assistantHistory=[];writeStore(store);return send(res,200,{ok:true});}
    if(url.pathname==='/api/long-distance'&&req.method==='GET'){if(!user)return send(res,401,{error:'Authentication required.'});return send(res,200,{settings:user.longDistance||{enabled:false,partnerTimeZone:'UTC',countdownTitle:'Next reunion',countdownDate:null,bucketList:[]}});}
    if(url.pathname==='/api/long-distance'&&req.method==='PUT'){if(!user)return send(res,401,{error:'Authentication required.'});const body=await readBody(req);user.longDistance={enabled:Boolean(body.enabled),partnerTimeZone:text(body.partnerTimeZone,60)||'UTC',countdownTitle:text(body.countdownTitle,120)||'Next reunion',countdownDate:validDate(text(body.countdownDate,10))?text(body.countdownDate,10)||null:null,bucketList:Array.isArray(body.bucketList)?body.bucketList.slice(0,50).map(item=>text(item,160)).filter(Boolean):[]};writeStore(store);return send(res,200,{settings:user.longDistance});}
    if(url.pathname==='/api/cycle-tracker'&&req.method==='GET'){if(!user)return send(res,401,{error:'Authentication required.'});const tracker=user.cycleTracker;return send(res,200,{enabled:Boolean(tracker?.consent),consentAt:tracker?.consentAt||null,cycles:tracker?.consent?(tracker.cycles||[]):[]});}
    if(url.pathname==='/api/cycle-tracker/consent'&&req.method==='POST'){if(!user)return send(res,401,{error:'Authentication required.'});const body=await readBody(req);if(body.consent!==true){user.cycleTracker=null;writeStore(store);return send(res,200,{enabled:false});}user.cycleTracker={consent:true,consentAt:now(),cycles:user.cycleTracker?.cycles||[]};writeStore(store);return send(res,200,{enabled:true,consentAt:user.cycleTracker.consentAt});}
    if(url.pathname==='/api/cycle-tracker/cycles'&&req.method==='POST'){if(!user)return send(res,401,{error:'Authentication required.'});if(!user.cycleTracker?.consent)return send(res,403,{error:'Explicit consent is required before recording cycle data.'});const body=await readBody(req);const startDate=text(body.startDate,10);if(!validDate(startDate))return send(res,400,{error:'Enter a valid start date.'});const cycle={id:id(),startDate,cycleLength:Number(body.cycleLength)||28,duration:Number(body.duration)||5,symptoms:text(body.symptoms,500),notes:text(body.notes,1000),createdAt:now()};user.cycleTracker.cycles=user.cycleTracker.cycles||[];user.cycleTracker.cycles.push(cycle);writeStore(store);return send(res,201,{cycle});}
    if(url.pathname==='/api/cycle-tracker'&&req.method==='DELETE'){if(!user)return send(res,401,{error:'Authentication required.'});user.cycleTracker=null;writeStore(store);return send(res,200,{ok:true});}
    if(url.pathname==='/api/theme'&&req.method==='GET'){if(!user)return send(res,401,{error:'Authentication required.'});return send(res,200,{theme:cleanTheme(user.theme||{theme:'soft-pink',accent:'#f25b8b',blur:12,opacity:.9,updatedAt:null})});}
    if(url.pathname==='/api/theme'&&req.method==='PUT'){if(!user)return send(res,401,{error:'Authentication required.'});const body=await readBody(req);const selected=text(body.theme,30)||'soft-pink';if(!THEMES.has(selected))return send(res,400,{error:'Choose a supported theme.'});user.theme={theme:selected,accent:text(body.accent,20)||'#f25b8b',blur:Math.min(30,Math.max(0,Number(body.blur)||12)),opacity:Math.min(1,Math.max(.5,Number(body.opacity)||.9)),updatedAt:now()};writeStore(store);return send(res,200,{theme:cleanTheme(user.theme)});}
    if (req.method === 'GET' && url.pathname === '/api/dashboard') {
      if (!user) return send(res, 401, { error: 'Authentication required.' });
      const profile = user.profile;
      if (!profile) return send(res, 200, { needsOnboarding: true });
      return send(res, 200, { needsOnboarding: false, user: cleanUser(user), stats: { daysTogether: daysTogether(profile.anniversary), birthdayCountdown: null, memories: (user.memories || []).length, wishlist: (user.wishlist || []).filter(item=>!['gifted','postponed'].includes(item.status)).length, slaps: user.virtualSlaps||0 }, tip: 'Small, thoughtful consistency is more romantic than one grand gesture.', nextAction: `Add one detail about ${profile.girlfriendName} that you never want to forget.` });
    }
    return send(res, 404, { error: 'Not found.' });
  } catch (error) { return send(res, error.message === 'Invalid JSON' ? 400 : 500, { error: error.message === 'Invalid JSON' ? error.message : 'Something went wrong.' }); }
}

function createServer() { return http.createServer(handler); }
if (require.main === module) createServer().listen(PORT, () => console.log(`LoveLedger running at http://localhost:${PORT}`));
module.exports = { createServer, handler, passwordHash, passwordMatches, readStore, DATA_FILE };
