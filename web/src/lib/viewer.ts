// 閲覧の画面の純粋な処理: ランキングの JSON の確認、絞り込みの状態と URL のクエリ、並べ替え。
// 集計そのものは src/ranking（aggregate など）を使う。

import {
  aggregate,
  businessMonth,
  businessYear,
  inPeriod,
  notPlayedThisMonth,
  playedThisMonth,
  yearPeriod,
  type GameResult,
  type Mode,
  type Period,
  type PlayerResult,
  type RankingRow,
} from '../../../src/ranking/index.ts';

/** site バケットの rankings/<公開 ID>.json（src/api/games.ts の形） */
export interface RankingJson {
  version: 1;
  name: string;
  generatedAt: string;
  /** 「今月」の列と「今月まだの人一覧」のページを出すか（ランキングの設定。古い JSON には無い） */
  showThisMonth: boolean;
  games: GameResult[];
}

export function parseRankingJson(v: unknown): RankingJson {
  const o = v as Partial<RankingJson> | null;
  if (!o || typeof o !== 'object' || o.version !== 1 || typeof o.name !== 'string' || !Array.isArray(o.games)) {
    throw new Error('unexpected ranking json');
  }
  return { version: 1, name: o.name, generatedAt: String(o.generatedAt ?? ''), showThisMonth: o.showThisMonth === true, games: o.games };
}

/** notyet は下のタブではなく、メニューから開く別のページ（今月まだの人一覧） */
export type Tab = 'ranking' | 'notyet' | 'games';
export type PeriodChoice = { kind: 'all' } | { kind: 'year'; year: number } | { kind: 'range'; from: string; to: string };
/** score・pt は対局のタブだけ（1人ずつの行で並べる）。ほかはランキングのタブ */
export type SortKey = 'rank' | 'name' | 'totalPt' | 'avgPt' | 'games' | 'tops' | 'thisMonth' | 'score' | 'pt';

export interface ViewState {
  mode: Mode;
  period: PeriodChoice;
  q: string;
  tab: Tab;
  sort: SortKey;
  desc: boolean;
}

const SORT_KEYS: SortKey[] = ['rank', 'name', 'totalPt', 'avgPt', 'games', 'tops', 'thisMonth', 'score', 'pt'];
export const isGameSort = (k: SortKey): boolean => k === 'score' || k === 'pt';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 対局のある年（新しい順）。mode を渡すと、その四麻か三麻の対局だけで見る */
export function yearsOf(games: GameResult[], mode?: Mode): number[] {
  const set = new Set<number>();
  for (const g of games) if (!mode || g.mode === mode) set.add(Number(businessYear(g.endTime)));
  return [...set].sort((a, b) => b - a);
}

/** 四麻の対局が無く三麻だけあるときは三麻、ほかは四麻 */
export function defaultMode(games: GameResult[]): Mode {
  return games.some((g) => g.mode === '4p') || !games.some((g) => g.mode === '3p') ? '4p' : '3p';
}

/** ランキングのタブの既定の期間: その四麻か三麻で対局のある最新の年（対局が無ければ全期間） */
export function defaultPeriod(games: GameResult[], mode: Mode): PeriodChoice {
  const latest = yearsOf(games, mode)[0];
  return latest === undefined ? { kind: 'all' } : { kind: 'year', year: latest };
}

/**
 * URL のクエリから状態を作る。無い・おかしい値は既定（四麻か三麻は対局から、期間は対局のある最新の年（対局のタブは全期間）、順位の順）。
 * 今月の参加を出さないランキングでは、今月まだの人一覧のページも今月の列での並べ替えも無い
 */
export function stateFromQuery(params: URLSearchParams, games: GameResult[], showThisMonth: boolean): ViewState {
  const m = params.get('mode');
  const mode: Mode = m === '4p' || m === '3p' ? m : defaultMode(games);
  const t = params.get('tab');
  const tab: Tab = t === 'games' ? 'games' : showThisMonth && t === 'notyet' ? 'notyet' : 'ranking';
  const year = params.get('year');
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  let period: PeriodChoice;
  if (year === 'all') period = { kind: 'all' };
  else if (year && /^\d{4}$/.test(year)) period = { kind: 'year', year: Number(year) };
  else if ((from && DATE_RE.test(from)) || (to && DATE_RE.test(to)))
    period = { kind: 'range', from: DATE_RE.test(from) ? from : '', to: DATE_RE.test(to) ? to : '' };
  else if (tab === 'games') period = { kind: 'all' };
  else period = defaultPeriod(games, mode);
  const sort = params.get('sort') as SortKey | null;
  // 対局のタブは score・pt だけ、ランキングのタブはそれ以外（今月の列は出すときだけ）
  const okSort =
    sort !== null && SORT_KEYS.includes(sort) && (tab === 'games' ? isGameSort(sort) : !isGameSort(sort) && (showThisMonth || sort !== 'thisMonth'));
  return {
    mode,
    period,
    q: params.get('q') ?? '',
    tab,
    sort: okSort ? sort : 'rank',
    desc: params.get('desc') === '1',
  };
}

