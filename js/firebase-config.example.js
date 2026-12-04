/**
 * Firebase 실제 연결 설정 템플릿
 * ------------------------------------------------------------
 * 로컬 테스트:
 *   1. 이 파일을 복사하여 'js/firebase-config.js'로 저장합니다.
 *   2. USE_MOCK을 false로 변경하고 Firebase Console 웹 앱 설정값을 입력합니다.
 * GitHub Pages 배포:
 *   - 저장소 Settings > Secrets and variables > Actions에
 *     'FIREBASE_CONFIG_JSON' 시크릿으로 아래 객체(JSON 형식)를 등록하면
 *     소스 코드에 키를 커밋하지 않고 자동 배포됩니다.
 */
export const USER_FIREBASE_SETTINGS = {
  USE_MOCK: true,
  FUNCTIONS_REGION: 'asia-northeast3',
  firebaseConfig: {
    apiKey: '',
    authDomain: '',
    projectId: '',
    storageBucket: '',
    messagingSenderId: '',
    appId: ''
  }
};
