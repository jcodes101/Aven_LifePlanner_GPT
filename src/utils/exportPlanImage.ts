import { toPng } from "html-to-image";

// Renders a DOM element to a PNG data URL and immediately downloads it.
// Wrapped so PlanModal never touches html-to-image directly, which keeps the
// component testable without a real canvas/rendering pipeline.
export async function exportElementAsPng(
  element: HTMLElement,
  filename: string,
): Promise<void> {
  const dataUrl = await toPng(element, { pixelRatio: 2, backgroundColor: "#f4f1fb" });
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = filename;
  link.click();
}
