// Shapes of the game data we extract (see apps/cli/src/extract.ts) and of the slim file the web app loads.

export type StatKey = 'hp' | 'atk' | 'def' | 'spa' | 'spd' | 'spe';
export type Stats = Record<StatKey, number>;
export type TypeKey = string;

export interface Move {
  name: string;
  type: TypeKey;
  /** In the slim file: the power the game fights with (signature powers, overrides, multi-hit averages). */
  power: number;
  /** In the slim file: the game's accuracy, which comes from power (CONFIG.ACC_CURVE). */
  acc: number;
  cat: 'phys' | 'spec' | 'status';
  /**
   * Status effect (STATUS.MOVES): [status, chance %]. Damaging moves: the secondary effect, chance already capped
   * (STATUS.capOf). Status moves: the chance they land, min(accuracy, cap). `tri` picks burn, paralysis or freeze.
   */
  fx?: [string, number];
}

/** One species as the game's POKEDEX stores it (only the fields we use). */
export interface RawSpecies {
  id: number;
  name: string;
  key: string;
  types: TypeKey[];
  stats: Stats;
  captureRate: number;
  legendary: boolean;
  mythical: boolean;
  baby?: boolean;
  learn: [number, string][];
}

export type RegionKey = 'kanto' | 'johto' | 'hoenn' | 'sinnoh' | 'unova' | 'kalos';

export interface Tier {
  key: string;
  label: string;
  color: string;
}

/** A species in the slim data file: what the dashboard needs, nothing more. */
export interface Species {
  id: number;
  name: string;
  nameFr: string;
  types: TypeKey[];
  stats: Stats;
  bst: number;
  legendary: boolean;
  mythical: boolean;
  baby: boolean;
  region: RegionKey;
  /** Index into `tiers`: 0 common, 1 uncommon, 2 rare, 3 legendary, 4 unique, 5 supreme (the legendary Megas, Arceus). */
  tier: number;
  /** Forms only (in `GameData.forms`): the species it is a form of. */
  base?: number;
  /** Forms only: the game's form label (Mega, Primal, Heat Rotom, Unown letter…). */
  form?: string;
  mega?: boolean;
  /** One-off event Pokémon (the game's SPECIALS, such as Pika'Squette). */
  unique?: boolean;
  /** Forms only: same types and stats as its base species, so it's not listed on its own. */
  cosmetic?: boolean;
  /** True when nothing evolves from it. */
  final: boolean;
  /** Damaging moves from the game's runtime learnset (pre-evolution moves included): [level, move], by level, up to Lv100. */
  learn: [number, string][];
  /** Status moves it learns that the game can use in battle (STATUS.MOVES, no power): [level, move]. */
  learnStatus?: [number, string][];
  /** What it evolves into, as the game uses it at runtime. */
  evo?: Evolution[];
  /** Catch rate (0–255), as in the main games. */
  capture?: number;
  /** Forms only: how this form comes about (FORMS entry flags). */
  rule?: FormRule;
  /** Opaque box [x0, y0, x1, y1] of its still art (`art/still/<id>.png`), from the game's SPRITE_BOUNDS. */
  artBox?: [number, number, number, number];
}

/** One evolution step: into `to`, at `level` or with `item`, optionally with `party` in the team, in `weather` or at a `time`. */
export interface Evolution {
  to: number;
  level?: number;
  item?: string;
  party?: number;
  weather?: string[];
  /** Only by day or by night (the game's TIME_EVOLUTIONS). */
  time?: 'day' | 'night';
}

export interface Theme {
  key: string;
  name: string;
  /** The foes' types (there's no stat bonus for your Pokémon of these types since v0.4.82). */
  types: TypeKey[];
  /** Guard pool: the 10 highest-BST fully evolved non-legendary Sinnoh species with a theme type. */
  guards: number[];
  /** Wild pool by the last dex number of the regions you've finished (151, 251, 386, 493, 649, 721). */
  wild: Record<string, number[]>;
}

