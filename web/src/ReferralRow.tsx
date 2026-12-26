import type { Office, Referral } from "./api";
import { formatDate, STATUS_LABELS } from "./labels";
import { ReferralPanel } from "./ReferralPanel";

/** Values passed into a component, like these, are called props. */
interface Props {
  referral: Referral & { office?: Office };
  isOpen: boolean;
  onToggle: () => void;
  onNotice: (message: string | null) => void;
}

/** One referral in a list. Click it to open the history, note and buttons. */
export function ReferralRow({ referral: r, isOpen, onToggle, onNotice }: Props) {
  return (
    <li>
      <button className="row" aria-expanded={isOpen} onClick={onToggle}>
        <span className="row-title">
          {r.isUrgent && <span className="urgent">Urgent</span>}
          <strong>{r.patientName}</strong> {r.reason}
        </span>
        {r.office && <span>{r.office.name}, {r.office.phone}</span>}
        {r.nextCheckReason && <span>{r.nextCheckReason}</span>}
        <small>
          {STATUS_LABELS[r.status]}
          {r.nextCheckOn && ` · due ${formatDate(r.nextCheckOn)}`}
        </small>
      </button>
      {isOpen && <ReferralPanel id={r.id} onNotice={onNotice} />}
    </li>
  );
}
