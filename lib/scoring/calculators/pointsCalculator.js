import { logger } from "../utils/logger.js";
import {
  EVENT_TYPES,
  getPLECategory,
  isNxtBrandEventType,
} from "../parsers/eventClassifier.js";
import {
  isMainEvent,
  isBattleRoyal,
  isRoyalRumbleMatch,
  isMoneyInTheBankLadderMatch,
  isHandicapMatch,
  isMultiTeamTagMatch,
  isTitleMatch,
  isTitleChange,
  getMatchType,
  getMatchTitle,
} from "../extractors/matches.js";
import {
  extractMatchParticipants,
  isTraditionalSurvivorSeriesMatch,
  normalizeWrestlerName as slugifyName,
} from "../parsers/participantParser.js";
import { isChampionshipRetiredForScoringDate } from "../../retiredChampionships.js";

function isDQ(match) {
  const method = (match.method || "").toLowerCase();
  return method.includes("dq") || method.includes("disqualification");
}

function isNoContest(match) {
  const method = (match.method || "").toLowerCase();
  const result = (match.result || "").toLowerCase();
  const winner = String(match.winner ?? match.winnerWrestler ?? match.winnerName ?? "").toLowerCase().trim();
  return (
    method.includes("no contest") ||
    result.includes("no contest") ||
    result.includes("no winner") ||
    winner === "none"
  );
}

function getVictoryBonusTierPoints(eventType) {
  if (eventType === EVENT_TYPES.NXT || eventType === EVENT_TYPES.MAIN_EVENT) return 0.5;
  if (eventType === EVENT_TYPES.NXT_STAND_AND_DELIVER) return 1.5;
  if (
    [
      EVENT_TYPES.NXT_BATTLEGROUND,
      EVENT_TYPES.NXT_DEADLINE,
      EVENT_TYPES.NXT_GOLD_RUSH,
      EVENT_TYPES.NXT_GREAT_AMERICAN_BASH,
      EVENT_TYPES.NXT_HALLOWEEN_HAVOC,
      EVENT_TYPES.NXT_HEATWAVE,
      EVENT_TYPES.NXT_HOMECOMING,
      EVENT_TYPES.NXT_NEW_YEARS_EVIL,
      EVENT_TYPES.NXT_NO_MERCY,
      EVENT_TYPES.NXT_REVENGE,
      EVENT_TYPES.NXT_ROADBLOCK,
      EVENT_TYPES.NXT_SHOWDOWN,
      EVENT_TYPES.NXT_TLC,
      EVENT_TYPES.NXT_VENGEANCE_DAY,
      EVENT_TYPES.WORLDS_COLLIDE,
    ].includes(eventType)
  )
    return 1;
  if (
    eventType === EVENT_TYPES.RAW ||
    eventType === EVENT_TYPES.SMACKDOWN ||
    eventType === EVENT_TYPES.NXT ||
    eventType === EVENT_TYPES.JOHN_CENA_CLASSIC
  )
    return 1;
  const pleCategory = getPLECategory(eventType);
  if (pleCategory === "major") return 3;
  if (pleCategory === "minor" || pleCategory === "medium") return 2;
  return 0;
}

function getMatchTextBlob(match) {
  const matchType = getMatchType(match);
  const title = getMatchTitle(match);
  const stip = String(match?.stipulation || "");
  const result = String(match?.result || "");
  return `${matchType} ${title} ${stip} ${result}`.toLowerCase();
}

function isTwoOutOfThreeFallsLike(match) {
  const t = getMatchTextBlob(match);
  return (
    t.includes("2 out of 3") ||
    t.includes("two out of three") ||
    t.includes("2-of-3") ||
    t.includes("2/3 falls") ||
    t.includes("two falls")
  );
}

function isGauntletLike(match) {
  return getMatchTextBlob(match).includes("gauntlet");
}

function getGauntletProgression(match) {
  const progression = match?.gauntletProgression ?? match?.gauntlet_progression;
  return Array.isArray(progression) ? progression : [];
}

/** True when a progression winner field (slug, name, or "a & b" team) refers to this wrestler. */
function gauntletWinnerIncludesWrestler(winnerField, wrestlerName) {
  const wrestlerSlug = slugifyName(wrestlerName);
  if (!wrestlerSlug || winnerField == null) return false;
  const winnerStr = String(winnerField).trim();
  if (!winnerStr) return false;
  const winnerSlug = slugifyName(winnerStr);
  if (winnerSlug && winnerSlug === wrestlerSlug) return true;
  const parts = winnerStr.split(/\s*(?:&|,|\/|\+\s*| and )\s*/i).map((p) => p.trim()).filter(Boolean);
  if (parts.length <= 1) return false;
  return parts.some((part) => slugifyName(part) === wrestlerSlug);
}

/**
 * Count of gauntlet legs this wrestler (or their tag team) won from stored progression.
 * Returns null when no usable progression exists (caller may fall back).
 */
function countGauntletRoundWinsForWrestler(match, wrestlerName) {
  const progression = getGauntletProgression(match);
  if (progression.length === 0) return null;
  let wins = 0;
  for (const row of progression) {
    if (gauntletWinnerIncludesWrestler(row?.winner, wrestlerName)) wins += 1;
  }
  return wins;
}

function countMatchSides(match) {
  const raw = match?.participants;
  if (Array.isArray(raw)) return raw.filter(Boolean).length;
  const str = String(raw || "").trim();
  if (!str) return 0;
  return str.split(/\s+vs\.?\s+/i).map((s) => s.trim()).filter(Boolean).length;
}

function parseWinnerRoundWinsFromResult(match) {
  const resultText = String(match?.result || "");
  if (!resultText) return null;
  const scorePatterns = [
    /(\d+)\s*-\s*(\d+)/,
    /(\d+)\s*(?:falls?|rounds?)\s*to\s*(\d+)/i,
    /won\s+(\d+)\s*(?:falls?|rounds?)/i,
  ];
  for (const re of scorePatterns) {
    const m = resultText.match(re);
    if (!m) continue;
    const first = Number(m[1] || 0);
    const second = Number(m[2] || 0);
    if (Number.isFinite(first) && Number.isFinite(second) && (first > 0 || second > 0)) {
      return Math.max(first, second);
    }
    if (Number.isFinite(first) && first > 0) return first;
  }
  return null;
}

/**
 * Bonus for defeating more than one opponent: +tierPts per opponent beyond the first
 * (baseline match = one opponent). Triple threat / fatal four-way / handicap 2v1, etc.
 * Raw/SmackDown tier is typically 1 → e.g. beat 2 opponents → +1 special (plus normal +2 win, +1 card).
 */
function additionalOpponentVictoryBonus(match, matchData, tierPts) {
  const sideCount = countMatchSides(match);
  const qualifies = sideCount >= 3 || isHandicapMatch(match);
  if (!qualifies) return { points: 0, units: 0, reason: "" };

  const loserList = Array.isArray(matchData?.losers) ? matchData.losers : [];
  let defeatedOpponents = loserList.length;

  // Multi-team tag: losers are expanded to individuals (e.g. 6 wrestlers in a 4-way tag).
  // Count defeated sides/teams instead so bonus is per team beyond the first.
  if (isMultiTeamTagMatch(match) && sideCount >= 3) {
    defeatedOpponents = sideCount - 1;
  } else if (defeatedOpponents <= 0 && isHandicapMatch(match)) {
    const n = Array.isArray(matchData?.participantsForScoring)
      ? matchData.participantsForScoring.length
      : 0;
    if (n >= 2) defeatedOpponents = Math.max(0, n - 1);
  }
  // Handicap / uneven sides: Boxscore sometimes lists the losing team as one token in `losers`
  // (e.g. one string) even though two individuals lost. Infer defeated count from participants − winners.
  if (isHandicapMatch(match) && Array.isArray(matchData?.participantsForScoring)) {
    const parts = matchData.participantsForScoring;
    if (parts.length >= 2) {
      const winSet = new Set(
        (matchData.winners || [])
          .map((w) => slugifyName(String(w)))
          .filter(Boolean)
      );
      if (winSet.size > 0) {
        const inferredDefeated = Math.max(0, parts.length - winSet.size);
        defeatedOpponents = Math.max(defeatedOpponents, inferredDefeated);
      }
    }
  }
  if (defeatedOpponents <= 0 && sideCount >= 3) {
    defeatedOpponents = Math.max(0, sideCount - 1);
  }

  const additionalBeyondFirst = Math.max(0, defeatedOpponents - 1);
  if (additionalBeyondFirst <= 0) {
    return { points: 0, units: 0, reason: "" };
  }
  return {
    points: additionalBeyondFirst * tierPts,
    units: additionalBeyondFirst,
    reason: "additional opponents beyond the first",
  };
}

function calculateSpecialVictoryBonus(match, matchData, eventType, isWinner, wrestlerName) {
  // Battle Royal / Royal Rumble / MITB ladder have dedicated scoring blocks; never apply
  // generic multi-person victory multipliers on top of those rules.
  if (isBattleRoyal(match) || isRoyalRumbleMatch(match) || isMoneyInTheBankLadderMatch(match)) {
    return { points: 0, units: 0, reason: "" };
  }
  const tierPts = getVictoryBonusTierPoints(eventType);
  if (tierPts <= 0) return { points: 0, units: 0, reason: "" };

  // Gauntlet: every entrant scores tier × their own round wins from progression.
  // Overall match win points (including main event) are separate via normal card scoring.
  if (isGauntletLike(match)) {
    const personalRounds = countGauntletRoundWinsForWrestler(match, wrestlerName);
    if (personalRounds != null) {
      if (personalRounds <= 0) return { points: 0, units: 0, reason: "" };
      return {
        points: personalRounds * tierPts,
        units: personalRounds,
        reason: "gauntlet rounds won",
      };
    }
    // No progression stored: only the final winner gets a fallback special.
    if (!isWinner) return { points: 0, units: 0, reason: "" };
    const fromResult = parseWinnerRoundWinsFromResult(match);
    const inferredRounds = matchData?.losers?.length ?? 0;
    const roundWins = Math.max(1, fromResult ?? inferredRounds);
    return { points: roundWins * tierPts, units: roundWins, reason: "gauntlet rounds won" };
  }

  if (!isWinner) return { points: 0, units: 0, reason: "" };

  if (isTwoOutOfThreeFallsLike(match)) {
    const roundWins = Math.max(1, parseWinnerRoundWinsFromResult(match) ?? 2);
    return { points: roundWins * tierPts, units: roundWins, reason: "2 out of 3 falls rounds won" };
  }

  return additionalOpponentVictoryBonus(match, matchData, tierPts);
}

