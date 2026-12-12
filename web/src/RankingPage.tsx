// ランキングの画面: 牌譜取り込み（候補）/ 取り込み済み / 除外した対局 / 操作ログ / 設定。タブは URL（#/r/<ID>/<タブ>）に入れる。
// 上はヘッダーとタブ、下に固定したバー（結果・進み具合と、選んだ対局への操作）。
// 時間のかかる操作（候補の更新・取り込み・作り直し）は処理（ジョブ）になるので、終わるまで進み具合を出す。

import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import {
  api,
  LoginRequired,
  type AccountView,
  type GameListState,
  type GamesAccount,
  type GameState,
  type GamesResponse,
  type HostView,
  type Job,
  type LogEntry,
  type Me,
  type MergedCandidate,
  type Operation,
  type Player,
  type RankingDetail,
  type UserRow,
} from './lib/api.ts';
import { accountLabel, formatDateTime, formatPt, jobSummary, lengthLabel, logSummary, modeLabel, opLabel, publicUrl } from './lib/format.ts';
import { isFinished, waitJob } from './lib/job.ts';
import { canOnRanking } from './lib/permissions.ts';
import { AdminHeader } from './AdminHeader.tsx';

export type Tab = Exclude<GameListState, 'hidden'> | 'logs' | 'settings';
const TABS: [Tab, string][] = [
  ['candidate', '牌譜取り込み'],
  ['imported', '取り込み済み'],
  ['excluded', '除外した対局'],
  ['logs', '操作ログ'],
  ['settings', '設定'],
];

export const parseTab = (s: string | undefined): Tab => (TABS.some(([t]) => t === s) ? (s as Tab) : 'candidate');

/** 一度に取り込める件数（API の上限） */
const IMPORT_LIMIT = 100;

type Status = { kind: 'message' | 'error'; text: string } | null;

interface Shared {
  ranking: RankingDetail;
  me: Me;
  can: (op: Operation) => boolean;
  /** 処理を始めて、終わるまで見る */
  runJob: (start: () => Promise<{ job: Job }>) => Promise<void>;
  jobRunning: boolean;
  /** 変わったら一覧を読み直す */
  version: number;
  /** 一覧などを読み直す */
  changed: () => void;
  setRanking: (r: RankingDetail) => void;
  fail: (e: unknown) => void;
  notify: (message: string) => void;
  /** 下のバーの結果・進み具合 */
  status: ComponentChildren;
}

