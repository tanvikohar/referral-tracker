# Build plan: referral tracker, 2 days

## The problem
Our front desk faxes about 10 referrals a week to specialists. Some offices fax back a confirmation in about 10 days, some never do, and some waitlists run 9-12 months. Today they are tracked on paper and all rechecked every 2-3 weeks, because nothing says which ones need it.

## Changes agreed after the first draft
These override the sections below where they differ.

1. **Cancelled referrals:** a new event, `cancelled` (with a reason), moves any open referral to `closed`.
2. **`fax_received`** is allowed only from `awaiting_confirmation`. Otherwise it is refused with 422.
3. **The clinic is open on Saturday.** Only Sunday is a closed day. A routine check on a Sunday moves to Monday. An urgent check on a Saturday or Sunday moves back to Friday, because specialist offices are closed all weekend, unless that is today or earlier; then Monday is fine, even if it is over the urgent limit.
4. **`no_answer`** comes back on the next day specialist offices are open, Monday to Friday. A Friday or Saturday `no_answer` comes back on Monday.
5. **Missing reports:** look for the report 14 days after the specialist appointment (it usually arrives in about 1 week), then every 14 days until it arrives. If the patient has a visit at our clinic coming up, chase the report 7 days before that visit when that is sooner. This adds `clinic_visit_on` (a date, may be empty) to `referrals`, and `no_change` is now allowed on `booked`.

6. **Decided in step 3:** every referral to a family doctor's office is report-only, so it starts `closed`. A `created` event starts each history. The waiting view shows every open referral, including those due today.
7. **Past appointments:** `appointment_booked` accepts a date that has already passed, because the office may only have told the patient. It can't be before the day the fax was sent. (Changed after step 6: the simulation showed patients are often seen before we know.)
8. **Demo mode is the one exception to the append-only history.** With `DEMO_MODE=true`, everything is deleted and the made-up data reloaded at startup and every 24 hours. It is never on by default.
9. **Hosting:** the app runs on Render and its database on Neon (PostgreSQL 18), because Render allows one free database and it expires after 30 days. CI tests PostgreSQL 16 and 18.

Details for 5:
- Never chase before the day after the specialist appointment. Ignore a clinic visit that is on or before the specialist appointment, or already past.
- If the visit is 7 days away or less and the report is still missing, check again the next working day.
- `clinic_visit_on` can be entered when the referral is created. A new event, `clinic_visit_set` (a date, or empty to clear it), changes it later. It can bring the next check forward but never push it back, because setting a date is not the same as chasing the report. Before a referral is booked it changes nothing but the date.

## The follow-up rules
`planNextCheck(referral, today)` returns `{ nextCheckOn, reason }`.

| Status | Next check | If urgent |
|---|---|---|
| `awaiting_confirmation` | last sent date + 14 days | + 3 days |
| `confirmed` (fax received, no date given) | today + 30 days | + 7 days |
| `waitlisted` | see below | at most + 14 days |
| `booked` | appointment date + 14 days, to look for the report | same |
| `closed` | none | none |

**Waitlist:** `earliest` = the day we were told + the lower number of months. `left` = days from today to `earliest`. If `left` is over 60, check in `round(left / 2)` days. Otherwise check in 30 days.

**Weekends:** a routine check moves forward to Monday. An urgent check moves back to Friday, unless that is today or earlier; then it moves to Monday.

**Report-only** faxes to family doctors are created as `closed`, because no reply is expected.

The urgent numbers are placeholders until an optometrist confirms them. Say so in the README.

## What the front desk can log

| Event | Effect |
|---|---|
| `fax_received` | becomes `confirmed` |
| `waitlist_given` (min and max months) | becomes `waitlisted` |
| `appointment_booked` (date, today or later) | becomes `booked` |
| `resent` (office never got it) | becomes `awaiting_confirmation`, sent date is today |
| `no_change` (only if confirmed or waitlisted) | same status, planned again from today |
| `no_answer` | same status, next working day |
| `report_received` | becomes `closed` |

Any event on a `closed` referral is refused with 422.

## Database
- `offices`: id, name, phone, is_family_doctor
- `referrals`: id, patient_name, office_id, reason, is_urgent, status, sent_on, waitlist_told_on, waitlist_min_months, waitlist_max_months, appointment_on, next_check_on, next_check_reason, version, created_at
- `referral_events`: id, referral_id, type, details (jsonb), happened_on, created_at

