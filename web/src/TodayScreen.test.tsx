import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Referral, Worklist } from "./api";
import { App } from "./App";

const retina = { id: 1, name: "Sample Retina", phone: "780-555-0101", isFamilyDoctor: false };
const cornea = { id: 2, name: "Example Cornea", phone: "780-555-0102", isFamilyDoctor: false };
const referral = (id: number, patientName: string, more: Partial<Referral> = {}): Referral => ({
  id, patientName, reason: "Floaters", isUrgent: false, status: "awaiting_confirmation",
  nextCheckOn: "2026-06-10", nextCheckReason: "Check that the office received the fax", version: 3, ...more,
});

// A small pretend API. Tests change `list` and `answerPost` to set up each situation.
let list: Worklist;
let answerPost: (body: any) => { status: number; body: unknown };
let posts: Array<{ path: string; body: any }>;
let version: number;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const apiError = (status: number, message: string) => ({ status, body: { error: { code: "x", message } } });

const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
  if (init?.method === "POST") {
    const body = JSON.parse(String(init.body));
    posts.push({ path, body });
    await new Promise((resolve) => setTimeout(resolve, 30)); // a real network is not instant
    const answer = answerPost(body);
    return json(answer.status, answer.body);
  }
  if (path === "/api/worklist") return json(200, list);
  const id = Number(path.split("/").pop());
  const found = list.offices.flatMap((o) => o.referrals).find((r) => r.id === id)!;
  return json(200, {
    ...found, version, office: retina, note: `File note for ${found.patientName}`,
    events: [{ id: 1, type: "created", happenedOn: "2026-05-27" }, { id: 2, type: "no_answer", happenedOn: "2026-06-09" }],
  });
});

beforeEach(() => {
  list = {
    today: "2026-06-10",
    counts: { due: 3, urgent: 1, open: 20 },
    offices: [
      { office: retina, referrals: [referral(1, "Avery Testerly", { isUrgent: true }), referral(2, "Blake Samplewood")] },
      { office: cornea, referrals: [referral(3, "Casey Mockford")] },
    ],
  };
  posts = [];
  version = 3;
  answerPost = () => ({ status: 201, body: referral(2, "Blake Samplewood", { nextCheckOn: "2026-09-10" }) });
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><App /></QueryClientProvider>);
  return userEvent.setup();
}
async function openBlake() {
  const user = show();
  await user.click(await screen.findByRole("button", { name: /Blake Samplewood/ }));
  await screen.findByText("File note for Blake Samplewood");
  return user;
}
const button = (name: string) => screen.getByRole("button", { name });

describe("the list", () => {
  it("shows loading, then counts and referrals under their office", async () => {
    show();
    expect(screen.getByText(/Loading/)).toBeInTheDocument();

    const office = await screen.findByRole("region", { name: "Sample Retina" });
    expect(within(office).getAllByRole("button").map((b) => b.querySelector("strong")!.textContent)).toEqual([
      "Avery Testerly", "Blake Samplewood",
    ]);
    expect(within(office).getByText("Urgent")).toBeInTheDocument();
    expect(within(office).getByRole("link", { name: "780-555-0101" })).toHaveAttribute("href", "tel:780-555-0101");
    expect(screen.getByRole("list", { name: "Counts" })).toHaveTextContent("3 to follow up1 urgent20 open in total");
    expect(screen.getByText(/^Wed, Jun.* 10, 2026$/)).toBeInTheDocument(); // not shifted to the 9th
  });

  it("says so when nothing is due", async () => {
    list = { ...list, offices: [] };
    show();
    expect(await screen.findByText("Nothing to follow up today.")).toBeInTheDocument();
  });

  it("shows an error, and loads after Try again", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const user = show();
    expect(await screen.findByRole("alert")).toHaveTextContent("Can't reach the server");
    await user.click(button("Try again"));
    expect(await screen.findByText("Blake Samplewood")).toBeInTheDocument();
  });
});

