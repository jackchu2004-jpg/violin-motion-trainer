import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Cpu,
  Download,
  RefreshCw,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  LlmProvider,
  LocalModelInfo,
  PoseModelVariant,
  SensitivityLevel,
} from '../types/violin';
import { testLlmConnection, type ConnectionTestResult } from '../ai/coachClient';
import {
  formatModelSize,
  listInstalledLocalModels,
  pullOllamaModel,
  RECOMMENDED_OLLAMA_MODELS,
  type OllamaPullProgress,
} from '../ai/localModelManager';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: AppSettings;
  onSave: (next: AppSettings) => void;
}

export function SettingsModal({
  isOpen,
  onClose,
  settings,
  onSave,
}: SettingsModalProps) {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [installedModels, setInstalledModels] = useState<LocalModelInfo[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);

  // In-app Ollama model downloader state
  const [pullModelInput, setPullModelInput] = useState('gemma4:e4b');
  const [pulling, setPulling] = useState(false);
  const [pullProgress, setPullProgress] = useState<OllamaPullProgress | null>(null);
  const [pullError, setPullError] = useState<string>('');
  const pullAbortRef = useRef<AbortController | null>(null);

  const scanLocalModels = useCallback(
    async (provider: LlmProvider, customBaseUrl: string) => {
      if (
        provider !== 'ollama' &&
        provider !== 'lmstudio' &&
        provider !== 'custom-local'
      ) {
        setInstalledModels([]);
        return;
      }
      setLoadingModels(true);
      try {
        const models = await listInstalledLocalModels(provider, customBaseUrl);
        setInstalledModels(models);
      } finally {
        setLoadingModels(false);
      }
    },
    []
  );

  // Sync draft whenever modal opens and auto-scan local models
  useEffect(() => {
    if (!isOpen) return;
    setDraft(settings);
    setTestResult(null);
    setPullError('');
    setPullProgress(null);
    void scanLocalModels(settings.provider, settings.customLocalBaseUrl);
  }, [isOpen, settings, scanLocalModels]);

  useEffect(() => {
    return () => {
      pullAbortRef.current?.abort();
    };
  }, []);

  if (!isOpen) return null;

  const handleProviderChange = (nextProvider: LlmProvider) => {
    const nextDraft = { ...draft, provider: nextProvider };
    setDraft(nextDraft);
    setTestResult(null);
    void scanLocalModels(nextProvider, nextDraft.customLocalBaseUrl);
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    const [res] = await Promise.all([
      testLlmConnection(draft),
      scanLocalModels(draft.provider, draft.customLocalBaseUrl),
    ]);
    setTestResult(res);
    setTesting(false);
  };

  const handleSelectModel = (modelName: string) => {
    if (draft.provider === 'ollama') {
      setDraft({ ...draft, ollamaModel: modelName });
    } else if (draft.provider === 'lmstudio') {
      setDraft({ ...draft, lmstudioModel: modelName });
    } else if (draft.provider === 'custom-local') {
      setDraft({ ...draft, customLocalModel: modelName });
    }
  };

  const handlePullOllamaModel = async (targetName?: string) => {
    const name = (targetName ?? pullModelInput).trim();
    if (!name || pulling) return;
    setPullModelInput(name);
    setPulling(true);
    setPullError('');
    setPullProgress({ status: '正在連線至本機 Ollama 開始下載...', percent: 0 });
    const controller = new AbortController();
    pullAbortRef.current = controller;

    try {
      await pullOllamaModel(
        name,
        (prog) => setPullProgress(prog),
        controller.signal
      );
      setPullProgress({ status: `下載完成！已自動選用 ${name}`, percent: 100 });
      setDraft((prev) => ({ ...prev, ollamaModel: name }));
      await scanLocalModels('ollama', draft.customLocalBaseUrl);
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setPullError('已取消下載');
      } else {
        setPullError(
          `下載失敗（${err instanceof Error ? err.message : String(err)}）。請確認本機已執行 ollama serve。`
        );
      }
      setPullProgress(null);
    } finally {
      setPulling(false);
      pullAbortRef.current = null;
    }
  };

  const handleSave = () => {
    onSave(draft);
    onClose();
  };

  const currentLocalModelName =
    draft.provider === 'ollama'
      ? draft.ollamaModel
      : draft.provider === 'lmstudio'
        ? draft.lmstudioModel
        : draft.customLocalModel;

  const isLocalProvider =
    draft.provider === 'ollama' ||
    draft.provider === 'lmstudio' ||
    draft.provider === 'custom-local';

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="panel-title">
            <Cpu size={20} color="#f4c96b" />
            <span>本地模型切換與系統設定</span>
          </div>
          <button className="pill-btn" onClick={onClose} aria-label="關閉">
            <X size={16} />
          </button>
        </div>

        {/* 1. Local LLM Provider Selection */}
        <div className="form-group">
          <label className="form-label">AI 分析與識譜引擎（Provider）</label>
          <select
            className="form-select"
            value={draft.provider}
            onChange={(e) => handleProviderChange(e.target.value as LlmProvider)}
          >
            <option value="ollama">Ollama 本機（預設 localhost:11434，支援多模態）</option>
            <option value="lmstudio">LM Studio 本機（預設 localhost:1234）</option>
            <option value="custom-local">自訂本地 OpenAI 相容服務（llama.cpp / MLX / vLLM）</option>
            <option value="gemini">Google Gemini API（雲端）</option>
            <option value="offline">純內建離線規則教練（不需任何模型）</option>
          </select>
        </div>

        {/* 2. Installed Local Models Auto-Scanned Switcher */}
        {isLocalProvider && (
          <div className="local-model-box">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '8px',
              }}
            >
              <span className="form-label" style={{ margin: 0 }}>
                本機已安裝模型（點擊即可更換）
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void scanLocalModels(draft.provider, draft.customLocalBaseUrl)}
                disabled={loadingModels}
              >
                <RefreshCw size={12} />
                <span>{loadingModels ? '掃描中...' : '重新掃描'}</span>
              </button>
            </div>

            {installedModels.length > 0 ? (
              <div className="model-chip-grid">
                {installedModels.map((m) => {
                  const selected = currentLocalModelName === m.name;
                  const sizeLabel = formatModelSize(m.sizeBytes);
                  return (
                    <button
                      key={m.name}
                      type="button"
                      className={`model-choice-card ${selected ? 'active' : ''}`}
                      onClick={() => handleSelectModel(m.name)}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        {selected && <Check size={14} color="#111318" />}
                        <span style={{ fontWeight: 700, fontFamily: 'var(--font-mono)', fontSize: '0.82rem' }}>
                          {m.name}
                        </span>
                      </div>
                      {sizeLabel && (
                        <span
                          style={{
                            fontSize: '0.72rem',
                            opacity: selected ? 0.85 : 0.7,
                          }}
                        >
                          {sizeLabel}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '8px' }}>
                {loadingModels
                  ? '正在掃描本機服務已安裝的模型...'
                  : '尚未偵測到已安裝模型（請確認本機服務已啟動，或直接手動輸入模型名稱）'}
              </div>
            )}

            {draft.provider === 'custom-local' && (
              <div className="form-group" style={{ marginTop: '10px', marginBottom: '8px' }}>
                <label className="form-label">自訂本地端點 Base URL（需含 /v1）</label>
                <input
                  className="form-input"
                  value={draft.customLocalBaseUrl}
                  onChange={(e) =>
                    setDraft({ ...draft, customLocalBaseUrl: e.target.value })
                  }
                  placeholder="http://127.0.0.1:8080/v1"
                />
              </div>
            )}

            <div className="form-group" style={{ marginTop: '10px', marginBottom: 0 }}>
              <label className="form-label">手動指定模型名稱 / Tag</label>
              <input
                className="form-input"
                value={currentLocalModelName}
                onChange={(e) => handleSelectModel(e.target.value)}
                placeholder={
                  draft.provider === 'ollama'
                    ? '例如：gemma4:26b、gemma4:e4b、qwen2.5vl:7b'
                    : '輸入模型識別碼'
                }
              />
            </div>
          </div>
        )}

        {/* 3. In-App Ollama Model Downloader (Pull) */}
        {draft.provider === 'ollama' && (
          <div className="local-model-box" style={{ marginTop: '12px' }}>
            <div className="form-label" style={{ marginBottom: '8px' }}>
              直接在網頁下載新 Ollama 本地模型（免開終端機）
            </div>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '10px' }}>
              {RECOMMENDED_OLLAMA_MODELS.map((rec) => (
                <button
                  key={rec.name}
                  type="button"
                  className="speed-pill"
                  disabled={pulling}
                  title={rec.note}
                  onClick={() => setPullModelInput(rec.name)}
                >
                  {rec.name}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                className="form-input"
                value={pullModelInput}
                disabled={pulling}
                onChange={(e) => setPullModelInput(e.target.value)}
                placeholder="輸入 Ollama 模型名稱，例如 gemma4:e4b"
              />
              {!pulling ? (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  style={{ whiteSpace: 'nowrap' }}
                  onClick={() => void handlePullOllamaModel()}
                >
                  <Download size={14} />
                  <span>下載模型</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  style={{ whiteSpace: 'nowrap' }}
                  onClick={() => pullAbortRef.current?.abort()}
                >
                  取消
                </button>
              )}
            </div>

            {pullProgress && (
              <div style={{ marginTop: '10px' }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: '0.76rem',
                    color: 'var(--accent-gold)',
                    marginBottom: '4px',
                  }}
                >
                  <span>{pullProgress.status}</span>
                  <span>{pullProgress.percent !== null ? `${pullProgress.percent}%` : ''}</span>
                </div>
                <div className="metric-bar-track">
                  <div
                    className="metric-bar-fill"
                    style={{
                      width: `${pullProgress.percent ?? 30}%`,
                      background: 'var(--accent-amber)',
                    }}
                  />
                </div>
              </div>
            )}

            {pullError && (
              <div className="coach-fallback-note" style={{ marginTop: '8px', marginBottom: 0 }}>
                {pullError}
              </div>
            )}
          </div>
        )}

        {/* Cloud Gemini Fields */}
        {draft.provider === 'gemini' && (
          <>
            <div className="form-group">
              <label className="form-label">Gemini 模型名稱</label>
              <input
                className="form-input"
                value={draft.geminiModel}
                onChange={(e) => setDraft({ ...draft, geminiModel: e.target.value })}
                placeholder="gemini-2.5-flash"
              />
            </div>
            <div className="form-group">
              <label className="form-label">Gemini API Key（僅儲存於本機瀏覽器）</label>
              <input
                type="password"
                className="form-input"
                value={draft.geminiApiKey}
                onChange={(e) => setDraft({ ...draft, geminiApiKey: e.target.value })}
                placeholder="AIza..."
              />
            </div>
          </>
        )}

        {draft.provider !== 'offline' && (
          <div style={{ margin: '14px 0 16px' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleTest}
              disabled={testing}
            >
              <RefreshCw size={14} />
              <span>{testing ? '測試連線中...' : '測試連線狀態'}</span>
            </button>

            {testResult && (
              <div
                style={{
                  marginTop: '10px',
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '0.82rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  background: testResult.ok
                    ? 'var(--status-good-soft)'
                    : 'var(--status-alert-soft)',
                  color: testResult.ok ? '#86efac' : '#fca5a5',
                }}
              >
                {testResult.ok ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
                <span>{testResult.message}</span>
              </div>
            )}
          </div>
        )}

        {/* 4. Local MediaPipe Motion-Capture Pose Model Selector */}
        <div className="form-group" style={{ paddingTop: '10px', borderTop: '1px solid var(--border-subtle)' }}>
          <label className="form-label">本地動作捕捉骨架模型（MediaPipe Pose，100% 離線內建）</label>
          <select
            className="form-select"
            value={draft.poseModelVariant}
            onChange={(e) =>
              setDraft({ ...draft, poseModelVariant: e.target.value as PoseModelVariant })
            }
          >
            <option value="lite">Lite 輕量高速版（預設，高幀率省電，適合所有裝置）</option>
            <option value="full">Full 高精度骨架版（肩頸與手臂關節更穩，適合 Apple Silicon Mac）</option>
          </select>
        </div>

        <div className="toggle-row">
          <div>
            <div style={{ fontSize: '0.88rem', fontWeight: 600 }}>斷線自動降級為離線規則教練</div>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
              本地模型未啟動時不報錯，自動產出小提琴基本功修正建議
            </div>
          </div>
          <input
            type="checkbox"
            checked={draft.autoFallback}
            onChange={(e) => setDraft({ ...draft, autoFallback: e.target.checked })}
          />
        </div>

        <div className="toggle-row">
          <div>
            <div style={{ fontSize: '0.88rem', fontWeight: 600 }}>點評完成後自動語音朗讀</div>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
              練習停頓後用中文語音唸出 AI 老師建議，不需走近看螢幕
            </div>
          </div>
          <input
            type="checkbox"
            checked={draft.autoSpeakFeedback}
            onChange={(e) => setDraft({ ...draft, autoSpeakFeedback: e.target.checked })}
          />
        </div>

        <div className="form-group" style={{ marginTop: '14px' }}>
          <label className="form-label">放下弓後自動觸發 AI 點評秒數</label>
          <select
            className="form-select"
            value={draft.autoPauseSec}
            onChange={(e) => setDraft({ ...draft, autoPauseSec: Number(e.target.value) })}
          >
            <option value={3}>3 秒（推薦）</option>
            <option value={5}>5 秒</option>
            <option value={0}>關閉自動觸發（僅手動點擊分析）</option>
          </select>
        </div>

        <div className="form-group">
          <label className="form-label">姿勢偵測嚴格度</label>
          <select
            className="form-select"
            value={draft.sensitivity}
            onChange={(e) =>
              setDraft({ ...draft, sensitivity: e.target.value as SensitivityLevel })
            }
          >
            <option value="relaxed">初學寬鬆（容忍度較高）</option>
            <option value="standard">標準（推薦）</option>
            <option value="strict">嚴格（進階微調）</option>
          </select>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '20px' }}>
          <button className="btn btn-secondary" onClick={onClose}>
            取消
          </button>
          <button className="btn btn-primary" onClick={handleSave}>
            儲存設定
          </button>
        </div>
      </div>
    </div>
  );
}
