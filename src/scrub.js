/** IssueScrub: local best-effort redaction. No network or dependencies. */
const MARKER = /^\[REDACTED:[A-Z_]+\]$/;
const MARKERS = /(\[REDACTED:[A-Z_]+\])/g;
const SECRET_KEY = /(?:^|[_-])(?:api[_-]?key|access[_-]?key(?:[_-]?id)?|access[_-]?token|refresh[_-]?token|auth[_-]?token|client[_-]?secret|secret[_-]?key|private[_-]?key|password|passwd|pwd|token|secret|credentials)$/i;
const SECRET_FIELD = /^(?:apiKey|accessKey|accessKeyId|accessToken|refreshToken|authToken|clientSecret|secretKey|privateKey|password|passwd|pwd|token|secret|credentials|authorization|proxyAuthorization|cookie|setCookie|xApiKey|xAuthToken|sessionToken|bearerToken|dbPassword|sshPrivateKey)$/i;
const SENSITIVE_HEADER = /^(?:authorization|proxy-authorization|cookie|set-cookie|x-api-key|x-auth-token|x-access-token|private-token|x-amz-security-token)$/i;
const CARD_FIELD = /^(?:cardnumber|paymentcardnumber|creditcardnumber|debitcardnumber|pan|cardno|creditcardno|debitcardno)$/i;
const QUERY_KEY = /^(?:api[_-]?key|key|access[_-]?token|refresh[_-]?token|auth[_-]?token|token|password|passwd|client[_-]?secret|secret|signature|sig|x-amz-signature|x-amz-credential|x-amz-security-token)$/i;
const MAX_DEPTH = 100;

export function validateOptions(options = {}) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw new TypeError('Options must be an object');
  const allowed = new Set(['profile', 'format', 'redactIp', 'redactPhone', 'redactCards', 'customLiterals']);
  for (const key of Object.keys(options)) if (!allowed.has(key)) throw new TypeError('Unknown redaction option');
  const profile = options.profile ?? 'balanced';
  const format = options.format ?? 'text';
  if (!['balanced', 'strict'].includes(profile)) throw new TypeError('Invalid profile');
  if (!['text', 'json', 'jsonl'].includes(format)) throw new TypeError('Invalid format');
  for (const key of ['redactIp', 'redactPhone', 'redactCards']) if (key in options && typeof options[key] !== 'boolean') throw new TypeError('Redaction toggles must be boolean');
  const customLiterals = options.customLiterals ?? [];
  if (!Array.isArray(customLiterals) || customLiterals.length > 50 || customLiterals.some(v => typeof v !== 'string' || v.length < 3 || v.length > 128 || /[\r\n]/.test(v) || /\[REDACTED:/.test(v))) {
    throw new TypeError('Custom literals must be single-line strings of 3–128 characters, maximum 50');
  }
  return { profile, format, redactIp: options.redactIp ?? profile === 'strict', redactPhone: options.redactPhone ?? profile === 'strict', redactCards: options.redactCards ?? profile === 'strict', customLiterals: [...new Set(customLiterals)].sort((a,b) => b.length-a.length) };
}

