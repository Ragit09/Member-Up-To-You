import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { formatDisplayPhone, hashPassword, normalizePhone } from "./utils.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, "..", "data");
const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, "uptoyou.db");

if (DB_PATH !== ":memory:") {
  const dir = path.dirname(DB_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export const db = new DatabaseSync(DB_PATH);

db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    member_code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    phone TEXT NOT NULL,
    phone_normalized TEXT UNIQUE NOT NULL,
    address TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL CHECK(role IN ('admin', 'customer')),
    password_hash TEXT NOT NULL,
    points INTEGER NOT NULL DEFAULT 0 CHECK(points >= 0),
    total_cups_bought INTEGER NOT NULL DEFAULT 0,
    total_cups_redeemed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    type TEXT NOT NULL CHECK(type IN ('earn', 'redeem')),
    cups INTEGER NOT NULL CHECK(cups > 0),
    points_delta INTEGER NOT NULL,
    balance_after INTEGER NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
  CREATE INDEX IF NOT EXISTS idx_users_member_code ON users(member_code);
  CREATE INDEX IF NOT EXISTS idx_transactions_user_id ON transactions(user_id);
  CREATE INDEX IF NOT EXISTS idx_transactions_created_at ON transactions(created_at DESC);
`);

export function getPointRules() {
  const rows = db.prepare("SELECT key, value FROM settings WHERE key IN ('points_per_cup', 'redeem_cost_per_cup')").all();
  const map = Object.fromEntries(rows.map((r) => [r.key, Number(r.value)]));
  return {
    pointsPerCup: Number.isFinite(map.points_per_cup) && map.points_per_cup > 0 ? map.points_per_cup : 10,
    redeemCostPerCup: Number.isFinite(map.redeem_cost_per_cup) && map.redeem_cost_per_cup > 0 ? map.redeem_cost_per_cup : 100,
  };
}

export function generateNextMemberCode() {
  const row = db.prepare("SELECT id FROM users ORDER BY id DESC LIMIT 1").get();
  const nextSeq = (row ? row.id : 0) + 1;
  const blockA = String(100 + Math.floor(nextSeq / 1000)).padStart(3, "0");
  const blockB = String(nextSeq % 1000).padStart(3, "0");
  let candidate = `UTY-${blockA}-${blockB}`;
  let guard = 1;
  while (db.prepare("SELECT 1 FROM users WHERE member_code = ?").get(candidate)) {
    candidate = `UTY-${blockA}-${String((nextSeq + guard) % 1000).padStart(3, "0")}`;
    guard += 1;
  }
  return candidate;
}

function seedInitialData() {
  db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)").run("points_per_cup", "10");
  db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)").run("redeem_cost_per_cup", "100");

  const existingCount = db.prepare("SELECT COUNT(*) AS count FROM users").get().count;
  if (existingCount > 0) return;

  const insertUser = db.prepare(`
    INSERT INTO users (
      member_code, name, email, phone, phone_normalized, address,
      role, password_hash, points, total_cups_bought, total_cups_redeemed, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const adminPass = hashPassword("admin123");
  const memberPass = hashPassword("member123");

  const adminRes = insertUser.run(
    "ADM-001-001",
    "Barista Utama (Admin)",
    "admin@uptoyou.coffee",
    formatDisplayPhone("087887242409"),
    normalizePhone("087887242409"),
    "Kedai Up To You — Pusat",
    "admin",
    adminPass,
    0,
    0,
    0,
    "2026-01-10 09:00:00"
  );

  const adminId = adminRes.lastInsertRowid;

  const seedMembers = [
    {
      code: "UTY-100-001",
      name: "Nadia Putri",
      email: "nadia@uptoyou.coffee",
      phone: "081234567890",
      address: "Jl. Kemang Raya No. 18, Jakarta Selatan",
      points: 120,
      bought: 22,
      redeemed: 1,
      joined: "2026-02-04 14:20:00",
    },
    {
      code: "UTY-100-002",
      name: "Dimas Pratama",
      email: "dimas@uptoyou.coffee",
      phone: "081298765432",
      address: "Jl. Tebet Barat Dalam No. 9, Jakarta Selatan",
      points: 80,
      bought: 8,
      redeemed: 0,
      joined: "2026-03-15 16:45:00",
    },
    {
      code: "UTY-100-003",
      name: "Siti Rahmawati",
      email: "siti@uptoyou.coffee",
      phone: "085611223344",
      address: "Jl. Margonda Raya No. 45, Depok",
      points: 40,
      bought: 14,
      redeemed: 1,
      joined: "2026-04-02 10:15:00",
    },
    {
      code: "UTY-100-004",
      name: "Raka Wijaya",
      email: "raka@uptoyou.coffee",
      phone: "087712349876",
      address: "Jl. Senopati No. 72, Jakarta Selatan",
      points: 100,
      bought: 10,
      redeemed: 0,
      joined: "2026-05-20 11:30:00",
    },
  ];

  const insertTx = db.prepare(`
    INSERT INTO transactions (user_id, admin_id, type, cups, points_delta, balance_after, note, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const m of seedMembers) {
    const res = insertUser.run(
      m.code,
      m.name,
      m.email,
      formatDisplayPhone(m.phone),
      normalizePhone(m.phone),
      m.address,
      "customer",
      memberPass,
      m.points,
      m.bought,
      m.redeemed,
      m.joined
    );
    const uid = res.lastInsertRowid;

    if (m.code === "UTY-100-001") {
      insertTx.run(uid, adminId, "earn", 12, 120, 120, "Pembelian kopi signature", "2026-11-28 13:15:00");
      insertTx.run(uid, adminId, "redeem", 1, -100, 20, "Redeem 1 Free Cup", "2026-12-01 15:40:00");
      insertTx.run(uid, adminId, "earn", 10, 100, 120, "Order rombongan kantor", "2026-12-06 10:25:00");
    } else if (m.code === "UTY-100-002") {
      insertTx.run(uid, adminId, "earn", 5, 50, 50, "Es Kopi Susu Up To You", "2026-12-03 17:10:00");
      insertTx.run(uid, adminId, "earn", 3, 30, 80, "Kunjungan sore", "2026-12-08 16:05:00");
    } else if (m.code === "UTY-100-003") {
      insertTx.run(uid, adminId, "earn", 14, 140, 140, "Akumulasi pembelian", "2026-11-25 11:00:00");
      insertTx.run(uid, adminId, "redeem", 1, -100, 40, "Redeem 1 Free Cup", "2026-12-05 14:15:00");
    } else if (m.code === "UTY-100-004") {
      insertTx.run(uid, adminId, "earn", 10, 100, 100, "Pembelian rutin mingguan", "2026-12-07 09:45:00");
    }
  }
}

seedInitialData();