/** Underground floor rules (CONFIG.UNDERGROUND), see core/underground.ts. */
export interface UndergroundRules {
  lv0: number;
  step: number;
  guardEvery: number;
  guardMult: number;
  /** Foe ranks: from floor `from`, +1 every `every` floors up to `max`; after that +`after` strength per floor. */
  ranks: { from: number; every: number; after: number; max: number };
  startFloors: number[];
  /**
   * Extra wild fights per floor (`EXTRA_FIGHTS`): above `from`, `max`·min(1, (floor − from)/(to − from)) of them, the
   * fractional part being one more fight with that chance.
   */
  extraFights?: { from: number; to: number; max: number };
  /** Loot multiplier by start floor (`START_BONUS`); every run's loot is also ×`lootMult`. */
  startBonus?: Record<string, number>;
  lootMult?: number;
  /** Shop gem prices in shards by tier (common … legendary, then the Supreme gem, ex-Opal). */
  gemPrice?: number[];
  /** Chance that opening a geode upgrades its tier, by tier (a chain). */
  geodeUp?: number[];
  loot?: UndergroundLoot;
}

/** Underground loot tables (`LOOT`): per floor band, money plus `wallRolls` item rolls; guard floors add shards and `guardRolls`. */
export interface UndergroundLoot {
  bands: number[];
  shards: number[];
  guardShards: number[];
  wallRolls: number;
  guardRolls: number;
  /** Weighted roll table, weights by band. Guard rolls only draw `guard` items, by `g` when there is one (v0.6.40). */
  items: { id: string; kind: string; tier?: number; guard?: boolean; w: number[]; g?: number[] }[];
}

/** Battle constants (CONFIG). */
export interface BattleRules {
  levelGap: number;
  /** Mean damage roll the game uses for its own matchup estimate. */
  rollMean: number;
  /** Foes' damage multiplier by fight kind (Underground fights are "trainer"). */
  enemyDamage: Record<string, number>;
  /** Share of trainers with 2 foes or more fought two against two (CONFIG.DOUBLE_CHANCE). */
  doubleChance?: number;
  /** Battle max HP = stat HP × min(hpLevelMax, 1 + hpLevelScale·L/100) × hpBoost. */
  hpLevelMax: number;
  hpLevelScale: number;
  hpBoost: number;
  /**
   * Moves whose power doubles in a given state (CONFIG.POWER_IF): a status on the target (`foe`) or on the user (`self`),
   * or the target at half HP or less (`half`). `fullAtk`: burn doesn't cut it. `cure`: the hit ends that status.
   */
  powerIf?: Record<string, { foe?: string[]; self?: string[]; half?: boolean; fullAtk?: boolean; cure?: boolean }>;
  /**
   * Moves whose power follows HP (CONFIG.POWER_HP): the user's share, the target's, or steps of the user's HP in 48ths
   * (`low`: the first [cap, power] it fits).
   */
  powerHp?: Record<string, { user?: boolean; foe?: boolean; low?: [number, number][] }>;
  /** Mean share the game's team picker counts for the `user` and `foe` ones (CONFIG.POWER_HP_MEAN). */
  powerHpMean?: number;
}

/** Status rules (CONFIG.STATUS_FX, STATUS_RESIST and friends, STATUS module), see core/status.ts. */
export interface StatusRules {
  /** Stat cut while afflicted: status → [stat, multiplier]. */
  stat: Record<string, [StatKey, number]>;
  /** Burn and poison: 1/`dotDiv` of max HP per own action, for `dotTurns` actions. */
  dotTurns: number;
  dotDiv: number;
  /** Boss fights (raid bosses, legend zones: `rageMax` set): burn and poison deal 1/`hurt` of max HP for `dotTurns` actions. */
  boss?: { hurt: number; dotTurns: number };
  /** Paralysis lasts this many own actions. */
  paraTurns: number;
  /** Chance to use a status move instead of attacking, when one can land. */
  moveChance: number;
  fullPara: number;
  thaw: number;
  confSelfHit: number;
  /** Sleep, freeze and paralysis land less each time in one battle: chance × max(floor, step^n). */
  resist: { step: number; floor: number; on: string[] };
  /** Types immune to each status. */
  immune: Record<string, TypeKey[]>;
  critChance: number;
  critMult: number;
  /** Rounds without damage before the fight ends without a KO (CONFIG.STALL_ROUNDS), and the hard cap. */
  stallRounds: number;
  maxRounds: number;
}

export interface BlocBoss {
  id: number;
  moves: string[];
}

