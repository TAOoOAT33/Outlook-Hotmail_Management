// 验证码提取器。
// 这里复刻原项目“先用业务规则，再退化到 6 位数字”的思路。

const DEFAULT_CODE_PATTERNS = [
  /(?:verification\s+code|verify\s+code|security\s+code|one[-\s]?time\s+code|code(?:\s+is)?)[^0-9]{0,80}((?:\d[\s\-._]*){4,8})/i,
  /(?:验证码|校验码|动态码|安全代码|安全码|一次性代码|代码)[^\d]{0,80}((?:\d[\s\-._]*){4,8})/i,
  /\b((?:\d[\s\-._]*){6})\b/,
];

export function extractVerificationCodeFromText(text, patterns = DEFAULT_CODE_PATTERNS) {
  const source = String(text || '');
  const sources = uniqueNonEmpty([
    source,
    decodeHtmlEntities(source),
    htmlToSearchableText(source),
    compactSeparatedDigits(htmlToSearchableText(source)),
  ]);
  for (const item of sources) {
    for (const pattern of patterns) {
      const match = item.match(pattern);
      if (!match) continue;
      const code = normalizeCode(match[1] || match[0]);
      if (code) return code;
    }
  }
  return '';
}

function htmlToSearchableText(text) {
  return decodeHtmlEntities(text)
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[\u200b-\u200f\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeHtmlEntities(text) {
  return String(text || '')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&[#a-z0-9]+;/gi, ' ');
}

function compactSeparatedDigits(text) {
  return String(text || '').replace(/(?<=\d)[\s\-._]+(?=\d)/g, '');
}

function normalizeCode(value) {
  const code = String(value || '').replace(/\D/g, '');
  return /^\d{4,8}$/.test(code) ? code : '';
}

function uniqueNonEmpty(values) {
  return [...new Set(values.map((value) => String(value || '').trim()).filter(Boolean))];
}

export function pickLatestVerificationCode(messages, options = {}) {
  const {
    filterAfterTimestamp = 0,
    excludeCodes = [],
    requiredKeywords = ['verify', 'verification', 'code', '验证码', '注册'],
  } = options;
  const excluded = new Set(excludeCodes.map((code) => String(code || '').trim()).filter(Boolean));
  const keywords = requiredKeywords.map((item) => String(item || '').toLowerCase()).filter(Boolean);

  const sorted = (Array.isArray(messages) ? messages : [])
    .slice()
    .sort((left, right) => Number(right.receivedTimestamp || 0) - Number(left.receivedTimestamp || 0));

  for (const message of sorted) {
    const receivedTimestamp = Number(message.receivedTimestamp || 0);
    if (filterAfterTimestamp && receivedTimestamp && receivedTimestamp < filterAfterTimestamp) {
      continue;
    }

    const searchText = [
      message.subject,
      message.bodyPreview,
      message.body,
      message.from,
    ].join('\n');
    const normalized = searchText.toLowerCase();
    if (keywords.length && !keywords.some((keyword) => normalized.includes(keyword))) {
      continue;
    }

    const code = extractVerificationCodeFromText(searchText);
    if (!code || excluded.has(code)) {
      continue;
    }

    return {
      code,
      message,
      receivedTimestamp: receivedTimestamp || Date.now(),
    };
  }

  return null;
}
