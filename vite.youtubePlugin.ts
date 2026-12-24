import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import ffmpegStatic from 'ffmpeg-static';

const YT_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

function extractYouTubeVideoId(input: string): string | null {
  const trimmed = (input || '').trim();
  if (!trimmed || !/youtu(\.be|be\.com)/i.test(trimmed)) return null;
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProto);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'youtu.be') {
      const seg = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
      return YT_ID_REGEX.test(seg) ? seg : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      const v = parsed.searchParams.get('v');
      if (v && YT_ID_REGEX.test(v)) return v;
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (
        parts.length >= 2 &&
        (parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live') &&
        YT_ID_REGEX.test(parts[1])
      ) {
        return parts[1];
      }
    }
  } catch {
    return null;
  }
  return null;
}

function execFileAsync(
  bin: string,
  args: string[],
  timeoutMs = 90_000
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout: timeoutMs, maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error(`${path.basename(bin)} failed: ${stderr || err.message}`));
      } else {
        resolve({ stdout: String(stdout), stderr: String(stderr) });
      }
    });
  });
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf-8');
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

async function resolveYtDlpBin(rootDir: string): Promise<string> {
  const localBin = path.join(rootDir, '.runtime', 'bin', 'yt-dlp');
  try {
    await fs.access(localBin);
    return localBin;
  } catch {
    return 'yt-dlp';
  }
}