/** Build a single searchable string from all string-like match fields so we can detect KOTR even when stipulation is in a different key. */
function getMatchTextForKOTR(match) {
  if (!match || typeof match !== "object") return "";
  const parts = [];
  const skipKeys = new Set(["participants", "result", "method", "order", "wrestlerPoints", "warGamesData", "war_games_data"]);
  for (const key of Object.keys(match)) {
    if (skipKeys.has(key)) continue;
    const v = match[key];
    if (v == null) continue;
    if (typeof v === "string" && v.trim()) parts.push(v.trim());
    else if (Array.isArray(v)) parts.push(v.map((x) => (typeof x === "string" ? x : String(x))).join(" "));
    else if (typeof v === "object" && (key === "stipulation" || key === "Stipulation" || key === "title" || key === "round")) {
      parts.push(String(v));
    }
  }
  return parts.join(" ").toLowerCase();
}

/**
 * Known R/S events where KOTR semis have no stipulation text in the DB.
 * We identify the two semi matches by participant names (so array order doesn't matter).
 * Each entry: { bracket, requiredSubstrings } — match participants string must contain ALL substrings.
 */
const KNOWN_KOTR_SEMI_EVENT_IDS = ["smackdown-20250620", "smackdown-20260620"];

const KNOWN_KOTR_SEMI_BY_PARTICIPANTS = {
  "smackdown-20250620": [
    { bracket: "king", requiredSubstrings: ["randy", "sami"] },
    { bracket: "queen", requiredSubstrings: ["asuka", "alexa"] },
  ],
  "smackdown-20260620": [
    { bracket: "king", requiredSubstrings: ["randy", "sami"] },
    { bracket: "queen", requiredSubstrings: ["asuka", "alexa"] },
  ],
};

function getMatchParticipantsStr(match) {
  const rawParts = match.participants;
  const str =
    typeof rawParts === "string"
      ? rawParts
      : Array.isArray(rawParts)
        ? (rawParts || [])
            .map((p) =>
              typeof p === "string" ? p : (p && (p.name ?? p.slug ?? p.displayName ?? p.id)) ? String(p.name ?? p.slug ?? p.displayName ?? p.id) : ""
            )
            .join(" ")
        : "";
  return str.toLowerCase();
}

/** If this match is a known KOTR semi (event id + participants match), return { round: "semi", bracket: "king"|"queen" }. */
function getKnownKOTRSemiSlot(match, allMatches, event) {
  if (!event?.id || !allMatches?.length) return null;
  const eventId = String(event.id || "").toLowerCase();
  const configKey = KNOWN_KOTR_SEMI_EVENT_IDS.find((id) => eventId.includes(id));
  if (!configKey || !KNOWN_KOTR_SEMI_BY_PARTICIPANTS[configKey]) return null;
  const participantsStr = getMatchParticipantsStr(match);
  if (!participantsStr) return null;
  const definitions = KNOWN_KOTR_SEMI_BY_PARTICIPANTS[configKey];
  for (const def of definitions) {
    const allPresent = (def.requiredSubstrings || []).every((sub) => participantsStr.includes(sub.toLowerCase()));
    if (allPresent) return { round: "semi", bracket: def.bracket };
  }
  return null;
}

/** Other tournament/PLE qualifiers that must not be scored as King/Queen of the Ring. */
function isNonKotrTournamentText(combined) {
  return (
    combined.includes("elimination chamber") ||
    combined.includes("money in the bank") ||
    /\bmitb\b/.test(combined)
  );
}

/** True if match is part of King of the Ring / Queen of the Ring tournament. */
function isKingOfTheRingMatch(match) {
  const combined = getMatchTextForKOTR(match);
  // Chamber / MITB qualifiers are regular R/S matches, not KOTR/QOTR.
  if (isNonKotrTournamentText(combined)) return false;
  if (
    combined.includes("king of the ring") ||
    combined.includes("queen of the ring") ||
    combined.includes("kotr") ||
    combined.includes("qotr") ||
    combined.includes("king & queen") ||
    combined.includes("king and queen")
  )
    return true;
  // Loose fallback for short stip labels. Do NOT use bare "women" — that flagged Women's MITB qualifiers.
  if (
    (combined.includes("qualifier") || combined.includes("semi") || combined.includes("first round")) &&
    (/\bring\b/.test(combined) || combined.includes("king") || combined.includes("queen"))
  )
    return true;
  return false;
}

/** True if match is Queen of the Ring (women's bracket). Strict: only explicit tournament matches to avoid wrong points (6, 43, extra participants). */
function isQueenOfTheRingMatch(match) {
  const combined = getMatchTextForKOTR(match);
  if (isNonKotrTournamentText(combined)) return false;
  if (combined.includes("queen of the ring") || combined.includes("qotr")) return true;
  if (combined.includes("king and queen") || combined.includes("king & queen")) return true;
  if (
    combined.includes("women") &&
    (combined.includes("qualifier") ||
      combined.includes("semi") ||
      combined.includes("final") ||
      combined.includes("first round")) &&
    /\bring\b/.test(combined)
  )
    return true;
  return false;
}

/** True if wrestler is a known woman — used so we never assign "king" bracket to women (they go to queen or no KOTR). */
function isKnownWoman(wrestlerName) {
  if (!wrestlerName || typeof wrestlerName !== "string") return false;
  const slug = (slugifyName(wrestlerName) || wrestlerName.toLowerCase()).replace(/-/g, " ");
  const known = [
    "becky", "lynch", "giulia", "naomi", "nattie", "natalya", "zelina", "vega", "zoey", "stark",
    "asuka", "alexa", "bliss", "jade", "roxanne", "perez", "cargill", "bayley", "bianca", "charlotte",
    "rhea", "liv", "shotzi", "michin", "alba", "fyre", "candice", "lerae", "piper", "niven",
    "raquel", "rodriguez",
  ];
  return known.some((t) => slug.includes(t));
}

/**
 * Round of King of the Ring: "first" | "semi" | "final".
 * Uses match type, stipulation, title, round/stage; else treats main-event or last KOTR match as final.
 * On Raw/SmackDown the tournament final is at NOC, so we never infer "final" from main event or order.
 * @param {Object} [event] - Event with classifiedType; when Raw/SmackDown, main/order fallbacks are skipped.
 */
function getKingOfTheRingRound(match, allMatches, event) {
  const combined = getMatchTextForKOTR(match);
  if (combined.includes("final") && !combined.includes("semi")) return "final";
  // Semi: e.g. "King of the Ring Semi-Final" (stipulation), semi-final, semifinal, semifinals
  if (combined.includes("semi-final") || combined.includes("semi final") || /\bsemi\b/.test(combined) || combined.includes("semifinal")) return "semi";
  if (combined.includes("first round") || combined.includes("quarter") || combined.includes("qualifier")) return "first";
  const isRS =
    event &&
    (event.classifiedType === EVENT_TYPES.RAW ||
      event.classifiedType === EVENT_TYPES.SMACKDOWN ||
      event.classifiedType === EVENT_TYPES.JOHN_CENA_CLASSIC);
  if (isRS) return "first"; // On R/S only text can give "final"; never infer from main/order (final is at NOC).
  const isMain = allMatches && isMainEvent(match, allMatches, false);
  if (isMain && isKingOfTheRingMatch(match)) return "final";
  if (allMatches && allMatches.length > 0 && isKingOfTheRingMatch(match)) {
    const kotrMatches = allMatches.filter((m) => isKingOfTheRingMatch(m));
    const maxOrder = Math.max(...kotrMatches.map((m) => m.order ?? 0));
    if ((match.order ?? 0) >= maxOrder) return "final";
  }
  return "first";
}

/** Match display name or slug to another (e.g. "Bron Breakker" to "bron-breakker"). */
function nameMatches(a, b) {
  if (!a || !b) return false;
  const x = String(a).trim().toLowerCase();
  const y = String(b).trim().toLowerCase();
  if (x === y || x.includes(y) || y.includes(x)) return true;
  const xSlug = slugifyName(a);
  const ySlug = slugifyName(b);
  return (xSlug && ySlug && (xSlug === ySlug || xSlug.includes(ySlug) || ySlug.includes(xSlug)));
}

/**
 * Tag title DQ retention: Boxscore may set defendingChampion to one co-holder only.
 * If that slug is a winner and this wrestler is the other winning member of the same "(A & B)" team, they also retain (+2).
 */
function isCoWinningTagPartnerOfDefender(match, matchData, wrestlerSlugNorm, defendingSlugRaw) {
  const dSlug = slugifyName(String(defendingSlugRaw || "").trim());
  if (!dSlug || !wrestlerSlugNorm || dSlug === wrestlerSlugNorm) return false;
  const winners = matchData.winners || [];
  const defInWinners = winners.some((w) => slugifyName(String(w)) === dSlug);
  const selfInWinners = winners.some((w) => slugifyName(String(w)) === wrestlerSlugNorm);
  if (!defInWinners || !selfInWinners) return false;
  const raw = match.participants;
  const str = Array.isArray(raw) ? raw.join(" vs ") : String(raw || "");
  const teamParen = /\(([^)]+)\)/g;
  let m;
  while ((m = teamParen.exec(str)) !== null) {
    const inside = m[1];
    const names = inside.split(/[&,]/).map((s) => s.trim()).filter(Boolean);
    const slugs = names.map((n) => slugifyName(n)).filter(Boolean);
    if (slugs.includes(dSlug) && slugs.includes(wrestlerSlugNorm)) return true;
  }
  // Slug-only lineups (no "Team (A & B)" in participants): tag title, two unique winners = both retain on DQ
  const titleStr = getMatchTitle(match).toLowerCase();
  if (!titleStr.includes("tag")) return false;
  const winnerSlugs = [...new Set(winners.map((w) => slugifyName(String(w))).filter(Boolean))];
  if (winnerSlugs.length !== 2) return false;
  return winnerSlugs.includes(dSlug) && winnerSlugs.includes(wrestlerSlugNorm);
}

/** Normalize War Games data from match (camelCase or snake_case from DB). */
function getWarGamesData(match) {
  return match.warGamesData || match.war_games_data || null;
}

/** Same +3 as a gauntlet round won on a major PLE. One bonus per elimination you score. */
const SURVIVOR_SERIES_ELIMINATION_BONUS = 3;

function getSurvivorSeriesData(match) {
  return match?.survivorSeriesData || match?.survivor_series_data || null;
}

