// LAST LIGHT accounts and cloud saves. An account is an email and a password; it holds one copy of the player's progress.
// What is kept, all under names that are hashes:
//   ll:acct:<hash of email>   { id, salt, pass, rec, at }   pass = scrypt of the password, rec = hash of the recovery code
//   ll:save:<id>              { rev, data, at }
//   ll:tok:<hash of token>    id        a device that is signed in
//   ll:toks:<id>              the account's signed-in devices, so a new password can sign them all out
// The email itself, the password, the recovery code and the tokens are never stored. All of it goes after 800 days without use.
import crypto from "node:crypto";
import { promisify } from "node:util";
import { redis } from "./lastlightStore";
import { forget } from "./lastlightFriends";
import { forgetScores } from "./lastlightBoard";

const KEEP = 800 * 24 * 3600;
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O or 1/I
const scrypt = promisify(crypto.scrypt);
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const slow = async (password, salt) => (await scrypt(password.normalize("NFKC"), salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 })).toString("hex");
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function cleanEmail(e) {
  const c = typeof e === "string" ? e.trim().toLowerCase() : "";
  return c.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(c) ? c : null;
}
export const emailId = (clean) => sha("lastlight-email:" + clean);
const acct = (e) => "ll:acct:" + emailId(e);
export const validToken = (t) => typeof t === "string" && /^[A-Za-z0-9_-]{43}$/.test(t);
const tok = (t) => "ll:tok:" + sha("lastlight-token:" + t);
const cleanCode = (c) => (typeof c === "string" ? c.toUpperCase().replace(/[^A-Z0-9]/g, "") : "");
const codeHash = (c) => sha("lastlight-recovery:" + cleanCode(c));
const newCode = () => Array.from(crypto.randomBytes(16), (x) => LETTERS[x % 32]).join("").replace(/(.{4})(?=.)/g, "$1-");

// Why a password won't do, or null
const COMMON = new Set("password,password1,password123,12345678,123456789,1234567890,qwertyuiop,qwerty123,iloveyou,11111111,00000000,abcd1234,abc12345,football,baseball,sunshine,princess,superman,minecraft,fortnite,lastlight,letmein1,87654321,1q2w3e4r,asdfghjkl".split(","));
export function weak(password, email) {
  if (typeof password !== "string" || password.length < 8) return "Use at least 8 characters for the password";
  if (password.length > 128) return "That password is too long";
  const p = password.toLowerCase();
  if (COMMON.has(p) || new Set(p).size < 3 || p === email || p === email.split("@")[0]) return "That password is too easy to guess";
  return null;
}

// The same check the game does on a save code, so a cut-off save never replaces a good one
export function goodSave(d) {
  const m = typeof d === "string" && d.length < 12000 && /^LL1\.([A-Za-z0-9_-]{20,})\.([0-9a-f]{8})$/.exec(d);
  if (!m) return false;
  let h = 2166136261;
  for (const ch of m[1] + "lastlight-transfer-v1") h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h.toString(16).padStart(8, "0") === m[2];
}

async function signInDevice(id) {
  const token = crypto.randomBytes(32).toString("base64url");
  await redis("SET", tok(token), id, "EX", KEEP);
  await redis("SADD", `ll:toks:${id}`, tok(token));
  await redis("EXPIRE", `ll:toks:${id}`, KEEP);
  return token;
}

export async function signup(email, password, data) {
  const id = crypto.randomBytes(16).toString("hex"), salt = crypto.randomBytes(16).toString("hex"), code = newCode();
  const rec = { id, salt, pass: await slow(password, salt), rec: codeHash(code), at: Date.now() };
  // the save first: an account must never exist without one
  await redis("SET", `ll:save:${id}`, JSON.stringify({ rev: 1, data, at: Date.now() }), "EX", KEEP);
  if ((await redis("SET", acct(email), JSON.stringify(rec), "NX", "EX", KEEP)) !== "OK") {
    await redis("DEL", `ll:save:${id}`);
    return { error: "There's already an account with that email. Sign in instead, or use Forgot password" };
  }
  return { ok: true, token: await signInDevice(id), rev: 1, code };
}

