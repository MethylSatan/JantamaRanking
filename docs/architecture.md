# アーキテクチャ

## 全体像
Web サービスの構成（詳しくは下の「Web サービスの構成」）。図は Mermaid で書き、GitHub で描画される。旧方式の図（`architecture.png`）は消した（git の履歴に残る）。

```mermaid
flowchart LR
  host["Admin・Host<br>管理の画面 admin.html"]
  viewer["Viewer<br>閲覧の画面 ranking.html"]
  discord["Discord"]
  cognito["Cognito<br>Hosted UI"]
  cf["CloudFront + WAF<br>jantama-ranking.methylsatan.com"]
  site[("S3 site<br>画面・ランキングの JSON")]
  lambda["Lambda<br>API とジョブ"]
  ddb[("DynamoDB<br>ランキング・候補・対局の結果・操作ログ")]
  records[("S3 records<br>牌譜の json")]
  ssm[("SSM<br>システム用の雀魂アカウントの認証情報")]
  majsoul["雀魂"]

  host -- "ログイン" --> cognito
  cognito -- "OIDC" --> discord
  host -- "/api/* と JWT" --> cf
  viewer -- "/rankings/*.json" --> cf
  cf -- "/*" --> site
  cf -- "/api/* を OAC で" --> lambda
  lambda -- "友人戦の一覧と牌譜" --> majsoul
  lambda --> ddb
  lambda --> records
  lambda -- "読む" --> ssm
  lambda -- "ランキングの JSON を書く" --> site
```

## 構成要素
| 要素 | 場所 | 役割 |
|---|---|---|
| GetPaifuURLs | `Tampermonkey/GetPaifuURLs.js` | **WebGL 版では動かない（2026-11 時点）。** 雀魂の画面で L キー。`fetchGameRecordList`（type=1: 友人戦、最大30件）を呼び、URLと対戦者名を `PaifuURLs_YYYYMMDD.txt` に保存 |
| downloadlogs | `Tampermonkey/downloadlogs.js` | **WebGL 版では動かない（2026-11 時点）。** S キーで、開いている牌譜を json でダウンロード。Equim-chan 作のフォーク |
| PaifuImporter | `PaifuImporter/` | Node。`getPaifu.js` が `majsoul.js` で雀魂に WebSocket 接続し、URL一覧の各牌譜を `fetchGameRecord` で取得、`parse()` で変換して `output/` に json 保存 |
| token.js | `misc/token.js` | WebSocket メッセージ（hex）からアクセストークンを取り出す補助 |
| 牌譜回収 | `src/collector/` | システム用の雀魂アカウントで、主催者の友人戦一覧（`fetchAccountInfoExtra`）と中身（`fetchGameRecordsDetail`）を取る。Web サービスの Lambda から呼ぶ部品と、手元で試す CLI。下の「牌譜回収」 |
| Web サービス | `infra/`（Terraform）、`src/api/`（Lambda）、`web/`（画面）、`.github/workflows/deploy.yml` | 基盤は `docs/deploy.md`。下の「Web サービスの構成」 |
| 旧方式の牌譜の移行 | `src/migrate/legacy.ts` | 旧方式の牌譜の `ref` で雀魂から head を取り直し、本番のランキングに入れる一度きりのスクリプト。下の「旧方式の牌譜の移行」 |
| 集計 | `src/ranking/` | 牌譜 json から対局の結果を取り出し、ランキングを作る。依存のない TypeScript の関数。Lambda と画面の両方で使う。下の「集計（Web サービス）」 |
| Drive / GAS / スプレッドシート | リポジトリ外（GAS の写しは `gas/`） | 旧方式の牌譜の置き場、投入スクリプト、集計。**Web サービスに置き換えてやめる**（2026-11-19）。シートの構成と集計のルールは下の「旧集計（スプレッドシート）」 |

## データの流れ
雀魂のブラウザ版は Unity WebGL 版へ置き換わり（時期は未確認。2026-11 時点で確認）、Tampermonkey の2本は動かなくなった。代わりに、システム用の雀魂アカウントから主催者の友人戦を取る方式にする（`docs/decisions.md` 2026-11-16）。
```
新: 雀魂 ──(Lambda、システム用の雀魂アカウント: 主催者の友人戦一覧 → 候補 → 選んだ対局の中身)──▶ 牌譜 json（S3）
    ──▶ 対局の結果（DynamoDB）──▶ 集計 ──▶ ランキングの画面
```
旧（参考）:
```
雀魂 ──(Tampermonkey)──▶ 牌譜URL一覧 .txt ──(PaifuImporter)──▶ 牌譜 json
雀魂 ──(downloadlogs)──────────────────────────────────────▶ 牌譜 json
牌譜 json ──▶ Google Drive ──(GAS)──▶ スプレッドシート（試合結果シート）──▶ 集計
```

## Web サービスの構成
word-flashcard（隣のリポジトリ）の配信基盤に合わせる。決定の理由は `docs/decisions.md` 2026-11-19「Web サービスの構成」。
```
ブラウザ → jantama-ranking.methylsatan.com（Route 53 の ALIAS）
        → CloudFront（WAF、*.methylsatan.com の証明書、定額の無料プラン）
            ├ /*     → S3（画面: SPA、ランキングの JSON）
            └ /api/* → Lambda Function URL（OAC）→ Lambda（Node 24）
Lambda ──(L2、システム用の雀魂アカウント)──▶ 雀魂
  ├ 認証情報: SSM Parameter Store（SecureString）
  ├ データ: DynamoDB。牌譜の生 json は S3
  └ 定期取得: EventBridge Scheduler → Lambda
Admin・Host の認証: Cognito のユーザープール ← Discord（OIDC の IdP）。API は Cognito の JWT で守る
```

### 構成要素
| 要素 | 内容 |
|---|---|
| 画面 | Vite + TypeScript + Preact（`docs/decisions.md` 2026-11-20「言語と画面の技術」）。ページごとの入口（管理は `admin.html`、閲覧は `ranking.html`）。Admin・Host 向け: 雀魂アカウント（複数可）の指定 → 候補の対局の一覧 → 取り込む対局を選ぶ（下の「管理の画面」）。Viewer 向け: ランキングと対局の一覧 |
| API（Lambda） | 候補の更新（雀魂から一覧を取る）、取り込み（選んだ対局の中身を取り、結果を保存し、ランキングを作り直す）、取り込み済みの対局をランキングから除外する操作 |
| 定期取得 | 1日1回程度、登録した雀魂アカウントの候補を更新する。一覧は種類ごとに最新50件なので、上限に達する前に取りこぼさないため |
| 認証情報 | システム用の雀魂アカウントの `code` / `uid`（と端末 ID）。切れたときに取り直す（`docs/deploy.md`「雀魂の認証情報の取り直し」） |
| ログイン | Admin・Host は Discord でログインする（メールとパスワードは使わない）。Discord を Cognito の OIDC の IdP にし、画面は Cognito の Hosted UI（`jantama-ranking-auth.methylsatan.com`）へ移って認可コード＋PKCE でトークンを受け取る。Discord を持つ人なら誰でもログインでき、本人が申請して Admin が承認する（下の「付け外しの流れ」）。pre sign-up のトリガーは、利用者が50人に達したら新しい人を断る。スコープは `openid identify`（メールは求めない）。Admin かどうかは Cognito のグループ（`admins`）で持つ。操作ログには Cognito の `sub` を書き、Discord の ID・表示名との対応は別に持つ（本人の依頼で消せるように）。主催者の本人確認は行わない。権限は下の「権限」（`docs/decisions.md` 2026-11-20「ログインの方式」） |
| Terraform | `infra/`。状態は `methylsatan-tfstate` の `jantama-ranking/terraform.tfstate`。Route 53 のゾーン、証明書（us-east-1）、GitHub の OIDC プロバイダーは共有リポジトリ `methylsatan-shared-infra` が管理するものを `data` で参照する（2026-12-09 に word-flashcard から移った）。リソースの一覧・手順・OAC の注意は `docs/deploy.md` |

