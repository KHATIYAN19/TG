/* Which service sends the store's emails. Keys live in the server's environment and are never shown here. */
import { useState } from "react";

import { Select, Switch, TextField } from "../components/fields.jsx";
import { adminApi } from "../lib/api.js";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";
import { Badge } from "../ui/index.jsx";
import { Row } from "./layout.jsx";

const labelOf = (services, id) => services.find((s) => s.id === id)?.label || "the main site's setting";

export default function MailServiceSettings({ email, setEmail, saved, mail, logging, error }) {
  const [to, setTo] = useState("");
  const [testing, setTesting] = useState("");
  const [testError, setTestError] = useState("");
  const { services, serverChoice } = mail;
  const chosen = email.provider === "default" ? serverChoice : email.provider;
  const picked = services.find((s) => s.id === email.provider);
  const changed = email.provider !== saved.email.provider;

  const test = async (service) => {
    setTestError("");
    setTesting(service);
    try { await adminApi.testEmail({ service, to: to.trim() }); } catch (e) { setTestError(e.message || "The test failed."); } finally { setTesting(""); }
  };

  return (
    <>
      <Row title="Mail service" text="Every email of the store (login codes, receipts, shipping) is sent through this. Switching takes effect within seconds.">
        <Select label="Send emails through" value={email.provider} onChange={(provider) => setEmail({ provider })} error={error}
          options={[
            ["default", `Server default (${chosen === "platform" ? "main site's setting" : labelOf(services, serverChoice)})`],
            ...services.map((s) => [s.id, s.configured ? s.label : `${s.label} (not set up)`]),
            ["platform", "Same as the main site (/admin/mail)"],
          ]} />
        {picked && !picked.configured && <Alert>{picked.label} is not set up on this server. Add {picked.missing.join(", ")} to the server&apos;s environment first.</Alert>}
        {changed && picked?.configured && <p className="text-[13px] text-muted">Send a test below before saving, so a wrong key doesn&apos;t stop login codes.</p>}
        <Switch label="Try another service if this one fails" hint="Uses the other services that are set up, in turn, so one outage or limit doesn't stop emails." checked={email.fallback} onChange={(fallback) => setEmail({ fallback })} />
      </Row>
      <Row title="Services on this server" text="Their keys are set in the server's environment.">
        <TextField label="Send a test to" type="email" inputMode="email" autoCapitalize="none" value={to} onChange={setTo} placeholder="you@example.com" />
        {testError && <Alert>{testError}</Alert>}
        <ul className="space-y-2">
          {services.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{s.label}</span>
              <Badge tone={s.configured ? "green" : "gray"}>{s.configured ? "Set up" : "Not set up"}</Badge>
              {saved.email.provider === s.id && <Badge tone="blue">In use</Badge>}
              {!s.configured && s.missing.length > 0 && <span className="text-[13px] text-muted">needs {s.missing.join(", ")}</span>}
              {s.configured && <Button type="button" size="sm" variant="outline" disabled={!to.trim() || Boolean(testing)} onClick={() => test(s.id)}>{testing === s.id ? "Sending…" : "Send test"}</Button>}
            </li>
          ))}
        </ul>
      </Row>
      <Row title="Logs" text="Every email sent or failed, sign-up steps, payments and errors are written as JSON logs, with details for tracing a problem.">
        <p className="flex flex-wrap items-center gap-2">
          Grafana Loki: <Badge tone={logging.configured ? "green" : "amber"}>{logging.configured ? `Sending to ${logging.url}` : "Not set up: logs stay in the server console"}</Badge>
          <span className="text-[13px] text-muted">Level: {logging.level}</span>
        </p>
      </Row>
    </>
  );
}
