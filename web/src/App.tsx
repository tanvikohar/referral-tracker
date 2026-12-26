import { useState } from "react";
import { AddReferral } from "./AddReferral";
import { ReferralList } from "./ReferralList";
import { TodayScreen } from "./TodayScreen";

const SCREENS = { today: "Today", waiting: "Waiting", closed: "Closed", add: "Add referral" };
type Screen = keyof typeof SCREENS;

export function App() {
  const [screen, setScreen] = useState<Screen>("today");

  // The message after saving. It lives here, above every screen, because the
  // row that was saved often leaves the list and would take the message with it.
  // Screens get setNotice as a prop: this is called lifting state up.
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <main>
      <p className="banner"><strong>Demo with made-up data.</strong> Do not enter real patients.</p>
      <nav aria-label="Screens">
        {(Object.keys(SCREENS) as Screen[]).map((s) => (
          <button
            key={s}
            aria-current={s === screen ? "page" : undefined}
            onClick={() => {
              setScreen(s);
              setNotice(null);
            }}
          >
            {SCREENS[s]}
          </button>
        ))}
      </nav>

      {/* role="status" makes screen readers announce the message when it changes. */}
      <p role="status" className="notice">{notice}</p>

      {screen === "today" && <TodayScreen onNotice={setNotice} />}
      {screen === "add" && <AddReferral onNotice={setNotice} />}
      {/* Without a different key, React would reuse one list for both views and keep its search text. */}
      {(screen === "waiting" || screen === "closed") && <ReferralList key={screen} view={screen} onNotice={setNotice} />}
    </main>
  );
}
