// 管理の画面の上のヘッダー。1行（戻る・名前・閲覧のページ・メニュー）で、スクロールしても上に残る。
// サイト名・使い方・プライバシーポリシー・ログアウトはメニューに入れる（フッターは置かない）。

import { useEffect, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { Me } from './lib/api.ts';
import { logout } from './lib/auth.ts';

/** 管理人か、承認された人 */
export const isMember = (me: Me) => me.admin || me.profile?.status === 'approved';

const roleLabel = (me: Me) => (me.admin ? '管理人としてログイン中' : isMember(me) ? '主催者としてログイン中' : 'ログイン中');

export function AdminHeader({
  title,
  back,
  viewUrl,
  me,
  children,
}: {
  title: string;
  /** 戻る先（無ければ戻るボタンを出さない） */
  back?: string;
  /** 閲覧のページ（公開 URL） */
  viewUrl?: string;
  me?: Me;
  /** ヘッダーの下に続けるもの（タブなど） */
  children?: ComponentChildren;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onClick = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    addEventListener('keydown', onKey);
    addEventListener('click', onClick);
    return () => {
      removeEventListener('keydown', onKey);
      removeEventListener('click', onClick);
    };
  }, [open]);

  return (
    <header class="a-head">
      <div class="a-head-row" ref={ref}>
        {back ? (
          <a class="a-icon" href={back} aria-label="ランキングの一覧へ">
            <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
              <path d="M12.5 4 6.5 10l6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </a>
        ) : (
          <span class="a-head-gap" />
        )}
        <h1 class="a-title">{title}</h1>
        {viewUrl && (
          <a class="a-view-link" href={viewUrl} target="_blank" rel="noopener">
            閲覧のページを開く
          </a>
        )}
        <button type="button" class="a-icon" aria-label="メニュー" aria-expanded={open} aria-controls="a-menu" onClick={() => setOpen(!open)}>
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
            <path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
          </svg>
        </button>
        {open && (
          <nav class="a-menu" id="a-menu" aria-label="メニュー">
            <p class="a-menu-site">友人戦ランキング 管理</p>
            {me && <p class="a-menu-who">{roleLabel(me)}</p>}
            {viewUrl && (
              <a href={viewUrl} target="_blank" rel="noopener">
                閲覧のページを開く
              </a>
            )}
            {back && <a href={back}>ランキングの一覧</a>}
            {me?.admin && <a href="#/users">利用者（申請の承認・却下）</a>}
            <a href="help.html">使い方</a>
            <a href="privacy.html">プライバシーポリシー</a>
            {me && (
              <button type="button" onClick={logout}>
                ログアウト
              </button>
            )}
          </nav>
        )}
      </div>
      {children}
    </header>
  );
}
