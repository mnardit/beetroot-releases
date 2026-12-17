/**
 * Conservative detection of clips that look like credentials, so the list and the preview
 * can hide them from people looking at the screen. Only clear signs count: an assignment of
 * a literal value to a password, secret, token or key; a known key format; a private key
 * block; a link with a password in it. Ordinary code, types, prose, hashes, UUIDs and links
 * are not masked. This protects against shoulder surfing; it cannot find every password,
 * and it prefers missing an unusual format to masking ordinary text.
 */

/** Names whose value is a credential: password=..., api_token: ..., client_secret = ... */
const NAME = String.raw`[\w.-]*(?:password|passwd|pwd|passphrase|secret|token|(?:api|access|secret|private|encryption|signing)[_-]?key)`;
const FIELD = String.raw`(?:\$env:|[$@])?${NAME}`;
const SEPARATOR = String.raw`[ \t]*(?::=|=>|[:=])[ \t]*`;
const BARE_CHAR = String.raw`[^\s"'&,;()[\]<>{}]`;

/**
 * NAME, an optional closing quote (JSON, YAML), an assignment, then either a quoted value
 * (group 2, its quote in group 1) or a bare value (group 3) that must end at a separator,
 * so `token = getToken()`, `secret = env["X"]` and `key: Option<String>` do not count. Not
 * inside a URL query: the name must start the line or follow a space, quote or bracket.
 */
const ASSIGNMENT = new RegExp(
  String.raw`(?:^|[\s"'{,;(])${FIELD}["']?${SEPARATOR}` +
    String.raw`(?:(["'])((?:(?!\1)[^\n\\]){6,200})\1|(${BARE_CHAR}{8,})(?=[\s,;&}"']|$))`,
  "gim",
);

// Only a quote around the entire assignment allows a shorter bare value.
// Otherwise a header can consume the name in a nested assignment like token="...".
const SHORT_ENCLOSED_ASSIGNMENT = new RegExp(
  String.raw`(["'])${FIELD}${SEPARATOR}(${BARE_CHAR}{6,7})\1`,
  "gi",
);

/** a.b.c: a member expression such as `process.env.API_KEY` or `form.password.value`. */
const MEMBER_EXPRESSION = /^[A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*)+!?$/;

const POWERSHELL_CMDLET = /^[A-Z][a-z]+-[A-Z][A-Za-z]+$/;
const KEY_TYPE = /^(?:Uint8Array|Ed25519\w*|X25519\w*|Aes(?:128|192|256)\w*)$/;
const VALIDATION_RULE = /^[a-z_]+(?::[\w,.-]+)?$/;

/** Stand-ins for a value in docs and templates: <your key>, ${TOKEN}, {{secret}}, ****. */
const PLACEHOLDER = /^(?:<[^>]*>|\$env:[A-Za-z_]\w*|\$\{[^}]*\}|\{\{.*\}\}|%[^%]*%|\*+|x+|\.+)$/i;
// Allow digits in $DB_PASSWORD_V2, but keep a password like $ecret123 masked.
const VARIABLE = /^\$(?:[A-Z_][A-Z0-9_]*|[a-z][A-Za-z]*)$/;

/** A value with only letters (a word, an identifier, `undefined`) is not a credential. */
function looksLikeSecretValue(value: string, quoted: boolean): boolean {
  if (PLACEHOLDER.test(value) || VARIABLE.test(value)) return false;
  // Words and sentences in quotes are labels and messages, not passwords.
  if (quoted) return !/\s/.test(value) && /[^A-Za-z]/.test(value);
  if (MEMBER_EXPRESSION.test(value)) return false;
  return /[^A-Za-z_$.]/.test(value);
}

function isBareSecret(value: string): boolean {
  return (
    !POWERSHELL_CMDLET.test(value) && !KEY_TYPE.test(value) && looksLikeSecretValue(value, false)
  );
}

/** scheme://user:password@host — the password part is checked like an assigned value. */
const URL_CREDENTIALS = /\b[a-z][a-z0-9+.-]*:\/\/[^/\s:@]*:([^/\s@]+)@[^\s/@]/gi;

const SECRET_PATTERNS: readonly RegExp[] = [
  // OpenAI / Anthropic style keys
  /(?:^|[^\w-])sk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}/,
  // Stripe secret and restricted keys
  /(?:^|[^\w])[sr]k_(?:live|test)_[A-Za-z0-9]{16,}/,
  // GitHub tokens
  /(?:^|[^\w])(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})/,
  // Slack tokens
  /(?:^|[^\w])xox[abprs]-[A-Za-z0-9-]{10,}/,
  // AWS access key IDs
  /(?:^|[^A-Z0-9])AKIA[0-9A-Z]{16}(?![0-9A-Z])/,
  // Google API keys (Gemini among them)
  /(?:^|[^\w-])AIza[0-9A-Za-z_-]{35}(?![\w-])/,
  // JSON Web Tokens
  /(?:^|[^\w-])eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/,
  // Authorization: Bearer ... (any case)
  /\bbearer\s+[A-Za-z0-9._~+/-]{20,}=*/i,
  // PEM private key blocks (RSA, EC, OPENSSH, PKCS#8, encrypted)
  /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/,
];

/** Clips longer than this are documents, not credentials; only their start is checked. */
const SCAN_LIMIT = 16384;

/** True when the text looks like it contains a credential. */
export function isLikelySecret(text: string | null | undefined): boolean {
  if (!text) return false;
  const head = text.length > SCAN_LIMIT ? text.slice(0, SCAN_LIMIT) : text;
  for (const match of head.matchAll(ASSIGNMENT)) {
    if (match[3] !== undefined) {
      if (isBareSecret(match[3])) return true;
      continue;
    }
    const value = match[2];
    // Laravel validates fields with pipe-separated rules such as required|min:8.
    if (value.includes("|") && value.split("|").every((rule) => VALIDATION_RULE.test(rule)))
      continue;
    if (looksLikeSecretValue(value, true)) return true;
  }
  for (const match of head.matchAll(SHORT_ENCLOSED_ASSIGNMENT)) {
    if (isBareSecret(match[2])) return true;
  }
  for (const match of head.matchAll(URL_CREDENTIALS)) {
    if (looksLikeSecretValue(match[1], false)) return true;
  }
  return SECRET_PATTERNS.some((pattern) => pattern.test(head));
}
