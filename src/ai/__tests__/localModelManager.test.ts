import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatModelSize,
  listInstalledLocalModels,
  pullOllamaModel,
} from '../localModelManager';
import { resolveOllamaModelName } from '../../music/imageScoreRecognizer';

describe('localModelManager', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('lists installed Ollama and LM Studio models cleanly with formatted sizes', async () => {
    globalThis.fetch = vi.fn(async (url) => {
      if (String(url).includes('/api/ollama/api/tags')) {
        return new Response(
          JSON.stringify({
            models: [
              { name: 'gemma4:26b', size: 16_146_867_483 },
              { name: 'qwen2.5vl:7b', size: 5_200_000_000 },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({ data: [{ id: 'gemma-4-local' }] }),
        { status: 200 }
      );
    }) as typeof fetch;

    const ollamaList = await listInstalledLocalModels('ollama');
    expect(ollamaList).toHaveLength(2);
    expect(ollamaList[0].name).toBe('gemma4:26b');
    expect(formatModelSize(ollamaList[0].sizeBytes)).toBe('15.0 GB');

    const lmList = await listInstalledLocalModels('lmstudio');
    expect(lmList).toHaveLength(1);
    expect(lmList[0].name).toBe('gemma-4-local');
  });

  it('streams NDJSON download progress when pulling a new Ollama model', async () => {
    const ndjson = [
      JSON.stringify({ status: 'pulling manifest' }),
      JSON.stringify({ status: 'downloading', completed: 50, total: 100 }),
      JSON.stringify({ status: 'success', completed: 100, total: 100 }),
    ].join('\n');

    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(ndjson));
        controller.close();
      },
    });

    globalThis.fetch = vi.fn(async () => new Response(stream, { status: 200 })) as typeof fetch;

    const percents: Array<number | null> = [];
    await pullOllamaModel('gemma4:e4b', (p) => percents.push(p.percent));
    expect(percents).toEqual([null, 50, 100]);
  });

  it('respects explicitly selected non-default Ollama models without overriding back to gemma4', async () => {
    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          models: [{ name: 'gemma4:26b' }, { name: 'qwen2.5vl:7b' }],
        }),
        { status: 200 }
      )
    ) as typeof fetch;

    expect(await resolveOllamaModelName('qwen2.5vl:7b')).toBe('qwen2.5vl:7b');
    expect(await resolveOllamaModelName('gemma4')).toBe('gemma4:26b');
    expect(await resolveOllamaModelName('llama3.2-vision')).toBe('llama3.2-vision');
  });
});
