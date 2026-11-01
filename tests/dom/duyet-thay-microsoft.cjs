// Duyệt tài khoản Microsoft vào hồ sơ mà tài khoản của hồ sơ đã liên kết Microsoft khác: hộp hỏi nêu rõ
// việc thay, nút "Thay tài khoản Microsoft"; đồng ý thì gửi lại kèm thay_microsoft. Máy chủ giả qua page.route.
const { chromium } = require('playwright');

const BASE = process.env.TEST_BASE || 'http://localhost:3000';
const PASS = process.env.TEST_ADMIN_PASS;
if (!PASS) { console.error('Thiếu TEST_ADMIN_PASS.'); process.exit(2); }

let fail = 0;
const ok = (t, d, x = '') => { if (d) console.log('  [OK] ' + t); else { fail++; console.log('  [FAIL] ' + t + (x ? ' -- ' + x : '')); } };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 1280, height: 900 } });
  await ctx.request.post('/api/auth/login', { data: { username: 'admin', password: PASS } });
  const page = await ctx.newPage();
  const loi = [], gui = [];
  page.on('pageerror', e => loi.push(String(e)));
  await page.route('**/api/admin/users/990078/approve-student', r => {
    const b = r.request().postDataJSON();
    gui.push(b);
    if (!b.thay_microsoft) {
      return r.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({
        conflict: true, needs_merge: true, thay_microsoft: true,
        error: 'Hồ sơ "Sơn Thử" có tài khoản "0900000078" đang đăng nhập bằng Microsoft cu@kaizen.edu.vn. Thay bằng moi@kaizen.edu.vn?',
        account: { id: 990079, username: '0900000078', co_mat_khau: true },
      }) });
    }
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, student_id: 990080, merged_into: 990079, username: '0900000078' }) });
  });

  await page.goto('/');
  for (let t = 0; t < 15000; t += 200) {
    if (await page.evaluate(() => typeof ST !== 'undefined' && !!ST.students && ST.students.length > 0).catch(() => false)) break;
    await page.waitForTimeout(200);
  }
  const moVaDuyet = async () => {
    await page.evaluate(() => {
      window._usrCache = [{ id: 990078, username: 'moi@kaizen.edu.vn', full_name: 'SƠN THỬ', email: 'moi@kaizen.edu.vn', role: 'pending' }];
      duyetTaiKhoanForm(990078);
      el('ap_kind').value = 'student'; apToggle();
      el('ap_hvid').value = String(ST.students[0].id);
    });
    await page.click('#modal [data-act="saveApprove"]');
    await page.waitForSelector('.xn-hop', { timeout: 5000 });
  };

  console.log('\n-- Bấm Hủy ở hộp hỏi');
  await moVaDuyet();
  const cau = (await page.locator('.xn-hop .xn-cau').textContent()) || '';
  ok('Hộp hỏi nêu email Microsoft cũ và mới', cau.includes('cu@kaizen.edu.vn') && cau.includes('moi@kaizen.edu.vn'), cau);
  ok('Hộp hỏi nói rõ Microsoft cũ không vào được nữa', /Microsoft cũ không vào tài khoản này được nữa/.test(cau), cau);
  ok('Nút đồng ý ghi "Thay tài khoản Microsoft"', (await page.locator('.xn-hop [data-xn="1"]').textContent()).trim() === 'Thay tài khoản Microsoft');
  ok('Chỉ có một hộp hỏi (không hỏi gộp thêm lần nữa)', await page.locator('.xn-hop').count() === 1);
  await page.click('.xn-hop [data-xn="0"]');
  await page.waitForTimeout(400);
  ok('Hủy thì không gửi lần hai, hộp Duyệt vẫn mở', gui.length === 1 && await page.evaluate(() => el('overlay').classList.contains('show')), JSON.stringify(gui));
  await page.evaluate(() => closeModalNgay());

  console.log('\n-- Bấm Thay tài khoản Microsoft');
  gui.length = 0;
  await moVaDuyet();
  await page.click('.xn-hop [data-xn="1"]');
  await page.waitForTimeout(800);
  ok('Gửi lần hai kèm merge và thay_microsoft', gui.length === 2 && gui[1].merge === true && gui[1].thay_microsoft === true, JSON.stringify(gui));
  ok('Không hiện thêm hộp hỏi gộp', await page.locator('.xn-hop').count() === 0);
  const toast = (await page.locator('#toast').textContent()) || '';
  ok('Báo đã thay tài khoản Microsoft', /Đã thay tài khoản Microsoft của "0900000078"/.test(toast), toast);
  ok('Hộp Duyệt đã đóng', !(await page.evaluate(() => el('overlay').classList.contains('show'))));

  ok('Không có lỗi JavaScript', loi.length === 0, loi.join(' | '));
  await browser.close();
  console.log(fail ? `\n==> ${fail} lỗi` : '\n==> Duyệt thay tài khoản Microsoft chạy đúng');
  process.exit(fail ? 1 : 0);
})();
