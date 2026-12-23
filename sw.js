const CACHE_NAME = 'bus-counter-v7';
const BASE_PATH = new URL('./', self.registration.scope).pathname;
const urlsToCache = [
  BASE_PATH,
  BASE_PATH + 'index.html',
  BASE_PATH + 'manifest.json',
  BASE_PATH + 'icons/icon-192x192.svg',
  BASE_PATH + 'icons/icon-512x512.svg'
];

function isAppShell(url) {
  return url.pathname.endsWith('/') || url.pathname.endsWith('/index.html');
}

function notifyClientsUpdated() {
  return self.clients.matchAll({ type: 'window' }).then(function(clients) {
    clients.forEach(function(client) {
      client.postMessage({ type: 'APP_UPDATED' });
    });
  });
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

function matchCached(cache, request) {
  return cache.match(request).then(function(cached) {
    if (cached) return cached;
    if (request.mode === 'navigate') {
      return cache.match(BASE_PATH + 'index.html').then(function(indexCached) {
        return indexCached || cache.match(BASE_PATH);
      });
    }
    return null;
  });
}

function staleWhileRevalidate(request, event) {
  return caches.open(CACHE_NAME).then(function(cache) {
    return matchCached(cache, request).then(function(cached) {
      const networkUpdate = fetch(request, { cache: 'no-store' })
        .then(function(response) {
          if (response && response.status === 200) {
            return cache.put(request, response.clone()).then(function() {
              if (cached && (request.mode === 'navigate' || isAppShell(new URL(request.url)))) {
                return Promise.all([
                  cached.clone().text(),
                  response.clone().text()
                ]).then(function(texts) {
                  if (texts[0] !== texts[1]) {
                    return notifyClientsUpdated();
                  }
                }).then(function() {
                  return response;
                });
              }
              return response;
            });
          }
          return response;
        })
        .catch(function() {
          return null;
        });

      if (cached) {
        if (event) event.waitUntil(networkUpdate);
        return cached;
      }

      return networkUpdate.then(function(response) {
        if (response) return response;
        return cache.match(BASE_PATH + 'index.html').then(function(fallback) {
          return fallback || cache.match(BASE_PATH);
        });
      });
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
    })
  );
});

self.addEventListener('fetch', function(event) {
  const requestUrl = new URL(event.request.url);

  if (requestUrl.pathname.endsWith('/sw.js')) {
    event.respondWith(networkFirst(event.request));
    return;
  }

  event.respondWith(staleWhileRevalidate(event.request, event));
});
