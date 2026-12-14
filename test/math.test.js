/**
 * Money Clock — 검증 스크립트 (개발용, 배포에는 영향 없음)
 *
 * 실행:  node test/math.test.js
 *
 * 1) index.html 안의 인라인 <script> 2개(math·ui)를 추출해 문법 검사(vm.Script 컴파일)
 * 2) data-role="math" 의 순수 계산 함수를 node에서 그대로 로드해 단위 테스트
 * 3) 고정비·새는 돈 한 목록(11개 항목)과 unified 합계 계산 검사
 * 4) data-role="ui" 가 쓰는 MoneyMath.* 심볼과 DOM id 를 교차 검사
 * 5) assets/ 의 제품 이미지 13장(경로·존재·크기·PNG) 검사
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const HTML_PATH = path.join(__dirname, '..', 'index.html');
const ASSET_DIR = path.join(__dirname, '..', 'assets');
const html = fs.readFileSync(HTML_PATH, 'utf8');

/* ---------------- 추출 ---------------- */
function extract(role) {
  const re = new RegExp('<script[^>]*data-role="' + role + '"[^>]*>([\\s\\S]*?)<\\/script>');
  const m = html.match(re);
  if (!m) throw new Error('inline script not found: data-role="' + role + '"');
  return m[1];
}
const mathCode = extract('math');
const uiCode = extract('ui');

let pass = 0;
let fail = 0;
const lines = [];
function test(name, fn) {
  try {
    fn();
    pass++;
    lines.push('  ✓ ' + name);
  } catch (e) {
    fail++;
    lines.push('  ✗ ' + name + '\n      → ' + e.message);
  }
}
function near(actual, expected, tol, msg) {
  assert.ok(Math.abs(actual - expected) <= tol,
    (msg || '') + ' got ' + actual + ', want ' + expected + ' ± ' + tol);
}

/* ---------------- 1. 문법 검사 ---------------- */
lines.push('\n[1] 인라인 JS 문법 검사 (vm.Script 컴파일)');
test('math 스크립트 문법', () => {
  new vm.Script(mathCode, { filename: 'index.html#math' });
});
test('ui 스크립트 문법', () => {
  new vm.Script(uiCode, { filename: 'index.html#ui' });
});
test('HTML에 <script> 태그 짝이 맞음', () => {
  const open = (html.match(/<script\b/g) || []).length;
  const close = (html.match(/<\/script>/g) || []).length;
  assert.strictEqual(open, close, 'open=' + open + ' close=' + close);
});
test('인라인 스크립트 2개가 모두 존재 (math · ui)', () => {
  ['math', 'ui'].forEach((r) => {
    assert.ok(html.indexOf('data-role="' + r + '"') !== -1, r + ' 누락');
  });
  assert.strictEqual(html.indexOf('data-role="art"'), -1, '제거된 art 스크립트가 남아 있음');
});

/* ---------------- 2. 모듈 로드 ---------------- */
function loadInline(code, name) {
  const sandbox = { module: { exports: {} }, console };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: name });
  return sandbox.module.exports;
}
const M = loadInline(mathCode, 'index.html#math');

lines.push('\n[2] 모듈 export 확인');
test('핵심 함수가 모두 export 됨', () => {
  ['takeHome', 'grossFromNetAnnual', 'toGrossAnnual', 'topPercent', 'earningsRates',
    'futureValue', 'spendModel', 'leakModel', 'netRates', 'workedSecondsToday', 'buildModel',
    'progressiveTax', 'earnedIncomeDeduction', 'percentileOf', 'itemAmount',
    'monthlyTotal', 'findItem', 'assetFor', 'monthlyForFuture', 'nextMilestone',
    'buildCuts', 'defaultCuts', 'cutsModel', 'cutAmount', 'ruleFor'].forEach((k) => {
    assert.strictEqual(typeof M[k], 'function', k + ' 누락');
  });
});
test('상수 값', () => {
  assert.strictEqual(M.CONST.SECONDS_WORK_YEAR, 2080 * 3600);
  assert.strictEqual(M.CONST.SECONDS_WORK_YEAR, 7488000);
  assert.strictEqual(M.CONST.CHICKEN_PRICE, 22000);
  assert.strictEqual(M.CONST.SP_MONTHS, 120);
  assert.strictEqual(M.CONST.SP_RATE, 0.09);
  assert.strictEqual(M.CONST.WORK_HOURS_YEAR, 2080);
});

/* ---------------- 3. 세금 / 실수령액 ---------------- */
lines.push('\n[3] 4대보험·근로소득세 간이 추정 (takeHome)');
const CASES = [
  { man: 3000, netMin: 2600, netMax: 2700 },
  { man: 3500, netMin: 2960, netMax: 3090 },
  { man: 5000, netMin: 4140, netMax: 4330 },
  { man: 7000, netMin: 5560, netMax: 5760 },
  { man: 10000, netMin: 7600, netMax: 7850 }
];
CASES.forEach((c) => {
  test('세전 ' + c.man + '만원 → 세후 연 ' + c.netMin + '~' + c.netMax + '만원', () => {
    const r = M.takeHome(c.man);
    const netMan = r.net / 10000;
    assert.ok(netMan >= c.netMin && netMan <= c.netMax,
      'net=' + netMan.toFixed(1) + '만원 (허용 ' + c.netMin + '~' + c.netMax + ')');
    assert.ok(r.net < r.gross, 'net < gross');
    assert.ok(r.netMonthly > 0);
  });
});
test('공제 합계 = 세전 − 세후', () => {
  const r = M.takeHome(5000);
  near(r.gross - (r.insurance + r.totalTax), r.net, 1, 'gross-(보험+세금)=net');
});
test('실효 공제율 범위 (저소득 30% 미만, 2억 40% 미만)', () => {
  [2000, 3000, 5000, 8000, 12000].forEach((g) => {
    const r = M.takeHome(g);
    assert.ok(r.effectiveRate > 0.05 && r.effectiveRate < 0.30, g + '만원: ' + (r.effectiveRate * 100).toFixed(1) + '%');
  });
  const high = M.takeHome(20000);
  assert.ok(high.effectiveRate > 0.25 && high.effectiveRate < 0.40, '2억: ' + (high.effectiveRate * 100).toFixed(1) + '%');
});
test('연봉이 오르면 세후도 단조 증가', () => {
  let prev = -1;
  for (let g = 1500; g <= 30000; g += 100) {
    const net = M.takeHome(g).net;
    assert.ok(net > prev, g + '만원에서 감소');
    prev = net;
  }
});
test('국민연금 상한(월 637만원) 적용', () => {
  const r = M.takeHome(30000);
  near(r.pension, 6370000 * 0.045 * 12, 1, '국민연금 상한');
});
test('근로소득공제 구간 경계 연속성', () => {
  near(M.earnedIncomeDeduction(5000000), 3500000, 1, '500만 경계');
  near(M.earnedIncomeDeduction(45000000), 7500000 + 30000000 * 0.15, 1, '4,500만 경계');
  near(M.earnedIncomeDeduction(100000000), 12000000 + 55000000 * 0.05, 1, '1억 경계');
});
test('기본세율 누진공제 검증 (과세표준 3,400만원)', () => {
  near(M.progressiveTax(34000000), 34000000 * 0.15 - 1260000, 1, '15% 구간');
  near(M.progressiveTax(0), 0, 0, '0원');
});
test('세후 연봉 → 세전 연봉 역산 정확도(±5,000원)', () => {
  [24000000, 30000000, 42000000, 50000000, 60000000, 90000000].forEach((netTarget) => {
    const gross = M.grossFromNetAnnual(netTarget);
    near(M.takeHome(gross / 10000).net, netTarget, 5000, netTarget + '원 역산');
  });
});

/* ---------------- 4. 입력 모드 ---------------- */
lines.push('\n[4] 급여 입력 모드 변환 (연봉 · 월급 세전 · 월급 실수령)');
test('연봉 모드: 값 그대로', () => {
  assert.strictEqual(M.toGrossAnnual('annual', 5000), 5000);
  assert.strictEqual(M.toGrossAnnual('annual', 10000), 10000);
});
test('월급(세전) 모드: ×12', () => {
  assert.strictEqual(M.toGrossAnnual('monthly', 250), 3000);
  assert.strictEqual(M.toGrossAnnual('monthly', 350), 4200);
  assert.strictEqual(M.toGrossAnnual('monthly', 450), 5400);
  assert.strictEqual(M.toGrossAnnual('monthly', 600), 7200);
});
test('월급(세전) 350만원 == 연봉 4,200만원 (완전 동일 결과)', () => {
  const a = M.buildModel({ mode: 'monthly', salary: 350, ageGroup: '30대', leakMonthly: 0 });
  const b = M.buildModel({ mode: 'annual', salary: 4200, ageGroup: '30대', leakMonthly: 0 });
  assert.strictEqual(a.grossMan, b.grossMan);
  near(a.takeHome.net, b.takeHome.net, 1, '세후 동일');
  near(a.rates.perSecond, b.rates.perSecond, 0.0001, '초당 동일');
});
test('월급(실수령) 모드: 세후 월 350만원 → 세전 연봉 역산', () => {
  const grossMan = M.toGrossAnnual('netMonthly', 350);
  const th = M.takeHome(grossMan);
  near(th.netMonthly, 3500000, 5000, '세후 월급 350만원 재현');
  assert.ok(grossMan > 4200, '세전 연봉은 4,200만원보다 커야 함 (실제 ' + grossMan.toFixed(0) + '만원)');
});
test('월급(실수령) 프리셋 250/300/350/400/500 모두 재현', () => {
  [250, 300, 350, 400, 500].forEach((netMan) => {
    const grossMan = M.toGrossAnnual('netMonthly', netMan);
    near(M.takeHome(grossMan).netMonthly, netMan * 10000, 5000, netMan + '만원');
  });
});
test('세 입력 모드가 같은 실수령액으로 수렴', () => {
  const th = M.takeHome(5000);
  const netMonthlyMan = th.netMonthly / 10000;
  near(M.toGrossAnnual('netMonthly', netMonthlyMan), 5000, 1, '왕복 변환');
});