export interface GameData {
  version: string;
  build: string;
  extractedAt: string;
  types: Record<TypeKey, { name: string; color: string }>;
  typeChart: Record<TypeKey, Record<TypeKey, number>>;
  tiers: Tier[];
  species: Species[];
  /** Every form the game adds to its dex (Megas, Primals, Rotom and Arceus forms, Unown letters, event Pokémon…), with `base` set. */
  forms?: Species[];
  moves: Record<string, Move>;
  /** English item names by key, from the game's translation file. */
  itemNames: Record<string, string>;
  /** Mega Stone key → the species it mega-evolves (MEGA_GEMS; mega form ids are 70000 + species·10 + n). */
  megaStones?: Record<string, number>;
  /** Legendary Megas' items (Mega form id → item key): Mewtwonite X/Y, orbs, Meteorite… */
  legendMegaStones?: Record<string, string>;
  /** Where Pokémon live, chapter by chapter (AFK Farming hunt list). */
  hunt?: HuntData;
  rules: {
    worldBoss?: WorldBossRules;
    rankStat: number;
    rankMax: number;
    shinyDexMax: number;
    /** Your Arceus' stat bonus: `form` per type form at rank V, or `all` with all 18. */
    arceusStat?: { form: number; all: number };
    shinyDexSteps: number;
    /** Trades (ONLINE_TRADE / WORLD_TRADE): quest Pokémon (trade-locked, out of the shiny dex), never-traded shinies, wish slots. */
    trade?: { quest: number[]; noShiny: number[]; wishMax: number };
    themes: Theme[];
    blocBosses: BlocBoss[];
    /** Type effectiveness is clamped to this range in battle. */
    typeEffMin: number;
    typeEffMax: number;
    underground: UndergroundRules;
    battle: BattleRules;
    status?: StatusRules;
    xp?: XpRules;
    dayCare?: DayCareRules;
    bloc?: BlocRules;
    candy?: CandyRules;
    tower?: TowerRules;
    raid?: RaidRules;
    legend?: LegendRules;
    slots?: SlotRules;
  };
}

/** The Game Corner slot machine's public payout table, see core/slots.ts. */
export interface SlotRules {
  /** Pokédollars a spin at ×1, and the bets the machine offers. */
  price: number;
  mults: number[];
  /** Symbols of the three reels, in order. */
  reels: string[][];
  /** Coins at ×1 for three in a line, and for the first two only. */
  pays: Record<string, number>;
  pairs: Record<string, number>;
  /** Row on each reel, per line. */
  lines: number[][];
}

/**
 * One Day Care support effect. `v` is its value by rank (0 to V, then V with Victini), or one such list per find for
 * `seek`; a plain number when rank doesn't matter. `each` and `add` effects can be used twice; any other only once.
 */
export interface SupportRule {
  mons: number[];
  v: number | number[] | Record<string, number[]>;
  /** Hours it must stay once placed (the others leave any time, but their search starts over). */
  hold?: number;
  each?: number;
  add?: number;
  /** `hatch`: % chance of two eggs, by rank. */
  two?: number[];
  /** `find`: % of each laying berry, and of a Belue (taken from the first berry's share), by rank. */
  odds?: number[][];
  shiny?: number[];
  /** `juice`, `money`: minutes between two; `juice`: how many it stores. */
  every?: number;
  max?: number;
  /** `candy`: the Exp. Candy size, by rank. */
  size?: string[];
  /** `geode`: chance to go up a tier for the first two steps, by rank, then for the next ones. */
  up?: number[];
  top?: number[];
  /** `spare`: how many berry kinds it gives, by rank. */
  gives?: number[];
  /** `away`: hours here to store them all. */
  fill?: number;
  /** By species: what `seek` brings back, the types `typexp` helps. */
  of?: Record<string, string | string[]>;
  /** Needs this badge. */
  badge?: string;
}

/** The Day Care (CONFIG.PENSION). Times are in minutes. */
export interface DayCareRules {
  candyMin: number;
  /** How many times more family candy a shiny boarder gives. */
  shinyMult: number;
  eggMin: number;
  hatchMin: number;
  offlineH: number;
  /** Most places of each kind; you start with one of each. */
  places: { slots: number; eggs: number; support: number };
  points: { xp: number; berry: number; egg: number };
  /** Points that open each place: level 2, 3… */
  levels: [number, 'slots' | 'eggs' | 'support'][];
  /** Laying berries: minutes each one saves. */
  berries: Record<string, number>;
  shinyBerry: string;
  shinyBerryMult: number;
  /** Shiny egg chance, and with a shiny parent. */
  shinyRate: number;
  parentRate: number;
  /** Species that never lay, those of them that lay once you own one (quest Pokémon), and legends that do lay. */
  noEgg: number[];
  questEgg: number[];
  lays: number[];
  supports: Record<string, SupportRule>;
}

