const CACHE_NAME = 'triponext-cache-v78';
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/explore.html',
  '/mytrips.html',
  '/community.html',
  '/buddies.html',
  '/login.html',
  '/api-config.js',
  '/app-updater.js',
  '/destination-autocomplete.js',
  '/style.css',
  '/luxury-theme.css',
  '/luxury-redesign.css',
  '/swap-preview.css',
  '/mobile-polish.css',
  '/dark-mode.css',
  '/theme-mode.js',
  '/mobile-shell.js',
  '/assets/hero-twilight-pavilion.jpg',
  '/assets/hero-dark-obsidian.jpg',
  '/script.js',
  '/auth.js',
  '/manifest.json',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/apple-touch-icon.png',
  '/favicon.png'
];

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      return Promise.allSettled(
        STATIC_ASSETS.map(url => cache.add(url).catch(err => console.warn('Cache add warning for:', url, err)))
      );
    })
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => {
      return Promise.all(
        keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);

  // For API calls: Always fetch fresh from network. Never serve stale cached user data.
  // If offline, let it fail cleanly so the app UI can display a dedicated offline state.
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(event.request).catch(() => {
        return new Response(
          JSON.stringify({ offline: true, error: 'Offline Mode: Network unavailable. Please check your internet connection.' }),
          { status: 503, headers: { 'Content-Type': 'application/json' } }
        );
      })
    );
    return;
  }

  // For HTML, CSS, JS and static assets: Network First with Cache Fallback
  event.respondWith(
    fetch(event.request).then(networkResponse => {
      if (networkResponse && networkResponse.status === 200) {
        const clone = networkResponse.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
      }
      return networkResponse;
    }).catch(async () => {
      const match = await caches.match(event.request);
      if (match) return match;
      if (event.request.mode === 'navigate') {
        const fallback = await caches.match('/index.html');
        if (fallback) return fallback;
      }
      return new Response('Content unavailable offline', { status: 503, headers: { 'Content-Type': 'text/plain' } });
    })
  );
});

// Message listener to handle manual cache purging
self.addEventListener('message', event => {
  if (event.data && event.data.action === 'CLEAR_OFFLINE_CACHE') {
    caches.keys().then(keys => {
      return Promise.all(keys.map(k => caches.delete(k)));
    }).then(() => {
      if (event.ports && event.ports[0]) {
        event.ports[0].postMessage({ success: true });
      }
    });
  }
});

// Push Notifications handler
self.addEventListener('push', event => {
  let data = { title: 'TripoNext Alert', body: 'New travel update is available!' };
  if (event.data) {
    try {
      data = event.data.json();
    } catch (e) {
      data.body = event.data.text();
    }
  }

  const options = {
    body: data.body,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    vibrate: [100, 50, 100],
    data: {
      url: data.url || '/index.html'
    }
  };

  event.waitUntil(
    self.registration.showNotification(data.title, options)
  );
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const targetUrl = event.notification.data ? event.notification.data.url : '/index.html';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(windowClients => {
      for (let client of windowClients) {
        if (client.url.includes(targetUrl) && 'focus' in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(targetUrl);
      }
    })
  );
});
