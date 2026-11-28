# 035 認証情報の取り直しの手順を一か所にまとめる

状態: done / 依存: 009（暫定方針）

## 目的
システム用の雀魂アカウントの認証情報（`code` / `uid`）が切れたときの復旧手順が、手元の道具（`local/probe/`）、`docs/local/006-collector-notes.md`、`docs/deploy.md` に分かれていて、通して読める場所がない。切れたときに迷わず戻せるよう、気づき方・切り分け・取り直し・反映・確認を一つの手順にする。

## 読むべき資料
- `docs/tasks/009-credential-lifetime.md`（メモ）
- `docs/deploy.md`「雀魂の認証情報と定義の鍵」
- `docs/collector.md`
- `docs/local/006-collector-notes.md`、`docs/local/006-l2-verification-notes.md`

## 作業範囲
- `docs/deploy.md` に「雀魂の認証情報の取り直し」の節を作る（公開してよい要旨）
- 手元の道具の具体的なコマンドは `docs/local/` に書く
- `docs/collector.md` から新しい節を指す
- 雀魂のサーバーへの試行はしない（今の認証情報は切れていない）

## 完了条件
- 認証情報が切れたとき、`docs/deploy.md` の節と、そこから指す `docs/local/` のメモだけで復旧できる

## メモ
### 2026-11-29
- `docs/deploy.md`「雀魂の認証情報の取り直し」を作った。気づき方（ジョブの失敗とお知らせ、CloudWatch Logs の `[通知]`）、切り分け（通知の文言で、雀魂のバージョンのずれと認証情報を見分ける）、取り直し、反映（`secret.json` と SSM）、確認の順
- 具体のコマンドは `docs/local/035-cred-refresh-notes.md`
- 手元での確かめは、`local/probe/check-cred.js` ではなく回収の CLI（`candidates`）で行うことにした。CLI は雀魂のバージョンのずれを自動で直すので、11/19 のように、バージョンが古いせいで認証情報が切れたと見誤ることがない（`docs/decisions.md` 2026-11-29「認証情報の取り直しの手順」）
- 残り（009 の範囲）: 認証情報が切れたときに返るエラーの形はまだ分かっていない。実際に切れたら、このタスクの手順で戻し、エラーの形を 009 に記録する