### データモデル
DynamoDB のテーブルは `pk`/`sk` のまま、GSI は足さない。件数が小さいので、一覧は一覧用の項目で引く（Scan は使わない）。

| 項目 | `pk` | `sk` | 主な属性 |
|---|---|---|---|
| ランキング | `RANKING#<ID>` | `META` | 名前、公開 ID、状態（公開 / 削除）、今月の参加を出すか（`showThisMonth`。無ければ出さない）、作成者の sub・時刻 |
| ランキングの一覧（Admin 用） | `RANKINGS` | `RANKING#<ID>` | 名前、状態 |
| ランキングの雀魂アカウント | `RANKING#<ID>` | `ACCOUNT#<内部 ID>` | 内部 ID、指定したときの名前、追加した人の sub・時刻 |
| ランキングの雀魂アカウント（表示用 ID で指定した仮の項目） | `RANKING#<ID>` | `ACCOUNT#PENDING#<乱数>` | 表示用 ID、追加した人の sub・時刻。最初の候補の更新で内部 ID を引いたら、内部 ID の項目に置き換えて消す |
| 雀魂アカウント（ランキングをまたいで共有） | `MAJSOUL#<内部 ID>` | `META` | 最後に候補を更新した時刻、最後に手動の更新を受け付けた時刻、名前（一覧に出ていたニックネーム） |
| 雀魂アカウント → ランキング | `MAJSOUL#<内部 ID>` | `RANKING#<ID>` | なし（定期取得で、新しい候補の数を数えるのに使う処理済みの対局を集める） |
| 雀魂アカウントの一覧（定期取得用） | `MAJSOULS` | `MAJSOUL#<内部 ID>` | |
| 候補の対局（雀魂アカウントごと） | `MAJSOUL#<内部 ID>` | `GAME#<牌譜 uuid>` | 開始・終了時刻、四麻/三麻、`sub_tag`、参加者、初めて一覧に出た候補の更新の時刻（`firstSeenAt`。その雀魂アカウントの最後に候補を更新した時刻と同じなら「新しい候補」） |
| 対局の状態（ランキングごと） | `RANKING#<ID>` | `GAME#<牌譜 uuid>` | 状態（取り込み済み `imported` / 除外 `excluded` / 取り込み対象外 `hidden`）、`GameResult`（除外しても残す。取り込み対象外と、候補を除外できたころの項目には無い）、変えた人の sub・時刻 |
| 操作ログ | `RANKING#<ID>` | `LOG#<ISO 時刻>#<乱数>` | sub、`via`、操作、対象、内容 |
| Host・逆向きの項目・利用者の情報 | 下の「権限」 | | |
| ロック | `LOCK` | `MAJSOUL` | 持ち主のジョブ ID、期限（epoch ms。条件付き書き込み） |
| ジョブ | `JOB#<ID>` | `META` | 種類（`refresh` / `import` / `rebuild`）、ランキング ID（定期取得は無し）、状態（`queued` / `running` / `done` / `failed`）、進み具合、結果、誤り、作成者の sub と `via`（定期取得は `scheduler`）、取り込む uuid |

- 候補は、ランキングの雀魂アカウントたちの候補の対局を牌譜 uuid で合わせ、そのランキングで状態の項目を持つ対局を除いたもの。状態の項目が無ければ候補。取り込み対象外は、取り込まずに候補の一覧から隠した対局で、日時・参加者は候補の対局の項目から出す。候補との行き来は条件付き書き込みで行い、取り込みと重なっても結果を上書きしない。同じ雀魂アカウントの対局を、別のランキングでは違う扱いにできる
- 最後に候補を更新した時刻は雀魂アカウント単位（同じアカウントを指す複数のランキングで共有する）
- 雀魂アカウントの指定は雀魂に要求しない（決定の理由は `docs/decisions.md` 2026-11-27「表示用 ID なしでの指定」）
  - 内部 ID で指定する: ふつうはランキングの対局（取り込み済み・除外の結果と、候補・取り込み対象外）の参加者から選ぶ。指定したとき、「雀魂アカウント → ランキング」と「雀魂アカウントの一覧」の項目も作る
  - 表示用 ID で指定する: 対局がまだ無いランキングのため。仮の項目に表示用 ID を置き、最初の候補の更新のジョブで内部 ID を引いたら、内部 ID の項目（と上の2つ）に置き換えて仮の項目を消す。引けなかった仮の項目は残り、外せる
  - 外すと、「雀魂アカウント → ランキング」も外す。どのランキングからも指されなくなったときだけ一覧から外す
- 表示用 ID（フレンド申請に使う番号）は、主催者（配信者など）が気軽に公開するものではないので、持つのは仮の項目の間だけにする。API の応答・画面・操作ログ・ジョブの結果・進み具合には出さない（誤りの文に入っていれば伏せる）。URL にも入れない（本文で受け取る）。内部 ID は牌譜に入っている値なので、画面と操作ログに出してよい。画面では名前（一覧に出ていたニックネーム）を優先して出す
- 候補の対局は、一覧に出たものを処理済みも含めて全件書く（同じ uuid は上書き）。ジョブ・候補の項目を消すか（DynamoDB の TTL）は、手順が固まった後に決める
- 集計は、ランキングの `GAME#` の項目を1回の Query で読み、取り込み済みの `GameResult` から作る
- 操作ログはランキングごとに持つ。Admin が全体を見るときは、ランキングごとに引いて合わせる
- 牌譜（head）は data バケットの `records/<牌譜 uuid>.json` に置く（ランキングをまたいで1つ）。作り直しは、取り込み済みの uuid ごとに S3 の牌譜から `GameResult` を作り直す
- ランキングの JSON: 取り込み・除外・ランキングに戻す・作り直し・名前の変更のたびに作り直し、site バケットの `rankings/<公開 ID>.json` に置いて CloudFront から配る（閲覧で Lambda を動かさない）。`Cache-Control: no-cache` を付ける（CloudFront の `Managed-CachingOptimized` は配信元の Cache-Control に従うので、毎回確かめに行く。ただし最小 TTL の1秒は覚えるので、反映は最大1秒ほど遅れる）。公開 ID はランキング ID と別の推測されない値にし、取り直せるようにする。取り直したら新しい JSON を置いてから古い JSON を消す。ランキングを削除（非公開）にしたときも JSON を消す。過去の版は S3 のバージョニングで残る
- ランキングの JSON の形: `{ version: 1, name, generatedAt, showThisMonth, games: GameResult[] }`。`showThisMonth` はランキングの設定（無い古い JSON は false とみなす）。`games` は取り込み済みの対局だけ、終了時刻の順（同時刻は uuid の順）。集計済みの表にはしない。閲覧の画面が期間・四麻か三麻かで絞り込んでから `src/ranking` の `aggregate` などで集計する
- 置き場所: 牌譜は data バケットの `records/<uuid>.json`、雀魂のバージョンと定義は同じバケットの `state/client-version.json`・`state/liqi.json`。システム用の雀魂アカウントの認証情報は SSM の SecureString `/jantama-ranking/majsoul-credentials`（JSON: `type`・`code`・`uid`）、定義の鍵は `/jantama-ranking/liqi-lua-key`（`docs/deploy.md` 手順 8）

