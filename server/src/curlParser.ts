export interface ParsedCurl {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string;
  hasQuestionPlaceholder: boolean;
  detectedPlaceholders: string[];
  suggestedJsonPath: string;
}

/**
 * Parses bash (\ line continuation) and Windows cmd (^ line continuation) cURL commands.
 */
export function parseCurlCommand(raw: string): ParsedCurl {
  // Normalize Windows cmd ^ continuations and bash \ continuations
  let normalized = raw
    .replace(/\r\n/g, '\n')
    .replace(/\^\s*\n/g, ' ')
    .replace(/\\\s*\n/g, ' ')
    .trim();

  // Tokenize respecting single and double quotes
  const tokens: string[] = [];
  let cur = '';
  let quote: "'" | '"' | null = null;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (quote) {
      if (ch === '\\' && quote === '"' && i + 1 < normalized.length) {
        const next = normalized[i + 1];
        if (next === '"' || next === '\\' || next === '$') {
          cur += next;
          i++;
          continue;
        }
      }
      if (ch === quote) {
        quote = null;
      } else {
        cur += ch;
      }
    } else {
      if (ch === "'" || ch === '"') {
        quote = ch;
      } else if (/\s/.test(ch)) {
        if (cur.length > 0) {
          tokens.push(cur);
          cur = '';
        }
      } else {
        cur += ch;
      }
    }
  }
  if (cur.length > 0) tokens.push(cur);

  let method = '';
  let url = '';
  const headers: Record<string, string> = {};
  const dataParts: string[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (i === 0 && tok.toLowerCase() === 'curl') continue;

    if (tok === '-X' || tok === '--request') {
      method = (tokens[++i] || 'GET').toUpperCase();
    } else if (tok === '-H' || tok === '--header') {
      const h = tokens[++i] || '';
      const idx = h.indexOf(':');
      if (idx > 0) {
        const k = h.slice(0, idx).trim();
        const v = h.slice(idx + 1).trim();
        headers[k] = v;
      }
    } else if (
      tok === '-d' ||
      tok === '--data' ||
      tok === '--data-raw' ||
      tok === '--data-binary' ||
      tok === '--data-urlencode'
    ) {
      dataParts.push(tokens[++i] || '');
    } else if (tok === '--url') {
      url = tokens[++i] || '';
    } else if (tok === '-A' || tok === '--user-agent') {
      headers['User-Agent'] = tokens[++i] || '';
    } else if (tok === '-u' || tok === '--user') {
      const cred = tokens[++i] || '';
      headers['Authorization'] = `Basic ${Buffer.from(cred).toString('base64')}`;
    } else if (
      tok === '-L' ||
      tok === '--location' ||
      tok === '-k' ||
      tok === '--insecure' ||
      tok === '-s' ||
      tok === '--silent' ||
      tok === '-N' ||
      tok === '--no-buffer' ||
      tok === '-i' ||
      tok === '-v' ||
      tok === '--compressed'
    ) {
      continue;
    } else if (tok.startsWith('http://') || tok.startsWith('https://') || tok.startsWith('ws://') || tok.startsWith('wss://')) {
      url = tok;
    } else if (!tok.startsWith('-') && !url && tok.includes('.')) {
      url = tok.startsWith('http') ? tok : `http://${tok}`;
    }
  }

  const body = dataParts.join('&');
  if (!method) {
    method = body ? 'POST' : 'GET';
  }

  const placeholderRegex = /\$\{([a-zA-Z0-9_]+)\}/g;
  const detectedPlaceholders = Array.from(new Set([...(raw.matchAll(placeholderRegex))].map((m) => m[1])));
  const hasQuestionPlaceholder = detectedPlaceholders.some((p) => ['question', 'image', 'video', 'audio'].includes(p));

  let suggestedJsonPath = '$.choices[0].message.content';
  if (url.includes('moderate')) suggestedJsonPath = '$.data.reply';
  else if (body.includes('"stream":true') || body.includes('"stream": true')) suggestedJsonPath = '$.choices[0].delta.content';

  return {
    method,
    url,
    headers,
    body,
    hasQuestionPlaceholder,
    detectedPlaceholders,
    suggestedJsonPath,
  };
}

/**
 * First-principles silent helper: automatically injects ${question} into a raw cURL JSON body
 * when a user pastes a real cURL from Postman/Docs without manually editing placeholders.
 */
export function autoInjectQuestionPlaceholder(rawCurl: string): { updatedCurl: string; injected: boolean } {
  if (/\$\{(question|image|video|audio)\}/.test(rawCurl)) {
    return { updatedCurl: rawCurl, injected: false };
  }
  const patterns: [RegExp, string][] = [
    [/("content"\s*:\s*)"([^"]+)"/, '$1"${question}"'],
    [/("question"\s*:\s*)"([^"]+)"/, '$1"${question}"'],
    [/("prompt"\s*:\s*)"([^"]+)"/, '$1"${question}"'],
    [/("query"\s*:\s*)"([^"]+)"/, '$1"${question}"'],
    [/("text"\s*:\s*)"([^"]+)"/, '$1"${question}"'],
    [/("input"\s*:\s*)"([^"]+)"/, '$1"${question}"'],
  ];
  for (const [re, rep] of patterns) {
    if (re.test(rawCurl)) {
      return { updatedCurl: rawCurl.replace(re, rep), injected: true };
    }
  }
  return { updatedCurl: rawCurl, injected: false };
}

export function detectAnswerJsonPath(parsedObj: unknown): string {
  if (!parsedObj || typeof parsedObj !== 'object') return '$';
  const obj = parsedObj as any;
  if (obj?.choices?.[0]?.message?.content !== undefined) return '$.choices[0].message.content';
  if (obj?.choices?.[0]?.delta?.content !== undefined) return '$.choices[0].delta.content';
  if (obj?.choices?.[0]?.text !== undefined) return '$.choices[0].text';
  if (obj?.data?.reply !== undefined) return '$.data.reply';
  if (obj?.data?.answer !== undefined) return '$.data.answer';
  if (obj?.data?.content !== undefined) return '$.data.content';
  if (obj?.data?.text !== undefined) return '$.data.text';
  if (obj?.answer !== undefined) return '$.answer';
  if (obj?.reply !== undefined) return '$.reply';
  if (obj?.response !== undefined) return '$.response';
  if (obj?.output?.text !== undefined) return '$.output.text';
  if (obj?.result !== undefined && typeof obj.result === 'string') return '$.result';
  if (obj?.content?.[0]?.text !== undefined) return '$.content[0].text';
  return '$';
}

export function redactCurlSecrets(rawCurl: string): string {
  if (!rawCurl) return '';
  return rawCurl
    .replace(/(Bearer\s+)([A-Za-z0-9._-]{8,})/gi, (_, p, tok) => `${p}${tok.slice(0, 5)}***REDACTED***`)
    .replace(/((?:X-API-Key|Api-Key|Authorization)\s*:\s*['"]?)([^'"\s]{8,})/gi, (_, p, tok) =>
      tok.toLowerCase().startsWith('bearer') ? `${p}${tok}` : `${p}${tok.slice(0, 4)}***REDACTED***`
    );
}

export function redactHeaders(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (/auth|key|token|secret|cookie|pass/i.test(k)) {
      out[k] = v.length > 10 ? `${v.slice(0, 4)}***REDACTED***` : '***REDACTED***';
    } else {
      out[k] = v;
    }
  }
  return out;
}
