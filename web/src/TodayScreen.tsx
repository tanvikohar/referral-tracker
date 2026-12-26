import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { getWorklist } from "./api";
import { formatDate } from "./labels";
import { ReferralRow } from "./ReferralRow";

export function TodayScreen({ onNotice }: { onNotice: (message: string | null) => void }) {
  // useQuery loads data and remembers it under the name in queryKey. When the
  // answer arrives, React runs this function again with `data` filled in.
  // It also reloads when you come back to the browser tab.
  const worklist = useQuery({ queryKey: ["worklist"], queryFn: getWorklist });

  // useState gives the current value and a function to change it. An ordinary
  // variable would be reset every time React runs this function again.
  const [openId, setOpenId] = useState<number | null>(null);

  if (worklist.isPending) return <p>Loading today's list…</p>;

  if (!worklist.data) {
    return (
      <div role="alert" className="error">
        <p>{worklist.error?.message}</p>
        <button onClick={() => worklist.refetch()}>Try again</button>
      </div>
    );
  }

  const { today, counts, offices } = worklist.data;
  return (
    <>
      <h1>Today</h1>
      <p>{formatDate(today)}</p>

      <ul className="counts" aria-label="Counts">
        <li><strong>{counts.due}</strong> to follow up</li>
        <li><strong>{counts.urgent}</strong> urgent</li>
        <li><strong>{counts.open}</strong> open in total</li>
      </ul>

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
              <ReferralRow
                key={r.id}
                referral={r}
                isOpen={openId === r.id}
                onToggle={() => setOpenId(openId === r.id ? null : r.id)}
                onNotice={onNotice}
              />
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
