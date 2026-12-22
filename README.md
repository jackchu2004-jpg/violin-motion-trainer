# ViolinMotion AI — 小提琴動作捕捉與本機 Gemma 4 學習教練

一款專為**小提琴初學者**設計的瀏覽器即時動作捕捉練習 Web App。只需將筆電或平板放在譜架正面，即可透過鏡頭進行 30 FPS 本地骨架追蹤、結合麥克風自動辨識 G/D/A/E 空弦，並在停頓休息時將姿勢數據與關鍵截圖交給本機 **Ollama（Gemma 4）** 產出繁體中文小提琴老師點評。

---

## 核心特色

- **30 FPS 本地視覺動作捕捉（MediaPipe Pose + Hand Landmarker）**
  - **肩膀放鬆（不聳肩）**：監測左右肩抬升比例與耳肩距離，即時標示金色基準虛線。
  - **左手腕平直（不塌腕）**：計算前臂—手腕—掌指關節角度，預防初學常見塌腕手型。
  - **運弓直度（平行琴橋）**：追蹤右手腕軌跡線性度、3D 深度偏移與相對琴頸垂直度。
  - **右手肘高度（四弦動態平面）**：結合 Web Audio API 空弦音高偵測（G3 / D4 / A4 / E5），自動對應不同弦位的理想手肘高度區間，亦支援手動鎖定弦位。
- **雙層混合 AI 教練架構（Local-First）**
  - 拉琴時以大字體紅綠燈＋骨架疊加安靜提示，不干擾聽音準。
  - 放下弓停頓 3 秒（可設定）或手動點擊分析，自動將摘要數據與關鍵問題截圖傳給本機 **Ollama（Gemma 4）**；亦支援切換 **LM Studio**、**Google Gemini API**，未啟動模型時自動優雅降級為**內建離線規則教練**，並提供中文語音朗讀（Web Speech API）。
- **完整練琴工作流**
  - **5 秒個人基準線校正**：針對譜架視角優化（無需髖部入鏡），以中位數建立個人肩寬與放鬆基準。
  - **模擬展示模式（免鏡頭）**：無攝影機時也能預覽骨架追蹤、音高指示、錄影、AI 點評與慢動作回放。
  - **3 套初學引導菜單**：空弦長弓 60 秒穩定挑戰、夾琴放鬆與左手腕定型、G → D → A → E 四弦手肘階梯。
  - **慢動作骨架回放室 & 本機歷史紀錄**：支援 `0.25x / 0.5x / 0.75x / 1.0x` 慢動作回放、異常紅點時間軸一鍵跳轉，以及 IndexedDB 本機紀錄管理。

---

## 隱私與架構說明

- **100% 本機優先（Local-First）**：攝影機影像、麥克風音訊、練習錄影、個人校正數據與設定皆只存在**使用者自己當下裝置的瀏覽器**（IndexedDB / localStorage）內，不會上傳至任何外部伺服器。
- 開發代理設定中的 `localhost:11434`（Ollama）與 `localhost:1234`（LM Studio）皆指向使用者自己電腦的本機服務。

---

## 快速開始

### 環境需求
- Node.js 20+（或使用專案內可攜式環境）
- 支援 WebGL / 攝影機之現代瀏覽器（Chrome / Safari / Edge）
- （選配）本機 [Ollama](https://ollama.com/) 執行多模態 **Gemma 4**

### 安裝與啟動

```bash
npm install
npm run dev
```

啟動後於瀏覽器開啟 `http://localhost:5173`。

> **macOS 使用者**：可直接雙擊專案根目錄的 `啟動練琴室.command` 自動啟動伺服器並開啟瀏覽器。

### 啟用本機 Ollama（Gemma 4）多模態教練

```bash
ollama serve
ollama pull gemma4
```

專案已透過 `vite.config.ts` 設定 `/api/ollama` 本機代理並自動處理 `Origin` 標頭，免除瀏覽器 CORS 設定。

---

## 開發與測試指令

```bash
# 執行自動化單元測試（Vitest）
npm test

# TypeScript 型別檢查與生產環境建置
npm run build
```

---

## 技術棧

- **前端框架**：React 19 + TypeScript + Vite 6
- **動作捕捉**：`@mediapipe/tasks-vision`（Pose Landmarker Lite + Hand Landmarker）
- **音高偵測**：Web Audio API + YIN 自相關演算法（G3 / D4 / A4 / E5）
- **AI 推論介面**：Ollama `/api/chat`（多模態截圖）、LM Studio OpenAI API、Google Gemini REST API、內建離線規則備援
- **資料儲存與錄影**：MediaRecorder（WebM / Safari MP4）+ IndexedDB
