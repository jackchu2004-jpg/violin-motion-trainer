import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SETTINGS,
  type IssueKeyframe,
  type SessionSummary,
} from '../../types/violin';
import { requestCoachFeedback } from '../coachClient';

const mockSummary: SessionSummary = {
  durationSec: 25,
  modeName: '空弦長弓 60 秒穩定挑戰',
  dominantString: 'A',
  overallScore: 76,
  frameCount: 300,
  metrics: {
    shoulder: { avgScore: 68, warningRatio: 0.2, alertRatio: 0.25, worstValueText: '抬升 +26%' },
    shoulderRest: { avgScore: 88, warningRatio: 0.05, alertRatio: 0, worstValueText: '頭傾 10°' },
    leftWrist: { avgScore: 92, warningRatio: 0, alertRatio: 0, worstValueText: '172°' },
    bowHold: { avgScore: 86, warningRatio: 0.05, alertRatio: 0, worstValueText: '小指 145°' },
    rightElbow: { avgScore: 84, warningRatio: 0.1, alertRatio: 0, worstValueText: '48° (A弦)' },
    bowStraightness: { avgScore: 62, warningRatio: 0.3, alertRatio: 0.2, worstValueText: '偏移 32°' },
  },
};

const mockKeyframes: IssueKeyframe[] = [
  {
    id: 'kf-1',
    timeOffsetMs: 6200,
    issueType: 'shoulder',
    description: '肩膀放鬆異常',
    imageDataUrl: 'data:image/jpeg;base64,AAAA1234',
  },
];

describe('coachClient', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('formats Ollama multimodal payload with stripped base64 images and parses response', async () => {
    let capturedBody: Record<string, unknown> | null = null;
    globalThis.fetch = vi.fn(async (_url, init) => {
      capturedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(
        JSON.stringify({ message: { content: '🌟 表現亮點\n左手腕很平直！' } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const fb = await requestCoachFeedback(mockSummary, mockKeyframes, {
      ...DEFAULT_SETTINGS,
      provider: 'ollama',
      ollamaModel: 'gemma4',
    });

    expect(fb.providerUsed).toBe('ollama');
    expect(fb.modelName).toBe('gemma4');
    expect(fb.text).toContain('左手腕很平直');
    expect(capturedBody).not.toBeNull();
    const msgs = capturedBody!['messages'] as Array<{ role: string; images?: string[] }>;
    expect(msgs[1].images).toEqual(['AAAA1234']);
  });

  it('gracefully falls back to offline rule-based coach when Ollama is unreachable', async () => {
    globalThis.fetch = vi.fn(async () => {
      throw new Error('ECONNREFUSED');
    }) as typeof fetch;

    const fb = await requestCoachFeedback(mockSummary, mockKeyframes, {
      ...DEFAULT_SETTINGS,
      provider: 'ollama',
      autoFallback: true,
    });

    expect(fb.providerUsed).toBe('offline');
    expect(fb.fallbackReason).toContain('ECONNREFUSED');
    expect(fb.text).toContain('🌟 表現亮點');
    expect(fb.text).toContain('🎯 優先調整重點');
  });
});
