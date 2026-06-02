// 批量注册客户端。
// 它复刻原项目“提交注册 -> 等待邮箱验证码 -> 提交验证码完成注册”的单功能流程，
// 但目标是本地防御网站，便于观察网站如何记录、限制和审计批量行为。

import { LabMailClient } from './lab-mail-client.js';

export class RegisterClient {
  constructor({ baseUrl = 'http://127.0.0.1:18080', fetchImpl = fetch, useRealMail = false, log = null } = {}) {
    this.baseUrl = String(baseUrl || '').replace(/\/+$/, '');
    this.fetchImpl = fetchImpl;
    this.useRealMail = Boolean(useRealMail);
    this.log = log;
    this.mailClient = new LabMailClient({ baseUrl, fetchImpl, useRealMail, log });
  }

  async registerWithEmailAccount(account, options = {}) {
    const password = options.password || account.password || 'Test123456!';
    const startedAt = Date.now();

    // 第一步：向本地网站发起注册。网站会生成验证码并投递到实验邮箱表。
    const begin = await this.requestJson('/api/register/start', {
      method: 'POST',
      body: {
        email: account.email,
        password,
        clientTag: options.clientTag || 'email-code-replica-lab',
      },
    });

    // 第二步：轮询实验邮箱，寻找刚才注册触发的验证码。
    const codeResult = await this.mailClient.pollVerificationCode(account, {
      filterAfterTimestamp: startedAt,
      maxAttempts: options.maxAttempts || 10,
      intervalMs: options.intervalMs || 1500,
    });

    if (!codeResult.ok) {
      return {
        ok: false,
        email: account.email,
        stage: 'poll-code',
        reason: codeResult.reason,
        requestId: begin.requestId,
      };
    }

    // 第三步：把验证码提交给网站，完成注册。
    const complete = await this.requestJson('/api/register/verify', {
      method: 'POST',
      body: {
        email: account.email,
        code: codeResult.code,
        requestId: begin.requestId,
      },
    });

    return {
      ok: true,
      email: account.email,
      userId: complete.userId,
      requestId: begin.requestId,
      code: codeResult.code,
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

