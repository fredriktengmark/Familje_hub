
const CACHE = 'familyhub-v1.4.0';

const FILES = [
    './',
    './index.html',
    './style.css',
    './app.js',
    './config.js',
    './manifest.json',
    './icon.svg'
];

self.addEventListener('install', e => {

    self.skipWaiting();

    e.waitUntil(
        caches.open(CACHE).then(
            cache => cache.addAll(FILES)
        )
    );
});

self.addEventListener('activate', e => {

    e.waitUntil(
        caches.keys()
            .then(keys => Promise.all(
                keys
                    .filter(key =>
                        key.startsWith('familyhub-') &&
                        key !== CACHE
                    )
                    .map(key => caches.delete(key))
            ))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', e => {

    if (
        e.request.method !== 'GET' ||
        new URL(e.request.url).origin !== location.origin
    ) {
        return;
    }

    e.respondWith(
        fetch(e.request).catch(
            () => caches.match(e.request)
        )
    );
});
