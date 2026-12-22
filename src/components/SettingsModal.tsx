import { useState } from 'react';
import { CheckCircle2, Cpu, RefreshCw, X, AlertCircle } from 'lucide-react';
import type { AppSettings, LlmProvider, SensitivityLevel } from '../types/violin';
import { testLlmConnection, type ConnectionTestResult } from '../ai/coachClient';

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
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);

  if (!isOpen) return null;

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    const res = await testLlmConnection(draft);
    setTestResult(res);
    setTesting(false);
  };

  const handleSave = () => {
    onSave(draft);
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="panel-title">
            <Cpu size={20} color="#f4c96b" />
            <span>AI 教練與偵測設定</span>
          </div>
          <button className="pill-btn" onClick={onClose} aria-label="關閉">
            <X size={16} />
          </button>
        </div>

        <div className="form-group">
          <label className="form-label">AI 分析引擎（Provider）</label>
          <select
            className="form-select"
            value={draft.provider}
            onChange={(e) => {
              setDraft({ ...draft, provider: e.target.value as LlmProvider });
              setTestResult(null);
            }}
          >
            <option value="ollama">Ollama 本機（推薦，支援 Gemma 4 多模態）</option>
            <option value="lmstudio">LM Studio 本機（localhost:1234）</option>
            <option value="gemini">Google Gemini API（雲端）</option>
            <option value="offline">純內建離線規則教練（不需任何模型）</option>
          </select>
        </div>

        {draft.provider === 'ollama' && (
          <>
            <div className="form-group">
              <label className="form-label">Ollama 模型名稱</label>
              <input
                className="form-input"
                value={draft.ollamaModel}
                onChange={(e) => setDraft({ ...draft, ollamaModel: e.target.value })}
                placeholder="例如：gemma4 或 gemma4:e4b"
              />
            </div>

            {testResult?.models && testResult.models.length > 0 && (
              <div className="form-group">
                <label className="form-label">快速選取本機已安裝模型</label>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {testResult.models.map((m) => (
                    <button
                      key={m}
                      type="button"
                      className={`speed-pill ${draft.ollamaModel === m ? 'active' : ''}`}
                      onClick={() => setDraft({ ...draft, ollamaModel: m })}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="code-block" style={{ marginBottom: '14px' }}>
              # 本機啟動 Ollama 與 Gemma 4 步驟：
              <br />
              ollama serve
              <br />
              ollama pull gemma4
            </div>
          </>
        )}

        {draft.provider === 'lmstudio' && (
          <div className="form-group">
            <label className="form-label">LM Studio 模型識別碼</label>
            <input
              className="form-input"
              value={draft.lmstudioModel}
              onChange={(e) => setDraft({ ...draft, lmstudioModel: e.target.value })}
              placeholder="例如：gemma-4"
            />
          </div>
        )}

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
          <div style={{ marginBottom: '16px' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleTest}
              disabled={testing}
            >
              <RefreshCw size={14} />
              <span>{testing ? '測試連線中...' : '偵測本機模型 & 測試連線'}</span>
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

        <div className="toggle-row">
          <div>
            <div style={{ fontSize: '0.88rem', fontWeight: 600 }}>斷線自動降級為離線規則教練</div>
            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
              Ollama 未啟動時不報錯，自動產出小提琴基本功修正建議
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
