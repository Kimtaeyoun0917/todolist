/**
 * Kids To-Do - Service Worker (PWA 오프라인 캐시)
 * ------------------------------------------------------------
 * 보안 원칙 (명세서 PART 11.22):
 * - 앱 셸 정적 자산(HTML/CSS/JS/아이콘)만 캐시합니다.
 * - Firebase Auth / Firestore / Cloud Functions API 요청 및 인증 토큰은 절대 일반 캐시에 저장하지 않습니다.
 */

const CACHE_NAME = 'kids-todo-shell-v1.0.0';

const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon.svg',
  './assets/images/reward-default.svg',
  './css/common.css',
  './css/parent.css',
  './css/child.css',
  './css/responsive.css',
  './js/app.js',
  './js/router.js',
  './js/firebase.js',
  './js/firebase-config.example.js',
  './js/auth.js',
  './js/family.js',
  './js/tasks.js',
  './js/recurrence.js',
  './js/rewards.js',
  './js/statistics.js',
  './js/realtime.js',
  './js/ui.js'
];

const NEVER_CACHE_HOSTS = [
  'firestore.googleapis.com',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'cloudfunctions.net',
  'accounts.google.com',
  'www.googleapis.com'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      // 개별 자산 실패로 전체 설치가 깨지지 않도록 방어적 프리캐시
      return Promise.allSettled(
        APP_SHELL_ASSETS.map((url) => cache.add(new Request(url, { cache: 'reload' })))
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((oldKey) => caches.delete(oldKey))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Firebase API, 인증 엔드포인트, firebase-config.js는 캐시하지 않고 네트워크 직결
  if (NEVER_CACHE_HOSTS.some((host) => url.hostname.includes(host))) {
    return;
  }
  if (url.pathname.endsWith('firebase-config.js')) {
    return;
  }

  // 외부 CDN (Firebase SDK)은 네트워크 우선, 실패 시 캐시 폴백
  if (url.origin !== self.location.origin) {
    if (url.hostname === 'www.gstatic.com') {
      event.respondWith(
        fetch(request)
          .then((res) => {
            if (res && res.ok) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return res;
          })
          .catch(() => caches.match(request))
      );
    }
    return;
  }

  // HTML 내비게이션 요청: 네트워크 우선 (업데이트 반영), 오프라인 시 캐시된 index.html 반환
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
          }
          return res;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  // 정적 파일(CSS/JS/이미지): Stale-While-Revalidate
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return res;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })
  );
});
