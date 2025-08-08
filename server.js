// server.js
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcrypt');
const helmet = require('helmet');
const bodyParser = require('body-parser');
const path = require('path');

const { db, run, all, get } = require('./db');

const PORT = process.env.PORT || 3000;
const app = express();

app.use(helmet());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));
app.use(session({
  secret: 'change_this_secret_in_production',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 1000 * 60 * 60 * 24 * 7 } // 7 days
}));

// Run migrations
const fs = require('fs');
const sql = fs.readFileSync(path.join(__dirname, 'migrations.sql'), 'utf8');
db.exec(sql, (err) => { if (err) console.error("Migration error:", err); });

// --- Auth middleware
function requireAuth(req, res, next) {
  if (req.session && req.session.userId) next();
  else res.status(401).json({ error: 'Unauthorized' });
}

// --- Routes
app.post('/api/register', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) return res.status(400).json({ error: 'Missing fields' });
    const hash = await bcrypt.hash(password, 10);
    await run('INSERT INTO users (username, password_hash) VALUES (?, ?)', [username, hash]);
    res.json({ ok: true });
  } catch (e) {
    if (e && e.message && e.message.includes('UNIQUE')) res.status(400).json({ error: 'Username taken' });
    else res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    const user = await get('SELECT * FROM users WHERE username = ?', [username]);
    if (!user) return res.status(400).json({ error: 'Invalid credentials' });
    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) return res.status(400).json({ error: 'Invalid credentials' });
    req.session.userId = user.id;
    req.session.username = user.username;
    res.json({ ok: true, username: user.username });
  } catch (e) {
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

// Get transactions (last 1 year by default or between dates)
app.get('/api/transactions', requireAuth, async (req, res) => {
  const userId = req.session.userId;
  const { from, to } = req.query;
  let q = 'SELECT * FROM transactions WHERE user_id = ?';
  const params = [userId];

  if (from) { q += ' AND date >= ?'; params.push(from); }
  else {
    // default from = one year ago (inclusive)
    const oneYearAgo = new Date();
    oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
    q += ' AND date >= ?'; params.push(oneYearAgo.toISOString().slice(0,10));
  }

  if (to) { q += ' AND date <= ?'; params.push(to); }

  q += ' ORDER BY date DESC';
  try {
    const rows = await all(q, params);
    res.json({ rows });
  } catch (e) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Add transaction
app.post('/api/transactions', requireAuth, async (req, res) => {
  const userId = req.session.userId;
  const { type, amount, category, note, date } = req.body;
  if (!type || !amount || !date) return res.status(400).json({ error: 'Missing fields' });
  try {
    await run(
      'INSERT INTO transactions (user_id, type, amount, category, note, date) VALUES (?, ?, ?, ?, ?, ?)',
      [userId, type, amount, category || '', note || '', date]
    );
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: 'Server error' });
  }
});

// Delete a transaction (only owner)
app.delete('/api/transactions/:id', requireAuth, async (req, res) => {
  const userId = req.session.userId;
  const id = req.params.id;
  try {
    const row = await get('SELECT user_id FROM transactions WHERE id = ?', [id]);
    if (!row) return res.status(404).json({ error: 'Not found' });
    if (row.user_id !== userId) return res.status(403).json({ error: 'Forbidden' });
    await run('DELETE FROM transactions WHERE id = ?', [id]);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: 'Server error' });
  }
});

app.get('/api/me', (req, res) => {
  if (req.session.userId) res.json({ username: req.session.username });
  else res.json({ username: null });
});

// --- Cleanup job: ลบรายการเก่ากว่า 1 ปี (รันทุก 24 ชม)
const CLEANUP_INTERVAL = 1000 * 60 * 60 * 24; // 24h
async function cleanupOldTransactions(){
  try {
    const oneYearAgo = new Date();
    oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
    const cutoff = oneYearAgo.toISOString().slice(0,10);
    await run('DELETE FROM transactions WHERE date < ?', [cutoff]);
    console.log('Cleanup done, removed transactions before', cutoff);
  } catch (e) {
    console.error('Cleanup error:', e);
  }
}
// initial run and schedule
cleanupOldTransactions();
setInterval(cleanupOldTransactions, CLEANUP_INTERVAL);

// serve index.html for base route (static already)
app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
