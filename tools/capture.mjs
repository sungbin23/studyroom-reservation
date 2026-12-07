/*
 * README용 화면 캡처 스크립트
 *
 * 사용법 (tools 폴더에서):
 *   npm install
 *   npm run capture            // 설치된 Chrome 사용
 *   BROWSER=msedge npm run capture
 *
 * - 저장소 루트를 GitHub Pages와 같은 하위 경로(/studyroom-reservation/)로 띄웁니다.
 * - 390×844 화면, 고해상도 2배(deviceScaleFactor 2)로 docs/images/에 저장합니다.
 * - 시나리오마다 새 브라우저 컨텍스트를 써서 이전 예약·조건이 섞이지 않게 합니다.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'docs', 'images');
const BASE = '/studyroom-reservation/';
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png' };

fs.mkdirSync(OUT, { recursive: true });

function startServer() {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    if (!url.startsWith(BASE)) { res.writeHead(404); res.end(); return; }
    let file = path.join(ROOT, url.slice(BASE.length) || 'index.html');
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); res.end(); return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const TAP_GAP = 450; // 앱의 화면 전환 직후 터치 무시(300ms)보다 길게 쉽니다.

/* ---------- 날짜 고르기: 오늘부터 14일 안에서 요일로 찾습니다 ---------- */
function keyOf(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function nextWeekWednesday() {
  const d = new Date(); d.setHours(12, 0, 0, 0);
  const toNextMonday = ((8 - d.getDay()) % 7) || 7;
  d.setDate(d.getDate() + toNextMonday + 2);
  return keyOf(d);
}
function firstDay(predicate) {
  const d = new Date(); d.setHours(12, 0, 0, 0);
  for (let i = 1; i < 14; i++) { // 오늘은 지난 시간이 빠지므로 내일부터 찾습니다.
    const c = new Date(d); c.setDate(d.getDate() + i);
    if (predicate(c.getDay())) return keyOf(c);
  }
  throw new Error('조건에 맞는 날짜 없음');
}

/* ---------- 화면 조작 ---------- */
async function ready(page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  await wait(200);
}
async function tap(page, selector) {
  await page.locator(selector).first().click();
  await wait(TAP_GAP);
}
async function setPeople(page, n) {
  if ([2, 4, 6].includes(n)) return tap(page, `label:has(input[name="people"][value="${n}"])`);
  let now = Number((await page.locator('#people-value').textContent()).replace(/\D/g, ''));
  while (now < n) { await tap(page, '[data-step="1"]'); now++; }
  while (now > n) { await tap(page, '[data-step="-1"]'); now--; }
}
async function setCondition(page, { people, date, start, hours }) {
  await setPeople(page, people);
  await tap(page, `label:has(input[name="date"][value="${date}"])`);
  const [h, m] = start.split(':').map(Number);
  await tap(page, `label:has(input[name="start"][value="${h * 60 + m}"])`);
  await wait(300); // 다이얼이 멈추고 값이 확정될 때까지
  await tap(page, `label:has(input[name="duration"][value="${hours}"])`);
}
async function shot(page, name) {
  await wait(300);
  const file = path.join(OUT, name);
  await page.screenshot({ path: file });
  console.log('saved', path.relative(ROOT, file));
}

async function main() {
  const server = await startServer();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ channel: process.env.BROWSER || 'chrome' });

  async function newPage() {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      locale: 'ko-KR',
      reducedMotion: 'reduce' // 애니메이션 도중에 찍히지 않게 합니다.
    });
    const page = await context.newPage();
    page.on('pageerror', (e) => console.error('page error:', e.message));
    await page.goto(origin + BASE);
    await ready(page);
    return { page, context };
  }

  const task = { people: 4, date: nextWeekWednesday(), start: '14:00', hours: 2 };
  const weekday = firstDay((d) => d >= 1 && d <= 5);
  const saturday = firstDay((d) => d === 6);

  // 1~5) 대표 과업: 다음 주 수요일 14:00, 4명, 2시간
  {
    const { page, context } = await newPage();
    await shot(page, '01-condition-top.png');

    await setCondition(page, task);
    await page.locator('#sec-time').evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.evaluate(() => window.scrollBy(0, -8));
    await shot(page, '02-condition-dial.png');

    await tap(page, '#btn-find');
    await page.waitForSelector('.room-card');
    await shot(page, '03-room-list.png');

    await tap(page, '[data-book]');
    await page.waitForSelector('#modal-root:not([hidden]) .modal');
    await shot(page, '04-confirm-sheet.png');

    await tap(page, '[data-action="confirm"]');
    await page.waitForFunction(() => { const img = document.querySelector('#qr img'); return img && img.src && img.complete && img.naturalWidth > 0; });
    await page.waitForFunction(() => { const img = document.querySelector('#qr img'); return !img || img.complete; });
    await shot(page, '05-ticket-qr.png');
    await context.close();
  }

  // 6) 빈 방 없음 + 인접 시간 추천: 8명 / 평일 / 15:00 / 1시간
  {
    const { page, context } = await newPage();
    await setCondition(page, { people: 8, date: weekday, start: '15:00', hours: 1 });
    await tap(page, '#btn-find');
    await page.waitForSelector('.alts');
    await shot(page, '06-no-room-alternatives.png');
    await context.close();
  }

  // 7) 근처 시간대까지 만석: 8명 / 토요일 / 15:00 / 1시간
  {
    const { page, context } = await newPage();
    await setCondition(page, { people: 8, date: saturday, start: '15:00', hours: 1 });
    await tap(page, '#btn-find');
    await page.waitForSelector('.none-at-all');
    await shot(page, '07-no-room-all-full.png');
    await context.close();
  }

  // 8) 승인 실패 후 "다시 시도"
  {
    const { page, context } = await newPage();
    await tap(page, 'label.test-toggle');
    await tap(page, '#test-fail');
    await page.evaluate(() => window.scrollTo(0, 0));
    await setCondition(page, task);
    await tap(page, '#btn-find');
    await tap(page, '[data-book]');
    await page.waitForSelector('#modal-root:not([hidden]) .modal');
    await tap(page, '[data-action="confirm"]');
    await page.waitForFunction(() => document.querySelector('#modal-error').textContent.length > 0);
    await shot(page, '08-approval-retry.png');
    await context.close();
  }

  // 9) 테스트 모드로 대표 과업을 끝낸 측정 결과
  {
    const { page, context } = await newPage();
    await tap(page, 'label.test-toggle');
    await page.evaluate(() => window.scrollTo(0, 0));
    await setCondition(page, task);
    await tap(page, '#btn-find');
    await tap(page, '[data-book]');
    await tap(page, '[data-action="confirm"]');
    await page.waitForFunction(() => { const img = document.querySelector('#qr img'); return img && img.src && img.complete && img.naturalWidth > 0; });
    await page.waitForFunction(() => /달성/.test(document.querySelector('#hud').textContent));
    await shot(page, '09-test-mode-result.png');
    console.log('HUD:', (await page.locator('#hud').innerText()).replace(/\s+/g, ' '));
    await context.close();
  }

  await browser.close();
  server.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