/* ---------------- 5. 소득 순위 ---------------- */
lines.push('\n[5] 연령대별 소득 순위 (topPercent)');
test('연봉이 오르면 상위 %는 내려간다', () => {
  M.AGE_GROUPS.forEach((g) => {
    let prev = 101;
    for (let s = 500; s <= 30000; s += 100) {
      const top = M.topPercent(s, g).top;
      assert.ok(top <= prev + 1e-9, g + ' ' + s + '만원: ' + top + ' > ' + prev);
      prev = top;
    }
  });
});
test('순위는 0.1~100% 범위', () => {
  M.AGE_GROUPS.forEach((g) => {
    [0, 100, 1500, 3100, 5000, 10000, 50000].forEach((s) => {
      const t = M.topPercent(s, g).top;
      assert.ok(t >= 0.1 && t <= 100, g + ' ' + s + '만원 → ' + t);
    });
  });
});
test('중위값(50분위) 급여 → 상위 50% 근처', () => {
  M.AGE_GROUPS.forEach((g) => {
    const median = M.AGE_TABLE[g][2][1];
    near(M.topPercent(median, g).top, 50, 0.5, g + ' 중위 ' + median + '만원');
  });
});
test('같은 연봉이라도 20대가 40대보다 순위가 높다', () => {
  const young = M.topPercent(5000, '20대').top;
  const mid = M.topPercent(5000, '40대').top;
  assert.ok(young < mid, '20대 ' + young.toFixed(1) + '% vs 40대 ' + mid.toFixed(1) + '%');
});
test('5,000만원: 30대 상위 30~45% 사이', () => {
  const t = M.topPercent(5000, '30대').top;
  assert.ok(t > 30 && t < 45, 'top=' + t.toFixed(1));
});
test('알 수 없는 연령대는 30대로 폴백', () => {
  near(M.topPercent(5000, '60대').top, M.topPercent(5000, '30대').top, 0.001, '폴백');
});
test('만 나이 보정: 같은 연령대에서 어릴수록 순위가 높다', () => {
  const y = M.topPercent(4000, '20대', 22).top;
  const o = M.topPercent(4000, '20대', 28).top;
  assert.ok(y < o, '22세 ' + y.toFixed(1) + '% vs 28세 ' + o.toFixed(1) + '%');
  const y2 = M.topPercent(5000, '30대', 30).top;
  const o2 = M.topPercent(5000, '30대', 38).top;
  assert.ok(y2 < o2, '30세 ' + y2.toFixed(1) + '% vs 38세 ' + o2.toFixed(1) + '%');
});
test('나이 미입력 시 연령대 표 그대로', () => {
  near(M.topPercent(5000, '30대').top, M.topPercent(5000, '30대', null).top, 1e-9, 'null');
  near(M.topPercent(5000, '30대').top, M.topPercent(5000, '30대', '').top, 1e-9, '빈 문자열');
});

/* ---------------- 6. 초급 시계 ---------------- */
lines.push('\n[6] 초급 시계 (earningsRates)');
test('초당 × 60 = 분당, × 3,600 = 시당', () => {
  const r = M.earningsRates(42000000);
  near(r.perMinute, r.perSecond * 60, 1e-9, '분');
  near(r.perHour, r.perSecond * 3600, 1e-9, '시');
  near(r.perDay, r.perHour * 8, 1e-9, '일');
});
test('세후 4,200만원 → 시급 20,192원', () => {
  const r = M.earningsRates(42000000);
  near(r.perHour, 42000000 / 2080, 1e-6, '시급');
  near(r.perHour, 20192.3077, 0.01, '시급 절대값');
  near(r.perSecond, 5.60897, 0.001, '초당');
});

/* ---------------- 7. 새는 돈 · 기회비용 ---------------- */
lines.push('\n[7] 새는 돈 · 10년 S&P500 기회비용 (leakModel / futureValue)');
test('월 10만원 → 연 120만원, 초당 0.038원', () => {
  const l = M.leakModel(100000);
  assert.strictEqual(l.annual, 1200000);
  near(l.perSecond, 100000 / 2629746, 1e-12, '초당');
  near(l.chicken, 1200000 / 22000, 1e-9, '치킨');
});
test('10년 적립식 공식 값 검증 (월 10만원, 연 9%)', () => {
  const expect = 100000 * (Math.pow(1.0075, 120) - 1) / 0.0075;
  const l = M.leakModel(100000);
  near(l.sp500.futureValue, expect, 1, '공식');
  near(l.sp500.principal, 12000000, 0, '원금');
  assert.ok(l.sp500.futureValue > l.sp500.principal, '수익 > 0');
});
test('공식 = 120회 월별 시뮬레이션 (±1원)', () => {
  const P = 123456, r = 0.09 / 12;
  let sim = 0;
  for (let i = 0; i < 120; i++) sim = sim * (1 + r) + P;
  near(M.futureValue(P, 0.09, 120), sim, 1, '시뮬레이션');
});
test('적립액이 0이면 미래가치 0, 음수도 0', () => {
  assert.strictEqual(M.futureValue(0, 0.09, 120), 0);
  assert.strictEqual(M.leakModel(0).sp500.futureValue, 0);
  assert.strictEqual(M.leakModel(-5000).monthly, 0);
});
test('금리 0%면 원금 그대로', () => {
  near(M.futureValue(100000, 0, 120), 12000000, 0, '0%');
});
test('10년 복리 배수는 1.6~1.8배 (연 9%)', () => {
  const l = M.leakModel(50000);
  const mult = l.sp500.futureValue / l.sp500.principal;
  assert.ok(mult > 1.6 && mult < 1.8, 'mult=' + mult.toFixed(3));
});
test('대표 시나리오: 월 12.19만원 새면 10년 후 약 2,200~2,600만원', () => {
  const l = M.leakModel(14900 + 17000 + 90000);
  const fvMan = l.sp500.futureValue / 10000;
  assert.ok(fvMan > 2300 && fvMan < 2600, 'fv=' + fvMan.toFixed(0) + '만원');
});

/* ---------------- 7-1. 커피 ---------------- */
lines.push('\n[7-1] 커피 한 잔 가격 × 월 잔 수 (coffeeMonthly)');
test('coffeeMonthly·COFFEE 상수가 export 됨', () => {
  assert.strictEqual(typeof M.coffeeMonthly, 'function');
  assert.strictEqual(M.COFFEE.CUPS_WEEKDAY, 20);
  assert.strictEqual(M.COFFEE.CUPS_DAILY, 30);
  assert.strictEqual(M.COFFEE.DEFAULT_CUP, 4500);
  assert.strictEqual(M.COFFEE.DEFAULT_CUPS, 20);
  assert.strictEqual(M.COFFEE.AI_DEFAULT, 29000);
});
test('기본값 4,500원 × 20잔 = 90,000원', () => {
  assert.strictEqual(M.coffeeMonthly(M.COFFEE.DEFAULT_CUP, M.COFFEE.DEFAULT_CUPS), 90000);
});
test('직접 입력 가격·잔 수 조합', () => {
  assert.strictEqual(M.coffeeMonthly(1000, 20), 20000);
  assert.strictEqual(M.coffeeMonthly(2000, 30), 60000);
  assert.strictEqual(M.coffeeMonthly(1700, 22), 37400);
  assert.strictEqual(M.coffeeMonthly(6000, 8), 48000);
});
test('소수·문자열·음수·NaN·undefined 안전', () => {
  assert.strictEqual(M.coffeeMonthly(2000.9, 20.7), 40000, '소수는 내림');
  assert.strictEqual(M.coffeeMonthly('2000', '20'), 40000, '문자열');
  assert.strictEqual(M.coffeeMonthly(-5000, 20), 0, '음수 가격');
  assert.strictEqual(M.coffeeMonthly(2000, -3), 0, '음수 잔 수');
  assert.strictEqual(M.coffeeMonthly(NaN, 20), 0, 'NaN');
  assert.strictEqual(M.coffeeMonthly(undefined, undefined), 0, 'undefined');
  assert.ok(isFinite(M.coffeeMonthly('abc', 'xyz')));
});
test('잔 수·가격 상한 적용 (62잔, 100,000원)', () => {
  assert.strictEqual(M.coffeeMonthly(2000, 500), 2000 * M.COFFEE.MAX_CUPS);
  assert.strictEqual(M.coffeeMonthly(999999, 20), M.COFFEE.MAX_CUP_PRICE * 20);
});

/* ---------------- 7-2. 적금 · 배당주 · 밈스톤 ---------------- */
lines.push('\n[7-2] 적금 · S&P500 · 배당주 비교와 성별 밈스톤');
test('적금 10년: 원금 + 단리 이자 − 이자소득세 15.4%', () => {
  const s = M.savingsModel(100000, 0.035, 120);
  assert.strictEqual(s.principal, 12000000);
  near(s.interest, 100000 * 0.035 / 12 * (120 * 119 / 2), 1, '단리 이자');
  near(s.tax, s.interest * 0.154, 1, '이자소득세');
  assert.ok(s.total > s.principal, '이자가 붙어야 함');
});
test('적금 금리 선택(3.0/3.5/4.0%)에 따라 원리금이 커진다', () => {
  assert.strictEqual(JSON.stringify(M.FIN.SAVINGS_RATES), JSON.stringify([0.03, 0.035, 0.04]));
  const a = M.savingsModel(100000, 0.03, 120).total;
  const b = M.savingsModel(100000, 0.035, 120).total;
  const c = M.savingsModel(100000, 0.04, 120).total;
  assert.ok(a < b && b < c, '금리↑ → 원리금↑');
});
test('배당·월배당 계산과 문구가 완전히 제거됐다', () => {
  assert.strictEqual(M.dividendModel, undefined, 'dividendModel');
  assert.strictEqual(M.FIN.DIV_RATE, undefined, 'FIN.DIV_RATE');
  const m = M.buildModel({ mode: 'annual', salary: 5000, spendMonthly: 121900 });
  assert.strictEqual(m.dividend, undefined, 'model.dividend');
  const c = M.cutsModel([], {}, 0, 0);
  assert.strictEqual(c.divSeed, undefined, 'cutsModel.divSeed');
  assert.strictEqual(c.divMonthly, undefined, 'cutsModel.divMonthly');
  const RE = /배당|dividend|配当|股息|توزيعات/i;
  M.CODES.forEach((code) => {
    const t = M.LOCALES[code].t;
    const blob = Object.keys(t).map((k) => t[k]).join(' | ');
    const hit = blob.match(/배당[^|]{0,16}|dividend[^|]{0,16}|配当[^|]{0,16}|股息[^|]{0,16}|توزيعات[^|]{0,16}/i);
    assert.strictEqual(RE.test(blob), false, code + ' 배당 문구: ' + (hit ? hit[0] : ''));
  });
});
test('적금 < S&P500 (10년, 같은 적립액)', () => {
  const sav = M.savingsModel(100000, 0.035, 120).total;
  const sp = M.futureValue(100000, 0.09, 120);
  assert.ok(sav < sp, '적금' + Math.round(sav) + ' S&P' + Math.round(sp));
});
test('남자 자동차 티어 경계값', () => {
  assert.strictEqual(M.milestoneFor(14999999, '남자').item, '중고 경차');
  assert.strictEqual(M.milestoneFor(15000000, '남자').item, '아반떼');
  assert.strictEqual(M.milestoneFor(25000000, '남자').item, '쏘나타 · 스포티지');
  assert.strictEqual(M.milestoneFor(40000000, '남자').item, '그랜저');
  assert.strictEqual(M.milestoneFor(60000000, '남자').item, '제네시스 G80 · BMW 5시리즈');
  assert.strictEqual(M.milestoneFor(90000000, '남자').item, '벤츠 E클래스 · 카이엔');
  assert.strictEqual(M.milestoneFor(150000000, '남자').item, '포르쉐 911');
  assert.strictEqual(M.milestoneFor(900000000, '남자').item, '포르쉐 911');
});
test('여자 명품백 티어 경계값', () => {
  assert.strictEqual(M.milestoneFor(2999999, '여자').item, '코치 · 미우미우 스몰백');
  assert.strictEqual(M.milestoneFor(3000000, '여자').item, '루이비통 네버풀 · 프라다');
  assert.strictEqual(M.milestoneFor(6000000, '여자').item, '디올 레이디백');
  assert.strictEqual(M.milestoneFor(10000000, '여자').item, '샤넬 클래식 미디엄');
  assert.strictEqual(M.milestoneFor(16000000, '여자').item, '에르메스 켈리 · 버킨 1개');
  assert.strictEqual(M.milestoneFor(30000000, '여자').item, '샤넬 · 에르메스 컬렉션');
});
test('0원·모르는 성별은 남자 티어로 폴백, NaN 안전', () => {
  assert.strictEqual(M.milestoneFor(0, '여자').item, '코치 · 미우미우 스몰백');
  assert.strictEqual(M.milestoneFor(20000000, '외계인').gender, '남자');
  assert.ok(isFinite(M.milestoneFor('abc').tier));
});

