// The prototype's service worker lived here; it now lives in prototype/. This one only removes itself.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.registration.unregister()));
