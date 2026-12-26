-- Rules that must hold no matter which code writes to the database live here
-- as constraints, so a bug in the app gets an error instead of bad data.

CREATE TABLE offices (
  id               INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name             TEXT    NOT NULL UNIQUE CHECK (btrim(name) <> ''),
  phone            TEXT    NOT NULL,
  is_family_doctor BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE referrals (
  id                  INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  patient_name        TEXT    NOT NULL CHECK (btrim(patient_name) <> ''),
  office_id           INTEGER NOT NULL REFERENCES offices (id),
  reason              TEXT    NOT NULL,
  is_urgent           BOOLEAN NOT NULL DEFAULT false,
  status              TEXT    NOT NULL
    CHECK (status IN ('awaiting_confirmation', 'confirmed', 'waitlisted', 'booked', 'closed')),
  -- DATE, not TIMESTAMPTZ: these are days on a calendar, not moments in time.
  sent_on             DATE    NOT NULL,
  waitlist_told_on    DATE,
  waitlist_min_months INTEGER,
  waitlist_max_months INTEGER,
  appointment_on      DATE,
  clinic_visit_on     DATE,
  next_check_on       DATE,
  next_check_reason   TEXT,
  -- Goes up by 1 on every logged event. Detects two people working on the same referral.
  version             INTEGER     NOT NULL DEFAULT 1,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- An open referral without a next check would silently be forgotten.
  CONSTRAINT next_check_unless_closed CHECK ((status = 'closed') = (next_check_on IS NULL)),
  CONSTRAINT waitlist_all_or_nothing CHECK (
    num_nulls(waitlist_told_on, waitlist_min_months, waitlist_max_months) IN (0, 3)
  ),
  CONSTRAINT waitlist_months_valid CHECK (
    waitlist_min_months >= 1 AND waitlist_min_months <= waitlist_max_months AND waitlist_max_months <= 36
  ),
  CONSTRAINT waitlisted_has_waitlist CHECK (status <> 'waitlisted' OR waitlist_told_on IS NOT NULL),
  CONSTRAINT booked_has_appointment CHECK (status <> 'booked' OR appointment_on IS NOT NULL)
);

-- Partial index: today's list only ever looks at open referrals, so closed
-- ones, which pile up over the years, are left out of it.
CREATE INDEX referrals_open_next_check ON referrals (next_check_on, id) WHERE status <> 'closed';

CREATE TABLE referral_events (
  id          INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  referral_id INTEGER     NOT NULL REFERENCES referrals (id),
  type        TEXT        NOT NULL CHECK (type IN (
    'created', 'fax_received', 'waitlist_given', 'appointment_booked', 'resent', 'no_change',
    'no_answer', 'report_received', 'cancelled', 'clinic_visit_set'
  )),
  details     JSONB       NOT NULL DEFAULT '{}',
  happened_on DATE        NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX referral_events_referral ON referral_events (referral_id, id);

-- The history is append-only.
CREATE FUNCTION refuse_event_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'referral_events is append-only: % is not allowed', TG_OP;
END $$;

CREATE TRIGGER referral_events_append_only
  BEFORE UPDATE OR DELETE ON referral_events
  FOR EACH ROW EXECUTE FUNCTION refuse_event_change();
