import { backgroundLoopTransition } from "../../src/utils/backgroundMotion";

describe("backgroundLoopTransition", () => {
  test("loops forever at the given duration when motion is allowed and the tab is visible", () => {
    expect(backgroundLoopTransition(18, { reducedMotion: false, paused: false })).toEqual({
      duration: 18,
      repeat: Infinity,
      ease: "easeInOut",
    });
  });

  test("stops looping when reduced motion is preferred", () => {
    expect(backgroundLoopTransition(18, { reducedMotion: true, paused: false })).toEqual({
      duration: 0,
    });
  });

  test("stops looping when the tab is paused (backgrounded)", () => {
    expect(backgroundLoopTransition(18, { reducedMotion: false, paused: true })).toEqual({
      duration: 0,
    });
  });
});
