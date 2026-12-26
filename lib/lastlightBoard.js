// LAST LIGHT leaderboards. You need an account (lib/lastlightSave.js) and a username (lib/lastlightFriends.js) to be on them. Anybody can read them.
//   ll:lb:s1:<board>   sorted set: account id -> score. One row each. Boards: night, map0 to map4, range, duel
//   ll:lb:s1:p:<id>    { day, won, seen }   1v1 wins counted today, and the last matches counted, so one sent twice counts once
// Everyone starts fresh: put SEASON up by one here, and Season.Number in the game (Net/OnlineServices.cs).
// Ids never leave the server. Scores come from the players' own games, so they can never be fully trusted: these checks stop the impossible ones.
import { redis } from "./lastlightStore";

export const SEASON = 1;
const MAPS = 5, MAX_NIGHT = 200, NIGHT_SECONDS = 20;       // the same limits as the game's own check (Net/RunWatch.cs)
const MAX_RANGE = 200;                                     // 30 seconds, 3 points at most for a hit
const WINS_A_DAY = 10, KEEP = 800 * 24 * 3600, TOP = 10;
export const BOARDS = ["night", ...Array.from({ length: MAPS }, (_, m) => "map" + m), "range", "duel"];
const board = (b, s = SEASON) => `ll:lb:s${s}:${b}`, rec = (id, s = SEASON) => `ll:lb:s${s}:p:${id}`;
const parse = (s) => { try { return s ? JSON.parse(s) : null; } catch { return null; } };
const whole = (v, min, max) => Number.isSafeInteger(v) && v >= min && v <= max;

// The number in the set is the score, then how early it was made: with the same score, whoever got there first is higher
const SPAN = 1e10;
const packed = (score) => String(score * SPAN + (SPAN - 1 - Math.floor(Date.now() / 1000)));
const score = (n) => Math.floor(Number(n) / SPAN);

export const nameOf = async (id) => parse(await redis("GET", `ll:soc:${id}`))?.u || "";

// keep the best, on each board it counts for, in one step
const BEST = `for i = 1, #KEYS do redis.call('ZADD', KEYS[i], 'GT', ARGV[2], ARGV[1]) end return 'OK'`;
const best = (id, n, ...boards) => redis("EVAL", BEST, String(boards.length), ...boards.map((b) => board(b)), id, packed(n));
const NO = { error: "That score can't be right, so it isn't on the leaderboard", bad: true };

// from = the night they came in on, secs = how long they've been in that run
export async function night(id, b) {
  if (!whole(b.map, 0, MAPS - 1) || !whole(b.night, 1, MAX_NIGHT) || !whole(b.from, 1, b.night) || !whole(b.secs, 0, 30 * 86400)) return NO;
  if (b.secs < (b.night - b.from + 1) * NIGHT_SECONDS) return NO;
  await best(id, b.night, "night", "map" + b.map);
  return { ok: true };
}
export async function range(id, b) {
  if (!whole(b.score, 1, MAX_RANGE)) return NO;
  await best(id, b.score, "range");
  return { ok: true };
}

const WIN = `local r = redis.call('HMGET', KEYS[2], 'day', 'won', 'seen')
local seen = r[3] or ''
if string.find(',' .. seen .. ',', ',' .. ARGV[3] .. ',', 1, true) then return 'again' end
local won = r[1] == ARGV[2] and tonumber(r[2]) or 0
if won >= tonumber(ARGV[4]) then return 'cap' end
local span = tonumber(ARGV[5])
local had = redis.call('ZSCORE', KEYS[1], ARGV[1])
local wins = had and math.floor(tonumber(had) / span) or 0
redis.call('ZADD', KEYS[1], string.format('%.0f', (wins + 1) * span + tonumber(ARGV[6])), ARGV[1])
local list = { ARGV[3] }
for n in string.gmatch(seen, '[^,]+') do if #list < 20 then list[#list + 1] = n end end
redis.call('HSET', KEYS[2], 'day', ARGV[2], 'won', won + 1, 'seen', table.concat(list, ','))
redis.call('EXPIRE', KEYS[2], ARGV[7])
return 'OK'`;
// n = that match's own id
export async function duel(id, b) {
  if (typeof b.n !== "string" || !/^[a-z0-9]{8,32}$/.test(b.n)) return NO;
  const r = await redis("EVAL", WIN, "2", board("duel"), rec(id), id, new Date().toISOString().slice(0, 10), b.n, String(WINS_A_DAY), String(SPAN), packed(0), String(KEEP));
  return { ok: true, say: r === "cap" ? `Only ${WINS_A_DAY} 1v1 wins a day count for the leaderboard` : "" };
}

// Every board in one go: the top ten, and where this player is (id can be empty). A few spare rows are read in case somebody's account has gone
const LOOK = `local out = {}
for i = 1, #KEYS do
  local rank, had = false, false
  if ARGV[1] ~= '' then rank = redis.call('ZREVRANK', KEYS[i], ARGV[1]); had = redis.call('ZSCORE', KEYS[i], ARGV[1]) end
  out[i] = { redis.call('ZREVRANGE', KEYS[i], 0, ARGV[2], 'WITHSCORES'), rank, had }
end
return out`;
export async function boards(id) {
  const raw = await redis("EVAL", LOOK, String(BOARDS.length), ...BOARDS.map((b) => board(b)), id || "", String(TOP + 4));
  const ids = [...new Set(raw.flatMap(([l]) => l.filter((_, i) => i % 2 === 0)))], names = {};
  // the name is looked up each time, so a new one shows at once
  if (ids.length) (await redis("MGET", ...ids.map((x) => `ll:on:${x}`))).forEach((r, i) => { const u = parse(r)?.u; if (u) names[ids[i]] = u; });
  return BOARDS.map((name, i) => {
    const [l, rank, had] = raw[i], rows = [];
    for (let k = 0; k < l.length && rows.length < TOP; k += 2) if (names[l[k]]) rows.push({ rank: k / 2 + 1, name: names[l[k]], score: score(l[k + 1]), me: l[k] === id });
    return { board: name, rows, rank: had ? Number(rank) + 1 : 0, score: had ? score(had) : 0 };      // rank 0 = not on it
  });
}

// the account is being deleted: off every board, in every season
export async function forgetScores(id) {
  for (let s = 1; s <= SEASON; s++) {
    await Promise.all(BOARDS.map((b) => redis("ZREM", board(b, s), id)));
    await redis("DEL", rec(id, s));
  }
}
