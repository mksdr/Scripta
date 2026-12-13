export const MAX_PLAINTEXT_BYTES = 262_144; // 256 KiB exact UTF-8 byte limit
export const MAX_PAYLOAD_JSON_BYTES = 266_240; // 260 KiB (plaintext + title/format JSON envelope)
export const MAX_TITLE_LENGTH = 200;
export const MAX_REQUEST_BODY_BYTES = 409_600; // 400 KiB (Base64URL expansion + GCM tag + metadata)

export const AES_KEY_BYTES = 32; // 256 bits
export const AES_NONCE_BYTES = 12; // 96 bits
export const AES_TAG_BYTES = 16; // 128 bits
export const AES_TAG_BITS = 128;
export const MIN_CIPHERTEXT_BYTES = AES_TAG_BYTES;
export const MAX_CIPHERTEXT_BYTES = MAX_PAYLOAD_JSON_BYTES + AES_TAG_BYTES;

export const KDF_SALT_BYTES = 16; // 128 bits
export const MANAGEMENT_TOKEN_BYTES = 32; // 256 bits
export const MANAGEMENT_TOKEN_HASH_BYTES = 32; // SHA-256

export const CURRENT_CRYPTO_VERSION = 1 as const;
export const SUPPORTED_CRYPTO_VERSIONS = [1] as const;
export const CURRENT_PAYLOAD_VERSION = 1 as const;

export const SLUG_MIN_LENGTH = 3;
export const SLUG_MAX_LENGTH = 64;

/**
 * 26 characters from 36-char lowercase alphanumeric alphabet:
 * 26 * log2(36) ≈ 134.4 bits of entropy (strictly >= 128 bits).
 */
export const RANDOM_SLUG_LENGTH = 26;
export const RANDOM_SLUG_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

export const RESERVED_SLUGS = [
  'api',
  'admin',
  'about',
  'privacy',
  'terms',
  'security',
  'help',
  'docs',
  'assets',
  'settings',
  'report',
  'robots.txt',
  'favicon.ico',
  '.well-known',
] as const;

export const RESERVED_SLUGS_SET: ReadonlySet<string> = new Set(RESERVED_SLUGS);

export const DEFAULT_EXPIRATION_PRESET = '30d' as const;
export const MAX_RETENTION_DAYS = 365;
export const MAX_RETENTION_SECONDS = MAX_RETENTION_DAYS * 86_400;
export const DEFAULT_TOMBSTONE_DAYS = 30;

export const EXPIRATION_PRESET_SECONDS = {
  '1h': 3_600,
  '1d': 86_400,
  '7d': 7 * 86_400,
  '30d': 30 * 86_400,
  '90d': 90 * 86_400,
  '180d': 180 * 86_400,
} as const;

export const EXPIRATION_PRESETS = ['1h', '1d', '7d', '30d', '90d', '180d'] as const;
export type ExpirationPreset = (typeof EXPIRATION_PRESETS)[number];

/**
 * Argon2id v1 defaults and strict validation bounds.
 * Default matches RFC 9106 memory-constrained profile (64 MiB, t=3) with p=1 for
 * single-threaded browser WASM compatibility without requiring COOP/COEP SharedArrayBuffer.
 * Bounds protect mobile browsers from server-supplied DoS parameters.
 */
export const ARGON2ID_V1_DEFAULT = {
  algorithm: 'argon2id',
  memoryKiB: 65_536, // 64 MiB
  iterations: 3,
  parallelism: 1,
  hashLength: 32,
} as const;

export const ARGON2ID_V1_BOUNDS = {
  minMemoryKiB: 19_456, // 19 MiB (OWASP minimum baseline)
  maxMemoryKiB: 65_536, // 64 MiB (safe ceiling for mobile Safari WASM)
  minIterations: 2,
  maxIterations: 5,
  minParallelism: 1,
  maxParallelism: 4,
  maxMemoryIterationsProduct: 262_144, // 256 MiB-passes ceiling
  hashLength: 32,
} as const;

export const SUPPORTED_LANGUAGES = [
  'python',
  'javascript',
  'typescript',
  'html',
  'css',
  'json',
  'yaml',
  'xml',
  'sql',
  'bash',
  'c',
  'cpp',
  'csharp',
  'java',
  'rust',
  'go',
  'php',
  'toml',
  'markdown',
] as const;

export type CodeLanguage = (typeof SUPPORTED_LANGUAGES)[number];

export interface LanguageMetadata {
  readonly id: CodeLanguage;
  readonly label: string;
  readonly extension: string;
}

export const LANGUAGE_METADATA: Readonly<Record<CodeLanguage, LanguageMetadata>> = {
  python: { id: 'python', label: 'Python', extension: 'py' },
  javascript: { id: 'javascript', label: 'JavaScript', extension: 'js' },
  typescript: { id: 'typescript', label: 'TypeScript', extension: 'ts' },
  html: { id: 'html', label: 'HTML', extension: 'html' },
  css: { id: 'css', label: 'CSS', extension: 'css' },
  json: { id: 'json', label: 'JSON', extension: 'json' },
  yaml: { id: 'yaml', label: 'YAML', extension: 'yaml' },
  xml: { id: 'xml', label: 'XML', extension: 'xml' },
  sql: { id: 'sql', label: 'SQL', extension: 'sql' },
  bash: { id: 'bash', label: 'Bash', extension: 'sh' },
  c: { id: 'c', label: 'C', extension: 'c' },
  cpp: { id: 'cpp', label: 'C++', extension: 'cpp' },
  csharp: { id: 'csharp', label: 'C#', extension: 'cs' },
  java: { id: 'java', label: 'Java', extension: 'java' },
  rust: { id: 'rust', label: 'Rust', extension: 'rs' },
  go: { id: 'go', label: 'Go', extension: 'go' },
  php: { id: 'php', label: 'PHP', extension: 'php' },
  toml: { id: 'toml', label: 'TOML', extension: 'toml' },
  markdown: { id: 'markdown', label: 'Markdown', extension: 'md' },
};

export const ABUSE_REPORT_REASONS = [
  'malware',
  'phishing',
  'illegal',
  'harassment',
  'spam',
  'other',
] as const;

export type AbuseReportReason = (typeof ABUSE_REPORT_REASONS)[number];

export const MAX_REPORT_DETAILS_LENGTH = 2_000;
