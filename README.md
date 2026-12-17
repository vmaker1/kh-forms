# kh-forms — 경향신문 설문·신청 페이지

화면은 GitHub Pages, 데이터는 구글시트(Apps Script)로 받는 구조입니다.

```
kh-forms/
├─ finance-class/index.html   찾아가는 금융교실 신청
├─ groupware/index.html       문화사업국 그룹웨어 (Apps Script 웹앱을 배너 없이 띄우는 껍데기)
├─ nongmin-subscription/index.html  농민신문 1년 무료 구독 신청·선착순 (권유자 1명 + 구독자 여러 명)
├─ (다음 설문)/index.html
├─ apps-script/Code.gs        구글시트 접수 창구 (GitHub에는 참고용)
└─ apps-script/nongmin-subscription.gs  농민신문 구독 신청 전용 (별도 시트에 붙여 사용)
```

## 1. 구글시트 연결 (처음 한 번)

1. 새 구글시트 만들기 (예: `경향 설문 접수`)
2. 확장 프로그램 → Apps Script → `Code.gs` 내용 전체 붙여넣기 → 저장
3. 함수 목록에서 `testSetup` 실행 → 권한 승인 (시트에 `finance-class` 탭이 생기면 성공)
4. 배포 → 새 배포 → 유형: 웹 앱 / 실행: 나 / 액세스: **모든 사용자** → 배포
5. 나온 `https://script.google.com/macros/s/…/exec` 주소 복사

## 2. 페이지 연결

`finance-class/index.html` 아래쪽 `CONFIG.SCRIPT_URL`에 위 주소를 붙여넣기.
마감일(`DEADLINE`), 신청 가능 기간(`LEAD_DAYS`), 시간 선택지(`TIMES`)도 여기서 바꿉니다.

## 3. GitHub Pages

저장소 Settings → Pages → Branch: `main` / `(root)` → 저장
→ `https://vmaker1.github.io/kh-forms/finance-class/`

## 새 설문 추가할 때

1. `Code.gs`의 `FORMS`에 설문 한 줄 추가 → **배포 관리 → 기존 배포 수정 → 새 버전**으로 재배포 (주소 그대로 유지)
2. 새 폴더에 페이지 만들고 `FORM_ID`를 같은 이름으로

## 주의

- Apps Script 코드를 고친 뒤에는 꼭 "새 버전"으로 재배포해야 반영됩니다. "새 배포"를 누르면 주소가 바뀝니다.
- 시트의 초록색 열(진행상태·확정일자·배정강사·신복위전달·담당메모)은 담당자가 직접 관리하는 칸입니다.

## 농민신문 1년 무료 구독 신청 (선착순)

공통 `Code.gs`와 따로, 전용 구글시트에 `apps-script/nongmin-subscription.gs`를 붙여 씁니다.

1. 시트 메뉴 **농민신문 신청 → 시트 초기 설정** 실행 (신청목록·권유자별집계·농민신문전달용 탭 생성)
2. 웹 앱으로 배포 후 주소를 `nongmin-subscription/index.html`의 `API_URL`에 붙여넣기
3. 마감: 2026-12-27 18:00 / 구독 기간 1년, 2027년 1월 중 시작 (페이지와 스크립트 양쪽의 `DEADLINE`)
4. 정원: 최종 400명, 380명에서 1차 자동 마감 → 시트 메뉴 **농민신문 신청 → 추가 접수 열기**로 400명까지 접수 (재배포 불필요)
