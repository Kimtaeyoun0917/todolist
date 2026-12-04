# Kids To-Do — 가족 공동 할 일 관리 및 습관 형성 PWA

초등학생 자녀 2명과 부모 2명이 각자의 휴대폰에서 실시간으로 할 일을 공유하고, 별 포인트와 보상으로 자기관리 습관을 형성하는 완성형 PWA입니다.

---

## 1. 프로젝트 폴더 구조

```text
kids-todo/
├── .gitignore
├── .github/workflows/deploy-pages.yml   # GitHub Pages 자동 배포 + Firebase Secret 주입
├── index.html                           # 메인 앱 셸 (부모/자녀/인증/모달)
├── manifest.json                        # PWA 매니페스트
├── service-worker.js                    # 정적 앱 셸 오프라인 캐시 (인증 토큰 제외)
├── firebase.json                        # Firebase CLI 설정
├── firestore.rules                      # Firestore 보안 규칙
├── firestore.indexes.json               # Firestore 복합 인덱스
├── assets/
│   ├── icons/ (icon-192.png, icon-512.png, icon.svg)
│   └── images/ (reward-default.svg)
├── css/
│   ├── common.css                       # 공통 스타일 (라이트모드 고정)
│   ├── parent.css                       # 부모 대시보드
│   ├── child.css                        # 자녀 실행형 화면
│   └── responsive.css                   # 모바일/태블릿/PC 반응형
├── js/
│   ├── app.js                           # 진입점 및 전체 이벤트 제어
│   ├── router.js                        # 인증/역할/탭/날짜 상태 관리
│   ├── firebase.js                      # Firebase SDK v13.4.0 어댑터 및 임시 모드 DB
│   ├── firebase-config.example.js       # Firebase 설정 템플릿
│   ├── auth.js                          # Google 로그인 및 자동 로그인
│   ├── family.js                        # 가족 생성, 초대 코드, 승인, 권한 해제
│   ├── tasks.js                         # 할 일 CRUD, 정렬, 완료/취소, 포인트 수동 관리
│   ├── recurrence.js                    # Asia/Seoul 반복 일정 판정 및 중복 방지 생성
│   ├── rewards.js                       # 보상 가게 CRUD, 신청, 승인/거절/지급/환불
│   ├── statistics.js                    # 일/주/월간 통계 및 연속 달성일
│   ├── realtime.js                      # Firestore onSnapshot 실시간 동기화
│   └── ui.js                            # 부모/자녀/인증 화면 렌더링
└── functions/                           # Firebase Cloud Functions (Node.js 20)
    ├── package.json
    ├── index.js
    ├── auth.js                          # 가족 생성, 초대, 승인, 권한 해제
    ├── tasks.js                         # 00:05 자동 생성 스케줄러, 완료/취소 트랜잭션
    ├── points.js                        # 부모 수동 포인트 지급/회수 트랜잭션
    └── rewards.js                       # 보상 신청, 승인(차감), 거절, 환불 트랜잭션
```

---

## 2. 즉시 체험하기 (임시 모드)

별도 Firebase 설정 없이 바로 GitHub Pages에 올리거나 로컬 서버(`python -m http.server 8000`)로 열면 **로컬 임시 모드(LocalStorage)**로 전체 17단계 화면과 기능(엄마·아빠·첫째·둘째 전환, 할 일 추가/수정/완료/취소, 포인트 원장, 보상 신청/승인, 통계, 초대 체험)을 즉시 테스트할 수 있습니다.

---

## 3. Firebase 설정 및 배포 방법 (실제 가족 4명 동기화)

### 사전 확인: 요금제 안내
- **Cloud Functions 배포**는 Firebase **Blaze(종량제)** 요금제 전환이 필요합니다.
- 월간 무료 할당량(함수 호출 200만 회 등)이 크므로 가족 4명 실사용 시 과금 가능성은 매우 낮지만, Google Cloud 콘솔에서 월 예산 알림(예: 1,000원)을 설정하는 것을 권장합니다.

