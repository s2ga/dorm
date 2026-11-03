// Trình duyệt đặt múi giờ New York vẫn phải hiện ngày giờ Việt Nam: hôm nay, mốc thao tác của máy chủ (UTC),
// nút "Hôm nay" của lịch. Lịch sử ra / vào đếm theo tổng của máy chủ, báo rõ khi chỉ hiện một phần.
const { chromium } = require('playwright');

const BASE = process.env.TEST_BASE || 'http://localhost:3000';
const PASS = process.env.TEST_ADMIN_PASS;
if (!PASS) { console.error('Thiếu TEST_ADMIN_PASS.'); process.exit(2); }

let fail = 0;
const ok = (t, d, x = '') => { if (d) console.log('  [OK] ' + t); else { fail++; console.log('  [FAIL] ' + t + (x ? ' -- ' + x : '')); } };
const homNayVN = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 1280, height: 900 }, timezoneId: 'America/New_York' });
  await ctx.request.post('/api/auth/login', { data: { username: 'admin', password: PASS } });
  const page = await ctx.newPage();
  const loi = [];
  page.on('pageerror', e => loi.push(String(e)));
  await page.route(/\/api\/logs\?/, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
    rows: [
      { id: 2, student_id: 1, student_name: 'Học Viên Một', type: 'in', date: '2026-11-02', room_id: null, room_name: '302', source: 'admin', note: 'Nhận phòng' },
      { id: 1, student_id: 2, student_name: 'Học Viên Hai', type: 'out', date: '2026-11-01', room_id: null, room_name: '302', source: 'admin', note: 'Trả phòng' },
    ],
    total: 750, page: 1, limit: 500,
  }) }));

  await page.goto('/nhan-tra-phong');
  for (let t = 0; t < 15000; t += 200) {
    if (await page.evaluate(() => !!document.querySelector('#content .panel h2')).catch(() => false)) break;
    await page.waitForTimeout(200);
  }

  console.log('\n-- Múi giờ máy là New York');
  ok('Trình duyệt đúng là đang ở múi giờ New York', await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone) === 'America/New_York');
  const nay = homNayVN();
  ok('today() là hôm nay theo giờ Việt Nam', await page.evaluate(() => today()) === nay, await page.evaluate(() => today()) + ' / ' + nay);
  const hien = await page.evaluate(() => [fmtDate('2026-11-01T20:06:31.696Z'), fmtDT('2026-11-01T20:06:31.696Z'), fmtDate('2026-11-03')]);
  ok('Mốc 20:06 UTC 01/11 hiện ngày 02/11/2026', hien[0] === '02/11/2026', hien[0]);
  ok('Nhật ký thao tác hiện 02/11/2026 · 03:06', hien[1] === '02/11/2026 · 03:06', hien[1]);
  ok('Ngày thuần giữ nguyên', hien[2] === '03/11/2026', hien[2]);

  console.log('\n-- Nút "Hôm nay" của lịch');
  await page.evaluate(() => {
    const o = document.createElement('input'); o.id = 'thuNgay'; document.body.appendChild(o);
    attachDate(o, '');
  });
  await page.click('#thuNgay');
  await page.click('.cal-pop [data-today]');
  const chon = await page.evaluate(() => el('thuNgay').dataset.iso);
  ok('Bấm "Hôm nay" chọn đúng ngày Việt Nam', chon === nay, chon + ' / ' + nay);

  console.log('\n-- Lịch sử ra / vào');
  const tieuDe = (await page.locator('#content .panel h2').first().textContent()) || '';
  ok('Tiêu đề đếm theo tổng của máy chủ', tieuDe.trim() === 'Lịch sử ra / vào (750)', tieuDe);
  const ghiChu = (await page.locator('#content .panel').first().textContent()) || '';
  ok('Báo rõ chỉ đang hiện một phần', /Đang hiện 2 lượt gần nhất trong tổng số 750 lượt/.test(ghiChu), ghiChu.slice(-160));

  ok('Không có lỗi JavaScript', loi.length === 0, loi.join(' | '));
  await browser.close();
  console.log(fail ? `\n==> ${fail} lỗi` : '\n==> Ngày giờ theo giờ Việt Nam chạy đúng');
  process.exit(fail ? 1 : 0);
})();
