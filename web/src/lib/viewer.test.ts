import { test } from 'node:test';
import assert from 'node:assert/strict';
import { game } from '../../../src/ranking/testdata.ts';
import { parseJstTitle } from '../../../src/ranking/index.ts';
import {
  currentTabId,
  defaultMode,
  gameGroups,
  includesThisMonth,
  matchesName,
  nextSort,
  notYetModes,
  notYetPeople,
  parseRankingJson,
  paifuUrl,
  playerRows,
  queryFromState,
  rankingRows,
  stateFromQuery,
  toPeriod,
  viewTabs,
  yearsOf,
  type ViewState,
} from './viewer.ts';

const games = [
  game('2025/6/1 21:00:00', [['うさぎ', 40000, 1], ['かめ', 30000, 2], ['きつね', 20000, 3], ['たぬき', 10000, 4]]),
  // 11月2日 0:30 は 11月1日（6時区切り）
  game('2026/11/2 0:30:00', [['うさぎ', 10000, 1], ['かめ', 20000, 2], ['きつね', 30000, 3], ['ＴＡＮＵＫＩ', 40000, 4]]),
  game('2026/10/10 22:00:00', [['うさぎ', 35000, 1], ['かめ', 35000, 2], ['きつね', 35000, 3]]),
];
const now = parseJstTitle('2026/11/25 12:00:00');
const base: ViewState = { mode: '4p', period: { kind: 'year', year: 2026 }, q: '', tab: 'ranking', sort: 'rank', desc: false };

test('ランキングの JSON の確認', () => {
  const ok = parseRankingJson({ version: 1, name: 'テスト', generatedAt: '2026-11-25T00:00:00Z', games: [] });
  assert.equal(ok.name, 'テスト');
  // 古い JSON には今月の参加の設定が無い → 出さない
  assert.equal(ok.showThisMonth, false);
  assert.equal(parseRankingJson({ version: 1, name: 'x', showThisMonth: true, games: [] }).showThisMonth, true);
  assert.throws(() => parseRankingJson({ version: 2, name: 'x', games: [] }));
  assert.throws(() => parseRankingJson(null));
});

test('年の一覧は対局のある年だけ、新しい順', () => {
  assert.deepEqual(yearsOf(games), [2026, 2025]);
  assert.deepEqual(yearsOf(games, '3p'), [2026]);
  assert.deepEqual(yearsOf([]), []);
});

test('四麻が無ければ三麻を既定にする', () => {
  assert.equal(defaultMode(games), '4p');
  assert.equal(defaultMode([games[2]]), '3p');
  assert.equal(defaultMode([]), '4p');
});

test('クエリと状態の行き来', () => {
  const def = stateFromQuery(new URLSearchParams('id=abc'), games, true);
  assert.deepEqual(def, base);
  assert.equal(queryFromState('abc', def), 'id=abc&mode=4p&year=2026');

  const s: ViewState = { mode: '3p', period: { kind: 'range', from: '2026-01-01', to: '' }, q: 'う', tab: 'notyet', sort: 'games', desc: true };
  const q = queryFromState('abc', s);
  assert.deepEqual(stateFromQuery(new URLSearchParams(q), games, true), s);

  assert.deepEqual(stateFromQuery(new URLSearchParams('year=all'), games, true).period, { kind: 'all' });
  // 今月の参加を出さないランキングでは、今月まだの人一覧と今月の列での並べ替えは既定に戻る
  const off = stateFromQuery(new URLSearchParams('tab=notyet&sort=thisMonth'), games, false);
  assert.equal(off.tab, 'ranking');
  assert.equal(off.sort, 'rank');
  // おかしい値は既定に
  const bad = stateFromQuery(new URLSearchParams('mode=5p&year=x&from=2026/1/1&sort=evil&tab=?'), games, true);
  assert.deepEqual(bad, base);
});

test('期間', () => {
  assert.equal(toPeriod({ kind: 'all' }), undefined);
  assert.deepEqual(toPeriod({ kind: 'year', year: 2025 }), { from: '2025-01-01', to: '2025-12-31' });
  assert.deepEqual(toPeriod({ kind: 'range', from: '', to: '2026-03-31' }), { from: undefined, to: '2026-03-31' });
});

test('名前は全角・半角、大文字・小文字、ひらがな・カタカナを区別せずに部分一致', () => {
  assert.equal(matchesName('ねこ', 'ネコ'), true);
  assert.equal(matchesName('ネコ', 'ねこ'), true);
  assert.equal(matchesName('ﾈｺ', 'ねこ'), true);
  assert.equal(matchesName('ＴＡＮＵＫＩ', 'nuk'), true);
  assert.equal(matchesName('うさぎ', ' '), true);
  assert.equal(matchesName('うさぎ', 'かめ'), false);
});