/** Exact slug or name match so similar names do not share an elimination. */
function survivorSeriesCreditMatches(eliminatedBy, wrestlerName) {
  const bySlug = slugifyName(String(eliminatedBy ?? ""));
  const wrestlerSlug = slugifyName(String(wrestlerName ?? ""));
  if (bySlug && wrestlerSlug && bySlug === wrestlerSlug) return true;
  const byName = String(eliminatedBy ?? "").trim().toLowerCase();
  const name = String(wrestlerName ?? "").trim().toLowerCase();
  return Boolean(byName && name && byName === name);
}

function countSurvivorSeriesEliminations(match, wrestlerName) {
  const elims = getSurvivorSeriesData(match)?.eliminations;
  if (!Array.isArray(elims)) return 0;
  let count = 0;
  for (const elim of elims) {
    const by = elim?.eliminatedBy ?? elim?.eliminated_by;
    if (by && survivorSeriesCreditMatches(by, wrestlerName)) count += 1;
  }
  return count;
}

/**
 * War Games: wrestler who made the pin.
 * Uses match.warGamesData from Boxscore (pinSubmissionWinner = slug, pinWinnerName = name).
 * Fallback: match.pinfallWinner / result/method parsing.
 * Returns slug or name string for comparison with wrestlerName.
 */