/** One wild species on a route: its % of encounters, and the % under a condition when that differs. */
export interface HuntSpawn {
  id: number;
  /** % of encounters with no condition (0: only under a condition). */
  pct: number;
  /** Condition (night, day, a weather key, a season key) → % under it. 0 means it's gone then. */
  when?: Record<string, number>;
  /** Only once this quest is done (`adv.gifts[quest]`), e.g. rotom-fan. */
  quest?: string;
  /** A daily spot: this route is one of `daily` zones the game picks from each day (we never compute which). */
  daily?: number;
  honey?: boolean;
}

export interface HuntRoute {
  name: string;
  /** No time of day or weather indoors. */
  indoor?: boolean;
  /** Friend Safari: only the day's type appears. */
  safari?: boolean;
  /** Its climate (weather key → weight, region rules applied); none: no weather here. */
  sky?: Record<string, number>;
  /** Wild fights per lap. */
  wild?: number;
  spawns: HuntSpawn[];
}

/** A one-off encounter, gift, egg or trade on a chapter's path. */
export interface HuntStatic {
  kind: 'static' | 'gift' | 'egg' | 'trade';
  name: string;
  /** The Pokémon (a gift may offer a choice). */
  ids: number[];
  /** Key in `adv.gifts` once it's been had. */
  once?: string;
  time?: 'day' | 'night';
  /** Weather it needs. */
  skies?: string[];
  /** Chance per visit, when not certain. */
  chance?: number;
  /** Pokémon you must have caught first. */
  caught?: number[];
  need?: string;
}

export interface HuntChapter {
  name: string;
  place?: string;
  region: RegionKey;
  league?: boolean;
  /** The chapter's summed climate: its hourly weather roll is drawn from this, then fitted to each route's own climate. */
  sky?: Record<string, number>;
  /** Fixed weather (or a cycle by hour) that overrides the roll. */
  weather?: string | string[];
  /** Level band of its wild Pokémon. */
  lv?: [number, number];
  /** Wild fights per lap on routes with no spawn table here (fixed species lists). */
  wildOther?: number;
  /** Trainer fights per lap (route trainers, trainer and gym steps). */
  trainers?: number;
  money?: ChapterMoney;
  xp?: ChapterXp;
  routes: HuntRoute[];
  statics: HuntStatic[];
}

/** One Mega raid (the game's MegaChapters): a Mega that takes over a route for an hour now and then. */
export interface MegaRaid {
  /** Its Mega Stone. */
  key: string;
  /** The Mega's form id. */
  mega: number;
  region: RegionKey;
  /** Chapter index, and the route(s) it appears on. */
  chapter: number;
  places: string[];
  /** The weather it brings; none: any weather (Lucarionite, fought against a trainer). */
  when?: string;
  /** Always shiny (only the shiny stone). */
  shiny?: boolean;
  /** Stone drop chance per win, when not the default. */
  gem?: number;
  trainer?: string;
}

export interface HuntData {
  chapters: HuntChapter[];
  weathers: Record<string, { name: string; icon: string }>;
  seasons: { key: string; name: string; icon: string }[];
  /** Friend Safari's type rotation, one a day. */
  safariTypes: TypeKey[];
  /** Weather roll rules (CONFIG.WEATHER): hourly chance, fallbacks per route climate, types that only fall by day. */
  sky: { chance: number; slotMs: number; translate: Record<string, string[]>; daylight: string[] };
  megaRaids: MegaRaid[];
  /** Mega raid odds: an hour's start chance (`event`), stone drop per win (`gem`), shiny Mega per fight (`shiny`). */
  megaChapter: { event: number; gem: number; shiny: number };
  mega?: MegaSources;
  /** Where each evolution item comes from. */
  items?: Record<string, ItemWhere>;
  vivillon?: VivillonZones;
  /** Shiny Raid bosses that appear as one of these forms instead (species → forms). */
  raidForms?: Record<string, number[]>;
  /** Furfrou trim by its liked stat, then its disliked stat (CONFIG.FURFROU_TRIMS). */
  furfrou?: Record<string, Record<string, number>>;
  /** Wild shiny odds (CONFIG.SHINY_RATE, doubled once the region's dex is complete) and catching (CAPTURE_BONUS, CAPTURE_MAX). */
  shiny?: { rate: number; captureBonus: number; captureMax: number; stageOdds: number[] };
  money?: MoneyRules;
  berries?: BerryRules;
}

