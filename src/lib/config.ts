export const cfg = {
  dataDir: process.env.DATA_DIR || './data',
  botToken: process.env.TELEGRAM_BOT_TOKEN || '',
  opencodeBin: process.env.OPENCODE_BIN || 'opencode',
  opencodeModel: process.env.OPENCODE_MODEL || 'opencode-go/glm-5.3-flash',
  chromiumPath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
  allowSignup: (process.env.ALLOW_SIGNUP || 'true') === 'true',
  defaultLocale: process.env.DEFAULT_LOCALE || 'pt-BR',
  publicUrl: process.env.PUBLIC_URL || '',
  geminiKey: process.env.GEMINI_API_KEY || '',
  embedModel: process.env.GEMINI_EMBED_MODEL || 'gemini-embedding-001',
  embedDim: Number(process.env.EMBED_DIM || 768),
  ytdlpBin: process.env.YTDLP_BIN || '/usr/local/bin/yt-dlp',
  snapshotPdf: (process.env.SNAPSHOT_PDF || 'false') === 'true',
  tz: process.env.DEFAULT_TZ || 'America/Sao_Paulo',
};
export const LOCALES = ['pt-BR', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const KINDS = ['tool', 'site', 'store', 'product', 'article', 'video', 'repo', 'docs', 'receipt', 'other'] as const;
export type Kind = (typeof KINDS)[number];
