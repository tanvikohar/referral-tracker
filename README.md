# Referral tracker

Tells a clinic's front desk which specialist referrals need a follow-up today, instead of rechecking every open referral every 2-3 weeks. All data is made up.

## Does it save work?

A simulation of 520 made-up referrals (10 a week for a year), each followed until the specialist's report arrives. It uses the app's real rules and compares them with checking every open referral every 14 or 21 days. All three see exactly the same patients.

|  | The app | Everything every 14 days | Everything every 21 days |
|---|---:|---:|---:|
| Checks, all referrals | 2,689 | 9,695 | 6,512 |
| Checks per referral | 5.2 | 18.6 | 12.5 |
| Days until an unconfirmed fax was noticed | 11.5 | 9.9 | 14.7 |
| - urgent | 3.5 | 9.6 | 14.7 |
| - routine | 14.0 | 10.0 | 14.7 |
| Days until we learned a waitlisted patient's date, if before the appointment | 12.0 | 6.2 | 8.9 |
| Waitlisted patients seen before we knew the date | 81 of 428 | 28 of 428 | 57 of 428 |
| - urgent | 24 of 67 | 28 of 67 | 40 of 67 |

**Better:** 72% fewer checks than every 14 days, and 59% fewer than every 21 days. A lost urgent fax is noticed in 3.5 days instead of 10 to 15.

**Worse:**
- A lost *routine* fax takes 14 days to notice, 4 days longer than checking everything every 14 days.
- For waitlisted patients, the clinic learns the appointment date later. More of them are seen by the specialist before the clinic knows: 81, against 28 with a check every 14 days. Among urgent patients the app does slightly better (24 against 28).

These numbers depend on rough estimates from a front desk and some guesses, not on measured data. The biggest guesses are how much notice offices give before an appointment, and that offices never call the clinic with a waitlisted patient's date. To see every assumption, and how the results move with other random numbers:

```bash
cd server
npm run simulate
```