/** Where berries come from and what they do (CONFIG.BUFF_BERRIES, STORY.ITEM_TABLE, CONFIG.TOWN_EVENT). */
export interface BerryRules {
  /** A route item find: weighted pick among these (`money`, `stone` or an item); berries need `badges` in the region. */
  table: [number, string][];
  badges: Record<string, number>;
  /** Chance a route with an item has its find on a pass. */
  find: number;
  /** Town events: one at most every `everyMs`; `item` of them are items, drawn by `weights`. */
  town: { everyMs: number; item: number; weights: Record<string, number> };
  buffs: Record<string, { family: string; mult: number; only?: string; tier?: string }>;
  /** Minutes per berry, and how many can stack. */
  buffMin: number;
  buffStack: number;
}

/**
 * A chapter lap's battle XP for each team member, before your save's multipliers (active ×1.1, buddy, Pinap):
 * the game's per-KO XP, `low(L) · ⌊0.8·L^2.4 + 10⌋ / 15 · √(baseExp / 60)`, ×1.5 for trainers and ×the League's
 * factor for League trainers, summed over the lap's expected KOs. It doesn't depend on your region or level.
 */
export interface ChapterXp {
  /** From wild Pokémon. */
  wild: number;
  /** From trainers, gym trainers, leaders and League trainers. */
  trainers: number;
  /** Expected KOs a lap (wild and trainers' Pokémon). */
  kos: number;
  /** The leaders' share of `trainers` and `kos`: skipped while you're away (the offline catch-up never fights them). */
  leader?: number;
  leaderKos?: number;
  /** A sample of the lap's foes for battle sims: [species, level, KOs a lap]. Trainers' species are drawn from their area. */
  foes?: [number, number, number][];
}

/** A chapter lap's pay before your save's multipliers (see the extractor's `chapterMoney`). */
export interface ChapterMoney {
  /** Expected ₽ from route trainers, gym trainers and trainer steps (30 × the foe's top level each). */
  trainers: number;
  /** ₽ from the 4 League trainers (League chapters), before ×league / ×leagueWon. */
  league: number;
  /** Gym trainers before the leader (fights). */
  gymTrainers: number;
  /** Leaders: `key` is the game's paidLeaders key (chapter:leader). */
  gyms: { key: string; badge?: string; reward: number }[];
  /** Routes with an item find (a small money roll among them). */
  items: number;
}

/** The game's money multipliers (CONFIG). */
export interface MoneyRules {
  gain: number;
  /** One, two, three+ regions behind your current one. */
  behind: number[];
  /** A leader already paid: share of the reward on replay. */
  replay: number;
  /** League trainers before / after the region's League is won. */
  league: number;
  leagueWon: number;
  /** E4 and Champion rewards ×, and their replay share before the League is won. */
  leagueReward: number;
  leagueReplay: number;
  lansat: number;
  /** Money from a wild fight (0 in the game). */
  wild: number;
}

/** The World Boss (Arceus, weekly): CONFIG.WORLDBOSS and the auto team's rules. */
export interface WorldBossRules {
  /** The shield stands this many days from the edition's start (Friday 18:00 Paris), unless the community breaks it first. */
  shieldDays: number;
  /** Hours to catch it once the shield has fallen. */
  captureH: number;
  /** Attacks a day; a Pokémon attacks once a day. */
  perDay: number;
  team: number;
  /** Run length: runS × (team power / ref)^runExp seconds, within [minS, maxS]. */
  runS: number;
  ref: number;
  runExp: number;
  minS: number;
  maxS: number;
  /** Damage per power point per second, ± spread. */
  dps: number;
  spread: number;
  /** Second shield: damage multiplier for a Pokémon with a type super effective on the current bar's type. */
  typeBonus?: number;
  /** League that opens it. */
  unlock: RegionKey;
  /** Catch chance per Ball. */
  catch: number;
  /** Shiny stat bonus in its power formula (flat). */
  shinyStat: number;
  /** Pairs that can't share a team: [species, [species…]]. */
  apart: [number, number[]][];
  /** Families of which a team holds one (Rotom, Arceus, Deoxys…). */
  singles: number[];
}

export interface FormRule {
  /** Female form: 50% of wild, hatched and evolved ones. */
  female?: boolean;
  /** Hatched from an egg while the Day Care's weather is one of these. */
  weather?: string[];
  /** Arceus: owning this type's plate. */
  plate?: string;
  /** Genesect: its drive item. */
  drive?: string;
  /** Appears wild in this season. */
  season?: string;
  /** Its eggs hatch as this form. */
  egg?: number;
  /** One per family (the game's `single`). */
  single?: boolean;
}

