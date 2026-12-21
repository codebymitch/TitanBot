// Service worker: offline cache + notification support on mobile.
const CACHE = 'daily-app-v11';
const FILES = ['./', 'index.html', 'firebase-config.js', 'style.css', 'app.js', 'calories.js', 'habits.js', 'reminders.js', 'shared.js', 'shared-fb.js', 'tasks.js', 'calendar.js', 'notes.js', 'foods-db.js', 'manifest.json', 'icon.svg', 'vendor/zxing.min.js'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  if (new URL(e.request.url).origin !== self.location.origin) return; // Firebase ושירותים חיצוניים — בלי מטמון
  e.respondWith(
    fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request))
  );
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((list) => {
    if (list.length) return list[0].focus();
    return self.clients.openWindow('./index.html#/reminders');
  }));
});
