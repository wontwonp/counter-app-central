const CACHE_NAME = 'bus-counter-v6';
const BASE_PATH = new URL('./', self.registration.scope).pathname;
const urlsToCache = [
  BASE_PATH,
  BASE_PATH + 'index.html',
  BASE_PATH + 'standalone.html',
  BASE_PATH + 'manifest.json',
  BASE_PATH + 'icons/icon-192x192.svg',
  BASE_PATH + 'icons/icon-512x512.svg'
];

function isFreshFile(url) {
  return url.pathname.endsWith('/') ||
    url.pathname.endsWith('/index.html') ||
    url.pathname.endsWith('/sw.js') ||
    url.pathname.endsWith('/manifest.json');
}

function networkFirst(request) {
  return fetch(request, { cache: 'no-store' })
    .then(function(response) {
      if (response && response.status === 200) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(function(cache) {
          cache.put(request, copy);
        });
        return response;
      }
      return caches.match(request).then(function(cached) {
        return cached || response;
      });
    })
    .catch(function() {
      return caches.match(request).then(function(cached) {
        return cached || caches.match(BASE_PATH + 'index.html') || caches.match(BASE_PATH);
      });
    });
}

self.addEventListener('install', function(event) {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(function(cache) {
      return Promise.all(
        urlsToCache.map(function(url) {
          return cache.add(url).catch(function(err) {
            console.warn('캐시 실패 (무시됨):', url, err);
            return null;
          });
        })
      );
    })
  );
});

self.addEventListener('activate', function(event) {
  event.waitUntil(
    caches.keys().then(function(cacheNames) {
      return Promise.all(
        cacheNames.map(function(cacheName) {
          if (cacheName !== CACHE_NAME) {
            return caches.delete(cacheName);
          }
        })
      );
    }).then(function() {
      return self.clients.claim();
    }).then(function() {
      return self.clients.matchAll({ type: 'window' });
    }).then(function(clients) {
      return Promise.all(clients.map(function(client) {
        if (client.navigate) {
          return client.navigate(client.url).catch(function() {});
        }
      }));
    })
  );
});

self.addEventListener('fetch', function(event) {
  const requestUrl = new URL(event.request.url);

  if (event.request.mode === 'navigate' || isFreshFile(requestUrl)) {
    event.respondWith(networkFirst(event.request));
    return;
  }

  event.respondWith(networkFirst(event.request));
});