test('ランキングの行: 期間・今月・名前の絞り込み（順位は振り直さない）', () => {
  const rows = rankingRows(games, base, now);
  assert.deepEqual(rows.map((r) => [r.rank, r.name, r.thisMonth]), [
    [1, 'ＴＡＮＵＫＩ', true],
    [2, 'きつね', true],
    [3, 'かめ', true],
    [4, 'うさぎ', true],
  ]);
  const all = rankingRows(games, { ...base, period: { kind: 'all' } }, now);
  // 2025 の「たぬき」は ID 4 で ＴＡＮＵＫＩ と同じ人。名前は新しい対局のもの
  assert.equal(all.length, 4);
  assert.equal(all.find((r) => r.accountId === 4)?.games, 2);
  assert.equal(all.find((r) => r.accountId === 4)?.name, 'ＴＡＮＵＫＩ');
  const filtered = rankingRows(games, { ...base, q: 'かめ' }, now);
  assert.deepEqual(filtered.map((r) => r.rank), [3]);
});

test('並べ替え: 同じ値は順位の順、同じ列をもう一度で逆順', () => {
  const byGames = rankingRows(games, { ...base, sort: 'games', desc: true }, now);
  assert.deepEqual(byGames.map((r) => r.rank), [1, 2, 3, 4]);
  const byName = rankingRows(games, { ...base, sort: 'name', desc: false }, now);
  assert.deepEqual(byName.map((r) => r.name), ['ＴＡＮＵＫＩ', 'うさぎ', 'かめ', 'きつね']);
  assert.deepEqual(nextSort(base, 'totalPt'), { sort: 'totalPt', desc: true });
  assert.deepEqual(nextSort({ sort: 'totalPt', desc: true }, 'totalPt'), { sort: 'totalPt', desc: false });
  assert.deepEqual(nextSort(base, 'name'), { sort: 'name', desc: false });
});

test('今月まだの人一覧: 今年打った人を全員、四麻と三麻をまとめて1人1行', () => {
  // 三麻は今年10月だけ → 3人とも三麻が今月まだ。四麻だけの ＴＡＮＵＫＩ は今月打っていても出し、今年打っていない三麻は「まだ」
  const rows = notYetPeople(games, ['4p', '3p'], now);
  assert.deepEqual(rows.map((r) => [r.name, r.games, r.status]), [
    ['うさぎ', 2, { '4p': 'played', '3p': 'notyet' }],
    ['かめ', 2, { '4p': 'played', '3p': 'notyet' }],
    ['きつね', 2, { '4p': 'played', '3p': 'notyet' }],
    ['ＴＡＮＵＫＩ', 1, { '4p': 'played', '3p': 'notyet' }],
  ]);
  assert.deepEqual(notYetPeople(games, ['3p'], now).map((r) => [r.games, r.status]), Array(3).fill([1, { '4p': 'notyet', '3p': 'notyet' }]));
  // 全員が今月打っていても、全員を出す
  assert.deepEqual(notYetPeople(games, ['4p'], now).map((r) => [r.games, r.status]), Array(4).fill([1, { '4p': 'played', '3p': 'notyet' }]));
});

test('既定の期間は対局のある最新の年。対局が無ければ全期間', () => {
  // 今年（2026）の対局が無いデータ
  const old = [games[0]!];
  assert.deepEqual(stateFromQuery(new URLSearchParams('id=abc'), old, true).period, { kind: 'year', year: 2025 });
  assert.deepEqual(stateFromQuery(new URLSearchParams('id=abc'), [], true).period, { kind: 'all' });
  // 三麻を選んだら、三麻の対局のある年
  assert.deepEqual(stateFromQuery(new URLSearchParams('mode=3p'), games, true).period, { kind: 'year', year: 2026 });
});

