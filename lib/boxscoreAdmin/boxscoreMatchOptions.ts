/** PWBS `src/options.js` — match editor dropdowns. */

/** Keep in sync with PWBS `src/options.js` MATCH_TYPE_OPTIONS. */
export const MATCH_TYPE_OPTIONS = [
  "Singles Match",
  "Tag Team",
  "Handicap Match (singles)",
  "Handicap Match (Tag)",
  "3-way Tag Team",
  "4-way Tag Team",
  "5-team Tag Team",
  "6-team Tag Team",
  "6-person Tag Team",
  "8-person Tag Team",
  "10-person Tag Team",
  "12-person Tag Team",
  "Battle Royal",
  "Royal Rumble",
  "Elimination Chamber",
  "Triple Threat match",
  "Fatal Four-way match",
  "5-way Match",
  "6-way Match",
  "7-way Match",
  "8-way Match",
  "9-way Match",
  "10-way Match",
  "Men's Money in the Bank Ladder Match",
  "Women's Money in the Bank Ladder Match",
  "Gauntlet Match",
  "Tag Team Gauntlet Match",
  "2 out of 3 Falls",
  "5-on-5 War Games Match",
  "Survivor Series-style 10-man Tag Team Elimination match",
  "Cash In Match",
] as const;

/** Stored 5-vs-5 tags used this label before the menu rename. */
export const LEGACY_TEN_PERSON_TAG_MATCH_TYPE = "10-man Tag Team";
export const TEN_PERSON_TAG_MATCH_TYPE = "10-person Tag Team";

export function normalizeMatchTypeLabel(matchType?: string | null): string {
  const value = String(matchType ?? "").trim();
  if (value === LEGACY_TEN_PERSON_TAG_MATCH_TYPE) return TEN_PERSON_TAG_MATCH_TYPE;
  return value;
}

export const STIPULATION_OPTIONS = [
  "None",
  "Bakersfield Brawl",
  "Bloodline Rules",
  "Cage Match",
  "Hell in a Cell",
  "King of the Ring finalist",
  "King of the Ring Final",
  "King of the Ring qualifier",
  "King of the Ring Semi-Final",
  "Last Man Standing",
  "Last Woman Standing",
  "Ladder Match",
  "Men's Crown Jewel Championship",
  "Men's Elimination Chamber qualifier",
  "Men's Money in the Bank qualifier",
  "Men's Survivor Series Qualifier",
  "No. 1 Contender Match",
  "Non-Title Match",
  "Queen of the Ring finalist",
  "Queen of the Ring Final",
  "Queen of the Ring qualifier",
  "Queen of the Ring Semi-Final",
  "Street Fight",
  "Tables, Ladders, and Chairs (TLC)",
  "Unsanctioned Match",
  "Women's Crown Jewel Championship",
  "Women's Elimination Chamber qualifier",
  "Women's Money in the Bank qualifier",
  "Women's Survivor Series qualifier",
  "Custom/Other",
] as const;

export const METHOD_OPTIONS = [
  "Pinfall",
  "Submission",
  "DQ",
  "Count out",
  "Double Count Out",
  "No Contest",
  "Draw",
  "Unhook the prize",
  "Escape",
  "Elimination",
  "KO / Last Man Standing",
  "Enclosure win",
  "Points / Decision",
  "Forfeit",
  "Referee Decision",
] as const;

/** Keep in sync with PWBS `src/options.js` TITLE_OPTIONS. */
export const TITLE_OPTIONS = [
  "None",
  "Undisputed WWE Championship",
  "World Heavyweight Championship",
  "NXT Championship",
  "Men's IC Championship",
  "NXT North American Championship",
  "Men's U.S. Championship",
  "Raw Tag Team Championship",
  "SmackDown Tag Team Championship",
  "Men's Speed Championship",
  "WWE Women's Championship",
  "NXT Women's Championship",
  "Women's World Championship",
  "Women's IC Championship",
  "NXT Women's North American Championship",
  "Women's U.S. Championship",
  "Women's Tag Team Championship",
  "Women's Speed Championship",
  "NXT Tag Team Championship",
  "NXT Speed Championship",
  "NXT Women's Speed Championship",
] as const;

/** PWBS `App.jsx` PROMO_OUTCOME_OPTIONS */
export const PROMO_OUTCOME_OPTIONS = [
  "None",
  "Title Vacated",
  "Match Announced",
  "Wrestler Going Inactive",
  "Championship Challenge",
  "Return Announced",
  "Main Roster Call Up",
  "Feud Started",
  "Feud Ended",
  "Alliance Formed",
  "Alliance Broken",
  "Retirement Announcement",
  "Contract Signing",
  "Other",
] as const;

export const SPECIAL_WINNER_OPTIONS = [
  "None",
  "Battle Royal Winner",
  "Women's Money in the Bank winner",
  "Men's Money in the Bank winner",
  "Men's Royal Rumble winner",
  "Women's Royal Rumble winner",
  "Men's Elimination Chamber winner",
  "Women's Elimination Chamber winner",
  "King of the Ring winner",
  "Queen of the Ring winner",
  "Men's Ultimate Survivor",
  "Women's Ultimate Survivor",
  "Men's War Games winner",
  "Women's War Games winner",
] as const;

export const TITLE_OUTCOME_OPTIONS = [
  "None",
  "Champion Retains",
  "New Champion",
  "Vacant",
  "No. 1 Contender",
] as const;
