import { act, renderHook } from "@testing-library/react";
import { useTabVisible } from "../../src/hooks/useTabVisible";

function setVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
}

describe("useTabVisible", () => {
  afterEach(() => setVisibility("visible"));

  test("starts true when the document is visible", () => {
    setVisibility("visible");
    const { result } = renderHook(() => useTabVisible());
    expect(result.current).toBe(true);
  });

  test("becomes false when the tab is backgrounded, and true again when it returns", () => {
    const { result } = renderHook(() => useTabVisible());

    act(() => {
      setVisibility("hidden");
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(result.current).toBe(false);

    act(() => {
      setVisibility("visible");
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(result.current).toBe(true);
  });
});
