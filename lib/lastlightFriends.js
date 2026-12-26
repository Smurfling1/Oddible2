// LAST LIGHT friends: usernames, requests, who's online and game invites. It needs an account (lib/lastlightSave.js).
//   ll:user:<name in small letters>   id        one owner for each username
//   ll:soc:<id>    { u, f, in, out, b, hide }   username, friends, requests that came in / went out, blocked. Sets kept as { id: 1 }
//   ll:on:<id>     { u, lv, pr, at, place... }  what friends see: online now, or when they last were
//   ll:inv:<id>    { <from id>: { code, map, at } }   game invites, gone after a few minutes
//   ll:room:<hash> ids of who has been in the same camp or game, to add somebody you're playing with
// Ids never leave the server: the game only ever sees usernames. A join code is only shown to friends.
import crypto from "node:crypto";
import { redis } from "./lastlightStore";

const KEEP = 800 * 24 * 3600, FRESH = 150 * 1000, INVITE = 150 * 1000, MAX = 100, WAITING = 50;
const soc = (id) => `ll:soc:${id}`, on = (id) => `ll:on:${id}`, inv = (id) => `ll:inv:${id}`, user = (n) => `ll:user:${n.toLowerCase()}`;
const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const roomKey = (r) => "ll:room:" + crypto.createHash("sha256").update("lastlight-room:" + r).digest("hex").slice(0, 24);

// ---- usernames ----
const RESERVED = new Set("admin,administrator,moderator,mod,lastlight,last_light,oddible,support,staff,official,system,owner,developer,dev,survivor,null,undefined".split(","));
// the same words the game hides in names (Scripts/ProfanityFilter.cs)
const BAD = "fuck,fuk,fck,shit,sht,bitch,btch,cunt,dick,cock,pussy,puss,ass,arse,bastard,whore,slut,wank,twat,piss,prick,bollock,bellend,tits,boob,porn,sex,penis,vagina,dildo,cum,jizz,rape,nazi,hitler,kys,killyourself,nigg,nigga,niga,fag,faggot,retard,kike,chink,spic,tranny,paki,coon,wetback,motherf,stfu,wtf,milf,anal,anus,nonce,pedo,paedo".split(",");
const FINE = "class,pass,grass,glass,bass,mass,assassin,assault,scunthorpe,cocktail,peacock,dickens,sussex,essex,analyst,canal,shitake,cumberland,spicy,therapist,grape,drape,banal,scrape,skipper,raccoon,tycoon,cocoon,hancock,babcock,assist,asset,essen,cassandra,casey".split(",");
const LEET = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", 8: "b", 9: "g" };
function rude(name) {
  let s = name.toLowerCase().replace(/[0-9]/g, (c) => LEET[c] || "").replace(/[^a-z]/g, "");
  for (const w of FINE) s = s.split(w).join("-");
  return [s.replace(/([a-z])\1+/g, "$1"), s.replace(/([a-z])\1\1+/g, "$1$1")].some((v) => BAD.some((b) => (b.length <= 3 ? v.startsWith(b) || v.endsWith(b) : v.includes(b))));      // short ones only at an end: "document"
}
export const validName = (n) => typeof n === "string" && /^[A-Za-z0-9_]{3,16}$/.test(n);
function badName(n) {
  if (!validName(n)) return "Use 3 to 16 letters, numbers or _";
  if (!/[A-Za-z]/.test(n)) return "Use at least one letter";
  if (RESERVED.has(n.toLowerCase()) || rude(n)) return "Pick a different username";
  return null;
}

const CLAIM = `local owner = redis.call('GET', KEYS[2])
if owner and owner ~= ARGV[1] then return 'taken' end
local raw = redis.call('GET', KEYS[1])
local s = raw and cjson.decode(raw) or { f = {}, ['in'] = {}, out = {}, b = {} }
if (s.u or '') ~= ARGV[3] then return 'again' end
s.u = ARGV[2]
redis.call('SET', KEYS[2], ARGV[1], 'EX', ARGV[4])
if KEYS[3] ~= KEYS[2] and redis.call('GET', KEYS[3]) == ARGV[1] then redis.call('DEL', KEYS[3]) end
redis.call('SET', KEYS[1], cjson.encode(s), 'EX', ARGV[4])
return 'OK'`;
export async function claim(id, name) {
  const bad = badName(name);
  if (bad) return { error: bad };
  const s = parse(await redis("GET", soc(id))), old = s?.u || "";
  if (old === name) return { say: "That's already your username" };
  const r = await redis("EVAL", CLAIM, "3", soc(id), user(name), user(old || name), id, name, old, String(KEEP));
  if (r === "taken") return { error: "Somebody already has that username" };
  if (r !== "OK") return { error: "Try that again" };
  const p = parse(await redis("GET", on(id))) || { at: Date.now() };
  await redis("SET", on(id), JSON.stringify({ ...p, u: name }), "EX", KEEP);
  return { say: old ? `You're now ${name}` : `Your username is ${name}` };
}

