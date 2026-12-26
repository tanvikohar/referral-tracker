import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import { App } from "./App";

const offices = [
  { id: 4, name: "Sample Retina", phone: "780-555-0101", isFamilyDoctor: false },
  { id: 9, name: "Pretend Family", phone: "780-555-0105", isFamilyDoctor: true },
];
let answer: { status: number; body: unknown };
let posts: unknown[];

beforeEach(() => {
  posts = [];
  answer = { status: 201, body: { patientName: "Avery Testerly", nextCheckOn: "2026-06-24" } };
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posts.push(JSON.parse(String(init.body)));
      await new Promise((resolve) => setTimeout(resolve, 30));
      return new Response(JSON.stringify(answer.body), { status: answer.status });
    }
    const body = path === "/api/offices" ? { offices } : { today: "2026-06-10", counts: {}, offices: [] };
    return new Response(JSON.stringify(body));
  });
});

async function openForm() {
  const user = userEvent.setup();
  render(<QueryClientProvider client={new QueryClient()}><App /></QueryClientProvider>);
  await user.click(screen.getByRole("button", { name: "Add referral" }));
  const form = within(await screen.findByRole("form", { name: "Add referral" }));
  return { user, form, submit: () => user.click(form.getByRole("button", { name: "Add referral" })) };
}

it("sends what was filled in, says when the next check is, and clears the form", async () => {
  const { user, form, submit } = await openForm();
  await user.type(form.getByLabelText("Patient name"), "Avery Testerly");
  await user.selectOptions(form.getByLabelText("Office"), "Sample Retina");
  await user.type(form.getByLabelText("Reason"), "Floaters");
  await user.click(form.getByLabelText("Urgent"));
  await user.type(form.getByLabelText("Fax sent on"), "2026-06-08");
  await user.type(form.getByLabelText("Patient's next visit here"), "2026-09-01");
  await submit();

  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/Saved. Avery Testerly: next check Wed, Jun.* 24, 2026/));
  expect(posts).toEqual([
    { patientName: "Avery Testerly", officeId: 4, reason: "Floaters", isUrgent: true, sentOn: "2026-06-08", clinicVisitOn: "2026-09-01" },
  ]);
  expect(screen.getByLabelText("Patient name")).toHaveValue("");
  expect(screen.getByLabelText("Office")).toHaveValue("");
  expect(screen.getByLabelText("Urgent")).not.toBeChecked();
});

it("leaves empty dates and office out, so the API decides", async () => {
  const { submit } = await openForm();
  await submit();
  expect(posts).toEqual([{ patientName: "", reason: "", isUrgent: false }]);
});

it("shows each of the API's errors next to its own field, and keeps what was typed", async () => {
  answer = {
    status: 400,
    body: { error: { code: "validation_error", message: "Some fields need fixing", details: [
      { field: "officeId", message: "Choose an office from the list" },
      { field: "sentOn", message: "Can't be in the future" },
    ] } },
  };
  const { user, form, submit } = await openForm();
  await user.type(form.getByLabelText("Patient name"), "Avery");
  await submit();

  await waitFor(() => expect(form.getByLabelText("Office")).toHaveAccessibleDescription("Choose an office from the list"));
  expect(form.getByLabelText("Office")).toBeInvalid();
  expect(form.getByLabelText("Fax sent on")).toHaveAccessibleDescription("Can't be in the future");
  expect(form.getByLabelText("Reason")).toBeValid();
  expect(form.getByLabelText("Patient name")).toHaveValue("Avery");
  expect(form.getByRole("alert")).toHaveTextContent("Fix the fields marked above");
});

it("shows an error that belongs to no field above the button", async () => {
  answer = { status: 500, body: { error: { code: "internal_error", message: "Internal server error" } } };
  const { form, submit } = await openForm();
  await submit();
  expect(await form.findByRole("alert")).toHaveTextContent("Not saved: Internal server error");
});

it("explains that a family doctor referral is saved as closed", async () => {
  const { user, form } = await openForm();
  expect(form.queryByText(/report only/)).not.toBeInTheDocument();
  await user.selectOptions(form.getByLabelText("Office"), "Pretend Family");
  expect(form.getByText(/report only/)).toBeInTheDocument();
});

it("saves once on a double click", async () => {
  const { user, form } = await openForm();
  await user.dblClick(form.getByRole("button", { name: "Add referral" }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Saved."));
  expect(posts).toHaveLength(1);
});