/* ---------------- 7-3. 고정비 · 새는 돈 한 목록 ---------------- */
lines.push('\n[7-3] 고정비 · 새는 돈 한 목록 (11개 항목 · 직접 수정)');
test('ITEMS 는 한 목록 11개 (A/B 분리 없음)', () => {
  assert.strictEqual(M.ITEMS.length, 11);
  const ids = M.ITEMS.map((i) => i.id);
  ['youtube', 'ott', 'coupang', 'ai', 'coffee', 'delivery', 'telecom', 'transport', 'insurance', 'rent', 'extra'].forEach((id) => {
    assert.ok(ids.indexOf(id) !== -1, '항목 누락: ' + id);
  });
  assert.strictEqual(new Set(ids).size, 11, '중복 id');
  assert.strictEqual(M.GROUPS, undefined, 'A/B 그룹이 남아 있음');
  assert.strictEqual(M.ITEMS.leak, undefined, 'leak 그룹이 남아 있음');
});
test('기본 금액이 요청값과 같다 (유튜브·OTT·쿠팡·AI·커피·배달·통신·교통·보험·월세)', () => {
  const map = {
    youtube: 14900, ott: 17000, coupang: 7890, ai: 29000, coffee: 90000,
    delivery: 150000, telecom: 50000, transport: 100000, insurance: 120000, rent: 550000, extra: 0
  };
  Object.keys(map).forEach((id) => {
    assert.strictEqual(M.findItem(id).monthly, map[id], id + ' 기본값');
  });
  assert.strictEqual(M.findItem('nope'), null, '없는 id');
});
test('모든 항목이 금액 직접 입력 대상 (동적·자유 항목 포함)', () => {
  M.ITEMS.forEach((it) => {
    assert.ok(typeof it.id === 'string' && it.id.length > 0, 'id');
    assert.ok(typeof it.label === 'string' && it.label.length > 0, it.id + ' label');
    assert.ok(it.monthly >= 0, it.id + ' 기본값');
    assert.ok(it.dynamic || it.free || it.monthly > 0, it.id + ' 기본 금액');
  });
  assert.strictEqual(M.findItem('coffee').dynamic, true, '커피는 한 잔 × 잔 수');
  assert.strictEqual(M.findItem('extra').free, true, '기타 지출은 직접 입력');
});
test('itemAmount: 소수·문자·음수·상한 정리', () => {
  assert.strictEqual(M.itemAmount(14900.9), 14900);
  assert.strictEqual(M.itemAmount('50000'), 50000);
  assert.strictEqual(M.itemAmount(-100), 0);
  assert.strictEqual(M.itemAmount(NaN), 0);
  assert.strictEqual(M.itemAmount(undefined), 0);
  assert.strictEqual(M.itemAmount(99999999), M.ITEM_MAX);
});
test('monthlyTotal: 켜진 항목만, 직접 수정한 금액 그대로 합산', () => {
  const on = { youtube: true, coffee: false, rent: true, extra: true };
  const amt = { youtube: 14900, rent: 600000, extra: 33000 };
  assert.strictEqual(M.monthlyTotal(on, amt), 14900 + 600000 + 33000);
  assert.strictEqual(M.monthlyTotal({}, amt), 0);
  assert.strictEqual(M.monthlyTotal(null, null), 0);
  assert.strictEqual(M.monthlyTotal({ youtube: true }, {}), 14900, '금액 없으면 기본값');
});
test('buildModel: 한 합계가 진짜 시급·10년 비교·밈스톤에 모두 쓰인다', () => {
  const m = M.buildModel({ mode: 'annual', salary: 5000, ageGroup: '30대', spendMonthly: 121900, gender: '남자' });
  assert.strictEqual(m.spend.monthly, 121900, '월 지출');
  assert.strictEqual(m.spend.annual, 121900 * 12, '연 지출');
  near(m.savings.monthly, 121900, 0, '적금 월액 = 합계');
  near(m.spend.sp500.futureValue, M.futureValue(121900, 0.09, 120), 1, 'S&P500 = 합계');
  near(m.pure.perHour, (m.takeHome.net - 121900 * 12) / 2080, 1e-9, '진짜 시급');
  assert.strictEqual(m.milestone.item, M.milestoneFor(m.spend.sp500.futureValue, '남자').item);
});
test('지출을 올리면 시급은 내려가고 10년 금액은 올라간다', () => {
  const a = M.buildModel({ mode: 'annual', salary: 5000, spendMonthly: 121900 });
  const b = M.buildModel({ mode: 'annual', salary: 5000, spendMonthly: 900000 });
  assert.ok(b.pure.perHour < a.pure.perHour, '시급 하락');
  assert.ok(b.spend.sp500.futureValue > a.spend.sp500.futureValue, '10년 금액 상승');
  assert.ok(b.milestone.tier >= a.milestone.tier, '등급은 내려가지 않는다');
});

/* ---------------- 8. 진짜 시급 ---------------- */
lines.push('\n[8] 진짜 시급 (netRates) — 한 줄');
test('진짜 시급 = (세후 − 지출×12)/2,080', () => {
  const n = M.netRates(42000000, 2400000);
  near(n.perHour, (42000000 - 2400000) / 2080, 1e-9, '시급');
  assert.strictEqual(n.disposableAnnual, 39600000);
  near(n.perMonth, 39600000 / 12, 1e-9, '월 가처분');
});
test('지출 0이면 세후 시급 그대로', () => {
  const n = M.netRates(42000000, 0);
  near(n.perHour, 42000000 / 2080, 1e-9);
  assert.strictEqual(n.spendShare, 0);
});
test('세후 월급 × 12 − 지출×12 = 가처분 연간 (화면 공식 검산)', () => {
  const th = M.takeHome(5000);
  const spend = 870000;
  const n = M.netRates(th.net, spend * 12);
  near(n.perMonth, th.netMonthly - spend, 1, '월 가처분');
  near(n.perHour * 2080 / 12, n.perMonth, 1e-6, '시급×시간/12 = 월');
});
test('지출이 세후보다 크면 음수 (0으로 깎지 않음)', () => {
  const n = M.netRates(1000000, 2000000);
  assert.ok(n.perHour < 0, '음수여야 함: ' + n.perHour);
});
test('비율(spendShare) 0~1', () => {
  const m = M.buildModel({ mode: 'annual', salary: 5000, spendMonthly: 345000 });
  assert.ok(m.pure.spendShare > 0 && m.pure.spendShare < 1, 'share=' + m.pure.spendShare);
  const heavy = M.buildModel({ mode: 'annual', salary: 5000, spendMonthly: 99000000 });
  assert.strictEqual(heavy.pure.spendShare, 1, '세후보다 크면 1로 상한');
});

