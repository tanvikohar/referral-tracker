# Referral tracker

Tells a clinic's front desk which specialist referrals need a follow-up **today**, instead of rechecking every open referral every 2-3 weeks.

**[Try the live demo](https://referral-tracker-241x.onrender.com/)** (if nobody has used it for a while, it takes about a minute to wake up)

![The Today screen: counts, referrals grouped by office, and one opened to log what happened](docs/today.png)

Every patient and office in this project is made up.

## The problem

A clinic faxes about 10 referrals a week to specialists. Some offices confirm in about 10 days, some never do, and some waitlists run 9-12 months. On paper, nothing says which ones need attention, so all of them get rechecked every 2-3 weeks. That is a lot of calls about patients whose wait has barely changed, while a fax that never arrived looks the same as one that did.

This app gives every open referral a next check date. The front desk opens today's list, calls, and logs what happened with one click. The app then works out the next date.

## The rules

| Status | Next check | If urgent |
|---|---|---|
| Awaiting confirmation | 14 days after the fax was sent | 3 days |
| Confirmed, no date yet | in 30 days | 7 days |
| On a waitlist | half the time left, or 30 days once 60 or fewer are left | at most 14 days |
| Booked | 14 days after the appointment, to look for the report. If the patient has a visit at the clinic, 7 days before it when that is sooner | same |
| Closed | none | none |

- The clinic is closed on Sunday, so routine checks move to Monday. Urgent checks never land on a weekend, when specialist offices are closed: they move back to Friday, or to Monday if Friday is today or past.
- No answer means trying again the next working day.
- **The urgent numbers are placeholders** until an optometrist confirms them.

## How it works

```mermaid
flowchart LR
  B[Browser<br/>React, TanStack Query] -->|/api| E[Express API]
  E -->|serves the page| B
  E --> R[rules.ts<br/>pure functions]
  E -->|raw SQL| P[(PostgreSQL)]
```

| Where | What |
|---|---|
| `server/src/rules.ts` | the follow-up rules: no database, no HTTP, no clock |
| `server/src/referrals.ts` | all the SQL, including the transaction for logging an event |
| `server/migrations/` | the tables and the rules the database enforces |
| `web/src/` | the React app |
| `server/scripts/simulate.ts` | the simulation below |

## Design decisions

- **The rules are pure functions.** Today's date is passed in, so any day can be tested, and the simulation runs the same code as the app. The browser never works out a date.
- **Dates are text (`YYYY-MM-DD`), not timestamps.** "Next check" is a day on a calendar. Turning it into a moment in time can shift it by a day in another time zone. "Today" is always the date in Edmonton.
- **Two people can't overwrite each other.** Logging an event locks the referral and checks its version number. The second person gets a 409 and sees the latest state. A test runs 20 such races.
- **The history can't be changed.** A database trigger refuses to update or delete an event. An event and its effect are saved together or not at all.
- **The database checks too.** An open referral without a next check date is refused by a constraint, because it would silently be forgotten.
- **The app and the API share one address,** so there is no CORS to set up and one thing to deploy.

## Does it save work?

A simulation of 520 made-up referrals (10 a week for a year), each followed until the specialist's report arrives. It uses the app's real rules and compares them with checking every open referral every 14 or 21 days. All three see exactly the same patients.

|  | The app | Everything every 14 days | Everything every 21 days |
|---|---:|---:|---:|
| Checks, all referrals | 2,701 | 9,695 | 6,512 |
| Checks per referral | 5.2 | 18.6 | 12.5 |
| Days until an unconfirmed fax was noticed | 11.2 | 9.9 | 14.7 |
| - urgent | 2.6 | 9.6 | 14.7 |
| - routine | 14.0 | 10.0 | 14.7 |
| Days until we learned a waitlisted patient's date, if before the appointment | 12.0 | 6.2 | 8.9 |
| Waitlisted patients seen before we knew the date | 82 of 428 | 28 of 428 | 57 of 428 |
| - urgent | 25 of 67 | 28 of 67 | 40 of 67 |

**Better:** 72% fewer checks than every 14 days, and 59% fewer than every 21 days. A lost urgent fax is noticed in 2.6 days instead of 10 to 15.

**Worse:**
- A lost *routine* fax takes 14 days to notice, 4 days longer than checking everything every 14 days.
- For waitlisted patients, the clinic learns the appointment date later. More of them are seen by the specialist before the clinic knows: 82, against 28 with a check every 14 days. Among urgent patients the app does slightly better (25 against 28).

These numbers depend on rough estimates from a front desk and some guesses, not on measured data. The biggest guesses are how much notice offices give before an appointment, and that offices never call the clinic with a waitlisted patient's date. To see every assumption, and how the results move with other random numbers:

```bash
cd server
npm run simulate
```

## Limitations

- **This is a demo, not for real patient records.** There is no login, and anyone with the link can see and change everything. Real use would need clinic approval, access control, an audit trail and a health privacy review.
- The follow-up timings need sign-off from the clinic.
- Public holidays are not skipped.
- Faxes are not read automatically.
- An appointment can't be logged for a day before the fax was last sent.
- In the live demo, all data is replaced every 24 hours and whenever the app restarts. After 15 quiet minutes the free server sleeps, and the next visit takes about a minute.

## Run it

With Docker:

```bash
docker compose up --build
```

Then open http://localhost:3000.

Without Docker, you need Node 20 or later and PostgreSQL 16 or later. In one terminal:

```bash
createdb referral_tracker
cd server
npm install
export DATABASE_URL=postgres://localhost:5432/referral_tracker
npm run migrate
npm run seed
npm run dev
```

In another, then open http://localhost:5173:

```bash
cd web
npm install
npm run dev
```

Run `npm test` in `server/` or `web/`. The server tests need PostgreSQL, and create their own database at `TEST_DATABASE_URL`.

## Settings

| Variable | Meaning |
|---|---|
| `DATABASE_URL` | required. Use a direct connection, not a transaction pooler: migrations hold a session lock |
| `DATABASE_SSL` | `disable`, `require` or `verify-full`. In production the default is `require` |
| `DEMO_MODE` | `true` **deletes everything** and loads made-up data at startup and every 24 hours. Default `false` |
| `WEB_DIR` | folder with the built web app. Set in the Docker image |
| `PORT`, `HOST`, `DATABASE_POOL_SIZE` | default 3000, 0.0.0.0 and 10 |
