// Phiếu báo tiền phòng: dòng "Ngày sinh" (đọc từ hồ sơ chi tiết vì danh sách không mang ngày sinh) và ghi chú
// tiền cọc. Học viên và phiếu dựng trong bộ nhớ trang, GET hồ sơ chặn bằng page.route — không ghi gì vào CSDL.
const { chromium } = require('playwright');

const BASE = process.env.TEST_BASE || 'http://localhost:3000';
const PASS = process.env.TEST_ADMIN_PASS;
if (!PASS) { console.error('Thiếu TEST_ADMIN_PASS.'); process.exit(2); }

let fail = 0;
const ok = (t, d, x = '') => { if (d) console.log('  [OK] ' + t); else { fail++; console.log('  [FAIL] ' + t + (x ? ' -- ' + x : '')); } };
const ID = 990451;

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 1300, height: 900 } });
  await ctx.request.post('/api/auth/login', { data: { username: 'admin', password: PASS } });
  const page = await ctx.newPage();
  const loi = [];
  page.on('pageerror', e => loi.push(String(e)));

  let traVe = { status: 200, body: { id: ID, name: 'Học viên thử', birth_date: '2004-05-06' } };
  let soLanDoc = 0;
  await page.route(new RegExp(`/api/students/${ID}$`), r => {
    soLanDoc++;
    return r.fulfill({ status: traVe.status, contentType: 'application/json', body: JSON.stringify(traVe.body) });
  });

  await page.goto('/');
  await page.waitForTimeout(3000);
  const moPhieu = async (them = {}) => {
    await page.evaluate(([id, them]) => {
      closeModalNgay();
      document.getElementById('modal').innerHTML = '';
      ST.students = ST.students.filter(s => s.id !== id);
      ST.students.push(Object.assign({ id, name: 'Học viên thử', code: 'HVT01', room_id: null, check_in_date: '2026-11-02' }, them));
      phieuBao({ id: 1, student_id: id, month: curMonth(), room_name: '305', days_stayed: 10, room_charge: 0, electric_charge: 0,
        electric_kwh: 0, water_charge: 0, service_charge: 0, washing_charge: 0, parking_charge: 0, other_charge: 0,
        deposit_charge: 1200000, total: 1200000 });
    }, [ID, them]);
    await page.waitForSelector('#receiptArea .rc-info', { timeout: 10000 });
    return page.evaluate(() => ({
      info: document.querySelector('#receiptArea .rc-info').textContent.replace(/\s+/g, ' ').trim(),
      coc: ([...document.querySelectorAll('#receiptArea tbody tr')].find(tr => /Tiền cọc/.test(tr.textContent)) || {}).textContent || '',
    }));
  };

  console.log('\n-- Ngày sinh');
  let p = await moPhieu();
  ok('Danh sách không có ngày sinh → đọc hồ sơ chi tiết, hiện "Ngày sinh: 06/05/2004"', /Ngày sinh: 06\/05\/2004/.test(p.info) && soLanDoc === 1, `${p.info} · đọc ${soLanDoc} lần`);
  ok('Dòng Ngày sinh nằm ngay sau Họ và tên', /Họ và tên: Học viên thử Ngày sinh: 06\/05\/2004 Phòng:/.test(p.info), p.info);

  traVe = { status: 200, body: { id: ID, name: 'Học viên thử', birth_date: null } };
  p = await moPhieu();
  ok('Hồ sơ chưa có ngày sinh → "Ngày sinh: —"', /Ngày sinh: —/.test(p.info), p.info);

  traVe = { status: 500, body: { error: 'Lỗi thử' } };
  p = await moPhieu();
  ok('Đọc hồ sơ hỏng → phiếu vẫn mở, ngày sinh để "—"', /Ngày sinh: —/.test(p.info), p.info);

  const truoc = soLanDoc;
  p = await moPhieu({ birth_date: '2003-12-31' });
  ok('Bản ghi đã có ngày sinh (hồ sơ đang mở) → dùng luôn, không đọc lại', /Ngày sinh: 31\/12\/2003/.test(p.info) && soLanDoc === truoc, `${p.info} · đọc thêm ${soLanDoc - truoc} lần`);

  console.log('\n-- Tiền cọc');
  ok('Ghi chú tiền cọc: "sẽ hoàn trả nếu trả phòng đúng quy định"', /sẽ hoàn trả nếu trả phòng đúng quy định/.test(p.coc), p.coc.replace(/\s+/g, ' '));
  ok('Không còn câu cũ "nếu không có hư hao"', !/hư hao/.test(p.coc), p.coc.replace(/\s+/g, ' '));

  ok('Không có lỗi JS', loi.length === 0, loi.slice(0, 2).join(' | '));
  await ctx.close(); await browser.close();
  console.log(fail ? `\n==> ${fail} lỗi` : '\n==> Phiếu báo hiện ngày sinh và ghi chú tiền cọc đúng');
  process.exit(fail ? 1 : 0);
})();
