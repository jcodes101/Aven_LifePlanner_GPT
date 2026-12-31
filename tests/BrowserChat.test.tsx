import { fireEvent, render, screen } from "@testing-library/react"
import { BrowserChat } from "../src/components/BrowserChat"
import { start } from "../src/services/browserModel"

jest.mock("../src/services/browserModel", () => ({ start: jest.fn() }))

test("loads on demand, selects exactly one specialist and clears the previous conversation", async () => {
  const chat = jest.fn(async function* () {
    yield { choices: [{ delta: { content: "A reply" } }] }
  })
  ;(start as jest.Mock).mockResolvedValue({ createChatCompletion: chat, exit: jest.fn() })
  render(<BrowserChat />)
  expect(start).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText("Load on-device AI"))
  const select = await screen.findByRole("combobox")
  for (const id of [0, 1, 2, 3]) {
    fireEvent.change(select, { target: { value: String(id) } })
    expect(screen.queryByText("A reply")).toBeNull()
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Help" } })
    fireEvent.click(screen.getByText("Send"))
    await screen.findByText("A reply")
    expect(chat).toHaveBeenLastCalledWith(expect.objectContaining({ lora: [{ id, scale: 1 }] }))
  }
})

test("offers a retry after download failure", async () => {
  ;(start as jest.Mock).mockRejectedValueOnce(new Error("offline"))
  render(<BrowserChat />)
  fireEvent.click(screen.getByText("Load on-device AI"))
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not load")
  expect(screen.getByText("Load on-device AI")).toBeEnabled()
})
