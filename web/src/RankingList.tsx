// ランキングの一覧と作成。各ランキングに、新しい候補の数と最後の候補の更新を出す。
// 管理人には、申請が来ていれば上に知らせを出す。

import { useEffect, useState } from 'preact/hooks';
import { api, LoginRequired, type Me, type RankingListItem } from './lib/api.ts';
import { ACCOUNT_ALERT_COUNT, formatDateTime } from './lib/format.ts';
import { canGlobal } from './lib/permissions.ts';

const Chevron = () => (
  <svg class="a-chevron" width="16" height="16" viewBox="0 0 20 20" aria-hidden="true">
    <path d="m7.5 4 6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
  </svg>
);

function summaryLine(r: RankingListItem): string {
  if (r.lastRefreshedAt === undefined) return r.accountCount === 0 ? '雀魂アカウントがまだありません' : 'まだ候補を更新していません';
  return `新しい候補 ${r.newCandidates ?? 0}件 ・ 最後に更新 ${formatDateTime(r.lastRefreshedAt)}`;
}

export function RankingList({ me, onLoginRequired }: { me: Me; onLoginRequired: () => void }) {
  const [rankings, setRankings] = useState<RankingListItem[] | null>(null);
  const [pending, setPending] = useState(0);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const fail = (e: unknown) => {
    if (e instanceof LoginRequired) onLoginRequired();
    else setError((e as Error).message);
  };

  useEffect(() => {
    api.listRankings().then((r) => setRankings(r.rankings), fail);
    if (canGlobal(me, 'manageUsers')) {
      api.listUsers().then((r) => setPending(r.users.filter((u) => !u.admin && u.status === 'pending').length), fail);
    }
  }, []);

  const create = async (ev: Event) => {
    ev.preventDefault();
    setBusy(true);
    setError('');
    try {
      const created = await api.createRanking(name);
      location.hash = `#/r/${created.id}/settings`;
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const visible = rankings?.filter((r) => r.state === 'public') ?? [];
  const deleted = rankings?.filter((r) => r.state === 'deleted') ?? [];
  const canCreate = canGlobal(me, 'createRanking');

  return (
    <section class={canCreate ? 'a-with-bar' : ''}>
      {pending > 0 && (
        <a class="a-notice" href="#/users">
          <span>
            主催者の申請が <strong>{pending}件</strong> あります
          </span>
          <Chevron />
        </a>
      )}
      {error && <p class="error">{error}</p>}
      <h2 class="a-label">ランキング</h2>
      {rankings === null && !error && <p>読み込んでいます…</p>}
      {rankings !== null && visible.length === 0 && (
        <p>{me.admin ? 'まだランキングがありません。下の「ランキングを作る」から作ってください。' : '操作できるランキングがありません。管理人に連絡してください。'}</p>
      )}
      {visible.length > 0 && (
        <ul class="a-rows">
          {visible.map((r) => (
            <li key={r.id}>
              <a class="a-row-link" href={`#/r/${r.id}`}>
                <span class="a-grow">
                  <strong>{r.name}</strong>
                  <span class="a-sub">{summaryLine(r)}</span>
                  {r.accountCount !== undefined && r.accountCount >= ACCOUNT_ALERT_COUNT && (
                    <span class="badge" title="雀魂への要求が多くなります。必要なアカウントか確かめてください。">
                      雀魂アカウント {r.accountCount}件
                    </span>
                  )}
                </span>
                <Chevron />
              </a>
            </li>
          ))}
        </ul>
      )}
      {deleted.length > 0 && (
        <details class="a-deleted">
          <summary>削除（非公開）にしたランキング {deleted.length}件</summary>
          <ul class="a-rows">
            {deleted.map((r) => (
              <li key={r.id}>
                <a class="a-row-link" href={`#/r/${r.id}`}>
                  <span class="a-grow">{r.name}</span>
                  <span class="badge">非公開</span>
                  <Chevron />
                </a>
              </li>
            ))}
          </ul>
        </details>
      )}
      {canCreate && (
        <div class="a-bar">
          <div class="a-bar-inner">
            {creating ? (
              <form class="a-bar-row" onSubmit={create}>
                <label class="a-grow">
                  <span class="vh">新しいランキングの名前</span>
                  <input
                    id="newRankingName"
                    name="rankingName"
                    autocomplete="off"
                    value={name}
                    maxLength={100}
                    required
                    placeholder="例: ○○さんの友人戦"
                    onInput={(e) => setName((e.target as HTMLInputElement).value)}
                  />
                </label>
                <button type="button" onClick={() => setCreating(false)}>
                  やめる
                </button>
                <button type="submit" class="primary" disabled={busy || name.trim() === ''}>
                  作成する
                </button>
              </form>
            ) : (
              <button type="button" class="a-wide" onClick={() => setCreating(true)}>
                ＋ ランキングを作る
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
