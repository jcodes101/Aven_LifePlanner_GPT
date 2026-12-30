// Only compare two explicitly priced bundles with matching unit descriptions.
export function unitCosts(input:string) {
  const prices = [...input.matchAll(/\$(\d{1,6})(?:\.(\d{1,2}))?\s+for\s+([1-9]\d{0,4})\s+([a-z]+)/gi)]
  if (prices.length !== 2 || prices[0][4].toLowerCase() !== prices[1][4].toLowerCase()) return null
  const [a,b]=prices.map(p=>({cents:Number(p[1])*100+Number((p[2]??"").padEnd(2,"0")), units:Number(p[3])}))
  const diff=a.cents*b.units-b.cents*a.units
  const cost=(p:typeof a)=>"$"+(p.cents/100).toFixed(2)+" ÷ "+p.units+" ≈ $"+(p.cents/p.units/100).toFixed(2)
  return "Calculated unit costs\nA "+cost(a)+"\nB "+cost(b)+"\n"+(diff===0?"Same unit cost":(diff<0?"A":"B")+" costs less per unit")
}