export function youtubeScorePlugin(): Plugin {
  return {
    name: 'violin-youtube-score-api',
    configureServer(server) {
      const rootDir = server.config.root;
      const ffmpegBin = typeof ffmpegStatic === 'string' ? ffmpegStatic : 'ffmpeg';

      server.middlewares.use('/api/youtube', async (req, res) => {
        try {
          const reqUrl = new URL(req.url || '/', 'http://localhost');

          // 1. GET /api/youtube/info?url=...
          if (req.method === 'GET' && reqUrl.pathname === '/info') {
            const rawUrl = reqUrl.searchParams.get('url') || '';
            const videoId = extractYouTubeVideoId(rawUrl);
            if (!videoId) {
              sendJson(res, 400, { error: '無效的 YouTube 網址' });
              return;
            }
            const canonical = `https://www.youtube.com/watch?v=${videoId}`;
            const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonical)}&format=json`;
            const oRes = await fetch(oembedUrl);
            if (!oRes.ok) {
              sendJson(res, 502, { error: `無法取得 YouTube 影片資訊 (HTTP ${oRes.status})` });
              return;
            }
            const info = (await oRes.json()) as {
              title?: string;
              author_name?: string;
              thumbnail_url?: string;
            };
            sendJson(res, 200, {
              videoId,
              title: info.title || `YouTube (${videoId})`,
              authorName: info.author_name || 'YouTube',
              thumbnailUrl: info.thumbnail_url,
            });
            return;
          }

          // 2. POST /api/youtube/frame  { url, timestampSec }
          if (req.method === 'POST' && reqUrl.pathname === '/frame') {
            const body = await readJsonBody(req);
            const videoId = extractYouTubeVideoId(String(body.url || ''));
            if (!videoId) {
              sendJson(res, 400, { error: '無效的 YouTube 網址' });
              return;
            }
            const timestampSec = Math.max(0, Math.min(3600, Math.round(Number(body.timestampSec) || 15)));
            const canonical = `https://www.youtube.com/watch?v=${videoId}`;
            const ytDlpBin = await resolveYtDlpBin(rootDir);
            const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'violin-yt-frame-'));
            const framePath = path.join(tmpDir, 'frame.jpg');

            try {
              let extracted = false;
              // Fast path: resolve direct stream URL and grab 1 frame via HTTP range seek
              try {
                const { stdout } = await execFileAsync(ytDlpBin, [
                  '--no-playlist',
                  '-f',
                  'bv*[height<=1080][ext=mp4]/b[height<=1080]/b',
                  '-g',
                  canonical,
                ], 45_000);
                const directUrl = stdout.trim().split('\n')[0]?.trim();
                if (directUrl) {
                  await execFileAsync(ffmpegBin, [
                    '-y',
                    '-ss',
                    String(timestampSec),
                    '-i',
                    directUrl,
                    '-frames:v',
                    '1',
                    '-vf',
                    "scale='min(1560,iw)':-2",
                    '-q:v',
                    '3',
                    framePath,
                  ], 45_000);
                  extracted = true;
                }
              } catch {
                extracted = false;
              }

              // Fallback path: download 2-second section then extract frame
              if (!extracted) {
                const clipTemplate = path.join(tmpDir, 'clip.%(ext)s');
                await execFileAsync(ytDlpBin, [
                  '--no-playlist',
                  '-f',
                  'bv*[height<=720]/b[height<=720]/b',
                  '--download-sections',
                  `*${timestampSec}-${timestampSec + 2}`,
                  '--ffmpeg-location',
                  ffmpegBin,
                  '-o',
                  clipTemplate,
                  canonical,
                ], 75_000);
                const files = await fs.readdir(tmpDir);
                const clipFile = files.find((f) => f.startsWith('clip.'));
                if (!clipFile) {
                  throw new Error('找不到擷取的影片片段');
                }
                await execFileAsync(ffmpegBin, [
                  '-y',
                  '-i',
                  path.join(tmpDir, clipFile),
                  '-frames:v',
                  '1',
                  '-vf',
                  "scale='min(1560,iw)':-2",
                  '-q:v',
                  '3',
                  framePath,
                ], 30_000);
              }

              const jpgBuf = await fs.readFile(framePath);
              const base64 = jpgBuf.toString('base64');
              sendJson(res, 200, {
                videoId,
                timestampSec,
                base64,
                imageDataUrl: `data:image/jpeg;base64,${base64}`,
              });
            } finally {
              await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
            }
            return;
          }

          // 3. POST /api/youtube/audio  { url, durationSec }
          if (req.method === 'POST' && reqUrl.pathname === '/audio') {
            const body = await readJsonBody(req);
            const videoId = extractYouTubeVideoId(String(body.url || ''));
            if (!videoId) {
              sendJson(res, 400, { error: '無效的 YouTube 網址' });
              return;
            }
            const durationSec = Math.max(15, Math.min(60, Math.round(Number(body.durationSec) || 45)));
            const canonical = `https://www.youtube.com/watch?v=${videoId}`;
            const ytDlpBin = await resolveYtDlpBin(rootDir);
            const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'violin-yt-audio-'));
            const outWav = path.join(tmpDir, 'out.wav');

            try {
              const rawTemplate = path.join(tmpDir, 'raw.%(ext)s');
              try {
                await execFileAsync(ytDlpBin, [
                  '--no-playlist',
                  '-f',
                  'ba[ext=m4a]/ba/worst',
                  '--download-sections',
                  `*0-${durationSec}`,
                  '--ffmpeg-location',
                  ffmpegBin,
                  '-o',
                  rawTemplate,
                  canonical,
                ], 75_000);
              } catch {
                // Fallback without download-sections
                await execFileAsync(ytDlpBin, [
                  '--no-playlist',
                  '-f',
                  'ba[ext=m4a]/ba/worst',
                  '--max-filesize',
                  '25M',
                  '--ffmpeg-location',
                  ffmpegBin,
                  '-o',
                  rawTemplate,
                  canonical,
                ], 75_000);
              }

              const files = await fs.readdir(tmpDir);
              const rawFile = files.find((f) => f.startsWith('raw.'));
              if (!rawFile) {
                throw new Error('無法下載 YouTube 音訊軌');
              }

              await execFileAsync(ffmpegBin, [
                '-y',
                '-i',
                path.join(tmpDir, rawFile),
                '-t',
                String(durationSec),
                '-ac',
                '1',
                '-ar',
                '22050',
                '-acodec',
                'pcm_s16le',
                outWav,
              ], 45_000);

              const wavBuf = await fs.readFile(outWav);
              res.statusCode = 200;
              res.setHeader('Content-Type', 'audio/wav');
              res.setHeader('Content-Length', String(wavBuf.length));
              res.end(wavBuf);
            } finally {
              await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
            }
            return;
          }

          sendJson(res, 404, { error: 'Not found' });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          sendJson(res, 500, { error: msg });
        }
      });
    },
  };
}