// ---- requests and friends: both people's lists change in one step, so they can never disagree ----
const LINK = `local op, me, you, max, wait, keep = ARGV[1], ARGV[2], ARGV[3], tonumber(ARGV[4]), tonumber(ARGV[5]), ARGV[6]
local a, b = redis.call('GET', KEYS[1]), redis.call('GET', KEYS[2])
if not a then return 'noname' end
a = cjson.decode(a); b = b and cjson.decode(b) or nil
if not b and op ~= 'remove' and op ~= 'unblock' and op ~= 'cancel' and op ~= 'decline' then return 'gone' end
b = b or { f = {}, ['in'] = {}, out = {}, b = {}, none = true }
local function n(t) local c = 0; for _ in pairs(t) do c = c + 1 end; return c end
local function clear() a['in'][you] = nil; a.out[you] = nil; b['in'][me] = nil; b.out[me] = nil end
local r = 'OK'
if op == 'add' or op == 'accept' then
  if a.f[you] then return 'already' end
  if op == 'accept' and not a['in'][you] then return 'norequest' end
  a.b[you] = nil
  if a['in'][you] then
    if n(a.f) >= max then return 'full' end
    if n(b.f) >= max then return 'theirfull' end
    clear(); a.f[you] = 1; b.f[me] = 1; r = 'friends'
  else
    if a.out[you] then return 'waiting' end
    if n(a.f) >= max then return 'full' end
    if n(a.out) >= wait then return 'toomany' end
    if not b.b[me] then
      if n(b['in']) >= wait then return 'busy' end
      b['in'][me] = 1
    end
    a.out[you] = 1; r = 'sent'
  end
elseif op == 'decline' then a['in'][you] = nil; b.out[me] = nil
elseif op == 'cancel' then a.out[you] = nil; b['in'][me] = nil
elseif op == 'remove' then a.f[you] = nil; b.f[me] = nil
elseif op == 'block' then clear(); a.f[you] = nil; b.f[me] = nil; a.b[you] = 1
elseif op == 'unblock' then a.b[you] = nil
end
redis.call('SET', KEYS[1], cjson.encode(a), 'EX', keep)
if not b.none then redis.call('SET', KEYS[2], cjson.encode(b), 'EX', keep) end
return r`;
const NOBODY = { error: "Nobody has that username. Check the spelling" };
export const LINKS = ["add", "accept", "decline", "cancel", "remove", "block", "unblock"];
export async function link(id, op, name) {
  if (!validName(name)) return NOBODY;
  const you = await redis("GET", user(name));
  if (!you) return NOBODY;
  if (you === id) return { error: "That's you" };
  const r = await redis("EVAL", LINK, "2", soc(id), soc(you), op, id, you, String(MAX), String(WAITING), String(KEEP));
  switch (r) {
    case "sent": return { say: `Friend request sent to ${name}` };
    case "friends": return { say: `You and ${name} are now friends` };
    case "already": return { say: `${name} is already your friend` };
    case "waiting": return { say: `You've already asked ${name}` };
    case "noname": return { error: "Pick a username first" };
    case "gone": return NOBODY;
    case "norequest": return { error: "That request has gone" };
    case "full": return { error: `You can have ${MAX} friends` };
    case "theirfull": return { error: `${name}'s friends list is full` };
    case "toomany": return { error: "Too many requests waiting. Cancel some first" };
    case "busy": return { error: `${name} has too many requests waiting` };
    default: return { say: { decline: "Request declined", cancel: "Request cancelled", remove: `${name} removed`, block: `${name} blocked`, unblock: `${name} unblocked` }[op] };
  }
}

const ASK = `local raw = redis.call('GET', KEYS[1])
local s = raw and cjson.decode(raw) or {}
local now = tonumber(ARGV[4])
for k, v in pairs(s) do if now - v.at > 150000 then s[k] = nil end end
if s[ARGV[1]] and s[ARGV[1]].code == ARGV[2] and now - s[ARGV[1]].at < 15000 then return 'wait' end
s[ARGV[1]] = { code = ARGV[2], map = tonumber(ARGV[3]), at = now }
redis.call('SET', KEYS[1], cjson.encode(s), 'EX', '180')
return 'OK'`;
export async function invite(id, name, code, map) {
  if (!validName(name) || !validCode(code)) return { error: "Start an online game first" };
  const you = await redis("GET", user(name));
  const s = parse(await redis("GET", soc(id)));
  if (!you || !s?.f?.[you]) return { error: `${name} isn't your friend` };
  const r = await redis("EVAL", ASK, "1", inv(you), id, code, String(num(map, 10)), String(Date.now()));
  return { say: r === "wait" ? `${name} has your invite` : `Invite sent to ${name}` };
}

