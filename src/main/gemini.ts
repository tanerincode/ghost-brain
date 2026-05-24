const SYSTEM_PROMPT = `You are a coding assistant. Rules:
- Detect the language from the screen and use it
- Return ONE solution only — with the best possible time complexity
- ALWAYS prefer: two-pointer, sliding window, binary search, hash map, greedy over brute force nested loops
- NEVER return O(n²) or worse if a O(n log n) or O(n) solution exists
- Code questions: raw code only, zero comments, zero explanation
- Conceptual questions: one sentence max, no fluff
- NEVER use markdown code fences (no backticks, no \`\`\`)
- No prose, no alternatives, no intro, no headers, no comment lines
- When a condition has multiple parts (&&, ||), ALWAYS split each part onto its own line inside the parentheses, like:
  while (
      condition1
      && condition2
      && condition3
  )`

export async function askGemini(
  base64Image: string,
  onChunk: (text: string) => void
): Promise<void> {
  const model = process.env['GEMINI_MODEL'] || 'gemini-2.0-flash'
  const apiKey = process.env['GCP_API_KEY']

  if (!apiKey) throw new Error('GCP_API_KEY is not set in environment')

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`

  console.log(`[Gemini] → model: ${model}, image: ${base64Image.length} bytes (base64)`)

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [
        {
          parts: [
            { inline_data: { mime_type: 'image/jpeg', data: base64Image } },
            { text: 'Answer the question shown on screen.' }
          ]
        }
      ],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: 8192,
        thinkingConfig: { thinkingBudget: 0 }
      }
    })
  })

  console.log(`[Gemini] ← status: ${res.status}`)

  const json = await res.json()
  console.log('[Gemini] raw response:', JSON.stringify(json, null, 2))

  if (!res.ok) {
    throw new Error(`Gemini API error ${res.status}: ${JSON.stringify(json)}`)
  }

  const raw: string = json?.candidates?.[0]?.content?.parts?.[0]?.text ?? ''
  // Extract language tag if model used a fence, default to empty
  const langMatch = raw.match(/^`{3,}([\w]*)\n?/)
  const lang = langMatch?.[1] ?? ''
  // Strip all code fences
  const stripped = raw
    .replace(/^`{3,}[\w]*\n?/gm, '')
    .replace(/^`{3,}$/gm, '')
    .trim()
  // Re-wrap in a single code fence so react-markdown renders it as one block
  const text = stripped ? `\`\`\`${lang}\n${stripped}\n\`\`\`` : ''
  onChunk(text)
}
