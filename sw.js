const CACHE_NAME = 'bus-counter-v8';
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

function fetchFresh(request) {
  return fetch(request.url, {
    cache: 'no-store',
    credentials: 'same-origin'
  });
}

function hashText(text) {
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = ((hash << 5) - hash + text.charCodeAt(i)) | 0;
  }
  return String(hash);
}

function stampShellResponse(text) {
  const stamp = '<script>window.__APP_SHELL_HASH="' + hashText(text) + '";</script>';
  const stamped = text.indexOf('<head>') >= 0
    ? text.replace('<head>', '<head>' + stamp)
    : stamp + text;
  return new Response(stamped, {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8' }
  });
}

function notifyClientsUpdated() {
  return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function(clients) {
    clients.forEach(function(client) {
      client.postMessage({ type: 'APP_UPDATED' });
    });
  });
}

function rememberShell(cache, request, response) {
  const copy = response.clone();
  return cache.put(request.url, copy.clone()).then(function() {
    return cache.put(BASE_PATH + 'index.html', copy.clone());
  }).then(function() {
    return cache.put(BASE_PATH, copy);
  });
}

function matchShell(cache, request) {
  return cache.match(request.url).then(function(cached) {
    if (cached) return cached;
    return cache.match(BASE_PATH + 'index.html').then(function(indexCached) {
      return indexCached || cache.match(BASE_PATH);
    });
  });
}

function serveCachedShell(cached) {
  return cached.clone().text().then(function(cachedText) {
    return stampShellResponse(cachedText);
  });
}

function fastShell(request, event) {
  return caches.open(CACHE_NAME).then(function(cache) {
    return matchShell(cache, request).then(function(cached) {
      const networkUpdate = fetchFresh(request).then(function(response) {
        if (!response || response.status !== 200) return null;
        return response.clone().text().then(function(freshText) {
          return rememberShell(cache, request, response).then(function() {
            if (!cached) return freshText;
            return cached.clone().text().then(function(cachedText) {
              if (cachedText !== freshText) return notifyClientsUpdated().then(function() {
                return freshText;
              });
              return freshText;
            });
          });
        });
      }).catch(function() {
        return null;
      });

      if (cached) {
        if (event) event.waitUntil(networkUpdate);
        return serveCachedShell(cached);
      }

      return networkUpdate.then(function(freshText) {
        if (freshText) return stampShellResponse(freshText);
        return matchShell(cache, request).then(function(fallback) {
          if (fallback) return serveCachedShell(fallback);
          return fetchFresh(request);
        });
      });
    });
  });
}

function networkFirst(request) {
  return fetchFresh(request)
    .then(function(response) {
      if (response && response.status === 200) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(function(cache) {
          cache.put(request.url, copy);
        });
        return response;
      }
      return caches.match(request.url).then(function(cached) {
        return cached || response;
      });
    })
    .catch(function() {
      return caches.match(request.url).then(function(cached) {
        return cached || caches.match(BASE_PATH + 'index.html') || caches.match(BASE_PATH);
      });
    });
}

function staleWhileRevalidate(request, event) {
  return caches.open(CACHE_NAME).then(function(cache) {
    return cache.match(request.url).then(function(cached) {
      const networkUpdate = fetchFresh(request)
        .then(function(response) {
          if (response && response.status === 200) {
            return cache.put(request.url, response.clone()).then(function() {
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

function refreshAppShell() {
  const shellUrl = new URL(BASE_PATH + 'index.html', self.registration.scope).href;
  return caches.open(CACHE_NAME).then(function(cache) {
    return cache.match(shellUrl).then(function(cached) {
      return fetchFresh({ url: shellUrl }).then(function(response) {
        if (!response || response.status !== 200) return null;
        return response.clone().text().then(function(freshText) {
          const store = rememberShell(cache, { url: shellUrl }, response);
          if (!cached) {
            return store.then(function() {
              return notifyClientsUpdated();
            });
          }
          return cached.clone().text().then(function(cachedText) {
            return store.then(function() {
              if (cachedText !== freshText) return notifyClientsUpdated();
            });
          });
        });
      });
    });
  }).catch(function() {
    return null;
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

self.addEventListener('message', function(event) {
  if (!event.data || event.data.type !== 'CHECK_UPDATE') return;
  event.waitUntil(refreshAppShell());
});

self.addEventListener('fetch', function(event) {
  const requestUrl = new URL(event.request.url);

  if (requestUrl.pathname.endsWith('/sw.js')) {
    event.respondWith(networkFirst(event.request));
    return;
  }

  if (requestUrl.searchParams.get('shell-check') === '1') {
    return;
  }

  if (event.request.mode === 'navigate' || isAppShell(requestUrl)) {
    event.respondWith(fastShell(event.request, event));
    return;
  }

  event.respondWith(staleWhileRevalidate(event.request, event));
});
