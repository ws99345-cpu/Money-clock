/**
 * Money Clock — 브라우저 실검증 (Playwright + 헤드리스 크롬)
 *
 * 실행: node test/browser.test.js
 *
 * 검증 범위
 *  1) 5개 언어(ko·en·ja·zh·ar) × 폭(320·390·1080) × 3단계: 가로 넘침 0, 콘솔/페이지 오류 0, 단계 이름 잘림 0
 *  2) 언어 누수 0: 비한국어 화면에 한글 0, 영어 화면에 CJK·아랍어 0, 중국어 화면에 가나 0 …
 *  3) 아랍어 RTL: html dir=rtl, 진행 바·마커가 오른쪽에서 채워짐, 1080 공유 카드 렌더
 *  4) 한국어 상호작용 전체: 1→2→3단계, 항목 켜기/금액 수정, 절감 칩, localStorage(v5 + v4/v3/v2/v1 이전), PNG
 *  5) 언어 전환: 헤더 칩·?lang=·저장·언어별 입력값 분리
 *  6) 공유 카드 PNG 5개 언어
 *  7) 미리보기 스크린샷 저장
 */
const { chromium } = require('playwright');
const http = require('http');
const path = require('path');
const fs = require('fs');

const CHROME = process.env.MC_CHROME || '/workspace/work/viz/chromium/chrome-linux/chrome';
const LIB = process.env.MC_LIB || [
  '/workspace/work/viz/root/usr/lib/x86_64-linux-gnu',
  '/workspace/work/viz/root/usr/lib/x86_64-linux-gnu/nss',
  '/workspace/work/viz/root/lib/x86_64-linux-gnu'
].join(':');
const OUT = process.env.MC_OUT || '/workspace/downloads';
const ROOT = path.join(__dirname, '..');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.png': 'image/png', '.js': 'text/javascript',
  '.css': 'text/css', '.txt': 'text/plain', '.xml': 'application/xml'
};

function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let p = decodeURIComponent(req.url.split('?')[0]);
      if (p === '/') p = '/index.html';
      const f = path.normalize(path.join(ROOT, p));
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
        res.writeHead(404); res.end('not found'); return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, url: 'http://127.0.0.1:' + server.address().port + '/index.html' }));
  });
}

const ASSETS = [
  'car-compact', 'car-avante', 'car-sonata', 'car-grandeur', 'car-g80', 'car-benz', 'car-911',
  'bag-coach', 'bag-lv', 'bag-dior', 'bag-chanel', 'bag-hermes', 'bag-collection'
].map((n) => 'assets/' + n + '.png');

