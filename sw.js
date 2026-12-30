const CACHE_NAME = 'stockflow-v2.1.1';
const STATIC_ASSETS = [
    './',
    './index.html',
    './style.css?v=2.1.1',
    './script.js?v=2.1.1',
    './manifest.json',
    './icon.svg',
    './html5-qrcode.min.js',
    './xlsx.full.min.js',
    './beep.wav',
    './error.wav'
];

self.addEventListener('install', event => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(cache => cache.addAll(STATIC_ASSETS.map(url => new Request(url, { cache: 'reload' }))))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys()
            .then(names => Promise.all(
                names
                    .filter(name => name.startsWith('stockflow-') && name !== CACHE_NAME)
                    .map(name => caches.delete(name))
            ))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', event => {
    if (event.request.method !== 'GET') return;

    const requestUrl = new URL(event.request.url);
    if (requestUrl.origin !== self.location.origin) return;

    // Product data must always go to PHP/SQL. The application maintains a
    // branch-specific local fallback after a successful response.
    if (requestUrl.pathname.includes('/api/')) {
        event.respondWith(fetch(event.request));
        return;
    }

    if (event.request.mode === 'navigate') {
        event.respondWith(
            fetch(event.request, { cache: 'no-cache' })
                .then(response => {
                    if (!response.ok) return response;
                    const copy = response.clone();
                    caches.open(CACHE_NAME).then(cache => cache.put('./index.html', copy));
                    return response;
                })
                .catch(() => caches.open(CACHE_NAME).then(cache => cache.match('./index.html')))
        );
        return;
    }

    event.respondWith(
        caches.open(CACHE_NAME).then(cache =>
            cache.match(event.request).then(cached => {
                if (cached) return cached;
                return fetch(event.request).then(response => {
                    if (response.ok) cache.put(event.request, response.clone());
                    return response;
                });
            })
        )
    );
});
