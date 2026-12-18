const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID_PATTERN = /^[A-Za-z0-9_-]{10,64}$/;
const MAX_PLAYLIST_ITEMS = 25;
const ALLOWED_WATCH_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
]);
const ALLOWED_SHORT_HOSTS = new Set(['youtu.be', 'www.youtu.be']);
const ALLOWED_AUDIO_FORMATS = new Set(['mp3', 'm4a', 'wav', 'ogg']);
const ALLOWED_AUDIO_BITRATES = new Set(['64', '128', '192', '256', '320']);
const ALLOWED_VIDEO_RESOLUTIONS = new Set([
  '360',
  '480',
  '720',
  '1080',
  '1440',
  '2160',
]);
const ALLOWED_VIDEO_CODECS = new Set(['h264', 'vp9', 'av1']);
const MAX_JSON_BODY_BYTES = 64 * 1024;

function isSafeHttpUrl(raw) {
  if (typeof raw !== 'string') {
    return false;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isTimeoutError(error) {
  return Boolean(
    error &&
      typeof error === 'object' &&
      (error.name === 'TimeoutError' || error.name === 'AbortError')
  );
}

function extractVideoId(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return null;
  }

  const withProtocol = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  let parsed;
  try {
    parsed = new URL(withProtocol);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  const segments = parsed.pathname.split('/').filter(Boolean);
  let candidate = '';

  if (ALLOWED_SHORT_HOSTS.has(host)) {
    candidate = segments[0] || '';
  } else if (ALLOWED_WATCH_HOSTS.has(host)) {
    if (segments[0] === 'watch') {
      candidate = parsed.searchParams.get('v') || '';
    } else if (segments[0] === 'shorts' && host !== 'music.youtube.com') {
      candidate = segments[1] || '';
    }
  } else {
    return null;
  }

  return VIDEO_ID_PATTERN.test(candidate) ? candidate : null;
}

function extractPlaylistId(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    return null;
  }

  if (PLAYLIST_ID_PATTERN.test(trimmed)) {
    return trimmed;
  }

  const withProtocol = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;

  let parsed;
  try {
    parsed = new URL(withProtocol);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_WATCH_HOSTS.has(host) && !ALLOWED_SHORT_HOSTS.has(host)) {
    return null;
  }

  const candidate = parsed.searchParams.get('list') || '';
  return PLAYLIST_ID_PATTERN.test(candidate) ? candidate : null;
}

function decodeXmlEntities(rawText) {
  return String(rawText || '')
    .replace(/&#(\d+);/g, (_match, dec) => {
      const code = Number.parseInt(dec, 10);
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) {
        return '';
      }
      try {
        return String.fromCodePoint(code);
      } catch {
        return '';
      }
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_match, hex) => {
      const code = Number.parseInt(hex, 16);
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) {
        return '';
      }
      try {
        return String.fromCodePoint(code);
      } catch {
        return '';
      }
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function parseYouTubePlaylistXml(xml) {
  const firstEntryIdx = xml.indexOf('<entry>');
  const headerXml = firstEntryIdx >= 0 ? xml.slice(0, firstEntryIdx) : xml;
  const feedTitleMatch = headerXml.match(/<title>([\s\S]*?)<\/title>/i);
  const playlistTitle = feedTitleMatch
    ? decodeXmlEntities(feedTitleMatch[1].trim()) || 'Playlist YouTube'
    : 'Playlist YouTube';

  const items = [];
  const seenIds = new Set();
  const entryRegex = /<entry>([\s\S]*?)<\/entry>/gi;
  let match;

  while (
    (match = entryRegex.exec(xml)) !== null &&
    items.length < MAX_PLAYLIST_ITEMS
  ) {
    const entryXml = match[1];
    const idMatch = entryXml.match(/<yt:videoId>([\s\S]*?)<\/yt:videoId>/i);
    const videoId = idMatch ? idMatch[1].trim() : '';
    if (!VIDEO_ID_PATTERN.test(videoId) || seenIds.has(videoId)) {
      continue;
    }
    seenIds.add(videoId);

    const titleMatch = entryXml.match(/<title>([\s\S]*?)<\/title>/i);
    const authorMatch = entryXml.match(
      /<author>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/i
    );

    items.push({
      videoId,
      url: `https://www.youtube.com/watch?v=${videoId}`,
      title: titleMatch
        ? decodeXmlEntities(titleMatch[1].trim()) || 'Video YouTube'
        : 'Video YouTube',
      authorName: authorMatch
        ? decodeXmlEntities(authorMatch[1].trim()) || 'Kanal YouTube'
        : 'Kanal YouTube',
      thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    });
  }

  return { playlistTitle, items };
}

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') {
    const serializedBytes = Buffer.byteLength(JSON.stringify(req.body), 'utf8');
    if (serializedBytes > MAX_JSON_BODY_BYTES) {
      const err = new Error('Payload too large');
      err.status = 413;
      err.code = 'PAYLOAD_TOO_LARGE';
      throw err;
    }
    return req.body;
  }
  if (typeof req.body === 'string') {
    if (Buffer.byteLength(req.body, 'utf8') > MAX_JSON_BODY_BYTES) {
      const err = new Error('Payload too large');
      err.status = 413;
      err.code = 'PAYLOAD_TOO_LARGE';
      throw err;
    }
    const trimmed = req.body.trim();
    return trimmed ? JSON.parse(trimmed) : {};
  }
  const chunks = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
    totalBytes += buf.length;
    if (totalBytes > MAX_JSON_BODY_BYTES) {
      const err = new Error('Payload too large');
      err.status = 413;
      err.code = 'PAYLOAD_TOO_LARGE';
      throw err;
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) {
    return {};
  }
  return JSON.parse(raw);
}

