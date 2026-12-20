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
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      // 첫 설치 때의 controllerchange는 무시하고, 플레이어가 업데이트를 누른 경우에만 새로고침
      if (reloading || !this.updating) return;
      reloading = true;
      location.reload();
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
    this.emit('update');
  },

  applyUpdate() {
    if (!this.waiting) return false;
    this.updating = true;
    this.waiting.postMessage({ type: 'SKIP_WAITING' });
    return true;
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
