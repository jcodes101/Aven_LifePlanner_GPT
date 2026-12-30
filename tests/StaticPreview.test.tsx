import { fireEvent, render, screen } from "@testing-library/react";
import App from "../src/App";
import { runtimeConfig } from "../src/config/runtime";

const original = { ...runtimeConfig };

beforeEach(() => {
  Object.assign(runtimeConfig, { apiBaseUrl: "", isDevelopment: false });
});

afterEach(() => {
  Object.assign(runtimeConfig, original);
  jest.restoreAllMocks();
});

test("a signed-out production visitor can compare, apply and undo shifts", () => {
  render(<App />);
  expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
  expect(screen.getByRole("heading", {name: "Shared Plan"})).toBeVisible();
  expect(screen.getByText("node local.mjs --portable")).toBeVisible();
  expect(screen.getByRole("link", {name: /Local walkthrough/})).toHaveAttribute(
    "href", "https://github.com/jcodes101/Aven_LifePlanner_GPT#recorded-local-demo"
  );
  expect(screen.getByRole("status")).toHaveTextContent("210 min left · Gap $50.00");
  fireEvent.click(screen.getByText("Apply B"));
  expect(screen.getByRole("status")).toHaveTextContent("Short by 30 minutes");
  fireEvent.click(screen.getByText("Undo last change"));
  expect(screen.getByRole("status")).toHaveTextContent("210 min left · Gap $50.00");
});

test("tasks persist separately from local accounts and cleared plans stay empty", () => {
  const app = render(<App />);
  fireEvent.change(screen.getByLabelText("New shared task"), {target: {value: "Review notes"}});
  fireEvent.click(screen.getByText("Add task"));
  expect(screen.getByRole("status")).toHaveTextContent("Time unknown");
  expect(localStorage.length).toBe(1);
  app.unmount();
  const again = render(<App />);
  expect(screen.getByText(/Review notes/, {selector: "summary"})).toBeVisible();
  fireEvent.click(screen.getByText("Clear shared plan"));
  again.unmount();
  render(<App />);
  expect(screen.queryByText(/Study for the exam|Review notes/)).toBeNull();
});

test("storage failure leaves an interactive in-memory plan with a warning", () => {
  jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Blocked"); });
  render(<App />);
  fireEvent.click(screen.getByText("Apply A"));
  expect(screen.getByRole("status")).toHaveTextContent("90 min left · Gap $20.00");
  expect(screen.getByRole("alert")).toHaveTextContent("Changes may be temporary");
});

test("development with a local proxy retains normal chat sign-in", () => {
  runtimeConfig.isDevelopment = true;
  render(<App />);
  expect(screen.getByLabelText("Password")).toBeVisible();
  expect(screen.queryByRole("heading", {name: "Shared Plan"})).toBeNull();
});