### 단계별 설정
1. [Firebase Console](https://console.firebase.google.com/)에서 프로젝트 생성 → **웹 앱(`</>`)** 등록 → `firebaseConfig` 복사.
2. **Authentication → Sign-in method**에서 **Google** 로그인 활성화.
3. **Authentication → Settings → 승인된 도메인**에 `localhost`와 `<깃허브아이디>.github.io` 추가.
4. **Firestore Database** 생성 (위치: `asia-northeast3 (Seoul)`, 프로덕션 모드).
5. PC 터미널에서 Firebase CLI로 보안 규칙, 인덱스, Cloud Functions 배포:
   ```bash
   npm install -g firebase-tools
   firebase login
   firebase init   # 기존 프로젝트 선택 (파일 덮어쓰기 선택 시 모두 N 입력)
   cd functions && npm install && cd ..
   firebase deploy --only firestore:rules,firestore:indexes,functions
   ```

---

## 4. GitHub 저장소 업로드 및 GitHub Pages 배포 방법

### 업로드 절차
1. GitHub에서 새 저장소(예: `kids-todo`)를 생성합니다.
2. 압축 해제한 `kids-todo` 폴더 내부 파일 전체를 업로드합니다.
   - **Git 명령어 사용 시:**
     ```bash
     git init
     git add .
     git commit -m "Initial commit: Kids To-Do PWA"
     git branch -M main
     git remote add origin https://github.com/<아이디>/kids-todo.git
     git push -u origin main
     ```
   - **웹 업로드 사용 시:** 저장소에서 `Add file → Upload files`로 폴더 안 파일들을 드래그 앤 드롭 (단, `.github/workflows/deploy-pages.yml`은 숨김 폴더이므로 Git 명령어나 웹에서 직접 파일 생성 권장).
3. **비밀 설정값 안전 주입 (코드에 Firebase 키를 직접 올리지 않는 방식):**
   - GitHub 저장소 → **Settings → Secrets and variables → Actions → New repository secret**
   - Name: `FIREBASE_CONFIG_JSON`
   - Secret 값 예시:
     ```json
     {
       "USE_MOCK": false,
       "FUNCTIONS_REGION": "asia-northeast3",
       "firebaseConfig": {
         "apiKey": "여기에_입력",
         "authDomain": "프로젝트ID.firebaseapp.com",
         "projectId": "프로젝트ID",
         "storageBucket": "프로젝트ID.firebasestorage.app",
         "messagingSenderId": "여기에_입력",
         "appId": "여기에_입력"
       }
     }
     ```
4. **GitHub Pages 활성화:**
   - GitHub 저장소 → **Settings → Pages → Build and deployment → Source**를 **`GitHub Actions`**로 선택합니다.
   - 이후 `main` 브랜치에 push하거나 Actions 탭에서 워크플로를 실행하면 `https://<아이디>.github.io/kids-todo/`에 자동 배포됩니다.

---

## 5. 휴대폰 PWA 설치 안내

- **안드로이드 (Chrome / 삼성 인터넷):** 배포된 URL 접속 → 상단 **설치** 배너 또는 브라우저 메뉴(⋮) → **홈 화면에 추가 / 앱 설치** 선택.
- **아이폰 / 아이패드 (Safari):** Safari에서 접속 → 하단 공유 버튼 → **홈 화면에 추가** 선택.

---

## 6. 제한사항 및 사전 검증 필수 항목

1. **만 14세 미만 Family Link 감독 계정:** Google OAuth 정책에 따라 테스트/미검증 앱에서 감독 계정 로그인이 차단될 수 있습니다. 4명 기기에서 Google 로그인 통과 여부를 먼저 확인해야 합니다. 차단 시 연령 정책을 우회하지 말고, Google Cloud Console OAuth 동의 화면 상태 확인 또는 부모 승인 기반 기기 연결 방식으로 대체 설계해야 합니다.
2. **오프라인 상태의 서버 트랜잭션 제한:** Firestore 캐시 덕분에 오프라인에서도 기존 할 일·기록 조회는 가능하지만, Cloud Functions(`httpsCallable`) 기반 완료/취소 및 보상 신청은 네트워크 연결이 복구된 상태에서 서버 검증을 통과해야 최종 반영됩니다.
3. **자녀 계정 브라우저 주의:** 카카오톡·네이버 등 앱 내 브라우저(WebView)는 Google OAuth 정책상 로그인을 차단하므로 반드시 Chrome 또는 Safari(또는 설치된 PWA)에서 로그인해야 합니다.
