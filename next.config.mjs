import path from 'node:path';
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
export default {
  reactStrictMode: true,
  poweredByHeader: false,
  serverExternalPackages: ['playwright-core'],
  webpack(config) { config.resolve.alias['@'] = path.join(__dirname, 'src'); return config; },
};
