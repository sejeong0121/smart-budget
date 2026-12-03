# SmartBudget - 스마트 지출 분석 & 예산 관리 대시보드

Node.js + Express + SQLite(`sql.js`) 기반의 풀스택 가계부 웹 애플리케이션입니다.
네이티브 컴파일이 필요 없는 순수 JS 패키지들로 구성되어 macOS와 AWS EC2(Linux) 어디서든 `npm install` 한 번으로 바로 실행됩니다.

## 주요 기능
- **회원가입 / 로그인 / 로그아웃** (JWT + HttpOnly 쿠키, 비밀번호 bcrypt 암호화)
- **데모 계정 원클릭 체험** (`sejeong@budget.kr` / `1234`, 전세정) - 최근 3개월 샘플 데이터 자동 생성
- **수입/지출 내역 CRUD** (등록, 수정, 삭제, 월별/유형별/카테고리별/검색어 필터링)
- **실시간 통계 카드 & Chart.js 시각화** (카테고리별 지출 도넛 차트, 월별 수입/지출 추이 막대 그래프)
- **월 예산 설정 및 초과 경고 바** (기본 100만원, 70% 미만 안전 / 70~99% 주의 / 100% 이상 초과 경고)
- **CSV 내보내기** (Excel 한글 깨짐 방지 UTF-8 BOM 적용)

## 로컬 실행 방법 (macOS / Windows)
```bash
npm install
npm start
```
브라우저에서 `http://localhost:3000` 접속
