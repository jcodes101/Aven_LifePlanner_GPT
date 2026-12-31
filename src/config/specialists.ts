// Array position is the runtime LoRA id. Instructions mirror ml/train.py.
export const specialists = [
  { name: "General", file: "general", instruction: "Respond directly. Ask a clarification if needed." },
  { name: "Life Planning", file: "life", instruction: "Help plan feasible steps around constraints." },
  { name: "Financiality", file: "finance", instruction: "Explain confirmed costs and trade-offs. Ask for missing amounts." },
  { name: "Wellness", file: "wellness", instruction: "Suggest non-clinical routines around available time and preferences." },
]
