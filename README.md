# 코리아 에코크린 공식 홈페이지

사무실·병원·상가·헬스장 정기청소 전문업체 **코리아 에코크린(Korea Eco Clean)** 의 공식 홈페이지입니다.

- 주소: <https://koreaecoclean.github.io>
- 호스팅: GitHub Pages (`main` 브랜치 루트)

## 구성

```
index.html            메인 페이지 (히어로 영상·회사 소개·연혁·자격증·서비스·차별성·현장 영상/사진·현장 소식(블로그/인스타)·지역·FAQ·예약 상담·이벤트)
styles.css            스타일시트 (화이트/소프트그레이 + 딥그린, 스크롤 등장 애니메이션)
script.js             인터랙션 (스크롤 진행 바·등장 애니메이션·카운트업·현장 사진 커버플로우(드래그·화살표)·자격증 확대·히어로/현장 영상 재생·예약 폼)
site-sync.js          설정·유입 통계 어댑터 (data/site-config.json + 구글 시트 Apps Script)
data/site-config.json 홈페이지 기본 설정 (이벤트 띠·첫 화면 제목 위치·소개 문구·연락처·저장소 주소)
admin/                관리자 페이지 (/admin/) — PIN 잠금·일일/주간/월간 통계·홈페이지 편집
  index.html · admin.css · admin.js
docs/google-sheets-admin.gs   구글 시트에 붙여넣는 Apps Script (설정·통계로그·견적문의)
docs/구글시트-연결-가이드.md   연결 순서 안내
404.html              없는 페이지 안내
robots.txt            검색 로봇 정책 + sitemap 위치
sitemap.xml           사이트맵
manifest.webmanifest  모바일 웹앱 정보
assets/
  logo.png            로고 원본 (헤더·푸터·파비콘)
  ceo-profile.jpg     대표 프로필 (회사 소개)
  hero.jpg            이전 버전 첫 화면 사진 (현재 미사용, 보관)
  about.jpg           이전 버전 회사 소개 사진 (현재 미사용, 보관)
  og-image.jpg        카카오톡·SNS 공유 미리보기 (1200×630)
  videos/             현장 영상 (field-hero.mp4 = 히어로 배경, field-1~3.mp4 = 현장 영상 섹션, poster-*.jpg)
  certs/              자격증 사본 4장 (생년월일 가림 처리)
  photos/             현장 사진 (7장)
  insta-cards/        인스타그램 카드뉴스 표지·내부 5장 (날짜별 폴더, 720×720 JPEG)
  clients/            주요 고객사 공식 로고 (사람인·미리디·매니토웍·스파크플러스·퓨쳐켐)
  icon-192/512.png    앱 아이콘
```

## 수정 방법

1. 내용은 `index.html`, 디자인은 `styles.css`, 동작은 `script.js`에서 고칩니다.
2. 사진을 바꾸려면 `assets/photos/`의 파일을 같은 이름으로 교체합니다.
3. `git add -A && git commit -m "..." && git push` 하면 1~2분 뒤 사이트에 반영됩니다.
4. CSS·JS·영상을 고친 뒤에는 `index.html`의 `?v=` 버전 값(예: `styles.css?v=20261124i`)도 함께 올려 브라우저 캐시를 갱신합니다.
5. 예약 상담 폼은 정적 페이지라 서버 저장 없이, 입력 내용을 문자(`sms:`)·전화(`tel:`)·복사로 넘기는 방식입니다.
6. 자격증 이미지를 새로 넣을 때는 생년월일 부분을 반드시 가림 처리한 사본을 `assets/certs/`에 넣습니다.
7. `sitemap.xml`의 `lastmod`를 고친 날짜로 바꿉니다.

## 관리자 페이지 (/admin/)

- 주소: <https://koreaecoclean.github.io/admin/> · 검색 노출 차단(`robots.txt`, `noindex`)
- 로그인: PIN(처음 `8369`, [설정] 탭에서 변경) — `sessionStorage` 12시간 유지
- **통계**: 일일·주간·월간으로 방문 / 영상 재생 / 소리 켜기 / 카톡 / 전화 / 문자 / 견적문의 접수 확인, 시간대·일자 막대와 채널 비중, 상세 기록표(위치·공간유형·지역·기기)
- **홈페이지 편집**: 이벤트 띠, 첫 화면 제목(문구·위치 `--hero-title-bottom`·정렬·크기), 소개 문구, 연락처·카톡 링크를 실시간 미리보기와 함께 수정, JSON 내보내기/불러오기
- **저장 위치**: 구글 시트(Apps Script) → 브라우저(localStorage) → `data/site-config.json` → 기본값 순서로 읽고, 시트가 연결되어 있으면 시트에 씁니다.
- 시트 연결은 `admin/docs/구글시트-연결-가이드.md` 참고. 웹 앱 주소는 `data/site-config.json`의 `sync.endpoint`에 넣으면 모든 방문자에게 적용됩니다.
- 이벤트 이름: `page_view` · `video_play` · `video_sound` · `kakao_click` · `call_click` · `sms_click` · `booking_submit`

## 현장 소식(블로그 · 인스타그램) 갱신 방법

매일 발행분을 홈페이지에 올릴 때는 아래 두 곳만 고치면 됩니다.

### 블로그 현장 리포트

`index.html`의 `id="panelReport"` 안 `ul.report-grid`에서 가장 위 카드(`li.report-card`)를 복사해 맨 위에 붙이고 값만 바꿉니다.

```html
<li class="report-card reveal" data-reveal style="--d:1">
  <a class="report-link" href="블로그 글 주소" target="_blank" rel="noopener">
    <span class="report-top"><span class="report-date">2026.11.26</span><span class="report-badge">지역 · 업종</span></span>
    <h3 class="report-title">글 제목</h3>
    <p class="report-sum">한 줄 현장 요약</p>
    <span class="report-more">블로그 보기 …</span>
  </a>
</li>
```

카드는 9개만 남기고 가장 오래된 것을 지웁니다. 탭 옆 숫자(`<span class="tab-count">9</span>`)도 함께 맞춥니다.

### 인스타그램 카드뉴스

1. 원본 `하크-카드뉴스/{날짜}/01~05.png`를 720×720 JPEG로 줄여 `assets/insta-cards/{날짜}/01~05.jpg`로 넣습니다(Pillow: `Image.open(src).convert('RGB').resize((720,720), Image.LANCZOS).save(dst,'JPEG',quality=86,optimize=True,progressive=True)`).
2. `index.html`의 `<script id="instaData" type="application/json">` 배열 **맨 앞**에 한 건을 추가합니다.

```json
{
  "date": "2026-11-26",
  "label": "2026.11.26",
  "tag": "업종청소",
  "title": "카드뉴스 표지 제목",
  "body": ["첫 줄", "둘째 줄"],
  "url": "https://www.instagram.com/p/.../",
  "images": ["assets/insta-cards/2026-11-26/01.jpg", "...", ".../05.jpg"]
}
```

목록은 최근 6건만 보이도록 오래된 항목을 지우고 `tab-count` 숫자를 맞춥니다.

## 사업자 정보

- 상호: 코리아 에코크린 (사업자등록 상호: 코리아에코크린 양천구사무실청소 신월동 본사) / 대표: 채종병
- 사업자등록번호: 281-46-00169 / 개업일: 2016년 3월 3일
- 주소: 서울특별시 양천구 남부순환로36길 30, 1층 B01호 상가(신월동, 행운연립)
- 전화: 0507-1317-8369 / 팩스: 0504-037-8369 / 이메일: koreaecoclean@naver.com