/** Where an item comes from (the game's `UI.itemWhere`). */
export interface ItemWhere {
  /** First one on the path: a find, a route drop (`p` per visit), or a quest. `key` in `adv.gifts` once found. */
  find?: {
    chapter: number;
    place: string;
    p?: number;
    owns?: number[];
    team?: number[];
    day?: boolean;
    badge?: string;
    key?: string;
  };
  /** Shop price; `once`: only once you've found one (`adv.gifts[once]`); `region`: once that region is open. */
  shop?: { price: number; once?: string; region?: RegionKey };
  elite?: { zone: number; tier: number };
  under?: { floor: number };
}

/** Vivillon patterns: per time-zone region, three tiers drawn at `odds`; a new region counts after `days`. */
export interface VivillonZones {
  zones: { key: string; tiers: number[][]; tz: string }[];
  odds: number[];
  days: number;
}

/** A place named in the Mega module: a route name, its region, and the chapters that cross it. */
export interface MegaPlace {
  region?: RegionKey;
  name: string;
  chapters: number[];
}

/** Every way to get a Mega Stone besides the raids (the game's `Mega` module). All need the Kalos League won. */
export interface MegaSources {
  /** A drop with neither variant owned is shiny this often. Owning one variant makes the drop the other. */
  shinyFirst: number;
  /** KO a family member at a place (any place when none), under a condition. One roll per KO. */
  drops: { stones: string[]; fam: number[]; rate: number; when?: string; at?: MegaPlace[] }[];
  /** Have these Pokémon in your team at a place: one roll as a lap enters it, at most once per `spotGap` battles (all battles count). */
  spots: { stone: string; team: number[]; rate: number; when?: string; at: MegaPlace }[];
  spotGap: number;
  /** Raise this species to the top rank (shiny one → shiny stone). */
  rank: { stone: string; species: number }[];
  tower: { stone: string; floor: number; shiny: number };
  /** Hatch this species' egg (shiny egg → shiny stone). */
  egg: { stone: string; species: number };
  /** Eggs hatched while this species boards (a shiny one counts toward the shiny stone). */
  nurse: { stone: string; species: number; births: number };
  /** Supreme geode: this chance of one of these stones. */
  geode: { stones: string[]; rate: number };
  /** Given in the adventure. */
  gifts: { stones: string[]; chapter: number; place: string; starter?: number }[];
  /** The Game Corner's top Mega prize. */
  casino: string[];
  /** The game's one-line hint per stone. */
  hints: Record<string, string>;
}

/** One legend zone (`LegendZones.ZONES` and `ROAM_ZONES`), see core/legend.ts. */
export interface LegendZone {
  /** The zone's key: its boss species, or a form id (48701 Giratina Origin). */
  id: number;
  /** Place name, and the zone's own title when it has one ("Black Kyurem"). */
  name: string;
  title?: string;
  region: RegionKey;
  level: number;
  /** Base fight: boss HP and damage multipliers (`knobs`). */
  hp: number;
  power: number;
  /** Rotating forms (Deoxys, one per Battle Tower week) and their own knobs. */
  forms?: number[];
  formKnobs?: Record<string, { hp?: number; power?: number }>;
  /** Rage move at full gauge; without one the boss uses its best move on the whole team. */
  burst?: string;
  /** Counter move after each hit taken; without one, the median-power STAB move that can touch the target (`Ao`). */
  counter?: string;
  /** Chapter where the zone opens, and what it takes to open it, in words. */
  at?: string;
  unlock?: string;
  /** The same condition as data (the game's LegendZones check), and the zone's dex range and badge it refers to. */
  cond?: UnlockCond;
  dex?: [number, number];
  badge?: string;
  /** Fixed arena weather (null = none). Absent: the live weather, unless the arena is indoors. */
  weather?: string | null;
  /** Damage multipliers by move type here, instead of the weather's own (Mega Legendary raids). */
  weatherDamage?: Record<string, number>;
  bg: string;
  when?: 'day' | 'night';
  moon?: 'full' | 'new';
  /** Roaming legend: no Base fight here, Elite only. */
  roam?: boolean;
  noElite?: boolean;
  /** Per-tier overrides of the Elite knobs. */
  elite?: Record<string, { hp?: number; power?: number }>;
  /**
   * A Legendary Mega Raid boss (`MEGA_ZONES`): Tuesdays (Paris) after the Kalos League. You pick among the week's
   * bosses, each with its own progress; a boss opens if you own `base`. Steps: its capture (an Elite I fight, then 1% per Ball), Elite I–V, then ✦.
   */
  mega?: boolean;
  base?: number;
}

