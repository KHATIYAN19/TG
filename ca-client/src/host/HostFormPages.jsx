/* A guide creating (many at once) and editing slots. */
import { useNavigate, useParams } from "react-router-dom";

import { useFetch } from "../hooks/useFetch.js";
import { useAuth } from "../auth/AuthProvider.jsx";
import SessionForm from "../admin/sessions/SessionForm.jsx";
import { changesBetween, emptyForm, formFrom, slotsRequest } from "../admin/sessions/formModel.js";
import { useOptions } from "../admin/useOptions.js";
import { Empty, LinkBtn, Loaded, PageHeader, Section } from "../admin/ui/kit.jsx";
import { useToast } from "../admin/ui/Toast.jsx";
import { hostGet, hostSend } from "./hostApi.js";

export function HostNewPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const options = useOptions();
  const eligibility = useFetch(() => hostGet("/eligibility"), "eligibility-new");

  const submit = async (form) => {
    const { batch, body } = slotsRequest(form);
    const result = await hostSend("POST", `/guidance-sessions${batch ? "/batch" : ""}`, { ...body, submit: form.publish });
    const count = batch ? result.created : 1;
    toast(`${count} slot${count === 1 ? "" : "s"} created.`);
    navigate("/host", { replace: true });
  };

  return (
    <div className="mx-auto grid w-full max-w-4xl gap-5">
      <PageHeader title="Add slots" subtitle="Create one slot or many at once." back={{ to: "/host", label: "My slots" }} />
      <Loaded query={eligibility}>
        {(rules) => (!rules.canCreate ? (
          <Section>
            <Empty title="You can't add slots yet">
              <div className="grid justify-items-center gap-3">
                {rules.blockers.map((b) => <p key={b.code}>{b.message}</p>)}
                {rules.blockers.some((b) => b.code === "PROFILE_REQUIRED") && <LinkBtn to="/host/profile" variant="primary">Add my CA record</LinkBtn>}
              </div>
            </Empty>
          </Section>
        ) : (
          <Loaded query={options}>
            {(choices) => (
              <>
                <p className="text-sm text-muted">
                  {rules.remaining !== null && <>You can add {rules.remaining} more open slots. </>}
                  {rules.allowPaid ? `Highest price: ₹${rules.maxPriceInr}.` : "Your slots must be free for now: ask our team to allow paid slots."}
                </p>
                <SessionForm
                  mode="create" me={user} options={choices} initial={emptyForm()}
                  publishLabel={rules.requiresReview ? "Send for review now" : "Publish now"}
                  publishHint="Otherwise saved as drafts. A meeting link is needed to send or publish."
                  submitLabel={(f) => `${f.publish ? (rules.requiresReview ? "Submit" : "Publish") : "Save"} ${f.dates.length > 1 ? `${f.dates.length} slots` : "slot"}`}
                  submit={submit} onCancel={() => navigate("/host")}
                />
              </>
            )}
          </Loaded>
        ))}
      </Loaded>
    </div>
  );
}

export function HostEditPage() {
  const { id } = useParams();
  return <EditSlot key={id} id={id} />;
}

function EditSlot({ id }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const options = useOptions();
  const query = useFetch(() => hostGet(`/guidance-sessions/${id}`), `host-edit-${id}`);

  return (
    <div className="mx-auto grid w-full max-w-4xl gap-5">
      <PageHeader title="Edit slot" back={{ to: "/host", label: "My slots" }} />
      <Loaded query={options}>
        {(choices) => (
          <Loaded query={query}>
            {({ session }) => {
              if (!session.actions.edit) return <Empty title="This slot can't be edited"><LinkBtn to="/host">Back to my slots</LinkBtn></Empty>;
              const original = formFrom(session);
              return (
                <>
                  {session.state === "published" && <p className="rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-sm text-warn">Changing anything except the time or length may send this slot back for review. If a student has booked it, they are emailed about a new time or link.</p>}
                  <SessionForm
                    key={session.revision} mode="edit" me={user} options={choices} initial={original}
                    submitLabel={() => "Save changes"} onCancel={() => navigate("/host")}
                    submit={async (form) => {
                      const changes = changesBetween(original, form);
                      if (Object.keys(changes).length) {
                        await hostSend("PATCH", `/guidance-sessions/${id}`, { ...changes, revision: session.revision });
                        toast("Slot saved.");
                      }
                      navigate("/host", { replace: true });
                    }}
                  />
                </>
              );
            }}
          </Loaded>
        )}
      </Loaded>
    </div>
  );
}