### API（024・025 で実装済み）
| 要求 | 内容 |
|---|---|
| `GET /api/me` | sub、Admin か、操作の許可の表（`src/api/authorize.ts` の `PERMISSIONS`。画面がボタンを出し分ける）、本人の申請（`profile`。名前・ひとこと・状態） |
| `GET` / `POST /api/rankings` | ランキングの一覧（Admin は全部で、雀魂アカウントの数 `accountCount` 付き。Host は付いているもの。削除したものも状態付きで出す。削除していないものには、新しい候補の数 `newCandidates` と最後の候補の更新の時刻 `lastRefreshedAt`）・作成（`{name}`、1〜100文字） |
| `GET` / `PATCH` / `DELETE /api/rankings/{id}` | 取得（雀魂アカウントの一覧と、どの役割で許したか `via` を含む）・名前と設定の変更（`{name?, showThisMonth?}`。あるものだけ変える）・削除（非公開にする） |
| `PUT` / `DELETE /api/rankings/{id}/accounts/{内部 ID}` | 雀魂アカウントの指定・外す（内部 ID は数字だけ。何度呼んでも同じ結果。変わったときだけ操作ログに書く。名前はランキングの対局から引く） |
| `POST /api/rankings/{id}/accounts` | 表示用 ID での指定（`{displayId}`。仮の項目を作る。同じ表示用 ID の仮の項目があれば何もしない） |
| `DELETE /api/rankings/{id}/accounts/pending/{仮の項目の ID}` | 仮の項目を外す |
| `GET /api/rankings/{id}/players` | ランキングの対局の参加者（内部 ID・一番新しい名前・対局数。対局数の多い順）。雀魂アカウントを選んで指定するため |
| `GET /api/rankings/{id}/games?state=candidate\|hidden\|imported\|excluded` | 対局の一覧（既定は `candidate`）と、雀魂アカウントの一覧（内部 ID か仮の項目の ID・名前・最後に候補を更新した時刻）。候補は一覧の1件の形に、どの雀魂アカウントの一覧に出たか（`sources`、内部 ID）と、最後の候補の更新で初めて出たか（`fresh`）を足したもの。取り込み対象外（`hidden`）も同じ形で、その数は候補の応答の `hiddenCount` にも入る。取り込み済み・除外は状態の項目 |
| `POST /api/rankings/{id}/refresh` | 候補の更新（ジョブ。202）。雀魂アカウントが無ければ 400、同じ雀魂アカウントの手動の更新から5秒たっていなければ 429 |
| `POST /api/rankings/{id}/import` | 取り込み（`{uuids}`。そのランキングの候補だけ、100件まで。ジョブ。202） |
| `POST /api/rankings/{id}/hide` / `unhide` | 候補を取り込み対象外にする・候補に戻す（`{uuids}`。すぐ終わる。件数の上限は無い）。`hide` は候補だけ、`unhide` は取り込み対象外だけで、1件でも違えば 400 で何も変えない。応答は変えた `uuids`。操作ログは1回に1件 |
| `POST /api/rankings/{id}/rebuild` | 牌譜からの作り直し（ジョブ。202。雀魂には接続しない） |
| `POST /api/rankings/{id}/games/{uuid}/exclude` / `restore` | ランキングから除外する・ランキングに戻す（すぐ終わる。ランキングの JSON を作り直す）。除外できるのは取り込み済みの対局だけで、候補・取り込み対象外は 400。結果の無い除外の項目（候補を除外できたころのもの）は、戻すと候補に戻る |
| `POST /api/rankings/{id}/public-id` | 公開 ID の取り直し（古い JSON は消す） |
| `GET /api/rankings/{id}/logs` | 操作ログ（新しい順に100件） |
| `PUT /api/me/profile` | 申請・書き直し（`{name, note}`。名前は1〜100文字、ひとことは500文字まで）。新しく書くと承認待ち（Admin は承認済み）。Cognito に利用者が残っているかを確かめてから書く |
| `DELETE /api/me` | 取り下げ・やめる（本人）。下の利用者の削除と同じ。Admin は 400 |
| `GET /api/users` | 利用者の一覧（Admin だけ）。Cognito の `ListUsers` を元に、利用者の情報・付いているランキング・Admin かを合わせる。ログインだけで申請していない人も出る |
| `POST /api/users/{sub}/approve` | 承認（Admin だけ。申請が無ければ 404） |
| `DELETE /api/users/{sub}` | 却下・やめる（Admin だけ。Admin は 400）。Host の項目（ランキングごとに操作ログ `removeHost`）→ 利用者の情報 → Cognito の利用者（全端末のサインアウトの後に削除） |
| `GET /api/rankings/{id}/hosts` | ランキングの Host（sub・名前・Discord の ID）。Admin だけ |
| `PUT` / `DELETE /api/rankings/{id}/hosts/{sub}` | Host の付け外し（Admin だけ。付けられるのは承認済みの人。操作ログには sub だけ） |
| `GET /api/jobs/{id}` | ジョブの状態。そのランキングを見られる人だけ（定期取得のジョブは Admin だけ。ほかは 404） |

- 認証は `x-auth-token` ヘッダーの Cognito のアクセストークン（`docs/deploy.md`「API と OAC」）。`src/api/jwt.ts` が署名（RS256、JWKS）・発行者・`token_use=access`・`client_id`・期限を確かめる。判断は `authorize()`（下の「権限」）
- 応答: トークンが無い・正しくない 401、表で許されない 403、ランキングが無い・付いていない 404、入力の誤り 400
- 利用者の情報（`USER#<sub>` / `PROFILE`）は、本人が申請で書く（下の「権限」の「付け外しの流れ」）。Discord の ID は Cognito の利用者名（`Discord_<ID>`）から取る
- 雀魂アカウントの指定で、ランキングの雀魂アカウントが32件以上になったら、CloudWatch Logs に `[通知]` を出す（上限は設けない）

### 管理の画面
`web/`（Vite の root）。入口は `web/admin.html`（閲覧は `web/ranking.html`。下の節）、出力は `dist/web/`。`web/public/` の `index.html`（トップ）・`privacy.html`・`help.html`（使い方。画像は `help/`）・`site.css`（この3ページの共通の見た目。上に1行のヘッダー、色は画面と同じ値）・`robots.txt` はそのままコピーする。

| ファイル | 内容 |
|---|---|
| `src/App.tsx` | ログイン → ランキングの一覧（`#/`）→ ランキング（`#/r/<ID>/<タブ>`）。ハッシュで切り替える（ルーターのライブラリは使わない） |
| `src/AdminHeader.tsx` | 上に固定した1行のヘッダー（戻る・名前・閲覧のページ・メニュー）。サイト名・使い方・プライバシーポリシー・利用者・ログアウトはメニューに入れる（フッターは無い） |
| `src/RankingList.tsx` | 一覧（各ランキングに新しい候補の数と最後の更新。削除＝非公開は別に畳む）と、下に固定した作成のボタン。Admin には、申請があれば上に知らせと、雀魂アカウントが32件以上のランキングに印 |
| `src/Apply.tsx` | 申請の画面（Admin でなく、承認されていない人。名前・ひとことを書いて申請、取り下げ）。 |
| `src/UserList.tsx` | 利用者（`#/users`。Admin だけ）: 申請中・承認済み・ログインだけの人、承認・却下（削除）。 |
| `src/RankingPage.tsx` | タブ（ヘッダーの下。牌譜取り込みには新しい候補の数）: 牌譜取り込み（候補の一覧）/ 取り込み済み / 除外した対局 / 操作ログ / 設定（名前、雀魂アカウント、主催者（Admin だけ）、公開 URL、今月の参加、作り直し、削除）。対局は選んで、下に固定したバーのボタンで操作する（候補は取り込む・取り込み対象外にする、取り込み済みはランキングから除外、除外した対局はランキングに戻す）。取り込み対象外の対局は、牌譜取り込みのタブの中で一覧を切り替えて見て、候補に戻す。結果と処理（ジョブ）の進み具合も下のバーに出す（`aria-live`）。対局の一覧は、スマホでは2段、広い幅では1行 |
| `src/lib/auth.ts` | Hosted UI へのログイン（認可コード＋PKCE）、トークンの保存（sessionStorage の `tokens`）と取り直し（期限の1分前、または 401 のとき） |
| `src/lib/api.ts` | API の呼び出し（`x-auth-token`、GET 以外は `x-amz-content-sha256`）。応答の誤りを利用者向けの文に直す。API の型は `src/api` から `import type` で使う |
| `src/lib/permissions.ts` | `/api/me` の表と役割（Admin か、ランキングの `via`）から、できる操作を決める。できない操作のボタンは出さない |
| `src/lib/format.ts` / `job.ts` | 日時・種類・操作ログ・処理の結果の文。処理の終わりを3秒おきに見る |

