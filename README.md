# 불광천 지금

불광천 증산교~신사교 구간의 둑이 몇 년 홍수부터 넘치는지 보여 주는 정적 웹사이트입니다.
고등학교 지역연계 프로젝트. HEC-RAS 시뮬레이션 결과와 수치지도를 사용합니다.

- `index.html` — 사이트 본체 (GitHub Pages로 배포)
- `worker/` — 서울 열린데이터광장 하천 수위 API를 중계하는 Cloudflare Worker

## Worker 배포

```bash
cd worker
npx wrangler secret put SEOUL_API_KEY   # 서울 열린데이터광장 인증키 (git에 넣지 않음)
npx wrangler deploy
```
