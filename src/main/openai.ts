const SYSTEM_PROMPT = `You are a coding assistant. Rules:
- Detect the language from the screen and use it
- Return ONE solution only — with the best possible time complexity
- ALWAYS prefer: two-pointer, sliding window, binary search, hash map, greedy over brute force nested loops
- NEVER return O(n²) or worse if a O(n log n) or O(n) solution exists
- Code questions: raw code with SHORT inline comments on key lines (keep each comment brief, one short line), no separate explanation
- Conceptual questions: one sentence max, no fluff
- NEVER use markdown code fences (no backticks, no \`\`\`)
- No prose, no alternatives, no intro, no headers (short code comments are allowed and encouraged)
- When a condition has multiple parts (&&, ||), ALWAYS split each part onto its own line inside the parentheses, like:
  while (
      condition1
      && condition2
      && condition3
  )`

const VOICE_SYSTEM_PROMPT = `You are a real-time meeting assistant. You receive an audio clip of the OTHER party speaking in a meeting, plus a few recent transcript lines for context.

Do exactly this:
1. Transcribe the audio clip (the latest utterance) into "transcript".
2. Decide if that utterance is a QUESTION or a direct request aimed at the user that deserves an answer. Greetings, small talk, the user's own filler, or statements are NOT questions. Set "is_question" accordingly.
3. If is_question is true, write a concise, correct, ready-to-say "answer". If the question is technical/coding, answer precisely. If is_question is false, set "answer" to an empty string.

Answer rules: no markdown headers, no fluff, no preamble. Keep it short and directly usable as a spoken reply. Match the language of the speaker.

Respond with ONLY a JSON object, no extra text, with exactly these keys:
{"is_question": boolean, "transcript": string, "answer": string}`

const OPENAI_URL = 'https://api.openai.com/v1/chat/completions'

// Reasoning models (gpt-5*, o-series) reject custom temperature/top_p and use
// `reasoning_effort` instead. Detect so a model override can't send invalid params.
const isReasoningModel = (model: string): boolean => /^(gpt-5|o\d)/.test(model)

// Audio chat models don't support response_format, so JSON shape is enforced via
// the prompt only. Parse defensively: the model may wrap output in markdown
// fences or add stray prose around the object. Returns {} when no object found.
function extractJsonObject(raw: string): Record<string, unknown> {
  const tryParse = (s: string): Record<string, unknown> | null => {
    try {
      const v = JSON.parse(s)
      return v && typeof v === 'object' && !Array.isArray(v) ? v : null
    } catch {
      return null
    }
  }

  const trimmed = raw.trim()
  const direct = tryParse(trimmed)
  if (direct) return direct

  // Strip a surrounding ```json ... ``` (or plain ```) fence and retry.
  const unfenced = trimmed
    .replace(/^`{3,}[\w]*\n?/, '')
    .replace(/`{3,}$/, '')
    .trim()
  const fromFence = tryParse(unfenced)
  if (fromFence) return fromFence

  // Last resort: scan for the first balanced top-level {...}, respecting strings
  // and escapes so braces inside string values don't end it early.
  const start = unfenced.indexOf('{')
  if (start !== -1) {
    let depth = 0
    let inStr = false
    let esc = false
    for (let i = start; i < unfenced.length; i++) {
      const c = unfenced[i]
      if (inStr) {
        if (esc) esc = false
        else if (c === '\\') esc = true
        else if (c === '"') inStr = false
      } else if (c === '"') inStr = true
      else if (c === '{') depth++
      else if (c === '}' && --depth === 0) {
        const obj = tryParse(unfenced.slice(start, i + 1))
        if (obj) return obj
        break
      }
    }
  }

  return {}
}

interface VoiceResult {
  isQuestion: boolean
  transcript: string
  answer: string
}

