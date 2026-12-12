// 閲覧の画面: /ranking.html?id=<公開 ID>。ログインなしで、ランキングを見て並べ替え・絞り込みする。
// 絞り込みの状態は URL のクエリに持たせ、URL を渡せば同じ表を開ける。
// 構成: 上に固定した1行のヘッダー（名前・更新日時・名前の絞り込み・メニュー）、表（見出しの行も固定）、
// 下に固定したタブ（四麻 / 三麻 × 年・全期間・対局。旧スプレッドシートのシートのタブと同じく1回で切り替える）。
// 今月まだの人一覧（tab=notyet）は、メニューから開く別のページ。行き来はふつうのリンクなので、ブラウザの戻るが効く。

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ComponentChildren, RefObject } from 'preact';
import { formatDateTime, formatPt, modeLabel } from './lib/format.ts';
import {
  currentTabId,
  gameGroups,
  includesThisMonth,
  isGameSort,
  joinNames,
  nextSort,
  notYetModes,
  notYetRows,
  paifuUrl,
  parseRankingJson,
  periodLabel,
  playerRows,
  queryFromState,
  rankingRows,
  stateFromQuery,
  viewTabs,
  type RankingJson,
  type SortKey,
  type ViewState,
  type ViewTab,
} from './lib/viewer.ts';
import type { Mode } from '../../src/ranking/index.ts';

type Load = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; data: RankingJson; view: ViewState };

const NOT_YET_TITLE = '今月まだの人一覧';
const NOT_FOUND = 'ランキングが見つかりません。非公開になったか、URL が古い可能性があります。主催者に新しい URL を確かめてください。';

export function ViewerApp() {
  const id = new URLSearchParams(location.search).get('id') ?? '';
  const [now] = useState(() => Date.now());
  const [load, setLoad] = useState<Load>({ state: 'loading' });

  useEffect(() => {
    if (!id) {
      setLoad({ state: 'error', message: NOT_FOUND });
      return;
    }
    (async () => {
      try {
        const res = await fetch(`/rankings/${encodeURIComponent(id)}.json`, { cache: 'no-cache' });
        if (res.status === 403 || res.status === 404) return setLoad({ state: 'error', message: NOT_FOUND });
        if (!res.ok) throw new Error(String(res.status));
        const data = parseRankingJson(await res.json());
        const view = stateFromQuery(new URLSearchParams(location.search), data.games, data.showThisMonth);
        setLoad({ state: 'ready', data, view });
        document.title = view.tab === 'notyet' ? `${NOT_YET_TITLE} | ${data.name}` : `${data.name} | 友人戦ランキング`;
      } catch {
        setLoad({ state: 'error', message: '読み込めませんでした。時間をおいて、ページを再読み込みしてください。' });
      }
    })();
  }, [id]);

  const setView = (patch: Partial<ViewState>) =>
    setLoad((l) => {
      if (l.state !== 'ready') return l;
      const view = { ...l.view, ...patch };
      history.replaceState(null, '', `?${queryFromState(id, view)}`);
      return { ...l, view };
    });

  if (load.state === 'ready') {
    const Page = load.view.tab === 'notyet' ? NotYetPage : Ranking;
    return <Page id={id} data={load.data} view={load.view} now={now} setView={setView} />;
  }
  return (
    <>
      <Header title="友人戦ランキング" />
      <main class="v-main">
        {load.state === 'loading' && <p class="v-empty note">読み込んでいます…</p>}
        {load.state === 'error' && <p class="v-empty error">{load.message}</p>}
      </main>
    </>
  );
}

interface PageProps {
  id: string;
  data: RankingJson;
  view: ViewState;
  now: number;
  setView: (p: Partial<ViewState>) => void;
}

/** 要素の高さを CSS の変数に入れる（固定した部分の下・上に、表の見出しや余白を合わせる） */
function useHeightVar(ref: RefObject<HTMLElement | null>, name: string) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty(name, `${el.offsetHeight}px`));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
}

const SearchIcon = () => (
  <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
    <circle cx="8.5" cy="8.5" r="5.5" stroke="currentColor" stroke-width="2" fill="none" />
    <path d="M12.6 12.6 17 17" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
  </svg>
);