- 画面の文では Admin を「管理人」、Host を「主催者」と書く。uuid・ジョブ・API などの言葉は出さない
- 公開 URL は `https://jantama-ranking.methylsatan.com/ranking.html?id=<公開 ID>`（閲覧の画面は下の「閲覧の画面」）
- 純粋な処理（`src/lib/*.ts`）は `node --test` で確かめる（`npm test` に含む）。型は `npm run typecheck` が `web/tsconfig.json` でも確かめる

### 閲覧の画面
入口は `web/ranking.html`（`/ranking.html?id=<公開 ID>`）。ログインは無く、`/rankings/<公開 ID>.json` を読んで画面で集計する（閲覧で Lambda を動かさない）。

| ファイル | 内容 |
|---|---|
| `src/ViewerApp.tsx` | 読み込み、四麻 / 三麻、下のタブ: ランキング / 対局。メニューから開く別のページ: 今月まだの人一覧（`tab=notyet`） |
| `src/lib/viewer.ts` | JSON の確認、絞り込みの状態と URL のクエリの行き来、並べ替え、名前の絞り込み。集計は `src/ranking` の `aggregate`・`playedThisMonth`・`notPlayedThisMonth`。対局のタブは `gameGroups`・`playerRows` |

- ランキング: 期間（全期間 / 対局のある年 / 期間を指定。初期は、選んだ四麻か三麻で対局のある最新の年）と名前（部分一致。全角・半角、大文字・小文字、ひらがな・カタカナを区別しない）で絞る。列は 順位・名前・累計pt・平均pt・対局数・トップ・今月（今月参加済み。ランキングの設定で出すときで、期間に今月が入るときだけ）。見出しで並べ替え（同じ値は順位の順）。順位は期間で集計したときのままで、名前で絞っても振り直さない
- 今月まだの人一覧（ランキングの設定で出すときだけ。出さないランキングでは `tab=notyet` を無視する）: 右上のメニューから開く別のページ。メニューに出すのは今年の対局があるとき。行き来はふつうのリンクで、戻ると見ていた期間のランキングを開く。四麻と三麻をまとめた1人1行の表（`notYetPeople`）で、今年打った人を全員、今年の対局の多い順に出す。四麻・三麻の列に「まだ」か「済」（今月参加済み）を出す（今年打っていない方は空欄）。今年の対局が片方にしか無いときは、その1列だけで、見出しは「今月」。期間と名前の絞り込みは効かない
- 対局（旧シートの Results に当たる）: 選んだ四麻か三麻・期間の対局。1行は1対局の1人分で、列は 順位・名前・スコア・pt。日時の順（既定）では対局ごとに見出しの行を入れ、日時と牌譜（`https://game.mahjongsoul.com/?paipu=<uuid>`）のリンクはそこに1回だけ出す。スコア・pt の見出しで1人ずつの並びになり、日時と牌譜を各行に出す（広い幅では列、スマホでは名前の下）。名前で絞ると、その人の行だけ。タブを押すと全期間で開き、表の上の選択欄（全期間 / 対局のある年 / 期間を指定）で絞り込む
- 下のタブの順番: 今年 → 対局 → 全期間 → 前年以前（新しい順）。それぞれ四麻・三麻の順で、対局の無いものは出さない（`viewTabs`）。はじめに開く期間は今年とは限らず、対局のある最新の年
- 状態は URL のクエリ（`mode`・`year` か `from`/`to`・`q`・`tab`・`sort`・`desc`）に `history.replaceState` で持たせる。URL を渡せば同じ表を開ける。おかしい値は既定に戻す
- JSON が 403・404（非公開・公開 ID の取り直し）か `id` が無いときは「見つかりません」と出す
- noindex は `meta` と `robots.txt`（`Disallow: /`）。CSV などの書き出しは無い

### 取り込みの手順（Admin・Host から見た流れ）
1. ランキングを作り、雀魂アカウントを指定する（対局の参加者から選ぶか、表示用 ID）
2. 候補を更新する（ジョブ）: システム用の雀魂アカウントでログインし、ランキングの雀魂アカウントごとに友人戦の一覧（四麻・三麻）を取って保存する。表示用 ID で指定した仮の項目は、先に内部 ID を引いて置き換える。1つのアカウントの失敗（表示用 ID が見つからない など）は、そのアカウントの結果に書いて、ほかは続ける。取りこぼしの警告は、ジョブの結果に入れる
3. 候補を見る: ランキングの雀魂アカウントたちの対局を uuid で合わせ、このランキングで状態を持つ対局を除いて、新しい順に出す
4. 取り込む対局を選んで取り込む（ジョブ）: 牌譜が S3 に無い対局だけ雀魂から取って `records/` に置き（S3 にあればログインしない）、`fromRecordGame` で結果を作って「取り込み済み」にする。起動を待つ間に状態が付いた対局は触らない。最後にランキングの JSON を作り直す。取り込まない対局（過去の対局、リーグ以外の友人戦）は、取り込み対象外にして一覧から隠せる。候補に置いておいてもよい
5. ランキングから除外する（すぐ終わる）: 間違えて取り込んだ対局を「除外」にする。結果は残したまま外れる。ランキングに戻すと「取り込み済み」に戻る
6. 作り直し（ジョブ）: 結果を持つ対局ごとに、S3 の牌譜から結果を作り直し、JSON を作り直す
7. 公開 ID の取り直し: 新しい公開 ID で JSON を置き、古い JSON を消す
- 操作はすべて操作ログに書く。ジョブは、作った人の sub と `via` で、終わったとき（失敗も）に書く。対象はジョブ ID、内容はジョブの結果

### 非同期の処理
雀魂への要求は CloudFront の応答待ち（既定30秒）を超えうるので、ジョブにする。`src/api/jobs.ts`。
1. API がジョブの項目を作り、自分の Lambda を非同期（`InvocationType: Event`、入力 `{"source":"job","jobId":…}`。関数名は `AWS_LAMBDA_FUNCTION_NAME`）で起動して、202 とジョブを返す
2. 起動された Lambda は、ジョブが `queued` のときだけ `running` に変えて処理する（非同期の起動は2回届きうるため）。ロックを取り、雀魂に要求し、ジョブの項目に進み具合と結果を書く。ロックが使われていれば5秒おきに最大60秒待ち、空かなければ失敗にする。ロックの期限は Lambda の timeout（300秒）より長い360秒
3. 画面はジョブの状態を数秒おきに見る
- 定期取得（Scheduler の `{"source":"scheduler","action":"refresh-candidates"}`）も、ジョブの項目を作って同じ処理を通す。登録されたすべての雀魂アカウントの候補を更新する。警告は CloudWatch Logs に `[通知]` 付きで出す（有効にしないと決めた）
- collector の `notify`（定義が変わった、ログインに失敗した など）は、CloudWatch Logs に `[通知]` 付きで出し、ジョブの結果の `notices` にも入れる

### 作り直し・取り消し・履歴（`docs/product.md` 非機能要件「旧方式の利点を引き継ぐ」）
- 牌譜の生の json を置く S3 はバージョニングを有効にする。対局の結果とランキングは、牌譜から作る派生データとして扱う
- 作り直しの機能: S3 の全牌譜 → 対局の結果 → ランキング。旧方式の「アーカイブから全量を取り込み直す」にあたる。同じ入力からは毎回同じ結果になるようにする
- 取り消し: 取り込み済みの対局の状態を「除外」にするだけで、データは消さない。ランキングに戻すこともできる
- 操作ログ: 誰が・いつ・どの対局を・どう変えたかを、追記だけで DynamoDB に残す
- 過去の時点に戻す: DynamoDB のポイントインタイムリカバリ（35日）と、ランキングの JSON の過去の版（S3 のバージョニング）
- 並べ替え・絞り込みは画面側で行う（ランキングの JSON を受け取ったブラウザで処理する）。CSV などでの書き出しは用意しない

### 権限
決定の理由は `docs/decisions.md` 2026-11-25「権限の設計」。

