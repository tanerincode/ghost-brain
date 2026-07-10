// Shared types for the voice feature, used by both main and renderer.

export type VoiceCaptureMode = 'auto' | 'native' | 'blackhole'

export type VoiceStatus = 'idle' | 'listening' | 'thinking' | 'error'

/** A completed speech segment, encoded as a base64 16-bit PCM mono WAV. */
export interface UtterancePayload {
  wavBase64: string
  sampleRate: number
  /** How the audio was captured, for diagnostics. */
  source: 'native' | 'blackhole'
}

/** Result of asking the model about an utterance. */
export interface VoiceAnswer {
  isQuestion: boolean
  transcript: string
  answer: string
}

export const VOICE_SAMPLE_RATE = 16000

/** How many recent transcripts to keep as conversational context. */
export const VOICE_CONTEXT_SIZE = 5