/** 上に固定する1行のヘッダー。back は左の戻るリンクの行き先、actions は右のボタン、children は2行目（名前の入力・期間の指定。使うときだけ） */
function Header({
  title,
  updated,
  actions,
  onRange,
  notYetHref,
  back,
  children,
}: {
  title: string;
  updated?: string;
  back?: string;
  notYetHref?: string;
  actions?: ComponentChildren;
  onRange?: () => void;
  children?: ComponentChildren;
}) {
  const ref = useRef<HTMLElement>(null);
  useHeightVar(ref, '--bar-h');
  return (
    <header class="v-bar" ref={ref}>
      <div class="v-gut v-title">
        {back && (
          <a class="v-icon-button v-back" href={back} aria-label="ランキングに戻る" title="ランキングに戻る">
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
              <path d="M12.5 4 6.5 10l6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none" />
            </svg>
          </a>
        )}
        <div class="v-title-text">
          <h1>{title}</h1>
          {updated && <span class="v-updated">{updated}</span>}
        </div>
        {actions}
        <Menu onRange={onRange} notYetHref={notYetHref} />
      </div>
      {children && <div class="v-gut v-row2">{children}</div>}
    </header>
  );
}

/** 期間の指定、今月まだの人一覧、サイト名と、ほかのページへのリンク。外側を押すか Esc で閉じる */
function Menu({ onRange, notYetHref }: { onRange?: () => void; notYetHref?: string }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const nav = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    nav.current?.querySelector<HTMLElement>('a, button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    const onClick = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!nav.current?.contains(t) && !button.current?.contains(t)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('click', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('click', onClick);
    };
  }, [open]);

  return (
    <>
      <button type="button" class="v-icon-button" ref={button} aria-label="メニュー" aria-expanded={open} aria-controls="v-menu" onClick={() => setOpen(!open)}>
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
          <path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none" />
        </svg>
      </button>
      <nav class="v-menu" id="v-menu" ref={nav} aria-label="メニュー" hidden={!open}>
        {onRange && (
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onRange();
            }}
          >
            期間を指定して見る…
          </button>
        )}
        {notYetHref && <a href={notYetHref}>{NOT_YET_TITLE}</a>}
        {(onRange || notYetHref) && <hr />}
        <p class="v-menu-site">友人戦ランキング</p>
        <a href="help.html">使い方</a>
        <a href="privacy.html">プライバシーポリシー</a>
      </nav>
    </>
  );
}

function Ranking({ id, data, view, now, setView }: PageProps) {
  const tabs = useMemo(() => viewTabs(data.games), [data]);
  const modes = useMemo(() => notYetModes(data.games, now, data.showThisMonth), [data, now]);
  // 期間は残す（戻ったときに、見ていた年を開くため）
  const notYetHref =
    modes.length > 0
      ? `?${queryFromState(id, { ...view, tab: 'notyet', mode: modes.includes(view.mode) ? view.mode : modes[0]!, q: '', sort: 'rank', desc: false })}`
      : undefined;
  const [searching, setSearching] = useState(view.q !== '');
  const searchRef = useRef<HTMLInputElement>(null);
  const p = view.period;
  const showSearch = searching || view.q !== '';

  useEffect(() => {
    if (searching) searchRef.current?.focus();
  }, [searching]);

  const toggleSearch = () => {
    if (showSearch) {
      setSearching(false);
      setView({ q: '' });
    } else setSearching(true);
  };
  // 期間の指定をやめたら、最初のタブ（その四麻か三麻の最新の年）に戻る
  const leaveRange = () => {
    const first = tabs.find((t) => t.mode === view.mode) ?? tabs[0];
    setView(first ? first.patch : { period: { kind: 'all' } });
  };

  return (
    <>
      <Header
        title={data.name}
        updated={data.generatedAt ? `${formatDateTime(data.generatedAt)} 更新` : undefined}
        notYetHref={notYetHref}
        onRange={() => setView({ tab: view.tab === 'games' ? 'games' : 'ranking', period: { kind: 'range', from: '', to: '' } })}
        actions={
          <button type="button" class="v-icon-button" aria-label="名前で絞り込む" aria-pressed={showSearch} onClick={toggleSearch}>
            <SearchIcon />
          </button>
        }
      >
        {p.kind === 'range' && (
          <span class="v-range">
            <span class="v-range-mode">{modeLabel(view.mode)}</span>
            <input
              type="date"
              name="from"
              aria-label="開始日"
              value={p.from}
              max={p.to || undefined}
              onChange={(e) => setView({ period: { ...p, from: e.currentTarget.value } })}
            />
            〜
            <input
              type="date"
              name="to"
              aria-label="終了日"
              value={p.to}
              min={p.from || undefined}
              onChange={(e) => setView({ period: { ...p, to: e.currentTarget.value } })}
            />
            <button type="button" class="v-icon-button" aria-label="期間の指定をやめる" title="期間の指定をやめる" onClick={leaveRange}>
              <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true">
                <path d="M5 5l10 10M15 5 5 15" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
              </svg>
            </button>
          </span>
        )}
        {showSearch && (
          <span class="v-search">
            <input
              ref={searchRef}
              type="search"
              name="q"
              aria-label="名前で絞り込む"
              autocomplete="off"
              spellcheck={false}
              placeholder="名前で絞り込む…"
              value={view.q}
              onInput={(e) => setView({ q: e.currentTarget.value })}
            />
            <button type="button" onClick={toggleSearch}>
              閉じる
            </button>
          </span>
        )}
      </Header>
      <main class="v-main">
        {view.tab === 'games' ? (
          <Games data={data} view={view} setView={setView} />
        ) : (
          <RankingTable data={data} view={view} now={now} setView={setView} />
        )}
      </main>
      {tabs.length > 0 && <TabBar tabs={tabs} current={currentTabId(view)} onSelect={(t) => setView(t.patch)} />}
    </>
  );
}

