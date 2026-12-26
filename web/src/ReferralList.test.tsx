import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { App } from "./App";

const office = { id: 1, name: "Sample Retina", phone: "780-555-0101", isFamilyDoctor: false };
const row = (id: number, patientName: string, status: string) => ({
  id, patientName, status, office, reason: "Floaters", isUrgent: false, version: 1,
  nextCheckOn: status === "closed" ? null : "2026-06-24", nextCheckReason: status === "closed" ? null : "Check the fax",
});
const open = [row(1, "Avery Testerly", "confirmed"), row(2, "Blake Samplewood", "booked"), row(3, "Casey Mockford", "waitlisted")];
const closed = [row(7, "Umber Testerly", "closed")];
let requests: URLSearchParams[];

beforeEach(() => {
  requests = [];
  // A pretend API with 2 referrals to a page. The cursor is just the position to start from.
  vi.stubGlobal("fetch", async (path: string) => {
    const url = new URL(path, "http://test");
    let body: unknown = { today: "2026-06-10", counts: {}, offices: [] };
    if (url.pathname === "/api/referrals") {
      requests.push(url.searchParams);
      const search = url.searchParams.get("search")!.toLowerCase();
      const found = (url.searchParams.get("view") === "closed" ? closed : open).filter((r) => r.patientName.toLowerCase().includes(search));
      const start = Number(url.searchParams.get("cursor") ?? 0);
      body = { referrals: found.slice(start, start + 2), nextCursor: found.length > start + 2 ? String(start + 2) : null };
    } else if (url.pathname.startsWith("/api/referrals/")) {
      const id = Number(url.pathname.split("/").pop());
      body = { ...[...open, ...closed].find((r) => r.id === id), events: [], note: `File note ${id}` };
    }
    return new Response(JSON.stringify(body));
  });
});

async function show(screenName: string) {
  const user = userEvent.setup();
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><App /></QueryClientProvider>);
  await user.click(screen.getByRole("button", { name: screenName }));
  return user;
}
const names = () => screen.queryAllByRole("listitem").map((li) => li.querySelector("strong")?.textContent);

it("shows open referrals with their office, and loads more until there are no more", async () => {
  const user = await show("Waiting");
  await waitFor(() => expect(names()).toEqual(["Avery Testerly", "Blake Samplewood"]));
  expect(screen.getAllByText("Sample Retina, 780-555-0101")).toHaveLength(2);

  await user.click(screen.getByRole("button", { name: "Load more" }));
  await waitFor(() => expect(names()).toEqual(["Avery Testerly", "Blake Samplewood", "Casey Mockford"]));
  expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
});

it("finds a patient by name, and searches once typing pauses", async () => {
  const user = await show("Waiting");
  await waitFor(() => expect(names()).toHaveLength(2));
  await user.type(screen.getByLabelText("Search by patient name"), "casey");
  await waitFor(() => expect(names()).toEqual(["Casey Mockford"]));
  expect(requests.map((q) => q.get("search"))).toEqual(["", "casey"]); // not one per letter
});

it("says when nobody matches", async () => {
  const user = await show("Waiting");
  await user.type(screen.getByLabelText("Search by patient name"), "a & b");
  expect(await screen.findByText("No waiting referrals match “a & b”.")).toBeInTheDocument();
});

it("closed referrals show their note but no buttons", async () => {
  const user = await show("Closed");
  await user.click(await screen.findByRole("button", { name: /Umber Testerly/ }));
  expect(await screen.findByText("File note 7")).toBeInTheDocument();
  expect(screen.queryByText("What happened?")).not.toBeInTheDocument();
});

it("starts with an empty search after switching view", async () => {
  const user = await show("Waiting");
  await user.type(screen.getByLabelText("Search by patient name"), "casey");
  await waitFor(() => expect(names()).toEqual(["Casey Mockford"]));
  await user.click(screen.getByRole("button", { name: "Closed" }));
  await waitFor(() => expect(names()).toEqual(["Umber Testerly"]));
  expect(screen.getByLabelText("Search by patient name")).toHaveValue("");
});

it("shows an error with a way to try again", async () => {
  const working = fetch;
  vi.stubGlobal("fetch", async () => { throw new TypeError("Failed to fetch"); });
  const user = await show("Closed");
  expect(await screen.findByRole("alert")).toHaveTextContent("Can't reach the server");
  vi.stubGlobal("fetch", working);
  await user.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(names()).toEqual(["Umber Testerly"]));
});

it.each(["Today", "Waiting", "Closed", "Add referral"])("warns against real patients on %s", async (screenName) => {
  await show(screenName);
  expect(screen.getByText(/Do not enter real patients/)).toBeVisible();
});