/** 状態を URL のクエリに。公開 ID（id）は残す */
export function queryFromState(id: string, s: ViewState): string {
  const p = new URLSearchParams({ id, mode: s.mode });
  if (s.period.kind === 'all') p.set('year', 'all');
  else if (s.period.kind === 'year') p.set('year', String(s.period.year));
  else {
    if (s.period.from) p.set('from', s.period.from);
    if (s.period.to) p.set('to', s.period.to);
  }
  if (s.q) p.set('q', s.q);
  if (s.tab !== 'ranking') p.set('tab', s.tab);
  if (s.sort !== 'rank') p.set('sort', s.sort);
  if (s.desc) p.set('desc', '1');
  return p.toString();
}

export function toPeriod(c: PeriodChoice): Period | undefined {
  if (c.kind === 'all') return undefined;
  if (c.kind === 'year') return yearPeriod(c.year);
  return { from: c.from || undefined, to: c.to || undefined };
}

export interface ViewRow extends RankingRow {
  thisMonth: boolean;
}

/** 名前を比べる形に（全角・半角、大文字・小文字、ひらがな・カタカナを区別しない） */
const norm = (s: string): string =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

export function matchesName(name: string, q: string): boolean {
  const t = norm(q.trim());
  return t === '' || norm(name).includes(t);
}

/** ランキングのタブの行。順位は期間で集計したときのまま（名前で絞っても振り直さない） */
export function rankingRows(games: GameResult[], s: ViewState, now: number): ViewRow[] {
  const played = playedThisMonth(games, s.mode, now);
  const rows = aggregate(games, s.mode, toPeriod(s.period))
    .filter((r) => matchesName(r.name, s.q))
    .map((r) => ({ ...r, thisMonth: played.has(r.key) }));
  return sortRows(rows, s.sort, s.desc);
}

/** 見出しを初めて押したときの向き。数は大きい順、順位と名前は小さい順 */
export const defaultDesc = (key: SortKey): boolean => key !== 'rank' && key !== 'name';

function cmp(a: ViewRow, b: ViewRow, key: SortKey): number {
  switch (key) {
    case 'rank':
      return a.rank - b.rank;
    case 'name':
      return a.name.localeCompare(b.name, 'ja');
    case 'thisMonth':
      return Number(a.thisMonth) - Number(b.thisMonth);
    case 'score':
    case 'pt':
      // 対局のタブだけの並べ方。ランキングの行には無いので順位の順
      return a.rank - b.rank;
    default:
      return a[key] - b[key];
  }
}

/** 並べ替え。同じ値は順位の順 */
export function sortRows(rows: ViewRow[], key: SortKey, desc: boolean): ViewRow[] {
  return [...rows].sort((a, b) => (desc ? -cmp(a, b, key) : cmp(a, b, key)) || a.rank - b.rank);
}

/** 見出しを押したときの次の並べ方。同じ列ならもう一度で逆順 */
export function nextSort(s: Pick<ViewState, 'sort' | 'desc'>, key: SortKey): Pick<ViewState, 'sort' | 'desc'> {
  return s.sort === key ? { sort: key, desc: !s.desc } : { sort: key, desc: defaultDesc(key) };
}

/** 対局のタブの1対局。players は順位の順で、名前で絞っていればその人の行だけ */
export interface GameGroup {
  game: GameResult;
  players: PlayerResult[];
}

/** 対局のタブ（日時の順）。選んだ四麻か三麻・期間の対局を新しい順に。名前で絞ると、その人のいる対局の、その人の行だけ */
export function gameGroups(games: GameResult[], s: ViewState): GameGroup[] {
  const period = toPeriod(s.period);
  return games
    .filter((g) => g.mode === s.mode && (!period || inPeriod(g.endTime, period)))
    .map((g) => ({ game: g, players: [...g.players].sort((a, b) => a.rank - b.rank).filter((p) => matchesName(p.name, s.q)) }))
    .filter((x) => x.players.length > 0)
    .sort((a, b) => b.game.endTime - a.game.endTime || (a.game.uuid < b.game.uuid ? 1 : -1));
}

/** 対局のタブ（スコアか pt の順）。1人ずつの行。同じ値は新しい対局、順位の順 */
export function playerRows(games: GameResult[], s: ViewState): { game: GameResult; player: PlayerResult }[] {
  const key = s.sort === 'pt' ? 'pt' : 'score';
  return gameGroups(games, s)
    .flatMap((x) => x.players.map((player) => ({ game: x.game, player })))
    .sort((a, b) => (s.desc ? b.player[key] - a.player[key] : a.player[key] - b.player[key]) || b.game.endTime - a.game.endTime || a.player.rank - b.player.rank);
}