async function handleGetMetadata(req, res) {
  const requestUrl = new URL(req.url || '/api/youtube', 'http://localhost');
  const rawYoutubeUrl = requestUrl.searchParams.get('url') || '';
  const videoId = extractVideoId(rawYoutubeUrl);

  if (!videoId) {
    sendJson(res, 400, {
      error:
        'Tautan YouTube tidak valid. Gunakan tautan youtube.com/watch?v=, youtu.be/, youtube.com/shorts/, atau music.youtube.com.',
      code: 'INVALID_YOUTUBE_URL',
    });
    return;
  }

  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`;

  let upstream;
  try {
    upstream = await fetch(oembedUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    if (isTimeoutError(error)) {
      sendJson(res, 504, {
        error: 'Permintaan metadata YouTube melebihi batas waktu. Coba lagi.',
        code: 'YOUTUBE_OEMBED_TIMEOUT',
      });
      return;
    }
    sendJson(res, 502, {
      error: 'Gagal menghubungi layanan metadata YouTube. Coba beberapa saat lagi.',
      code: 'YOUTUBE_OEMBED_UNREACHABLE',
    });
    return;
  }

  if (!upstream.ok) {
    sendJson(res, upstream.status === 404 ? 404 : 502, {
      error:
        'Video YouTube tidak ditemukan, bersifat privat, atau tidak mengizinkan pengambilan metadata.',
      code: 'YOUTUBE_VIDEO_UNAVAILABLE',
    });
    return;
  }

  let data;
  try {
    data = await upstream.json();
  } catch {
    sendJson(res, 502, {
      error: 'Respons metadata YouTube tidak dapat dibaca.',
      code: 'YOUTUBE_OEMBED_INVALID',
    });
    return;
  }

  const fallbackThumbnail = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  const rawThumbnail =
    typeof data.thumbnail_url === 'string' ? data.thumbnail_url.trim() : '';
  const thumbnailUrl = isSafeHttpUrl(rawThumbnail)
    ? rawThumbnail
    : fallbackThumbnail;

  sendJson(res, 200, {
    ok: true,
    videoId,
    url: canonicalUrl,
    title: String(data.title || 'Video YouTube'),
    authorName: String(data.author_name || 'Kanal YouTube'),
    thumbnailUrl,
  });
}

async function handleGetPlaylist(req, res) {
  const requestUrl = new URL(req.url || '/api/youtube', 'http://localhost');
  const rawPlaylist = requestUrl.searchParams.get('playlist') || '';
  const playlistId = extractPlaylistId(rawPlaylist);

  if (!playlistId) {
    sendJson(res, 400, {
      error:
        'Tautan playlist YouTube tidak valid. Gunakan tautan playlist publik (youtube.com/playlist?list=...).',
      code: 'INVALID_PLAYLIST_ID',
    });
    return;
  }

  if (/^RD/i.test(playlistId)) {
    sendJson(res, 400, {
      error:
        'Tautan Mix/Radio otomatis YouTube tidak memiliki daftar publik. Gunakan tab Satu Link untuk lagunya, atau gunakan playlist biasa (list=PL...).',
      code: 'YOUTUBE_RADIO_MIX_UNSUPPORTED',
    });
    return;
  }

  const feedUrl = `https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(playlistId)}`;

  let upstream;
  try {
    upstream = await fetch(feedUrl, {
      method: 'GET',
      headers: { Accept: 'application/atom+xml, application/xml, text/xml' },
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    if (isTimeoutError(error)) {
      sendJson(res, 504, {
        error: 'Permintaan daftar playlist YouTube melebihi batas waktu. Coba lagi.',
        code: 'YOUTUBE_PLAYLIST_TIMEOUT',
      });
      return;
    }
    sendJson(res, 502, {
      error: 'Gagal menghubungi layanan playlist YouTube. Coba beberapa saat lagi.',
      code: 'YOUTUBE_PLAYLIST_UNREACHABLE',
    });
    return;
  }

  if (!upstream.ok) {
    sendJson(res, upstream.status === 404 ? 404 : 502, {
      error:
        'Playlist YouTube tidak ditemukan, bersifat privat, atau tidak tersedia secara publik.',
      code: 'YOUTUBE_PLAYLIST_UNAVAILABLE',
    });
    return;
  }

  let xml = '';
  try {
    xml = await upstream.text();
  } catch {
    sendJson(res, 502, {
      error: 'Respons feed playlist YouTube tidak dapat dibaca.',
      code: 'YOUTUBE_PLAYLIST_INVALID',
    });
    return;
  }

  const { playlistTitle, items } = parseYouTubePlaylistXml(xml);

  sendJson(res, 200, {
    ok: true,
    playlistId,
    playlistTitle,
    items,
  });
}

async function handlePostDownload(req, res) {
  let body;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    if (error && (error.status === 413 || error.code === 'PAYLOAD_TOO_LARGE')) {
      sendJson(res, 413, {
        error: 'Ukuran payload JSON melebihi batas maksimum.',
        code: 'PAYLOAD_TOO_LARGE',
      });
      return;
    }
    sendJson(res, 400, {
      error: 'Format body JSON tidak valid.',
      code: 'INVALID_JSON',
    });
    return;
  }

  const videoId = extractVideoId(body.url);
  if (!videoId) {
    sendJson(res, 400, {
      error: 'Tautan YouTube tidak valid.',
      code: 'INVALID_YOUTUBE_URL',
    });
    return;
  }

  const mode = body.mode === 'mp3' || body.mode === 'mp4' ? body.mode : null;
  if (!mode) {
    sendJson(res, 400, {
      error: 'Mode unduhan harus berupa mp3 atau mp4.',
      code: 'INVALID_YOUTUBE_MODE',
    });
    return;
  }

  const audioFormat = ALLOWED_AUDIO_FORMATS.has(body.audioFormat)
    ? body.audioFormat
    : 'mp3';
  const audioBitrate = ALLOWED_AUDIO_BITRATES.has(body.audioBitrate)
    ? body.audioBitrate
    : '192';
  const videoResolution = ALLOWED_VIDEO_RESOLUTIONS.has(body.videoResolution)
    ? body.videoResolution
    : '1080';
  const videoCodec = ALLOWED_VIDEO_CODECS.has(body.videoCodec)
    ? body.videoCodec
    : 'h264';
  const muteAudio = Boolean(body.muteAudio);
  const disableMetadata = body.includeMetadata === false;

  const cobaltUrl = String(process.env.COBALT_API_URL || '').trim();
  if (!cobaltUrl) {
    sendJson(res, 503, {
      error:
        'Layanan unduh langsung YouTube sedang tidak aktif saat ini. Fitur periksa video tetap bisa digunakan, sedangkan unduhan memerlukan server media khusus.',
      code: 'YOUTUBE_ENGINE_NOT_CONFIGURED',
    });
    return;
  }

  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const cobaltPayload = {
    url: canonicalUrl,
    downloadMode: mode === 'mp3' ? 'audio' : muteAudio ? 'mute' : 'auto',
    audioFormat,
    audioBitrate,
    videoQuality: videoResolution,
    youtubeVideoCodec: videoCodec,
    disableMetadata,
  };

  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  };
  const cobaltApiKey = String(process.env.COBALT_API_KEY || '').trim();
  if (cobaltApiKey) {
    headers.Authorization = `Api-Key ${cobaltApiKey}`;
  }

  let upstream;
  try {
    upstream = await fetch(cobaltUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(cobaltPayload),
      signal: AbortSignal.timeout(25000),
    });
  } catch (error) {
    if (isTimeoutError(error)) {
      sendJson(res, 504, {
        error: 'Permintaan ke mesin unduh YouTube melebihi batas waktu.',
        code: 'YOUTUBE_ENGINE_TIMEOUT',
      });
      return;
    }
    sendJson(res, 502, {
      error: 'Layanan unduh YouTube sedang tidak dapat dijangkau. Coba beberapa saat lagi.',
      code: 'YOUTUBE_ENGINE_UNREACHABLE',
    });
    return;
  }

  let data = {};
  try {
    data = await upstream.json();
  } catch {
    data = {};
  }

  if (!upstream.ok || data.status === 'error') {
    const engineCode =
      (data.error && typeof data.error.code === 'string' && data.error.code) ||
      `COBALT_HTTP_${upstream.status}`;
    sendJson(res, 502, {
      error:
        'Video ini tidak dapat diunduh saat ini. Pastikan video bersifat publik dan tidak dibatasi usia atau wilayah.',
      code: engineCode,
    });
    return;
  }

  let downloadUrl = '';
  let filename = '';

  if (
    (data.status === 'tunnel' || data.status === 'redirect') &&
    typeof data.url === 'string'
  ) {
    downloadUrl = data.url;
    filename =
      typeof data.filename === 'string' && data.filename.trim()
        ? data.filename
        : `youtube-${videoId}.${mode === 'mp3' ? audioFormat : 'mp4'}`;
  } else if (
    data.status === 'picker' &&
    Array.isArray(data.picker) &&
    data.picker.length > 0 &&
    typeof data.picker[0].url === 'string'
  ) {
    downloadUrl = data.picker[0].url;
    filename = `youtube-${videoId}.${mode === 'mp3' ? audioFormat : 'mp4'}`;
  }

  if (!downloadUrl) {
    sendJson(res, 502, {
      error: 'Mesin unduh YouTube tidak mengembalikan tautan berkas yang siap diunduh.',
      code: 'YOUTUBE_EMPTY_STREAM',
    });
    return;
  }

  if (!isSafeHttpUrl(downloadUrl)) {
    sendJson(res, 502, {
      error: 'Mesin unduh YouTube mengembalikan tautan dengan protokol yang tidak aman.',
      code: 'INVALID_UPSTREAM_URL',
    });
    return;
  }

  const qualityLabel =
    mode === 'mp3'
      ? `${audioFormat.toUpperCase()} ${audioBitrate} kbps`
      : `${videoResolution}p MP4 (${videoCodec.toUpperCase()})${muteAudio ? ' Tanpa Suara' : ''}`;

  sendJson(res, 200, {
    ok: true,
    downloadUrl,
    filename,
    mode,
    qualityLabel,
  });
}

export default async function handler(req, res) {
  if (req.method === 'GET') {
    const requestUrl = new URL(req.url || '/api/youtube', 'http://localhost');
    if (requestUrl.searchParams.has('playlist')) {
      await handleGetPlaylist(req, res);
      return;
    }
    await handleGetMetadata(req, res);
    return;
  }

  if (req.method === 'POST') {
    await handlePostDownload(req, res);
    return;
  }

  res.setHeader('Allow', 'GET, POST');
  sendJson(res, 405, {
    error: 'Metode HTTP tidak didukung.',
    code: 'METHOD_NOT_ALLOWED',
  });
}