const LANGS = [
  { code: 'ko', dir: 'ltr', salary: '5,000', unit: '만원 / 연', total: '121900' },
  { code: 'en', dir: 'ltr', salary: '65', unit: 'k$ / yr', total: '149' },
  { code: 'ja', dir: 'ltr', salary: '450', unit: '万円 / 年', total: '12940' },
  { code: 'zh', dir: 'ltr', salary: '25', unit: '万元 / 年', total: '560' },
  { code: 'ar', dir: 'rtl', salary: '180', unit: 'ألف د.إ / سنة', total: '429' }
];

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const { server, url: URL } = await serve();
  const browser = await chromium.launch({
    executablePath: CHROME,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-crash-reporter', '--disable-gpu'],
    env: { ...process.env, LD_LIBRARY_PATH: LIB }
  });
  const results = [];
  let fails = 0;
  function check(name, ok, detail) {
    results.push((ok ? '  PASS  ' : '  FAIL  ') + name + (detail ? '  — ' + detail : ''));
    if (!ok) fails++;
  }

  async function openPage(lang, width, height, dsf) {
    const ctx = await browser.newContext({ viewport: { width, height: height || 900 }, deviceScaleFactor: dsf || 1 });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
    await page.goto(URL + '?lang=' + lang);
    await page.waitForTimeout(450);
    return { ctx, page, errs };
  }

  // ---------- 1. 5개 언어 × 폭 × 단계 ----------
  for (const L of LANGS) {
    for (const w of [320, 390, 1080]) {
      const { ctx, page, errs } = await openPage(L.code, w, 900, 1);
      await page.evaluate(() => { try { localStorage.clear(); } catch (e) {} });
      await page.goto(URL + '?lang=' + L.code + '&fresh=' + Date.now());
      await page.waitForTimeout(450);
      const meta = await page.evaluate(() => ({
        lang: document.documentElement.lang,
        dir: document.documentElement.dir,
        salary: document.getElementById('salary').value,
        unit: document.getElementById('unit').textContent,
        rows: document.querySelectorAll('.itemrow').length,
        on: document.querySelectorAll('.itemrow[data-on="true"]').length,
        total: document.getElementById('spendtotal').textContent
      }));
      check(L.code + ' · ' + w + 'px 언어/방향', meta.lang === L.code && meta.dir === L.dir, meta.lang + '/' + meta.dir);
      check(L.code + ' · ' + w + 'px 기본 급여·단위·11개 항목', meta.salary === L.salary && meta.unit === L.unit && meta.rows === 11 && meta.on === 3,
        meta.salary + ' / ' + meta.unit + ' / rows ' + meta.rows + ' / on ' + meta.on);

      for (const step of [1, 2, 3]) {
        if (step > 1) { await page.evaluate((s) => window.MoneyApp.goStep(s), step); await page.waitForTimeout(330); }
        const info = await page.evaluate(() => {
          const winW = window.innerWidth;
          const wide = [];
          document.querySelectorAll('body *').forEach((el) => {
            const r = el.getBoundingClientRect();
            if (r.width > 0 && (r.right > winW + 1.5 || r.left < -1.5)) {
              wide.push((el.id ? '#' + el.id : el.tagName.toLowerCase() + '.' + (el.className || '').toString().split(' ')[0]) + ' [' + Math.round(r.left) + '~' + Math.round(r.right) + ']');
            }
          });
          return {
            docW: document.documentElement.scrollWidth, winW,
            wide: wide.slice(0, 6),
            cardW: document.getElementById('sharecard').width,
            hidden: [1, 2, 3].filter((n) => document.getElementById('page-' + n).hidden),
            trunc: [...document.querySelectorAll('.stepbtn .sl')].filter((s) => s.scrollWidth > s.clientWidth + 1).map((s) => s.textContent),
            imgW: document.getElementById('cutimg').naturalWidth,
            clipped: ['impfv', 'impsav', 'impcut', 'cutitem', 'cutgap'].filter((id) => {
              const el = document.getElementById(id);
              return el && el.scrollWidth > el.clientWidth + 1;
            }),
            nums: {
              fv: document.getElementById('impfv').textContent,
              sav: document.getElementById('impsav').textContent,
              cut: document.getElementById('impcut').textContent
            }
          };
        });
        const tag = L.code + ' · ' + w + 'px · ' + step + '단계';
        check(tag + ' 가로 넘침 없음', info.docW <= info.winW + 1 && info.wide.length === 0,
          'scrollWidth=' + info.docW + ' win=' + info.winW + (info.wide.length ? ' 넘침: ' + info.wide.join(', ') : ''));
        check(tag + ' 한 페이지만 보임', info.hidden.length === 2 && info.hidden.indexOf(step) === -1, 'hidden=' + info.hidden.join(','));
        check(tag + ' 단계 이름 잘림 없음', info.trunc.length === 0, info.trunc.join(','));
        check(tag + ' 콘솔·페이지 오류 없음', errs.length === 0, errs.join(' | '));
        if (step === 3) {
          check(tag + ' 카드 캔버스 1080', info.cardW === 1080, 'width=' + info.cardW);
          check(tag + ' 제품 이미지 로드', info.imgW > 0, 'naturalWidth=' + info.imgW);
          check(tag + ' 큰 숫자·항목명 잘림 없음', info.clipped.length === 0, info.clipped.join(',') + ' / ' + JSON.stringify(info.nums));
          check(tag + ' 10년 S&P500·적금 숫자 표시', info.nums.fv.length > 0 && info.nums.sav.length > 0 && info.nums.cut.length > 0, JSON.stringify(info.nums));
        }
      }
      await ctx.close();
    }
  }

  // ---------- 2. 언어 누수 검사 ----------
  const SCRIPT = {
    hangul: /[\uAC00-\uD7A3\u1100-\u1112\u3131-\u318E]/,
    kana: /[\u3040-\u30FF]/,
    cjk: /[\u4E00-\u9FFF]/,
    arabic: /[\u0600-\u06FF]/
  };
  for (const L of LANGS) {
    const { ctx, page, errs } = await openPage(L.code, 390, 900, 2);
    await page.evaluate(() => window.MoneyApp.goStep(3));
    await page.waitForTimeout(500);
    const txt = await page.evaluate(() => {
      const clone = document.body.cloneNode(true);
      const langs = clone.querySelector('#langs'); if (langs) langs.remove();
      const no = clone.querySelector('noscript'); if (no) no.remove();
      clone.querySelectorAll('script,style').forEach((n) => n.remove());
      return clone.innerText;
    });
    const title = await page.title();
    if (L.code !== 'ko') {
      check(L.code + ' 화면에 한글 없음', !SCRIPT.hangul.test(txt) && !SCRIPT.hangul.test(title),
        (txt.match(/[\uAC00-\uD7A3][^\n]{0,20}/g) || []).slice(0, 3).join(' / '));
    }
    if (L.code === 'en') {
      check('en 화면에 CJK·아랍어 없음', !SCRIPT.cjk.test(txt) && !SCRIPT.kana.test(txt) && !SCRIPT.arabic.test(txt),
        (txt.match(/[\u4E00-\u9FFF\u0600-\u06FF][^\n]{0,16}/g) || []).slice(0, 3).join(' / '));
    }
    if (L.code === 'ja') {
      check('ja 화면에 한글·아랍어 없음', !SCRIPT.hangul.test(txt) && !SCRIPT.arabic.test(txt), '');
    }
    if (L.code === 'zh') {
      check('zh 화면에 한글·가나·아랍어 없음', !SCRIPT.hangul.test(txt) && !SCRIPT.kana.test(txt) && !SCRIPT.arabic.test(txt),
        (txt.match(/[\u3040-\u30FF][^\n]{0,16}/g) || []).slice(0, 3).join(' / '));
    }
    if (L.code === 'ar') {
      check('ar 화면에 한글·CJK 없음', !SCRIPT.hangul.test(txt) && !SCRIPT.cjk.test(txt) && !SCRIPT.kana.test(txt),
        (txt.match(/[\u4E00-\u9FFF][^\n]{0,16}/g) || []).slice(0, 3).join(' / '));
    }
    check(L.code + ' 누수 검사 중 오류 없음', errs.length === 0, errs.join(' | '));
    await ctx.close();
  }

  // ---------- 3. RTL 레이아웃 ----------
  {
    const { ctx, page } = await openPage('ar', 390, 900, 2);
    await page.evaluate(() => window.MoneyApp.goStep(3));
    await page.waitForTimeout(500);
    const rtl = await page.evaluate(() => {
      const bar = document.getElementById('cutgauge').querySelector('.milebar');
      const fill = document.getElementById('cutfill');
      const br = bar.getBoundingClientRect(), fr = fill.getBoundingClientRect();
      const nav = document.querySelector('.steps');
      const first = document.querySelector('#tab1').getBoundingClientRect();
      const last = document.querySelector('#tab3').getBoundingClientRect();
      return {
        dir: document.documentElement.dir,
        fillFromRight: Math.abs(fr.right - br.right) < 2 && fr.left > br.left + 2,
        firstTabRight: first.left > last.left,
        overflow: document.documentElement.scrollWidth <= window.innerWidth + 1,
        bodyDir: getComputedStyle(document.body).direction
      };
    });
    check('ar: html dir=rtl · body direction rtl', rtl.dir === 'rtl' && rtl.bodyDir === 'rtl', rtl.dir + '/' + rtl.bodyDir);
    check('ar: 10년 진행 바가 오른쪽에서 채워짐', rtl.fillFromRight, JSON.stringify(rtl));
    check('ar: 1단계 탭이 오른쪽에 (RTL 순서)', rtl.firstTabRight, JSON.stringify(rtl));
    check('ar: 가로 넘침 없음', rtl.overflow);
    await ctx.close();
  }

  // ---------- 4. 한국어 상호작용 ----------
  const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await page.goto(URL + '?lang=ko');
  await page.evaluate(() => localStorage.clear());
  await page.goto(URL + '?lang=ko&fresh=' + Date.now());
  await page.waitForTimeout(700);

  const read = () => page.evaluate(() => ({
    total: document.getElementById('spendtotal').textContent,
    hero: document.getElementById('spendhero').textContent,
    wage: document.getElementById('wage').textContent,
    formula: document.getElementById('wageformula').textContent,
    impcut: document.getElementById('impcut').textContent,
    impsel: document.getElementById('impsel').textContent,
    impfv: document.getElementById('impfv').textContent,
    impsav: document.getElementById('impsav').textContent,
    gap: document.getElementById('cutgap').textContent,
    note: document.getElementById('cutnote').textContent,
    item: document.getElementById('cutitem').textContent,
    imgSrc: document.getElementById('cutimg').getAttribute('src'),
    imgW: document.getElementById('cutimg').naturalWidth,
    rows: document.querySelectorAll('.itemrow').length,
    on: document.querySelectorAll('.itemrow[data-on="true"]').length,
    disabled: document.querySelectorAll('.amtin input:disabled').length,
    step: window.MoneyApp.step(),
    sum: document.getElementById('sumbarTotal').textContent,
    lang: document.documentElement.lang
  }));
  const view = () => page.evaluate(() => ({
    step: window.MoneyApp.step(),
    active: [1, 2, 3].filter((n) => !document.getElementById('page-' + n).hidden),
    tab: document.querySelector('.stepbtn.is-active').getAttribute('data-step'),
    selected: [...document.querySelectorAll('.stepbtn')].map((b) => b.getAttribute('aria-selected')).join(','),
    bar: document.getElementById('tbarfill').style.width,
    hash: location.hash,
    scrollY: window.scrollY
  }));

  const start = await view();
  check('ko: 처음 열면 1단계만 보인다', start.step === 1 && start.active.join(',') === '1' && start.tab === '1', JSON.stringify(start));
  check('ko: 상단 단계 표시 3개 · 1단계 선택', start.selected === 'true,false,false', start.selected);
  check('ko: 진행바 33%', start.bar.indexOf('33.33') === 0, start.bar);
  check('ko: 1단계 입력(연령대·성별·급여) 보임',
    await page.isVisible('#agechips') && await page.isVisible('#genderchips') && await page.isVisible('#salary'));
  check('ko: CTA "다음: 고정비 고르기"', /다음: 고정비 고르기/.test(await page.textContent('#next1')));

  await page.fill('#salary', '');
  await page.waitForTimeout(150);
  await page.click('#next1');
  await page.waitForTimeout(250);
  const warn = await page.evaluate(() => ({
    step: window.MoneyApp.step(),
    warnHidden: document.getElementById('salarywarn').hidden,
    focused: document.activeElement && document.activeElement.id
  }));
  check('ko: 급여 0원이면 2단계로 안 넘어가고 안내', warn.step === 1 && warn.warnHidden === false && warn.focused === 'salary', JSON.stringify(warn));
  await page.fill('#salary', '5000');
  await page.waitForTimeout(200);

  await page.click('#next1');
  await page.waitForTimeout(450);
  const p2 = await view();
  check('ko: 다음 버튼으로 2단계 이동', p2.step === 2 && p2.active.join(',') === '2' && p2.tab === '2', JSON.stringify(p2));
  check('ko: 2단계 맨 위로 스크롤', p2.scrollY === 0, 'scrollY=' + p2.scrollY);
  check('ko: 주소 해시 #step2', p2.hash === '#step2', p2.hash);
  check('ko: 2단계 진행바 66%', p2.bar.indexOf('66.66') === 0, p2.bar);

  const before = await read();
  check('ko: 항목 줄 11개', before.rows === 11, 'rows=' + before.rows);
  check('ko: 기본 켜짐 3개', before.on === 3, 'on=' + before.on);
  check('ko: 꺼진 항목 입력 비활성', before.disabled === before.rows - before.on, 'disabled=' + before.disabled);
  check('ko: 기본 합계 121,900', before.total.replace(/[^0-9]/g, '') === '121900', before.total);
  check('ko: 상단 합계 요약 동일', before.sum.replace(/[^0-9]/g, '') === '121900', before.sum);

  await page.click('.itemrow[data-id="delivery"] .itemtap');
  await page.waitForTimeout(250);
  const live = await read();
  check('ko: 항목 켜면 요약 실시간 (271,900)', live.sum.replace(/[^0-9]/g, '') === '271900', live.sum);
  await page.click('.itemrow[data-id="delivery"] .itemtap');
  await page.waitForTimeout(250);

  await page.click('#next2');
  await page.waitForTimeout(500);
  const p3 = await view();
  check('ko: 결과 보기로 3단계 이동', p3.step === 3 && p3.active.join(',') === '3' && p3.tab === '3', JSON.stringify(p3));
  check('ko: 3단계 진행바 100%', p3.bar.indexOf('100') === 0, p3.bar);
  const results3 = await read();
  check('ko: 결과 카드 제품 이미지 로드', results3.imgW > 0 && /car-compact\.png$/.test(results3.imgSrc), results3.imgSrc);
  check('ko: 10년 S&P500 금액 표시', /만원|억/.test(await page.textContent('#spfv2')), await page.textContent('#spfv2'));
  check('ko: 10년 S&P500·적금 두 숫자', /만원|억/.test(results3.impfv) && /만원|억/.test(results3.impsav), results3.impfv + ' / ' + results3.impsav);
  check('ko: 두 숫자가 적금 < S&P500', (() => {
    const num = (s) => Number(s.replace(/[^0-9]/g, ''));
    return num(results3.impsav) > 0 && num(results3.impfv) > num(results3.impsav);
  })(), results3.impsav + ' < ' + results3.impfv);
  check('ko: 다음 등급 게이지 문구', /아반떼/.test(results3.gap) && /더/.test(results3.gap), results3.gap);
  check('ko: 진짜 시급 카드 유지', /원/.test(results3.wage), results3.wage);
  check('ko: 시급 계산식', /2,080시간/.test(results3.formula) && /세후 연/.test(results3.formula), results3.formula.slice(0, 40));

  const cut0 = await page.evaluate(() => ({
    chips: [...document.querySelectorAll('#cutlist [data-cut]')].map((b) => b.getAttribute('data-cut') + ':' + b.getAttribute('aria-pressed')),
    cut: document.getElementById('impcut').textContent,
    sel: document.getElementById('impsel').textContent,
    item: document.getElementById('cutitem').textContent,
    item2: window.MoneyApp.cardData().ms.item,
    card: (() => { const c = window.MoneyApp.cardData(); return { isCut: c.isCut, monthly: c.monthly, item: c.ms.item, labels: c.cuts.labels, asset: c.ms.asset, sav: c.sav.total }; })(),
    summary: window.MoneyApp.summaryText(),
    hasDiv: /배당/.test(document.body.innerText) || !!document.getElementById('impdiv')
  }));
  check('ko: 절감 칩 3개 모두 선택', cut0.chips.length === 3 && cut0.chips.every((s) => s.endsWith(':true')), cut0.chips.join(' '));
  check('ko: 기본 절감액 76,900원', cut0.cut.replace(/[^0-9]/g, '') === '76900', cut0.cut);
  check('ko: 고른 항목 문구', /커피 절반/.test(cut0.sel) && /OTT/.test(cut0.sel) && /유튜브/.test(cut0.sel), cut0.sel);
  check('ko: 절감액만으로 등급', cut0.item === '중고 경차' && cut0.card.item === '중고 경차', cut0.item);
  check('ko: 배당·월배당 표시가 없다', cut0.hasDiv === false, cut0.hasDiv ? '배당 요소/문구 발견' : '배당 요소 0');
  check('ko: 공유 카드 적금 = 절감액 10년 적금', Math.round(cut0.card.sav) === Math.round(76900 * 120 + 76900 * 0.035 / 12 * (120 * 119 / 2) * (1 - 0.154)), String(cut0.card.sav));
  check('ko: 카드도 절감액 기준', cut0.card.isCut === true && cut0.card.monthly === 76900 && cut0.card.asset === 'assets/car-compact.png', JSON.stringify(cut0.card));
  check('ko: 복사 텍스트에 절감 문구', /이것만 줄이면 \(커피 절반 · OTT · 유튜브\)/.test(cut0.summary), cut0.summary.split('\n')[5] || '');
  check('ko: 복사 텍스트에 적금 줄', /적금/.test(cut0.summary) && !/배당/.test(cut0.summary), cut0.summary.split('\n')[6] || '');

  await page.click('#cutlist [data-cut="cut-youtube"]');
  await page.waitForTimeout(250);
  const cutOff = await page.evaluate(() => ({
    cut: document.getElementById('impcut').textContent,
    pressed: document.querySelector('#cutlist [data-cut="cut-youtube"]').getAttribute('aria-pressed'),
    card: window.MoneyApp.cardData().monthly
  }));
  check('ko: 칩 끄면 그 항목만 빠짐 (62,000)', cutOff.pressed === 'false' && cutOff.cut.replace(/[^0-9]/g, '') === '62000', cutOff.cut);
  check('ko: 카드 절감액도 변경', cutOff.card === 62000, String(cutOff.card));
  await page.click('#cutlist [data-cut="cut-youtube"]');
  await page.waitForTimeout(200);

  const cutCustom = await page.$('#cutcustom');
  await cutCustom.click(); await cutCustom.fill(''); await cutCustom.type('30000', { delay: 8 });
  await page.waitForTimeout(300);
  check('ko: 직접 입력 더해짐 (106,900)', (await read()).impcut.replace(/[^0-9]/g, '') === '106900', (await read()).impcut);
  await cutCustom.click(); await cutCustom.fill('');
  await page.waitForTimeout(250);

  // 적금 금리 선택 → 두 번째 숫자·주석·저장값
  const savBefore = await page.evaluate(() => document.getElementById('impsav').textContent);
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('#savrates .chip')].find((x) => x.textContent.trim() === '4%');
    if (b) b.click();
  });
  await page.waitForTimeout(300);
  const savAfter = await page.evaluate(() => ({
    txt: document.getElementById('impsav').textContent,
    note: document.getElementById('impsavnote').textContent,
    rate: window.MoneyApp.cardData().sav.rate,
    fv: document.getElementById('impfv').textContent,
    pressed: [...document.querySelectorAll('#savrates .chip')].filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent.trim()),
    stored: (localStorage.getItem('moneyClock.v5') || '').indexOf('"savingsRate":0.04') !== -1
  }));
  check('ko: 적금 금리 4% 선택 → 적금 금액만 커지고 주석도 바뀐다',
    Number(savAfter.txt.replace(/[^0-9]/g, '')) > Number(savBefore.replace(/[^0-9]/g, '')) && savAfter.rate === 0.04 && /4%/.test(savAfter.note),
    savBefore + ' → ' + savAfter.txt + ' / ' + savAfter.note);
  check('ko: 적금 금리 칩 선택 표시·저장', savAfter.pressed.join(',') === '4%' && savAfter.stored, savAfter.pressed.join(',') + ' stored=' + savAfter.stored);
  check('ko: 금리를 올려도 S&P500 숫자는 그대로', savAfter.fv === results3.impfv, savAfter.fv + ' vs ' + results3.impfv);

  const imgs = await page.evaluate((list) => Promise.all(list.map((src) => new Promise((resolve) => {
    const im = new Image();
    im.onload = () => resolve({ src, ok: im.naturalWidth > 0 });
    im.onerror = () => resolve({ src, ok: false });
    im.src = src;
  }))), ASSETS);
  check('ko: 13개 제품 이미지 모두 로드', imgs.every((i) => i.ok), imgs.filter((i) => !i.ok).map((b) => b.src).join(',') || imgs.length + '장');

  await page.evaluate(() => window.scrollTo(0, 1200));
  await page.waitForTimeout(150);
  await page.click('#tab1');
  await page.waitForTimeout(500);
  const jump1 = await view();
  check('ko: 탭으로 1단계 이동', jump1.step === 1 && jump1.active.join(',') === '1', JSON.stringify(jump1));
  check('ko: 탭 이동 시 맨 위로', jump1.scrollY === 0);

  await page.click('#genderchips button:nth-child(2)');
  await page.waitForTimeout(250);
  await page.click('#tab3');
  await page.waitForTimeout(700);
  const female = await read();
  check('ko: 여자 전환 시 명품백', /bag-/.test(female.imgSrc) && female.imgW > 0, female.imgSrc);
  check('ko: 여자 전환 시 명품백 이름', /코치|루이비통|디올|샤넬|에르메스/.test(female.item), female.item);

  await page.click('#back3');
  await page.waitForTimeout(450);
  check('ko: "고정비 다시 고치기"가 2단계로', (await view()).step === 2);

  await page.click('.itemrow[data-id="rent"] .itemtap');
  await page.waitForTimeout(250);
  const afterRent = await read();
  check('ko: 월세 켜면 671,900', afterRent.total.replace(/,/g, '').indexOf('671900') !== -1, afterRent.total);
  check('ko: 진짜 시급 내려감', parseInt(afterRent.wage.replace(/[^0-9]/g, '')) < parseInt(before.wage.replace(/[^0-9]/g, '')), before.wage + ' → ' + afterRent.wage);

  const rentInput = await page.$('.itemrow[data-id="rent"] .amtin input');
  await rentInput.click(); await rentInput.fill(''); await rentInput.type('700000', { delay: 8 });
  await page.waitForTimeout(300);
  const afterEdit = await read();
  check('ko: 금액 직접 수정 (821,900)', afterEdit.total.replace(/,/g, '').indexOf('821900') !== -1, afterEdit.total);
  check('ko: 수정 금액이 시급에 반영', afterEdit.wage !== afterRent.wage);

  await page.click('.itemrow[data-id="telecom"] .itemtap');
  const telInput = await page.$('.itemrow[data-id="telecom"] .amtin input');
  await telInput.click(); await telInput.fill(''); await telInput.type('30000', { delay: 8 });
  await page.waitForTimeout(300);
  const afterTel = await read();
  check('ko: 통신비 30,000 반영 (851,900)', afterTel.total.replace(/,/g, '').indexOf('851900') !== -1, afterTel.total);
  check('ko: 시급 계산식에 같은 합계', /851,900/.test(afterTel.formula), afterTel.formula);

  await page.click('.itemrow[data-id="coffee"] .itemtap');
  await page.waitForTimeout(150);
  await page.click('.itemrow[data-id="coffee"] .itemtap');
  await page.waitForTimeout(200);
  const cup = await page.$('#cupcustom');
  await cup.click(); await cup.fill(''); await cup.type('2000', { delay: 8 });
  const cups = await page.$('#cupscustom');
  await cups.click(); await cups.fill(''); await cups.type('10', { delay: 8 });
  await page.waitForTimeout(300);
  check('ko: 커피 2,000 × 10 = 20,000 반영 (781,900)', (await read()).total.replace(/,/g, '').indexOf('781900') !== -1, (await read()).total);

  await page.click('#next2');
  await page.waitForTimeout(450);
  const cutBefore2 = await read();
  await page.click('#cutlist [data-cut="cut-coffee"]');
  await page.waitForTimeout(250);
  const afterImp = await read();
  check('ko: 커피 금액 수정 뒤 절반만큼 감소',
    Number(afterImp.impcut.replace(/[^0-9]/g, '')) === Number(cutBefore2.impcut.replace(/[^0-9]/g, '')) - 10000,
    cutBefore2.impcut + ' → ' + afterImp.impcut);
  await page.click('#cutlist [data-cut="cut-coffee"]');
  await page.waitForTimeout(200);

  const stored = await page.evaluate(() => localStorage.getItem('moneyClock.v5'));
  check('ko: localStorage v5 저장 (언어·언어별 데이터)', !!stored && stored.indexOf('"lang":"ko"') !== -1 && stored.indexOf('"rent"') !== -1, (stored || '').slice(0, 90));
  const beforeReload = await read();
  await page.goto(URL + '?again=' + Date.now());
  await page.waitForTimeout(700);
  const reloaded = await read();
  check('ko: 재방문 시 금액 유지', reloaded.total === beforeReload.total, reloaded.total + ' vs ' + beforeReload.total);
  check('ko: 재방문 시 1단계부터', reloaded.step === 1, 'step=' + reloaded.step);
  check('ko: 재방문 시 언어 유지', reloaded.lang === 'ko', reloaded.lang);

  // v4 → v5
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('moneyClock.v4', JSON.stringify({
      v: 4, ageGroup: '30대', exactAge: '', mode: 'annual', salary: 5000, gender: '남자',
      itemsOn: { youtube: true, ott: true, coffee: true, rent: true },
      itemsAmt: { youtube: 14900, ott: 17000, coffee: 90000, rent: 550000 },
      coffeeCup: 4500, coffeeCups: 20, savingsRate: 0.035, cutsCustom: 0
    }));
  });
  await page.goto(URL + '?v4=' + Date.now());
  await page.waitForTimeout(700);
  const v4 = await page.evaluate(() => ({
    total: document.getElementById('spendtotal').textContent,
    saved: !!localStorage.getItem('moneyClock.v5')
  }));
  check('ko: v4 저장값이 v5로 이전', v4.saved, 'v5 키 생성');
  check('ko: v4 합계 유지 (671,900)', v4.total.replace(/,/g, '').indexOf('671900') !== -1, v4.total);

  // v2 기타 병합
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('moneyClock.v2', JSON.stringify({
      v: 2, ageGroup: '30대', mode: 'annual', salary: 5000, gender: '남자',
      itemsOn: { youtube: true, ott: true, coffee: true, extraLeak: true, rent: true, extraFixed: true },
      itemsAmt: { youtube: 14900, ott: 17000, delivery: 150000, extraLeak: 20000, rent: 550000, extraFixed: 10000 },
      coffeeCup: 4500, coffeeCups: 20, savingsRate: 0.035, impactPct: 0.2
    }));
  });
  await page.goto(URL + '?v2=' + Date.now());
  await page.waitForTimeout(700);
  const v2 = await page.evaluate(() => ({
    total: document.getElementById('spendtotal').textContent,
    extraOn: document.querySelector('.itemrow[data-id="extra"]').getAttribute('data-on'),
    extraVal: document.querySelector('.itemrow[data-id="extra"] .amtin input').value
  }));
  check('ko: v2 기타 30,000 병합', v2.extraOn === 'true' && v2.extraVal.replace(/,/g, '') === '30000', v2.extraVal);
  check('ko: v2 합계 유지 (701,900)', v2.total.replace(/,/g, '').indexOf('701900') !== -1, v2.total);

  // v1 → v5
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('moneyClock.v1', JSON.stringify({
      ageGroup: '20대', mode: 'annual', salary: 4000, gender: '여자',
      leaks: { youtube: true, ott: false, coupang: true, coffee: true, ai: false, delivery: false, telecom: false },
      customLeak: 50000, coffeeCup: 3000, coffeeCups: 20, savingsRate: 0.04
    }));
  });
  await page.goto(URL + '?v1=' + Date.now());
  await page.waitForTimeout(700);
  const v1 = await page.evaluate(() => ({
    total: document.getElementById('spendtotal').textContent,
    img: document.getElementById('cutimg').getAttribute('src') || '',
    item: document.getElementById('cutitem').textContent
  }));
  check('ko: v1 합병 (132,790)', v1.total.replace(/,/g, '').indexOf('132790') !== -1, v1.total);
  check('ko: v1 성별 유지 (명품백)', /bag-/.test(v1.img) && /코치|루이비통|디올|샤넬|에르메스/.test(v1.item), v1.img + ' / ' + v1.item);

  // ---------- 5. 언어 전환 ----------
  await page.evaluate(() => localStorage.clear());
  await page.goto(URL + '?lang=ko&switch=' + Date.now());
  await page.waitForTimeout(600);
  await page.click('.langbtn[data-lang="en"]');
  await page.waitForTimeout(500);
  const sw = await page.evaluate(() => ({
    lang: document.documentElement.lang, dir: document.documentElement.dir,
    title: document.title,
    salary: document.getElementById('salary').value,
    unit: document.getElementById('unit').textContent,
    tab1: document.querySelector('#tab1 .sl').textContent,
    pressed: document.querySelector('.langbtn[data-lang="en"]').getAttribute('aria-pressed'),
    href: location.search
  }));
  check('전환: 영어 UI·급여 기본값·단위', sw.lang === 'en' && sw.salary === '65' && sw.unit === 'k$ / yr' && /My info/.test(sw.tab1), JSON.stringify(sw));
  check('전환: 영어 버튼 선택 표시', sw.pressed === 'true');
  check('전환: 제목도 영어', /Money Leak Clock/.test(sw.title), sw.title);

  await page.click('.langbtn[data-lang="ko"]');
  await page.waitForTimeout(400);
  const back = await page.evaluate(() => ({ lang: document.documentElement.lang, salary: document.getElementById('salary').value, unit: document.getElementById('unit').textContent }));
  check('전환: 한국어로 돌아오면 한국어 입력값 유지', back.lang === 'ko' && back.salary === '5,000' && back.unit === '만원 / 연', JSON.stringify(back));

  await page.click('.langbtn[data-lang="ar"]');
  await page.waitForTimeout(400);
  const ar = await page.evaluate(() => ({ lang: document.documentElement.lang, dir: document.documentElement.dir, salary: document.getElementById('salary').value }));
  check('전환: 아랍어 RTL + 현지 기본값', ar.lang === 'ar' && ar.dir === 'rtl' && ar.salary === '180', JSON.stringify(ar));

  await page.goto(URL + '?again=' + Date.now());
  await page.waitForTimeout(600);
  const persisted = await page.evaluate(() => ({ lang: document.documentElement.lang, dir: document.documentElement.dir }));
  check('전환: 다시 열어도 언어 유지(?lang 없이)', persisted.lang === 'ar' && persisted.dir === 'rtl', JSON.stringify(persisted));

  // 3단계에서 언어를 바꿔도 단계·레이아웃·카드가 유지된다
  await page.goto(URL + '?lang=ko&mid=' + Date.now());
  await page.evaluate(() => localStorage.clear());
  await page.goto(URL + '?lang=ko&mid2=' + Date.now());
  await page.waitForTimeout(500);
  await page.evaluate(() => window.MoneyApp.goStep(3));
  await page.waitForTimeout(600);
  await page.click('.langbtn[data-lang="ar"]');
  await page.waitForTimeout(700);
  const mid = await page.evaluate(() => ({
    step: window.MoneyApp.step(),
    lang: document.documentElement.lang,
    dir: document.documentElement.dir,
    overflow: document.documentElement.scrollWidth <= window.innerWidth + 1,
    card: window.MoneyApp.cardData().monthly,
    wage: document.getElementById('wage').textContent
  }));
  check('전환: 3단계에서 아랍어로 바꿔도 3단계 유지', mid.step === 3 && mid.lang === 'ar' && mid.dir === 'rtl', JSON.stringify(mid));
  check('전환: 바꾼 뒤에도 넘침 없음·카드 값 유지', mid.overflow && mid.card > 0 && /د\.إ/.test(mid.wage), mid.wage);

  await page.goto(URL + '?lang=ja&override=' + Date.now());
  await page.waitForTimeout(500);
  const override = await page.evaluate(() => ({ lang: document.documentElement.lang, salary: document.getElementById('salary').value }));
  check('전환: ?lang=ja 가 저장 언어를 덮어씀', override.lang === 'ja' && override.salary === '450', JSON.stringify(override));

  // ---------- 5-2. 회귀: 급여 모드 왕복 · 고액 급여 저장/복원 ----------
  {
    const rc = await browser.newContext({ viewport: { width: 390, height: 900 }, deviceScaleFactor: 2 });
    const rp = await rc.newPage();
    await rp.goto(URL + '?lang=ko');
    await rp.evaluate(() => localStorage.clear());
    await rp.goto(URL + '?lang=ko&reg=' + Date.now());
    await rp.waitForTimeout(600);
    const sal = () => rp.evaluate(() => ({
      val: document.getElementById('salary').value,
      mode: (document.querySelector('#seg button[aria-pressed="true"]') || {}).getAttribute
        ? document.querySelector('#seg button[aria-pressed="true"]').getAttribute('data-mode') : '',
      gross: window.MoneyApp.getModel().gross
    }));
    const trace = [];
    await rp.fill('#salary', '5000');
    await rp.waitForTimeout(200);
    let s = await sal(); trace.push('연봉 ' + s.val);
    await rp.click('#seg button[data-mode="monthly"]');
    await rp.waitForTimeout(200);
    s = await sal(); trace.push('월급 ' + s.val);
    const monthlyShown = s.val;
    await rp.click('#seg button[data-mode="netMonthly"]');
    await rp.waitForTimeout(250);
    s = await sal(); trace.push('실수령 ' + s.val);
    await rp.click('#seg button[data-mode="annual"]');
    await rp.waitForTimeout(250);
    const back1 = await sal(); trace.push('연봉 ' + back1.val);
    check('회귀: 급여 모드 왕복(연봉→월급→실수령→연봉)이 5,000 그대로',
      back1.val === '5,000' && Math.abs(back1.gross - 50000000) < 2, trace.join(' → ') + ' / gross ' + back1.gross);
    check('회귀: 월급(세전) 모드 표시 417', monthlyShown === '417', monthlyShown);
    for (let i = 0; i < 5; i++) {
      await rp.click('#seg button[data-mode="monthly"]');
      await rp.click('#seg button[data-mode="netMonthly"]');
      await rp.click('#seg button[data-mode="annual"]');
    }
    await rp.waitForTimeout(300);
    const back5 = await sal();
    check('회귀: 모드 5회 추가 왕복에도 세전 연봉 불변',
      back5.val === '5,000' && Math.abs(back5.gross - 50000000) < 2, back5.val + ' / gross ' + back5.gross);
    await rp.fill('#salary', '12345678');
    await rp.waitForTimeout(300);
    const rawSaved = await rp.evaluate(() => localStorage.getItem('moneyClock.v5') || '');
    await rp.goto(URL + '?lang=ko&hi=' + Date.now());
    await rp.waitForTimeout(700);
    const hi = await sal();
    check('회귀: 9자리 급여가 localStorage에 저장됨', /"salary":12345678/.test(rawSaved), rawSaved.slice(0, 70));
    check('회귀: 새로고침 뒤에도 12,345,678 복원 (기본 5,000 아님)',
      hi.val === '12,345,678' && hi.gross === 123456780000, hi.val + ' / gross ' + hi.gross);
    await rc.close();
  }

  // ---------- 5-3. 회귀: 커피 월 횟수 · 요약카드 aria 다국어 ----------
  for (const L of LANGS) {
    const o = await openPage(L.code, 390, 900, 2);
    await o.page.waitForTimeout(300);
    const cups = await o.page.evaluate(() => {
      const el = document.getElementById('cupscustom');
      return {
        ph: el.getAttribute('placeholder') || '',
        key: el.getAttribute('data-i18n-ph') || '',
        sumAria: document.querySelector('.sumcard').getAttribute('aria-label') || '',
        adAria: document.querySelector('.adslot').getAttribute('aria-label') || ''
      };
    });
    const hangul = /[\uAC00-\uD7A3]/;
    check(L.code + ': 커피 월 횟수 placeholder가 언어별로 번역됨',
      cups.key === 'cupsPlaceholder' && cups.ph.length > 0 && (L.code === 'ko' ? cups.ph === '예: 20' : !hangul.test(cups.ph)),
      L.code + ' "' + cups.ph + '"');
    check(L.code + ': 요약카드·광고 aria-label도 번역됨',
      cups.sumAria.length > 0 && cups.adAria.length > 0 && (L.code === 'ko' ? true : !hangul.test(cups.sumAria + cups.adAria)),
      cups.sumAria + ' / ' + cups.adAria);
    await o.ctx.close();
  }

  // ---------- 5-4. 회귀: 복사 실패 처리 ----------
  {
    const mk = async (ret) => {
      const c = await browser.newContext({ viewport: { width: 390, height: 900 }, deviceScaleFactor: 2 });
      await c.addInitScript((v) => {
        try { Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }); } catch (e) {}
        document.execCommand = function () { return v; };
      }, ret);
      const p = await c.newPage();
      await p.goto(URL + '?lang=ko&copy=' + ret + '&t=' + Date.now());
      await p.waitForTimeout(600);
      await p.evaluate(() => window.MoneyApp.goStep(3));
      await p.waitForTimeout(500);
      await p.click('#copy');
      await p.waitForTimeout(250);
      const r = await p.evaluate(() => ({
        btn: document.getElementById('copy').textContent,
        hidden: document.getElementById('copyfall').hidden,
        open: document.getElementById('copyfall').open,
        text: (document.getElementById('copysummary').textContent || '').slice(0, 30)
      }));
      await c.close();
      return r;
    };
    const bad = await mk(false);
    check('회귀: 복사 실패 시 "복사됨"을 띄우지 않는다', !/복사됨/.test(bad.btn), bad.btn);
    check('회귀: 복사 실패 시 선택 가능한 요약문을 펼친다',
      bad.hidden === false && bad.open === true && bad.text.length > 10, JSON.stringify(bad));
    const good = await mk(true);
    check('회귀: 복사 성공일 때만 "복사됨 ✓"', /복사됨/.test(good.btn) && good.hidden === true, JSON.stringify(good));
  }

  // ---------- 6. 공유 카드 PNG (5개 언어) ----------
  const cardStats = {};
  for (const L of LANGS) {
    await page.goto(URL + '?lang=' + L.code + '&card=' + Date.now());
    await page.waitForTimeout(500);
    await page.evaluate(() => window.MoneyApp.goStep(3));
    await page.waitForTimeout(700);
    await page.evaluate(() => window.MoneyApp.drawCard());
    await page.waitForTimeout(250);
    const png = await page.evaluate(() => {
      const c = document.getElementById('sharecard');
      const cx = c.getContext('2d');
      const d = cx.getImageData(0, 0, 1080, 1080).data;
      const set = new Set(); let sum = 0;
      for (let i = 0; i < d.length; i += 4) {
        set.add((d[i] >> 3) + ',' + (d[i + 1] >> 3) + ',' + (d[i + 2] >> 3));
        sum += d[i] + d[i + 1] + d[i + 2];
      }
      const url = c.toDataURL('image/png');
      return { len: url.length, head: url.slice(0, 22), colors: set.size, sum, w: c.width, h: c.height, url };
    });
    cardStats[L.code] = png;
    cardStats[L.code].actual = Math.round(png.len * 0.75 / 1024);
    check(L.code + ': 1080×1080 PNG 카드', png.w === 1080 && png.h === 1080 && png.len > 60000 && png.head.indexOf('data:image/png') === 0, png.actual + 'KB');
    check(L.code + ': 카드에 글자·이미지가 그려짐', png.colors > 400, png.colors + ' colors');
  }

  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 5000 }).catch(() => null),
    page.click('#download')
  ]);
  check('ko: PNG 저장 버튼이 파일 생성', !!download && /\.png$/.test(download.suggestedFilename()), download ? download.suggestedFilename() : 'no download');
  check('ko: 상호작용 중 오류 없음', errs.length === 0, errs.join(' | '));

  // ---------- 7. 미리보기 · 샘플 저장 ----------
  function storePayload(code, extra) {
    const salary = code === 'ko' ? 5000 : code === 'en' ? 85 : code === 'ja' ? 550 : code === 'zh' ? 40 : 240;
    const blocks = {
      ko: {
        ageGroup: '30s', exactAge: '', mode: 'annual', salary: salary, gender: 'male',
        itemsOn: { youtube: true, ott: true, coupang: false, ai: false, coffee: true, delivery: true, telecom: true, transport: true, insurance: true, rent: false, extra: false },
        itemsAmt: { youtube: 14900, ott: 17000, coupang: 7890, ai: 29000, coffee: 90000, delivery: 120000, telecom: 50000, transport: 100000, insurance: 120000, rent: 550000, extra: 0 },
        coffeeCup: 4500, coffeeCups: 20, savingsRate: 0.035, cutsCustom: 0
      },
      en: {
        ageGroup: '30s', exactAge: '', mode: 'annual', salary: salary, gender: 'male',
        itemsOn: { youtube: true, ott: true, coupang: false, ai: false, coffee: true, delivery: true, telecom: true, transport: true, insurance: true, rent: true, extra: false },
        itemsAmt: { youtube: 14, ott: 15, coupang: 15, ai: 20, coffee: 120, delivery: 180, telecom: 65, transport: 160, insurance: 180, rent: 1600, extra: 0 },
        coffeeCup: 6, coffeeCups: 20, savingsRate: 0.045, cutsCustom: 0
      },
      ja: {
        ageGroup: '30s', exactAge: '', mode: 'annual', salary: salary, gender: 'male',
        itemsOn: { youtube: true, ott: true, coupang: false, ai: false, coffee: true, delivery: true, telecom: true, transport: true, insurance: true, rent: true, extra: false },
        itemsAmt: { youtube: 1450, ott: 1490, coupang: 600, ai: 3000, coffee: 10000, delivery: 12000, telecom: 5000, transport: 12000, insurance: 8000, rent: 80000, extra: 0 },
        coffeeCup: 500, coffeeCups: 20, savingsRate: 0.003, cutsCustom: 0
      },
      zh: {
        ageGroup: '30s', exactAge: '', mode: 'annual', salary: salary, gender: 'male',
        itemsOn: { youtube: true, ott: true, coupang: false, ai: false, coffee: true, delivery: true, telecom: true, transport: true, insurance: true, rent: true, extra: false },
        itemsAmt: { youtube: 25, ott: 35, coupang: 8, ai: 140, coffee: 500, delivery: 600, telecom: 80, transport: 300, insurance: 300, rent: 3500, extra: 0 },
        coffeeCup: 25, coffeeCups: 20, savingsRate: 0.015, cutsCustom: 0
      },
      ar: {
        ageGroup: '30s', exactAge: '', mode: 'annual', salary: salary, gender: 'male',
        itemsOn: { youtube: true, ott: true, coupang: false, ai: false, coffee: true, delivery: true, telecom: true, transport: true, insurance: true, rent: true, extra: false },
        itemsAmt: { youtube: 24, ott: 45, coupang: 20, ai: 75, coffee: 360, delivery: 400, telecom: 150, transport: 250, insurance: 200, rent: 3500, extra: 0 },
        coffeeCup: 18, coffeeCups: 20, savingsRate: 0.04, cutsCustom: 0
      }
    };
    if (extra && extra.gender) blocks[code].gender = extra.gender;
    return { v: 5, lang: code, data: blocks };
  }

  async function shot(code, opts) {
    const c = await browser.newContext({ viewport: { width: opts.width || 390, height: opts.height || 900 }, deviceScaleFactor: opts.dsf || 2 });
    const p = await c.newPage();
    await p.goto(URL);
    await p.evaluate((payload) => localStorage.setItem('moneyClock.v5', JSON.stringify(payload)), storePayload(code, opts));
    const q = '?lang=' + code + '#step' + (opts.step || 1);
    await p.goto(URL + q);
    await p.waitForTimeout(900);
    if (opts.step === 3) {
      await p.waitForFunction(() => {
        const im = document.getElementById('cutimg');
        return im && im.complete && im.naturalWidth > 0;
      }, null, { timeout: 5000 }).catch(() => {});
      await p.waitForTimeout(500);
    }
    return { c, p };
  }

  // 한국어: 1·2·3단계 + 데스크톱 + 전체
  {
    const s1 = await shot('ko', { step: 1, width: 390, height: 880 });
    await s1.p.evaluate(() => window.scrollTo(0, 0));
    await s1.p.waitForTimeout(250);
    await s1.p.screenshot({ path: OUT + '/money_clock_step1.png' });
    await s1.p.setViewportSize({ width: 390, height: 1210 });
    await s1.p.click('#next1');
    await s1.p.waitForTimeout(600);
    await s1.p.screenshot({ path: OUT + '/money_clock_step2.png' });
    await s1.p.setViewportSize({ width: 390, height: 900 });
    await s1.p.click('#next2');
    await s1.p.waitForFunction(() => {
      const im = document.getElementById('cutimg');
      return im && im.complete && im.naturalWidth > 0;
    }, null, { timeout: 5000 }).catch(() => {});
    await s1.p.waitForTimeout(700);
    await s1.p.setViewportSize({ width: 390, height: 1160 });
    await s1.p.waitForTimeout(400);
    await s1.p.screenshot({ path: OUT + '/money_clock_preview_results.png' });
    await s1.c.close();
  }
  {
    const s2 = await shot('ko', { step: 3, width: 1100, height: 1250, dsf: 1.5 });
    await s2.p.evaluate(() => window.scrollTo(0, 0));
    await s2.p.waitForTimeout(300);
    await s2.p.screenshot({ path: OUT + '/money_clock_preview_desktop_results.png' });
    await s2.p.goto(URL + '?lang=ko');
    await s2.p.waitForTimeout(600);
    await s2.p.screenshot({ path: OUT + '/money_clock_preview_desktop.png' });
    await s2.c.close();
  }
  {
    const s3 = await shot('ko', { step: 3, width: 390, height: 900, dsf: 1 });
    await s3.p.screenshot({ path: OUT + '/money_clock_page3_full.png', fullPage: true });
    await s3.c.close();
  }
  // 영어 · 일본어 · 중국어 · 아랍어 화면
  for (const [code, file] of [['en', 'money_clock_en.png'], ['ja', 'money_clock_ja.png'], ['zh', 'money_clock_zh.png'], ['ar', 'money_clock_ar.png']]) {
    const s = await shot(code, { step: 1, width: 390, height: 940 });
    await s.p.evaluate(() => window.scrollTo(0, 0));
    await s.p.waitForTimeout(250);
    await s.p.screenshot({ path: OUT + '/' + file });
    await s.c.close();
  }
  // 결과 화면 (영어·아랍어)
  for (const [code, file] of [['en', 'money_clock_en_results.png'], ['ar', 'money_clock_ar_results.png']]) {
    const s = await shot(code, { step: 3, width: 390, height: 1160 });
    await s.p.screenshot({ path: OUT + '/' + file });
    await s.c.close();
  }
  // 공유 카드 샘플 (ko 남/여, en, ja, ar)
  for (const [code, gender, file] of [['ko', 'male', 'money_clock_share_card_sample.png'], ['ko', 'female', 'money_clock_share_card_sample_female.png'],
    ['en', 'male', 'money_clock_share_en.png'], ['ja', 'male', 'money_clock_share_ja.png'], ['ar', 'male', 'money_clock_share_ar.png']]) {
    const s = await shot(code, { step: 3, width: 390, height: 900, dsf: 1, gender: gender });
    await s.p.waitForTimeout(400);
    const dataUrl = await s.p.evaluate(() => document.getElementById('sharecard').toDataURL('image/png'));
    fs.writeFileSync(OUT + '/' + file, Buffer.from(dataUrl.split(',')[1], 'base64'));
    await s.c.close();
  }
  // 휴대폰 첫 화면 (ko 남/여)
  for (const [gender, file] of [['male', 'money_clock_preview_mobile.png'], ['female', 'money_clock_preview_mobile_female.png']]) {
    const s = await shot('ko', { step: 1, width: 390, height: 900, dsf: 1, gender: gender });
    await s.p.evaluate(() => window.scrollTo(0, 0));
    await s.p.waitForTimeout(200);
    await s.p.screenshot({ path: OUT + '/' + file });
    await s.c.close();
  }

  await ctx.close();
  console.log(results.join('\n'));
  console.log('\n' + (fails === 0 ? 'ALL BROWSER CHECKS PASS' : fails + ' CHECK(S) FAILED'));
  await browser.close();
  server.close();
  process.exit(fails === 0 ? 0 : 1);
})();