/* ---------------- 8-1. 구체적 절감 액션 ---------------- */
lines.push('\n[8-1] 구체적 절감 액션 · 다음 등급 (buildCuts / cutsModel / nextMilestone)');
test('CUT_RULES: 월세만 빼고 모든 항목에 절감 액션이 있다', () => {
  assert.strictEqual(M.CUT_RULES.length, 10);
  const ids = M.CUT_RULES.map((r) => r.id);
  assert.strictEqual(new Set(ids).size, 10, '중복 id');
  M.ITEMS.forEach((it) => {
    if (it.id === 'rent') return;
    assert.ok(M.CUT_RULES.some((r) => r.itemId === it.id), it.id + ' 절감 액션 없음');
  });
  assert.strictEqual(M.CUT_RULES.some((r) => r.itemId === 'rent'), false, '월세는 줄이기 액션 없음');
});
test('켜진 항목만 액션이 되고, 큰 금액 순으로 준다', () => {
  const acts = M.buildCuts({ youtube: true, ott: true, coffee: true }, { youtube: 14900, ott: 17000, coffee: 90000 });
  assert.strictEqual(JSON.stringify(acts.map((a) => a.id)), JSON.stringify(['cut-coffee', 'cut-ott', 'cut-youtube']));
  assert.strictEqual(acts[0].monthly, 45000, '커피 절반');
  assert.strictEqual(acts[0].from, 90000);
  assert.strictEqual(acts[0].to, 45000);
  assert.strictEqual(M.buildCuts({}, {}).length, 0, '아무것도 안 켜면 없음');
  assert.strictEqual(M.buildCuts({ rent: true }, { rent: 550000 }).length, 0, '월세는 액션 없음');
});
test('액션별 절감액 규칙', () => {
  assert.strictEqual(M.cutAmount(M.ruleFor('cut-coffee'), 90000), 45000, '커피 절반');
  assert.strictEqual(M.cutAmount(M.ruleFor('cut-delivery'), 150000), 75000, '배달 절반');
  assert.strictEqual(M.cutAmount(M.ruleFor('cut-ott'), 17000), 17000, '구독 전액');
  assert.strictEqual(M.cutAmount(M.ruleFor('cut-telecom'), 50000), 35000, '알뜰폰 5만→1.5만');
  assert.strictEqual(M.cutAmount(M.ruleFor('cut-transport'), 100000), 30000, 'K-패스 30%');
  assert.strictEqual(M.cutAmount(M.ruleFor('cut-insurance'), 120000), 12000, '보험료 10%');
  assert.strictEqual(M.cutAmount(M.ruleFor('cut-extra'), 30000), 15000, '기타 절반');
});
test('통신비 2만원 이하는 알뜰폰 액션이 사라진다', () => {
  assert.strictEqual(M.buildCuts({ telecom: true }, { telecom: 20000 }).length, 0);
  const a = M.buildCuts({ telecom: true }, { telecom: 20001 });
  assert.strictEqual(a.length, 1);
  assert.strictEqual(a[0].monthly, 5001);
  assert.strictEqual(M.buildCuts({ telecom: true }, { telecom: 50000 })[0].monthly, 35000);
});
test('defaultCuts: 커피 → 통신 → 구독 순서로 최대 3개', () => {
  const on = { youtube: true, ott: true, coffee: true };
  const amt = { youtube: 14900, ott: 17000, coffee: 90000 };
  const acts = M.buildCuts(on, amt);
  assert.strictEqual(JSON.stringify(M.defaultCuts(acts, 3)), JSON.stringify({ 'cut-coffee': true, 'cut-ott': true, 'cut-youtube': true }));
  assert.strictEqual(Object.keys(M.defaultCuts(acts, 2)).length, 2, '최대 2개');
  const allOn = {}; M.ITEMS.forEach((it) => { allOn[it.id] = true; });
  const amtAll = {}; M.ITEMS.forEach((it) => { amtAll[it.id] = it.monthly; });
  assert.strictEqual(JSON.stringify(M.defaultCuts(M.buildCuts(allOn, amtAll), 3)),
    JSON.stringify({ 'cut-coffee': true, 'cut-telecom': true, 'cut-ott': true }), '커피·통신·OTT');
});
test('cutsModel: 고른 것만 합산 → 10년 S&P500·적금·치킨', () => {
  const acts = M.buildCuts({ coffee: true, ott: true, youtube: true }, { coffee: 90000, ott: 17000, youtube: 14900 });
  const c = M.cutsModel(acts, { 'cut-coffee': true, 'cut-ott': true }, 0, 121900);
  assert.strictEqual(c.monthly, 62000);
  assert.strictEqual(c.actionMonthly, 62000);
  near(c.fv10, M.futureValue(62000, 0.09, 120), 1, '10년 S&P500');
  const sav = M.savingsModel(c.monthly, 0.035, 120, 0.154);
  assert.ok(sav.total > c.monthly * 120 && sav.total < c.fv10, '적금은 원금보다 크고 S&P500보다 작다');
  near(c.annual, 62000 * 12, 0, '연 절약');
  near(c.chicken, 62000 * 12 / 22000, 1e-9, '치킨');
  assert.strictEqual(JSON.stringify(c.labels), JSON.stringify(['커피 절반', 'OTT']));
  assert.ok(c.share > 0 && c.share <= 1, 'share ' + c.share);
});
test('cutsModel: 직접 입력은 더해지고 월 지출을 넘지 않는다', () => {
  const acts = M.buildCuts({ coffee: true }, { coffee: 90000 });
  assert.strictEqual(M.cutsModel(acts, { 'cut-coffee': true }, 20000, 121900).monthly, 65000, '45,000+20,000');
  assert.strictEqual(M.cutsModel(acts, { 'cut-coffee': true }, 500000, 121900).monthly, 121900, '지출 상한');
  assert.strictEqual(M.cutsModel([], {}, 50000, 0).monthly, 50000, '지출 0이면 직접 입력만');
  assert.strictEqual(M.cutsModel(acts, {}, 0, 121900).monthly, 0, '아무것도 안 고르면 0');
  assert.ok(isFinite(M.cutsModel(acts, { 'cut-coffee': true }, NaN, 121900).monthly), 'NaN 안전');
  assert.strictEqual(M.cutsModel(acts, { 'cut-coffee': true }, -5000, 121900).monthly, 45000, '음수 무시');
});
test('기본 선택: 커피 절반 + 유튜브 + OTT = 월 76,900원', () => {
  const acts = M.buildCuts({ youtube: true, ott: true, coffee: true }, { youtube: 14900, ott: 17000, coffee: 90000 });
  const c = M.cutsModel(acts, M.defaultCuts(acts, 3), 0, 121900);
  assert.strictEqual(c.monthly, 76900);
  assert.ok(c.fv10 / 10000 > 1450 && c.fv10 / 10000 < 1520, '10년 ' + Math.round(c.fv10 / 10000) + '만원');
});
test('줄인 돈만 모아도 차·가방 등급이 나온다', () => {
  const acts = M.buildCuts({ youtube: true, ott: true, coffee: true }, { youtube: 14900, ott: 17000, coffee: 90000 });
  const c = M.cutsModel(acts, M.defaultCuts(acts, 3), 0, 121900);
  assert.strictEqual(M.milestoneFor(c.fv10, '남자').item, '중고 경차');
  assert.strictEqual(M.milestoneFor(c.fv10, '여자').item, '샤넬 클래식 미디엄');
});
test('월세만 켜고 절감액을 직접 넣어도 등급이 나온다', () => {
  const acts = M.buildCuts({ rent: true }, { rent: 550000 });
  assert.strictEqual(acts.length, 0);
  const c = M.cutsModel(acts, {}, 100000, 550000);
  assert.strictEqual(c.monthly, 100000);
  assert.ok(M.milestoneFor(c.fv10, '남자').item.length > 0);
});
test('monthlyForFuture: 목표 금액의 역산', () => {
  const need = M.monthlyForFuture(10000000, 0.09, 120);
  near(M.futureValue(need, 0.09, 120), 10000000, 1, '역산 왕복');
  assert.strictEqual(M.monthlyForFuture(0, 0.09, 120), 0);
  near(M.monthlyForFuture(1200000, 0, 120), 10000, 1e-9, '금리 0%');
});
test('nextMilestone: 다음 등급 이름·남은 금액·필요 월액', () => {
  const nx = M.nextMilestone(23590000, '남자'); // 아반떼 구간
  assert.ok(nx.has);
  assert.strictEqual(nx.current.item, '아반떼');
  assert.strictEqual(nx.item, '쏘나타 · 스포티지');
  near(nx.gap, 25000000 - 23590000, 0, '남은 금액');
  near(M.futureValue(nx.needMonthly, 0.09, 120), nx.gap, 1, '필요 월액 역산');
});
test('nextMilestone: 최상위 등급이면 has=false', () => {
  const nx = M.nextMilestone(500000000, '남자');
  assert.strictEqual(nx.has, false);
  const ny = M.nextMilestone(500000000, '여자');
  assert.strictEqual(ny.has, false);
});
test('절감액을 더하면 등급이 올라간다 (기본 선택 시나리오)', () => {
  const base = M.buildModel({ mode: 'annual', salary: 5000, spendMonthly: 121900 });
  const acts = M.buildCuts({ youtube: true, ott: true, coffee: true }, { youtube: 14900, ott: 17000, coffee: 90000 });
  const c = M.cutsModel(acts, M.defaultCuts(acts, 3), 0, 121900);
  const before = M.milestoneFor(base.spend.sp500.futureValue, '남자');
  const after = M.milestoneFor(base.spend.sp500.futureValue + c.fv10, '남자');
  assert.ok(after.tier > before.tier, before.item + ' → ' + after.item);
});

/* ---------------- 9. 오늘 근무시간 ---------------- */
lines.push('\n[9] 오늘 근무 누적 (workedSecondsToday)');
const wd = (h, m, s) => new Date(2026, 11, 14, h, m, s || 0); // 2026-12-14 월요일
test('월요일 09:00 이전 = 0초', () => {
  assert.strictEqual(M.workedSecondsToday(new Date(2026, 11, 14, 8, 0)).seconds, 0);
});
test('월요일 10:00 = 3,600초', () => {
  near(M.workedSecondsToday(wd(10, 0)).seconds, 3600, 1, '10시');
});
test('월요일 12:30 = 점심 30분 제외 3시간', () => {
  near(M.workedSecondsToday(wd(12, 30)).seconds, 3 * 3600, 1, '12:30');
});
test('월요일 18:00 이후 = 8시간 고정', () => {
  near(M.workedSecondsToday(wd(21, 0)).seconds, 8 * 3600, 1, '퇴근 후');
});
test('토·일요일 = 0초', () => {
  assert.strictEqual(M.workedSecondsToday(new Date(2026, 11, 12, 11, 0)).seconds, 0);
  assert.strictEqual(M.workedSecondsToday(new Date(2026, 11, 13, 11, 0)).seconds, 0);
  assert.strictEqual(M.workedSecondsToday(new Date(2026, 11, 13, 11, 0)).isWorkday, false);
});

/* ---------------- 10. 제품 이미지 (assets/ 13장) ---------------- */
lines.push('\n[10] 제품 이미지 (assets/ 13장 · 512px 이하)');
const ASSETS = [
  'car-compact', 'car-avante', 'car-sonata', 'car-grandeur', 'car-g80', 'car-benz', 'car-911',
  'bag-coach', 'bag-lv', 'bag-dior', 'bag-chanel', 'bag-hermes', 'bag-collection'
].map((n) => n + '.png');
test('assets/ 에 정확히 13개 파일 (그 외 잡파일 없음)', () => {
  const files = fs.readdirSync(ASSET_DIR).filter((f) => !f.startsWith('.'));
  assert.deepStrictEqual(files.slice().sort(), ASSETS.slice().sort());
});
test('모든 이미지가 실제 PNG · 512px 이하 · 400KB 이하', () => {
  ASSETS.forEach((f) => {
    const p = path.join(ASSET_DIR, f);
    assert.ok(fs.existsSync(p), f + ' 없음');
    const buf = fs.readFileSync(p);
    assert.strictEqual(buf.slice(1, 4).toString('ascii'), 'PNG', f + ' PNG 아님');
    const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
    assert.ok(w > 200 && h > 150, f + ' 너무 작음 ' + w + 'x' + h);
    assert.ok(w <= 512 && h <= 512, f + ' 512 초과 ' + w + 'x' + h);
    assert.ok(buf.length <= 400 * 1024, f + ' ' + Math.round(buf.length / 1024) + 'KB');
  });
});
test('13장 합계 3MB 이하 (미니앱 번들 부담 없음)', () => {
  const total = ASSETS.reduce((a, f) => a + fs.statSync(path.join(ASSET_DIR, f)).size, 0);
  assert.ok(total <= 3 * 1024 * 1024, Math.round(total / 1024) + 'KB');
});
test('밈스톤 13개 등급이 모두 assets 경로를 갖는다', () => {
  ['남자', '여자'].forEach((g) => {
    M.MILESTONES[g].forEach((row) => {
      assert.ok(/^assets\/[a-z0-9-]+\.png$/.test(row[4]), g + ' ' + row[2] + ' → ' + row[4]);
      assert.ok(ASSETS.indexOf(row[4].replace('assets/', '')) !== -1, row[4] + ' 파일 없음');
    });
  });
});
test('assetFor: 성별·티어 → 경로, 범위 밖은 클램프', () => {
  assert.strictEqual(M.assetFor('남자', 0), 'assets/car-compact.png');
  assert.strictEqual(M.assetFor('남자', 6), 'assets/car-911.png');
  assert.strictEqual(M.assetFor('여자', 5), 'assets/bag-collection.png');
  assert.strictEqual(M.assetFor('남자', 99), 'assets/car-911.png');
  assert.strictEqual(M.assetFor('여자', -3), 'assets/bag-coach.png');
  assert.strictEqual(M.assetFor('외계인', 0), 'assets/car-compact.png', '모르는 성별 폴백');
  assert.strictEqual(M.milestoneFor(40000000, '남자').asset, 'assets/car-grandeur.png');
  assert.strictEqual(M.milestoneFor(10000000, '여자').asset, 'assets/bag-chanel.png');
});
test('성별 토글이 서로 다른 이미지 세트 (겹침 없음)', () => {
  const m = new Set(), f = new Set();
  for (let i = 0; i < 7; i++) m.add(M.assetFor('남자', i));
  for (let i = 0; i < 6; i++) f.add(M.assetFor('여자', i));
  assert.strictEqual(m.size, 7, '남자 7장');
  assert.strictEqual(f.size, 6, '여자 6장');
  assert.strictEqual([...m].filter((x) => f.has(x)).length, 0, '겹치는 이미지');
});