/** From FROM failed Balls on, each one adds STEP to the catch chance. */
export interface PityRule {
  FROM: number;
  STEP: number;
}

/** Arceus Elite's zone and knobs. Tier index: I–V = 0–4, ✦ = 5. `hpx`: [✦ HP, HP, ✦ power, power] multipliers, which the server can change. */
export interface ArceusElite {
  zone: LegendZone;
  hpTier: number[];
  powerTier: number[];
  hpx: number[];
}

/** Legend zone and Elite rules (CONFIG.LEGEND_ZONE, ELITE, BOSS_STATUS and the LegendZones tables). */
export interface LegendRules {
  zones: LegendZone[];
  /** Boss forms that aren't in `species` (Giratina Origin, Kyurem fusions, Therians, Deoxys forms…). */
  forms: Species[];
  /** Per boss: [hp, power] multipliers for Elite I…V (`ELITE_ADJ`). */
  eliteAdj: Record<string, [number, number][]>;
  /** Per boss: [hp, power] multipliers in Elite ✦ (`ELITE_CHROMA`). */
  eliteChroma: Record<string, [number, number]>;
  /** The game's "Recommended Pokémon" per boss (`ELITE_TIPS`). */
  eliteTips: Record<string, number[]>;
  /** `RAGE_TEAM`: each hit fills the gauge by TEAM_SIZE / standing allies, not 1 (v0.6.354). */
  LEGEND_ZONE: { HP: number; POWER: number; COUNTER: number; RAGE: number; BURST: number; AURA: number; RAGE_TEAM?: boolean };
  ELITE: {
    OVER: number;
    TIERS: number[];
    HURT: Record<string, number>;
    RESIST: Record<string, number>;
    BASE: { hp: number; power: number };
    HP: Record<string, number>;
    POWER: Record<string, number>;
    LEGENDS: number;
    REWARDS: Record<string, string>;
    CHROMA_CATCH: number;
    /** The shiny boss's stat bonus (v0.6.40); absent: SHINY_STAT_BONUS. */
    CHROMA_STAT?: number;
  };
  /** Legendary Mega Raid tier rewards (`MEGA_RAID.REWARDS`): gem (Supreme), frame…, and its catch pity. */
  MEGA_RAID?: { REWARDS: Record<string, string>; PITY?: PityRule };
  /** Legend zones' normal catch: better odds after many Balls. */
  LEGEND_PITY?: PityRule;
  /** Arceus Elite: the boss takes three types in turn, in a random order. */
  arceus?: ArceusElite;
  BOSS_STATUS: { HURT: number; DOT_TURNS: number; LOCK_MAX: number; LOCK_CD: number; PARA_BLOCK: number; FADE: Record<string, number[]> };
  TEAM_SIZE: number;
  ENEMY_HP_PER_ALLY: number;
  STATUS_SURE: number;
  STATUS_TEAM: number[];
  STATUS_PARA_COST: number;
  SHINY_STAT_BONUS: number;
  NIGHT_DAMAGE: Record<string, number>;
  /** Pairs that can't share a team: [id, ids it excludes]. */
  TEAM_APART: [number, number[]][];
}

/** XP curve and candies (CONFIG.XP_*, EXP_CANDIES, UNDERGROUND.RANK_XP). */
export interface XpRules {
  levelGrowth: number;
  growthFrom: number;
  scale: number;
  /** XP per level ×rankXp per rank. */
  rankXp: number;
  /** Candy XP ×candyMult (and ×the region's XP factor, like levels, so it cancels out). */
  candyMult: number;
  /** Candy key → base XP. */
  candies: Record<string, number>;
  /** Poké Mart price (₽) per candy key. */
  prices?: Record<string, number>;
  /** The adventure moves one step every actionMs ÷ speedPace[speed] (×1: no entry). */
  actionMs?: number;
  speedPace?: Record<string, number>;
  /** Battle XP multipliers: a team member that fought, the buddy. */
  active?: number;
  buddy?: number;
  /** Level costs (and candies) ×this in each region. Battle XP isn't. */
  regionXp?: Record<string, number>;
}

/** One step of the Pokéblock boss: level, rank, taste blocks (`g`) and rainbow blocks (`rb`) for reaching it, HP share. */
export interface BlocStep {
  lv: number;
  r?: number;
  g?: number;
  rb?: number;
  hp?: number;
}

