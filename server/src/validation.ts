import { z } from "zod";
import { HttpError } from "./errors";

/** A 400 that says which field is wrong, so the form can show it in the right place. */
export function validationError(problems: Array<{ field: string; message: string }>): HttpError {
  return new HttpError(400, "validation_error", "Some fields need fixing", problems);
}

/** Checks untrusted input against a schema and returns it typed, or throws a 400. */
export function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  throw validationError(result.error.issues.map((i) => ({ field: i.path.join("."), message: i.message })));
}

/** Trimmed, not blank. Postgres text can't hold a NUL character, so refuse it here. */
export const text = (max: number) =>
  z
    .string("Required")
    .trim()
    .min(1, "Required")
    .max(max, `At most ${max} characters`)
    .refine((s) => !s.includes("\0"), "Contains an invalid character");

/** A real day on the calendar. The range catches typos like 0206-01-01. */
export const calendarDate = z.iso
  .date("Enter a date as YYYY-MM-DD")
  .refine((d) => d >= "2000-01-01" && d < "2100-01-01", "Check the year");

// The largest value a Postgres INTEGER can hold.
const MAX_INT = 2_147_483_647;
export const id = z.number("Required").int().min(1).max(MAX_INT);
export const idParam = z.coerce.number("Not a valid id").int("Not a valid id").min(1, "Not a valid id").max(MAX_INT, "Not a valid id");
