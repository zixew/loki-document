import crypto from 'node:crypto';

const ALLOWED_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'mp4',
  'mov',
  'webm',
]);
const ALLOWED_STATUSES = new Set(['Open', 'In Progress', 'Resolved']);
const MAX_ATTACHMENTS = 3;
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const MAX_TOTAL_BYTES = 12 * 1024 * 1024;
const MAX_BODY_BYTES = 18 * 1024 * 1024;
const MAX_DIAGNOSTICS_BYTES = 4096;
const MIN_ELAPSED_MS = 1500;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX = 3;
const DUPLICATE_WINDOW_MS = 10 * 60 * 1000;

const ipBuckets = new Map();
const recentHashes = new Map();

function stripDangerousKeys(value) {
  if (Array.isArray(value)) {
    return value.map(stripDangerousKeys);
  }
  if (value && typeof value === 'object') {
    const clean = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') {
        continue;
      }
      clean[k] = stripDangerousKeys(v);
    }
    return clean;
  }
  return value;
}

function getClientIp(req) {
  const realIp = req.headers['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.split(',')[0].trim();
  }
  const vercelXff = req.headers['x-vercel-forwarded-for'];
  if (typeof vercelXff === 'string' && vercelXff.trim()) {
    return vercelXff.split(',')[0].trim();
  }
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function checkRateLimit(ip) {
  const now = Date.now();
  for (const [key, timestamps] of ipBuckets.entries()) {
    const active = timestamps.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
    if (active.length === 0) {
      ipBuckets.delete(key);
    } else if (active.length !== timestamps.length) {
      ipBuckets.set(key, active);
    }
  }

  const entries = ipBuckets.get(ip) || [];
  if (entries.length >= RATE_LIMIT_MAX) {
    return false;
  }
  entries.push(now);
  ipBuckets.set(ip, entries);
  return true;
}

function checkDuplicatePayload(hash) {
  const now = Date.now();
  for (const [key, ts] of recentHashes.entries()) {
    if (now - ts > DUPLICATE_WINDOW_MS) {
      recentHashes.delete(key);
    }
  }
  if (recentHashes.has(hash)) {
    return true;
  }
  recentHashes.set(hash, now);
  return false;
}

function getExtension(fileName) {
  const dot = String(fileName || '').lastIndexOf('.');
  return dot > 0 ? fileName.slice(dot + 1).toLowerCase() : '';
}

function sanitizeFileName(fileName) {
  return String(fileName || 'lampiran')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 80);
}

function getGithubConfig() {
  const token = process.env.SUPPORT_GITHUB_TOKEN || '';
  const repo = process.env.SUPPORT_GITHUB_REPO || 'zixew/loki-document';
  const devToken = process.env.SUPPORT_DEVELOPER_TOKEN || '';
  return { token, repo, devToken };
}

function isDeveloperAuthorized(req, devToken) {
  if (!devToken) {
    return false;
  }
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ')) {
    return false;
  }
  const candidate = auth.slice(7).trim();
  const a = Buffer.from(candidate);
  const b = Buffer.from(devToken);
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

async function githubFetch(repo, token, path, options = {}) {
  const url = `https://api.github.com/repos/${repo}${path}`;
  const response = await fetch(url, {
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'User-Agent': 'LokiDocument-Support-API',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(options.headers || {}),
    },
  });
  return response;
}

