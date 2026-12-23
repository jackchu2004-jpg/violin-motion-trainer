import type {
  AppSettings,
  CoachFeedback,
  IssueKeyframe,
  SessionSummary,
} from '../types/violin';
import {
  buildCoachUserPrompt,
  COACH_SYSTEM_PROMPT,
  stripDataUrlPrefix,
} from './promptBuilder';
import { generateOfflineFeedback } from './offlineFallback';
import { resolveOllamaModelName } from '../music/imageScoreRecognizer';

const REQUEST_TIMEOUT_MS = 45000;

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = REQUEST_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export interface ConnectionTestResult {
  ok: boolean;
  message: string;
  models?: string[];
}

export async function testLlmConnection(
  settings: AppSettings
): Promise<ConnectionTestResult> {
  if (settings.provider === 'offline') {
    return { ok: true, message: '已選擇內建離線規則教練（不需連線）' };
  }

  try {
    if (settings.provider === 'ollama') {
      const res = await fetchWithTimeout('/api/ollama/api/tags', { method: 'GET' }, 6000);
      if (!res.ok) {
        return {
          ok: false,
          message: `Ollama 回應異常 (HTTP ${res.status})，請確認已執行 ollama serve`,
        };
      }
      const data = (await res.json()) as { models?: Array<{ name: string }> };
      const models = (data.models ?? []).map((m) => m.name);
      const hasTarget = models.some(
        (m) => m === settings.ollamaModel || m.startsWith(`${settings.ollamaModel}:`)
      );
      if (models.length === 0) {
        return {
          ok: true,
          models,
          message: 'Ollama 服務已連線，但尚未下載任何模型（請執行 ollama pull gemma4）',
        };
      }
      return {
        ok: true,
        models,
        message: hasTarget
          ? `連線成功！已偵測到模型 ${settings.ollamaModel}（共 ${models.length} 個本機模型）`
          : `Ollama 已連線（共 ${models.length} 個模型），請從清單選擇或執行 ollama pull ${settings.ollamaModel}`,
      };
    }

    if (settings.provider === 'lmstudio') {
      const res = await fetchWithTimeout('/api/lmstudio/v1/models', { method: 'GET' }, 6000);
      if (!res.ok) {
        return {
          ok: false,
          message: `LM Studio 回應異常 (HTTP ${res.status})，請確認已開啟 Local Server (1234)`,
        };
      }
      const data = (await res.json()) as { data?: Array<{ id: string }> };
      const models = (data.data ?? []).map((m) => m.id);
      return {
        ok: true,
        models,
        message: `LM Studio 已連線（偵測到 ${models.length} 個載入模型）`,
      };
    }

    if (settings.provider === 'custom-local') {
      const base = settings.customLocalBaseUrl.trim().replace(/\/$/, '');
      if (!base) {
        return { ok: false, message: '請輸入自訂本地伺服器位址（例如 http://127.0.0.1:8080/v1）' };
      }
      const res = await fetchWithTimeout(`${base}/models`, { method: 'GET' }, 6000);
      if (!res.ok) {
        return {
          ok: false,
          message: `自訂本地服務回應異常 (HTTP ${res.status})，請確認服務已啟動並允許 CORS`,
        };
      }
      const data = (await res.json()) as { data?: Array<{ id: string }> };
      const models = (data.data ?? []).map((m) => m.id);
      return {
        ok: true,
        models,
        message: `自訂本地端點連線成功（偵測到 ${models.length} 個模型）`,
      };
    }

    if (settings.provider === 'gemini') {
      if (!settings.geminiApiKey.trim()) {
        return { ok: false, message: '請先輸入 Gemini API Key' };
      }
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(settings.geminiModel)}?key=${encodeURIComponent(settings.geminiApiKey.trim())}`;
      const res = await fetchWithTimeout(url, { method: 'GET' }, 8000);
      if (!res.ok) {
        return {
          ok: false,
          message: `Gemini API 驗證失敗 (HTTP ${res.status})，請檢查 API Key 與模型名稱`,
        };
      }
      return { ok: true, message: `Gemini API (${settings.geminiModel}) 驗證成功！` };
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      message: `無法連線至 ${settings.provider}（${msg}）。請確認本機服務已啟動。`,
    };
  }

  return { ok: false, message: '未知的 AI Provider 設定' };
}

export async function requestCoachFeedback(
  summary: SessionSummary,
  keyframes: IssueKeyframe[],
  settings: AppSettings
): Promise<CoachFeedback> {
  if (settings.provider === 'offline') {
    return generateOfflineFeedback(summary);
  }

  const userPrompt = buildCoachUserPrompt(summary, keyframes);
  const topKeyframes = keyframes.slice(0, 3);

  try {
    if (settings.provider === 'ollama') {
      const resolvedModel = await resolveOllamaModelName(settings.ollamaModel || 'gemma4');
      const images = topKeyframes.map((kf) => stripDataUrlPrefix(kf.imageDataUrl));
      const payload = {
        model: resolvedModel,
        stream: false,
        messages: [
          { role: 'system', content: COACH_SYSTEM_PROMPT },
          {
            role: 'user',
            content: userPrompt,
            ...(images.length > 0 ? { images } : {}),
          },
        ],
      };

      const res = await fetchWithTimeout('/api/ollama/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        throw new Error(`Ollama HTTP ${res.status}`);
      }
      const data = (await res.json()) as { message?: { content?: string } };
      const text = data.message?.content?.trim();
      if (!text) {
        throw new Error('Ollama 回傳空白內容');
      }

      return {
        id: `fb-${Date.now()}`,
        createdAt: Date.now(),
        text,
        providerUsed: 'ollama',
        modelName: resolvedModel,
      };
    }

    if (settings.provider === 'lmstudio' || settings.provider === 'custom-local') {
      const endpoint =
        settings.provider === 'lmstudio'
          ? '/api/lmstudio/v1/chat/completions'
          : `${settings.customLocalBaseUrl.trim().replace(/\/$/, '')}/chat/completions`;
      const modelName =
        settings.provider === 'lmstudio'
          ? settings.lmstudioModel || 'gemma-4'
          : settings.customLocalModel || 'default';

      const contentParts: Array<
        { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }
      > = [{ type: 'text', text: userPrompt }];
      for (const kf of topKeyframes) {
        contentParts.push({ type: 'image_url', image_url: { url: kf.imageDataUrl } });
      }

      const payload = {
        model: modelName,
        messages: [
          { role: 'system', content: COACH_SYSTEM_PROMPT },
          { role: 'user', content: contentParts },
        ],
        temperature: 0.6,
      };

      const res = await fetchWithTimeout(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        throw new Error(`${settings.provider} HTTP ${res.status}`);
      }
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = data.choices?.[0]?.message?.content?.trim();
      if (!text) {
        throw new Error('本地模型回傳空白內容');
      }

      return {
        id: `fb-${Date.now()}`,
        createdAt: Date.now(),
        text,
        providerUsed: settings.provider,
        modelName,
      };
    }

    if (settings.provider === 'gemini') {
      if (!settings.geminiApiKey.trim()) {
        throw new Error('尚未填寫 Gemini API Key');
      }
      const parts: Array<
        { text: string } | { inline_data: { mime_type: string; data: string } }
      > = [{ text: `${COACH_SYSTEM_PROMPT}\n\n${userPrompt}` }];

      for (const kf of topKeyframes) {
        parts.push({
          inline_data: {
            mime_type: 'image/jpeg',
            data: stripDataUrlPrefix(kf.imageDataUrl),
          },
        });
      }

      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(settings.geminiModel)}:generateContent?key=${encodeURIComponent(settings.geminiApiKey.trim())}`;
      const res = await fetchWithTimeout(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts }] }),
      });

      if (!res.ok) {
        throw new Error(`Gemini API HTTP ${res.status}`);
      }
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (!text) {
        throw new Error('Gemini API 回傳空白內容');
      }

      return {
        id: `fb-${Date.now()}`,
        createdAt: Date.now(),
        text,
        providerUsed: 'gemini',
        modelName: settings.geminiModel,
      };
    }
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    if (settings.autoFallback) {
      return generateOfflineFeedback(
        summary,
        `無法連線至 ${settings.provider}（${reason}），已自動切換為內建離線規則教練。`
      );
    }
    throw err;
  }

  return generateOfflineFeedback(summary);
}