test('下のタブ: 今年（四麻・三麻）→ 対局 → 全期間 → 前年以前。対局の無いものは出さない', () => {
  assert.deepEqual(
    viewTabs(games, now).map((t) => t.id),
    ['4p-2026', '3p-2026', '4p-games', '3p-games', '4p-all', '3p-all', '4p-2025'],
  );
  // 今年の対局が無ければ、今年のタブは無い
  assert.deepEqual(viewTabs([games[0]!], now).map((t) => t.id), ['4p-games', '4p-all', '4p-2025']);
  // 片方だけ今年の対局があるとき、もう片方の最新の年は後ろ
  assert.deepEqual(viewTabs([games[0]!, games[2]!], now).map((t) => t.id), ['3p-2026', '4p-games', '3p-games', '4p-all', '3p-all', '4p-2025']);
  // 三麻だけなら、四麻のタブは無い
  assert.deepEqual(viewTabs([games[2]!], now).map((t) => t.id), ['3p-2026', '3p-games', '3p-all']);
  assert.deepEqual(viewTabs([], now), []);
  // タブを押した状態から、同じタブに戻る
  for (const t of viewTabs(games, now)) assert.equal(currentTabId({ ...base, ...t.patch }), t.id);
  assert.equal(currentTabId({ ...base, period: { kind: 'range', from: '2026-01-01', to: '' } }), '');
});

test('今月まだの人一覧を出せるのは、今月の参加を出すランキングで、今年の対局がある四麻・三麻だけ', () => {
  assert.deepEqual(notYetModes(games, now, true), ['4p', '3p']);
  assert.deepEqual(notYetModes([games[0]!, games[2]!], now, true), ['3p']);
  assert.deepEqual(notYetModes([games[0]!], now, true), []);
  assert.deepEqual(notYetModes(games, now, false), []);
});

test('今月の列を出すのは、期間に今月が入るときだけ', () => {
  assert.equal(includesThisMonth({ kind: 'all' }, now), true);
  assert.equal(includesThisMonth({ kind: 'year', year: 2026 }, now), true);
  assert.equal(includesThisMonth({ kind: 'year', year: 2025 }, now), false);
  assert.equal(includesThisMonth({ kind: 'range', from: '2026-04-01', to: '2026-09-30' }, now), false);
  assert.equal(includesThisMonth({ kind: 'range', from: '2026-11-20', to: '' }, now), true);
  assert.equal(includesThisMonth({ kind: 'range', from: '', to: '2026-11-03' }, now), true);
});

test('対局のタブ: 新しい順、名前で絞るとその人の行だけ。スコア・pt の順は1人ずつ', () => {
  const all: ViewState = { ...base, tab: 'games', period: { kind: 'all' } };
  const groups = gameGroups(games, all);
  assert.deepEqual(groups.map((g) => g.players.map((p) => p.name)), [
    ['ＴＡＮＵＫＩ', 'きつね', 'かめ', 'うさぎ'],
    ['うさぎ', 'かめ', 'きつね', 'たぬき'],
  ]);
  // 期間で絞る。三麻は別
  assert.equal(gameGroups(games, { ...all, period: { kind: 'year', year: 2025 } }).length, 1);
  assert.equal(gameGroups(games, { ...all, mode: '3p' }).length, 1);
  // 名前（ひらがな・カタカナ、全角・半角を区別しない）
  assert.deepEqual(gameGroups(games, { ...all, q: 'tanuki' }).map((g) => g.players.map((p) => p.name)), [['ＴＡＮＵＫＩ']]);
  // スコアの高い順。同じ値は新しい対局が先
  const top = playerRows(games, { ...all, sort: 'score', desc: true }).slice(0, 2);
  assert.deepEqual(top.map((r) => [r.player.name, r.player.score]), [['ＴＡＮＵＫＩ', 40000], ['うさぎ', 40000]]);
  assert.equal(playerRows(games, { ...all, sort: 'score', desc: false })[0]!.player.score, 10000);
  assert.match(paifuUrl(games[0]!.uuid), /^https:\/\/game\.mahjongsoul\.com\/\?paipu=/);
});

test('対局のタブの期間: 既定とタブを押したときは全期間。URL に年があればその年', () => {
  assert.deepEqual(stateFromQuery(new URLSearchParams('tab=games'), games, false).period, { kind: 'all' });
  assert.deepEqual(stateFromQuery(new URLSearchParams('tab=games&year=2026'), games, false).period, { kind: 'year', year: 2026 });
  for (const t of viewTabs(games, now).filter((t) => t.patch.tab === 'games')) assert.deepEqual(t.patch.period, { kind: 'all' });
});

test('対局のタブの URL: 並べ方はスコア・pt だけ。ランキングのタブではスコア・pt は順位に戻す', () => {
  const g = stateFromQuery(new URLSearchParams('tab=games&sort=score&desc=1'), games, false);
  assert.equal(g.tab, 'games');
  assert.equal(g.sort, 'score');
  assert.equal(stateFromQuery(new URLSearchParams('tab=games&sort=totalPt'), games, false).sort, 'rank');
  assert.equal(stateFromQuery(new URLSearchParams('sort=pt'), games, false).sort, 'rank');
});