describe("a row", () => {
  it("opens to show the history and the note, and closes again", async () => {
    const user = await openBlake();
    expect(within(screen.getByRole("list", { name: "History" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      expect.stringContaining("Referral recorded"), expect.stringContaining("No answer"),
    ]);
    await user.click(screen.getByRole("button", { name: /Blake Samplewood/ }));
    expect(screen.queryByText("File note for Blake Samplewood")).not.toBeInTheDocument();
  });
});

describe("logging an event", () => {
  it("saves a waitlist, then the referral leaves the list and the next check is shown", async () => {
    const user = await openBlake();
    answerPost = () => {
      list = { ...list, offices: [list.offices[1]] };
      return { status: 201, body: referral(2, "Blake Samplewood", { nextCheckOn: "2026-09-10" }) };
    };
    await user.click(button("Waitlist given"));
    await user.type(screen.getByLabelText("From (months)"), "6");
    await user.type(screen.getByLabelText("To (months)"), "9");
    await user.click(button("Save"));

    await waitFor(() => expect(screen.queryByRole("button", { name: /Blake Samplewood/ })).not.toBeInTheDocument());
    expect(screen.getByRole("status")).toHaveTextContent(/Saved. Blake Samplewood: next check Thu, Sep.* 10, 2026/);
    expect(posts).toEqual([
      { path: "/api/referrals/2/events", body: { version: 3, type: "waitlist_given", minMonths: 6, maxMonths: 9 } },
    ]);
  });

  it.each([
    ["Fax received", "fax_received"], ["No answer", "no_answer"], ["No change", "no_change"], ["Fax sent again", "resent"],
  ])("%s is saved with one click", async (label, type) => {
    const user = await openBlake();
    await user.click(button(label));
    await waitFor(() => expect(posts.map((p) => p.body)).toEqual([{ version: 3, type }]));
  });

  it.each([
    ["Appointment booked", "Appointment date", "2026-07-01", { type: "appointment_booked", appointmentOn: "2026-07-01" }],
    ["Visit at our clinic", /Visit date/, "2026-07-01", { type: "clinic_visit_set", clinicVisitOn: "2026-07-01" }],
    ["Visit at our clinic", /Visit date/, "", { type: "clinic_visit_set", clinicVisitOn: null }],
    ["Cancelled", /Why/, "Patient declined", { type: "cancelled", reason: "Patient declined" }],
  ])("%s asks for %s first (%j)", async (label, field, value, event) => {
    const user = await openBlake();
    await user.click(button(label));
    expect(posts).toEqual([]);
    if (value) await user.type(screen.getByLabelText(field), value);
    await user.click(button("Save"));
    await waitFor(() => expect(posts.map((p) => p.body)).toEqual([{ version: 3, ...event }]));
  });

  it("asks before closing with Report received, and Back saves nothing", async () => {
    const user = await openBlake();
    await user.click(button("Report received"));
    expect(screen.getByText(/can't be reopened/)).toBeInTheDocument();
    await user.click(button("Back"));
    expect(posts).toEqual([]);
    await user.click(button("Report received"));
    await user.click(button("Save"));
    await waitFor(() => expect(posts.map((p) => p.body)).toEqual([{ version: 3, type: "report_received" }]));
  });

  it("409: says it was not saved, reloads, and the next try uses the new version", async () => {
    const user = await openBlake();
    answerPost = (body) => (body.version === 4 ? { status: 201, body: referral(2, "Blake Samplewood") } : apiError(409, "stale"));
    version = 4; // someone else saved while this row was open
    await user.click(button("No answer"));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Not saved: someone else just updated"));

    await waitFor(() => expect(button("No answer")).toBeEnabled());
    await user.click(button("No answer"));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Saved."));
    expect(posts.map((p) => p.body.version)).toEqual([3, 4]);
  });

  it("shows the API's reason when it refuses, and keeps what was typed", async () => {
    const user = await openBlake();
    answerPost = () => apiError(422, "The appointment can't be before the fax was sent (2026-05-27)");
    await user.click(button("Appointment booked"));
    await user.type(screen.getByLabelText("Appointment date"), "2026-01-01");
    await user.click(button("Save"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Not saved: The appointment can't be before the fax was sent");
    expect(screen.getByLabelText("Appointment date")).toHaveValue("2026-01-01");
  });

  it("disables the buttons while saving, so a double click saves once", async () => {
    const user = await openBlake();
    await user.dblClick(button("No answer"));
    expect(button("No answer")).toBeDisabled();
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Saved."));
    expect(posts).toHaveLength(1);
  });

  it("saves once even if both clicks land before React has redrawn", async () => {
    await openBlake();
    const noAnswer = button("No answer");
    act(() => {
      noAnswer.click();
      noAnswer.click();
    });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Saved."));
    expect(posts).toHaveLength(1);
  });
});