/* ---------------- 11. UI 연동 ---------------- */
lines.push('\n[11] UI 연동 · 화면 요소 검사');
test('UI 스크립트가 쓰는 MoneyMath 심볼이 모두 존재', () => {
  const used = new Set();
  const re = /\bM\.([A-Za-z_][A-Za-z0-9_]*)/g;
  let m;
  while ((m = re.exec(uiCode))) used.add(m[1]);
  const missing = [...used].filter((k) => M[k] === undefined);
  assert.deepStrictEqual(missing, [], '누락된 심볼: ' + missing.join(', '));
  assert.ok(used.size >= 10, '탐지된 심볼이 너무 적음: ' + used.size);
  assert.ok(used.has('assetForLocale') && used.has('monthlyTotal') === false, 'assetForLocale 사용');
});
test('제거된 벡터 일러스트(MoneyArt) 참조가 없다', () => {
  assert.strictEqual(/window\.MoneyArt/.test(uiCode), false, 'MoneyArt 참조');
  assert.strictEqual(/A\.artSvg|A\.artCanvas/.test(uiCode), false, 'art 훅 참조');
  assert.strictEqual(/data-role="art"/.test(html), false, 'art 스크립트');
});
test('필수 DOM id 가 HTML에 존재', () => {
  ['agechips', 'exactage', 'seg', 'salary', 'presets', 'genderchips',
    'spenditems', 'spendtotal', 'spendbreak',
    'coffeepanel', 'cupcustom', 'cupscustom', 'coffeetotal',
    'rankgroup', 'ranktop', 'rankfill', 'ranknote', 'tick', 'hourhero', 'perday', 'c-sec', 'c-min',
    'c-day', 'c-month', 'today', 'todaylabel', 'spendtick', 'spendsec', 'spendhero', 'spendyear',
    'spendday', 'spendhour', 'chicken',
    'wage', 'wageformula', 'burnline',
    'cutlist', 'cutcustom', 'impbase', 'impcut', 'impfv', 'impsav', 'impsavnote', 'impsel', 'impyear', 'impchicken', 'impnote',
    'cutasset', 'cutimg', 'cutlabel', 'cutitem', 'cutnote', 'cutgauge', 'cutgap', 'cutfill', 'cutfrom', 'cutto', 'cutempty',
    'sharecard', 'download', 'share', 'copy',
    'savrates', 'savtotal', 'savrate', 'savsub', 'spmonth', 'spfv2'].forEach((id) => {
    assert.ok(html.indexOf('id="' + id + '"') !== -1, 'id 누락: ' + id);
  });
});
test('입력 3단계가 하나의 목록으로 합쳐져 있다', () => {
  assert.ok(/id="spenditems"/.test(html), '한 목록');
  assert.strictEqual(/id="leakitems"|id="fixeditems"/.test(html), false, 'A/B 목록이 남음');
  assert.strictEqual(/id="leaktotal"|id="fixedtotal"/.test(html), false, 'A/B 합계가 남음');
  assert.strictEqual(/gbadge/.test(html), false, 'A/B 배지가 남음');
  assert.ok(/고정비 · 새는 돈/.test(html), '3단계 제목');
  assert.ok(/한 목록/.test(html), '한 목록 안내 문구');
});
test('모든 항목 금액을 직접 수정하는 입력칸을 UI가 만든다', () => {
  assert.ok(/function buildItemRows/.test(uiCode), '행 생성');
  assert.ok(/M\.ITEMS\.forEach/.test(uiCode), 'ITEMS 순회');
  assert.strictEqual(/M\.ITEMS\[group\]/.test(uiCode), false, '그룹 순회 없음');
  assert.ok(/inputMode = 'numeric'/.test(uiCode), '숫자 입력');
  assert.ok(/itemsAmt\[it\.id\] = v/.test(uiCode), '금액 저장');
  assert.ok(/el\.input\.disabled = !on/.test(uiCode), '꺼진 항목은 비활성');
  assert.ok(/itemsAmt/.test(uiCode) && /itemsOn/.test(uiCode), '상태 저장');
});
test('localStorage 저장·복원 (v5 + v4/v3/v2/v1 마이그레이션)', () => {
  assert.ok(/moneyClock\.v5/.test(uiCode), 'v5 키');
  assert.ok(/moneyClock\.v4/.test(uiCode), 'v4 마이그레이션');
  assert.ok(/moneyClock\.v3/.test(uiCode), 'v3 마이그레이션');
  assert.ok(/moneyClock\.v2/.test(uiCode), 'v2 마이그레이션');
  assert.ok(/moneyClock\.v1/.test(uiCode), 'v1 마이그레이션');
  assert.ok(/function load\(\)/.test(uiCode) && /function save\(\)/.test(uiCode), 'load/save');
  assert.ok(/itemsOn\.extraLeak/.test(uiCode) && /itemsOn\.extraFixed/.test(uiCode), 'v2 기타 항목 병합');
  assert.ok(/version === 1/.test(uiCode), 'v1 분기');
  assert.ok(/cutsReady/.test(uiCode) && /\.cuts\[/.test(uiCode), '고른 절감 항목 저장');
  assert.ok(/lang: state\.lang/.test(uiCode), '언어 저장');
});
test('진짜 시급이 한 줄로 표시된다 (A/B 두 줄 아님)', () => {
  assert.ok(/id="wage"/.test(html), '시급 표시');
  assert.strictEqual(/id="wageA"|id="wageB"/.test(html), false, 'A/B 시급이 남음');
  assert.ok(/2,080시간/.test(html), '2,080시간 명시');
  assert.ok(/wageFormula/.test(uiCode) && /\(세후 연 \{net\}/.test(mathCode), '계산식 문구');
  assert.ok(/고정비 다 빼고 남는 내 진짜 시급/.test(mathCode), '카드 라벨');
});
test('숨만 쉬어도 빠져나가는 돈이 실시간으로 돈다', () => {
  assert.ok(/숨만 쉬어도 빠져나가는 돈/.test(html), '카드 제목');
  assert.ok(/id="spendtick"/.test(html), '화면 켜둔 동안 카운터');
  assert.ok(/model\.spend\.perSecond \* elapsed/.test(uiCode), '초당 증발');
});
test('10년 비교·밈스톤이 같은 합계를 쓴다', () => {
  assert.ok(/spend\.sp500/.test(uiCode), 'S&P500 = 합계');
  assert.ok(/10년 S&P500/.test(mathCode), '밈스톤 문구');
  assert.strictEqual(/A 기준/.test(html), false, 'A 기준 표기가 남음');
});
test('이것만 아껴도 10년 뒤: 절감 → S&P500·적금 두 숫자 → 차·명품백 1종', () => {
  assert.ok(/이것만 아껴도/.test(html), '카드 제목');
  assert.ok(/id="cutlist"/.test(html), '줄일 항목 목록');
  assert.ok(/id="cutcustom"/.test(html), '직접 입력');
  assert.ok(/M\.buildCutsFor\(/.test(uiCode), 'Math.buildCutsFor 연결');
  assert.ok(/M\.defaultCuts\(/.test(uiCode), '기본 선택');
  assert.ok(/M\.cutsModel\(/.test(uiCode), '절감 계산');
  assert.ok(/id="impfv"/.test(html) && /id="impsav"/.test(html), '10년 S&P500·적금 두 숫자');
  assert.ok(/M\.savingsModel\(/.test(uiCode), '적금 계산 연결');
  assert.ok(/id="savrates"/.test(html) && /savRateTpl/.test(uiCode), '적금 금리 선택');
  assert.ok(/id="cutimg"/.test(html) && /id="cutitem"/.test(html), '차·명품백 1종');
  assert.ok(/id="cutfill"/.test(html) && /id="cutgap"/.test(html), '다음 등급 게이지 1개');
  assert.ok(/M\.nextMilestoneFor\(/.test(uiCode), '다음 등급');
  assert.ok(/id="cutempty"/.test(html) && /data-i18n="impEmpty"/.test(html), '0원 안내 문구');
  assert.strictEqual(/impstrip|class="impcell"|id="nexttier"|id="milefill"|id="milesum"/.test(html), false, '예전 이중 표시가 남음');
  assert.strictEqual(/impDiv|divLabel|divBand|cardDivBand/.test(mathCode), false, '배당 문구 키가 남음');
  assert.ok(/커피 반만 줄이기/.test(mathCode), '커피 절반 액션');
  assert.ok(/알뜰폰/.test(mathCode), '알뜰폰 액션');
  assert.ok(/K-패스/.test(mathCode), 'K-패스 액션');
});
test('결과 카드와 공유 카드가 제품 이미지를 그린다', () => {
  assert.ok(/<img id="cutimg"/.test(html), '결과 카드 <img>');
  assert.ok(/function loadArt/.test(uiCode), '이미지 프리로드');
  assert.ok(/function drawHero/.test(uiCode), '카드 히어로');
  assert.ok(/ctx\.drawImage\(im/.test(uiCode), 'Canvas drawImage');
  assert.ok(/function drawCard/.test(uiCode), '카드 그리기');
  assert.ok(/function withArt/.test(uiCode), '내보내기 전 로딩 대기');
  assert.ok(/im\.onload|addEventListener\('load'/.test(uiCode), 'onload 대기');
});
test('외부 요청 없이 로컬 assets 만 쓴다 (오프라인 동작)', () => {
  const withoutComments = html.replace(/<!--[\s\S]*?-->/g, '');
  assert.strictEqual(/url\(\s*['"]?https?:/.test(withoutComments), false, 'CSS 외부 이미지');
  assert.strictEqual((withoutComments.match(/<script[^>]+src="http/g) || []).length, 0, '외부 스크립트');
  assert.strictEqual(/@import|fonts\.googleapis/.test(withoutComments), false, '외부 폰트');
  assert.strictEqual(/src="https?:\/\/[^"]*\.(png|jpe?g|gif|webp|svg)/.test(withoutComments), false, '외부 이미지 src');
  assert.ok(/M\.assetForLocale\(/.test(uiCode), '로컬 assets 경로 사용');
});
test('SEO/광고/공유 요소 유지', () => {
  ['og:title', 'twitter:card', 'application/ld+json', 'adsbygoogle',
    'ca-pub-XXXXXXXXXXXXXXXX', 'canonical'].forEach((k) => {
    assert.ok(html.indexOf(k) !== -1, '누락: ' + k);
  });
});
test('문의·버그 제보 링크는 X 계정만 (이메일 노출 없음)', () => {
  const privacy = fs.readFileSync(path.join(__dirname, '..', 'privacy.html'), 'utf8');
  [html, privacy].forEach((doc, i) => {
    const name = i === 0 ? 'index.html' : 'privacy.html';
    assert.ok(/https:\/\/x\.com\/gimamug95006170/.test(doc), name + ' X 링크 누락');
    assert.strictEqual(/mailto:/.test(doc), false, name + ' mailto 금지');
    assert.strictEqual(/ws99345@gmail\.com/.test(doc), false, name + ' 개인 이메일 금지');
  });
});

/* ---------------- 12. 통합 ---------------- */
lines.push('\n[12] 통합 시나리오');
test('기본 시나리오 (30대·5,000만·구독 3개) 값 검산', () => {
  const m = M.buildModel({ mode: 'annual', salary: 5000, ageGroup: '30대', spendMonthly: 121900 });
  assert.ok(m.takeHome.net > 41000000 && m.takeHome.net < 43500000, 'net=' + m.takeHome.net);
  assert.ok(m.rank.top > 30 && m.rank.top < 45, 'top=' + m.rank.top);
  assert.ok(m.rates.perSecond > 5 && m.rates.perSecond < 6, 'perSec=' + m.rates.perSecond);
  assert.ok(m.pure.perHour > 0 && m.pure.perHour < m.rates.perHour, '진짜 시급 < 세후 시급');
});
test('한 목록 전부 켠 시나리오: 합계가 하나로 계산된다', () => {
  const on = {};
  M.ITEMS.forEach((it) => { on[it.id] = true; });
  const total = M.monthlyTotal(on, {});
  assert.strictEqual(total, 1128790, '합계=' + total);
  const m = M.buildModel({ mode: 'annual', salary: 5000, spendMonthly: total });
  near(m.pure.perHour, (m.takeHome.net - total * 12) / 2080, 1e-9, '진짜 시급');
  near(m.spend.sp500.futureValue, M.futureValue(total, 0.09, 120), 1, 'S&P500');
  assert.ok(m.pure.perHour < m.rates.perHour, '지출이 크면 시급이 낮아진다');
});
test('직접 고친 금액이 시급·10년·밈스톤에 그대로 반영된다', () => {
  const before = M.buildModel({ mode: 'annual', salary: 5000, spendMonthly: M.monthlyTotal({ rent: true }, { rent: 550000 }) });
  const after = M.buildModel({ mode: 'annual', salary: 5000, spendMonthly: M.monthlyTotal({ rent: true }, { rent: 900000 }) });
  assert.ok(after.pure.perHour < before.pure.perHour, '월세 올리면 시급 하락');
  assert.ok(after.spend.sp500.futureValue > before.spend.sp500.futureValue, '10년 금액 상승');
});
test('빈 입력/0원에도 NaN 없음', () => {
  const m = M.buildModel({ mode: 'monthly', salary: 0, ageGroup: '20대', spendMonthly: 0 });
  ['net', 'netMonthly'].forEach((k) => assert.ok(isFinite(m.takeHome[k]), k));
  ['perSecond', 'perMinute', 'perHour', 'perDay'].forEach((k) => assert.ok(isFinite(m.rates[k]), k));
  assert.ok(isFinite(m.rank.top));
  assert.ok(isFinite(m.pure.perHour));
  assert.ok(isFinite(M.cutsModel([], {}, 0, 0).fv10));
  assert.ok(isFinite(M.cutsModel(M.buildCuts({ coffee: true }, { coffee: 90000 }), {}, NaN, NaN).monthly));
  const bad = M.buildModel({ mode: 'annual', salary: 'abc', ageGroup: '없음', spendMonthly: NaN });
  assert.ok(isFinite(bad.takeHome.net) && isFinite(bad.spend.monthly) && isFinite(bad.pure.perHour));
});


/* ---------------- 13. 5개 언어 글로벌판 ---------------- */
lines.push('\n[13] 5개 언어(ko·en·ja·zh·ar) 로케일');
const CODES = M.CODES;
const KO_ITEMS = M.LOCALES.ko.items;
const ASSET_FILES = ASSETS;

test('로케일 5개가 모두 등록되고 코드가 맞는다', () => {
  assert.strictEqual(CODES.join(','), 'ko,en,ja,zh,ar');
  CODES.forEach((c) => {
    assert.ok(M.LOCALES[c], c + ' 누락');
    assert.strictEqual(M.LOCALES[c].code, c);
    assert.strictEqual(M.isLocale(c), true);
    assert.ok(M.LOCALES[c].name && M.LOCALES[c].tag && M.LOCALES[c].lang);
  });
  assert.strictEqual(M.isLocale('fr'), false);
  assert.strictEqual(M.codes().length, 5);
});

test('언어·방향·통화·입력 단위·기본 급여', () => {
  const expect = {
    ko: { dir: 'ltr', sym: '원', scale: 10000, salary: 5000, tax: 'KRW' },
    en: { dir: 'ltr', sym: '$', scale: 1000, salary: 65, tax: 'USD' },
    ja: { dir: 'ltr', sym: '¥', scale: 10000, salary: 450, tax: 'JPY' },
    zh: { dir: 'ltr', sym: '¥', scale: 10000, salary: 25, tax: 'CNY' },
    ar: { dir: 'rtl', sym: 'د.إ', scale: 1000, salary: 180, tax: 'AED' }
  };
  CODES.forEach((c) => {
    const l = M.LOCALES[c];
    assert.strictEqual(l.dir, expect[c].dir, c + ' dir');
    assert.strictEqual(l.cur.symbol, expect[c].sym, c + ' 통화');
    assert.strictEqual(l.unit.scale, expect[c].scale, c + ' 단위');
    assert.strictEqual(l.defaultSalary, expect[c].salary, c + ' 기본 급여');
    assert.strictEqual(l.cur.code, expect[c].tax, c + ' 통화 코드');
  });
  assert.strictEqual(CODES.filter((c) => M.LOCALES[c].dir === 'rtl').length, 1, 'RTL은 아랍어만');
});

test('항목 11개 · 절감 액션 10개가 같은 id로 존재', () => {
  const ids = KO_ITEMS.map((i) => i.id);
  CODES.forEach((c) => {
    const items = M.LOCALES[c].items;
    assert.strictEqual(items.length, 11, c + ' 항목 수');
    assert.strictEqual(items.map((i) => i.id).join(','), ids.join(','), c + ' 항목 id');
    items.forEach((it) => {
      assert.ok(it.label && it.label.length > 0, c + ' ' + it.id + ' label');
      assert.ok(it.monthly >= 0 && isFinite(it.monthly), c + ' ' + it.id + ' 금액');
      assert.ok(it.dynamic || it.free || it.monthly > 0, c + ' ' + it.id + ' 기본값');
    });
    assert.strictEqual(M.LOCALES[c].items.find((i) => i.id === 'coffee').dynamic, true);
    const cutIds = Object.keys(M.LOCALES[c].cuts);
    assert.strictEqual(cutIds.length, 10, c + ' 절감 액션 수');
    M.RULES.forEach((r) => {
      const t = M.LOCALES[c].cuts[r.id];
      assert.ok(t && t.label && t.short, c + ' ' + r.id + ' 문구');
    });
    assert.ok(M.LOCALES[c].cuts['cut-telecom'].min > M.LOCALES[c].cuts['cut-telecom'].floor, c + ' 통신 하한');
  });
});

test('10년 뒤 차·가방: 남자 7등급 · 여자 6등급, 이미지 경로 유효', () => {
  CODES.forEach((c) => {
    const m = M.LOCALES[c].milestones;
    assert.strictEqual(m.male.length, 7, c + ' 남자 등급');
    assert.strictEqual(m.female.length, 6, c + ' 여자 등급');
    ['male', 'female'].forEach((g) => {
      m[g].forEach((row, i) => {
        assert.strictEqual(row[0], i === 0 ? 0 : m[g][i - 1][1], c + ' ' + g + ' 구간 연속');
        assert.ok(row[1] > row[0], c + ' ' + g + ' 상한');
        assert.ok(row[2] && row[3], c + ' ' + g + ' 이름/설명');
        assert.ok(ASSET_FILES.indexOf(row[4].replace('assets/', '')) !== -1, row[4] + ' 파일 없음');
      });
      assert.strictEqual(m[g][m[g].length - 1][1], Infinity, c + ' ' + g + ' 최상위');
    });
  });
});

test('연령대 4개 · 성별 2개 · 소득 분포 7분위 (단조 증가)', () => {
  CODES.forEach((c) => {
    const l = M.LOCALES[c];
    assert.strictEqual(l.ageGroups.length, 4, c + ' 연령대');
    assert.strictEqual(l.genders.length, 2, c + ' 성별');
    assert.strictEqual(l.rank.medians.length, 20, c + ' 나이별 중위');
    Object.keys(l.rank.tables).forEach((g) => {
      const t = l.rank.tables[g];
      assert.strictEqual(t.length, 7, c + ' ' + g + ' 분위');
      for (let i = 1; i < t.length; i++) assert.ok(t[i][1] > t[i - 1][1], c + ' ' + g + ' 단조');
    });
    assert.ok(l.rank.scale > 0);
  });
});

test('빠른 선택: 입력 방식 3종 × 5개, 정수', () => {
  CODES.forEach((c) => {
    const p = M.LOCALES[c].presets;
    ['annual', 'monthly', 'netMonthly'].forEach((mode) => {
      assert.strictEqual(p[mode].length, 5, c + ' ' + mode);
      p[mode].forEach((v) => {
        assert.ok(Number.isInteger(v) && v > 0, c + ' ' + mode + ' ' + v);
        assert.ok(v < 1000000);
      });
    });
  });
});

test('모든 화면 문구 키가 5개 언어에 모두 있다 (키 누락 0)', () => {
  const keys = Object.keys(M.LOCALES.ko.t).sort();
  assert.ok(keys.length >= 120, '문구 키 ' + keys.length);
  CODES.forEach((c) => {
    const k = Object.keys(M.LOCALES[c].t).sort();
    const missing = keys.filter((x) => k.indexOf(x) === -1);
    const extra = k.filter((x) => keys.indexOf(x) === -1);
    assert.strictEqual(missing.join(','), '', c + ' 누락 키');
    assert.strictEqual(extra.join(','), '', c + ' 과잉 키');
    const EMPTY_OK = ['s1sA', 's2sA', 'mileEyebrowB', 'cmpMonthlyPre', 'cmpMonthlyPost'];
    keys.forEach((x) => {
      assert.strictEqual(typeof M.LOCALES[c].t[x], 'string', c + ' ' + x + ' 문자열');
      if (EMPTY_OK.indexOf(x) === -1) assert.ok(M.LOCALES[c].t[x].length > 0, c + ' ' + x + ' 빈 문구');
    });
  });
});

test('언어별 문자 섞임 없음 (비한국어에 한글 0, en에 CJK·아랍어 0 …)', () => {
  const HANGUL = /[\uAC00-\uD7A3\u1100-\u1112\u3131-\u318E]/;
  const KANA = /[\u3040-\u30FF]/;
  const CJK = /[\u4E00-\u9FFF]/;
  const ARABIC = /[\u0600-\u06FF]/;
  function strings(c) {
    const l = M.LOCALES[c];
    const out = [];
    Object.keys(l.t).forEach((k) => out.push(l.t[k]));
    l.items.forEach((i) => out.push(i.label, i.hint || ''));
    Object.keys(l.cuts).forEach((k) => out.push(l.cuts[k].label, l.cuts[k].short, l.cuts[k].tip || ''));
    ['male', 'female'].forEach((g) => l.milestones[g].forEach((r) => out.push(r[2], r[3])));
    l.ageGroups.forEach((g) => out.push(g.label));
    l.genders.forEach((g) => out.push(g.label));
    Object.keys(l.modes).forEach((m) => { out.push(l.modes[m].seg, l.modes[m].unit, l.modes[m].hint, l.modes[m].chip); });
    out.push(l.compare.label, l.compare.priceNote);
    return out.join(' | ');
  }
  ['en', 'ja', 'zh', 'ar'].forEach((c) => {
    const s = strings(c);
    assert.strictEqual(HANGUL.test(s), false, c + ' 한글: ' + (s.match(/[\uAC00-\uD7A3][^\s|]{0,12}/) || [''])[0]);
  });
  const en = strings('en');
  assert.strictEqual(CJK.test(en), false, 'en 중국어');
  assert.strictEqual(KANA.test(en), false, 'en 가나');
  assert.strictEqual(ARABIC.test(en), false, 'en 아랍어');
  const ja = strings('ja');
  assert.ok(KANA.test(ja), 'ja 가나 없음');
  assert.strictEqual(ARABIC.test(ja), false, 'ja 아랍어');
  const zh = strings('zh');
  assert.ok(CJK.test(zh), 'zh 한자 없음');
  assert.strictEqual(KANA.test(zh), false, 'zh 가나');
  assert.strictEqual(ARABIC.test(zh), false, 'zh 아랍어');
  const ar = strings('ar');
  assert.ok(ARABIC.test(ar), 'ar 아랍어 없음');
  assert.strictEqual(CJK.test(ar), false, 'ar 한자');
  assert.strictEqual(KANA.test(ar), false, 'ar 가나');
});

test('통화 표기: money / short', () => {
  assert.strictEqual(M.money('ko', 1234), '1,234원');
  assert.strictEqual(M.money('en', 1234), '$1,234');
  assert.strictEqual(M.money('ja', 1234), '¥1,234');
  assert.strictEqual(M.money('zh', 1234), '¥1,234');
  assert.strictEqual(M.money('ar', 1234), '1,234 د.إ');
  assert.strictEqual(M.money('ko', -1234), '-1,234원');
  assert.strictEqual(M.money('en', -1234), '-$1,234');
  assert.strictEqual(M.short('ko', 12340000), '1,234만원');
  assert.strictEqual(M.short('ko', 123400000), '1억 2,340만원');
  assert.strictEqual(M.short('en', 12340), '$12.3k');
  assert.strictEqual(M.short('en', 1234000), '$1.2M');
  assert.strictEqual(M.short('ja', 12340000), '¥1,234万');
  assert.strictEqual(M.short('zh', 12340000), '¥1,234万');
  assert.strictEqual(M.short('ar', 12340), '12.3 ألف د.إ');
  assert.strictEqual(M.short('ar', 1234000), '1.2 مليون د.إ');
  CODES.forEach((c) => {
    assert.ok(M.money(c, 0).length > 0);
    assert.ok(M.short(c, 0).length > 0);
    assert.ok(M.money(c, 1234567).indexOf('1,234,567') !== -1, c + ' 천단위');
  });
});

test('나라별 세금·실수령액 (2026 근사)', () => {
  const en45 = M.taxFor('en', 45000);
  const en65 = M.taxFor('en', 65000);
  const en160 = M.taxFor('en', 160000);
  near(en45.net / en45.gross, 0.852, 0.02, '미국 45k 실효');
  near(en65.net / en65.gross, 0.837, 0.02, '미국 65k 실효');
  near(en160.net / en160.gross, 0.754, 0.02, '미국 160k 실효');
  assert.ok(en160.totalTax > 0 && en160.insurance > 0);

  const ja450 = M.taxFor('ja', 4500000);
  const ja1000 = M.taxFor('ja', 10000000);
  near(ja450.net / ja450.gross, 0.784, 0.02, '일본 450만');
  near(ja1000.net / ja1000.gross, 0.725, 0.03, '일본 1,000만');

  const zh250 = M.taxFor('zh', 250000);
  const zh600 = M.taxFor('zh', 600000);
  near(zh250.net / zh250.gross, 0.777, 0.03, '중국 25만');
  assert.ok(zh600.net / zh600.gross > 0.65 && zh600.net / zh600.gross < 0.80, '중국 60만');

  const ae = M.taxFor('ar', 180000);
  assert.strictEqual(ae.net, 180000, '걸프: 개인소득세 없음');
  assert.strictEqual(ae.effectiveRate, 0);
  assert.strictEqual(M.taxFor('ar', 0).net, 0);

  CODES.forEach((c) => {
    let prev = -1;
    [10000, 30000, 45000, 65000, 100000].forEach((g) => {
      const t = M.taxFor(c, g);
      assert.ok(isFinite(t.net) && t.net >= 0, c + ' net finite');
      assert.ok(t.net >= prev - 1, c + ' net 단조');
      prev = t.net;
    });
  });
});

test('세후 → 세전 역산이 5개 언어 모두 정확 (±0.5%)', () => {
  const targets = { ko: 3500000, en: 4000, ja: 300000, zh: 18000, ar: 12000 };
  CODES.forEach((c) => {
    const target = targets[c] * 12;
    const gross = M.netToGross(c, target);
    near(M.taxFor(c, gross).net, target, Math.max(1, target * 0.005), c + ' 역산');
    assert.strictEqual(M.netToGross(c, 0), 0);
  });
});

test('급여 입력 방식: 연봉·월급·실수령이 같은 세전으로 수렴', () => {
  const annual = { ko: 5000, en: 65, ja: 450, zh: 25, ar: 180 };
  CODES.forEach((c) => {
    const l = M.LOCALES[c];
    const a = M.toGrossAnnualFor(c, 'annual', annual[c]);
    const m = M.toGrossAnnualFor(c, 'monthly', annual[c] / 12);
    near(m, a, a * 0.001, c + ' 월급 모드');
    const netMonthly = M.taxFor(c, a).net / 12;
    const n = M.toGrossAnnualFor(c, 'netMonthly', netMonthly / l.unit.scale);
    near(n, a, a * 0.01, c + ' 실수령 모드');
  });
  assert.strictEqual(M.toGrossAnnualFor('en', 'annual', 65), 65000);
  assert.strictEqual(M.toGrossAnnualFor('ja', 'annual', 450), 4500000);
  assert.strictEqual(M.toGrossAnnualFor('zh', 'monthly', 2), 240000);
  assert.strictEqual(M.toGrossAnnual('monthly', 350), 4200, '한국 레거시');
});

test('소득 순위: 5개 언어 중위 → 50%, 연봉↑ 순위↑', () => {
  const median = { ko: 42000000, en: 55000, ja: 4200000, zh: 130000, ar: 108000 };
  CODES.forEach((c) => {
    const g = median[c];
    const t = M.rankFor(c, g, '30s').top;
    near(t, 50, 1.5, c + ' 중위 → 상위 50%');
    let prev = 101;
    for (let i = 1; i <= 20; i++) {
      const top = M.rankFor(c, g * i, '30s').top;
      assert.ok(top <= prev + 1e-9, c + ' 순위 단조 ' + i);
      prev = top;
    }
    assert.ok(M.rankFor(c, 0, '30s').top >= 0.1);
    assert.ok(M.rankFor(c, g * 1000, '30s').top <= 100);
  });
  assert.ok(M.rankFor('en', 85000, '30s').top < M.rankFor('en', 55000, '30s').top);
  assert.ok(M.rankFor('en', 55000, '20s').top < M.rankFor('en', 55000, '40s').top, '같은 연봉이면 20대가 위');
});

test('10년 뒤 등급: 언어별 경계값·다음 등급', () => {
  const boundaries = {
    en: [10999, 11000, 85000],
    ja: [1499999, 1500000, 12000000],
    zh: [79999, 80000, 950000],
    ar: [34999, 35000, 420000]
  };
  Object.keys(boundaries).forEach((c) => {
    const b = boundaries[c];
    const low = M.milestoneForLocale(c, b[0], 'male');
    const mid = M.milestoneForLocale(c, b[1], 'male');
    const top = M.milestoneForLocale(c, b[2], 'male');
    assert.strictEqual(low.tier, 0, c + ' 첫 등급');
    assert.strictEqual(mid.tier, 1, c + ' 두 번째 등급');
    assert.strictEqual(top.tier, 6, c + ' 최상위 등급');
    assert.strictEqual(M.milestoneForLocale(c, 1e12, 'male').tier, 6, c + ' 최상위 유지');
    const f = M.milestoneForLocale(c, b[2], 'female');
    assert.strictEqual(f.tier, 5, c + ' 여자 최상위');
    const nx = M.nextMilestoneFor(c, b[0], 'male');
    assert.ok(nx.has && nx.gap === b[1] - b[0], c + ' 다음 등급 간격');
    assert.ok(!M.nextMilestoneFor(c, 1e12, 'male').has, c + ' 최상위는 has=false');
  });
  assert.strictEqual(M.milestoneForLocale('en', 20000, 'male').item, 'Honda Civic');
  assert.strictEqual(M.milestoneForLocale('ja', 4000000, 'male').item, 'ハリアー・カムリ');
  assert.strictEqual(M.milestoneForLocale('zh', 200000, 'male').item, '凯美瑞 · Model 3');
  assert.strictEqual(M.milestoneForLocale('ar', 100000, 'male').item, 'كامري · أكورد');
  assert.strictEqual(M.assetForLocale('en', 'male', 6), 'assets/car-911.png');
  assert.strictEqual(M.genderLabel('ar', 'female'), M.LOCALES.ar.genders[1].label);
});

test('고정비 기본값: 나라별 커피값·구독료·월세', () => {
  const total = { ko: 121900, en: 149, ja: 12940, zh: 560, ar: 429 };
  const coffee = { ko: 90000, en: 120, ja: 10000, zh: 500, ar: 360 };
  CODES.forEach((c) => {
    assert.strictEqual(M.monthlyTotalFor(c, { youtube: true, ott: true, coffee: true }, {}), total[c], c + ' 기본 합계');
    const item = M.findItemFor(c, 'coffee');
    assert.strictEqual(item.monthly, coffee[c], c + ' 커피 기본값');
    const cup = M.LOCALES[c].coffee.cup;
    const cups = M.LOCALES[c].coffee.cups;
    assert.strictEqual(M.coffeeMonthly(cup, cups), coffee[c], c + ' 커피 계산');
  });
  assert.strictEqual(M.monthlyTotalFor('en', { rent: true }, {}), 1600);
  assert.strictEqual(M.monthlyTotalFor('ja', { rent: true }, {}), 80000);
  assert.strictEqual(M.monthlyTotalFor('ar', { telecom: true }, {}), 150);
});

test('절감 액션: 나라별 문구·기준액이 다르고 계산은 같다', () => {
  CODES.forEach((c) => {
    const l = M.LOCALES[c];
    const on = { coffee: true, ott: true, youtube: true, telecom: true };
    const amt = { coffee: l.items.find((i) => i.id === 'coffee').monthly, ott: l.items.find((i) => i.id === 'ott').monthly, youtube: l.items.find((i) => i.id === 'youtube').monthly, telecom: 100 * l.unit.scale };
    const acts = M.buildCutsFor(c, on, amt);
    assert.strictEqual(acts.length, 4, c + ' 액션 수');
    const coffee = acts.find((a) => a.id === 'cut-coffee');
    assert.strictEqual(coffee.monthly, Math.round(amt.coffee / 2), c + ' 커피 절반');
    const tel = acts.find((a) => a.id === 'cut-telecom');
    const rule = M.ruleForLocale(c, 'cut-telecom');
    assert.strictEqual(tel.monthly, amt.telecom - rule.floor, c + ' 통신 하한');
    const cut = M.cutsModel(acts, M.defaultCuts(acts, 3), 0, 1000 * l.unit.scale);
    assert.ok(cut.monthly > 0 && isFinite(cut.fv10), c + ' 절감 합계');
    assert.ok(cut.labels.every((x) => x && x.length > 0), c + ' 라벨');
    assert.strictEqual(cut.monthly > 0, cut.labels.length > 0);
  });
  assert.strictEqual(M.ruleForLocale('en', 'cut-telecom').floor, 20);
  assert.strictEqual(M.ruleForLocale('ja', 'cut-telecom').floor, 1500);
  assert.strictEqual(M.ruleForLocale('zh', 'cut-telecom').floor, 30);
  assert.strictEqual(M.buildCutsFor('en', { telecom: true }, { telecom: 20 }).length, 0);
  assert.strictEqual(M.buildCutsFor('en', { telecom: true }, { telecom: 65 })[0].monthly, 45);
});

test('buildModelFor: 5개 언어 모두 지출·시급·10년·등급이 같은 합계를 쓴다', () => {
  const salaries = { ko: 5000, en: 65, ja: 450, zh: 25, ar: 180 };
  const spends = { ko: 121900, en: 149, ja: 12940, zh: 560, ar: 429 };
  CODES.forEach((c) => {
    const l = M.LOCALES[c];
    const m = M.buildModelFor(c, { mode: 'annual', salary: salaries[c], ageGroup: '30s', spendMonthly: spends[c], gender: 'male' });
    assert.strictEqual(m.code, c);
    assert.strictEqual(m.gross, salaries[c] * l.unit.scale, c + ' 세전');
    assert.strictEqual(m.spend.monthly, spends[c]);
    near(m.spend.annual, spends[c] * 12, 0);
    near(m.spend.sp500.futureValue, M.futureValue(spends[c], 0.09, 120), 1, c + ' S&P500');
    near(m.pure.perHour, (m.takeHome.net - spends[c] * 12) / 2080, 1e-6, c + ' 진짜 시급');
    near(m.savings.monthly, spends[c], 0, c + ' 적금 월액');
    assert.strictEqual(m.savings.taxRate, l.savings.tax, c + ' 이자 과세');
    assert.strictEqual(m.genderId, 'male');
    assert.strictEqual(m.milestone.item, M.milestoneForLocale(c, m.spend.sp500.futureValue, 'male').item);
    ['net', 'netMonthly'].forEach((k) => assert.ok(isFinite(m.takeHome[k]), c + ' ' + k));
    ['perSecond', 'perHour', 'perDay'].forEach((k) => assert.ok(isFinite(m.rates[k]), c + ' ' + k));
    assert.ok(isFinite(m.rank.top) && isFinite(m.pure.perHour));
    // 0원·NaN에도 NaN 없음
    const z = M.buildModelFor(c, { mode: 'annual', salary: 0, ageGroup: '30s', spendMonthly: NaN, gender: 'female' });
    assert.ok(isFinite(z.takeHome.net) && isFinite(z.spend.monthly) && isFinite(z.pure.perHour), c + ' 0원 안전');
    // 지출이 늘면 시급↓, 10년 금액↑
    const hi = M.buildModelFor(c, { mode: 'annual', salary: salaries[c], ageGroup: '30s', spendMonthly: spends[c] * 5, gender: 'male' });
    assert.ok(hi.pure.perHour < m.pure.perHour, c + ' 지출↑ 시급↓');
    assert.ok(hi.spend.sp500.futureValue > m.spend.sp500.futureValue, c + ' 지출↑ 10년↑');
  });
  // 한국 레거시 API는 그대로
  const legacy = M.buildModel({ mode: 'annual', salary: 5000, ageGroup: '30대', spendMonthly: 121900 });
  near(legacy.grossMan, 5000, 1e-9, 'grossMan');
  assert.strictEqual(legacy.milestone.item, '아반떼');
});

test('문구 템플릿: 모든 {토큰}이 채워지고 남지 않는다', () => {
  const tokens = { a: '1', b: '2', c: '3', d: '4', e: '5', f: '6', g: '7', h: '8', i: '9', j: '10', k: '11', l: '12', m: '13', n: '14', p: '15', r: '16', v: '17', x: '18', y: '19', z: '20', sec: '1', hour: '2', day: '3', spend: '4', year: '5', left: '6', share: '7', net: '8', gross: '9', cut: '10', fv: '11', div: '12', item: '13', gap: '14', need: '15', up: '16', labels: '17', base: '18', top: '19', group: '20', age: '21', gender: '22', note: '23', chicken: '24', cup: '25', cups: '26', principal: '27', tax: '28', sp: '29', site: '30', n: '31', today: '32', perday: '33', tick: '34', sav: '35' };
  CODES.forEach((c) => {
    Object.keys(M.LOCALES[c].t).forEach((k) => {
      const v = M.template(M.LOCALES[c].t[k], tokens);
      assert.strictEqual(/\{[a-zA-Z]+\}/.test(v), false, c + ' ' + k + ' → ' + v.slice(0, 60));
    });
  });
});

test('RTL 아랍어: dir=rtl · 문구가 오른쪽 정렬 기준으로 준비됨', () => {
  assert.strictEqual(M.LOCALES.ar.dir, 'rtl');
  assert.strictEqual(M.LOCALES.ar.cur.space, true, '숫자와 د.إ 사이 띄어쓰기');
  assert.ok(M.money('ar', 5000).indexOf('د.إ') !== -1);
  assert.strictEqual(M.money('ar', 5000).indexOf('د.إ') < M.money('ar', 5000).indexOf('5'), false, '통화가 숫자 뒤');
});

/* ---------------- 14. 회귀: 모드 왕복·고액 급여·다국어 입력창·애드센스·복사 폴백 ---------------- */
lines.push('\n[14] 회귀: 급여 모드 왕복 · 고액 급여 · 다국어 입력창 · 애드센스 슬롯 · 복사 폴백');

test('급여 모드 전환이 반올림 값으로 기준 급여를 덮어쓰지 않는다', () => {
  // 4426~4433 부근: 표시값만 반올림하고 s.salary 는 그대로 두어야 왕복해도 원본이 유지된다
  assert.strictEqual(/s\.salary = Math\.round/.test(uiCode), false, 'Math.round 덮어쓰기 남아 있음');
  assert.ok(/if \(next === 'annual'\) s\.salary = gross \/ scale;/.test(uiCode), '연봉 복귀');
  assert.ok(/s\.salary = gross \/ 12 \/ scale;/.test(uiCode), '월급(세전)');
  assert.ok(/s\.salary = M\.taxFor\(state\.lang, gross\)\.netMonthly \/ scale;/.test(uiCode), '월급(실수령)');
});

test('세전↔세후 역산이 1원 안에서 왕복한다 (5개 언어)', () => {
  CODES.forEach((c) => {
    const l = M.LOCALES[c];
    [l.defaultSalary, l.defaultSalary * 2, 100000].forEach((s) => {
      const gross = M.toGrossAnnualFor(c, 'annual', s);
      const netYear = M.taxFor(c, gross).net;
      assert.ok(netYear > 0, c + ' ' + s + ' 세후 > 0');
      near(M.netToGross(c, netYear), gross, 1, c + ' ' + s + ' 실수령→세전');
      near(M.toGrossAnnualFor(c, 'monthly', gross / 12 / l.unit.scale), gross, 1, c + ' ' + s + ' 월급→세전');
    });
  });
});

test('저장된 급여 상한이 입력 허용 범위(9자리)와 같다', () => {
  assert.ok(/Number\(s\.salary\) >= 0 && Number\(s\.salary\) < 1000000000/.test(uiCode), 'applySaved 상한 1e9');
  assert.strictEqual(/Number\(s\.salary\) < 10000000\b/.test(uiCode), false, '예전 1,000만 상한 남아 있음');
  assert.ok(/\.slice\(0, 9\)/.test(uiCode), '입력 9자리 허용');
});

test('커피 월 횟수 입력창이 다국어 placeholder를 쓴다', () => {
  const m = html.match(/<input id="cupscustom"[^>]*>/);
  assert.ok(m, '#cupscustom 없음');
  assert.ok(/data-i18n-ph="cupsPlaceholder"/.test(m[0]), 'data-i18n-ph 누락');
  CODES.forEach((c) => {
    const v = M.LOCALES[c].t.cupsPlaceholder;
    assert.ok(typeof v === 'string' && v.length > 0, c + ' cupsPlaceholder 없음');
  });
  assert.strictEqual(M.LOCALES.ko.t.cupsPlaceholder, '예: 20');
  const HANGUL = /[\uAC00-\uD7A3\u1100-\u1112\u3131-\u318E]/;
  ['en', 'ja', 'zh', 'ar'].forEach((c) => {
    assert.strictEqual(HANGUL.test(M.LOCALES[c].t.cupsPlaceholder), false, c + ' 한글 남음');
  });
  ['en', 'ja', 'zh', 'ar'].forEach((c) => assert.notStrictEqual(M.LOCALES[c].t.cupsPlaceholder, M.LOCALES.ko.t.cupsPlaceholder, c + ' 한국어와 같음'));
});

test('data-i18n-ph · data-i18n-aria 키가 5개 언어에 모두 있다', () => {
  const gather = (attr) => (html.match(new RegExp('data-i18n-' + attr + '="([^"]+)"', 'g')) || [])
    .map((a) => a.slice(a.indexOf('"') + 1, a.lastIndexOf('"')));
  const keys = gather('ph').concat(gather('aria'));
  assert.ok(keys.length >= 12, '속성 수 ' + keys.length);
  CODES.forEach((c) => {
    keys.forEach((k) => {
      const v = M.LOCALES[c].t[k];
      assert.ok(typeof v === 'string' && v.length > 0, c + ' ' + k + ' 문구 없음');
    });
  });
});

test('애드센스 슬롯 2곳 모두 push 스크립트를 주석으로 준비해 둔다 (README와 일치)', () => {
  const slots = html.match(/data-ad-slot="\d+"/g) || [];
  assert.strictEqual(slots.length, 2, '슬롯 수 ' + slots.length);
  const push = /\(adsbygoogle = window\.adsbygoogle \|\| \[\]\)\.push\(\{\}\);/g;
  assert.strictEqual((html.match(push) || []).length, 2, 'push 호출 수');
  const ins = /<ins class="adsbygoogle"[\s\S]*?<\/ins>/g;
  let m; let found = 0;
  while ((m = ins.exec(html))) {
    const tail = html.slice(m.index + m[0].length, m.index + m[0].length + 400);
    if (/<!--\s*<script>\(adsbygoogle = window\.adsbygoogle \|\| \[\]\)\.push\(\{\}\);<\/script>\s*-->/.test(tail)) found++;
  }
  assert.strictEqual(found, 2, '주석 처리된 push 스크립트 ' + found + '개');
  const readme = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
  assert.ok(/\(adsbygoogle = window\.adsbygoogle \|\| \[\]\)\.push\(\{\}\);<\/script>/.test(readme), 'README에 push 코드 없음');
  assert.ok(/슬롯 A·B/.test(readme), 'README 슬롯 A·B 안내 없음');
});

test('복사 폴백이 실제 성공일 때만 성공 문구를 띄운다', () => {
  assert.ok(/ok = document\.execCommand\('copy'\) === true/.test(uiCode), 'execCommand 반환값 미확인');
  assert.ok(/if \(ok\) done\(\); else fail\(\);/.test(uiCode), '성공/실패 분기 없음');
  assert.ok(/id="copyfall"/.test(html), '복사 실패 안내 없음');
  assert.ok(/id="copysummary"/.test(html), '선택 가능한 요약 텍스트 없음');
});

/* ---------------- 결과 출력 ---------------- */
console.log('Money Clock — inline JS 검증\n' + '='.repeat(56));
lines.forEach((l) => console.log(l));
console.log('\n' + '='.repeat(56));
console.log('PASS ' + pass + ' / FAIL ' + fail + '  (총 ' + (pass + fail) + ')');

// 참고 수치 표
const demo = M.buildModel({ mode: 'annual', salary: 5000, ageGroup: '30대', spendMonthly: 345000 });
const demoActs = M.buildCuts({ youtube: true, ott: true, coffee: true }, { youtube: 14900, ott: 17000, coffee: 90000 });
const demoCut = M.cutsModel(demoActs, M.defaultCuts(demoActs, 3), 0, 121900);
console.log('\n[참고] 30대 · 세전 5,000만원 · 고정비·새는 돈 월 345,000');
console.log('  세후 연봉     : ' + Math.round(demo.takeHome.net).toLocaleString('ko-KR') + '원 (월 ' + Math.round(demo.takeHome.netMonthly).toLocaleString('ko-KR') + '원)');
console.log('  진짜 시급     : ' + Math.round(demo.pure.perHour).toLocaleString('ko-KR') + '원');
console.log('  10년 S&P500   : ' + Math.round(demo.spend.sp500.futureValue).toLocaleString('ko-KR') + '원 → ' + demo.milestone.item);
console.log('  기본 절감(' + demoCut.labels.join('·') + ') : 월 ' + demoCut.monthly.toLocaleString('ko-KR') + '원 → 10년 +' + Math.round(demoCut.fv10).toLocaleString('ko-KR') + '원 (' + M.milestoneFor(demoCut.fv10, '남자').item + '), 10년 적금 ' + Math.round(M.savingsModel(demoCut.monthly, 0.035, 120).total).toLocaleString('ko-KR') + '원');

process.exit(fail === 0 ? 0 : 1);