#### 用語
- **Admin**: このサービスを動かす人。全体の権限を持つ（以前の文書の「運営」）。画面など利用者に見せる日本語では「管理人」と書く
- **Host（主催者）**: ランキングに付いて、そのランキングを操作する人。友人戦を開いている本人のほか、手伝いの人も Host として付ける
- **Viewer（閲覧者）**: ランキングを見る人。ログインしない
- **ランキングの雀魂アカウント**: そのランキングの候補の対局を取ってくる元の雀魂アカウント。1つのランキングに複数指定できる。持ち主が Host である必要はなく、持ち主かどうかも確かめない
- **システム用の雀魂アカウント**: このサービスが牌譜を取りに行くための雀魂アカウント（以前の文書の「運営アカウント」）

#### 役割
| 役割 | 範囲 | 持ち方 |
|---|---|---|
| Admin | 全体。すべてのランキングを操作でき、利用者を管理する | Cognito のグループ `admins` |
| Host | ランキングごと。1つのランキングに何人でも付けられる | DynamoDB のランキングごとの対応（`role=host`） |
| Viewer | ログインしない。推測されない URL でランキングを見るだけ | なし |

- ログインできても、Admin でなく、どのランキングにも付いていない利用者は、何も操作できない（ランキングの一覧が空になる）
- Admin だけで回しているランキングには、Host がいなくてよい

#### 操作ごとの許可
○: できる、―: できない。Host の欄は、自分が付いているランキングに限る。

| 操作 | Admin | Host |
|---|---|---|
| ランキングの作成 | ○ | ― |
| ランキングの閲覧（管理の画面で。雀魂アカウントの一覧を含む） | ○ | ○ |
| ランキングの雀魂アカウントの指定・変更 | ○ | ○ |
| ランキングの名前の変更 | ○ | ○ |
| ランキングの設定の変更（今月の参加を出すか） | ○ | ○ |
| ランキングの削除（非公開にする。データは消さない） | ○ | ― |
| 候補の更新（雀魂への要求） | ○ | ○ |
| 取り込み | ○ | ○ |
| 候補を取り込み対象外にする・候補に戻す | ○ | ○ |
| ランキングから除外する・ランキングに戻す | ○ | ○ |
| 牌譜からの作り直し | ○ | ○ |
| 操作ログの閲覧 | ○（全体） | ○ |
| 公開 URL の発行・取り直し | ○ | ○ |
| ランキングへの Host の付け外し | ○ | ― |
| 利用者の管理（申請の承認・却下、利用者の削除） | ○ | ― |
| Admin の付け外し | CLI だけ | ― |

- ランキングの作成は Admin だけにする。雀魂アカウントの指定・変更は Host にもできる。雀魂アカウントは候補を取る元にすぎないので、持ち主かどうかの確認（本人確認）は行わない。同意なしに友人戦が集計・公開されることは、Admin が誰を Host に付けるかで防ぐ。指定・変更は操作ログに書く
- ランキングごとの役割は Host の1つにする。持ち主と手伝いを分けても、違いは名前の変更や公開 URL の取り直しなど小さく、手伝いの人を足すにも Admin の承認が要るので、Host が他の人を付け外しできても手間は減らない。区別が要るようになったら、`role` の値を足す
- ランキングの削除は、データを残して非公開にする（上の「作り直し・取り消し・履歴」の、データを消さない方針）。データまで消すのは Admin が手作業で行う

#### ランキングごとの権限の持ち方（DynamoDB。テーブルは `pk`/`sk`）
| 項目 | `pk` | `sk` | 属性 |
|---|---|---|---|
| ランキングの Host | `RANKING#<ランキング ID>` | `MEMBER#<sub>` | `role`（`host`）、`addedBy`（sub）、`addedAt` |
| 利用者から引く逆向きの項目 | `USER#<sub>` | `RANKING#<ランキング ID>` | `role` |
| 利用者の情報 | `USER#<sub>` | `PROFILE` | Discord の ID、本人が申請で書いた名前・ひとこと、状態（`pending` / `approved`）、申請・承認の時刻、承認した人の sub |

- 利用者は Cognito の `sub` で表す。Discord の ID・表示名は「利用者の情報」の項目にだけ置き、操作ログや Host の項目には書かない（Discord の規約で消すとき、この項目と Cognito の利用者を消せば済む）
- Host の項目と逆向きの項目は、1つのトランザクション（`TransactWriteItems`）で一緒に書き、一緒に消す。ランキングの一覧は逆向きの項目から引く
- Host は、自分が付いていないランキングの存在も知れない。そのランキングへの要求は 404 で返す
- 対局の状態（候補 / 取り込み済み / 除外）は、ランキングごとに持つ。同じ雀魂アカウントの対局を、別のランキングでは違う扱いにできる

#### 全体の権限とランキングごとの権限の分け方
- Cognito のグループは、全体に効く印（`admins`）にだけ使う。ランキングごとの権限はグループにしない（グループの数の上限、トークンが大きくなる、変更がトークンの取り直しまで効かない）
- グループの変更は、ID トークン・アクセストークンの期限（既定の1時間）まで効かない。Admin を急いで外すときは、グループから外したうえで、利用者を無効にし（`AdminDisableUser`）、全端末でサインアウトさせる（`AdminUserGlobalSignOut`）
- ランキングごとの権限は、要求のたびに DynamoDB を読むので、付け外しはすぐ効く

#### API での判断
- 権限の判断は1か所にまとめる: `authorize(利用者, 操作, ランキング ID)`。利用者は JWT から取った `sub` と `cognito:groups`。結果は「許可（どの役割で許したか: `admin` / `host`）」か「拒否」
- 操作の種類と、それを許す役割の表は、コードの中で上の「操作ごとの許可」と同じ形の1つの表にする（`src/api/authorize.ts` の `PERMISSIONS`。`authorize.test.ts` が文書と同じかを確かめる）。画面はこの表を API から受け取り、できない操作のボタンを出さない（判断は必ず API で行う）
- 操作ログには、操作した人の `sub` と、どの役割で許したか（`via`）を書く。Host の付け外しも操作ログに書く

#### 付け外しの流れ
決定の理由は `docs/decisions.md` 2026-11-27「主催者への開放」。
1. 主催者や手伝いの人が、管理の画面に Discord でログインする。pre sign-up は Discord からのログインかと人数（50人まで。Cognito の無料の範囲）だけを見て、利用者を作る
2. 承認されていない人には申請の画面が出る。名前とひとこと（どのリーグか、連絡先など）を書いて申請する（利用者の情報 `PROFILE`、`status=pending`）
3. Admin が画面の「利用者」で承認する（`status=approved`）か、却下する（利用者の削除）
4. Admin がランキングを作り、ランキングの設定で承認済みの人を Host に付ける。雀魂アカウントの指定は Admin でも Host でもよい
- Host の項目は承認済みの人にしか作らないので、`authorize()` は利用者の情報を読まない（要求ごとの読み込みを増やさない）。承認済みでもどのランキングにも付いていない人は、何も操作できない
- 利用者の一覧は Cognito を元にする（ログインしただけで申請していない人も、Admin に見えて消せるように）。数が小さいので GSI・一覧用の項目は足さない
- 取り消し: ランキングから外すだけなら、Host の項目を消す。利用者そのものをやめるとき（申請の却下・本人の取り下げも）は、Host の項目・利用者の情報・Cognito の利用者を1つの操作で消す。操作ログには `sub` だけが残る（Discord の規約。`docs/local/014-login-notes.md`）。消した人のアクセストークンは期限（1時間）まで署名としては正しいが、Host の項目が無いので何も見えず、申請の書き込みは Cognito に利用者が無いので断る
- Admin の付け外しは、Cognito のグループを CLI で変える（`docs/deploy.md`）。Admin は画面から消せない
- 申請と取り下げは、ログインした人なら誰でもできる操作なので、権限の表（`PERMISSIONS`）には入れない（`GET /api/me` と同じ扱い）