async function check(email, password) {
  const raw = await redis("GET", acct(email));
  const a = raw ? JSON.parse(raw) : null;
  const h = await slow(typeof password === "string" ? password.slice(0, 128) : "", a ? a.salt : "0".repeat(32));      // as slow for an email nobody has
  return a && same(h, a.pass) ? a : null;
}
const WRONG = { error: "Wrong email or password" };

export async function login(email, password) {
  const a = await check(email, password);
  if (!a) return WRONG;
  await redis("EXPIRE", acct(email), KEEP);
  const s = await load(a.id);
  if (!s) return { error: "This account's save is missing. Nothing on this device was changed" };
  return { ...s, token: await signInDevice(a.id) };
}

// Forgot password: the recovery code from when the account was made sets a new one, and signs every device out
export async function reset(email, code, password) {
  const raw = await redis("GET", acct(email));
  const a = raw ? JSON.parse(raw) : null;
  const h = codeHash(code);
  if (!a || !same(h, a.rec)) return { error: "That email and recovery code don't match" };
  const next = newCode(), salt = crypto.randomBytes(16).toString("hex");
  await redis("SET", acct(email), JSON.stringify({ ...a, salt, pass: await slow(password, salt), rec: codeHash(next) }), "EX", KEEP);
  const old = await redis("SMEMBERS", `ll:toks:${a.id}`);
  if (Array.isArray(old) && old.length) await redis("DEL", ...old);
  await redis("DEL", `ll:toks:${a.id}`);
  const s = await load(a.id);
  if (!s) return { error: "This account's save is missing. Nothing on this device was changed" };
  return { ...s, token: await signInDevice(a.id), code: next };
}

export const whose = (token) => redis("GETEX", tok(token), "EX", KEEP);
export async function logout(token) {
  const id = await redis("GET", tok(token));
  await redis("DEL", tok(token));
  if (id) await redis("SREM", `ll:toks:${id}`, tok(token));
  return { ok: true };
}
export async function removeAccount(email, password) {
  const a = await check(email, password);
  if (!a) return WRONG;
  const old = await redis("SMEMBERS", `ll:toks:${a.id}`);
  await forget(a.id);
  await redis("DEL", acct(email), `ll:save:${a.id}`, `ll:toks:${a.id}`, ...(Array.isArray(old) ? old : []));
  await forgetScores(a.id);      // after the tokens, so no score can arrive in between
  return { ok: true };
}

export async function load(id) {
  const raw = await redis("GETEX", `ll:save:${id}`, "EX", KEEP);
  if (!raw) return null;
  const s = JSON.parse(raw);
  return { ok: true, rev: s.rev, data: s.data, log: Array.isArray(s.log) ? s.log : [] };
}

// Two devices can save at the same moment, so looking at the number and writing happen as one step inside the database.
// Only a device that has seen the latest copy may replace it. Any other gets that copy back, adds its own progress and tries again.
// log = the last saves' own ids: a device whose connection dropped before the answer came can see that its save did arrive.
const PUT = `local raw = redis.call('GET', KEYS[1])
if not raw then return '' end
local s = cjson.decode(raw)
if s.rev ~= tonumber(ARGV[1]) then return raw end
local log = {}
for _, n in ipairs(type(s.log) == 'table' and s.log or {}) do log[#log + 1] = n end
log[#log + 1] = ARGV[5]
while #log > 40 do table.remove(log, 1) end
redis.call('SET', KEYS[1], cjson.encode({ rev = s.rev + 1, data = ARGV[2], at = tonumber(ARGV[4]), log = log }), 'EX', ARGV[3])
return 'OK'`;
export async function save(id, rev, data, n) {
  const r = await redis("EVAL", PUT, "1", `ll:save:${id}`, String(rev), data, String(KEEP), String(Date.now()), n);
  if (r === "OK") return { ok: true, rev: rev + 1 };
  if (!r) return null;
  const s = JSON.parse(r);
  return { ok: true, behind: true, rev: s.rev, data: s.data, log: Array.isArray(s.log) ? s.log : [] };
}
