import type { MetadataRoute } from 'next';
export default function manifest(): MetadataRoute.Manifest {
  return { name: 'LinkVault', short_name: 'LinkVault', description: 'Save links, find them by what they do.', start_url: '/', display: 'standalone', background_color: '#000000', theme_color: '#000000',
    icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }],
    share_target: { action: '/add', method: 'GET', params: { title: 'title', text: 'text', url: 'url' } } };
}