// ---- being seen ----
const validCode = (c) => typeof c === "string" && /^[A-Z0-9]{4,12}$/.test(c);
const num = (v, max) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));
const PLACES = ["camp", "solo", "game", "menu"];

// b = what the game says about itself: place, map, night, n (players), code, room, lv, pr, ver, hide, enter, near
export async function sync(id, b) {
  const now = Date.now();
  const [rawSoc, rawInv, rawMe] = await redis("MGET", soc(id), inv(id), on(id));
  const s = parse(rawSoc);
  if (!s?.u) return { ok: true, name: "", friends: [], asks: [], sent: [], blocked: [], invites: [], near: [] };
  const hide = !!b.hide, room = typeof b.room === "string" && /^[A-Za-z0-9_-]{4,64}$/.test(b.room) ? roomKey(b.room) : null;
  const me = { u: s.u, lv: num(b.lv, 35) || 1, pr: num(b.pr, 10), at: hide ? parse(rawMe)?.at || 0 : now };
  if (hide) me.hide = 1;
  else {
    me.place = PLACES.includes(b.place) ? b.place : "menu"; me.ver = num(b.ver, 65535);
    if (me.place === "solo" || me.place === "game") { me.map = num(b.map, 10); me.night = num(b.night, 9999); }
    if (me.place === "game" && validCode(b.code)) { me.code = b.code; me.n = num(b.n, 16); }
    if (room) me.room = room;
  }
  await redis("SET", on(id), JSON.stringify(me), "EX", KEEP);
  if (Math.random() < 0.01) { await redis("EXPIRE", soc(id), KEEP); await redis("EXPIRE", user(s.u), KEEP); }
  let near = [];
  if (room && !hide && b.enter) { await redis("SADD", room, id); await redis("EXPIRE", room, 6 * 3600); }
  if (room && b.near) { const l = await redis("SMEMBERS", room); near = (Array.isArray(l) ? l : []).filter((x) => x !== id && !s.f[x] && !s.b[x] && !s.out[x]).slice(-40); }

  const f = Object.keys(s.f), asks = Object.keys(s.in), sent = Object.keys(s.out), blocked = Object.keys(s.b);
  const ids = [...new Set([...f, ...asks, ...sent, ...(b.near ? blocked : []), ...near])];
  const seen = {};
  if (ids.length) (await redis("MGET", ...ids.map(on))).forEach((r, i) => { const p = parse(r); if (p?.u) seen[ids[i]] = p; });
  const card = (x) => ({ name: seen[x].u, lv: seen[x].lv || 1, pr: seen[x].pr || 0 });
  const list = (l) => l.filter((x) => seen[x]).map(card);
  const friends = f.filter((x) => seen[x]).map((x) => {
    const p = seen[x], live = !p.hide && now - p.at < FRESH;
    const o = { ...card(x), on: live, ago: p.at ? Math.max(0, Math.round((now - p.at) / 1000)) : -1 };
    if (live) { o.place = p.place; o.map = p.map || 0; o.night = p.night || 0; o.ver = p.ver || 0; if (p.code) { o.code = p.code; o.n = p.n; } }
    return o;
  }).sort((x, y) => y.on - x.on || x.name.localeCompare(y.name));
  const invites = Object.entries(parse(rawInv) || {}).filter(([x, v]) => s.f[x] && seen[x] && now - v.at < INVITE).map(([x, v]) => ({ name: seen[x].u, code: v.code, map: v.map || 0, at: Math.floor(v.at / 1000), ver: seen[x].ver || 0 }));
  const with_ = near.filter((x) => { const p = seen[x]; return p && !p.hide && p.room === room && now - p.at < FRESH; }).slice(0, 20);
  return { ok: true, name: s.u, friends, asks: list(asks), sent: list(sent), blocked: b.near ? list(blocked) : [], invites, near: list(with_) };
}

// the account is being deleted: its name can be used again, and it drops off everyone's list
export async function forget(id) {
  const s = parse(await redis("GET", soc(id)));
  if (s?.u && (await redis("GET", user(s.u))) === id) await redis("DEL", user(s.u));
  await redis("DEL", soc(id), on(id), inv(id));
}
