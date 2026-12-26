import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { getWorklist, Referral } from "./api";
import { formatDate, STATUS_LABELS } from "./labels";
import { ReferralPanel } from "./ReferralPanel";

export function TodayScreen() {
  // useQuery loads data and remembers it under the name in queryKey. When the
  // answer arrives, React runs this function again with `data` filled in.
  // It also reloads when you come back to the browser tab.
  const worklist = useQuery({ queryKey: ["worklist"], queryFn: getWorklist });

  // useState gives the current value and a function to change it. An ordinary
  // variable would be reset every time React runs this function again.
  const [openId, setOpenId] = useState<number | null>(null);

  // The message after saving lives here, not in the row, because the row
  // usually leaves the list and would take the message with it.
  const [notice, setNotice] = useState<string | null>(null);

  if (worklist.isPending) return <main><p role="status">Loading today's list…</p></main>;

  if (!worklist.data) {
    return (
      <main>
        <div role="alert" className="error">
          <p>{worklist.error?.message}</p>
          <button onClick={() => worklist.refetch()}>Try again</button>
        </div>
      </main>
    );
  }

  const { today, counts, offices } = worklist.data;
  return (
    <main>
      <h1>Today</h1>
      <p>{formatDate(today)}</p>

      <ul className="counts" aria-label="Counts">
        <li><strong>{counts.due}</strong> to follow up</li>
        <li><strong>{counts.urgent}</strong> urgent</li>
        <li><strong>{counts.open}</strong> open in total</li>
      </ul>

      {/* role="status" makes screen readers announce the message when it changes. */}
      <p role="status" className="notice">{notice}</p>
      {/* A reload failed, but the last list is still useful. Say that it may be old. */}
      {worklist.isError && (
        <p role="alert" className="error">This list may be out of date. {worklist.error.message}</p>
      )}

      {offices.length === 0 && <p>Nothing to follow up today.</p>}

      {offices.map(({ office, referrals }) => (
        // `key` tells React which item is which when the list changes.
        <section key={office.id} aria-label={office.name}>
          <h2>{office.name} <a href={`tel:${office.phone}`}>{office.phone}</a></h2>
          <ul className="referrals">
            {referrals.map((r) => (
              <li key={r.id}>
                <RowButton referral={r} isOpen={openId === r.id} onClick={() => setOpenId(openId === r.id ? null : r.id)} />
                {openId === r.id && <ReferralPanel id={r.id} onNotice={setNotice} />}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  );
}

/** Values passed into a component, like these, are called props. */
function RowButton({ referral, isOpen, onClick }: { referral: Referral; isOpen: boolean; onClick: () => void }) {
  return (
    <button className="row" aria-expanded={isOpen} onClick={onClick}>
      <span className="row-title">
        {referral.isUrgent && <span className="urgent">Urgent</span>}
        <strong>{referral.patientName}</strong> {referral.reason}
      </span>
      <span>{referral.nextCheckReason}</span>
      <small>
        {STATUS_LABELS[referral.status]} · due {referral.nextCheckOn && formatDate(referral.nextCheckOn)}
      </small>
    </button>
  );
}