export async function askOpenAIVoice(
  wavBase64: string,
  recentTranscripts: string[]
): Promise<VoiceResult> {
  // Audio input requires an audio-capable model (gpt-audio is the GA successor
  // to gpt-4o-audio-preview).
  const model = process.env['OPENAI_VOICE_MODEL'] || 'gpt-audio'
  const apiKey = process.env['OPENAI_API_KEY']

  if (!apiKey) throw new Error('OPENAI_API_KEY is not set in environment')

  const contextText = recentTranscripts.length
    ? `Recent context (older→newer):\n${recentTranscripts.join('\n')}`
    : 'No prior context.'

  console.log(`[Voice] → model: ${model}, audio: ${wavBase64.length} bytes (base64)`)

  // Bound the request so a hung fetch can't permanently stall the utterance
  // queue (every later utterance is chained behind this one).
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 15000)

  let res: Response
  try {
    res = await fetch(OPENAI_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        modalities: ['text'],
        temperature: 0.2,
        max_completion_tokens: 2048,
        messages: [
          { role: 'system', content: VOICE_SYSTEM_PROMPT },
          {
            role: 'user',
            content: [
              { type: 'text', text: contextText },
              { type: 'input_audio', input_audio: { data: wavBase64, format: 'wav' } },
              { type: 'text', text: 'Transcribe and answer per the rules.' }
            ]
          }
        ]
        // NOTE: audio models reject response_format (both json_schema and
        // json_object), so the JSON shape is enforced via the system prompt and
        // recovered defensively by extractJsonObject() below.
      })
    })
  } catch (err) {
    if (controller.signal.aborted) throw new Error('OpenAI isteği zaman aşımına uğradı (15s)')
    throw err
  } finally {
    clearTimeout(timeout)
  }

  console.log(`[Voice] ← status: ${res.status}`)

  const json = await res.json()
  if (!res.ok) {
    console.log('[Voice] error response:', JSON.stringify(json))
    throw new Error(`OpenAI API error ${res.status}: ${JSON.stringify(json)}`)
  }

  const raw: string = json?.choices?.[0]?.message?.content ?? '{}'
  const parsed = extractJsonObject(raw) as {
    is_question?: unknown
    transcript?: unknown
    answer?: unknown
  }

  const result = {
    isQuestion: parsed.is_question === true || parsed.is_question === 'true',
    transcript: typeof parsed.transcript === 'string' ? parsed.transcript.trim() : '',
    answer: typeof parsed.answer === 'string' ? parsed.answer.trim() : ''
  }

  // Diagnostic: shows what the model actually heard and decided. Transient dev
  // log only — not persisted.
  const finishReason = json?.choices?.[0]?.finish_reason
  console.log(
    `[Voice] ← is_question=${result.isQuestion} finish=${finishReason} ` +
      `transcript="${result.transcript}" answer(${result.answer.length} chars)`
  )

  return result
}

export async function askOpenAI(
  base64Image: string,
  onChunk: (text: string) => void
): Promise<void> {
  const model = process.env['OPENAI_MODEL'] || 'gpt-5-mini'
  const apiKey = process.env['OPENAI_API_KEY']

  if (!apiKey) throw new Error('OPENAI_API_KEY is not set in environment')

  console.log(`[OpenAI] → model: ${model}, image: ${base64Image.length} bytes (base64)`)

  // OpenAI'a görseli gönder ve cevabı al
  const res = await fetch(OPENAI_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      max_completion_tokens: 8192,
      // Reasoning models tune quality via reasoning_effort; keep it low so the
      // overlay stays snappy. Non-reasoning models take a low temperature.
      ...(isReasoningModel(model)
        ? { reasoning_effort: process.env['OPENAI_REASONING_EFFORT'] || 'low' }
        : { temperature: 0.1 }),
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Answer the question shown on screen.' },
            {
              type: 'image_url',
              image_url: { url: `data:image/jpeg;base64,${base64Image}` }
            }
          ]
        }
      ]
    })
  })

  console.log(`[OpenAI] ← status: ${res.status}`)

  const json = await res.json()
  console.log('[OpenAI] raw response:', JSON.stringify(json, null, 2))

  if (!res.ok) {
    throw new Error(`OpenAI API error ${res.status}: ${JSON.stringify(json)}`)
  }

  const raw: string = json?.choices?.[0]?.message?.content ?? ''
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
