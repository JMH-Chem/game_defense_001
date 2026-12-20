# 등불 수호자 · Lantern Keeper

어둠이 밀려오는 밤, 마지막 등불을 지키는 판타지 **타워 디펜스** 게임입니다.
킹덤 러시식 경로 방어에 분기 업그레이드, TFT식 시너지, 로그라이크식 룬 선택을 섞었습니다.

- 타워 6종 × 3레벨 + 최종 진화 12종
- 공명(시너지) 6종 + 조화 보너스
- 룬 25종 (3웨이브마다 3장 중 1장)
- 조작 가능한 영웅 4명, 주문 2종
- 원정지 6곳 (보통 / 영웅 난이도, 별 3개 평가) + 원정지별 무한 모드
- 일반 적 13종 + 보스 6종 (재생·잠복·타워 마비·자폭·부활 같은 기믹)
- 별 강화(영구 성장 6트랙), 업적 22종, 오늘의 도전(날짜별 규칙 변형), 전투 이어하기
- 그래픽·사운드 전부 코드로 생성 — 이미지·음원 파일 없음
- 데스크톱 · 모바일(터치) 지원, 진행 상황 자동 저장
- **설치형 앱(PWA)**: 홈 화면에 설치해 전체 화면·오프라인으로 플레이

최신 버전은 [Releases](https://github.com/JMH-Chem/game_defense_001/releases)에 있고, 바뀐 점은 [CHANGELOG.md](CHANGELOG.md)에 정리합니다.

## 플레이하기

- **바로 실행:** [Releases](https://github.com/JMH-Chem/game_defense_001/releases)에서 `lantern-keeper-v<버전>.html` 을 받아 더블클릭하면 됩니다. 설치 기능은 없지만 어디서든 돌아갑니다.
- **앱으로 설치:** GitHub Pages(아래 '배포' 참고)나 아무 HTTPS 웹 서버에 웹 앱을 올리고 브라우저로 엽니다.
  - 크롬·엣지·삼성 인터넷: 타이틀 오른쪽 위 **앱으로 설치** 버튼이나 주소창의 설치 아이콘을 누릅니다.
  - iPhone·iPad: Safari의 **공유 → 홈 화면에 추가**를 누릅니다. 타이틀의 **앱으로 설치** 버튼을 누르면 안내가 나옵니다.
  - 설치한 앱은 인터넷 없이도 실행됩니다. 새 버전이 배포되면 타이틀에 **업데이트** 버튼이 나타나고, 전투 중에는 저절로 바뀌지 않습니다.
- **개발 중 실행:** 빌드 없이 저장소의 `index.html` 을 브라우저로 열면 됩니다. 로컬 서버가 필요하면 `npm start` 후 `http://localhost:8000` 을 엽니다.

## 빌드

```bash
npm run build
```

| 결과물 | 용도 |
|---|---|
| `dist/site/` | 설치형 웹 앱 (HTML·매니페스트·서비스 워커·아이콘). 정적 웹 서버에 그대로 올립니다. `npm run build && npm run serve` 후 `http://localhost:8080/site/` 에서 확인할 수 있습니다 (GitHub Pages처럼 하위 경로로 열림). |
| `dist/lantern-keeper.html` | 모든 것을 담은 단일 HTML 파일 (서비스 워커 없음) |

`npm run build:release` 는 여기에 릴리즈 첨부 파일(`dist/release/`: 단일 HTML, 웹 앱 zip, SHA-256 체크섬)을 더합니다. 앱 아이콘과 설치 화면용 스크린샷은 `npm run icons` 로 다시 만들 수 있습니다 (Playwright 필요).

## 조작법

| 동작 | 마우스 / 키보드 | 터치 |
|---|---|---|
| 타워 건설 | 하단 타워 버튼 또는 `1`~`6` → 빈 땅 클릭 (`Shift`+클릭 연속 건설) | 버튼 → 칸을 탭해 미리보기 → 다시 탭해 확정 |
| 타워 관리 | 타워 클릭 → 업그레이드 `U`, 조준 변경 `T`, 판매(두 번 클릭) | 타워 탭 |
| 병영 집결지 | 병영 선택 → `R` → 길 위 클릭 | 같은 방식 |
| 영웅 이동 | 영웅 또는 초상화(`H`) 클릭 → 지도 클릭 | 같은 방식 |
| 영웅 기술 | `E` | 기술 버튼 |
| 주문 | `Q` 유성 낙하, `W` 증원군 → 지점 클릭 | 버튼 → 탭 → 다시 탭 |
| 다음 웨이브 | `N` / `Enter`, 또는 포탈 위 배지 클릭 (일찍 부를수록 보너스 골드) | 상단 버튼 · 포탈 배지 |
| 배속 / 일시정지 | `F` (1×→2×→3×), `Space` / `Esc` | 상단 버튼 |
| 취소 | 우클릭 / `Esc` | × 버튼 |

## 공략 팁

- **상성:** 철갑 골렘은 물리에 강하고(방어력 55%), 망령·주술사는 마법에 강합니다.
- **비행:** 박쥐와 비룡은 점선 하늘길을 따라 등불로 곧장 날아옵니다. 대포·병영은 공중을 못 칩니다.
- **공명:** 같은 타워 2/4/6개마다 보너스, 6종을 모두 지으면 '조화'로 전체 피해 +12%.
- **성소**는 공격하지 않지만 주변 타워를 강화하고 웨이브마다 골드를 줍니다. 일찍 지을수록 이득.
- **보스 대비:** 공허 프리즘은 같은 대상을 오래 지질수록 최대 5배 피해 — 보스 경로 끝자락에 두세요.

## 프로젝트 구조

```
index.html        화면 마크업
css/style.css     UI 스타일
js/data.js        ★ 모든 밸런스 데이터 (타워·적·영웅·룬·스테이지)
js/entities.js    경로·적·타워·병사·영웅·투사체
js/game.js        게임 규칙 (DOM 의존 없음)
js/render.js      캔버스 렌더러 (절차적 그래픽)
js/audio.js       WebAudio 합성 사운드
js/ui.js          HUD·패널·모달·입력·튜토리얼·저장
js/main.js        게임 루프
js/pwa.js         설치형 앱: 서비스 워커 등록, 설치 버튼, 업데이트 알림
pwa/              웹 앱 매니페스트, 서비스 워커 원본
icons/            앱 아이콘·설치 화면 스크린샷 (tools/icons.js로 생성)
tools/load.js     게임 로직 로더 (Node VM)
tools/sim.js      헤드리스 밸런스 시뮬레이터
tools/build.js    웹 앱·단일 HTML·릴리즈 빌드
tools/icons.js    아이콘·스크린샷 생성
tests/            로직·빌드 테스트 (node --test)
tests/e2e/        브라우저 테스트 (Playwright)
docs/DESIGN.md    게임 기획서
CHANGELOG.md      버전별 변경 기록 = 릴리즈 노트
```

## 테스트

```bash
npm test
```

데이터 무결성, 피해 공식, 경제, 룬 전체, 신규 기믹, 저장 복원, 모든 원정지 완주까지 15개 게임 테스트를 시드 고정으로 돌리고, 빌드 도구 테스트 4개(서비스 워커 빌드 id, 사전 캐시 목록, 릴리즈 zip, 릴리즈 노트)를 함께 돌립니다.

```bash
npm run e2e
```

브라우저 테스트입니다. 빌드한 웹 앱을 GitHub Pages처럼 하위 경로로 띄운 뒤 다음을 확인합니다. Playwright가 필요합니다.
- 매니페스트와 설치 조건, 아이콘 실제 크기
- 서비스 워커 캐시, 글꼴 캐시 정리, 오프라인 실행과 전투
- 새 배포 → 업데이트 배너 → 새 버전으로 전환 (같이 열린 다른 창은 알림만 띄움)
- iPhone 설치 안내, 휴대폰 화면, 단일 HTML 파일

두 테스트 모두 PR과 `main` 푸시마다 GitHub Actions(`.github/workflows/ci.yml`)에서 실행되고, 릴리즈와 Pages 배포 전에도 다시 실행됩니다.

## 배포와 릴리즈

- **GitHub Pages (설치형 웹 앱):** 저장소 Settings → Pages → Build and deployment → Source를 **GitHub Actions** 로 한 번만 바꾸면, `main` 에 합칠 때마다 `.github/workflows/pages.yml` 이 테스트를 거쳐 웹 앱을 배포합니다. 설정을 바꾼 직후에는 Actions 탭에서 **Deploy to GitHub Pages** 를 한 번 직접 실행(Run workflow)하세요. Pages가 꺼져 있으면 배포 단계만 건너뜁니다.
- **릴리즈:** `package.json` 의 `version` 을 올리고 `CHANGELOG.md` 에 같은 버전 항목을 쓴 뒤 `main` 에 합치면, `.github/workflows/release.yml` 이 테스트 → 빌드 → `v<버전>` 태그와 GitHub 릴리즈를 만들고 첨부 파일을 올립니다. 브라우저 테스트까지 통과해야 릴리즈되고, 이미 있는 버전이면 아무것도 하지 않습니다. 같은 이름의 태그가 다른 커밋을 가리키면 실패로 멈춥니다.

## 밸런스 시뮬레이터

브라우저 없이 봇이 모든 스테이지를 플레이해 승률을 보고합니다. `js/data.js` 수치를 바꾼 뒤 돌려 보세요.

```bash
node tools/sim.js
```

인자 순서는 `[스테이지 0~5|all] [normal|hard|all] [aren|lyra|serin|orin|all] [balanced|lazy|all] [-n 반복횟수] [-v]` 입니다. 예를 들어 3스테이지 보통 난이도를 영웅별로 5번씩 돌리려면:

```bash
node tools/sim.js 2 normal all balanced -n 5
```

설계 의도와 수치 근거는 [docs/DESIGN.md](docs/DESIGN.md) 에 정리되어 있습니다.
