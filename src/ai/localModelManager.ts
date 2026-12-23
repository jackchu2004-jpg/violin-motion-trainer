import type { LocalModelInfo } from '../types/violin';

export interface OllamaPullProgress {
  status: string;
  percent: number | null;
  completed?: number;
  total?: number;
}

export const RECOMMENDED_OLLAMA_MODELS: Array<{
  name: string;
  label: string;
  note: string;
}> = [
  { name: 'gemma4:e4b', label: 'Gemma 4 E4B', note: '輕量快速多模態（推薦）' },
  { name: 'gemma4:12b', label: 'Gemma 4 12B', note: '平衡速度與精準度' },
  { name: 'gemma4:26b', label: 'Gemma 4 26B', note: '高階視覺與深度點評' },
  { name: 'gemma3:4b', label: 'Gemma 3 4B', note: '極速輕量視覺模型' },
  { name: 'qwen2.5vl:7b', label: 'Qwen2.5-VL 7B', note: '中文視覺多模態強項' },
];

export function formatModelSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = bytes / (1024 * 1024);
  return `${Math.round(mb)} MB`;
}

export async function listInstalledLocalModels(
  provider: 'ollama' | 'lmstudio' | 'custom-local',
  customBaseUrl?: string
): Promise<LocalModelInfo[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    if (provider === 'ollama') {
      const res = await fetch('/api/ollama/api/tags', {
        method: 'GET',
        signal: controller.signal,
      });
      if (!res.ok) return [];
      const data = (await res.json()) as {
        models?: Array<{
          name: string;
          size?: number;
          details?: { family?: string; parameter_size?: string };
        }>;
      };
      if (!Array.isArray(data.models)) return [];
      return data.models.map((m) => ({
        name: m.name,
        sizeBytes: m.size,
        family: m.details?.family,
        parameterSize: m.details?.parameter_size,
        provider: 'ollama',
      }));
    }

    if (provider === 'lmstudio') {
      const res = await fetch('/api/lmstudio/v1/models', {
        method: 'GET',
        signal: controller.signal,
      });
      if (!res.ok) return [];
      const data = (await res.json()) as { data?: Array<{ id: string }> };
      if (!Array.isArray(data.data)) return [];
      return data.data.map((m) => ({
        name: m.id,
        provider: 'lmstudio',
      }));
    }

    if (provider === 'custom-local' && customBaseUrl) {
      const base = customBaseUrl.trim().replace(/\/$/, '');
      if (!base) return [];
      const res = await fetch(`${base}/models`, {
        method: 'GET',
        signal: controller.signal,
      });
      if (!res.ok) return [];
      const data = (await res.json()) as { data?: Array<{ id: string }> };
      if (!Array.isArray(data.data)) return [];
      return data.data.map((m) => ({
        name: m.id,
        provider: 'custom-local',
      }));
    }
    return [];
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Pulls (downloads) a new model directly into local Ollama via /api/ollama/api/pull
 * with real-time NDJSON streaming progress callbacks.
 */
export async function pullOllamaModel(
  modelName: string,
  onProgress?: (progress: OllamaPullProgress) => void,
  signal?: AbortSignal
): Promise<void> {
  const cleanName = modelName.trim();
  if (!cleanName) {
    throw new Error('請輸入要下載的 Ollama 模型名稱');
  }

  const res = await fetch('/api/ollama/api/pull', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: cleanName, stream: true }),
    signal,
  });

  if (!res.ok) {
    throw new Error(`Ollama 下載請求失敗 (HTTP ${res.status})`);
  }

  if (!res.body) {
    onProgress?.({ status: '下載完成', percent: 100 });
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const chunk = JSON.parse(trimmed) as {
        status?: string;
        completed?: number;
        total?: number;
        error?: string;
      };
      if (chunk.error) {
        throw new Error(chunk.error);
      }
      const percent =
        typeof chunk.total === 'number' &&
        chunk.total > 0 &&
        typeof chunk.completed === 'number'
          ? Math.min(100, Math.round((chunk.completed / chunk.total) * 100))
          : null;
      onProgress?.({
        status: chunk.status ?? '處理中...',
        percent,
        completed: chunk.completed,
        total: chunk.total,
      });
    }
  }

  if (buffer.trim()) {
    const chunk = JSON.parse(buffer.trim()) as { error?: string; status?: string };
    if (chunk.error) throw new Error(chunk.error);
    onProgress?.({ status: chunk.status ?? 'success', percent: 100 });
  }
}
