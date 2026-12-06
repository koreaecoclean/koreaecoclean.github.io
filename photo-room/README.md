# 코리아 에코크린 — 사진방

현장에서 **업체명 + 시작 / 종료 + 사진**을 남기고, 그 자리에서 **카카오톡으로 한 번에 공유**하는 모바일 웹앱(PWA)입니다.
주소: <https://koreaecoclean.github.io/photo-room/>

## 무엇을 하는 앱인가

| 화면 | 하는 일 |
| --- | --- |
| **사진방** | 오늘 올라온 시작·종료 기록과 사진을 시간순으로 봅니다. 맨 위에 **오전 8시 기준 익일 일정 미등록 담당자**가 뜨고, 각 사람 옆 버튼으로 재촉 문구를 카톡에 바로 보낼 수 있습니다. |
| **시작** | 담당자 + 업체명 → `[시작]` → **"업체명 시작"** 기록 + **카톡 1탭 공유** |
| **종료** | 담당자 + 업체명 + 사진(1장 이상) → `[종료]` → **"업체명 종료"** + 사진이 피드에 기록 + **카톡에 사진·문구 함께 공유** |
| **익일 일정** | 내일 방문할 업체·시간을 담당자별로 등록합니다. |

### 오타 감지

업체명이 등록된 업체와 정확히 같지 않으면 한글 자모·초성·부분 일치로 가장 가까운 업체 1~3곳을 찾아
**"OO은(는) 등록된 업체가 아닙니다. 혹시 △△ 맞나요?"** 창을 띄웁니다.
`[네, 이 업체로 선택]`을 누르면 정확한 이름으로 바뀌고, `[아니요, 신규/직접 입력]`도 됩니다.

### 오전 8시 기준 익일 일정

- 오전 8시가 지나면 그 시점에 **익일 일정이 비어 있는 담당자**를 확정해 상단에 ⚠️로 표시합니다(오전 8시 전에는 파란 안내).
- 각 담당자 옆 `[내용 체크(카톡 재촉) 보내기]` → **"OOO님, 오전 8시 기준 익일 일정이 아직 미등록입니다. 확인 부탁드립니다."** 를 카톡으로 보냅니다.

### 카톡 공유 방식

- 휴대폰: `navigator.share` → 카카오톡 선택창이 바로 뜹니다(사진은 `files`로 함께 전달).
- PC 등 미지원: 문구를 클립보드에 복사하고 안내를 띄웁니다. 종료 기록은 `[사진 저장]`으로 사진을 내려받아 붙여넣습니다.

## 들어가기 (사진방 코드)

처음 한 번만 **사진방 코드**를 넣으면 그 폰에서는 계속 열립니다. 코드는 대표가 정해 관리하며, 이 저장소에는 적지 않습니다.
코드를 바꾸려면 Supabase SQL Editor에서:

```sql
update public.photo_room_settings set value = '새 코드' where key = 'access_code';
```

## 데이터는 어디에 저장되나

- **기존 앱 데이터(`public.ecoclean_items`, 45행)와 완전히 분리된 전용 테이블**을 씁니다. 기존 테이블·행·정책은 건드리지 않습니다.
  - `public.photo_room_items` — 기록 1건 = 1행, 익일 일정 1건 = 1행
  - `public.photo_room_sessions` — 기기 1대 = 토큰 1개(365일)
  - `public.photo_room_settings` — 사진방 코드
  - 함수: `kec_photo_room_enter` · `kec_photo_room_read` · `kec_photo_room_put` · `kec_photo_room_delete`
  - 테이블은 RLS로 직접 접근이 막혀 있고, 위 함수(코드/토큰 확인)로만 읽고 씁니다.
  - 스키마: [`sql/photo-room-schema.sql`](sql/photo-room-schema.sql)
- **사진**은 기존 `ecoclean-files` 버킷의 `photo-room/photos/` 아래에 올라갑니다(긴 변 1600px JPEG로 압축).
- 인터넷이 없거나 서버가 잠시 안 되면 **기기에 먼저 저장**하고, 연결되면 다시 올립니다(상단 상태 칩).

## 업체·담당자 목록 갱신

`data/catalog.json`은 라이브 DB의 실제 업체(sites)·관리 인원(accounts)에서 만들어집니다.
앱에서 업체나 팀장을 추가·제거한 뒤에는 작업 환경에서 아래를 실행하고 커밋하면 됩니다.

```
python3 photo-room-tools/refresh-catalog.py
```

## 파일

```
photo-room/
  index.html            화면
  css/app.css           스타일
  js/app.js             화면 동작
  js/store.js           기기 저장 + 사진방 서버 동기화
  js/korean.js          한글 오타 감지 (자모·초성·레벤슈타인)
  js/photos.js          사진 압축
  js/share.js           카톡 1탭 공유 · 복사
  js/config.js          Supabase 주소·키, RPC 이름
  data/catalog.json     업체·담당자 목록
  sql/photo-room-schema.sql  서버 스키마(대시보드 SQL Editor용)
  manifest.json, sw.js  PWA 설치·오프라인 화면 캐시
```