export function RankingPage({ id, tab, me, onLoginRequired }: { id: string; tab: Tab; me: Me; onLoginRequired: () => void }) {
  const [ranking, setRanking] = useState<RankingDetail | null>(null);
  const [status, setStatus] = useState<Status>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [version, setVersion] = useState(0);
  const [candidates, setCandidates] = useState<GamesResponse | null>(null);
  // 処理を始めてから終わるまで。API が返る前（job がまだ null）の二重押しも防ぐ
  const [starting, setStarting] = useState(false);
  const startingRef = useRef(false);
  const abort = useRef(new AbortController());

  const fail = (e: unknown) => {
    if (e instanceof LoginRequired) onLoginRequired();
    else setStatus({ kind: 'error', text: (e as Error).message });
  };
  const notify = (m: string) => setStatus(m ? { kind: 'message', text: m } : null);

  useEffect(() => {
    api.getRanking(id).then(setRanking, fail);
    const ctrl = abort.current;
    return () => ctrl.abort();
  }, [id]);

  // 候補はタブの件数にも使うので、どのタブでも読む
  useEffect(() => {
    let live = true;
    api.listGames(id, 'candidate').then((r) => live && setCandidates(r), fail);
    return () => {
      live = false;
    };
  }, [id, version]);

  // タブを変えたら、前のタブの結果は消す（進み具合は残す）
  useEffect(() => setStatus(null), [tab]);

  if (!ranking) {
    return (
      <>
        <AdminHeader title="ランキング" back="#/" me={me} />
        <main class="a-main">{status?.kind === 'error' ? <p class="error">{status.text}</p> : <p>読み込んでいます…</p>}</main>
      </>
    );
  }

  const jobRunning = starting || (job !== null && !isFinished(job));
  const freshCount = candidates?.state === 'candidate' ? candidates.games.filter((g) => g.fresh).length : 0;
  const shared: Shared = {
    ranking,
    me,
    can: (op) => canOnRanking(me, ranking.via, op),
    jobRunning,
    version,
    changed: () => setVersion((v) => v + 1),
    setRanking,
    fail,
    notify,
    status: <StatusArea job={job} status={status} onClose={() => (jobRunning ? setStatus(null) : (setJob(null), setStatus(null)))} />,
    runJob: async (start) => {
      // 同じ描画の間の連打は state では止められないので ref で弾く
      if (startingRef.current) return;
      startingRef.current = true;
      setStarting(true);
      setStatus(null);
      try {
        const { job: started } = await start();
        await waitJob(started, async (jobId) => (await api.job(jobId)).job, setJob, { signal: abort.current.signal });
      } catch (e) {
        fail(e);
      } finally {
        startingRef.current = false;
        setStarting(false);
        setVersion((v) => v + 1);
      }
    },
  };
  const tabs = TABS.filter(([t]) => t !== 'logs' || shared.can('viewLogs'));

  return (
    <>
      <AdminHeader title={ranking.name} back="#/" viewUrl={ranking.state === 'public' ? publicUrl(location.origin, ranking.publicId) : undefined} me={me}>
        <nav class="a-tabs" aria-label="ランキングの管理">
          {tabs.map(([t, label]) => (
            <a key={t} href={`#/r/${ranking.id}/${t}`} aria-current={tab === t ? 'page' : undefined}>
              {label}
              {t === 'candidate' && freshCount > 0 && (
                <span class="a-count" aria-label={`新しい候補 ${freshCount}件`}>
                  {freshCount}
                </span>
              )}
            </a>
          ))}
        </nav>
      </AdminHeader>
      <main class="a-main a-with-bar">
        {ranking.state === 'deleted' && <p class="warning">このランキングは削除（非公開）されています。閲覧者からは見られません。</p>}
        {tab === 'candidate' && <CandidatesTab {...shared} data={candidates} />}
        {(tab === 'imported' || tab === 'excluded') && <StatesTab key={tab} state={tab} {...shared} />}
        {tab === 'logs' && <LogsTab {...shared} />}
        {tab === 'settings' && <SettingsTab {...shared} />}
      </main>
    </>
  );
}

const JOB_KIND_LABELS: Record<string, string> = { refresh: '候補の更新', import: '取り込み', rebuild: '作り直し' };

