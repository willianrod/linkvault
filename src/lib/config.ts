export const cfg = {
  dataDir: process.env.DATA_DIR || './data',
  botToken: process.env.TELEGRAM_BOT_TOKEN || '',
  opencodeBin: process.env.OPENCODE_BIN || 'opencode',
  opencodeModel: process.env.OPENCODE_MODEL || 'opencode-go/glm-5.3-flash',
  chromiumPath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
  allowSignup: (process.env.ALLOW_SIGNUP || 'true') === 'true',
  defaultLocale: process.env.DEFAULT_LOCALE || 'pt-BR',
  publicUrl: process.env.PUBLIC_URL || '',
};
export const LOCALES = ['pt-BR', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const KINDS = ['tool', 'site', 'store', 'product', 'article', 'video', 'repo', 'docs', 'other'] as const;
export type Kind = (typeof KINDS)[number];
