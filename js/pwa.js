'use strict';
// ─────────────────────────────────────────────────────────────
//  설치형 앱(PWA): 서비스 워커 등록, 설치 버튼, 새 버전 알림
//  빌드된 웹 앱(dist/site)에서만 서비스 워커를 등록합니다.
//  (개발용 index.html·단일 HTML 파일·Claude 아티팩트에서는 꺼져 있음)
// ─────────────────────────────────────────────────────────────
const BUILD = (typeof window !== 'undefined' && window.LK_BUILD) || {};
const APP_VERSION = BUILD.version || 'dev';

const PWA = {
  version: APP_VERSION,
  enabled: false,
  deferred: null,      // beforeinstallprompt 이벤트 (크롬·엣지·안드로이드)
  waiting: null,       // 설치를 마치고 대기 중인 새 서비스 워커
  needsReload: false,  // 다른 창에서 업데이트해, 이 창은 새로고침만 하면 되는 상태
  updating: false,
  installedNow: false,
  listeners: [],

  get standalone() {
    try {
      return window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: fullscreen)').matches ||
        window.navigator.standalone === true;
    } catch (e) { return false; }
  },

  get ios() {
    const ua = navigator.userAgent || '';
    return /iphone|ipad|ipod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  },

  get hasUpdate() { return !!this.waiting || this.needsReload; },

  // 설치 버튼을 보여줄지: 이미 앱으로 실행 중이면 숨김
  get canOfferInstall() {
    if (this.standalone || this.installedNow) return false;
    return !!this.deferred || (this.enabled && this.ios);
  },

  init() {
    this.enabled = !!BUILD.pwa && 'serviceWorker' in navigator && /^https?:$/.test(location.protocol);
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferred = e;
      this.emit('installable');
    });
    window.addEventListener('appinstalled', () => {
      this.deferred = null;
      if (this.installedNow) return; // 설치 창에서 이미 처리함
      this.installedNow = true;
      this.emit('installed');
    });
    if (!this.enabled) return;

    let reloading = false;
    let hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading) return;
      // 이 창에서 업데이트를 누른 경우: 바로 새로고침
      if (this.updating) { reloading = true; location.reload(); return; }
      // 첫 방문에서 서비스 워커가 처음 페이지를 맡은 경우: 무시
      if (!hadController) { hadController = true; return; }
      // 다른 창(또는 탭)에서 업데이트한 경우: 이 창은 옛 코드 그대로이므로
      // 플레이를 끊지 않고 업데이트 알림만 띄웁니다. 누르면 새로고침합니다.
      this.waiting = null;
      this.needsReload = true;
      this.emit('update');
    });

    const register = () => {
      navigator.serviceWorker.register('./sw.js').then((reg) => {
        this.reg = reg;
        if (reg.waiting && navigator.serviceWorker.controller) this.setWaiting(reg.waiting);
        reg.addEventListener('updatefound', () => {
          const w = reg.installing;
          if (!w) return;
          w.addEventListener('statechange', () => {
            if (w.state === 'installed' && navigator.serviceWorker.controller) this.setWaiting(w);
          });
        });
        // 앱으로 돌아올 때마다 새 버전이 있는지 확인
        document.addEventListener('visibilitychange', () => {
          if (!document.hidden) reg.update().catch(() => {});
        });
      }).catch((err) => console.warn('서비스 워커 등록 실패:', err));
    };
    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register, { once: true });
  },

  setWaiting(worker) {
    this.waiting = worker;
    worker.addEventListener('statechange', () => {
      // 더 새 버전이 나와 이 워커가 밀려난 경우 (곧 새 워커로 다시 알림)
      if (worker.state !== 'redundant') return;
      // 업데이트를 눌렀는데 그 워커가 밀려난 경우: '업데이트 중' 표시를 풀어야, 나중에 다른 창의
      // 업데이트 때 이 창이 (전투 중에) 새로고침되지 않음
      if (this.updatingWorker === worker) { this.updating = false; this.updatingWorker = null; }
      if (this.waiting === worker) { this.waiting = null; this.emit('update-cleared'); }
    });
    this.emit('update');
  },

  // 새 버전 적용. 적용할 것이 없으면 false
  applyUpdate() {
    const w = this.waiting;
    // 대기 중인 새 워커가 있으면 그것부터 (다른 창의 업데이트로 새로고침이 필요한 상태여도
    // 한 번에 가장 새 버전으로 가도록). 활성화되면 controllerchange에서 새로고침
    if (w && w.state === 'installed') {
      this.updating = true;
      this.updatingWorker = w;
      w.postMessage({ type: 'SKIP_WAITING' });
      return true;
    }
    // 다른 창이 이미 활성화시켰거나 다른 창에서 업데이트한 경우: 새로고침만
    if ((w && (w.state === 'activating' || w.state === 'activated')) || this.needsReload) {
      this.updating = true;
      location.reload();
      return true;
    }
    this.waiting = null;
    return false;
  },

  // 브라우저 설치 창을 띄움. iOS처럼 지원하지 않으면 'guide'
  async install() {
    if (!this.deferred) return 'guide';
    const ev = this.deferred;
    this.deferred = null;
    ev.prompt();
    let outcome = 'dismissed';
    try { outcome = (await ev.userChoice).outcome; } catch (e) { /* 무시 */ }
    if (outcome === 'accepted') { this.installedNow = true; this.emit('installed'); } else this.emit('dismissed');
    return outcome;
  },

  on(fn) { this.listeners.push(fn); },
  emit(ev) { for (const fn of this.listeners) { try { fn(ev); } catch (e) { console.error(e); } } },
};

PWA.init();