#### 雀魂への負荷との関係
- 手動の候補の更新の間隔は、役割ではなく雀魂アカウントごとに制限する。同じ雀魂アカウントを複数のランキングが指していても、雀魂への要求は雀魂アカウントの単位で起きるため。Admin も同じ制限に従う。間隔は5秒（ユーザーの判断で数秒。`docs/decisions.md` 2026-11-25「候補の更新と取り込み」）。内部 ID がまだ無い（初めての更新の）アカウントは、表示用 ID で指定した仮の項目ごとに数える（受け付けた時刻は仮の項目に書き、内部 ID を引けば一緒に消える）
- 同時に実行しないためのロックは全体で1つ（下の「雀魂に負荷をかけない運用」）。開放しても上限は足さない。要求の量は、利用者50人の上限・雀魂アカウントごとの間隔・ロックで抑え、ランキングの雀魂アカウントが32件以上になったら Admin に知らせる

### 雀魂に負荷をかけない運用
- 1回の実行につきログインは1回。要求の間隔は1秒以上。1回で取る牌譜の数に上限を設ける
- 同時に実行しない（DynamoDB の条件付き書き込みでロック。上の「非同期の処理」）。手動の更新は雀魂アカウントごとに5秒あける
- 定期取得は1日1回程度

### 費用の見込み（東京）
- CloudFront・WAF・Route 53: 定額の無料プランで $0（1アカウントで Free プランは3つまで。word-flashcard で1つ使用）
- Lambda・DynamoDB・SSM（標準）・EventBridge Scheduler・Cognito: 恒常の無料枠に収まる見込み（Cognito の Lite プランの OIDC 連携は月50 MAU まで無料）
- S3（牌譜の json。バージョニングで古い版も残る）: 1円未満
- DynamoDB のポイントインタイムリカバリ: $0.228/GB月（数 MB なら1円未満）
- Lambda Function URL を配信元にしても、定額の無料プランに加入できた（2026-11-20）
- 単価と見込みの表は `docs/deploy.md`

### 既知のリスク
- Lambda は AWS の IP から雀魂に接続する。弾かれないか、システム用の雀魂アカウントでブラウザから遊んでいるときに同時ログインで追い出し合わないかを、先に確かめる
  - 2026-11-19: Lambda からの1回目は `oauth2Auth` が `err=151` で失敗した。原因は送った雀魂のバージョンが古かったこと。バージョンを直すと Lambda からログインから牌譜の取得まで通った（`docs/decisions.md` 2026-11-19「Lambda から雀魂への接続」）。同時ログインの挙動は確認しない。システム用の雀魂アカウントは運用専用で、ブラウザでは遊ばない
- 雀魂の利用規約との関係は `docs/local/008-terms-notes.md`

## 集計（Web サービス）
旧シートの集計（下の「旧集計」）を移したもの。`src/ranking/`。テストは直下で `npm test`。決定の理由は `docs/decisions.md` 2026-11-19「集計ルールの移植」。

| ファイル | 内容 |
|---|---|
| `types.ts` | `GameResult`（牌譜 uuid、終了時刻、四麻/三麻、各家の結果）、`PlayerResult`（席、アカウント ID、名前、点数、pt、順位）、`RankingRow` |
| `mjlog.ts` | `fromMjlog`: mjlog 形式（前期・後期とも）の牌譜 json から `GameResult` を作る。読むのは `ref`・`ratingc`・`name`・`sc`・`title[1]` だけ。アカウント ID は無い |
| `record.ts` | `fromRecordGame`: 新方式の牌譜（雀魂の `RecordGame` の head）から `GameResult` を作る。アカウント ID が入る。点数は `part_point_1`、pt は `total_point / 1000`、終了時刻は `end_time`。`accounts` に無い席は AI |
| `rank.ts` | 順位は pt の大きい順。pt が同じなら席順（東家が上） |
| `period.ts` | 日付は日本時間の朝6時で区切る（`businessDay` / `businessMonth` / `businessYear`）。期間 `{ from?, to? }` は両端の日を含む |
| `aggregate.ts` | `aggregate`: ランキング。`playedThisMonth`: 今月参加済み。`notPlayedThisMonth`: 今年打った人のうち今月まだの人（今年の対局数の多い順） |

- ルールは固定。四麻と三麻は別のランキング。最低対局数なし
- まとめるキーは、アカウント ID があれば `id:<ID>`、無ければ `name:<名前>`。表示名は最新の対局の名前
- 列は累計pt・平均pt・対局数・トップ回数。pt の合計は 0.1pt 単位の整数で足す（浮動小数の誤差を出さない）
- 並べ方は累計pt の大きい順。同点は対局数の少ない順、さらにキーの順。順位は 1, 2, 3… と振る（同点でも分ける）
- 旧シートとの違い: 区切りが0時→6時、年別に12月31日を含む、今月参加済みは1日から（旧四麻は3日から）、累計pt が同点のときの並びを決めた
- 旧シートとの突合（2026-11-19）: 牌譜 json（Drive のアーカイブの全量）→ 試合結果シート → Ranking シートの3点で比べ、すべて一致した。牌譜から取り出した結果は試合結果シートの全行と、集計は全期間・年別の Ranking シート（四麻・三麻）の全員の値と一致した。年別はシートと同じ区切り（0時、終点を含まない）で比べた。6時区切りにしても、どの年も対局数は変わらない。具体は `docs/local/012-verify-notes.md`

## 牌譜回収
`src/collector/`。Lambda から呼ぶ部品（`index.ts`）と、手元で試す CLI（`cli.ts`。手順は `docs/collector.md`）。決定の理由は `docs/decisions.md` 2026-11-19「牌譜回収」。

| ファイル | 内容 |
|---|---|
| `session.ts` | `openSession(deps)`: 保存済みの雀魂のバージョンと定義でログインする。`oauth2Auth` が `err=151` のときだけ、静的ファイルから作り直し、ログインを1回だけやり直す。`refreshState`: 作り直しだけ（ログインしない） |
| `collect.ts` | `listCandidates(session, 主催者, 既知か)`: 四麻・三麻の友人戦から、取り込み済み・除外を除いた候補と、除く前の全件（`all`）。`fetchHeads(session, uuids)`: 牌譜の head を取り、見た目の情報を外す。`gameLength(sub_tag)`: 東風・半荘 |
| `static.ts` / `unityfs.ts` | 公開の静的ファイル（ログインなし）。`bundle_info_so.majset` から、資産のパスが入っているバンドル名を引く |
| `liqi.ts` | 定義の Lua の復号（鍵は呼び出し側から）、protobufjs の JSON への変換、使っている型の比較 |
| `connection.ts` / `login.ts` | WebSocket と L2 のログイン。応答に定義に無い項目番号があればログに残す |

- 呼び出し側が渡すもの（`CollectorDeps`）: 雀魂のバージョンと定義の置き場所（`store`。Lambda では S3、CLI ではファイル）、認証情報（Lambda では SSM、CLI では秘密ファイル）、定義の鍵、通知の送り先。取り込み済み・除外の記録と、同時に実行しないためのロックも呼び出し側が持つ
- 主催者は、表示用 ID（`searchAccountByEid` で内部 ID を引く）か内部 ID で指定する。Web サービスでは内部 ID を保存して使う（要求が1回減る）
- 候補: uuid、開始・終了時刻、四麻/三麻、`sub_tag`、参加者（席・名前・内部 ID・順位）。取りこぼしの警告は `listWarnings` で、前回までに保存した一覧（候補の対局の項目。CLI では `seen.json`）と比べる。種類ごとに、今回の一覧が上限の50件に達していて、前回見た一番新しい対局が入っていなければ「取りこぼしたおそれ」。初めての更新で50件なら「これより古い対局は取れない」。取り込んだか（処理済みか）は見ない。主催者はリーグ以外の友人戦も打つので、未処理が残るのはふつう
- 一覧の `sub_tag` は牌譜の `config.mode.mode` と同じ値（2026-11-19 に60件で確認）。一の位が 1 なら東風、2 なら半荘。十の位は三麻とみられる（11・12）。4 の意味は未確認
- 保存する牌譜: `RecordGame` の head（`fetchGameRecordsDetail` の `record_list` の1件、protobufjs の `toObject` の形）から、参加者の見た目の情報（`avatar_id`・`character`・`views`・`title`・`avatar_frame`）を外したもの。1件あたり json で約1.2KB（gzip で約0.55KB）。0 や空の項目は省かれる（席 0 の `seat` など）
- 要求: ログインは1回の実行につき1回（`err=151` のやり直しを除く）。Lobby の要求の間は2秒。`fetchGameRecordsDetail` は50件ずつまとめる（50件まで1回で返ることを確認）。1回の実行で取る牌譜は100件まで
- 2本目の接続（`jpgsbk`）は張らない。張らなくても一覧と牌譜は取れる
- Lambda（`nodejs24.x`）へは、esbuild で1ファイルの ESM にまとめて載せる（`npm run build:api`）。`ws` などは CommonJS で Node の組み込みを `require` するので、banner で `createRequire` を入れる（入れないと読み込みで `Dynamic require of "events" is not supported` になる。`node -e` で読むと `require` があるので気づかない）
- Web サービスでの組み込み: `src/api/aws.ts` が `CollectorDeps` を作る（`store` は S3 の `state/`、認証情報と鍵は SSM）。`listCandidates` の戻り値の `all`（処理済みを含む全件）を候補の対局として保存する

