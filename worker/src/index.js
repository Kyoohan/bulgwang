/* 불광천 증산교 수위 중계 Worker
   서울 열린데이터광장 "서울시 하천 수위 현황"(ListRiverStageService)에서
   불광천 증산교 행을 찾아 아래 형식으로 돌려줍니다.
   {"level": 6.82, "time": "2026-11-28T17:55:31+09:00", "control": 9.2}

   실제 응답(2026-11-28 확인) 필드:
     RVR_NM            하천명 (뒤에 공백이 붙어 옴 → trim 필요)
     WATG_NM           수위계명
     DTRSM_DATA_CLCT_TM 관측(수집) 시각, "YYYY-MM-DD HH:mm:ss", 한국 시간
     RLTM_RVR_WATL_CNT 실시간 하천 수위 (해발 m)
     CNTRL_WATL        통제수위 (해발 m, 없는 곳은 0.0)
*/
const API_HOST = 'http://openapi.seoul.go.kr:8088';
const SERVICE = 'ListRiverStageService';
const RIVER = '불광천';
const GAUGE = '증산교';
const ROWS = 100; // 현재 전체 22행. 여유 있게 요청

// 1차: 같은 isolate 안의 메모리 캐시. 2차: KV(LEVEL_CACHE). workers.dev 주소에서는 Cache API가 동작하지 않아 이 방식을 씁니다.
let memo = { body: null, until: 0 };
const KV_KEY = 'bulgwang/jeungsan';

function json(obj, status, headers) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  });
}

function toIsoKst(s) {
  // "2026-11-28 17:55:31" → "2026-11-28T17:55:31+09:00"
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(String(s || '').trim());
  if (!m) throw new Error(`관측 시각 형식을 알 수 없음: ${s}`);
  return `${m[1]}T${m[2]}+09:00`;
}

async function fetchLevel(apiKey) {
  const url = `${API_HOST}/${encodeURIComponent(apiKey)}/json/${SERVICE}/1/${ROWS}/`;
  const r = await fetch(url, { headers: { accept: 'application/json' } });
  if (!r.ok) throw new Error(`서울시 API HTTP ${r.status}`);
  const data = await r.json();
  const svc = data[SERVICE];
  if (!svc) {
    const code = data?.RESULT?.CODE, msg = data?.RESULT?.MESSAGE;
    throw new Error(`서울시 API 오류 ${code || ''} ${msg || ''}`.trim());
  }
  if (svc.RESULT?.CODE !== 'INFO-000') {
    throw new Error(`서울시 API 오류 ${svc.RESULT?.CODE} ${svc.RESULT?.MESSAGE || ''}`.trim());
  }
  const row = (svc.row || []).find(
    (x) => String(x.RVR_NM || '').trim() === RIVER && String(x.WATG_NM || '').trim() === GAUGE,
  );
  if (!row) throw new Error(`${RIVER} ${GAUGE} 행을 찾지 못함 (${(svc.row || []).length}행 확인)`);
  const level = Number(row.RLTM_RVR_WATL_CNT);
  if (!Number.isFinite(level)) throw new Error(`수위 값이 숫자가 아님: ${row.RLTM_RVR_WATL_CNT}`);
  const c = Number(row.CNTRL_WATL);
  const control = Number.isFinite(c) && c > 0 ? c : null; // 0.0은 "통제수위 없음"으로 봄
  return { level, time: toIsoKst(row.DTRSM_DATA_CLCT_TM), control };
}

export default {
  async fetch(request, env) {
    const allowed = env.ALLOWED_ORIGIN || 'https://kyoohan.github.io';
    const cors = {
      'access-control-allow-origin': allowed,
      'access-control-allow-methods': 'GET, OPTIONS',
      'access-control-max-age': '86400',
      vary: 'Origin',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'GET') return json({ error: 'GET만 지원' }, 405, cors);
    if (!env.SEOUL_API_KEY) return json({ error: 'SEOUL_API_KEY 비밀값이 설정되지 않음' }, 500, cors);

    const ttl = Math.max(0, Number(env.CACHE_SECONDS) || 300);
    const now = Date.now();
    const hit = (body, until, where) =>
      json(body, 200, {
        ...cors,
        'cache-control': `public, max-age=${Math.max(1, Math.ceil((until - now) / 1000))}`,
        'x-cache': where,
      });

    if (memo.body && memo.until > now) return hit(memo.body, memo.until, 'HIT-memory');

    if (env.LEVEL_CACHE) {
      try {
        const c = await env.LEVEL_CACHE.get(KV_KEY, 'json');
        if (c && c.body && c.until > now) {
          memo = c;
          return hit(c.body, c.until, 'HIT-kv');
        }
      } catch (e) { /* KV 읽기 실패는 무시하고 새로 받아옴 */ }
    }

    try {
      const body = await fetchLevel(env.SEOUL_API_KEY);
      memo = { body, until: now + ttl * 1000 };
      if (env.LEVEL_CACHE && ttl > 0) {
        await env.LEVEL_CACHE.put(KV_KEY, JSON.stringify(memo), { expirationTtl: Math.max(60, ttl) });
      }
      return hit(body, memo.until, 'MISS');
    } catch (e) {
      return json({ error: String((e && e.message) || e) }, 502, { ...cors, 'cache-control': 'no-store' });
    }
  },
};
