/* ASMR 소리 모음 — 설치형(PWA) 요건을 위한 최소 서비스 워커.
   캐시를 두지 않는다. 그래야 사이트를 고쳤을 때 이용자가 옛 화면을 보지 않는다. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => { /* 브라우저 기본 동작(네트워크)을 그대로 쓴다 */ });