function getWarGamesPinfallWinner(match) {
  const wg = getWarGamesData(match);
  if (wg) {
    const slug = wg.pinSubmissionWinner ?? wg.pin_submission_winner;
    const name = wg.pinWinnerName ?? wg.pin_winner_name;
    if (slug && typeof slug === "string" && slug.trim()) return slug.trim();
    if (name && typeof name === "string" && name.trim()) return name.trim();
  }
  const pw = match.pinfallWinner || match.pinfall_winner;
  if (pw && typeof pw === "string" && pw.trim()) return pw.trim();
  const result = match.result || "";
  const method = match.method || "";
  const combined = `${result} ${method}`;
  const byMatch = combined.match(/(?:pinfall|submission|pin|sub)\s+by\s*[:–-]?\s*([^·\[(\n]+?)(?:\s*[·\[(\n]|$)/i) || combined.match(/(?:by)\s+([^·\[(\n]+?)(?:\s*[·\[(\n]|$)/i);
  if (byMatch && byMatch[1]) return byMatch[1].trim();
  const pinnedBy = combined.match(/(.+?)\s+pinned\s+/i);
  if (pinnedBy && pinnedBy[1]) return pinnedBy[1].trim();
  return null;
}

/**
 * Parse "Entry Order: Name1 → Name2 → ..." from match.result into array of names in order.
 * Returns array of trimmed strings or empty array.
 */
function parseEntryOrderFromResult(resultStr) {
  if (!resultStr || typeof resultStr !== "string") return [];
  const m = resultStr.match(/Entry\s+Order\s*:\s*([^\])]+)/i);
  if (!m || !m[1]) return [];
  return m[1]
    .split(/\s*→\s*|\s+->\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** War Games entry bonus by position within each team (1st → 5th). */
const WAR_GAMES_ENTRY_POINTS_BY_TEAM_POSITION = [10, 8, 6, 4, 2];

function warGamesEntryPointsForTeamPosition(positionOnTeam) {
  if (positionOnTeam < 0 || positionOnTeam > 4) return 0;
  return WAR_GAMES_ENTRY_POINTS_BY_TEAM_POSITION[positionOnTeam];
}

/**
 * War Games entry order is per team: 1st on team = 10 pts, 2nd = 8, 3rd = 6, 4th = 4, 5th = 2.
 * Bron (1st for his team) = 10; CM Punk (1st for his team) = 10.
 * Prefer match.warGamesData: entryOrder has { entryNumber (global 1–10), wrestler, team } — use position within team.
 * Fallback: match.result "Entry Order: ..." or flat array (first 5 = team1 order, next 5 = team2 order).
 */
function getWarGamesEntryPoints(match, wrestlerName) {
  const wg = getWarGamesData(match);
  const entryOrderFromData = wg?.entryOrder ?? wg?.entry_order;
  if (Array.isArray(entryOrderFromData) && entryOrderFromData.length > 0) {
    const name = (wrestlerName || "").trim().toLowerCase();
    const nameSlug = slugifyName(wrestlerName);
    const entry = entryOrderFromData.find((e) => {
      const slug = (e.wrestler ?? e.slug ?? "").trim().toLowerCase();
      if (!slug) return false;
      return slug === name || slug === nameSlug || slug.includes(name) || name.includes(slug) || (nameSlug && (slug === nameSlug || slug.includes(nameSlug) || nameSlug.includes(slug)));
    });
    if (!entry) return 0;
    const team = entry.team ?? entry.teamNumber;
    const globalNum = Math.max(1, Math.min(10, Number(entry.entryNumber ?? entry.entry_number) || 0));
    const hasTeam = team !== undefined && team !== null && team !== "";
    const sameTeam = hasTeam
      ? entryOrderFromData.filter(
          (e) => (e.team ?? e.teamNumber) === team && (e.wrestler ?? e.slug)
        )
      : [];
    if (sameTeam.length > 0) {
      sameTeam.sort((a, b) => (a.entryNumber ?? a.entry_number ?? 0) - (b.entryNumber ?? b.entry_number ?? 0));
      const positionOnTeam = sameTeam.findIndex((e) => {
        const s = (e.wrestler ?? e.slug ?? "").trim().toLowerCase();
        return s && (s === nameSlug || s === name || nameMatches(e.wrestler ?? e.slug, wrestlerName));
      });
      if (positionOnTeam >= 0 && positionOnTeam <= 4) {
        return warGamesEntryPointsForTeamPosition(positionOnTeam);
      }
    }
    return warGamesEntryPointsForTeamPosition((globalNum - 1) % 5);
  }
  const fromResult = parseEntryOrderFromResult(match.result);
  if (fromResult.length >= 10) {
    const index = fromResult.findIndex((entryName) => nameMatches(entryName, wrestlerName));
    if (index < 0) return 0;
    return warGamesEntryPointsForTeamPosition(index % 5);
  }
  if (fromResult.length > 0) {
    const index = fromResult.findIndex((entryName) => nameMatches(entryName, wrestlerName));
    if (index >= 0) return warGamesEntryPointsForTeamPosition(index % 5);
    return 0;
  }
  const order = match.warGamesEntryOrder || match.war_games_entry_order;
  if (!Array.isArray(order) || order.length === 0) return 0;
  const name = (wrestlerName || "").trim().toLowerCase();
  const nameSlug = slugifyName(wrestlerName);
  let index = -1;
  for (let i = 0; i < order.length; i++) {
    const entry = order[i];
    const entryName = (typeof entry === "string" ? entry : entry?.name ?? entry?.wrestler ?? "").trim().toLowerCase();
    const entrySlug = typeof entry === "object" && entry ? slugifyName(entry.wrestler ?? entry.name) : slugifyName(entry);
    if (!entryName && !entrySlug) continue;
    if (entryName === name || entrySlug === nameSlug || entryName.includes(name) || name.includes(entryName) || (nameSlug && entrySlug && (entrySlug === nameSlug || entrySlug.includes(nameSlug) || nameSlug.includes(entrySlug)))) {
      index = i;
      break;
    }
  }
  if (index < 0) return 0;
  return warGamesEntryPointsForTeamPosition(index % 5);
}

/** Normalize a name/slug for Royal Rumble lookup (consistent with participantParser). Apostrophes unified so "Je'Von" matches. */
function rrSlug(s) {
  if (s == null || typeof s !== "string") return "";
  const t = String(s)
    .replace(/[\u2018\u2019\u201A\u201B\u2032']/g, "")
    .trim();
  return slugifyName(t);
}

/** Return true if name/slug a matches b (either direction). */
function rrNameMatches(a, b) {
  const sa = rrSlug(a);
  const sb = rrSlug(b);
  if (!sa || !sb) return false;
  if (sa === sb) return true;
  if (sa.includes(sb) || sb.includes(sa)) return true;
  return false;
}

/**
 * Parse Royal Rumble match data for scoring.
 * Expects match.royalRumbleData (or royal_rumble_data) with:
 *   - eliminations: Array<{ eliminatedBy, eliminated } | { eliminator, eliminated }>
 *   - entryOrder: Array<{ entryNumber | entry_number, wrestler }>
 *   - timeInRingMinutes: optional Record<slug, number> for Iron Man
 * Returns stats for the given wrestlerName: eliminatorCountForWrestler, isIronMan, isMostEliminations.
 */
/**
 * Get Iron Man/Woman name from statistics (string or object from Boxscore).
 * For object: returns one name. For string: returns first match (Iron Man or Iron Woman).
 */
function getIronManFromStatistics(statistics) {
  if (!statistics) return null;
  if (typeof statistics === "object" && !Array.isArray(statistics)) {
    const name =
      statistics.ironMan ??
      statistics.ironManWrestler ??
      statistics.ironWoman ??
      statistics.iron_woman ??
      statistics.iron_man ??
      statistics.iron_man_wrestler ??
      statistics.ironManName ??
      statistics.ironWomanName;
    if (name) return typeof name === "string" ? name.trim() : String(name).trim();
  }
  if (typeof statistics !== "string") return null;
  const pair = getIronManAndWomanFromText(statistics);
  return pair.ironManName ?? pair.ironWomanName ?? null;
}

/**
 * Parse both "Iron Man: X" and "Iron Woman: Y" from one text (event-level stats).
 * Uses \b so "Iron Man" doesn't match inside "Iron Woman".
 */
function getIronManAndWomanFromText(text) {
  const out = { ironManName: null, ironWomanName: null };
  if (!text || typeof text !== "string") return out;
  const normalized = text.replace(/\s+/g, " ").trim();
  const combined = normalized.match(/Iron\s*man\/?\s*Iron\s*woman[:\s]+([^-]+?)(?:\s*-\s*[\d:]+)?/i);
  if (combined) out.ironWomanName = combined[1].trim();
  const ironWoman = normalized.match(/Iron\s*woman\b[:\s]+([^-]+?)(?:\s*-\s*[\d:]+)?/i);
  if (ironWoman) out.ironWomanName = ironWoman[1].trim();
  const ironMan = normalized.match(/Iron\s*man\b[:\s]+([^-]+?)(?:\s*-\s*[\d:]+)?/i);
  if (ironMan) out.ironManName = ironMan[1].trim();
  return out;
}

/** Collect all string values from an object (one level deep + one more for nested objects). Includes array elements. */
function getAllStringValues(obj, depth = 0) {
  const out = [];
  if (depth > 2 || !obj || typeof obj !== "object") return out;
  for (const value of Object.values(obj)) {
    if (typeof value === "string") out.push(value);
    else if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === "string") out.push(item);
        else if (item && typeof item === "object") out.push(...getAllStringValues(item, depth + 1));
      }
    } else if (value && typeof value === "object") {
      out.push(...getAllStringValues(value, depth + 1));
    }
  }
  return out;
}

/**
 * Get Most Eliminations name(s) from statistics (string or object from Boxscore).
 */
function getMostEliminationsFromStatistics(statistics) {
  if (!statistics) return null;
  if (typeof statistics === "object" && !Array.isArray(statistics)) {
    const name =
      statistics.mostEliminations ??
      statistics.mostEliminationsWrestler ??
      statistics.most_eliminations_wrestler ??
      statistics.mostEliminationsName;
    if (name) return typeof name === "string" ? name.trim() : String(name).trim();
  }
  if (typeof statistics !== "string") return null;
  const normalized = statistics.replace(/\s+/g, " ").trim();
  const m = normalized.match(
    /Most\s+Eliminations[:\s]+([^-]+?)(?:\s*-\s*\d+)?/i
  );
  if (m) return m[1].trim() || null;
  return null;
}

function getRoyalRumbleStats(match, wrestlerName, event) {
  const out = {
    eliminatorCountForWrestler: 0,
    isIronMan: false,
    isMostEliminations: false,
  };
  const rr = match?.royalRumbleData ?? match?.royal_rumble_data;
  const rrObj = rr && typeof rr === "object" ? rr : {};

  const matchData = extractMatchParticipants(match);
  const participants = matchData.participantsForScoring ?? matchData.participants ?? [];
  const winnerName = matchData.winners?.[0] ?? null;
  const winnerSlug = winnerName ? rrSlug(winnerName) : null;

  const eliminatorCount = /** @type {Record<string, number>} */ ({});
  const eliminatedOrder = /** @type {string[]} */ ([]);

  const rawEliminations = rrObj.eliminations ?? rrObj.elimination ?? [];
  if (Array.isArray(rawEliminations)) {
    for (const row of rawEliminations) {
      const eliminator = (row.eliminatedBy ?? row.eliminator ?? "").toString().trim();
      const eliminated = (row.eliminated ?? "").toString().trim();
      if (!eliminator || !eliminated) continue;
      const eliminatorS = rrSlug(eliminator);
      const eliminatedS = rrSlug(eliminated);
      if (eliminatorS) {
        eliminatorCount[eliminatorS] = (eliminatorCount[eliminatorS] ?? 0) + 1;
      }
      eliminatedOrder.push(eliminatedS || eliminated);
    }
  }

  const entryNumberBySlug = /** @type {Record<string, number>} */ ({});
  const entryOrder = rrObj.entryOrder ?? rrObj.entry_order ?? [];
  if (Array.isArray(entryOrder)) {
    for (const e of entryOrder) {
      const num = Number(e.entryNumber ?? e.entry_number ?? 0);
      const w = (e.wrestler ?? e.name ?? e.slug ?? "").toString().trim();
      if (num >= 1 && w) entryNumberBySlug[rrSlug(w)] = num;
    }
  }

  /** Parse "59:49" or "1:05:00" to minutes. */
  function parseTimeInRingToMinutes(s) {
    if (s == null || typeof s !== "string") return 0;
    const parts = s.trim().split(":").map((p) => parseInt(p, 10));
    if (parts.length === 2 && !parts.some(Number.isNaN)) return parts[0] + parts[1] / 60;
    if (parts.length === 3 && !parts.some(Number.isNaN)) return parts[0] * 60 + parts[1] + parts[2] / 60;
    return 0;
  }

  let ironManSlug = null;

  // Iron Man from entryOrder[].timeInRing (Supabase: each entry has slug + timeInRing "59:49")
  if (Array.isArray(entryOrder) && entryOrder.length > 0) {
    let maxMinutes = -1;
    for (const e of entryOrder) {
      const slug = (e.slug ?? e.wrestler ?? e.name ?? "").toString().trim();
      if (!slug) continue;
      const timeStr = (e.timeInRing ?? e.time_in_ring ?? "").toString().trim();
      const minutes = parseTimeInRingToMinutes(timeStr);
      if (minutes > maxMinutes) {
        maxMinutes = minutes;
        ironManSlug = rrSlug(slug) || slug;
      }
    }
  }

  // Iron Man: (1) match root, (2) royalRumbleData explicit, (3) statistics text (Boxscore UI)
  if (!ironManSlug) {
  const ironManFromMatch =
    match.ironMan ??
    match.ironManWrestler ??
    match.royalRumbleIronMan ??
    match.iron_man ??
    match.iron_man_wrestler ??
    match.ironWoman ??
    match.iron_woman;
  const ironManExplicit =
    ironManFromMatch ??
    rrObj.ironManWrestler ??
    rrObj.iron_man_wrestler ??
    rrObj.ironMan ??
    rrObj.ironWoman ??
    rrObj.iron_man ??
    rrObj.iron_woman ??
    rrObj.ironManName ??
    rrObj.ironManWrestlerName ??
    rrObj.ironWomanName;
  if (ironManExplicit) {
    const nameOrSlug = (typeof ironManExplicit === "string" ? ironManExplicit : String(ironManExplicit)).trim();
    if (nameOrSlug) ironManSlug = rrSlug(nameOrSlug) || nameOrSlug;
  }
  if (!ironManSlug) {
    const statsSource =
      match.statistics ??
      match.royalRumbleStatistics ??
      match.royal_rumble_statistics ??
      match.royalRumbleStats ??
      match.royal_rumble_stats ??
      rrObj.statistics ??
      rrObj.royalRumbleStatistics;
    let parsed = getIronManFromStatistics(statsSource);
    if (!parsed && match.result && /Iron\s*man|Iron\s*woman/i.test(match.result)) {
      parsed = getIronManFromStatistics(match.result);
    }
    if (!parsed && match.notes && /Iron\s*man|Iron\s*woman/i.test(match.notes)) {
      parsed = getIronManFromStatistics(match.notes);
    }
    if (parsed) ironManSlug = rrSlug(parsed) || parsed;
  }
  if (!ironManSlug && event) {
    const eventStats =
      event.statistics ??
      event.royalRumbleStatistics ??
      event.royal_rumble_statistics ??
      event.royalRumbleStats;
    const text = typeof eventStats === "string" ? eventStats : null;
    if (text && /Iron\s*man|Iron\s*woman/i.test(text)) {
      const pair = getIronManAndWomanFromText(text);
      const participantSlugs = new Set(participants.map((p) => rrSlug(p)));
      const womanSlug = pair.ironWomanName ? rrSlug(pair.ironWomanName) : null;
      const manSlug = pair.ironManName ? rrSlug(pair.ironManName) : null;
      if (womanSlug && participantSlugs.has(womanSlug)) ironManSlug = womanSlug;
      else if (manSlug && participantSlugs.has(manSlug)) ironManSlug = manSlug;
      else if (womanSlug) ironManSlug = womanSlug;
      else if (manSlug) ironManSlug = manSlug;
    }
    if (!ironManSlug && typeof eventStats === "object" && eventStats && !Array.isArray(eventStats)) {
      const parsedFromObj = getIronManFromStatistics(eventStats);
      if (parsedFromObj) ironManSlug = rrSlug(parsedFromObj) || parsedFromObj;
    }
  }
  if (!ironManSlug) {
    const participantSlugs = new Set(participants.map((p) => rrSlug(p)).filter(Boolean));
    let fallbackWoman = null;
    let fallbackMan = null;
    for (const obj of [match, event].filter(Boolean)) {
      for (const str of getAllStringValues(obj)) {
        if (!/Iron\s*man|Iron\s*woman/i.test(str)) continue;
        const pair = getIronManAndWomanFromText(str);
        const womanSlug = pair.ironWomanName ? rrSlug(pair.ironWomanName) : null;
        const manSlug = pair.ironManName ? rrSlug(pair.ironManName) : null;
        if (womanSlug) fallbackWoman = fallbackWoman || womanSlug;
        if (manSlug) fallbackMan = fallbackMan || manSlug;
        if (womanSlug && participantSlugs.has(womanSlug)) {
          ironManSlug = womanSlug;
          break;
        }
        if (manSlug && participantSlugs.has(manSlug)) {
          ironManSlug = manSlug;
          break;
        }
      }
      if (ironManSlug) break;
    }
    if (!ironManSlug && participantSlugs.size > 0) {
      if (fallbackWoman && participantSlugs.has(fallbackWoman)) ironManSlug = fallbackWoman;
      else if (fallbackMan && participantSlugs.has(fallbackMan)) ironManSlug = fallbackMan;
      else if (fallbackWoman) ironManSlug = fallbackWoman;
      else if (fallbackMan) ironManSlug = fallbackMan;
    }
  }
  } // end if (!ironManSlug) for fallback sources

  const timeInRingMinutes = rrObj.timeInRingMinutes ?? rrObj.time_in_ring_minutes;
  if (!ironManSlug && timeInRingMinutes && typeof timeInRingMinutes === "object" && !Array.isArray(timeInRingMinutes)) {
    let max = -1;
    for (const [s, val] of Object.entries(timeInRingMinutes)) {
      const n = Number(val);
      if (n > max) {
        max = n;
        ironManSlug = rrSlug(s) || s;
      }
    }
  }
  if (!ironManSlug && eliminatedOrder.length > 0 && Object.keys(entryNumberBySlug).length > 0) {
    const numParticipants = Math.max(participants.length, eliminatedOrder.length + 1, 30);
    let maxTime = -1;
    const eliminationRankBySlug = {};
    eliminatedOrder.forEach((slug, idx) => {
      eliminationRankBySlug[slug] = idx + 1;
    });
    if (winnerSlug) eliminationRankBySlug[winnerSlug] = numParticipants;
    for (const p of participants) {
      const slug = rrSlug(p);
      const entryNum = entryNumberBySlug[slug] ?? 30;
      const rank = eliminationRankBySlug[slug] ?? numParticipants;
      const time = rank - entryNum;
      if (time > maxTime) {
        maxTime = time;
        ironManSlug = slug;
      }
    }
  }

  const maxElims = Math.max(0, ...Object.values(eliminatorCount));
  let mostEliminationsSlugs = maxElims > 0
    ? Object.keys(eliminatorCount).filter((s) => eliminatorCount[s] === maxElims)
    : [];

  // Most Eliminations: (1) match root, (2) royalRumbleData, (3) statistics text
  const mostElimsFromMatch =
    match.mostEliminations ??
    match.mostEliminationsWrestler ??
    match.most_eliminations_wrestler;
  const mostElimsExplicit =
    mostElimsFromMatch ??
    rrObj.mostEliminationsWrestler ??
    rrObj.most_eliminations_wrestler ??
    rrObj.mostEliminations ??
    rrObj.mostEliminationsName;
  if (mostElimsExplicit) {
    const raw = typeof mostElimsExplicit === "string" ? mostElimsExplicit : Array.isArray(mostElimsExplicit) ? mostElimsExplicit.join(" & ") : String(mostElimsExplicit);
    const names = raw.split(/\s+&\s+/).map((s) => s.trim()).filter(Boolean);
    const fromExplicit = names.map((n) => rrSlug(n)).filter(Boolean);
    if (fromExplicit.length > 0) mostEliminationsSlugs = fromExplicit;
  }
  if (mostEliminationsSlugs.length === 0) {
    const statsSource =
      match.statistics ??
      match.royalRumbleStatistics ??
      match.royal_rumble_statistics ??
      match.royalRumbleStats ??
      rrObj.statistics;
    const parsed = getMostEliminationsFromStatistics(statsSource);
    if (parsed) {
      const names = parsed.split(/\s+&\s+/).map((s) => s.trim()).filter(Boolean);
      const fromText = names.map((n) => rrSlug(n)).filter(Boolean);
      if (fromText.length > 0) mostEliminationsSlugs = fromText;
    }
  }

  const wrestlerSlug = rrSlug(wrestlerName);
  for (const key of Object.keys(eliminatorCount)) {
    if (rrNameMatches(key, wrestlerName)) {
      out.eliminatorCountForWrestler = eliminatorCount[key];
      break;
    }
  }
  if (ironManSlug && rrNameMatches(ironManSlug, wrestlerName)) out.isIronMan = true;
  if (mostEliminationsSlugs.some((s) => rrNameMatches(s, wrestlerName))) out.isMostEliminations = true;

  return out;
}

/**
 * Parse Elimination Chamber match data for scoring.
 * Expects match.eliminationChamberData (or elimination_chamber_data) with:
 *   - eliminations: Array<{ eliminatedBy, eliminated } | { eliminator, eliminated }>
 *   - ironMan / ironManWrestler: optional
 * Or parses match.result and match.notes for "X eliminated Y (Method)" to build eliminator counts.
 * Returns { isParticipant, eliminatorCount, isIronMan } for the given wrestlerName.
 */
function getEliminationChamberStats(match, wrestlerName) {
  const out = { isParticipant: false, eliminatorCount: 0, isIronMan: false };
  const matchData = extractMatchParticipants(match);
  const participants = matchData.participantsForScoring ?? matchData.participants ?? [];
  const participantSlugs = new Set(participants.map((p) => rrSlug(typeof p === "string" ? p : (p && p.name) || "")).filter(Boolean));
  if (participantSlugs.size === 0) return out;
  const wrestlerSlug = rrSlug(wrestlerName);
  const isInMatch = wrestlerSlug && (participantSlugs.has(wrestlerSlug) || [...participantSlugs].some((s) => rrNameMatches(s, wrestlerName)));
  if (!isInMatch) return out;
  out.isParticipant = true;

  const ec = match?.eliminationChamberData ?? match?.elimination_chamber_data;
  const ecObj = ec && typeof ec === "object" ? ec : {};
  const eliminatorCount = /** @type {Record<string, number>} */ ({});
  const eliminatedOrder = /** @type {string[]} */ ([]);

  const rawEliminations = ecObj.eliminations ?? ecObj.elimination ?? [];
  if (Array.isArray(rawEliminations) && rawEliminations.length > 0) {
    for (const row of rawEliminations) {
      const eliminator = (row.eliminatedBy ?? row.eliminator ?? "").toString().trim();
      const eliminated = (row.eliminated ?? "").toString().trim();
      if (!eliminator || !eliminated) continue;
      const eliminatorS = rrSlug(eliminator);
      const eliminatedS = rrSlug(eliminated);
      if (eliminatorS) eliminatorCount[eliminatorS] = (eliminatorCount[eliminatorS] ?? 0) + 1;
      eliminatedOrder.push(eliminatedS || eliminated);
    }
  } else {
    const text = [match.result, match.notes].filter(Boolean).join(" ");
    if (text) {
      // Match "X eliminated Y (Method)" without crossing into next elimination
      const re = /(.+?)\s+eliminated\s+((?:(?!\s+eliminated\s+).)+?)\s*\([^)]+\)/g;
      let m;
      while ((m = re.exec(text)) !== null) {
        const eliminator = m[1].trim();
        const eliminated = m[2].trim();
        if (!eliminator || !eliminated) continue;
        const eliminatorS = rrSlug(eliminator);
        const eliminatedS = rrSlug(eliminated);
        if (eliminatorS) eliminatorCount[eliminatorS] = (eliminatorCount[eliminatorS] ?? 0) + 1;
        eliminatedOrder.push(eliminatedS || eliminated);
      }
    }
  }

  for (const key of Object.keys(eliminatorCount)) {
    if (rrNameMatches(key, wrestlerName)) {
      out.eliminatorCount = eliminatorCount[key];
      break;
    }
  }

  let ironManSlug = null;
  const ironManExplicit =
    match.ironMan ?? match.ironManWrestler ?? match.iron_woman ?? match.iron_man_wrestler
    ?? ecObj.ironMan ?? ecObj.ironManWrestler ?? ecObj.iron_man ?? ecObj.iron_man_wrestler;
  if (ironManExplicit != null) {
    const s = (typeof ironManExplicit === "string" ? ironManExplicit : String(ironManExplicit)).trim();
    if (s) ironManSlug = rrSlug(s) || s;
  }
  if (!ironManSlug) {
    const stats = match.statistics ?? match.eliminationChamberStatistics ?? ecObj.statistics;
    if (stats && typeof stats === "string") {
      const longest = stats.match(/Longest\s+Lasting[:\s]+([^-[\n]+?)(?:\s*[-[\n]|$)/i)
        || stats.match(/Iron\s*Man\/?\s*Iron\s*Woman[:\s]+([^-[\n]+?)(?:\s*[-[\n]|$)/i);
      if (longest && longest[1]) ironManSlug = rrSlug(longest[1].trim()) || longest[1].trim();
    }
  }
  if (!ironManSlug && eliminatedOrder.length > 0) {
    const winnerSlug = matchData.winners?.[0] ? rrSlug(matchData.winners[0]) : null;
    const lastEliminated = eliminatedOrder[eliminatedOrder.length - 1];
    if (lastEliminated && lastEliminated !== winnerSlug) ironManSlug = lastEliminated;
  }
  if (ironManSlug && rrNameMatches(ironManSlug, wrestlerName)) out.isIronMan = true;

  return out;
}

/**
 * Count eliminations credited to a wrestler in a non–Royal Rumble battle royal.
 * Uses battleRoyalData.eliminations (Boxscore); falls back to royalRumbleData.eliminations shape if BR data absent.
 * Joint eliminations (eliminatedBy2) credit each eliminator with one elimination.
 */
function getBattleRoyalEliminatorCount(match, wrestlerName) {
  const br = match?.battleRoyalData ?? match?.battle_royal_data;
  const rrFallback = match?.royalRumbleData ?? match?.royal_rumble_data;
  const source =
    br && typeof br === "object" && Array.isArray(br.eliminations) && br.eliminations.length > 0
      ? br
      : rrFallback && typeof rrFallback === "object" && Array.isArray(rrFallback.eliminations)
        ? rrFallback
        : null;
  const raw = source?.eliminations ?? [];
  if (!Array.isArray(raw) || raw.length === 0) return 0;

  let count = 0;
  for (const row of raw) {
    const eliminated = (row.eliminated ?? "").toString().trim();
    if (!eliminated) continue;
    const e1 = (row.eliminatedBy ?? row.eliminator ?? "").toString().trim();
    const e2 = (row.eliminatedBy2 ?? "").toString().trim();
    if (e1 && rrNameMatches(e1, wrestlerName)) count += 1;
    if (e2 && rrNameMatches(e2, wrestlerName)) count += 1;
  }
  return count;
}

/**
 * Calculate points for a wrestler in a match
 */
export function calculateMatchPoints(match, event, allMatches, wrestlerName) {
  const points = {
    matchPoints: 0,
    titlePoints: 0,
    specialPoints: 0,
    mainEventPoints: 0,
    battleRoyalPoints: 0,
    total: 0,
    breakdown: [],
    /** PLE tournament bonus on Raw/SmackDown (qualifier +3, semi +7). Counts as plePoints when the show is scored. */
    kotrPleBonus: 0,
    /** "king" | "queen" when kotrPleBonus > 0, for NOC participant lists. */
    kotrBracket: null,
    /** "first" | "semi" when kotrPleBonus > 0, for breakdown. */
    kotrRound: null,
    /** NOC final: 10 for both finalists. */
    kotrFinalPoints: 0,
    /** NOC final: 20 for winner only. */
    kotrWinnerPoints: 0,
  };

  const eventType = event.classifiedType || "unknown";
  const singleMainEventOnly =
    eventType === EVENT_TYPES.SATURDAY_NIGHTS_MAIN_EVENT ||
    eventType === EVENT_TYPES.WRESTLEPALOOZA;
  const isMain = isMainEvent(match, allMatches, singleMainEventOnly);
  const isDQResult = isDQ(match);
  const isNC = isNoContest(match);
  const isBR = isBattleRoyal(match);
  const isRRMatch = isRoyalRumbleMatch(match);
  const isTitle = isTitleMatch(match);
  const titleChanged = isTitleChange(match);

  const matchData = extractMatchParticipants(match);
  const wrestlerSlugNorm = slugifyName(wrestlerName);
  // Use exact slug or exact name match only for winner so similar names (e.g. El Grande Americano vs Original El Grande Americano) don't both get win points.
  const isWinner = matchData.winners.some(
    (w) => {
      if (!w) return false;
      const wStr = String(w).trim();
      const wSlug = slugifyName(w);
      if (wrestlerSlugNorm && wSlug && wrestlerSlugNorm === wSlug) return true;
      if (wrestlerName.trim().toLowerCase() === wStr.toLowerCase()) return true;
      return false;
    }
  );
  const wLower = String(wrestlerName ?? "").toLowerCase();
  const isParticipant = matchData.participants.some((p) => {
    const ps = typeof p === "string" ? p : p != null ? String(p) : "";
    if (!ps.trim()) return false;
    const pLower = ps.toLowerCase();
    return pLower.includes(wLower) || wLower.includes(pLower);
  });

  if (!isParticipant) return points;

  if (isNC) {
    points.breakdown.push("No Contest - appearance points only");
  }

  // Generic battle royals only — not the Royal Rumble match (see EVENT_TYPES.ROYAL_RUMBLE block).
  // NXT (weekly TV / NXT PLEs): enter 0.5, +1 per elimination, +4 win.
  // Main roster Raw/SmackDown/PLE: enter 1, +2 per elimination, +8 win.
  if (isBR && !isRRMatch) {
    const nxtBr =
      isNxtBrandEventType(eventType) ||
      eventType === EVENT_TYPES.MAIN_EVENT ||
      eventType === EVENT_TYPES.WORLDS_COLLIDE;
    const entryPts = nxtBr ? 0.5 : 1;
    const elimPer = nxtBr ? 1 : 2;
    const winPts = nxtBr ? 4 : 8;
    points.battleRoyalPoints += entryPts;
    points.breakdown.push(`Battle Royal entry: +${entryPts}`);
    const elimCount = getBattleRoyalEliminatorCount(match, wrestlerName);
    if (elimCount > 0) {
      const elimPts = elimPer * elimCount;
      points.battleRoyalPoints += elimPts;
      points.breakdown.push(`Battle Royal eliminations (${elimCount}): +${elimPts}`);
    }
    if (isWinner) {
      points.battleRoyalPoints += winPts;
      points.breakdown.push(`Battle Royal winner: +${winPts}`);
    }
  }

  if (isTitle) {
    const eventDateYmd = String(event?.date ?? "").trim().slice(0, 10);
    const matchTitleLabel = getMatchTitle(match) || String(match.title ?? match.Title ?? "").trim();
    const titleScoringRetired =
      Boolean(matchTitleLabel) && isChampionshipRetiredForScoringDate(matchTitleLabel, eventDateYmd);

    if (!titleScoringRetired) {
    const isNxtScoringEvent =
      eventType === EVENT_TYPES.NXT ||
      eventType === EVENT_TYPES.MAIN_EVENT ||
      eventType === EVENT_TYPES.WORLDS_COLLIDE ||
      String(eventType || "").startsWith("nxt-");
    const titleWinPoints = isNxtScoringEvent ? 2 : 5;
    const titleDefensePoints = isNxtScoringEvent ? 1 : 4;
    const titleDefenseDqPoints = isNxtScoringEvent ? 0.5 : 2;
    if (titleChanged && isWinner) {
      points.titlePoints += titleWinPoints;
      points.breakdown.push(`Title win: +${titleWinPoints}`);
    } else if (!titleChanged) {
      // Retention: title didn't change. In a DQ, the champion retains (titles don't change hands on DQ).
      // Give +2 to the defending champion only. If match.defendingChampion is set, use that;
      // otherwise assume winner is the champion (challenger got DQ'd).
      if (isDQResult) {
        const defendingSlug =
          (match.defendingChampion ?? match.defending_champion ?? "")
            .toString()
            .trim();
        const dSlug = defendingSlug ? slugifyName(defendingSlug) : "";
        const winnerSlugs = new Set(
          (matchData.winners || [])
            .map((w) => slugifyName(String(w)))
            .filter(Boolean)
        );
        const participantSlugs = new Set(
          (matchData.participants || [])
            .map((p) => {
              const ps = typeof p === "string" ? p : p != null ? String(p) : "";
              return slugifyName(ps);
            })
            .filter(Boolean)
        );
        // Boxscore sometimes sends a team name ("The Irresistible Forces") instead of a wrestler slug;
        // that slug never matches participant slugs — treat like unspecified: all winners retain.
        const defenderSlugMatchesSomeWinner =
          Boolean(dSlug) && winnerSlugs.has(dSlug);
        const defenderSlugMatchesParticipant =
          Boolean(dSlug) && participantSlugs.has(dSlug);
        let isDefendingChampion;
        if (!dSlug) {
          isDefendingChampion = isWinner;
        } else if (wrestlerSlugNorm && dSlug === wrestlerSlugNorm) {
          isDefendingChampion = true;
        } else if (!defenderSlugMatchesParticipant && isWinner) {
          isDefendingChampion = true;
        } else if (isWinner && defenderSlugMatchesSomeWinner) {
          isDefendingChampion = isCoWinningTagPartnerOfDefender(
            match,
            matchData,
            wrestlerSlugNorm,
            defendingSlug
          );
        } else {
          isDefendingChampion = false;
        }
        if (isDefendingChampion) {
          points.titlePoints += titleDefenseDqPoints;
          points.breakdown.push(`Title defense (DQ): +${titleDefenseDqPoints}`);
        }
      } else if (isWinner) {
        points.titlePoints += titleDefensePoints;
        points.breakdown.push(`Title defense: +${titleDefensePoints}`);
      }
    }
    }
  }

  const eventPoints = calculateEventSpecificPoints(
    match,
    event,
    allMatches,
    wrestlerName,
    isMain,
    isWinner,
    isDQResult,
    isNC,
    isTitle
  );

  points.matchPoints = eventPoints.matchPoints;
  points.specialPoints = eventPoints.specialPoints;
  points.mainEventPoints = eventPoints.mainEventPoints;
  points.breakdown.push(...eventPoints.breakdown);

  const specialVictoryBonus = calculateSpecialVictoryBonus(
    match,
    matchData,
    eventType,
    isWinner,
    wrestlerName
  );
  if (specialVictoryBonus.points > 0) {
    points.specialPoints += specialVictoryBonus.points;
    const each = getVictoryBonusTierPoints(eventType);
    points.breakdown.push(
      `Special match victory bonus (${specialVictoryBonus.reason}: ${specialVictoryBonus.units} × ${each}): +${specialVictoryBonus.points}`
    );
  }

  const isRS =
    eventType === EVENT_TYPES.RAW ||
    eventType === EVENT_TYPES.SMACKDOWN ||
    eventType === EVENT_TYPES.JOHN_CENA_CLASSIC;
  if (isRS) {
    const eventId = String(event?.id ?? "").toLowerCase();
    const isKnownNoStipEvent = KNOWN_KOTR_SEMI_EVENT_IDS.some((id) => eventId.includes(id));
    const knownSlot = getKnownKOTRSemiSlot(match, allMatches, event);
    if (knownSlot) {
      points.kotrPleBonus = 7;
      points.kotrBracket = knownSlot.bracket;
      points.kotrRound = "semi";
      points.breakdown.push("King/Queen of the Ring semi-final: +7 (PLE)");
    } else if (!isKnownNoStipEvent && isKingOfTheRingMatch(match)) {
      // For known no-stip events we only use getKnownKOTRSemiSlot; skip text-based detection to avoid wrong adds.
      const kotrRound = getKingOfTheRingRound(match, allMatches, event);
      let bracket = isQueenOfTheRingMatch(match) ? "queen" : "king";
      if (bracket === "king" && isKnownWoman(wrestlerName)) bracket = "queen";
      if (kotrRound === "first") {
        points.kotrPleBonus = 3;
        points.kotrBracket = bracket;
        points.kotrRound = "first";
        points.breakdown.push("King/Queen of the Ring qualifier: +3 (PLE)");
      } else if (kotrRound === "semi") {
        points.kotrPleBonus = 7;
        points.kotrBracket = bracket;
        points.kotrRound = "semi";
        points.breakdown.push("King/Queen of the Ring semi-final: +7 (PLE)");
      }
    }
  }

  // KOTR qualifier/semi PLE bonus stacks with Raw/SmackDown appearance and win points.
  points.total =
    points.matchPoints +
    points.titlePoints +
    points.specialPoints +
    points.mainEventPoints +
    points.battleRoyalPoints +
    (points.kotrPleBonus || 0);

  // Legacy alias for NOC tournament tables and older callers.
  points.kotrTowardNOC = points.kotrPleBonus || 0;

  return points;
}

function calculateEventSpecificPoints(
  match,
  event,
  allMatches,
  wrestlerName,
  isMain,
  isWinner,
  isDQ,
  isNC,
  isTitle
) {
  const eventType = event.classifiedType || "unknown";
  const points = {
    matchPoints: 0,
    specialPoints: 0,
    mainEventPoints: 0,
    breakdown: [],
  };

  // Generic battle royal (not the Royal Rumble match): battleRoyalPoints already awards entry, eliminations,
  // and winner. Do not also apply Raw/SmackDown or PLE "on card" / "winning match" / main-event points.
  if (isBattleRoyal(match) && !isRoyalRumbleMatch(match)) {
    return points;
  }

  if (eventType === EVENT_TYPES.NXT) {
    if (isMain) {
      if (isWinner) {
        const winPts = isDQ ? 1 : 2;
        points.matchPoints += winPts;
        points.breakdown.push(isDQ ? "Winning NXT main event (DQ): +1" : "Winning NXT main event: +2");
      }
      points.mainEventPoints += 1.5;
      points.breakdown.push("Main eventing NXT: +1.5");
    } else {
      if (isWinner && !isNC) {
        const winPts = isDQ ? 0.5 : 1;
        points.matchPoints += winPts;
        points.breakdown.push(isDQ ? "Winning NXT match (DQ): +0.5" : "Winning NXT match: +1");
      }
      points.matchPoints += 0.5;
      points.breakdown.push("On NXT card: +0.5");
    }
    return points;
  }

  if (eventType === EVENT_TYPES.MAIN_EVENT) {
    // Same scale as weekly NXT. The show name is Main Event; "main event" below is match placement.
    if (isMain) {
      if (isWinner) {
        const winPts = isDQ ? 1 : 2;
        points.matchPoints += winPts;
        points.breakdown.push(
          isDQ ? "Winning WWE Main Event main event (DQ): +1" : "Winning WWE Main Event main event: +2"
        );
      }
      points.mainEventPoints += 1.5;
      points.breakdown.push("Main eventing WWE Main Event: +1.5");
    } else {
      if (isWinner && !isNC) {
        const winPts = isDQ ? 0.5 : 1;
        points.matchPoints += winPts;
        points.breakdown.push(
          isDQ ? "Winning WWE Main Event match (DQ): +0.5" : "Winning WWE Main Event match: +1"
        );
      }
      points.matchPoints += 0.5;
      points.breakdown.push("On WWE Main Event card: +0.5");
    }
    return points;
  }

  if (eventType === EVENT_TYPES.NXT_STAND_AND_DELIVER) {
    if (isMain) {
      if (isWinner) {
        const winPts = isDQ ? 5 : 10;
        points.matchPoints += winPts;
        points.breakdown.push(isDQ ? "Winning Stand & Deliver main event (DQ): +5" : "Winning Stand & Deliver main event: +10");
      }
      points.mainEventPoints += 8;
      points.breakdown.push("Main eventing Stand & Deliver: +8");
    } else {
      if (isWinner && !isNC) {
        const winPts = isDQ ? 2.5 : 5;
        points.matchPoints += winPts;
        points.breakdown.push(isDQ ? "Winning Stand & Deliver match (DQ): +2.5" : "Winning Stand & Deliver match: +5");
      }
      points.matchPoints += 4;
      points.breakdown.push("On Stand & Deliver card: +4");
    }
    return points;
  }

  if (
    [
      EVENT_TYPES.NXT_BATTLEGROUND,
      EVENT_TYPES.NXT_DEADLINE,
      EVENT_TYPES.NXT_GOLD_RUSH,
      EVENT_TYPES.NXT_GREAT_AMERICAN_BASH,
      EVENT_TYPES.NXT_HALLOWEEN_HAVOC,
      EVENT_TYPES.NXT_HEATWAVE,
      EVENT_TYPES.NXT_HOMECOMING,
      EVENT_TYPES.NXT_NEW_YEARS_EVIL,
      EVENT_TYPES.NXT_NO_MERCY,
      EVENT_TYPES.NXT_REVENGE,
      EVENT_TYPES.NXT_ROADBLOCK,
      EVENT_TYPES.NXT_SHOWDOWN,
      EVENT_TYPES.NXT_TLC,
      EVENT_TYPES.NXT_VENGEANCE_DAY,
      EVENT_TYPES.WORLDS_COLLIDE,
    ].includes(eventType)
  ) {
    const isSpecialEpisode =
      eventType === EVENT_TYPES.NXT_GOLD_RUSH ||
      eventType === EVENT_TYPES.NXT_HOMECOMING ||
      eventType === EVENT_TYPES.NXT_NEW_YEARS_EVIL ||
      eventType === EVENT_TYPES.NXT_REVENGE ||
      eventType === EVENT_TYPES.NXT_ROADBLOCK ||
      eventType === EVENT_TYPES.NXT_SHOWDOWN;
    const mainEventAppearance = isSpecialEpisode ? 2 : 3;
    const mainEventWin = isSpecialEpisode ? 3 : 4;
    const onCardPts = isSpecialEpisode ? 1 : 2;
    const winPts = isSpecialEpisode ? 2 : 3;
    if (isMain) {
      if (isWinner) {
        const awarded = isDQ ? mainEventWin / 2 : mainEventWin;
        points.matchPoints += awarded;
        points.breakdown.push(
          isDQ
            ? `Winning NXT ${isSpecialEpisode ? "special episode" : "special"} main event (DQ): +${awarded}`
            : `Winning NXT ${isSpecialEpisode ? "special episode" : "special"} main event: +${awarded}`
        );
      }
      points.mainEventPoints += mainEventAppearance;
      points.breakdown.push(
        `Main eventing NXT ${isSpecialEpisode ? "special episode" : "special"}: +${mainEventAppearance}`
      );
    } else {
      if (isWinner && !isNC) {
        const awarded = isDQ ? winPts / 2 : winPts;
        points.matchPoints += awarded;
        points.breakdown.push(
          isDQ
            ? `Winning NXT ${isSpecialEpisode ? "special episode" : "special"} match (DQ): +${awarded}`
            : `Winning NXT ${isSpecialEpisode ? "special episode" : "special"} match: +${awarded}`
        );
      }
      points.matchPoints += onCardPts;
      points.breakdown.push(
        `On NXT ${isSpecialEpisode ? "special episode" : "special"} card: +${onCardPts}`
      );
    }
    return points;
  }

  if (
    eventType === EVENT_TYPES.RAW ||
    eventType === EVENT_TYPES.SMACKDOWN ||
    eventType === EVENT_TYPES.NXT ||
    eventType === EVENT_TYPES.JOHN_CENA_CLASSIC
  ) {
    if (isMain) {
      if (isWinner) {
        const winPts = isDQ ? 2 : 4; // DQ: only win points halved
        points.matchPoints += winPts;
        points.breakdown.push(isDQ ? "Winning main event (DQ): +2" : "Winning main event: +4");
      }
      points.mainEventPoints += 3;
      points.breakdown.push("Main eventing: +3");
    } else {
      if (isWinner && !isNC) {
        const winPts = isDQ ? 1 : 2; // DQ: only win points halved (+2 → +1)
        points.matchPoints += winPts;
        points.breakdown.push(isDQ ? "Winning match (DQ): +1" : "Winning match: +2");
      }
      points.matchPoints += 1;
      points.breakdown.push("On match card: +1");
    }
    return points;
  }

  if (eventType === EVENT_TYPES.WRESTLEMANIA_NIGHT_1) {
    if (isMain) {
      if (isWinner) {
        const winPts = isDQ ? 15 : 30;
        points.matchPoints += winPts;
        points.breakdown.push(
          isDQ
            ? "Winning Night One Main Event at WrestleMania (DQ): +15"
            : "Winning Night One Main Event at WrestleMania: +30"
        );
      }
      points.mainEventPoints += 25;
      points.breakdown.push("Main Eventing Night One at WrestleMania: +25");
    } else {
      if (isWinner && !isNC) {
        const winPts = isDQ ? 8 : 16;
        points.matchPoints += winPts;
        points.breakdown.push(
          isDQ ? "Winning Non-ME Match at WrestleMania (DQ): +8" : "Winning Non-ME Match at WrestleMania: +16"
        );
      }
      points.matchPoints += 8;
      points.breakdown.push("Being on the Non-ME Card at WrestleMania: +8");
    }
    return points;
  }

  if (eventType === EVENT_TYPES.WRESTLEMANIA_NIGHT_2) {
    if (isMain) {
      if (isWinner) {
        const winPts = isDQ ? 20 : 40;
        points.matchPoints += winPts;
        points.breakdown.push(
          isDQ
            ? "Winning Main Event Night Two at WrestleMania (DQ): +20"
            : "Winning Main Event Night Two at WrestleMania: +40"
        );
      }
      points.mainEventPoints += 30;
      points.breakdown.push("Main Eventing Night Two at WrestleMania: +30");
    } else {
      if (isWinner && !isNC) {
        const winPts = isDQ ? 8 : 16;
        points.matchPoints += winPts;
        points.breakdown.push(
          isDQ ? "Winning Non-ME Match at WrestleMania (DQ): +8" : "Winning Non-ME Match at WrestleMania: +16"
        );
      }
      points.matchPoints += 8;
      points.breakdown.push("Being on the Non-ME Card at WrestleMania: +8");
    }
    return points;
  }

  if (
    eventType === EVENT_TYPES.SUMMERSLAM_NIGHT_1 ||
    eventType === EVENT_TYPES.SUMMERSLAM_NIGHT_2
  ) {
    if (isMain) {
      if (isWinner) {
        if (eventType === EVENT_TYPES.SUMMERSLAM_NIGHT_1) {
          const winPts = isDQ ? 12 : 25;
          points.matchPoints += winPts;
          points.breakdown.push(
            isDQ
              ? "Winning SummerSlam Night 1 main event (DQ): +12"
              : "Winning SummerSlam Night 1 main event: +25"
          );
        } else {
          const winPts = isDQ ? 15 : 30;
          points.matchPoints += winPts;
          points.breakdown.push(
            isDQ
              ? "Winning SummerSlam Night 2 main event (DQ): +15"
              : "Winning SummerSlam Night 2 main event: +30"
          );
        }
      }
      if (eventType === EVENT_TYPES.SUMMERSLAM_NIGHT_2) {
        points.mainEventPoints += 30;
        points.breakdown.push("Main eventing SummerSlam Night 2: +30");
      } else {
        points.mainEventPoints += 20;
        points.breakdown.push("Main eventing SummerSlam Night 1: +20");
      }
    } else {
      if (isWinner && !isNC) {
        const winPts = isDQ ? 10 : 20;
        points.matchPoints += winPts;
        points.breakdown.push(isDQ ? "Winning SummerSlam match (DQ): +10" : "Winning SummerSlam match: +20");
      }
      points.matchPoints += 10;
      points.breakdown.push("On SummerSlam card: +10");
    }
    return points;
  }

  if (eventType === EVENT_TYPES.SURVIVOR_SERIES) {
    const matchType = getMatchType(match).toLowerCase();
    const isWarGames =
      matchType.includes("war games") ||
      (match.stipulation && match.stipulation.toLowerCase().includes("war games"));

    if (isWarGames) {
      // War Games: own scoring. No generic "on card" or "main event" — team 15, win 30, pinfall 20, entry 10/8/6/4/2.
      points.specialPoints += 15;
      points.breakdown.push("War Games team: +15");
      if (isWinner && !isNC) {
        points.specialPoints += 30;
        points.breakdown.push("Winning War Games: +30");
      }
      const pinfallWinner = getWarGamesPinfallWinner(match);
      if (pinfallWinner && nameMatches(pinfallWinner, wrestlerName)) {
        points.specialPoints += 20;
        points.breakdown.push("War Games pinfall: +20");
      }
      const entryPoints = getWarGamesEntryPoints(match, wrestlerName);
      if (entryPoints > 0) {
        points.specialPoints += entryPoints;
        const entryNumber = (10 - entryPoints) / 2 + 1;
        points.breakdown.push(`War Games entry #${entryNumber}: +${entryPoints}`);
      }
    } else if (isMain) {
      if (isWinner) {
        const winPts = isDQ ? 15 : 30;
        points.matchPoints += winPts;
        points.breakdown.push(
          isDQ ? "Winning Survivor Series main event (DQ): +15" : "Winning Survivor Series main event: +30"
        );
      }
      points.mainEventPoints += 30;
      points.breakdown.push("Main eventing Survivor Series: +30");
    } else {
      if (isWinner && !isNC) {
        const winPts = isDQ ? 10 : 20;
        points.matchPoints += winPts;
        points.breakdown.push(isDQ ? "Winning Survivor Series match (DQ): +10" : "Winning Survivor Series match: +20");
      }
      points.matchPoints += 10;
      points.breakdown.push("On Survivor Series card: +10");
    }
    // Traditional 5-on-5: appearance + team win are the lines above (pinned teammates still win).
    // Each elimination you score is +3, with no entrance-order bonus.
    if (!isWarGames && !isNC && isTraditionalSurvivorSeriesMatch(match)) {
      const elims = countSurvivorSeriesEliminations(match, wrestlerName);
      if (elims > 0) {
        const bonus = elims * SURVIVOR_SERIES_ELIMINATION_BONUS;
        points.specialPoints += bonus;
        points.breakdown.push(
          elims === 1
            ? `Survivor Series elimination: +${SURVIVOR_SERIES_ELIMINATION_BONUS}`
            : `Survivor Series eliminations (${elims}): +${bonus}`
        );
      }
    }
    return points;
  }

  if (eventType === EVENT_TYPES.ROYAL_RUMBLE) {
    const matchType = getMatchType(match).toLowerCase();
    const isRumbleMatch =
      matchType.includes("royal rumble") ||
      match.specialWinnerType?.toLowerCase().includes("royal rumble");

    if (isRumbleMatch) {
      points.specialPoints += 2;
      points.breakdown.push("Royal Rumble participant: +2");

      const rr = getRoyalRumbleStats(match, wrestlerName, event);
      const elims = rr.eliminatorCountForWrestler ?? 0;
      if (elims > 0) {
        points.specialPoints += 3 * elims;
        points.breakdown.push(`Royal Rumble eliminations (${elims}): +${3 * elims}`);
      }
      if (rr.isIronMan) {
        points.specialPoints += 12;
        points.breakdown.push("Royal Rumble Iron Man / Iron Woman: +12");
      }
      if (rr.isMostEliminations) {
        points.specialPoints += 12;
        points.breakdown.push("Royal Rumble most eliminations: +12");
      }
      if (isWinner) {
        points.specialPoints += 30;
        points.breakdown.push("Royal Rumble winner: +30");
      }
    } else {
      if (isMain) {
        if (isWinner) {
          const winPts = isDQ ? 7 : 15;
          points.matchPoints += winPts;
          points.breakdown.push(isDQ ? "Winning Royal Rumble main event (DQ): +7" : "Winning Royal Rumble main event: +15");
        }
        points.mainEventPoints += 12;
        points.breakdown.push("Main eventing Royal Rumble: +12");
      } else {
        if (isWinner && !isNC) {
          const winPts = isDQ ? 5 : 10;
          points.matchPoints += winPts;
          points.breakdown.push(isDQ ? "Winning Royal Rumble match (DQ): +5" : "Winning Royal Rumble match: +10");
        }
        points.matchPoints += 5;
        points.breakdown.push("On Royal Rumble card: +5");
      }
    }
    return points;
  }

  if (eventType === EVENT_TYPES.ELIMINATION_CHAMBER) {
    const matchType = getMatchType(match).toLowerCase();
    const isChamberMatch =
      matchType.includes("elimination chamber") ||
      match.specialWinnerType?.toLowerCase().includes("elimination chamber");

    if (isChamberMatch) {
      if (match.stipulation?.toLowerCase().includes("qualifier")) {
        points.specialPoints += 10;
        points.breakdown.push("Elimination Chamber qualifier: +10");
      } else {
        // Main Elimination Chamber match: +10 all participants, +30 winner, +10 per elimination, +15 ironman
        const ecStats = getEliminationChamberStats(match, wrestlerName);
        if (ecStats.isParticipant) {
          points.specialPoints += 10;
          points.breakdown.push("Elimination Chamber participant: +10");
        }
        if (isWinner) {
          points.specialPoints += 30;
          points.breakdown.push("Winning Elimination Chamber: +30");
        }
        const elims = ecStats.eliminatorCount ?? 0;
        if (elims > 0) {
          points.specialPoints += 10 * elims;
          points.breakdown.push(`Elimination Chamber eliminations (${elims}): +${10 * elims}`);
        }
        if (ecStats.isIronMan) {
          points.specialPoints += 15;
          points.breakdown.push("Elimination Chamber longest lasting (ironman/ironwoman): +15");
        }
      }
    }

    if (isMain) {
      if (isWinner && !isChamberMatch) {
        const winPts = isDQ ? 7 : 15;
        points.matchPoints += winPts;
        points.breakdown.push(isDQ ? "Winning Elimination Chamber main event (DQ): +7" : "Winning Elimination Chamber main event: +15");
      }
      if (!isChamberMatch) {
        points.mainEventPoints += 9;
        points.breakdown.push("Main eventing Elimination Chamber: +9");
      }
    } else {
      if (isWinner && !isNC && !isChamberMatch) {
        const winPts = isDQ ? 4 : 8;
        points.matchPoints += winPts;
        points.breakdown.push(isDQ ? "Winning Elimination Chamber match (DQ): +4" : "Winning Elimination Chamber match: +8");
      }
      if (!isChamberMatch) {
        points.matchPoints += 4;
        points.breakdown.push("On Elimination Chamber card: +4");
      }
    }
    return points;
  }

  if (eventType === EVENT_TYPES.CROWN_JEWEL) {
    const isCJChampionship =
      match.title?.toLowerCase().includes("crown jewel") ||
      match.stipulation?.toLowerCase().includes("crown jewel championship");

    if (isCJChampionship) {
      // Participation and the win are separate bonuses (same pattern as MITB / Elimination Chamber).
      points.specialPoints += 10;
      points.breakdown.push("Crown Jewel Championship match: +10");
      if (isWinner && !isNC) {
        points.specialPoints += 20;
        points.breakdown.push("Winning Crown Jewel Championship: +20");
      }
    }

    if (isMain && !isCJChampionship) {
      if (isWinner) {
        const winPts = isDQ ? 7 : 15;
        points.matchPoints += winPts;
        points.breakdown.push(isDQ ? "Winning Crown Jewel main event (DQ): +7" : "Winning Crown Jewel main event: +15");
      }
      points.mainEventPoints += 9;
      points.breakdown.push("Main eventing Crown Jewel: +9");
    } else if (!isCJChampionship) {
      if (isWinner && !isNC) {
        const winPts = isDQ ? 4 : 8;
        points.matchPoints += winPts;
        points.breakdown.push(isDQ ? "Winning Crown Jewel match (DQ): +4" : "Winning Crown Jewel match: +8");
      }
      points.matchPoints += 4;
      points.breakdown.push("On Crown Jewel card: +4");
    }
    return points;
  }

  if (
    eventType === EVENT_TYPES.NIGHT_OF_CHAMPIONS ||
    eventType === EVENT_TYPES.KING_QUEEN_OF_THE_RING
  ) {
    const isKOTR = isKingOfTheRingMatch(match);
    const kotrRound = isKOTR ? getKingOfTheRingRound(match, allMatches, event) : null;

    if (isKOTR && kotrRound) {
      const tournamentLabel = "King/Queen of the Ring";
      if (kotrRound === "first") {
        points.specialPoints += 3;
        points.kotrRound = "first";
        points.breakdown.push(`${tournamentLabel} first round: +3`);
      } else if (kotrRound === "semi") {
        points.specialPoints += 7;
        points.kotrRound = "semi";
        points.breakdown.push(`${tournamentLabel} semi-final: +7`);
      } else if (kotrRound === "final") {
        points.specialPoints += 10;
        points.kotrFinalPoints = 10;
        points.kotrWinnerPoints = isWinner && !isNC ? 20 : 0;
        points.breakdown.push(`${tournamentLabel} finalist: +10`);
        if (isWinner && !isNC) {
          points.specialPoints += 20;
          points.breakdown.push(`${tournamentLabel} winner: +20`);
        }
      }
      return points;
    }

    if (isMain) {
      if (isWinner) {
        const winPts = isDQ ? 8 : 16;
        points.matchPoints += winPts;
        points.breakdown.push(isDQ ? "Winning Night of Champions main event (DQ): +8" : "Winning Night of Champions main event: +16");
      }
      points.mainEventPoints += 12;
      points.breakdown.push("Main eventing Night of Champions: +12");
    } else {
      if (isWinner && !isNC) {
        const winPts = isDQ ? 5 : 10;
        points.matchPoints += winPts;
        points.breakdown.push(isDQ ? "Winning Night of Champions match (DQ): +5" : "Winning Night of Champions match: +10");
      }
      points.matchPoints += 5;
      points.breakdown.push("On Night of Champions card: +5");
    }
    return points;
  }

  if (eventType === EVENT_TYPES.MONEY_IN_THE_BANK) {
    const matchType = getMatchType(match).toLowerCase();
    const isMITBLadder = isMoneyInTheBankLadderMatch(match);
    const isMITBMatch =
      isMITBLadder ||
      matchType.includes("money in the bank") ||
      match.specialWinnerType?.toLowerCase().includes("money in the bank");

    if (isMITBMatch) {
      const isQualifier = match.stipulation?.toLowerCase().includes("qualifier");
      if (isMITBLadder || isQualifier) {
        points.specialPoints += 15;
        points.breakdown.push("MITB ladder match participant: +15");
      }
      if (isWinner) {
        points.specialPoints += 30;
        points.breakdown.push("Money in the Bank winner: +30");
      }
    }

    if (isMain) {
      if (isWinner && !isMITBMatch) {
        const winPts = isDQ ? 8 : 16;
        points.matchPoints += winPts;
        points.breakdown.push(isDQ ? "Winning MITB main event (DQ): +8" : "Winning MITB main event: +16");
      }
      if (!isMITBMatch) {
        points.mainEventPoints += 12;
        points.breakdown.push("Main eventing MITB: +12");
      }
    } else {
      if (isWinner && !isNC && !isMITBMatch) {
        const winPts = isDQ ? 5 : 10;
        points.matchPoints += winPts;
        points.breakdown.push(isDQ ? "Winning MITB match (DQ): +5" : "Winning MITB match: +10");
      }
      if (!isMITBMatch) {
        points.matchPoints += 5;
        points.breakdown.push("On MITB card: +5");
      }
    }
    return points;
  }

  if (
    [
      EVENT_TYPES.SATURDAY_NIGHTS_MAIN_EVENT,
      EVENT_TYPES.BACKLASH,
      EVENT_TYPES.EVOLUTION,
      EVENT_TYPES.CLASH_IN_PARIS,
      EVENT_TYPES.WRESTLEPALOOZA,
      EVENT_TYPES.AAA,
    ].includes(eventType)
  ) {
    if (isMain) {
      if (isWinner) {
        const winPts = isDQ ? 6 : 12;
        points.matchPoints += winPts;
        points.breakdown.push(isDQ ? "Winning minor PLE main event (DQ): +6" : "Winning minor PLE main event: +12");
      }
      points.mainEventPoints += 9;
      points.breakdown.push("Main eventing minor PLE: +9");
    } else {
      if (isWinner && !isNC) {
        const winPts = isDQ ? 3 : 6;
        points.matchPoints += winPts;
        points.breakdown.push(isDQ ? "Winning minor PLE match (DQ): +3" : "Winning minor PLE match: +6");
      }
      points.matchPoints += 3;
      points.breakdown.push("On minor PLE card: +3");
    }
    return points;
  }

  logger.warn(`Unknown event type: ${eventType} for event ${event.name}`);
  return points;
}
