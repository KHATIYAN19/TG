import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";

import { adminGet, adminSend } from "../../api/client.js";
import { useFetch } from "../../hooks/useFetch.js";
import { usePermissions } from "../usePermissions.js";
import { useOptions } from "../useOptions.js";
import SessionForm from "../sessions/SessionForm.jsx";
import { changesBetween, slotsRequest, emptyForm, formFrom } from "../sessions/formModel.js";
import { canEditSession } from "../sessions/sessionActions.jsx";
import { Empty, LinkBtn, Loaded, PageHeader } from "../ui/kit.jsx";
import { useToast } from "../ui/Toast.jsx";

export default function SessionFormPage() {
  const { id } = useParams();
  return id ? <EditSession key={id} id={id} /> : <NewSession />;
}

function NewSession() {
  const { me } = usePermissions();
  const navigate = useNavigate();
  const toast = useToast();
  const [search] = useSearchParams();
  const preset = /^[a-f0-9]{24}$/i.test(search.get("hostId") || "") ? search.get("hostId") : "";
  const hostId = preset === me.id ? "" : preset;
  const options = useOptions();

  const submit = async (form) => {
    const { batch, body } = slotsRequest(form);
    const result = await adminSend("POST", `/guidance-sessions${batch ? "/batch" : ""}`, {
      ...body, publish: form.publish, ...(form.hostId ? { hostId: form.hostId } : {}),
    });
    if (!batch) {
      toast("Slot created.");
      navigate(`/admin/sessions/${result.session.id}`, { replace: true });
    } else {
      toast(`${result.created} slots created.`);
      navigate(`/admin/users/${form.hostId || me.id}/sessions`, { replace: true });
    }
  };

  return (
    <div className="mx-auto grid w-full max-w-4xl gap-5">
      <PageHeader title="Add slots" subtitle="One slot is for one student. Create one or many at once." back={{ to: hostId ? `/admin/users/${hostId}/sessions` : "/admin/sessions", label: "Back to sessions" }} />
      <p className="text-sm text-muted">The guide must have a CA record first: <Link className="link" to={hostId ? `/admin/users/${hostId}/guide-record` : "/admin/guide-record"}>{hostId ? "open this guide's record" : "open your record"}</Link>.</p>
      <Loaded query={options}>
        {(data) => (
          <SessionForm
            mode="create" asAdmin me={me} options={data} initial={{ ...emptyForm(), hostId }}
            publishLabel="Publish now" publishHint="Otherwise saved as drafts. Publishing needs a meeting link."
            submitLabel={(f) => `${f.publish ? "Publish" : "Save"} ${f.dates.length > 1 ? `${f.dates.length} slots` : "slot"}`}
            submit={submit} onCancel={() => navigate(-1)}
          />
        )}
      </Loaded>
    </div>
  );
}

function EditSession({ id }) {
  const { me } = usePermissions();
  const navigate = useNavigate();
  const toast = useToast();
  const options = useOptions();
  const query = useFetch(() => adminGet(`/guidance-sessions/${id}`), `edit-${id}`);
  const back = `/admin/sessions/${id}`;

  return (
    <div className="mx-auto grid w-full max-w-4xl gap-5">
      <PageHeader title="Edit session" back={{ to: back, label: "Back to session" }} />
      <Loaded query={options}>
        {(choices) => (
          <Loaded query={query}>
            {({ session }) => {
              if (!canEditSession(session)) {
                return <Empty title="This session can't be edited"><LinkBtn to={back}>View it</LinkBtn></Empty>;
              }
              const original = formFrom(session);
              return (
                <SessionForm
                  key={session.revision} mode="edit" me={me} options={choices} initial={original}
                  submitLabel={() => "Save changes"} onCancel={() => navigate(back)}
                  submit={async (form) => {
                    const changes = changesBetween(original, form);
                    if (Object.keys(changes).length) {
                      await adminSend("PATCH", `/guidance-sessions/${id}`, { ...changes, revision: session.revision });
                      toast("Changes saved.");
                    }
                    navigate(back, { replace: true });
                  }}
                />
              );
            }}
          </Loaded>
        )}
      </Loaded>
    </div>
  );
}