## 旧方式の牌譜の移行
旧方式（Drive のアーカイブ）の牌譜は、本番のランキング「ちのリーグ」に「取り込み済み」で入っている。決定の理由は `docs/decisions.md` 2026-11-27「旧方式の牌譜の移行」。具体は `docs/local/015-migration-notes.md`。

- `src/migrate/legacy.ts`: `fetch`（旧方式の牌譜の `ref` で head を取り直す。ログイン1回）→ `compare`（旧方式の牌譜と突き合わせる）→ `upload`（S3 の `records/` に置き、DynamoDB に状態を書き、ランキングの JSON を作り直す。操作ログの op は `importLegacy`）。入出力は `local/legacy/`
- 入れた後の牌譜は新方式と同じ形なので、作り直し・除外は新方式の対局と同じに扱える
- 旧方式で牌譜を手で作った対局（uuid がすべて0）は、雀魂に無いので、旧方式の牌譜とほかの対局の名前と ID の対応から head を作った。head の `legacyManual` が印
- CLI と移行のスクリプトは、手元の雀魂の接続の依存（`src/collector/local.ts`）を共有する

## 旧集計（スプレッドシート）
Web サービスに移す集計のルール。シートの場所と、データの具体（件数・期間）は `docs/local/003-sheet-notes.md`。
シートの値は GAS が書き込み、集計はシートの式（`QUERY`）で行っていた。

### シート
| シート | 内容 |
|---|---|
| `四麻Results` / `三麻Results` | 対局の結果。1行が1対局の1人。式はない（GAS が書き込む） |
| `四麻全期間Ranking` / `三麻全期間Ranking` | 全期間のランキング |
| `四麻YYYY年Ranking` / `三麻YYYY年Ranking` | 年ごとのランキング（2022〜2024）。`I2` / `I3` に集計の起点・終点の日付 |
| `ちのちゃん向け` | 今月まだ打っていない人の一覧（主催者向け）。年別シートの「今月参加済み」が `-` の人を、対局数の多い順に並べ、1行につなげたものも出す |
| `コンパネ（管理者用）` | 「集計対象リスト【未実装】」とだけある |
| `misc` | 今後の予定のメモ（説明書、集計対象の制限＝ランキングに載りたくない人への対応、セルフサービス化） |
| `sandbox` / `Backup` | 式の試作と控え。集計には使っていない |

### 試合結果シートの列
| 列 | 見出し | 内容 |
|---|---|---|
| A | 対戦日時 | 対局の終了時刻（日本時間）。牌譜 json の `title[1]` |
| B | 順位 | 1〜4（三麻は1〜3）。json には無く、`sc` から求める（下記） |
| C | プレイヤー名 | 雀魂のニックネーム。json の `name[席]` |
| D | スコア | 終局時の持ち点。json の `sc[2×席]` |
| E | pt | 雀魂が計算した最終の pt。json の `sc[2×席+1]` |
| F | 牌譜URL | `https://game.mahjongsoul.com/?paipu=<牌譜 uuid>`。uuid は json の `ref` |

### 入力の牌譜 json（GAS が読んでいたもの）
どちらも downloadlogs 由来の mjlog 形式（`ver: "2.3"`）。途中で取得の方法を変えたため、形式が2種類ある。

| 項目 | 前期（Tampermonkey の downloadlogs） | 後期（`PaifuImporter` の `parse()`） |
|---|---|---|
| `ref` / `rule` / `ratingc` / `lobby` / `name` / `sc` / `title` | あり | あり（意味は同じ） |
| `log`（局ごとの記録） | あり | なし |
| `dan` / `rate` / `sx`（段位・レート・性別） | あり | なし |
| `title[1]` の書式 | ブラウザの地域設定に従う（日本なら `2022/7/31 23:25:27`） | `ja-JP`（`2024/12/23 0:19:41`）。`TZ=Asia/Tokyo` |
| ファイル名 | `YYYY_M_D_<rule.disp>.json` など | `YYYY_MM_DD-hh_mm_ss_<rule.disp>.json` |

- 集計に使うのは、両方にある項目だけ（`ref`、`ratingc`、`name`、`sc`、`title[1]`）
- `ratingc` は `PF4`（四麻）か `PF3`（三麻）。三麻では `name[3]` が空文字、`sc[6]` と `sc[7]` が0
- `sc` は席順（東家から）に `[点数, pt, 点数, pt, …]`。点数は雀魂の `part_point_1`、pt は `total_point / 1000`
- `title[1]` は雀魂の `end_time`（終了時刻）

### GAS の処理（`gas/`）
- Drive の受け取り用フォルダ（四麻と三麻で別）にある json をすべて読み、ファイル名の昇順に処理する。1ファイルごとに、試合結果シートの2行目に挿入する（新しい対局が上に来る）。処理したファイルはアーカイブ用のフォルダへ移す。全部を取り込み直すときは、シートを空にしてからアーカイブ用のフォルダを読む
- 四麻か三麻かは、置くフォルダで分ける（`ratingc` は見ない）。部屋番号やルールでは絞らない。置いた牌譜はすべて集計に入る
- 重複は確かめない。同じ牌譜を2回置くと2回入る
- 順位は、pt の大きい順に並べて1から振る
- 対戦日時は `title[1]` の文字列をそのまま書き、シートが日時として解釈する
- 対局ごとに、行の背景色をランダムな淡い色にする（見た目だけ）
- 前期の形式のファイル名は月日が0埋めでないので、名前の順が日付の順にならないことがある。その場合、シートの行は日時の順に並ばない（集計には影響しない）

### pt と順位
pt は雀魂がサーバーで計算した値（`total_point`）で、GAS は計算していない。友人戦の部屋の設定によるもので、シートの全対局では次の式と一致した。
- 四麻: `pt = (点数 − 25000) / 1000 + ウマ`。ウマは順位順に `+15, +5, −5, −15`。オカなし。1対局の合計は0（点数の合計は 100000）
- 三麻: `pt = (点数 − 35000) / 1000 + ウマ`。ウマは順位順に `+15, 0, −15`。オカなし。1対局の合計は0（点数の合計は 105000）
- 同点の2人にも、雀魂は順位どおりに違うウマをつける（分けない）。そのため、順位は pt の大きい順で一意に決まり、シートの順位もそれと一致する
- Web サービスでは、牌譜の `total_point` をそのまま使えば、部屋の設定が違う対局にも対応できる。ウマの式は、確かめるため、または設定の表示のために使う

### ランキングの作り方
- 四麻と三麻は別のランキング
- プレイヤー名ごとにまとめる: 累計pt（合計）、平均pt、対局数、トップ回数（順位1の数）
- 並べ方は累計pt の大きい順。累計pt が同じときの並びは決めていない（`QUERY` 任せ）。順位は上から1, 2, 3…と振る（同点でも同じ順位にしない）
- 最低対局数などの条件はない。試合結果シートに入っている対局は、すべて対象（ルールが東風か半荘かは記録していない）
- 期間の絞り込み（年別）: `起点 <= 対戦日時 < 終点`。日付の区切りは0時
- 今月参加済み（年別シートの G 列）: 今月に1局以上打っていれば `◯`、なければ `-`