/** CONFIG.BLOC_BOSS: the timed damage race (`BlocBoss.plan`). Times in seconds. */
export interface BlocRules {
  TEAM: number;
  RIPOSTE_S: number;
  HIT_S: number;
  SPECIAL_S: number;
  SPECIAL_X: number;
  BOSS_S: number;
  SPREAD_X: number;
  LIKE: number;
  BST: number;
  HP_K: number;
  TEAM_K: number;
  BOSS_K: number;
  SPREAD: string[];
  STEPS: BlocStep[];
  MULTI: { TASTE: string; STEPS: BlocStep[] };
  /** One more fight a day per region here whose League you've won (`BlocBoss.perDay`). */
  MORE?: RegionKey[];
}

/** CONFIG.CANDY_RUN: floor level curve, ranks and strength, camps. */
export interface CandyRules {
  TEAM: number;
  SIZE: number;
  CURVE: [number, number][];
  /** One more run a day per region here whose League you've won (`CandyRun.perDay`). Each run pays in full. */
  MORE?: RegionKey[];
  RANK_FROM: number;
  RANK_EVERY: number;
  OVER_AFTER: number;
  CAMP: number;
  STEP: number;
  /** Daily Rare Candy cap; absent: none (v0.6.242). */
  SB_DAY?: number;
  /** Candy stops' pay: candies worth K (K2 past the curve's end) × XP to the next level at the stop's level, ×(1 + OVER_PAY)
   * per STEP floors past the curve's end; XL below SIZES' level, Big from it. */
  K?: number;
  K2?: number;
  OVER_PAY?: number;
  SIZES?: [number, string][];
  /**
   * SB_N Rare Candies at floor SB_AT and every SB_EVERY after up to SB_SLOW, then every SB_SLOW_EVERY from SB_SLOW,
   * up to SB_DAY a day when set (then the stop's candies again).
   */
  SB_N?: number;
  SB_AT?: number;
  SB_EVERY?: number;
  SB_SLOW?: number;
  SB_SLOW_EVERY?: number;
}

/** CONFIG.TOWER: floor levels, bosses, foe ranks, themes and who can climb. */
export interface TowerRules {
  /** A Pokémon more than MARGIN levels below the floor's foes can't fight there. */
  MARGIN: number;
  /** One more than ABOVE levels above them only fights once the others have fainted. */
  ABOVE: number;
  SIZE: number;
  LEVEL_START: number;
  LEVEL_STEP: number;
  LEVEL_MAX: number;
  THEME_FLOORS: number;
  BOSS_EVERY: number;
  BOSS_LEVEL: number;
  /** Bosses pick from the theme's BOSS_TOP species with the highest base-stat totals. */
  BOSS_TOP: number;
  /** CURVE: [floor, rank points] shared over the foes; BOSS: extra points; OVER_PT: strength per point past every rank. */
  RANKS: { CURVE: [number, number][]; BOSS: number; OVER_PT: number };
  /** Shiny foes: one more from each of FLOORS on, each with STAT % more stats. */
  SHINY?: { FLOORS: number[]; STAT: number };
  /** Last National Dex number foes come from (the open regions). */
  MAX_DEX: number;
}

/** CONFIG.RAID: the boss (level, HP and power scaling by base-stat total), team sizes, weather, and boss pools by region. */
export interface RaidRules {
  LEVEL: number;
  MINE: number;
  ALLIES: number;
  BOSS: { HP: number; POWER: number; BST_REF: number; HP_EXP: number; POWER_EXP: number; ADJ: Record<string, number> };
  WEATHER_BOOST: number;
  ENEMY_HP_PER_ALLY: number;
  TEAM_SIZE: number;
  weather: Record<string, string>;
  weatherDamage: Record<string, Record<string, number>>;
  pools: Record<string, number[]>;
}

/** One part of a legend zone's unlock condition (the game's LegendZones kinds), with its words. */
export interface UnlockCond {
  kind: 'all' | 'league' | 'eggs' | 'owns' | 'item' | 'items' | 'type' | 'types' | 'dex' | 'count' | 'tally' | 'stat' | 'door' | 'elite';
  text: string;
  list?: UnlockCond[];
  need?: number;
  field?: string;
  key?: string;
  badge?: string;
  region?: RegionKey;
  ids?: number[];
  item?: string;
  type?: string;
  types?: string[];
  dex?: [number, number];
  zone?: number;
  tier?: number;
}
