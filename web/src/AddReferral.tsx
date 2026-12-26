import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FormEvent, ReactNode, useState } from "react";
import { ApiError, createReferral, getOffices } from "./api";
import { savedMessage } from "./labels";

export function AddReferral({ onNotice }: { onNotice: (message: string | null) => void }) {
  const queryClient = useQueryClient();
  const offices = useQuery({ queryKey: ["offices"], queryFn: getOffices });
  const [officeId, setOfficeId] = useState("");
  // Changing a component's key makes React throw it away and start a new one.
  // Adding 1 after each save is a simple way to empty the whole form.
  const [formNumber, setFormNumber] = useState(1);

  const save = useMutation({
    mutationFn: createReferral,
    onMutate: () => onNotice(null),
    onSuccess: (created) => {
      onNotice(savedMessage(created));
      setOfficeId("");
      setFormNumber((n) => n + 1);
      return queryClient.invalidateQueries(); // the lists are out of date now
    },
  });

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); // stop the browser from reloading the page
    if (queryClient.isMutating() > 0) return; // a second click before the button is disabled
    const form = new FormData(e.currentTarget);
    const value = (name: string) => String(form.get(name) ?? "");
    save.mutate({
      patientName: value("patientName"),
      // Leave empty fields out. The API uses today for sentOn, and reports a missing office.
      officeId: officeId ? Number(officeId) : undefined,
      reason: value("reason"),
      isUrgent: form.has("isUrgent"),
      sentOn: value("sentOn") || undefined,
      clinicVisitOn: value("clinicVisitOn") || undefined,
    });
  };

  if (offices.isPending) return <p>Loading…</p>;
  if (!offices.data) {
    return (
      <div role="alert" className="error">
        <p>{offices.error?.message}</p>
        <button onClick={() => offices.refetch()}>Try again</button>
      </div>
    );
  }

  const errors = save.error instanceof ApiError ? save.error.fields : {};
  const office = offices.data.offices.find((o) => String(o.id) === officeId);
  /** What makes a field show its error, and tells screen readers about it. */
  const invalid = (name: string) =>
    errors[name] ? { "aria-invalid": true, "aria-describedby": `${name}-error` } : {};

  return (
    <>
      <h1>Add referral</h1>
      {/* noValidate: the API checks the fields, so its messages are the only ones. */}
      <form key={formNumber} className="add" aria-label="Add referral" onSubmit={submit} noValidate>
        <Field label="Patient name" name="patientName" error={errors.patientName}>
          <input id="patientName" name="patientName" autoComplete="off" autoFocus {...invalid("patientName")} />
        </Field>
        <Field
          label="Office"
          name="officeId"
          error={errors.officeId}
          hint={office?.isFamilyDoctor ? "Family doctor: report only, so this is saved as closed." : undefined}
        >
          <select id="officeId" value={officeId} onChange={(e) => setOfficeId(e.target.value)} {...invalid("officeId")}>
            <option value="">Choose an office</option>
            {offices.data.offices.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </Field>
        <Field label="Reason" name="reason" error={errors.reason}>
          <input id="reason" name="reason" autoComplete="off" {...invalid("reason")} />
        </Field>
        <label><input type="checkbox" name="isUrgent" /> Urgent</label>
        <Field label="Fax sent on" name="sentOn" error={errors.sentOn} hint="Leave empty for today.">
          <input id="sentOn" name="sentOn" type="date" {...invalid("sentOn")} />
        </Field>
        <Field label="Patient's next visit here" name="clinicVisitOn" error={errors.clinicVisitOn} hint="Leave empty if none is booked.">
          <input id="clinicVisitOn" name="clinicVisitOn" type="date" {...invalid("clinicVisitOn")} />
        </Field>

        {save.error && (
          <p role="alert" className="error">
            {Object.keys(errors).length > 0 ? "Not saved. Fix the fields marked above." : `Not saved: ${save.error.message}`}
          </p>
        )}
        <button type="submit" disabled={save.isPending}>Add referral</button>
      </form>
    </>
  );
}

/** A label, its input (`children` is whatever is put between the tags), a hint and an error. */
function Field({ label, name, error, hint, children }: {
  label: string; name: string; error?: string; hint?: string; children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={name}>{label}</label>
      {children}
      {hint && <small>{hint}</small>}
      {error && <small id={`${name}-error`} className="error">{error}</small>}
    </div>
  );
}