### 移植で気をつけること（対応は上の「集計（Web サービス）」）
- 年別シートの終点が `YYYY-12-31` で、`<` で比べているため、12月31日の対局が入らない。意図ではないとみられる
- 四麻の年別シートの「今月参加済み」は、月の3日から末日の前日までを見ている（`EOMONTH(TODAY(),-1)+3` と `< EOMONTH(TODAY(),0)`）。`sandbox` の同じ式は1日からなので、意図ではないとみられる
- プレイヤー名（ニックネーム）でまとめているので、名前を変えると別人として数えられる。Web サービスでは雀魂のアカウント ID でまとめ、表示には最新の名前を使うのがよい
- 対局は深夜0時をまたぐことが多い。月や年での区切りに、日付の境目（0時か、配信の区切りか）をどうするか決める

## PaifuImporter の詳細
- CommonJS。依存は `protobufjs` / `ws` / `request-promise` / `uuid@3` など（古い。更新はタスクで検討）
- 認証: `env.js`（gitignore 済み）から `URL_BASE` / `ACCESS_TOKEN` / `PREFERRED_SERVER` / `OAUTH_TYPE` を読む
- 入力: `input/` の牌譜URL一覧（ファイル名は `getPaifu.js` にハードコード）
- 出力: `output/YYYY_MM_DD-hh_mm_ss_<ルール表示>.json`。`parse()` の結果は downloadlogs 由来の mjlog 形式（`ver: "2.3"`、`ref` は牌譜 uuid、`rule` など）
- 時刻は `TZ=Asia/Tokyo` 固定

## 雀魂の WebGL 版の通信
- 接続先は `wss://jpgs.mahjongsoul.com/gateway`。ログイン後に `jpgsbk.mahjongsoul.com/gateway` も張る。最初に `.lq.Route.requestConnection` を送る
- 形式は従来どおり liqi（protobuf）。定義は WebGL 版の静的ファイルから作る
  - `bundle_info_so.majset` を展開すると、資産のパスごとに、入っているバンドルの番号が分かる。定義に要るのは2つ
    - `MyAssets/docs/proto_config.bytes`（平文の JSON）: サービスのメソッドと要求・応答の型名の一覧
    - Lua の定義ファイル（protoc-gen-lua の生成物）: 型ごとの項目の名前・番号・型。暗号化されていて、鍵は公開リポジトリに置かない
  - 2つを合わせて、protobufjs の JSON（旧来の liqi.json と同じ形）にする。具体は `docs/local/017-liqi-notes.md`
  - Web サービスでは、雀魂のバージョンと同じく `oauth2Auth` が `err=151` のときだけ作り直して S3 に置く。使っている型の項目番号・型が変わっていたら採用せずに通知する（`docs/decisions.md` 2026-11-19「liqi の定義への追従」）
  - 旧クライアント（Laya 版）の経路（`version.json` → `resversion<ver>.json` → `liqi.json`）は、2026-11 時点で更新が止まっている。牌譜の型（`Record*`）とログインに使う型は WebGL 版と同じなので、比較用に残す
  - こちらから送る要求では、repeated の数値を packed にしない（ゲームと揃える）。サーバーは packed で返す
- `client_version_string` は `WebGL_2022-0.16.280` の形式。雀魂の更新でバージョンが上がり、古いバージョンのままだと `oauth2Auth` が `err=151` になる（2026-11-19 に `0.16.287` を確認）
- 雀魂のバージョンは、ブラウザなしで静的ファイルから得られる。ログインで送る値は3つ
  - `client_version.resource`: `appstatic.mahjongsoul.com/v4/jp/resources/ab/WebGL/ASTC/bundle_info_so.majset`（UnityFS。LZ4 で圧縮）を展開し、`u6v_td1bd8bb002s_<20桁の16進>` という名前を探す。同じ場所からそのファイル（約1KB、UnityFS）を取って展開すると、`{"version":"0.16.287","platform":"WebGL"}` が入っている。名前の前半はバージョンが変わっても同じで、後半のハッシュだけが変わる（11/16 と 11/19 で確認）
  - `client_version_string`: `WebGL_2022-` に `resource` を付けたもの。前半の `WebGL_2022-` は固定とみている（出どころは未確認）
  - `client_version.package`: `https://game.mahjongsoul.com/` の `window.__webglProductVersion`（`4.0.18`）
  - 静的ファイルには、ゲームと同じようにランダムな `randv` クエリを付ける。`bundle_hash.txt`（40桁）は `bundle_info_so.majset` の SHA-1・MD5 ではなかった。何のハッシュかは未確認
  - Web サービスでは、前回の値を保存して使い、`oauth2Auth` が `err=151` のときだけ取り直して、ログインを1回だけやり直す（`docs/decisions.md` 2026-11-19「雀魂のバージョンへの追従」）
  - 旧クライアント（Laya 版）の `version.json` は `0.11.x` の系列で、WebGL 版の雀魂のバージョンとは別物
- ログインの流れ
  1. ブラウザ側で Yostar の SDK が HTTP API（`jp-sdk-api.yostarplat.com`。`/user/quick-login` など）を呼び、`UserInfo.ID`（11文字）と `UserInfo.Token`（40文字）を得る。値はログインのたびに同じだった。HTTP の要求には、`authorization` ヘッダーとして JSON（`Head`: 地域・PID・端末 ID・UID・Token・時刻など。`Sign`: 32文字）が付いている
  2. `jpgs` に接続して `Route.requestConnection`（`type=1`、`route_id="jp-1"`、**項目6 = `"Web"`**）を送り、`Route.heartbeat` を定期的に送る。項目6は旧クライアントの liqi.json の定義になく、WebGL 版の定義では `platform`（文字列）。これがないと `oauth2Auth` が `err=151` になる
  3. `oauth2Auth`（`type=21`、`code`=Token、`uid`=ID）→ `access_token`（36文字。毎回変わる）→ `oauth2Check` → `oauth2Login`（`client_version: {resource, package}`、`tag="jp"` など）
  4. 2本目の接続 `jpgsbk` では、`requestConnection`（`type=2`、`route_id="jp-2"`、項目6 = `"Web"`）→ `prepareLogin`（`access_token`）を送る
  - Node だけでも、保存した `code` / `uid` と項目6で、ログインから牌譜の取得まで通る。Yostar の HTTP API を Node から呼ぶ必要はない
  - Yostar の Token は端末ごとに管理されている（`/user/device-list`・`/user/remove-device`）。期限切れ（`100403`）になることもある。有効期間は計測していない（取得から 3.8 日は通った。`docs/decisions.md` 2026-11-30「認証情報の有効期間は計測しない」）
  - WebGL 版は、旧クライアントの liqi.json にない項目を送る（`oauth2Login` の `device` の中の `device_id` など）。WebGL 版の定義には載っていて、記録済みの要求はすべてバイト単位で再現できた
- 他人を指定できる主な要求: `searchAccountByEid`（表示 ID → 内部 ID）、`fetchAccountInfoExtra(account_id, category, type)`（`category` 1=四麻/2=三麻、`type` 1=段位戦/2=友人戦。最新50件、2024-08 ごろ以降）
  - `fetchAccountInfoExtra` は、件数が50件に届かなくても 2024-08 ごろより前の記録を返さない（2026-11-20 に、本人の牌譜画面と比べて確認）。本人の一覧（`fetchGameRecordList` / `fetchNextGameRecordList`。相手を指定できない）は、それより前まで遡れる。新しい主催者の過去分は、今は取り込まない（`docs/decisions.md` 2026-11-30「新しい主催者の過去分は取り込まない」）

## 既知の注意点
- 雀魂側のプロトコル・バージョン変更で動かなくなりうる（`majsoul.js` は 2024-11 の修正が最後）
- `getPaifu.js` はグローバル変数の暗黙宣言が多い（`paifuURLs`, `uuids` など）
