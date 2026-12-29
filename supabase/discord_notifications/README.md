# MINE+ Discord 通知（管理者向け）

## 変更内容

- イベント保存から通知先への直接送信を削除し、DB側に一本化。通常の投稿画面と Dot による公開で同じ処理が動きます。
- 公開時に非公開の通知キューへイベントIDを1件登録。公開前の下書き、通常編集、取消後の再公開では重複送信しません。
- バックグラウンドの Supabase Cron で送信。通知設定の不足・通信障害があってもイベントの公開は継続します。
- Discordの通知先URLは Vault にだけ保存します。ソース、SQLリテラル、ブラウザ、pg_net キューには置きません。
- 公開されるタイトル、カテゴリ、場所、日程、MINE+詳細ページURLのみを送信。メンションは無効です。

## 適用順序（未適用）

1. Discord の対象サーバー／チャンネルの「連携サービス」から、既存の Webhook を削除・失効させ、新しい Webhook を作ります。**新しい URL はチャットや GitHub に貼らないでください。** 公開リポジトリの履歴や旧ブラウザキャッシュに以前の認証情報が残るため、コード削除だけでは安全になりません。
2. このブランチのアプリ修正をレビュー・本番反映します。既存の Vercel の通知用環境変数を新しいURLに更新する必要はありません。旧変数は利用されなくなるため、反映後に削除できます。
3. Supabase Dashboard で Vault の名前 `MINEPLUS_DISCORD_WEBHOOK_URL` に新しい URL を直接保存します。値は公開しないでください。Vault の画面を使用し、SQLリテラルに URL を書かないことを推奨します。値は `https://discord.com/api/webhooks/…` の新しい標準 URL（追加のクエリーパラメーターなし）。
4. Supabase の拡張機能 HTTP と pg_cron を有効化します（2026年12月29日時点で対象プロジェクトは利用可能・未有効）。`01_install.sql` はこれらの有効化と、非公開キュー、トリガー、送信ワーカーを作成します。DB 管理者権限でレビューして適用します。既存イベントのデータは変更しません。既存の直接Discord送信トリガーを置換します。
5. Data API の公開スキーマに `mineplus_private`、`vault`、`extensions`、`cron`、`net` が含まれないことを確認します。Vault の秘密値や pg_net のリクエスト内容を照会して表示しないでください。
6. 認証情報を出力しない確認クエリを実行します。

```sql
select exists (
  select 1 from vault.secrets where name = 'MINEPLUS_DISCORD_WEBHOOK_URL'
) as notification_secret_exists;

select
  has_schema_privilege('anon', 'mineplus_private', 'USAGE') as anon_access,
  has_schema_privilege('authenticated', 'mineplus_private', 'USAGE') as authenticated_access,
  has_table_privilege('authenticated',
    'mineplus_private.discord_notification_jobs', 'SELECT') as authenticated_queue_read;
-- 期待値：secret_exists = true、3つのアクセス権 = false
```

7. Cron を **管理者が承認した後** に有効化します。ワーカーは毎分最大4件を処理します。初回送信時だけ、Cron 実行履歴と Discord の対象チャンネルを確認して通知形式を検証します。`02_enable.sql` を実行します。
8. 以前に失敗した4件は **対象と未送信が確認できたものだけ** 、個別の承認済みイベント ID に限定してキューへ登録します。既存レコードの一括再送は行いません。

```sql
-- 下記はプレースホルダーです。実際の承認済み ID に置換してから実行。
insert into mineplus_private.discord_notification_jobs (event_id)
select id from public.events
where id = '<approved_event_uuid>'::uuid and status = 'published'
on conflict (event_id) do nothing;
```

## 確認・障害時の運用

```sql
select event_id, state, attempts, http_status, discord_message_id,
       enqueued_at, claimed_at, completed_at
from mineplus_private.discord_notification_jobs
order by enqueued_at desc limit 20;

-- 作成した Cron の稼働結果（生のURL、Webhook、レスポンス本文なし）
select status, start_time, end_time
from cron.job_run_details
where jobid = (select jobid from cron.job where jobname = 'mineplus-discord-notifications')
order by start_time desc limit 10;
```

- `pending`: 受付済み。Vault が未設定の間も残ります。
- `sending`: 送信直前に処理済み印をコミットしています。長く残る場合はクラッシュ等の可能性があり、送信済みかを Discord 側で確認します。
- `sent`: Discord が成功ステータスを返しました。再送しません。
- `rejected`: 明確なHTTP 4xx拒否（408を除く）。原因を解消後、未送信と確認された対象のみ手動再送してください。
- `unknown`: タイムアウト、通信障害、5xxなどで送信結果が不明です。**自動再送しません。** Discord側で対象の詳細リンクを確認したうえで管理者判断で再送します。
- `skipped`: イベントが送信時点で公開状態でなかったため送信しません。

```sql
-- 要確認：失敗の原因が解消済みで、その通知が確実に未送信と確認済みの1件のみ。
update mineplus_private.discord_notification_jobs
set state='pending', completed_at=null
where event_id='<approved_event_uuid>'::uuid and state='rejected';
```

一時停止は `select cron.unschedule('mineplus-discord-notifications');`。キューとイベントのデータは保持します。送信結果不明時に一括リセットしないこと。DB と外部 Discord 間に厳密な exactly-once 配信は保証できないため、重複防止を優先しています。

## テスト

`03_payload_smoke_test.sql` は隔離した開発DB用です（本番未実行）。実データを送らず、本文・JST・イベントリンク・メンション抑制・アクセス権の確認を行います。DBワーカーの送信・停止・再送・同時実行についても隔離環境で検証してから本番反映してください。

参考： [Vault](https://supabase.com/docs/guides/database/vault) / [HTTP拡張](https://supabase.com/docs/guides/database/extensions/http) / [Cron](https://supabase.com/docs/guides/cron) / [Discord Webhooks](https://docs.discord.com/developers/resources/webhook)
