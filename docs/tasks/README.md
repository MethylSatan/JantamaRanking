# タスク一覧

セッション開始時はここで担当タスクを確認し、そのタスクファイルを開く。
状態: `todo`（未着手） / `doing`（作業中） / `done`（完了）

| # | タスク | 依存 | 状態 |
|---|---|---|---|
| [001](001-verify-current.md) | 現状コードの動作確認 | - | done |
| [002](002-gas-alternative.md) | GAS 依存をやめる方式の検討（008 で決着） | 001 | done |
| [003](003-import-gas-script.md) | GAS スクリプトとシートのサンプルをリポジトリに取り込む | - | done |
| [004](004-help-page.md) | 利用者向けのヘルプページを書く（README から変更） | 013 | done |
| [005](005-paifu-collection-method.md) | 牌譜の回収方式の検討 | 001 | done |
| [006](006-collect-by-operator-account.md) | システム用の雀魂アカウントでの牌譜回収ツールの実装 | 005、007、011、016、017 | done |
| [007](007-l2-login-investigation.md) | Node から直接ログインする方法（L2）の調査 | 005 | done |
| [008](008-web-service-design.md) | セルフサービスの Web サービスの構成検討 | 007 | done |
| [009](009-credential-lifetime.md) | システム用の雀魂アカウントの認証情報の有効期間と取り直し方（有効期間は計測しないと決定） | 007 | done |
| [010](010-aws-infra.md) | AWS 基盤（Terraform とデプロイ） | 008、011 | done |
| [011](011-lambda-majsoul-connectivity.md) | Lambda から雀魂に接続できるかの確認 | 007、008 | done |
| [012](012-ranking-rules.md) | 集計ルールの移植 | 003 | done |
| [013](013-web-ui.md) | Web サービスの画面と API（024〜028 に分割した親タスク） | 024〜028 | done |
| [014](014-x-login.md) | X ログインの調査（主催者への開放。Discord に決定） | - | done |
| [015](015-legacy-data-migration.md) | 旧方式の牌譜（Drive）の移行 | 012、013 | done |
| [016](016-client-version-tracking.md) | 雀魂のバージョンへの追従 | 011 | done |
| [017](017-liqi-definition-tracking.md) | liqi の定義への追従 | 016 | done |
| [018](018-new-host-history.md) | 新しい主催者の過去分の取り込み（現時点では対応しないと決定） | 006 | done |
| [019](019-language-and-ui-stack.md) | 言語と画面の技術の選び直し | 008、012 | done |
| [020](020-discord-login.md) | Discord ログインの接続 | 014 | done |
| [021](021-host-verification.md) | 主催者の本人確認（行わないと決定） | 020、022 | done |
| [022](022-authorization-design.md) | 権限の設計 | 020 | done |
| [023](023-open-to-hosts.md) | 主催者への開放（申請と承認、Host の付け外し、利用者の削除） | 013、022 | done |
| [024](024-api-foundation.md) | API の土台（認証・権限・ランキングの管理） | 020、022 | done |
| [025](025-refresh-and-import.md) | 候補の更新と取り込み（雀魂への要求） | 024、006、012 | done |
| [026](026-admin-ui.md) | 管理の画面 | 024、025 | done |
| [027](027-viewer-ui.md) | 閲覧者の画面 | 025、026 | done |
| [028](028-enable-daily-refresh.md) | 定期取得の有効化（有効にしないと決定） | 025 | done |
| [029](029-first-refresh-interval.md) | 初めての候補の更新が続けて受け付けられる（画面の二重押しだけ対応） | 025 | done |
| [030](030-chino-league-account.md) | ちのリーグに主催者の雀魂アカウントを指定し、新方式との間の欠けを確かめる | 015、031 | done |
| [031](031-account-without-display-id.md) | 雀魂アカウントを表示用 ID なしで指定できるようにする | 024、026 | done |
| [032](032-missed-games-warning.md) | 取りこぼしの警告を、主催者がリーグ以外の友人戦も打つ前提に直す | 025 | done |
| [033](033-first-refresh-interval-again.md) | 初めての候補の更新の間隔を見直す（023 から分けた） | 023 | done |
| [034](034-architecture-diagram.md) | 全体像の図を新しい方式に直す | 004 | done |
| [035](035-cred-refresh-procedure.md) | 認証情報の取り直しの手順を一か所にまとめる | 009 | done |
| [036](036-ui-redesign.md) | 画面の全面見直し（構成から作り直す。配色も） | 026、027、004 | done |
| [037](037-this-month-option.md) | 今月の参加をランキングごとの設定にする | 036 | done |
| [038](038-hide-candidates.md) | 候補を取り込み対象外にして一覧から隠す | 036 | done |
| [039](039-notyet-page.md) | 今月まだの人一覧を、メニューから開く別のページにする | 037 | done |
| [040](040-games-all-periods.md) | 対局のタブを全期間にし、下のタブを並べ替える | 036、039 | doing |

## 新しいタスクの作り方
- ファイル名は `NNN-短い名前.md`（連番）。この表にも行を足す
- 形式は他のタスクファイルと揃える: 目的 / 読むべき資料 / 作業範囲 / 完了条件 / メモ
- 「読むべき資料」には、そのタスクに必要な文書だけを挙げる
