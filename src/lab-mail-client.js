// 实验邮箱客户端。
// 支持两种模式：
//   1. 本地模式（默认）：对接本地防御网站暴露的实验接口 (127.0.0.1:18080)
//   2. 真实模式：使用 Microsoft Graph API 直接读取真实 Outlook/Hotmail 邮箱
// 两种模式返回相同的消息格式，便于上层代码统一处理。

import { pickLatestVerificationCode } from './code-extractor.js';
import { MicrosoftMailClient } from './microsoft-mail-client.js';

export class LabMailClient {
  constructor({ baseUrl = 'http://127.0.0.1:18080', fetchImpl = fetch, useRealMail = false, log = null } = {}) {
    this.baseUrl = String(baseUrl || '').replace(/\/+$/, '');
    this.fetchImpl = fetchImpl;
    this.useRealMail = Boolean(useRealMail);
    this.log = log;
    if (this.useRealMail) {
      this.msClient = new MicrosoftMailClient({ fetchImpl, log });
    }
  }

  async checkAccount(account) {
    if (this.useRealMail) {
      return this.msClient.checkAccount(account);
    }

    const response = await this.requestJson('/api/lab-mail/check', {
      method: 'POST',
      body: {
        email: account.email,
        clientId: account.clientId,
        refreshToken: account.refreshToken,
      },
    });

    return {
      ok: Boolean(response.ok),
      email: account.email,
      status: response.status || 'unknown',
      reason: response.reason || '',
      mailboxCount: Number(response.mailboxCount || 0),
    };
  }

  async fetchMessages(account, options = {}) {
    if (this.useRealMail) {
      return this.msClient.fetchMessages(account, options);
    }

    const response = await this.requestJson('/api/lab-mail/messages', {
      method: 'POST',
      body: {
        email: account.email,
        clientId: account.clientId,
        refreshToken: account.refreshToken,
        top: options.top || 10,
      },
    });

    return Array.isArray(response.messages) ? response.messages : [];
  }

  async pollVerificationCode(account, options = {}) {
    if (this.useRealMail) {
      return this.msClient.pollVerificationCode(account, options);
    }

    const maxAttempts = Math.max(1, Number(options.maxAttempts || 10));
    const intervalMs = Math.max(250, Number(options.intervalMs || 1500));
    const filterAfterTimestamp = Number(options.filterAfterTimestamp || 0);
    const excludeCodes = Array.isArray(options.excludeCodes) ? options.excludeCodes : [];

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      if (this.log) this.log(`[Lab Mail] 轮询第 ${attempt}/${maxAttempts} 次...`);
      const messages = await this.fetchMessages(account, { top: options.top || 10 });
      const match = pickLatestVerificationCode(messages, {
        filterAfterTimestamp,
        excludeCodes,
      });
      if (match?.code) {
        if (this.log) this.log(`[Lab Mail] 找到验证码: ${match.code}`);
        return {
          ok: true,
          attempt,
          code: match.code,
          email: account.email,
          message: match.message,
          receivedTimestamp: match.receivedTimestamp,
        };
      }

      if (attempt < maxAttempts) {
        await sleep(intervalMs);
      }
    }

    return {
      ok: false,
      email: account.email,
      reason: `轮询 ${maxAttempts} 次后没有找到验证码。`,
    };
  }

  async requestJson(path, options = {}) {
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method: options.method || 'GET',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
    const text = await response.text();
    const payload = text ? JSON.parse(text) : {};
    if (!response.ok || payload.ok === false) {
      throw new Error(payload.error || payload.reason || `HTTP ${response.status}`);
    }
    return payload;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