/** 下に固定したタブ。左右の矢印キー・Home・End でも移れる */
function TabBar({ tabs, current, onSelect }: { tabs: ViewTab[]; current: string; onSelect: (t: ViewTab) => void }) {
  const ref = useRef<HTMLElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useHeightVar(ref, '--tabs-h');

  // 選んでいるタブが見えるように横へスクロールする
  useEffect(() => {
    list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [current]);

  const onKey = (e: KeyboardEvent) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const i = Math.max(0, tabs.findIndex((t) => t.id === current));
    const j = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    onSelect(tabs[j]!);
    requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[data-tab="${tabs[j]!.id}"]`)?.focus());
  };

  const focusable = tabs.some((t) => t.id === current) ? current : tabs[0]!.id;
  return (
    <nav class="v-tabs" ref={ref} aria-label="ランキングの切り替え">
      <div class="v-gut">
        <div class="v-tablist" role="tablist" aria-label="ランキング" ref={list} onKeyDown={onKey}>
          {tabs.map((t) => (
            <button
              type="button"
              role="tab"
              key={t.id}
              data-tab={t.id}
              class="v-tab"
              aria-selected={t.id === current}
              tabIndex={t.id === focusable ? 0 : -1}
              onClick={() => onSelect(t)}
            >
              <span class="v-tab-mode">{modeLabel(t.mode)}</span>
              {t.label}
            </button>
          ))}
        </div>
      </div>
    </nav>
  );
}

function RankingTable({ data, view, now, setView }: { data: RankingJson; view: ViewState; now: number; setView: (p: Partial<ViewState>) => void }) {
  // 今月の参加を出さないランキングと、過去の年など期間に今月が入らないときは「今月」の列を出さない（その列で並べていたら順位の順に戻す）
  const showMonth = data.showThisMonth && includesThisMonth(view.period, now);
  // 対局のタブの並べ方（スコア・pt）で来たときも、順位の順に戻す
  const v = (!showMonth && view.sort === 'thisMonth') || isGameSort(view.sort) ? { ...view, sort: 'rank' as const, desc: false } : view;
  const rows = useMemo(() => rankingRows(data.games, v, now), [data, v.mode, v.period, v.q, v.sort, v.desc, now]);

  const header = (key: SortKey, label: string, cls = '') => {
    const active = v.sort === key;
    return (
      <th class={cls} aria-sort={active ? (v.desc ? 'descending' : 'ascending') : 'none'}>
        <button type="button" class="v-sort" onClick={() => setView(nextSort(v, key))}>
          {label}
          <span class="v-arrow" aria-hidden="true">
            {active ? (v.desc ? '▼' : '▲') : ''}
          </span>
        </button>
      </th>
    );
  };

  if (rows.length === 0) {
    return <p class="v-empty">{v.q.trim() ? `「${v.q.trim()}」に合う人がいません。` : 'この期間の対局はありません。'}</p>;
  }
  return (
    <table class="v-table">
      <thead>
        <tr>
          {header('rank', '順位', 'num')}
          {header('name', '名前')}
          {header('totalPt', '累計pt', 'num')}
          {header('avgPt', '平均pt', 'num v-wide')}
          {header('games', '対局', 'num')}
          {header('tops', 'トップ', 'num v-wide')}
          {showMonth && header('thisMonth', '今月', 'center')}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key}>
            <td class="num">{r.rank}</td>
            <td class="name">{r.name}</td>
            <td class="num">{formatPt(r.totalPt)}</td>
            <td class="num v-wide">{formatPt(r.avgPt)}</td>
            <td class="num">{r.games}</td>
            <td class="num v-wide">{r.tops}</td>
            {showMonth && (
              <td class={`center${r.thisMonth ? '' : ' note'}`} title={r.thisMonth ? '今月参加済み' : '今月はまだ'}>
                {r.thisMonth ? '◯' : '−'}
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * 対局のタブ（旧シートの Results に当たる）。1行は1対局の1人分。
 * 日時の順では対局ごとに見出しの行を入れ、日時と牌譜のリンクはそこに1回だけ出す。
 * スコア・pt の順では1人ずつ並べ、日時と牌譜は各行に出す（スマホでは名前の下）
 */
function Games({ data, view, setView }: { data: RankingJson; view: ViewState; setView: (p: Partial<ViewState>) => void }) {
  const byRow = isGameSort(view.sort);
  const groups = useMemo(() => gameGroups(data.games, view), [data, view.mode, view.period, view.q]);
  const rows = useMemo(() => (byRow ? playerRows(data.games, view) : []), [data, view.mode, view.period, view.q, view.sort, view.desc]);
  const q = view.q.trim();
  const scope = (
    <p class="v-scope">
      {periodLabel(view.period)}の{modeLabel(view.mode)}の対局（{groups.length}局）
    </p>
  );
  if (groups.length === 0) {
    return (
      <>
        {scope}
        <p class="v-empty">{q ? `「${q}」に合う人がいません。` : 'この期間の対局はありません。'}</p>
      </>
    );
  }

  const header = (key: SortKey, label: string) => {
    const active = view.sort === key;
    return (
      <th class="num" aria-sort={active ? (view.desc ? 'descending' : 'ascending') : 'none'}>
        <button type="button" class="v-sort" onClick={() => setView(active ? { desc: !view.desc } : { sort: key, desc: true })}>
          {label}
          <span class="v-arrow" aria-hidden="true">
            {active ? (view.desc ? '▼' : '▲') : ''}
          </span>
        </button>
      </th>
    );
  };
  const paifu = (uuid: string) => (
    <a href={paifuUrl(uuid)} target="_blank" rel="noopener">
      牌譜
    </a>
  );
  const cells = (p: { rank: number; name: string; score: number; pt: number }, extra?: ComponentChildren) => (
    <>
      <td class={`num${p.rank === 1 ? ' v-top' : ''}`}>{p.rank}</td>
      <td class="name">
        {p.name}
        {extra}
      </td>
      <td class="num">{p.score.toLocaleString('ja-JP')}</td>
      <td class={`num${p.pt < 0 ? ' v-minus' : ''}`}>{formatPt(p.pt)}</td>
    </>
  );

  return (
    <>
      {scope}
      {byRow && (
        <div class="v-sortbar">
          <span>
            {view.sort === 'pt' ? 'pt' : 'スコア'}の{view.desc ? '高い' : '低い'}順（1人ずつ）
          </span>
          <button type="button" onClick={() => setView({ sort: 'rank', desc: false })}>
            新しい順に戻す
          </button>
        </div>
      )}
      <table class="v-table v-games">
        <thead>
          <tr>
            {byRow && <th class="v-wide">日時</th>}
            <th class="num">順位</th>
            <th>名前</th>
            {header('score', 'スコア')}
            {header('pt', 'pt')}
            {byRow && <th class="v-wide">牌譜</th>}
          </tr>
        </thead>
        {byRow ? (
          <tbody>
            {rows.map(({ game, player }) => (
              <tr key={`${game.uuid}-${player.seat}`}>
                <td class="v-wide v-num">{formatDateTime(game.endTime)}</td>
                {cells(
                  player,
                  <span class="v-narrow v-sub">
                    {formatDateTime(game.endTime)} {paifu(game.uuid)}
                  </span>,
                )}
                <td class="v-wide">{paifu(game.uuid)}</td>
              </tr>
            ))}
          </tbody>
        ) : (
          groups.map(({ game, players }) => (
            <tbody key={game.uuid}>
              <tr class="v-group">
                <td colSpan={4}>
                  <span class="v-time">{formatDateTime(game.endTime)}</span>
                  {paifu(game.uuid)}
                </td>
              </tr>
              {players.map((p) => (
                <tr key={p.seat}>{cells(p)}</tr>
              ))}
            </tbody>
          ))
        )}
      </table>
    </>
  );
}

/** 今月まだの人一覧のページ。四麻と三麻の両方に今年の対局があるときだけ、切り替えを出す */
function NotYetPage({ id, data, view, now, setView }: PageProps) {
  const modes = useMemo(() => notYetModes(data.games, now, data.showThisMonth), [data, now]);
  const mode = modes.includes(view.mode) ? view.mode : modes[0];
  return (
    <>
      <Header
        title={NOT_YET_TITLE}
        updated={data.generatedAt ? `${data.name}・${formatDateTime(data.generatedAt)} 更新` : data.name}
        back={`?${queryFromState(id, { ...view, tab: 'ranking' })}`}
      />
      <main class="v-main v-no-tabs">
        {modes.length > 1 && (
          <div class="v-modes" role="group" aria-label="四麻と三麻の切り替え">
            {modes.map((m) => (
              <button type="button" key={m} aria-pressed={m === mode} onClick={() => setView({ mode: m })}>
                {modeLabel(m)}
              </button>
            ))}
          </div>
        )}
        {mode ? <NotYetList key={mode} data={data} mode={mode} now={now} /> : <p class="v-empty">今年の対局はまだありません。</p>}
      </main>
    </>
  );
}

function NotYetList({ data, mode, now }: { data: RankingJson; mode: Mode; now: number }) {
  const rows = useMemo(() => notYetRows(data.games, mode, now), [data, mode, now]);
  const line = joinNames(rows);
  const lineRef = useRef<HTMLParagraphElement>(null);
  const [copied, setCopied] = useState<'ok' | 'ng' | ''>('');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(line);
      setCopied('ok');
    } catch {
      // コピーできないときは、文を選んだ状態にして手で写してもらう
      const range = document.createRange();
      if (lineRef.current) range.selectNodeContents(lineRef.current);
      getSelection()?.removeAllRanges();
      getSelection()?.addRange(range);
      setCopied('ng');
    }
  };

  const scope = <p class="v-scope">今年{modeLabel(mode)}を打って、今月まだの人（今年の対局の多い順）</p>;
  if (rows.length === 0) {
    return (
      <>
        {scope}
        <p class="v-empty">今年{modeLabel(mode)}を打った人は、みんな今月も打っています。</p>
      </>
    );
  }
  return (
    <>
      {scope}
      <div class="v-copyline">
        <p ref={lineRef}>{line}</p>
        <button type="button" onClick={copy}>
          名前をコピー
        </button>
      </div>
      <p class="v-copied" aria-live="polite">
        {copied === 'ok' && <span class="success">コピーしました</span>}
        {copied === 'ng' && <span class="error">コピーできませんでした。選んだ文をコピーしてください</span>}
      </p>
      <table class="v-table">
        <thead>
          <tr>
            <th class="num">#</th>
            <th>名前</th>
            <th class="num">今年の対局</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <td class="num">{r.rank}</td>
              <td class="name">{r.name}</td>
              <td class="num">{r.games}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
