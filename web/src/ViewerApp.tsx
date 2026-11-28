// 閲覧の画面: /ranking.html?id=<公開 ID>。ログインなしで、ランキングを見て並べ替え・絞り込みする。
// 絞り込みの状態は URL のクエリに持たせ、URL を渡せば同じ表を開ける。
// 構成: 上に固定したヘッダー（名前・更新日時・メニュー）と操作のバー、その下に表。表の見出しの行も固定する。

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { formatDateTime, formatPt, modeLabel } from './lib/format.ts';
import {
  joinNames,
  nextSort,
  notYetRows,
  parseRankingJson,
  queryFromState,
  rankingRows,
  stateFromQuery,
  yearsOf,
  type RankingJson,
  type SortKey,
  type ViewState,
} from './lib/viewer.ts';

type Load = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; data: RankingJson; view: ViewState };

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
        setLoad({ state: 'ready', data, view: stateFromQuery(new URLSearchParams(location.search), data.games, now) });
        document.title = `${data.name} | 友人戦ランキング`;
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

  if (load.state === 'ready') return <Ranking data={load.data} view={load.view} now={now} setView={setView} />;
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

/** 上に固定するヘッダー。高さを --bar-h に入れ、表の見出しの行をその下に固定する */
function Header({ title, updated, children }: { title: string; updated?: string; children?: ComponentChildren }) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty('--bar-h', `${el.offsetHeight}px`));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <header class="v-bar" ref={ref}>
      <div class="v-gut v-title">
        <div class="v-title-text">
          <h1>{title}</h1>
          {updated && <span class="v-updated">{updated}</span>}
        </div>
        <Menu />
      </div>
      {children && <div class="v-gut v-controls">{children}</div>}
    </header>
  );
}

/** サイト名と、ほかのページへのリンク。外側を押すか Esc で閉じる */
function Menu() {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const nav = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    nav.current?.querySelector('a')?.focus();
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
      <button
        type="button"
        class="v-menu-button"
        ref={button}
        aria-label="メニュー"
        aria-expanded={open}
        aria-controls="v-menu"
        onClick={() => setOpen(!open)}
      >
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
          <path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none" />
        </svg>
      </button>
      <nav class="v-menu" id="v-menu" ref={nav} aria-label="メニュー" hidden={!open}>
        <p class="v-menu-site">友人戦ランキング</p>
        <a href="help.html">使い方</a>
        <a href="privacy.html">プライバシーポリシー</a>
      </nav>
    </>
  );
}

function Ranking({ data, view, now, setView }: { data: RankingJson; view: ViewState; now: number; setView: (p: Partial<ViewState>) => void }) {
  const years = useMemo(() => yearsOf(data.games, now), [data, now]);
  const p = view.period;
  const periodValue = p.kind === 'all' ? 'all' : p.kind === 'year' ? String(p.year) : 'range';

  const onPeriod = (v: string) => {
    if (v === 'all') setView({ period: { kind: 'all' } });
    else if (v === 'range') setView({ period: { kind: 'range', from: '', to: '' } });
    else setView({ period: { kind: 'year', year: Number(v) } });
  };

  const notYet = view.tab === 'notyet';
  return (
    <>
      <Header title={data.name} updated={data.generatedAt ? `${formatDateTime(data.generatedAt)} 更新` : undefined}>
        <div class="v-seg" role="group" aria-label="四麻か三麻か">
          {(['4p', '3p'] as const).map((m) => (
            <button type="button" key={m} aria-pressed={view.mode === m} onClick={() => setView({ mode: m })}>
              {modeLabel(m)}
            </button>
          ))}
        </div>
        {notYet ? (
          <span class="v-scope">今年{modeLabel(view.mode)}を打って、今月まだの人</span>
        ) : (
          <>
            <select class="v-ctl" name="period" aria-label="期間" value={periodValue} onChange={(e) => onPeriod(e.currentTarget.value)}>
              {years.map((y) => (
                <option key={y} value={String(y)}>
                  {y}年
                </option>
              ))}
              <option value="all">全期間</option>
              <option value="range">期間を指定…</option>
            </select>
            {p.kind === 'range' && (
              <span class="v-range">
                <input
                  class="v-ctl"
                  type="date"
                  name="from"
                  aria-label="開始日"
                  value={p.from}
                  max={p.to || undefined}
                  onChange={(e) => setView({ period: { ...p, from: e.currentTarget.value } })}
                />
                〜
                <input
                  class="v-ctl"
                  type="date"
                  name="to"
                  aria-label="終了日"
                  value={p.to}
                  min={p.from || undefined}
                  onChange={(e) => setView({ period: { ...p, to: e.currentTarget.value } })}
                />
              </span>
            )}
            <input
              class="v-ctl v-search"
              type="search"
              name="q"
              aria-label="名前で絞り込む"
              autocomplete="off"
              spellcheck={false}
              placeholder="名前で絞り込む…"
              value={view.q}
              onInput={(e) => setView({ q: e.currentTarget.value })}
            />
          </>
        )}
        <button type="button" class="v-chip" aria-pressed={notYet} onClick={() => setView({ tab: notYet ? 'ranking' : 'notyet' })}>
          今月まだの人
        </button>
      </Header>
      <main class="v-main">{notYet ? <NotYet data={data} view={view} now={now} /> : <RankingTable data={data} view={view} now={now} setView={setView} />}</main>
    </>
  );
}

function RankingTable({ data, view, now, setView }: { data: RankingJson; view: ViewState; now: number; setView: (p: Partial<ViewState>) => void }) {
  const rows = useMemo(() => rankingRows(data.games, view, now), [data, view, now]);

  const header = (key: SortKey, label: string, cls = '') => {
    const active = view.sort === key;
    return (
      <th class={cls} aria-sort={active ? (view.desc ? 'descending' : 'ascending') : 'none'}>
        <button type="button" class="v-sort" onClick={() => setView(nextSort(view, key))}>
          {label}
          <span class="v-arrow" aria-hidden="true">
            {active ? (view.desc ? '▼' : '▲') : ''}
          </span>
        </button>
      </th>
    );
  };

  if (rows.length === 0) {
    return <p class="v-empty">{view.q.trim() ? `「${view.q.trim()}」に合う人がいません。` : 'この期間の対局はありません。'}</p>;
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
          {header('thisMonth', '今月', 'center')}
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
            <td class={`center${r.thisMonth ? '' : ' note'}`} title={r.thisMonth ? '今月参加済み' : '今月はまだ'}>
              {r.thisMonth ? '◯' : '−'}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function NotYet({ data, view, now }: { data: RankingJson; view: ViewState; now: number }) {
  const rows = useMemo(() => notYetRows(data.games, view.mode, now), [data, view.mode, now]);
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

  if (rows.length === 0) return <p class="v-empty">今年{modeLabel(view.mode)}を打った人は、みんな今月も打っています。</p>;
  return (
    <>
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
