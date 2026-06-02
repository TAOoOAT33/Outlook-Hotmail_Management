// 可视化 Web 服务端。
// 提供 REST API 和前端页面，方便在浏览器里操作。
// 功能：解析账号 -> 检查可用性 -> 轮询验证码。

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAccountLines, maskSecret } from './account-parser.js';
import { LabMailClient } from './lab-mail-client.js';
import { MicrosoftMailClient } from './microsoft-mail-client.js';
import { extractVerificationCodeFromText } from './code-extractor.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 18090);

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  // CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // 静态文件
  if (url.pathname === '/' || url.pathname === '/index.html') {
    try {
      const html = await fs.readFile(path.join(__dirname, 'web.html'), 'utf8');
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(html);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('找不到 web.html');
    }
    return;
  }

  // API 路由
  if (url.pathname === '/api/parse-accounts' && req.method === 'POST') {
    return handleParseAccounts(req, res);
  }
  if (url.pathname === '/api/check-account' && req.method === 'POST') {
    return handleCheckAccount(req, res);
  }
  if (url.pathname === '/api/check-accounts' && req.method === 'POST') {
    return handleCheckAccounts(req, res);
  }
  if (url.pathname === '/api/poll-code' && req.method === 'POST') {
    return handlePollCode(req, res);
  }
  if (url.pathname === '/api/trigger-register' && req.method === 'POST') {
    return handleTriggerRegister(req, res);
  }
  if (url.pathname === '/api/read-mail-messages' && req.method === 'POST') {
    return handleReadMailMessages(req, res);
  }
  if (url.pathname === '/api/get-latest-mail' && req.method === 'POST') {
    return handleGetLatestMail(req, res);
  }
  if (url.pathname === '/api/get-latest-account-mail' && req.method === 'POST') {
    return handleGetLatestAccountMail(req, res);
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ok: false, error: 'Not found' }));
});

function jsonResponse(res, statusCode, data) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

function jsonResponseError(res, statusCode, error) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify({ ok: false, error: error.message || String(error) }));
}

async function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      try {
        resolve(JSON.parse(body));
      } catch (err) {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

async function handleParseAccounts(req, res) {
  try {
    const { text } = await parseBody(req);
    if (!text || !text.trim()) {
      return jsonResponse(res, 200, { ok: true, accounts: [], count: 0 });
    }
    const accounts = parseAccountLines(text);
    const result = accounts.map((a) => ({
      ...a,
      clientIdMasked: maskSecret(a.clientId, 6, 4),
      refreshTokenMasked: maskSecret(a.refreshToken, 8, 6),
      passwordMasked: maskSecret(a.password, 2, 1),
    }));
    jsonResponse(res, 200, { ok: true, accounts: result, count: result.length });
  } catch (error) {
    jsonResponseError(res, 400, error);
  }
}

async function handleCheckAccount(req, res) {
  try {
    const { account, useRealMail, baseUrl } = await parseBody(req);
    const client = new LabMailClient({
      baseUrl: baseUrl || 'http://127.0.0.1:18080',
      useRealMail: Boolean(useRealMail),
    });
    const result = await client.checkAccount(account);
    jsonResponse(res, 200, { ok: true, result });
  } catch (error) {
    jsonResponseError(res, 400, error);
  }
}

async function handleCheckAccounts(req, res) {
  try {
    const { accounts, useRealMail, baseUrl } = await parseBody(req);
    if (!Array.isArray(accounts)) {
      throw new Error('accounts 必须是数组');
    }

    const client = new LabMailClient({
      baseUrl: baseUrl || 'http://127.0.0.1:18080',
      useRealMail: useRealMail === undefined ? true : Boolean(useRealMail),
    });
    const results = [];

    for (const account of accounts) {
      try {
        const result = await client.checkAccount(account);
        results.push({ ok: true, email: account.email, result });
      } catch (error) {
        results.push({ ok: false, email: account?.email || '', error: error.message || String(error) });
      }
    }

    jsonResponse(res, 200, { ok: true, results });
  } catch (error) {
    jsonResponseError(res, 400, error);
  }
}

async function handlePollCode(req, res) {
  try {
    const { account, useRealMail, baseUrl, maxAttempts, intervalMs } = await parseBody(req);
    const client = new LabMailClient({
      baseUrl: baseUrl || 'http://127.0.0.1:18080',
      useRealMail: Boolean(useRealMail),
    });
    const result = await client.pollVerificationCode(account, {
      maxAttempts: Number(maxAttempts || 15),
      intervalMs: Number(intervalMs || 2000),
    });
    jsonResponse(res, 200, { ok: true, result });
  } catch (error) {
    jsonResponseError(res, 400, error);
  }
}

async function handleTriggerRegister(req, res) {
  try {
    const { email, baseUrl } = await parseBody(req);
    const base = baseUrl || 'http://127.0.0.1:18080';
    const resp = await fetch(`${base}/api/register/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'Test123456!', clientTag: 'manual-test' }),
    });
    const data = await resp.json();
    if (!resp.ok || data.ok === false) {
      throw new Error(data.error || `HTTP ${resp.status}`);
    }
    jsonResponse(res, 200, { ok: true, requestId: data.requestId, email, message: data.message });
  } catch (error) {
    jsonResponseError(res, 400, error);
  }
}

async function handleReadMailMessages(req, res) {
  try {
    const { email, baseUrl } = await parseBody(req);
    const base = baseUrl || 'http://127.0.0.1:18080';
    const resp = await fetch(`${base}/api/lab-mail/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, clientId: 'test', refreshToken: 'test', top: 10 }),
    });
    const data = await resp.json();
    if (!resp.ok || data.ok === false) {
      throw new Error(data.error || `HTTP ${resp.status}`);
    }
    jsonResponse(res, 200, { ok: true, messages: data.messages || [] });
  } catch (error) {
    jsonResponseError(res, 400, error);
  }
}