function isIPv6(value) {
  if (!value.includes(':') || !/^[0-9a-f:]+$/i.test(value) || value.includes(':::')) return false;
  const halves = value.split('::');
  if (halves.length > 2) return false;
  const groups = halves.flatMap(part => part ? part.split(':') : []);
  if (!groups.every(part => /^[0-9a-f]{1,4}$/i.test(part))) return false;
  return halves.length === 2 ? groups.length < 8 : groups.length === 8;
}
function validCard(value) {
  const digits = value.replace(/[ -]/g, '');
  if (!/^\d{13,19}$/.test(digits) || /^(\d)\1+$/.test(digits)) return false;
  let sum = 0;
  for (let i=digits.length-1, n=0; i>=0; i--, n++) {
    let digit = Number(digits[i]);
    if (n % 2) digit = digit * 2 > 9 ? digit * 2 - 9 : digit * 2;
    sum += digit;
  }
  return sum % 10 === 0;
}
function escapeRegex(value) { return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function hasMarker(value) { return /\[REDACTED:[A-Z_]+\]/.test(value); }
function isMarked(value) { return typeof value === 'string' && MARKER.test(value); }

/**
 * Scrub plain text, JSON or JSON Lines. Structured formats preserve fields but
 * may change whitespace and replace sensitive values of any type with strings.
 * @returns {{text:string, counts:Record<string,number>, total:number}}
 */
export function scrub(input, options = {}) {
  if (typeof input !== 'string') throw new TypeError('Expected plain text');
  const opts = validateOptions(options);
  const counts = {};
  const note = kind => {
    counts[kind] = (counts[kind] ?? 0) + 1;
    return `[REDACTED:${kind.toUpperCase()}]`;
  };
  const literalPattern = opts.customLiterals.length ? new RegExp(opts.customLiterals.map(escapeRegex).join('|'), 'g') : null;

  function textScrub(text) {
    // Remove private key blocks and complete sensitive HTTP header values first.
    text = text.replace(/-----BEGIN(?: [A-Z0-9]+)* PRIVATE KEY-----[\s\S]*?-----END(?: [A-Z0-9]+)* PRIVATE KEY-----/g, () => note('private_key'));
    // Folded HTTP headers can continue on a whitespace-prefixed next line.
    // Conservatively remove that continuation too. Accept ':' and log-style '='.
    text = text.replace(/(^|\n)([ \t]*((?:authorization|proxy-authorization|cookie|set-cookie|x-api-key|x-auth-token|x-access-token|private-token|x-amz-security-token))[ \t]*[:=][ \t]*)([^\r\n]*(?:\r?\n[ \t]+[^\r\n]*)*)/gi, (match, start, prefix, key, value) => {
      if (isMarked(value.trim()) || !value.trim()) return match;
      return `${start}${prefix}${note('header')}`;
    });
    // An HTTP header may be embedded inside a log line. A value can contain
    // spaces or multiple credentials, so conservatively mask its remainder.
    text = text.replace(/(\b(?:authorization|proxy-authorization|cookie|set-cookie|x-api-key|x-auth-token|x-access-token|private-token|x-amz-security-token)[ \t]*[:=][ \t]*)([^\r\n]+(?:\r?\n[ \t]+[^\r\n]*)*)/gi, (match, prefix, value) => isMarked(value.trim()) ? match : `${prefix}${note('header')}`);
    // URLs: scrub complete basic-auth credentials, then named sensitive query parameters.
    text = text.replace(/(\b[a-z][a-z0-9+.-]*:\/\/)([^\s/@]+:[^\s/@]+)(@)/gi, (match, scheme, userinfo, at) => isMarked(userinfo) ? match : `${scheme}${note('url_credentials')}${at}`);
    text = text.replace(/([?&])([A-Za-z0-9_%.-]+)=([^\s&#"'<>]+)/g, (match, sep, key, val) => {
      let decoded; try { decoded = decodeURIComponent(key); } catch { return match; }
      if (!QUERY_KEY.test(decoded) || isMarked(val)) return match;
      return `${sep}${key}=${note('query_secret')}`;
    });
    // Recognizable provider tokens. They are patterns, not identity verification.
    text = text.replace(/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{16,}|xox[baprs]-[A-Za-z0-9-]{10,}|(?:AKIA|ASIA)[A-Z0-9]{16}|sk-(?:proj-)?[A-Za-z0-9_-]{20,}|(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}|AIza[A-Za-z0-9_-]{35}|npm_[A-Za-z0-9]{24,}|pypi-[A-Za-z0-9_-]{24,}|hf_[A-Za-z0-9]{20,})\b/g, () => note('token'));
    text = text.replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, () => note('jwt'));
    // Match generic configuration assignments and camelCase names; preserve quote delimiters.
    text = text.replace(/((?<![\w-])((?:[A-Za-z][A-Za-z0-9]*[_-])*(?:api[_-]?key|access[_-]?key(?:[_-]?id)?|access[_-]?token|refresh[_-]?token|auth[_-]?token|client[_-]?secret|secret[_-]?key|private[_-]?key|password|passwd|pwd|token|secret|credentials|authorization|proxy[_-]?authorization|cookie|set[_-]?cookie))["']?\s*[:=]\s*)("(?:\\.|[^"\\\r\n])*"|'(?:\\.|[^'\\\r\n])*'|\[REDACTED:[A-Z_]+\]|[^\s,;\]}]+)/gi, (match, prefix, key, value) => {
      if (!SECRET_KEY.test(key) && !SECRET_FIELD.test(key) && !SENSITIVE_HEADER.test(key)) return match;
      const quote = /^["']/.test(value) ? value[0] : '';
      const inner = quote ? value.slice(1,-1) : value;
      if (isMarked(inner)) return match;
      return `${prefix}${quote}${note('secret')}${quote}`;
    });
    // Local path usernames and email addresses. Preserve the path after the account segment.
    text = text.replace(/(\b[A-Za-z]:[\\/]Users[\\/])([^\\/\r\n"<>|?*]+)/gi,
      (match, prefix, username) => isMarked(username) ? match : `${prefix}${note('username')}`);
    text = text.replace(/(\/(?:home|Users)\/)([^/\s"'<>]+)/g,
      (match, prefix, username) => isMarked(username) ? match : `${prefix}${note('username')}`);
    text = text.replace(/\b[A-Z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Z0-9](?:[A-Z0-9.-]{0,190}[A-Z0-9])?\.[A-Z]{2,63}\b/gi, () => note('email'));
    if (opts.redactIp) {
      text = text.replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, value => value.split('.').every(part => Number(part) <= 255) ? note('ipv4') : value);
      text = text.replace(/(?<![\w:])[0-9a-f:]{3,39}(?![\w:])/gi, value => isIPv6(value) ? note('ipv6') : value);
    }
    if (opts.redactCards) {
      text = text.replace(/(?<![\w\d])(?:\d[ -]?){12,18}\d(?![\w\d])/g, value => validCard(value) ? note('payment_card') : value);
    }
    if (opts.redactPhone) {
      // Require international + prefix or common explicit labeled form; avoid arbitrary IDs.
      text = text.replace(/(?<![\w\d])\+\d{1,3}[ .-]?(?:\(?\d{2,5}\)?[ .-]?){1,4}\d{2,5}(?![\w\d])/g, value => {
        const length = value.replace(/\D/g,'').length;
        return length >= 8 && length <= 15 ? note('phone') : value;
      });
      text = text.replace(/(\b(?:phone|mobile|telephone)\s*[:=]\s*)(\+?[\d() .-]{7,22})/gi, (match, prefix, value) => {
        const length = value.replace(/\D/g,'').length;
        return length >= 7 && length <= 15 ? `${prefix}${note('phone')}` : match;
      });
    }
    if (literalPattern) {
      // Never let custom rules mutate generated markers.
      text = text.split(MARKERS).map(part => isMarked(part) ? part : part.replace(literalPattern, () => note('custom'))).join('');
    }
    return text;
  }

  function structured(value, depth = 0) {
    if (depth > MAX_DEPTH) throw new TypeError('Structured input exceeds maximum nesting depth');
    if (typeof value === 'string') return textScrub(value);
    // Safe integers can be checked without silently rounding the original digits.
    if (typeof value === 'number' && opts.redactCards && Number.isSafeInteger(value) && validCard(String(value))) return note('payment_card');
    if (Array.isArray(value)) return value.map(v => structured(v,depth+1));
    if (value !== null && typeof value === 'object') {
      const result = Object.create(null);
      const reserved = new Set(Object.keys(value));
      for (const [key, item] of Object.entries(value)) {
        // Preserve normal schema keys, but redact keys which contain actual
        // detected data. Reserve unchanged keys and prevent collision/data loss.
        const sanitized = textScrub(key);
        let outputKey = sanitized;
        if (sanitized !== key) {
          let n = 2;
          while (reserved.has(outputKey) || Object.hasOwn(result, outputKey)) outputKey = `${sanitized}#${n++}`;
        }
        const cardKey = opts.redactCards && CARD_FIELD.test(key.replace(/[_ -]/g,''));
        const kind = SENSITIVE_HEADER.test(key) ? 'header' : SECRET_KEY.test(key) || SECRET_FIELD.test(key) ? 'secret' : cardKey ? 'payment_card' : null;
        result[outputKey] = kind && !isMarked(item) ? note(kind) : structured(item, depth+1);
      }
      return result;
    }
    return value;
  }
  function parseJson(text) {
    let parsed;
    try { parsed = JSON.parse(text); } catch { throw new TypeError('Invalid JSON input'); }
    return structured(parsed);
  }
  let text;
  if (opts.format === 'json') text = JSON.stringify(parseJson(input), null, 2) + '\n';
  else if (opts.format === 'jsonl') text = input.split(/(\r?\n)/).map((part,i) => i % 2 || !part.trim() ? part : JSON.stringify(parseJson(part))).join('');
  else text = textScrub(input);
  return { text, counts, total: Object.values(counts).reduce((sum, n) => sum + n, 0) };
}


