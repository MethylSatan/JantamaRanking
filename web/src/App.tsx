// 管理の画面。ログイン → ランキングの一覧（#/）→ ランキング（#/r/<ID>/<タブ>）。管理人は利用者（#/users）も。
// 管理人でなく、承認されていない人は申請の画面。ランキングの画面は、ヘッダーとタブを自分で出す。

import { useEffect, useState } from 'preact/hooks';
import { api, LoginRequired, type Me } from './lib/api.ts';
import { handleRedirect, loadTokens, startLogin } from './lib/auth.ts';
import { AdminHeader, isMember } from './AdminHeader.tsx';
import { RankingList } from './RankingList.tsx';
import { RankingPage, parseTab, type Tab } from './RankingPage.tsx';
import { Apply } from './Apply.tsx';
import { UserList } from './UserList.tsx';

type Route = { page: 'list' } | { page: 'users' } | { page: 'ranking'; id: string; tab: Tab };

function parseHash(hash: string): Route {
  if (hash === '#/users') return { page: 'users' };
  const m = /^#\/r\/([0-9a-f-]{36})(?:\/([a-z]+))?$/.exec(hash);
  return m ? { page: 'ranking', id: m[1]!, tab: parseTab(m[2]) } : { page: 'list' };
}

function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseHash(location.hash));
    addEventListener('hashchange', onChange);
    return () => removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

type Session = { state: 'loading' } | { state: 'login'; error?: string } | { state: 'ready'; me: Me } | { state: 'error'; error: string };

export function App() {
  const [session, setSession] = useState<Session>({ state: 'loading' });
  const route = useRoute();

  useEffect(() => {
    (async () => {
      try {
        await handleRedirect();
      } catch (e) {
        setSession({ state: 'login', error: (e as Error).message });
        return;
      }
      if (!loadTokens()) {
        setSession({ state: 'login' });
        return;
      }
      try {
        setSession({ state: 'ready', me: await api.me() });
      } catch (e) {
        if (e instanceof LoginRequired) setSession({ state: 'login' });
        else setSession({ state: 'error', error: (e as Error).message });
      }
    })();
  }, []);

  const onLoginRequired = () => setSession({ state: 'login', error: 'ログインの期限が切れました。もう一度ログインしてください。' });

  const me = session.state === 'ready' ? session.me : undefined;
  if (me && isMember(me) && route.page === 'ranking') {
    return <RankingPage key={route.id} id={route.id} tab={route.tab} me={me} onLoginRequired={onLoginRequired} />;
  }
  const title = route.page === 'users' && me?.admin ? '利用者' : me && !isMember(me) ? '主催者の申請' : '友人戦ランキング 管理';

  return (
    <>
      <AdminHeader title={title} back={route.page === 'users' && me?.admin ? '#/' : undefined} me={me} />
      <main class="a-main">
        {session.state === 'loading' && <p>読み込んでいます…</p>}
        {session.state === 'error' && <p class="error">{session.error}</p>}
        {session.state === 'login' && (
          <section class="login">
            {session.error && <p class="error">{session.error}</p>}
            <p>管理の画面を使うには、Discord でログインしてください。</p>
            <p>
              <button id="login" type="button" class="primary" onClick={() => void startLogin()}>
                Discord でログイン
              </button>
            </p>
            <p class="note">初めての方は、ログインしたあと主催者の申請をしてください。管理人が承認すると使えるようになります。</p>
          </section>
        )}
        {me && !isMember(me) && <Apply me={me} onChanged={(m) => setSession({ state: 'ready', me: m })} onLoginRequired={onLoginRequired} />}
        {me &&
          isMember(me) &&
          (route.page === 'users' && me.admin ? <UserList onLoginRequired={onLoginRequired} /> : <RankingList me={me} onLoginRequired={onLoginRequired} />)}
      </main>
    </>
  );
}