/** 下のバーの、結果と処理の進み具合。読み上げにも伝わるよう、枠はいつも置いておく */
function StatusArea({ job, status, onClose }: { job: Job | null; status: Status; onClose: () => void }) {
  const finished = job !== null && isFinished(job);
  const { lines, warnings } = finished ? jobSummary(job) : { lines: [], warnings: [] };
  const close = (
    <button type="button" class="a-close" aria-label="閉じる" onClick={onClose}>
      <svg width="14" height="14" viewBox="0 0 20 20" aria-hidden="true">
        <path d="M5 5l10 10M15 5 5 15" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
      </svg>
    </button>
  );
  return (
    <div class="a-status" role="status" aria-live="polite">
      {job && (
        <div class={`a-toast ${job.status === 'failed' ? 'error' : finished ? 'ok' : 'job'}`}>
          <div class="a-grow">
            <p>
              <strong>{JOB_KIND_LABELS[job.kind] ?? job.kind}</strong>
              {': '}
              {job.status === 'queued' && '始めています…'}
              {job.status === 'running' && `${job.progress ?? '処理しています'}…（数十秒かかることがあります）`}
              {job.status === 'done' && '終わりました'}
              {job.status === 'failed' && '失敗しました'}
            </p>
            {lines.length > 0 && (
              <ul>
                {lines.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            )}
            {warnings.length > 0 && (
              <ul class="a-warnings">
                {warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            )}
          </div>
          {finished && close}
        </div>
      )}
      {status && (
        <div class={`a-toast ${status.kind === 'error' ? 'error' : 'ok'}`}>
          <p class="a-grow">{status.text}</p>
          {close}
        </div>
      )}
    </div>
  );
}

/** 下に固定したバー。結果・進み具合の下に、選んだ対局への操作 */
function Bar({ status, selected, children }: { status: ComponentChildren; selected?: number; children?: ComponentChildren }) {
  return (
    <div class="a-bar">
      <div class="a-bar-inner">
        {status}
        {children && (
          <div class="a-bar-row">
            <span class="a-grow a-sel">{selected ? `${selected}件を選んでいます` : '選んでいません'}</span>
            {children}
          </div>
        )}
      </div>
    </div>
  );
}

/** 一覧の1対局（候補・取り込み済み・除外した対局で共通の形） */
interface Row {
  uuid: string;
  time: string;
  kind: string;
  fresh?: boolean;
  /** 複数の雀魂アカウントのどれから出てきたか */
  sources?: string;
  players: { rank: number; name: string; pt?: number }[];
  note?: string;
}

/** 選べる対局の一覧。スマホでは2段、広い幅では1行 */
function GameRows({
  rows,
  selectable,
  selected,
  setSelected,
  withPt,
}: {
  rows: Row[];
  selectable: boolean;
  selected: Set<string>;
  setSelected: (s: Set<string>) => void;
  withPt: boolean;
}) {
  const all = rows.length > 0 && rows.every((r) => selected.has(r.uuid));
  const toggleAll = () => setSelected(all ? new Set() : new Set(rows.map((r) => r.uuid)));
  const toggle = (uuid: string) => {
    const next = new Set(selected);
    if (next.has(uuid)) next.delete(uuid);
    else next.add(uuid);
    setSelected(next);
  };
  return (
    <div class={`a-games${selectable ? '' : ' plain'}`}>
      <div class="a-games-head">
        <span>{selectable && <input type="checkbox" aria-label="すべて選ぶ" checked={all} onChange={toggleAll} />}</span>
        <span>終了日時・種類</span>
        <span>参加者（順位{withPt ? '・pt' : ''}）</span>
      </div>
      {selectable && (
        <label class="a-select-all">
          <input type="checkbox" checked={all} onChange={toggleAll} /> すべて選ぶ
        </label>
      )}
      {rows.map((r) => (
        <div key={r.uuid} class={`a-game${selected.has(r.uuid) ? ' selected' : ''}`}>
          <span class="a-check">
            {selectable && <input type="checkbox" aria-label={`${r.time} ${r.kind}を選ぶ`} checked={selected.has(r.uuid)} onChange={() => toggle(r.uuid)} />}
          </span>
          <div class="a-game-meta">
            <span class="a-time">{r.time}</span>
            <span>{r.kind}</span>
            {r.fresh && <span class="a-new">新</span>}
            {r.sources && <span class="a-sources">{r.sources}</span>}
          </div>
          {r.note ? (
            <p class="a-game-note">{r.note}</p>
          ) : (
            <ol class="a-players">
              {r.players.map((p) => (
                <li key={p.rank}>
                  <span class="a-rank">{p.rank}</span> {p.name}
                  {p.pt !== undefined && <span class="a-pt"> {formatPt(p.pt)}</span>}
                </li>
              ))}
            </ol>
          )}
        </div>
      ))}
    </div>
  );
}

const byRank = <T extends { rank: number }>(ps: T[]) => [...ps].sort((a, b) => a.rank - b.rank);

function CandidatesTab(s: Shared & { data: GamesResponse | null }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  // 取り込み対象外の一覧を見ているか。一覧は見るときだけ読む
  const [showHidden, setShowHidden] = useState(false);
  const [hidden, setHidden] = useState<MergedCandidate[] | null>(null);
  const data = s.data?.state === 'candidate' ? s.data : null;
  const games: MergedCandidate[] = (showHidden ? hidden : data?.games) ?? [];
  const accounts: GamesAccount[] = data?.accounts ?? [];

  useEffect(() => setSelected(new Set()), [s.version, showHidden]);
  useEffect(() => {
    if (!showHidden) return;
    let live = true;
    api.listGames(s.ranking.id, 'hidden').then((r) => live && r.state === 'hidden' && setHidden(r.games), s.fail);
    return () => {
      live = false;
    };
  }, [s.ranking.id, s.version, showHidden]);

  const rows: Row[] = games.map((g) => ({
    uuid: g.uuid,
    time: formatDateTime(g.endTime),
    kind: `${modeLabel(g.mode)} ${lengthLabel(g.subTag)}`,
    fresh: !showHidden && g.fresh,
    sources:
      accounts.length > 1
        ? g.sources.map((id) => accountLabel(accounts.find((a) => a.internalId === id) ?? { internalId: id })).join('・')
        : undefined,
    players: byRank(g.players.map((p) => ({ rank: p.rank, name: p.nickname }))),
  }));
  const last = accounts.map((a) => a.lastRefreshedAt).filter((t): t is string => t !== undefined).sort().at(-1);
  const fresh = data?.games.filter((g) => g.fresh).length ?? 0;
  const canImport = s.can('import');
  const canHide = s.can('hide');

  const toggleHidden = () => {
    setHidden(null);
    setShowHidden(!showHidden);
  };

  // 選んだ対局を取り込み対象外にする・候補に戻す
  const act = async () => {
    s.notify('');
    setBusy(true);
    try {
      const { uuids } = await (showHidden ? api.unhide : api.hide)(s.ranking.id, [...selected]);
      s.notify(showHidden ? `${uuids.length}件を候補に戻しました。` : `${uuids.length}件を取り込み対象外にしました。`);
    } catch (e) {
      s.fail(e);
    } finally {
      setBusy(false);
      s.changed();
    }
  };

  return (
    <>
      {data && (
        <div class="a-status-row">
          <div class="a-grow a-sub">
            {showHidden ? (
              <>
                <strong>取り込み対象外の対局</strong>
                <br />
                <button type="button" class="a-inline" disabled={busy} onClick={toggleHidden}>
                  候補の一覧に戻る
                </button>
              </>
            ) : accounts.length === 0 ? (
              <span class="error">
                雀魂アカウントが指定されていません。<a href={`#/r/${s.ranking.id}/settings`}>「設定」</a>で指定してください。
              </span>
            ) : (
              <>
                雀魂アカウント {accounts.length}件（{accounts.map((a) => accountLabel(a)).join('・')}）
                <br />
                {last ? `最後に更新 ${formatDateTime(last)} ・ 新しい候補 ${fresh}件` : 'まだ候補を更新していません'}
                {data.hiddenCount > 0 && (
                  <>
                    <br />
                    <button type="button" class="a-inline" disabled={busy} onClick={toggleHidden}>
                      取り込み対象外 {data.hiddenCount}件を見る
                    </button>
                  </>
                )}
              </>
            )}
          </div>
          {!showHidden && s.can('refresh') && (
            <button type="button" disabled={s.jobRunning || accounts.length === 0} onClick={() => void s.runJob(() => api.refresh(s.ranking.id))}>
              候補を更新
            </button>
          )}
        </div>
      )}
      {(!data || (showHidden && !hidden)) && <p>読み込んでいます…</p>}
      {data && (!showHidden || hidden) && rows.length === 0 && (
        <p class="a-empty">{showHidden ? '取り込み対象外の対局はありません。' : '候補の対局はありません。'}</p>
      )}
      {rows.length > 0 && <GameRows rows={rows} selectable={canImport || canHide} selected={selected} setSelected={setSelected} withPt={false} />}
      <p class="note a-foot">
        新しい順です。「新」は、最後の候補の更新で新しく出てきた対局です。取り込まない対局は、そのまま置いておくか、「取り込み対象外にする」で一覧から隠せます（後から戻せます）。
        <br />
        雀魂は、アカウントごとに最近の友人戦を50件までしか返しません。取りこぼさないよう、こまめに候補を更新してください。
      </p>
      <Bar status={s.status} selected={selected.size}>
        {rows.length > 0 && (canImport || canHide) && (
          <>
            {!showHidden && canImport && selected.size > IMPORT_LIMIT && <span class="a-sub">一度に取り込めるのは{IMPORT_LIMIT}件までです。</span>}
            {canHide && (
              <button type="button" disabled={busy || s.jobRunning || selected.size === 0} onClick={() => void act()}>
                {showHidden ? '候補に戻す' : '取り込み対象外にする'}
              </button>
            )}
            {!showHidden && canImport && (
              <button
                type="button"
                class="primary"
                disabled={busy || s.jobRunning || selected.size === 0 || selected.size > IMPORT_LIMIT}
                onClick={() => void s.runJob(() => api.importGames(s.ranking.id, [...selected]))}
              >
                取り込む
              </button>
            )}
          </>
        )}
      </Bar>
    </>
  );
}

/** 牌譜 uuid の先頭（yymmdd）から対局の日付。結果を持たない対局（候補を除外できたころの項目）に使う */
const dateFromUuid = (uuid: string): string => {
  const m = /^(\d{2})(\d{2})(\d{2})-/.exec(uuid);
  return m ? `20${m[1]}/${m[2]}/${m[3]}` : '';
};

function StatesTab(s: Shared & { state: 'imported' | 'excluded' }) {
  const [data, setData] = useState<GameState[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    api.listGames(s.ranking.id, s.state).then((r) => live && setData(r.games as GameState[]), s.fail);
    setSelected(new Set());
    return () => {
      live = false;
    };
  }, [s.ranking.id, s.state, s.version]);

  const rows: Row[] = (data ?? []).map((g) => ({
    uuid: g.uuid,
    time: g.result ? formatDateTime(g.result.endTime) : dateFromUuid(g.uuid),
    kind: g.result ? modeLabel(g.result.mode) : '',
    players: g.result ? byRank(g.result.players.map((p) => ({ rank: p.rank, name: p.name, pt: p.pt }))) : [],
    note: g.result ? undefined : '取り込む前に除外した対局（戻すと候補に戻ります）',
  }));
  const canAct = s.can('exclude');
  const removing = s.state === 'imported';

  // 1件ずつ続けて送る（API は1件ずつ）
  const act = async () => {
    s.notify('');
    setBusy(true);
    let done = 0;
    try {
      for (const uuid of selected) {
        if (removing) await api.exclude(s.ranking.id, uuid);
        else await api.restore(s.ranking.id, uuid);
        done++;
      }
      s.notify(removing ? `${done}件をランキングから除外しました。「除外した対局」のタブから戻せます。` : `${done}件をランキングに戻しました。`);
    } catch (e) {
      s.fail(e);
    } finally {
      setBusy(false);
      s.changed();
    }
  };

  return (
    <>
      <p class="note a-lead">
        {removing
          ? 'ここにある対局がランキングに入ります。間違えて取り込んだ対局は、選んで「ランキングから除外」を押してください。'
          : 'ランキングから除外した対局です。選んで「ランキングに戻す」を押すと、ランキングに入ります。'}
      </p>
      {!data && <p>読み込んでいます…</p>}
      {data && rows.length === 0 && <p class="a-empty">{removing ? '取り込んだ対局はありません。' : '除外した対局はありません。'}</p>}
      {rows.length > 0 && <GameRows rows={rows} selectable={canAct} selected={selected} setSelected={setSelected} withPt={true} />}
      <Bar status={s.status} selected={selected.size}>
        {canAct && rows.length > 0 && (
          <button type="button" class={removing ? 'danger' : ''} disabled={busy || s.jobRunning || selected.size === 0} onClick={() => void act()}>
            {removing ? 'ランキングから除外' : 'ランキングに戻す'}
          </button>
        )}
      </Bar>
    </>
  );
}

function LogsTab(s: Shared) {
  const [logs, setLogs] = useState<LogEntry[] | null>(null);
  useEffect(() => {
    api.logs(s.ranking.id).then((r) => setLogs(r.logs), s.fail);
  }, [s.ranking.id, s.version]);
  return (
    <>
      {!logs && <p>読み込んでいます…</p>}
      {logs && logs.length === 0 && <p class="a-empty">操作の記録はまだありません。</p>}
      {logs && logs.length > 0 && (
        <>
          <p class="note a-lead">新しい順に100件まで出します。</p>
          <ul class="a-logs">
            {logs.map((l) => (
              <li key={`${l.at}${l.op}${l.target ?? ''}`}>
                <span class="a-sub a-num">{formatDateTime(l.at)}</span>
                <span class="a-sub">
                  {l.sub === s.me.sub ? '自分' : 'ほかの人'}（{l.via === 'admin' ? '管理人' : '主催者'}）
                </span>
                <strong>{opLabel(l.op)}</strong>
                <span>{logSummary(l)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <Bar status={s.status} />
    </>
  );
}

function SettingsTab(s: Shared) {
  const { ranking } = s;
  const [name, setName] = useState(ranking.name);
  const [displayId, setDisplayId] = useState('');
  const [byId, setById] = useState(false);
  const [players, setPlayers] = useState<Player[]>([]);
  const [picked, setPicked] = useState('');
  const [busy, setBusy] = useState(false);
  const specified = new Set(ranking.accounts.map((a) => a.internalId));
  const choices = players.filter((p) => !specified.has(p.internalId));

  // 雀魂アカウントを選ぶための、ランキングの対局の参加者
  useEffect(() => {
    if (!s.can('setAccounts')) return;
    let alive = true;
    api.listPlayers(ranking.id).then(
      (r) => alive && setPlayers(r.players),
      (e) => alive && s.fail(e),
    );
    return () => {
      alive = false;
    };
  }, [ranking.id, s.version]);
  const url = publicUrl(location.origin, ranking.publicId);

  const run = async (fn: () => Promise<RankingDetail>, done: string) => {
    s.notify('');
    setBusy(true);
    try {
      s.setRanking(await fn());
      s.notify(done);
      s.changed();
      return true;
    } catch (e) {
      s.fail(e);
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="a-settings">
      {s.can('rename') && (
        <section>
          <h2>名前</h2>
          <form
            class="a-group"
            onSubmit={(e) => {
              e.preventDefault();
              void run(() => api.renameRanking(ranking.id, name), '名前を変えました。');
            }}
          >
            <div class="a-item">
              <label class="a-grow">
                <span class="vh">ランキングの名前</span>
                <input id="rankingName" name="rankingName" autocomplete="off" value={name} maxLength={100} required onInput={(e) => setName((e.target as HTMLInputElement).value)} />
              </label>
              <button type="submit" disabled={busy || name.trim() === '' || name.trim() === ranking.name}>
                変える
              </button>
            </div>
          </form>
          <p class="a-help">閲覧者にも見える名前です。</p>
        </section>
      )}

      <section>
        <h2>雀魂アカウント</h2>
        <div class="a-group">
          {ranking.accounts.length === 0 && <p class="a-item a-sub">まだ指定していません。</p>}
          {ranking.accounts.map((a: AccountView) => (
            <div class="a-item" key={a.internalId ?? a.pendingId}>
              <div class="a-grow">
                {accountLabel(a)}
                <div class="a-sub">{a.lastRefreshedAt ? `最後に更新 ${formatDateTime(a.lastRefreshedAt)}` : 'まだ候補を更新していません'}</div>
              </div>
              {s.can('setAccounts') && (
                <button
                  type="button"
                  class="a-text red"
                  disabled={busy}
                  onClick={() => {
                    const label = accountLabel(a);
                    if (confirm(`雀魂アカウント「${label}」を外しますか？（取り込み済みの対局はそのまま残ります）`)) {
                      void run(() => api.removeAccount(ranking.id, a), `「${label}」を外しました。`);
                    }
                  }}
                >
                  外す
                </button>
              )}
            </div>
          ))}
          {s.can('setAccounts') && choices.length > 0 && (
            <form
              class="a-item"
              onSubmit={async (e) => {
                e.preventDefault();
                const p = choices.find((c) => c.internalId === picked);
                if (!p) return;
                if (await run(() => api.addAccount(ranking.id, p.internalId), `「${p.name}」を指定しました。「牌譜取り込み」のタブで候補を更新してください。`)) {
                  setPicked('');
                }
              }}
            >
              <label class="a-grow">
                <span class="vh">対局の参加者から選ぶ</span>
                <select id="player" name="player" value={picked} onChange={(e) => setPicked((e.target as HTMLSelectElement).value)}>
                  <option value="">対局の参加者から選ぶ</option>
                  {choices.map((p) => (
                    <option key={p.internalId} value={p.internalId}>
                      {p.name}（{p.games}局）
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" disabled={busy || picked === ''}>
                指定する
              </button>
            </form>
          )}
          {s.can('setAccounts') &&
            (byId ? (
              <form
                class="a-item a-wrap"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const id = displayId.trim();
                  if (await run(() => api.addAccountByDisplayId(ranking.id, id), '指定しました。「牌譜取り込み」のタブで候補を更新してください。')) {
                    setDisplayId('');
                    setById(false);
                  }
                }}
              >
                <label class="a-grow">
                  <span class="vh">雀魂の ID</span>
                  <input
                    id="displayId"
                    name="displayId"
                    value={displayId}
                    inputMode="numeric"
                    autocomplete="off"
                    pattern="[0-9]{1,12}"
                    placeholder="雀魂の ID（例: 12345678）"
                    onInput={(e) => setDisplayId((e.target as HTMLInputElement).value)}
                  />
                </label>
                <button type="submit" disabled={busy || !/^\d{1,12}$/.test(displayId.trim())}>
                  指定する
                </button>
                <p class="a-sub a-full">
                  雀魂のプロフィールや友達追加の画面に出る数字の ID です。次の候補の更新でアカウントを確かめるためだけに使い、確かめたら消します。ほかの管理人・主催者の画面にも出しません。
                </p>
              </form>
            ) : (
              <div class="a-item">
                <button type="button" class="a-text" onClick={() => setById(true)}>
                  雀魂の ID で指定する
                </button>
              </div>
            ))}
        </div>
        <p class="a-help">ここに指定したアカウントの友人戦が、候補として出てきます（ふつうは部屋を立てる人）。複数指定できます。</p>
      </section>

      {s.can('manageHosts') && <HostsSection {...s} />}

      {s.can('publicUrl') && (
        <section>
          <h2>公開 URL</h2>
          {ranking.state === 'deleted' ? (
            <p class="a-help">削除（非公開）にしたランキングは、閲覧者から見られません。</p>
          ) : (
            <>
              <div class="a-group">
                <div class="a-item">
                  <label class="a-grow">
                    <span class="vh">公開 URL</span>
                    <input id="publicUrl" readOnly value={url} onFocus={(e) => (e.target as HTMLInputElement).select()} />
                  </label>
                  <button
                    type="button"
                    class="primary"
                    onClick={() => navigator.clipboard.writeText(url).then(() => s.notify('URL をコピーしました。'), s.fail)}
                  >
                    コピー
                  </button>
                </div>
                <div class="a-item">
                  <a href={url} target="_blank" rel="noopener">
                    開く
                  </a>
                  <button
                    type="button"
                    class="a-text"
                    disabled={busy}
                    onClick={() => {
                      if (confirm('公開 URL を新しくしますか？今までの URL では見られなくなります。')) {
                        void run(() => api.regeneratePublicId(ranking.id), '公開 URL を新しくしました。新しい URL を閲覧者に伝えてください。');
                      }
                    }}
                  >
                    URL を新しくする
                  </button>
                </div>
              </div>
              <p class="a-help">この URL を知っている人は、ログインせずにランキングを見られます。検索には出ません。</p>
            </>
          )}
        </section>
      )}

      {s.can('editSettings') && (
        <section>
          <h2>今月の参加</h2>
          <div class="a-group">
            <label class="a-item">
              <span class="a-grow">今月の参加を出す</span>
              <input
                type="checkbox"
                id="showThisMonth"
                name="showThisMonth"
                checked={ranking.showThisMonth === true}
                disabled={busy}
                onChange={(e) => {
                  const on = e.currentTarget.checked;
                  void run(() => api.setShowThisMonth(ranking.id, on), on ? '今月の参加を出すようにしました。' : '今月の参加を出さないようにしました。');
                }}
              />
            </label>
          </div>
          <p class="a-help">ランキングの表に「今月」の列（今月参加した人は「済」、まだの人は「まだ」）を、右上のメニューに「今月まだの人一覧」（今年参加した人全員の「済」「まだ」の表）を出します。</p>
        </section>
      )}

      {s.can('rebuild') && (
        <section>
          <h2>作り直し</h2>
          <div class="a-group">
            <div class="a-item">
              <span class="a-grow a-sub">保存してある牌譜から、取り込み済みの対局の結果とランキングを作り直します。集計がおかしいときに使います。雀魂には接続しません。</span>
              <button
                type="button"
                disabled={s.jobRunning}
                onClick={() => {
                  if (confirm('ランキングを作り直しますか？')) void s.runJob(() => api.rebuild(ranking.id));
                }}
              >
                作り直す
              </button>
            </div>
          </div>
        </section>
      )}

      {s.can('deleteRanking') && ranking.state !== 'deleted' && (
        <section>
          <h2>削除</h2>
          <div class="a-group">
            <div class="a-item">
              <span class="a-grow a-sub">ランキングを非公開にします。取り込んだデータは消えません（戻すときは開発者に連絡してください）。</span>
              <button
                type="button"
                class="danger"
                disabled={busy}
                onClick={() => {
                  if (confirm(`「${ranking.name}」を削除（非公開に）しますか？`)) {
                    void run(() => api.deleteRanking(ranking.id), '削除（非公開に）しました。');
                  }
                }}
              >
                削除する
              </button>
            </div>
          </div>
        </section>
      )}
      <Bar status={s.status} />
    </div>
  );
}

/** 主催者（Host）の付け外し。管理人だけ。付けられるのは「利用者」で承認した人 */
function HostsSection(s: Shared) {
  const { ranking } = s;
  const [hosts, setHosts] = useState<HostView[] | null>(null);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [picked, setPicked] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all([api.listHosts(ranking.id), api.listUsers()]).then(
      ([h, u]) => {
        if (!alive) return;
        setHosts(h.hosts);
        setUsers(u.users);
      },
      (e) => alive && s.fail(e),
    );
    return () => {
      alive = false;
    };
  }, [ranking.id]);

  const current = new Set(hosts?.map((h) => h.sub));
  const choices = users.filter((u) => !u.admin && u.status === 'approved' && !current.has(u.sub));
  const hostLabel = (h: HostView) => h.name ?? `Discord ID ${h.discordId ?? '不明'}`;

  const run = async (fn: () => Promise<{ hosts: HostView[] }>, done: string) => {
    s.notify('');
    setBusy(true);
    try {
      setHosts((await fn()).hosts);
      s.notify(done);
      return true;
    } catch (e) {
      s.fail(e);
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <h2>主催者</h2>
      <div class="a-group">
        {hosts === null && <p class="a-item a-sub">読み込んでいます…</p>}
        {hosts?.length === 0 && <p class="a-item a-sub">まだいません（管理人だけで操作しています）。</p>}
        {hosts?.map((h) => (
          <div class="a-item" key={h.sub}>
            <span class="a-grow">{hostLabel(h)}</span>
            <button
              type="button"
              class="a-text red"
              disabled={busy}
              onClick={() => {
                if (confirm(`「${hostLabel(h)}」をこのランキングの主催者から外しますか？`)) {
                  void run(() => api.removeHost(ranking.id, h.sub), `「${hostLabel(h)}」を外しました。`);
                }
              }}
            >
              外す
            </button>
          </div>
        ))}
        {choices.length > 0 && (
          <form
            class="a-item"
            onSubmit={async (e) => {
              e.preventDefault();
              const u = choices.find((c) => c.sub === picked);
              if (!u) return;
              if (await run(() => api.addHost(ranking.id, u.sub), `「${u.name ?? ''}」を主催者に付けました。`)) setPicked('');
            }}
          >
            <label class="a-grow">
              <span class="vh">承認済みの利用者</span>
              <select id="host" name="host" value={picked} onChange={(e) => setPicked((e.target as HTMLSelectElement).value)}>
                <option value="">承認済みの人から選ぶ</option>
                {choices.map((u) => (
                  <option key={u.sub} value={u.sub}>
                    {u.name}（Discord ID {u.discordId ?? '不明'}）
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" disabled={busy || picked === ''}>
              付ける
            </button>
          </form>
        )}
      </div>
      <p class="a-help">
        主催者は、このランキングの候補の更新・取り込み・雀魂アカウントの指定などができます（作成・削除・主催者の付け外しはできません）。
        {choices.length === 0 && (
          <>
            {' '}
            付けられる人がいないときは、主催者にしたい人に管理の画面へ Discord でログインして申請してもらい、<a href="#/users">利用者</a>で承認してください。
          </>
        )}
      </p>
    </section>
  );
}
