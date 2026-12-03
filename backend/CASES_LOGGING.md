# Target Trek Cases logging

The cases store writes **one JSON line per event** with `service="cases"`, using the same logger and the same Grafana Loki
push as the kids store (`services/kids/logger.js`, wrapper `services/caseFiles/logger.js`). Setup, privacy rules (emails are
masked, secrets are `[hidden]`) and the environment variables are in `KIDS_LOGGING.md`:
`KIDS_LOKI_URL`, `KIDS_LOKI_USER`, `KIDS_LOKI_TOKEN` (or `GRAFANA_LOKI_*`), `KIDS_LOG_LEVEL`, `KIDS_LOG_ENV`.
On Cloud Run the lines also reach Cloud Logging by themselves (filter `jsonPayload.service="cases"`).

Loki labels: `service="cases"`, `env`, `level`, `event`. Everything else is inside the line (`| json`).

## Events

**Orders and payments** `order_created`, `order_create_failed`, `payment_paid`, `payment_failed` (`reason`), `payment_check_failed`,
`webhook_received`, `webhook_bad_signature`, `webhook_secret_missing`, `webhook_failed`.

**Email** `mail_sent` (`provider`, `messageId`, `attachments`, `tries`, `fellBackFrom`), `mail_failed` (one per refused try: `provider`,
`attempt`, `problem`, `error`), `mail_falling_back`, `mail_sent_without_pdfs` (`reason`), `mail_attach_failed`, `order_mail_done`,
`order_mail_retry` (`nextTryAt`), `order_mail_gave_up`, `mail_log_failed`, `mail_history_imported`, `mail_settings_unreadable`,
`admin_mail_retry`, `admin_mail_purged`.
`kind` is `auto` (after payment), `admin`, `gift`, `test` or `retry`.

**Downloads** `download_link_created`, `download_failed`, `media_failed`.

**Storage** `storage_upload_target`, `storage_upload_buffer`, `storage_delete`, `storage_failed` (`op`, `provider`, `key`),
`storage_check_failed`, `storage_provider_missing`, `image_upload_failed`.

**File moves** `migration_planned`, `migration_started`, `migration_item_done` (`bytes`, `ms`), `migration_item_failed`,
`migration_finished`, `migration_stopped`, `migration_cancelled`, `migration_resumed`, `migration_crashed`, `migration_rolled_back`,
`migration_undo_failed`, `migration_source_not_deleted`, `admin_move_action`.

**Other** `http_request` (all non-GET, every 4xx/5xx and slow GETs under `/api/case-files` and `/api/admin/case-files`),
`settings_changed` (`what`: `case_storage` or `case_mail`, with `from`, `to`, `by`), `admin_action_failed`.

## Grafana queries (LogQL)

```logql
# Every error in the cases store
{service="cases", level="error"} | json

# A payment's whole story, from checkout to the email
{service="cases"} | json | orderId="CASE_xxx"

# Emails that were refused, with the service and the reason
{service="cases", event="mail_failed"} | json | line_format "{{.orderId}} {{.provider}} {{.problem}} {{.error}}"

# Paid orders whose email went without the PDFs
{service="cases", event="mail_sent_without_pdfs"} | json

# Storage trouble by storage
sum by (provider) (count_over_time({service="cases", event="storage_failed"} | json [1h]))

# A file move, step by step
{service="cases", event=~"migration_.*"} | json | jobId="<id from the Storage tab>"
```

Suggested alerts: any `webhook_bad_signature` or `order_mail_gave_up`; `mail_failed` more than 5 in 10 min;
`storage_failed` more than 5 in 10 min; any `migration_item_failed`; `payment_paid` with no `order_mail_done` for the same
`orderId` within 15 min.