async function putGithubFile(repo, token, filePath, base64Content, message, sha) {
  const body = { message, content: base64Content };
  if (sha) {
    body.sha = sha;
  }
  const res = await githubFetch(repo, token, `/contents/${filePath}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const errText = await res.text();
    const err = new Error(`GitHub PUT failed (${res.status}): ${errText}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

async function getGithubFile(repo, token, filePath) {
  const res = await githubFetch(repo, token, `/contents/${filePath}`, {
    method: 'GET',
  });
  if (res.status === 404) {
    return null;
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`GitHub GET failed (${res.status}): ${errText}`);
  }
  return res.json();
}

async function deleteGithubFile(repo, token, filePath, sha, message) {
  const res = await githubFetch(repo, token, `/contents/${filePath}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, sha }),
  });
  if (!res.ok && res.status !== 404) {
    const errText = await res.text();
    throw new Error(`GitHub DELETE failed (${res.status}): ${errText}`);
  }
}

function createHttpError(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

function parseJsonStringSafe(raw) {
  try {
    return raw ? stripDangerousKeys(JSON.parse(raw)) : {};
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw createHttpError(400, 'INVALID_JSON', 'Format body JSON tidak valid.');
    }
    throw error;
  }
}

async function parseJsonBody(req) {
  if (req.body && typeof req.body === 'object') {
    const serialized = JSON.stringify(req.body);
    if (Buffer.byteLength(serialized, 'utf8') > MAX_BODY_BYTES) {
      throw createHttpError(
        413,
        'PAYLOAD_TOO_LARGE',
        'Ukuran payload melebihi batas maksimum.'
      );
    }
    return stripDangerousKeys(req.body);
  }
  if (typeof req.body === 'string') {
    if (Buffer.byteLength(req.body, 'utf8') > MAX_BODY_BYTES) {
      throw createHttpError(
        413,
        'PAYLOAD_TOO_LARGE',
        'Ukuran payload melebihi batas maksimum.'
      );
    }
    return parseJsonStringSafe(req.body);
  }
  const chunks = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
    totalBytes += buf.length;
    if (totalBytes > MAX_BODY_BYTES) {
      throw createHttpError(
        413,
        'PAYLOAD_TOO_LARGE',
        'Ukuran payload melebihi batas maksimum.'
      );
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return parseJsonStringSafe(raw);
}

export default async function handler(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');

  const { token, repo, devToken } = getGithubConfig();
  if (!token) {
    return res.status(503).json({
      error:
        'Layanan tiket belum dikonfigurasi di server (SUPPORT_GITHUB_TOKEN belum diatur).',
      code: 'SUPPORT_NOT_CONFIGURED',
    });
  }

  try {
    if (req.method === 'POST') {
      const body = await parseJsonBody(req);

      if (body.hpWebsite && String(body.hpWebsite).trim().length > 0) {
        return res.status(400).json({ error: 'Permintaan ditolak oleh filter spam.' });
      }

      const elapsedMs = Number(body.elapsedMs || 0);
      if (!Number.isFinite(elapsedMs) || elapsedMs < MIN_ELAPSED_MS) {
        return res.status(400).json({
          error: 'Pengiriman terlalu cepat. Mohon periksa kembali formulir Anda.',
        });
      }

      const title = String(body.title || '').trim();
      const description = String(body.description || '').trim();
      const featureArea = String(body.featureArea || 'Performa / Lainnya').trim();
      const category = String(body.category || 'Bug / Kendala').trim();
      const email = String(body.email || '').trim();
      const diagnostics =
        body.diagnostics && typeof body.diagnostics === 'object'
          ? body.diagnostics
          : null;
      const attachments = Array.isArray(body.attachments) ? body.attachments : [];

      if (!title || title.length > 120) {
        return res.status(400).json({
          error: 'Judul wajib diisi dan maksimal 120 karakter.',
        });
      }
      if (!description || description.length > 4000) {
        return res.status(400).json({
          error: 'Deskripsi wajib diisi dan maksimal 4000 karakter.',
        });
      }
      if (featureArea.length > 80 || category.length > 80) {
        return res.status(400).json({
          error: 'Area fitur dan kategori maksimal 80 karakter.',
        });
      }
      if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
        return res.status(400).json({ error: 'Format email kontak tidak valid.' });
      }
      if (
        diagnostics &&
        Buffer.byteLength(JSON.stringify(diagnostics), 'utf8') > MAX_DIAGNOSTICS_BYTES
      ) {
        return res.status(400).json({
          error: 'Ukuran data diagnostik melebihi batas 4 KB.',
        });
      }
      if (attachments.length > MAX_ATTACHMENTS) {
        return res.status(400).json({
          error: `Maksimal ${MAX_ATTACHMENTS} berkas lampiran per tiket.`,
        });
      }

      let totalBytes = 0;
      const validatedAttachments = [];
      for (const att of attachments) {
        const name = sanitizeFileName(att?.name);
        const ext = getExtension(name);
        if (!ALLOWED_EXTENSIONS.has(ext)) {
          return res.status(400).json({
            error: `Format lampiran "${name}" tidak didukung. Gunakan png, jpg, jpeg, webp, gif, mp4, mov, atau webm.`,
          });
        }
        const base64 = String(att?.base64 || '').replace(/^data:[^;]+;base64,/, '');
        const byteSize = Buffer.byteLength(base64, 'base64');
        if (byteSize <= 0 || byteSize > MAX_FILE_BYTES) {
          return res.status(400).json({
            error: `Ukuran lampiran "${name}" melebihi batas 4 MB.`,
          });
        }
        totalBytes += byteSize;
        if (totalBytes > MAX_TOTAL_BYTES) {
          return res.status(400).json({
            error: 'Total ukuran seluruh lampiran melebihi batas 12 MB.',
          });
        }
        validatedAttachments.push({
          name,
          mimeType: String(att?.mimeType || 'application/octet-stream'),
          sizeBytes: byteSize,
          base64,
        });
      }

      const ip = getClientIp(req);
      if (!checkRateLimit(ip)) {
        return res.status(429).json({
          error: 'Terlalu banyak tiket dalam 10 menit terakhir. Silakan coba lagi nanti.',
        });
      }

      const payloadHash = crypto
        .createHash('sha256')
        .update(`${featureArea}|${category}|${title}|${description}`)
        .digest('hex');
      if (checkDuplicatePayload(payloadHash)) {
        return res.status(409).json({
          error: 'Tiket yang sama baru saja dikirim. Gunakan ID tiket sebelumnya untuk melacak.',
        });
      }

      const ticketId = `LD-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
      const createdAt = new Date().toISOString();
      const uploadedPaths = [];

      try {
        const savedAttachments = [];
        for (let i = 0; i < validatedAttachments.length; i += 1) {
          const att = validatedAttachments[i];
          const filePath = `attachments/${ticketId}/${String(i + 1).padStart(2, '0')}-${att.name}`;
          const uploaded = await putGithubFile(
            repo,
            token,
            filePath,
            att.base64,
            `support(${ticketId}): upload attachment ${att.name}`
          );
          uploadedPaths.push({
            path: filePath,
            sha: uploaded.content?.sha,
          });
          savedAttachments.push({
            name: att.name,
            path: filePath,
            mimeType: att.mimeType,
            sizeBytes: att.sizeBytes,
          });
        }

        const ticketRecord = {
          ticketId,
          status: 'Open',
          featureArea,
          category,
          title,
          description,
          email: email || null,
          diagnostics,
          attachments: savedAttachments,
          replies: [],
          createdAt,
          updatedAt: createdAt,
        };

        const ticketJsonB64 = Buffer.from(
          JSON.stringify(ticketRecord, null, 2),
          'utf8'
        ).toString('base64');

        await putGithubFile(
          repo,
          token,
          `tickets/${ticketId}.json`,
          ticketJsonB64,
          `support(${ticketId}): create ticket`
        );

        const issueBody = [
          `**ID Tiket:** \`${ticketId}\``,
          `**Area Fitur:** ${featureArea}`,
          `**Kategori:** ${category}`,
          `**Waktu:** ${createdAt}`,
          email ? `**Email Kontak:** ${email}` : null,
          '',
          '### Deskripsi',
          description,
          savedAttachments.length > 0
            ? `\n### Lampiran (${savedAttachments.length})\n` +
              savedAttachments.map((a) => `- \`${a.path}\` (${a.sizeBytes} B)`).join('\n')
            : null,
          diagnostics
            ? `\n### Diagnostik Peramban\n\`\`\`json\n${JSON.stringify(diagnostics, null, 2)}\n\`\`\``
            : null,
        ]
          .filter((line) => line !== null)
          .join('\n');

        try {
          await githubFetch(repo, token, '/issues', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              title: `[${ticketId}] [${featureArea}] ${title}`,
              body: issueBody,
            }),
          });
        } catch (issueErr) {
          console.error('[support-api] GitHub issue mirror failed:', issueErr);
        }

        return res.status(201).json({
          ok: true,
          ticketId,
          status: 'Open',
          createdAt,
        });
      } catch (uploadErr) {
        recentHashes.delete(payloadHash);
        // Roll back uploaded attachments if ticket creation fails mid-way
        for (const item of uploadedPaths) {
          if (item.sha) {
            try {
              await deleteGithubFile(
                repo,
                token,
                item.path,
                item.sha,
                `support(${ticketId}): rollback attachment`
              );
            } catch {
              // Ignore rollback failure
            }
          }
        }
        throw uploadErr;
      }
    }

    if (req.method === 'GET') {
      const ticketIdParam = req.query?.ticketId;
      if (ticketIdParam) {
        const ticketId = String(ticketIdParam).trim().toUpperCase();
        if (!/^LD-[A-Z0-9]{4,20}$/.test(ticketId)) {
          return res.status(400).json({ error: 'Format ID tiket tidak valid.' });
        }

        const file = await getGithubFile(repo, token, `tickets/${ticketId}.json`);
        if (!file || !file.content) {
          return res.status(404).json({
            error: `Tiket dengan ID ${ticketId} tidak ditemukan.`,
          });
        }

        const parsed = JSON.parse(
          Buffer.from(file.content, 'base64').toString('utf8')
        );

        return res.status(200).json({
          ticketId: parsed.ticketId,
          status: parsed.status,
          category: parsed.category,
          featureArea: parsed.featureArea,
          title: parsed.title,
          createdAt: parsed.createdAt,
          updatedAt: parsed.updatedAt || parsed.createdAt,
          replies: Array.isArray(parsed.replies) ? parsed.replies : [],
        });
      }

      if (!isDeveloperAuthorized(req, devToken)) {
        return res.status(401).json({ error: 'Akses daftar tiket memerlukan otorisasi.' });
      }

      const listRes = await githubFetch(repo, token, '/contents/tickets', {
        method: 'GET',
      });
      if (listRes.status === 404) {
        return res.status(200).json({ tickets: [] });
      }
      if (!listRes.ok) {
        throw new Error(`Gagal memuat daftar tiket (${listRes.status})`);
      }

      const files = await listRes.json();
      const tickets = [];
      for (const entry of Array.isArray(files) ? files : []) {
        if (entry.type === 'file' && entry.name.endsWith('.json')) {
          const item = await getGithubFile(repo, token, entry.path);
          if (item?.content) {
            tickets.push(
              JSON.parse(Buffer.from(item.content, 'base64').toString('utf8'))
            );
          }
        }
      }
      return res.status(200).json({ tickets });
    }

    if (req.method === 'PATCH') {
      if (!isDeveloperAuthorized(req, devToken)) {
        return res.status(401).json({ error: 'Akses pembaruan tiket memerlukan otorisasi.' });
      }

      const body = await parseJsonBody(req);
      const ticketId = String(body.ticketId || '').trim().toUpperCase();
      if (!/^LD-[A-Z0-9]{4,20}$/.test(ticketId)) {
        return res.status(400).json({ error: 'Format ID tiket tidak valid.' });
      }

      const nextStatus = body.status ? String(body.status).trim() : null;
      if (nextStatus && !ALLOWED_STATUSES.has(nextStatus)) {
        return res.status(400).json({ error: 'Status tiket tidak valid.' });
      }

      const replyMessage = body.reply ? String(body.reply).trim() : '';
      const author = String(body.author || 'Tim LokiDocument').trim();

      for (let attempt = 0; attempt < 2; attempt += 1) {
        const file = await getGithubFile(repo, token, `tickets/${ticketId}.json`);
        if (!file || !file.content) {
          return res.status(404).json({ error: 'Tiket tidak ditemukan.' });
        }

        const record = JSON.parse(
          Buffer.from(file.content, 'base64').toString('utf8')
        );
        if (nextStatus) {
          record.status = nextStatus;
        }
        if (replyMessage) {
          record.replies = Array.isArray(record.replies) ? record.replies : [];
          record.replies.push({
            id: `rep-${crypto.randomBytes(4).toString('hex')}`,
            author,
            message: replyMessage,
            createdAt: new Date().toISOString(),
          });
        }
        record.updatedAt = new Date().toISOString();

        try {
          const updatedB64 = Buffer.from(
            JSON.stringify(record, null, 2),
            'utf8'
          ).toString('base64');
          await putGithubFile(
            repo,
            token,
            `tickets/${ticketId}.json`,
            updatedB64,
            `support(${ticketId}): update ticket`,
            file.sha
          );
          return res.status(200).json({ ok: true, ticket: record });
        } catch (err) {
          if (err.status === 409 && attempt === 0) {
            continue;
          }
          throw err;
        }
      }
    }

    if (req.method === 'DELETE') {
      if (!isDeveloperAuthorized(req, devToken)) {
        return res.status(401).json({ error: 'Akses penghapusan tiket memerlukan otorisasi.' });
      }

      const body = await parseJsonBody(req);
      const ticketId = String(body.ticketId || req.query?.ticketId || '')
        .trim()
        .toUpperCase();
      if (!/^LD-[A-Z0-9]{4,20}$/.test(ticketId)) {
        return res.status(400).json({ error: 'Format ID tiket tidak valid.' });
      }

      const file = await getGithubFile(repo, token, `tickets/${ticketId}.json`);
      if (!file) {
        return res.status(404).json({ error: 'Tiket tidak ditemukan.' });
      }

      const record = JSON.parse(
        Buffer.from(file.content, 'base64').toString('utf8')
      );

      for (const att of Array.isArray(record.attachments) ? record.attachments : []) {
        if (
          typeof att?.path !== 'string' ||
          !att.path.startsWith(`attachments/${ticketId}/`) ||
          att.path.includes('..')
        ) {
          continue;
        }
        const attFile = await getGithubFile(repo, token, att.path);
        if (attFile?.sha) {
          await deleteGithubFile(
            repo,
            token,
            att.path,
            attFile.sha,
            `support(${ticketId}): delete attachment`
          );
        }
      }

      await deleteGithubFile(
        repo,
        token,
        `tickets/${ticketId}.json`,
        file.sha,
        `support(${ticketId}): delete ticket`
      );

      return res.status(200).json({ ok: true, deletedTicketId: ticketId });
    }

    return res.status(405).json({ error: 'Metode HTTP tidak diizinkan.' });
  } catch (error) {
    if (error && error.status === 413 && error.code === 'PAYLOAD_TOO_LARGE') {
      return res.status(413).json({
        error: 'Ukuran payload melebihi batas maksimum.',
      });
    }
    if (error && error.status === 400 && error.code === 'INVALID_JSON') {
      return res.status(400).json({
        error: 'Format body JSON tidak valid.',
      });
    }
    console.error('[support-api]', error);
    return res.status(500).json({
      error: 'Terjadi kesalahan internal pada layanan bantuan.',
    });
  }
}