/** 雀魂の牌譜を開く URL */
export const paifuUrl = (uuid: string): string => `https://game.mahjongsoul.com/?paipu=${encodeURIComponent(uuid)}`;

/** 今月まだの人一覧の1人分。status は四麻・三麻ごとに、今月まだか打ったか（今年打っていない方は無し） */
export interface NotYetPerson {
  key: string;
  name: string;
  /** 今年の対局数（modes の合計） */
  games: number;
  status: Partial<Record<Mode, 'notyet' | 'played'>>;
}

/** 今月まだの人一覧。今年打った四麻・三麻のどちらかが今月まだの人を、1人1行で、今年の対局の多い順に（期間と名前の絞り込みは効かない） */
export function notYetPeople(games: GameResult[], modes: Mode[], now: number): NotYetPerson[] {
  const year = yearPeriod(Number(businessYear(now)));
  const people = new Map<string, NotYetPerson>();
  for (const m of modes) {
    const notYet = new Set(notPlayedThisMonth(games, m, now).map((r) => r.key));
    for (const r of aggregate(games, m, year)) {
      const p = people.get(r.key) ?? { key: r.key, name: r.name, games: 0, status: {} };
      p.games += r.games;
      p.status[m] = notYet.has(r.key) ? 'notyet' : 'played';
      people.set(r.key, p);
    }
  }
  return [...people.values()]
    .filter((p) => Object.values(p.status).includes('notyet'))
    .sort((a, b) => b.games - a.games || (a.key < b.key ? -1 : 1));
}

/** 今月まだの人一覧を出せる四麻・三麻（今年の対局があるもの）。今月の参加を出さないランキングでは無し */
export function notYetModes(games: GameResult[], now: number, showThisMonth: boolean): Mode[] {
  if (!showThisMonth) return [];
  const thisYear = Number(businessYear(now));
  return MODES.filter((m) => yearsOf(games, m).includes(thisYear));
}

/** 期間に今月（6時区切り）が入るか。入らない期間（過去の年など）では「今月」の列を出さない */
export function includesThisMonth(c: PeriodChoice, now: number): boolean {
  const month = businessMonth(now);
  if (c.kind === 'all') return true;
  if (c.kind === 'year') return String(c.year) === month.slice(0, 4);
  return (!c.from || c.from <= `${month}-31`) && (!c.to || c.to >= `${month}-01`);
}

/** 画面の下のタブ。1回押すだけで、そのランキングに切り替わる（旧スプレッドシートのシートのタブと同じ） */
export interface ViewTab {
  id: string;
  mode: Mode;
  /** 期間（年・全期間）か、対局か */
  label: string;
  patch: Pick<ViewState, 'mode' | 'tab'> & Partial<Pick<ViewState, 'period' | 'sort' | 'desc'>>;
}

const MODES: Mode[] = ['4p', '3p'];

/**
 * タブの一覧。今年 → 対局 → 全期間 → 前年以前（新しい順）。それぞれ四麻・三麻の順で、対局の無いものは出さない。
 * 対局のタブは全期間・日時の順で開く（期間は対局の画面の中で絞り込む）
 */
export function viewTabs(games: GameResult[], now: number): ViewTab[] {
  const thisYear = Number(businessYear(now));
  const modes = MODES.map((mode) => ({ mode, years: yearsOf(games, mode) })).filter((m) => m.years.length > 0);
  const yearTab = (mode: Mode, year: number): ViewTab => ({
    id: `${mode}-${year}`,
    mode,
    label: `${year}`,
    patch: { mode, tab: 'ranking', period: { kind: 'year', year } },
  });
  const yearTabs = (year: number) => modes.filter(({ years }) => years.includes(year)).map(({ mode }) => yearTab(mode, year));
  return [
    ...yearTabs(thisYear),
    ...modes.map(({ mode }): ViewTab => ({
      id: `${mode}-games`,
      mode,
      label: '対局',
      patch: { mode, tab: 'games', period: { kind: 'all' }, sort: 'rank', desc: false },
    })),
    ...modes.map(({ mode }): ViewTab => ({ id: `${mode}-all`, mode, label: '全期間', patch: { mode, tab: 'ranking', period: { kind: 'all' } } })),
    ...yearsOf(games).filter((y) => y !== thisYear).flatMap(yearTabs),
  ];
}

/** 今の状態に当たるタブの id。期間を指定しているときは、どのタブでもない（空文字） */
export function currentTabId(s: ViewState): string {
  if (s.tab === 'games') return `${s.mode}-games`;
  if (s.period.kind === 'all') return `${s.mode}-all`;
  if (s.period.kind === 'year') return `${s.mode}-${s.period.year}`;
  return '';
}
