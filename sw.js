
const CACHE = 'familyhub-v1.5.0';

const FILES = [
    './',
    './index.html',
    './style.css?v=1.5.0',
    './app.js?v=1.5.0',
    './config.js',
    './manifest.json',
    './icon.svg'
];

self.addEventListener('install', e => {
    e.waitUntil(
        caches.open(CACHE)
            .then(cache => cache.addAll(FILES))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', e => {
    e.waitUntil(
        caches.keys()
            .then(keys => Promise.all(
                keys.filter(key =>
                    key.startsWith('familyhub-') &&
                    key !== CACHE
                ).map(key => caches.delete(key))
            ))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', e => {
    if (
        e.request.method !== 'GET' ||
        new URL(e.request.url).origin !== location.origin
    ) return;

    e.respondWith(
        fetch(e.request, {cache: 'no-cache'})
            .then(response => {
                if (response.ok) {
                    const copy = response.clone();
                    caches.open(CACHE).then(cache =>
                        cache.put(e.request, copy)
                    );
                }
                return response;
            })
            .catch(async () => {
                const cached = await caches.match(e.request);
                if (cached) return cached;

                if (e.request.mode === 'navigate') {
                    return caches.match('./index.html');
                }

                return Response.error();
            })
    );
});
