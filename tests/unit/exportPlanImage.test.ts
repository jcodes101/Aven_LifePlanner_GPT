import { toPng } from "html-to-image";
import { exportElementAsPng } from "../../src/utils/exportPlanImage";

jest.mock("html-to-image", () => ({ toPng: jest.fn() }));

describe("exportElementAsPng", () => {
  afterEach(() => jest.clearAllMocks());

  test("renders the element to a PNG and triggers a download", async () => {
    (toPng as jest.Mock).mockResolvedValue("data:image/png;base64,abc123");
    const element = document.createElement("div");
    const clickSpy = jest
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    await exportElementAsPng(element, "my-plan.png");

    expect(toPng).toHaveBeenCalledWith(element, expect.objectContaining({ pixelRatio: 2 }));
    expect(clickSpy).toHaveBeenCalledTimes(1);
    clickSpy.mockRestore();
  });

  test("rethrows when rendering fails", async () => {
    (toPng as jest.Mock).mockRejectedValue(new Error("boom"));
    const element = document.createElement("div");

    await expect(exportElementAsPng(element, "my-plan.png")).rejects.toThrow("boom");
  });
});
