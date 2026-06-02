// 真实 Microsoft Outlook 邮箱客户端。
// 使用 Microsoft Graph API 读取真实 Outlook/Hotmail 邮箱收件箱邮件。
// 复用 GuJumpgate 项目的 token 交换与多传输策略。

import { pickLatestVerificationCode } from './code-extractor.js';

const TOKEN_STRATEGIES = [
  {
    name: 'entra-common-delegated',
    url: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    extraData: { scope: 'offline_access https://graph.microsoft.com/Mail.Read https://graph.microsoft.com/User.Read' },
  },
  {
    name: 'entra-consumers-delegated',
    url: 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token',
    extraData: { scope: 'offline_access https://graph.microsoft.com/Mail.Read https://graph.microsoft.com/User.Read' },
  },
  {
    name: 'entra-common-default',
    url: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    extraData: { scope: 'https://graph.microsoft.com/.default' },
  },
  {
    name: 'entra-common-outlook',
    url: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    extraData: {},
  },
];

const TRANSPORT_PLANS = [
  {
    transport: 'graph',
    strategyNames: ['entra-common-delegated', 'entra-consumers-delegated', 'entra-common-default'],
    buildUrl: (top) => `https://graph.microsoft.com/v1.0/me/messages?$top=${top}&$select=id,internetMessageId,subject,from,body,bodyPreview,receivedDateTime,parentFolderId&$orderby=receivedDateTime desc`,
  },
  {
    transport: 'outlook',
    strategyNames: ['entra-common-outlook', 'entra-common-delegated', 'entra-consumers-delegated'],
    buildUrl: (top) => `https://outlook.office.com/api/v2.0/me/messages?$top=${top}&$select=Id,Subject,From,BodyPreview,Body,ReceivedDateTime,ParentFolderId&$orderby=ReceivedDateTime desc`,
  },
];

export class MicrosoftMailClient {
  constructor({ fetchImpl = fetch, log = null } = {}) {
    this.fetchImpl = fetchImpl;
    this.log = log;
  }

  async checkAccount(account) {
    const top = 1;
    const result = await this._fetchWithStrategies(account, { top });
    const messages = this._normalizeMessages(result.rawMessages, result.transport);
    return {
      ok: true,
      email: account.email,
      status: 'authorized',
      reason: 'Microsoft 邮箱接口可用。',
      mailboxCount: messages.length,
    };
  }

  async fetchMessages(account, options = {}) {
    const top = Math.max(1, Math.min(Number(options.top || 10), 30));
    const result = await this._fetchWithStrategies(account, { top });
    return this._normalizeMessages(result.rawMessages, result.transport);
  }

  async pollVerificationCode(account, options = {}) {
    const maxAttempts = Math.max(1, Number(options.maxAttempts || 10));
    const intervalMs = Math.max(250, Number(options.intervalMs || 1500));
    const filterAfterTimestamp = Number(options.filterAfterTimestamp || 0);
    const excludeCodes = Array.isArray(options.excludeCodes) ? options.excludeCodes : [];
    const _log = this.log;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      if (_log) _log(`[MS Mail] 轮询第 ${attempt}/${maxAttempts} 次...`);
      const messages = await this.fetchMessages(account, { top: options.top || 10 });
      const match = pickLatestVerificationCode(messages, {
        filterAfterTimestamp,
        excludeCodes,
      });
      if (match?.code) {
        if (_log) _log(`[MS Mail] 找到验证码: ${match.code}`);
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
        await this._sleep(intervalMs);
      }
    }

    return {
      ok: false,
      email: account.email,
      reason: `轮询 ${maxAttempts} 次后未在真实 Outlook 邮箱中找到验证码。`,
    };
  }

  async _fetchWithStrategies(account, { top }) {
    const errors = [];

    for (const plan of TRANSPORT_PLANS) {
      for (const strategyName of plan.strategyNames) {
        try {
          const tokenData = await this._exchangeRefreshToken(
            account.clientId,
            account.refreshToken,
            strategyName
          );

          const url = plan.buildUrl(top);
          const rawMessages = await this._fetchMessagesWithToken(
            plan.transport,
            tokenData.access_token,
            url
          );

          return {
            rawMessages,
            transport: plan.transport,
            tokenData,
            nextRefreshToken: String(tokenData?.refresh_token || '').trim(),
          };
        } catch (error) {
          const message = error?.message || String(error);
          errors.push(`${plan.transport}/${strategyName}: ${message}`);
          if (this.log) this.log(`[MS Mail] ${plan.transport}/${strategyName} 失败: ${message}`);
        }
      }
    }

    throw new Error(`Microsoft 邮箱请求全部失败: ${errors.join(' | ')}`);
  }

  async _exchangeRefreshToken(clientId, refreshToken, strategyName) {
    const strategy = TOKEN_STRATEGIES.find((s) => s.name === strategyName) || TOKEN_STRATEGIES[0];
    const body = new URLSearchParams({
      client_id: clientId,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      ...(strategy.extraData || {}),
    });

    const response = await this.fetchImpl(strategy.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      let errorDetail = text;
      try {
        const parsed = JSON.parse(text);
        errorDetail = parsed.error_description || parsed.error?.message || parsed.error || text;
      } catch {
        // use raw text
      }
      throw new Error(`${strategy.name}: ${errorDetail}`);
    }

    const data = await response.json();
    if (!data.access_token) {
      throw new Error(`${strategy.name}: token 响应缺少 access_token`);
    }

    return data;
  }

  async _fetchMessagesWithToken(transport, accessToken, url) {
    const response = await this.fetchImpl(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new Error(`${transport}: HTTP ${response.status} - ${text}`);
    }

    const payload = await response.json();
    return Array.isArray(payload?.value) ? payload.value : [];
  }

  _normalizeMessages(rawMessages, transport) {
    if (!Array.isArray(rawMessages)) return [];

    return rawMessages.map((msg) => {
      const isGraph = transport === 'graph';
      const fromBlock = msg.From || msg.from || {};
      const emailBlock = fromBlock.EmailAddress || fromBlock.emailAddress || {};
      const receivedDate = isGraph
        ? String(msg.receivedDateTime || '')
        : String(msg.ReceivedDateTime || '');

      const receivedTimestamp = receivedDate ? new Date(receivedDate).getTime() : 0;
      const receivedDateTime = receivedDate ? new Date(receivedDate).toISOString() : '';

      return {
        id: String(msg.Id || msg.id || msg.internetMessageId || ''),
        subject: String(msg.Subject || msg.subject || ''),
        from: emailBlock.Address || emailBlock.address || '',
        bodyPreview: String(msg.BodyPreview || msg.bodyPreview || ''),
        body: String(msg.Body?.Content || msg.body?.content || ''),
        receivedTimestamp,
        receivedDateTime,
        parentFolderId: String(msg.ParentFolderId || msg.parentFolderId || ''),
      };
    });
  }

  _sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