async function handleGetLatestMail(req, res) {
  try {
    const { email, baseUrl } = await parseBody(req);
    const base = baseUrl || 'http://127.0.0.1:18080';
    const resp = await fetch(`${base}/api/lab-mail/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, clientId: 'test', refreshToken: 'test', top: 1 }),
    });
    const data = await resp.json();
    if (!resp.ok || data.ok === false) {
      throw new Error(data.error || `HTTP ${resp.status}`);
    }
    const msgs = data.messages || [];
    if (msgs.length === 0) {
      jsonResponse(res, 200, { ok: true, email, mail: null });
    } else {
      const mail = msgs[0];
      jsonResponse(res, 200, { ok: true, email, mail });
    }
  } catch (error) {
    jsonResponseError(res, 400, error);
  }
}

async function handleGetLatestAccountMail(req, res) {
  try {
    const { account, top, maxAttempts, intervalMs } = await parseBody(req);
    if (!account?.email || !account?.clientId || !account?.refreshToken) {
      throw new Error('账号数据不完整，需要 email/clientId/refreshToken');
    }

    const client = new MicrosoftMailClient();
    const limit = Math.max(1, Math.min(Number(top || 10), 10));
    const attempts = Math.max(1, Math.min(Number(maxAttempts || 6), 20));
    const waitMs = Math.max(500, Math.min(Number(intervalMs || 2000), 10000));
    let mails = [];
    let latestCodeMail = null;

    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      const messages = await client.fetchMessages(account, { top: limit });
      mails = messages.map(enrichMailWithCode);
      latestCodeMail = mails.find((mail) => mail.code) || null;
      if (latestCodeMail || attempt === attempts) {
        return jsonResponse(res, 200, {
          ok: true,
          email: account.email,
          mail: mails[0] || null,
          mails,
          latestCode: latestCodeMail?.code || '',
          latestCodeMail,
          attempts: attempt,
        });
      }

      await sleep(waitMs);
    }

  } catch (error) {
    jsonResponseError(res, 400, error);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function enrichMailWithCode(mail) {
  const searchText = [mail.subject, mail.bodyPreview, mail.body, mail.from].join('\n');
  return {
    ...mail,
    code: extractVerificationCodeFromText(searchText),
  };
}



server.listen(PORT, () => {
  console.log(`\n========================================`);
  console.log(`  邮箱验证码实验 - 可视化界面`);
  console.log(`  访问地址: http://127.0.0.1:${PORT}`);
  console.log(`  按 Ctrl+C 停止服务`);
  console.log(`========================================\n`);
});
