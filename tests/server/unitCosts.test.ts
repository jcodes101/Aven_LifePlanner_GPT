/** @jest-environment node */
import {unitCosts} from "../../server/ai/unitCosts.ts"
test("unit price compares exact values even if rounded prices match",()=>{
  expect(unitCosts("Compare $12 for 4 notebooks with $16 for 8 notebooks")).toContain("B costs less")
  expect(unitCosts("$1.00 for 300 items vs $1.01 for 300 items")).toContain("A costs less")
  expect(unitCosts("$1 for 4 items vs $2 for 8 items")).toContain("Same unit cost")
  expect(unitCosts("$1 for 4 apples vs $2 for 8 oranges")).toBeNull()
  expect(unitCosts("$1 for 0 items vs $2 for 8 items")).toBeNull()
})
