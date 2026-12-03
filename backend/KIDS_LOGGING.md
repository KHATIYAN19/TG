# Kids store logging

Everything important in the kids store is written as **one JSON line** by `services/kids/logger.js`.

* Always printed to the console. On Cloud Run that reaches Cloud Logging by itself (Grafana can read it with the
  *Google Cloud Logging* data source; filter `jsonPayload.service="kids"`).
* If `KIDS_LOKI_URL` is set, lines are also pushed to **Grafana Loki** in batches (every 2 s), never blocking a request.

## Environment

| Variable | Meaning |
|---|---|
| `KIDS_LOKI_URL` | Loki URL, e.g. `https://logs-prod-012.grafana.net` (`/loki/api/v1/push` is added if missing) |
| `KIDS_LOKI_USER` / `KIDS_LOKI_TOKEN` | Grafana Cloud instance ID and an access policy token with `logs:write` |
| `KIDS_LOG_LEVEL` | `debug`, `info` (default), `warn` or `error` |
| `KIDS_LOG_ENV` | Value of the `env` label (default `NODE_ENV`) |

Mail service keys (chosen in admin Settings > Email): Amazon SES `AMAZON_ACCESS_KEY_ID`, `AMAZON_SECRET_ACCESS_KEY`,
`AMAZON_REGION`; Resend `RESEND_API_KEY`; Mailtrap `MAILTRAP_TOKEN`.

Loki labels (indexed): `service="kids"`, `env`, `level`, `event`. Everything else is inside the JSON line (use `| json`).

## Privacy

Passwords, codes (OTP), tokens, keys and cookies are **never** written (`[hidden]`). Emails appear only as
`emailMasked` (`j***@gmail.com`) plus `who`, a short hash, so you can follow one person across events without
knowing who they are. Every request line has `requestId` (also returned to the browser as `X-Request-Id`), and it is
added to every event that request causes.

## Events

**Sign-up / login funnel** (`who` links them)
`signup_started` > `otp_created` > `otp_mail_sent` or `otp_mail_failed` > `otp_verified` / `otp_verify_failed` / `otp_verify_expired` > `signup_completed`.
Also: `otp_not_sent` (no account behind a reset), `otp_rate_limited`, `otp_resend_refused` (cooldown, limit or expired),
`signup_duplicate`, `login_ok` (`method`), `login_failed` (`reason`), `login_code_required`, `login_blocked_account`,
`password_reset_requested`, `password_reset_done`, `password_changed`, `password_change_failed`, `google_token_invalid`.

**Email** `mail_sent`, `mail_failed` (`provider`, `problem`, `error`, `ms`, `willTry`), `mail_retry_scheduled`, `mail_gave_up`,
`order_mail_done`, `order_mail_retry`, `order_mail_gave_up`, `order_mail_too_big`, `mail_queue_unavailable`, `mail_test_sent`, `mail_test_failed`.

**Payments** `payment_created`, `payment_create_failed`, `payment_paid`, `payment_failed` (`reason`), `payment_check_failed`,
`payment_currency_mismatch`, `payment_after_cancel`, `payment_duplicate`, `checkout_free_order`,
`webhook_received`, `webhook_bad_signature`, `webhook_secret_missing`, `webhook_failed`.

**Storage** `storage_upload_target`, `storage_upload_buffer`, `storage_upload_file`, `storage_delete`, `storage_failed` (`op`, `provider`, `key`),
`storage_check_failed`, `storage_provider_missing`, `download_file_missing`.

**Other** `http_request` (all non-GET, every 4xx/5xx, slow GETs), `request_refused` (4xx with `code`), `request_failed`,
`request_crashed` (500 with stack), `settings_changed`.

## Grafana queries (LogQL)

```logql
# Every error in the kids store
{service="kids", level="error"} | json

# Why a customer's code never came: follow one person (use the `who` from any of their lines)
{service="kids"} | json | who="831f6494ad6b"

# Codes that failed to send, with the reason
{service="kids", event="otp_mail_failed"} | json | line_format "{{.emailMasked}} {{.provider}} {{.error}}"

# Signup funnel, per hour
sum by (event) (count_over_time({service="kids", event=~"signup_started|otp_mail_sent|otp_verified|signup_completed"}[1h]))

# Who started sign-up (compare with the completed list)
{service="kids", event="signup_started"} | json | line_format "{{.who}} {{.emailMasked}}"
{service="kids", event="signup_completed"} | json | line_format "{{.who}}"

# Sign-ups stuck on a wrong or expired code
{service="kids", event=~"otp_verify_failed|otp_verify_expired"} | json

# Payment problems
{service="kids", event=~"payment_failed|payment_create_failed|payment_check_failed|webhook_.*"} | json

# A payment's whole story
{service="kids"} | json | orderId="KID_xxx"

# Email failures by provider
sum by (provider) (count_over_time({service="kids", event="mail_failed"} | json [1h]))
```

Suggested alerts: `otp_mail_failed` more than 3 in 10 min; any `payment_create_failed`, `webhook_bad_signature`,
`mail_gave_up` or `request_crashed`; `storage_failed` more than 5 in 10 min.
