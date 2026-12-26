import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, getReferral, logEvent, NewEvent } from "./api";
import { EventButtons } from "./EventButtons";
import { EVENT_LABELS, formatDate } from "./labels";

/** The open part of a row: history, note and the buttons to log what happened. */
export function ReferralPanel({ id, onNotice }: { id: number; onNotice: (message: string | null) => void }) {
  const detail = useQuery({ queryKey: ["referral", id], queryFn: () => getReferral(id) });

  // useQueryClient gives access to the saved copies of loaded data.
  const queryClient = useQueryClient();
  // "Invalidate" marks the saved copies as out of date, so what is on screen reloads.
  const reload = () => queryClient.invalidateQueries();

  // useQuery reads. useMutation changes something, and only runs when you call save.mutate().
  const save = useMutation({
    mutationFn: ({ version, event }: { version: number; event: NewEvent }) => logEvent(id, version, event),
    onMutate: () => onNotice(null),
    onSuccess: (updated) => {
      onNotice(
        updated.nextCheckOn
          ? `Saved. ${updated.patientName}: next check ${formatDate(updated.nextCheckOn)}.`
          : `Saved. ${updated.patientName} is closed.`,
      );
      return reload(); // returning it keeps the buttons disabled until the list is fresh
    },
    onError: (error) => {
      // 409: someone else logged something first, so what we are looking at is old.
      if (error instanceof ApiError && error.status === 409) {
        const name = detail.data?.patientName ?? "this referral";
        onNotice(`Not saved: someone else just updated ${name}. The list is now up to date. If ${name} is still on it, check the history before trying again.`);
        return reload();
      }
    },
  });

  const log = (version: number, event: NewEvent) => {
    // The buttons are disabled only once React redraws. A fast double click can
    // get in before that, so also check whether a save is already running.
    if (queryClient.isMutating() === 0) save.mutate({ version, event });
  };

  if (detail.isPending) return <p className="panel">Loading…</p>;
  if (!detail.data) {
    return (
      <div role="alert" className="panel error">
        <p>{detail.error?.message}</p>
        <button onClick={() => detail.refetch()}>Try again</button>
      </div>
    );
  }

  const { version, events, note } = detail.data;
  const is409 = save.error instanceof ApiError && save.error.status === 409;
  return (
    <div className="panel">
      <h3>What happened?</h3>
      {/* A new version means something was logged. Changing the key starts the buttons afresh. */}
      <EventButtons key={version} disabled={save.isPending} onLog={(event) => log(version, event)} />
      {save.error && !is409 && <p role="alert" className="error">Not saved: {save.error.message}</p>}

      <h3>History</h3>
      <ol aria-label="History">
        {events.map((e) => (
          <li key={e.id}>{formatDate(e.happenedOn)}: {EVENT_LABELS[e.type] ?? e.type}</li>
        ))}
      </ol>

      <h3>Note for the patient's file</h3>
      <pre>{note}</pre>
    </div>
  );
}