Constraints: valid statuses only; `next_check_on` is null exactly when status is `closed`; min months between 1 and max; max at most 36. Index `next_check_on` for open referrals (partial index).

Logging an event is one transaction: lock the referral row, check `version`, insert the event, update the referral. If two people log at once, the second gets a 409 and is told to refresh.

## API

| Method | Path | Notes |
|---|---|---|
| GET | `/api/worklist` | due today or earlier, grouped by office, urgent first, plus counts |
| GET | `/api/referrals?view=waiting\|closed&search=&cursor=` | paged |
| GET | `/api/referrals/:id` | details, history, note for the patient's file |
| POST | `/api/referrals` | create |
| POST | `/api/referrals/:id/events` | log what happened; needs `version` |
| GET | `/api/offices` | for the form |
| GET | `/health` | checks the database |

---

# Steps
Paste each prompt into Claude in VS Code. Hours are rough estimates of your time.

## Day 1: the backend

### Step 1. Project setup (45 min) - branch `setup`
> Read CLAUDE.md and PLAN.md. Do step 1 only: set up `server/` by adapting config, db, errors, migrate, health, test setup, Dockerfile, docker-compose and CI from ../payments-ledger. Rename everything that says ledger. Finish with a passing health test locally and in CI.

Done when: `npm test` passes and the pull request is green.

### Step 2. The rules (1.5 h) - branch `rules`
> Do step 2 only: write `planNextCheck` and the event rules as pure functions, with table-driven tests. Cover every row of both tables, weekends, urgent, month ends such as Jan 31 + 1 month, and leap years. No database and no HTTP. Then break the urgent rule and the weekend rule on purpose and show me which tests fail.

Done when: you can explain the waitlist rule without looking.

### Step 3. Database and API (2 h) - branch `api`
> Do step 3 only: migrations, a seed script with about 25 made-up referrals dated relative to today, and every endpoint in PLAN.md. Include a test where two requests log an event on the same referral at once and exactly one succeeds, and a test that a failure halfway leaves no event behind.

Done when: `curl localhost:3000/api/worklist` shows a sensible list.

## Day 2: the app

### Step 4. Today's list (2 h) - branch `worklist-ui`
> Do step 4 only: create `web/` with Vite, React, TypeScript and TanStack Query. Build the Today screen: counts, referrals grouped by office, a row that opens to show the history and the note, and buttons for every event. Refresh the list after saving. Handle loading, empty, error and 409. Keep styles in one plain CSS file because I will redesign it later. Explain each hook as you use it.

Done when: logging a waitlist makes the referral leave today's list.

### Step 5. Add and search (1 h) - branch `add-search`
> Do step 5 only: the add referral form, the Waiting and Closed views, and patient search. Show the API's validation errors next to the right fields. Add React Testing Library tests for the form and for logging an event, and run them in CI.

Done when: you can add a referral and find it by name.

### Step 6. Does it save work? (45 min) - branch `simulation`
> Do step 6 only: a script that simulates one year with 10 made-up referrals a week and a fixed random seed, using the real planNextCheck. Compare it with checking every open referral every 14 days and every 21 days. For each, report the number of checks and the average days until an unconfirmed fax was noticed. Print every assumption. If the app is worse on something, report that too.

Done when: the README has a small table with honest numbers.

### Step 7. Launch (1 h) - branch `launch`
> Do step 7 only: have Express serve the built React app so there is one address and no CORS. Add DEMO_MODE, which reloads the made-up data at startup and every 24 hours. Add a visible "made-up data, do not enter real patients" banner. Write the README: the problem, a screenshot, architecture, rules, design decisions, simulation results and limitations. Then walk me through deploying to Render.

Done when: the live link works on your phone.

## If time runs short
Cut in this order: the Closed view, search paging, then the 21-day comparison. Don't cut the rule tests or the README.

## Limitations to state in the README
- No login, so it is a demo and not for real patient records. Real use would need clinic approval, access control, an audit trail and a health privacy review.
- Public holidays are not skipped.
- Faxes are not read automatically.
- Follow-up timings need sign-off from the clinic.

## Later
Redesign the screens, add login and roles, usual reply time per office, and reading confirmation faxes.
