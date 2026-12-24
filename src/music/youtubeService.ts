export interface YouTubeVideoInfo {
  videoId: string;
  canonicalUrl: string;
  title: string;
  cleanTitle: string;
  authorName: string;
  thumbnailUrl?: string;
}

export interface YouTubeFrameResult {
  videoId: string;
  timestampSec: number;
  base64: string;
  imageDataUrl: string;
}

const YT_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

/**
 * Safely extracts an 11-character YouTube video ID from standard YouTube URLs.
 * Returns null for plain song titles or non-YouTube URLs.
 */
export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Quick pre-check so normal song names return null immediately
  if (!/youtu(\.be|be\.com)/i.test(trimmed)) {
    return null;
  }

  let candidateUrl = trimmed;
  if (!/^https?:\/\//i.test(candidateUrl)) {
    candidateUrl = `https://${candidateUrl}`;
  }

  try {
    const parsed = new URL(candidateUrl);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');

    if (host === 'youtu.be') {
      const seg = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
      return YT_ID_REGEX.test(seg) ? seg : null;
    }

    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      const vParam = parsed.searchParams.get('v');
      if (vParam && YT_ID_REGEX.test(vParam)) return vParam;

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

/**
 * Cleans common YouTube title noise (e.g. "[Violin Sheet Music]", "(Official Video)")
 * so AI generation and score dropdown labels stay crisp.
 */
export function cleanYouTubeMusicTitle(rawTitle: string): string {
  return rawTitle
    .replace(/\[[^\]]*(sheet|music|violin|tutorial|cover|play along|hd|4k|tab|score|伴奏|教學|小提琴|樂譜)[^\]]*\]/gi, '')
    .replace(/\([^)]*(sheet|music|violin|tutorial|cover|play along|official|hd|4k|伴奏|教學|小提琴|樂譜)[^)]*\)/gi, '')
    .replace(/\b(violin\s+tutorial|sheet\s+music|play\s*along|violin\s+cover|official\s+video|with\s+sheet\s+music)\b/gi, '')
    .replace(/(小提琴教學|附樂譜|動態樂譜|純伴奏|卡拉OK)/g, '')
    .replace(/[\s|｜\-–—]+$/g, '')
    .replace(/^[\s|｜\-–—]+/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim() || rawTitle.trim();
}

export async function fetchYouTubeInfo(url: string): Promise<YouTubeVideoInfo> {
  const res = await fetch(`/api/youtube/info?url=${encodeURIComponent(url.trim())}`);
  const data = (await res.json()) as {
    videoId?: string;
    title?: string;
    authorName?: string;
    thumbnailUrl?: string;
    error?: string;
  };
  if (!res.ok || !data.videoId) {
    throw new Error(data.error || `無法讀取 YouTube 資訊 (HTTP ${res.status})`);
  }
  const title = data.title?.trim() || `YouTube (${data.videoId})`;
  return {
    videoId: data.videoId,
    canonicalUrl: `https://www.youtube.com/watch?v=${data.videoId}`,
    title,
    cleanTitle: cleanYouTubeMusicTitle(title),
    authorName: data.authorName || 'YouTube',
    thumbnailUrl: data.thumbnailUrl,
  };
}

export async function fetchYouTubeFrame(
  url: string,
  timestampSec: number
): Promise<YouTubeFrameResult> {
  const res = await fetch('/api/youtube/frame', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: url.trim(), timestampSec }),
  });
  const data = (await res.json()) as Partial<YouTubeFrameResult> & { error?: string };
  if (!res.ok || !data.base64 || !data.imageDataUrl) {
    throw new Error(data.error || `無法擷取 YouTube 影片畫面 (HTTP ${res.status})`);
  }
  return {
    videoId: data.videoId ?? '',
    timestampSec: data.timestampSec ?? timestampSec,
    base64: data.base64,
    imageDataUrl: data.imageDataUrl,
  };
}

export async function fetchYouTubeAudioWav(
  url: string,
  durationSec = 45
): Promise<ArrayBuffer> {
  const res = await fetch('/api/youtube/audio', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: url.trim(), durationSec }),
  });
  if (!res.ok) {
    let errText = `無法擷取 YouTube 音軌 (HTTP ${res.status})`;
    try {
      const errJson = (await res.json()) as { error?: string };
      if (errJson.error) errText = errJson.error;
    } catch {
      // Ignore JSON parse error
    }
    throw new Error(errText);
  }
  return await res.arrayBuffer();
}
