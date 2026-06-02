// 解析账号池输入。
// 原项目使用 email----password----clientId----refreshToken 四段格式；
// 本实验版保留格式，方便学习“账号池 -> 轮询验证码”的完整数据流。

export function parseAccountLines(rawText) {
  return String(rawText || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => !/^账号----密码----客户端ID----刷新令牌$/i.test(line))
    .map((line, index) => parseAccountLine(line, index + 1));
}

export function parseAccountLine(line, lineNumber = 0) {
  const parts = String(line || '').split('----').map((part) => part.trim());
  if (parts.length < 4) {
    throw new Error(`第 ${lineNumber || '?'} 行格式错误：需要 email----password----clientId----refreshToken 四段。`);
  }

  const [email, password, clientId, refreshToken] = parts;
  if (!isEmail(email)) {
    throw new Error(`第 ${lineNumber || '?'} 行邮箱格式错误：${email || '(空)'}`);
  }
  if (!clientId) {
    throw new Error(`第 ${lineNumber || '?'} 行缺少 clientId。`);
  }
  if (!refreshToken) {
    throw new Error(`第 ${lineNumber || '?'} 行缺少 refreshToken。`);
  }

  return {
    lineNumber,
    email: email.toLowerCase(),
    password,
    clientId,
    refreshToken,
  };
}

export function isEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim());
}

export function maskSecret(value, keepStart = 4, keepEnd = 4) {
  const text = String(value || '');
  if (!text) return '';
  if (text.length <= keepStart + keepEnd + 3) {
    return `${text.slice(0, 1)}***`;
  }
  return `${text.slice(0, keepStart)}...${text.slice(-keepEnd)}`;
}

export function describeAccount(account) {
  return {
    lineNumber: account.lineNumber,
    email: account.email,
    clientId: maskSecret(account.clientId, 6, 4),
    refreshToken: maskSecret(account.refreshToken, 8, 6),
  };
}

