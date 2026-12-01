import { CheckCircle, DeviceMobile, EnvelopeSimple, IdentificationCard, User } from "@phosphor-icons/react";

import Panel from "./Panel.jsx";

const Verified = () => (
  <span className="inline-flex items-center gap-1 rounded-full bg-mint-soft px-2 py-0.5 text-xs font-extrabold text-success"><CheckCircle size={14} weight="fill" aria-hidden="true" /> Verified</span>
);

/* What the store knows about this account, as it was given. */
export default function AccountDetails({ user }) {
  const rows = [
    [User, "Full name", user.name],
    [EnvelopeSimple, "Email", user.email, user.emailVerifiedAt && <Verified />],
    [DeviceMobile, "Mobile number", user.mobile ? `${user.countryCode || "+91"} ${user.mobile}` : <span className="text-muted">Not added yet. We save it from your next order.</span>],
  ];

  return (
    <Panel title="My details" Icon={IdentificationCard}>
      <dl className="divide-y divide-line">
        {rows.map(([Icon, label, value, badge]) => (
          <div key={label} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-grape-soft text-primary"><Icon size={18} weight="duotone" aria-hidden="true" /></span>
            <div className="min-w-0 flex-1">
              <dt className="text-xs font-extrabold uppercase tracking-wide text-muted">{label}</dt>
              <dd className="flex flex-wrap items-center gap-x-2 break-words font-bold [overflow-wrap:anywhere]">{value}{badge}</dd>
            </div>
          </div>
        ))}
      </dl>
    </Panel>
  );
}
