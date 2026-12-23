import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Crosshair,
  Film,
  History,
  Music,
  RefreshCw,
  Settings,
} from 'lucide-react';
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type AppView,
  type CalibrationProfile,
  type LocalModelInfo,
  type NormalizedLandmark,
  type RecordedSession,
} from './types/violin';
import { loadCalibrationProfile } from './engine/calibration';
import { deleteSession, listSessions, saveSession } from './storage/sessionDb';
import { listInstalledLocalModels } from './ai/localModelManager';
import { PracticeStudio } from './components/PracticeStudio';
import { ReplayStudio } from './components/ReplayStudio';
import { HistoryView } from './components/HistoryView';
import { CalibrationModal } from './components/CalibrationModal';
import { SettingsModal } from './components/SettingsModal';

const SETTINGS_STORAGE_KEY = 'violin_settings_v1';

function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<AppSettings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export default function App() {
  const [view, setView] = useState<AppView>('practice');
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [calibration, setCalibration] = useState<CalibrationProfile | null>(() =>
    loadCalibrationProfile()
  );
  const [sessions, setSessions] = useState<RecordedSession[]>([]);
  const [selectedReplay, setSelectedReplay] = useState<RecordedSession | null>(null);
  const [installedModels, setInstalledModels] = useState<LocalModelInfo[]>([]);
  const [refreshingModels, setRefreshingModels] = useState(false);

  const [calibrationOpen, setCalibrationOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isTrackingActive, setIsTrackingActive] = useState(false);
  const latestPoseRef = useRef<NormalizedLandmark[] | null>(null);

  useEffect(() => {
    void listSessions().then((rows) => {
      setSessions(rows);
      if (rows.length > 0) {
        setSelectedReplay((prev) => prev ?? rows[0]);
      }
    });
  }, []);

  const refreshLocalModels = useCallback(async (curr: AppSettings) => {
    if (
      curr.provider !== 'ollama' &&
      curr.provider !== 'lmstudio' &&
      curr.provider !== 'custom-local'
    ) {
      setInstalledModels([]);
      return;
    }
    setRefreshingModels(true);
    try {
      const list = await listInstalledLocalModels(
        curr.provider,
        curr.customLocalBaseUrl
      );
      setInstalledModels(list);
    } finally {
      setRefreshingModels(false);
    }
  }, []);

  useEffect(() => {
    void refreshLocalModels(settings);
  }, [settings.provider, settings.customLocalBaseUrl, refreshLocalModels]);

  const handleSaveSettings = (next: AppSettings) => {
    setSettings(next);
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage error
    }
  };

  const handleQuickModelSelect = (value: string) => {
    if (value === '__open_settings__') {
      setSettingsOpen(true);
      return;
    }
    if (value === '__offline__') {
      handleSaveSettings({ ...settings, provider: 'offline' });
      return;
    }
    if (settings.provider === 'ollama') {
      handleSaveSettings({ ...settings, ollamaModel: value });
    } else if (settings.provider === 'lmstudio') {
      handleSaveSettings({ ...settings, lmstudioModel: value });
    } else if (settings.provider === 'custom-local') {
      handleSaveSettings({ ...settings, customLocalModel: value });
    }
  };

  const handleSessionSaved = (session: RecordedSession) => {
    setSessions((prev) => [session, ...prev]);
    setSelectedReplay(session);
    void saveSession(session);
  };

  const handleDeleteSession = async (id: string) => {
    await deleteSession(id);
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== id);
      if (selectedReplay?.id === id) {
        setSelectedReplay(next[0] ?? null);
      }
      return next;
    });
  };

  const handleOpenReplay = (session: RecordedSession) => {
    setSelectedReplay(session);
    setView('replay');
  };

  const activeModelValue =
    settings.provider === 'ollama'
      ? settings.ollamaModel
      : settings.provider === 'lmstudio'
        ? settings.lmstudioModel
        : settings.provider === 'custom-local'
          ? settings.customLocalModel
          : settings.provider === 'gemini'
            ? settings.geminiModel
            : '離線規則教練';

  const providerLabel =
    settings.provider === 'ollama'
      ? `Ollama · ${settings.ollamaModel}`
      : settings.provider === 'lmstudio'
        ? `LM Studio · ${settings.lmstudioModel}`
        : settings.provider === 'custom-local'
          ? `自訂本地 · ${settings.customLocalModel}`
          : settings.provider === 'gemini'
            ? `Gemini · ${settings.geminiModel}`
            : '離線規則教練';

  const isLocalLlmProvider =
    settings.provider === 'ollama' ||
    settings.provider === 'lmstudio' ||
    settings.provider === 'custom-local';

  return (
    <div className="app-shell">
      <header className="studio-header">
        <div className="brand-group">
          <div className="brand-logo">
            <Music size={20} />
          </div>
          <div>
            <div className="brand-title">ViolinMotion AI</div>
            <div className="brand-subtitle">小提琴動作捕捉 · {providerLabel}</div>
          </div>
        </div>

        <nav className="nav-tabs" aria-label="主導覽">
          <button
            className={`nav-tab ${view === 'practice' ? 'active' : ''}`}
            onClick={() => setView('practice')}
          >
            <Activity size={16} />
            <span>練琴室</span>
          </button>
          <button
            className={`nav-tab ${view === 'replay' ? 'active' : ''}`}
            onClick={() => setView('replay')}
          >
            <Film size={16} />
            <span>慢動作回放</span>
          </button>
          <button
            className={`nav-tab ${view === 'history' ? 'active' : ''}`}
            onClick={() => setView('history')}
          >
            <History size={16} />
            <span>練習紀錄 ({sessions.length})</span>
          </button>
        </nav>

        <div className="header-actions">
          <button
            className={`pill-btn ${calibration ? 'calibrated' : 'needs-cal'}`}
            onClick={() => setCalibrationOpen(true)}
          >
            <Crosshair size={14} />
            <span>{calibration ? '已校正基準線' : '5 秒個人校正'}</span>
          </button>

          {isLocalLlmProvider && (
            <div className="header-model-switcher" title="快速切換本機已安裝的模型">
              <span
                className={`status-dot ${installedModels.length > 0 ? 'good' : 'warning'}`}
              />
              <select
                className="header-model-select"
                aria-label="快速切換本地模型"
                value={activeModelValue}
                onChange={(e) => handleQuickModelSelect(e.target.value)}
              >
                {!installedModels.some((m) => m.name === activeModelValue) && (
                  <option value={activeModelValue}>
                    {settings.provider}: {activeModelValue}
                  </option>
                )}
                {installedModels.map((m) => (
                  <option key={m.name} value={m.name}>
                    {m.name}
                  </option>
                ))}
                <option value="__offline__">切換為離線規則教練</option>
                <option value="__open_settings__">⚙️ 更換引擎 / 下載新本地模型...</option>
              </select>
              <button
                className="header-refresh-btn"
                onClick={() => void refreshLocalModels(settings)}
                disabled={refreshingModels}
                title="重新掃描本機已安裝模型"
                aria-label="重新掃描本機已安裝模型"
              >
                <RefreshCw size={13} />
              </button>
            </div>
          )}

          <button className="pill-btn" onClick={() => setSettingsOpen(true)}>
            {!isLocalLlmProvider && (
              <span
                className={`status-dot ${settings.provider === 'offline' ? 'offline' : 'good'}`}
              />
            )}
            <span>{isLocalLlmProvider ? '模型與設定' : providerLabel}</span>
            <Settings size={14} />
          </button>
        </div>
      </header>

      <main className="main-content">
        {view === 'practice' && (
          <PracticeStudio
            settings={settings}
            calibration={calibration}
            latestPoseRef={latestPoseRef}
            onTrackingChange={setIsTrackingActive}
            onSessionSaved={handleSessionSaved}
            onOpenReplay={handleOpenReplay}
          />
        )}
        {view === 'replay' && (
          <ReplayStudio
            session={selectedReplay}
            calibration={calibration}
            onGoPractice={() => setView('practice')}
          />
        )}
        {view === 'history' && (
          <HistoryView
            sessions={sessions}
            onOpenReplay={handleOpenReplay}
            onDeleteSession={handleDeleteSession}
            onGoPractice={() => setView('practice')}
          />
        )}
      </main>

      <CalibrationModal
        isOpen={calibrationOpen}
        onClose={() => setCalibrationOpen(false)}
        currentProfile={calibration}
        latestPoseRef={latestPoseRef}
        isTrackingActive={isTrackingActive}
        onCalibrated={setCalibration}
      />

      <SettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onSave={handleSaveSettings}
      />
    </div>
  );
}
