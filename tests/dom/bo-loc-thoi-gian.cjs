// Bộ lọc thời gian dùng chung (ui.js locTG): nút chọn nhanh, ‹ › lùi/tiến đúng độ dài kỳ, hiện rõ khoảng đang lọc,
// tùy chỉnh chặn Từ sau Đến, nhớ lựa chọn theo màn sau khi tải lại. Trình duyệt đặt múi giờ New York để chắc mọi
// khoảng tính theo giờ Việt Nam. Lịch sử ra / vào và nhật ký thao tác trả dữ liệu giả qua page.route.
const { chromium } = require('playwright');

const BASE = process.env.TEST_BASE || 'http://localhost:3000';
const PASS = process.env.TEST_ADMIN_PASS;
if (!PASS) { console.error('Thiếu TEST_ADMIN_PASS.'); process.exit(2); }

let fail = 0;
const ok = (t, d, x = '') => { if (d) console.log('  [OK] ' + t); else { fail++; console.log('  [FAIL] ' + t + (x ? ' -- ' + x : '')); } };
const VN = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
const homNay = VN.format(new Date());
const cong = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const cuoiThang = ym => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).toISOString().slice(0, 10);
const dmy = iso => iso.split('-').reverse().join('/');

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 1280, height: 900 }, timezoneId: 'America/New_York' });
  await ctx.request.post('/api/auth/login', { data: { username: 'admin', password: PASS } });
  const page = await ctx.newPage();
  const loi = [], goiLog = [], goiNhatKy = [];
  page.on('pageerror', e => loi.push(String(e)));
  await page.route(/\/api\/logs\?/, r => {
    goiLog.push(new URL(r.request().url()).searchParams);
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ rows: [], total: 0, page: 1, limit: 500 }) });
  });
  await page.route(/\/api\/admin\/audit/, r => {
    goiNhatKy.push(new URL(r.request().url()).searchParams);
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ rows: [], total: 0, limit: 200, offset: 0 }) });
  });
  const cho = async sel => { for (let t = 0; t < 15000; t += 200) { if (await page.locator(sel).count()) return; await page.waitForTimeout(200); } };
  const nhan = man => page.locator(`#ltg_${man} .loc-tg-khoang`).textContent().then(s => (s || '').trim());
  const nut = (man, n) => page.locator(`#ltg_${man} [data-args='["${man}","${n}"]']`);
  const bam = async (man, n) => { await nut(man, n).click(); await page.waitForTimeout(500); };
  const cuoi = arr => arr[arr.length - 1];

  const thang = homNay.slice(0, 7), dauThang = thang + '-01', cuoiT = cuoiThang(thang);
  console.log('\n-- Lịch sử ra / vào (múi giờ máy: New York)');
  await page.goto('/nhan-tra-phong');
  await cho('#ltg_ravao');
  ok('Mặc định "Tháng này" đang bật', await nut('ravao', 'thang-nay').getAttribute('aria-pressed') === 'true');
  ok('Hiện rõ khoảng đang lọc', await nhan('ravao') === `${dmy(dauThang)} – ${dmy(cuoiT)}`, await nhan('ravao'));
  ok('Gửi máy chủ đúng tu/den của tháng này', cuoi(goiLog).get('tu') === dauThang && cuoi(goiLog).get('den') === cuoiT, cuoi(goiLog).toString());

  await bam('ravao', 'lui');
  const thangTruoc = `${+thang.slice(5) === 1 ? +thang.slice(0, 4) - 1 : thang.slice(0, 4)}-${String((+thang.slice(5) + 10) % 12 + 1).padStart(2, '0')}`;
  ok('‹ từ "Tháng này" → trọn tháng trước, nút "Tháng trước" bật', cuoi(goiLog).get('tu') === thangTruoc + '-01' && cuoi(goiLog).get('den') === cuoiThang(thangTruoc)
    && await nut('ravao', 'thang-truoc').getAttribute('aria-pressed') === 'true', cuoi(goiLog).toString());

  await bam('ravao', 'hom-nay');
  ok('"Hôm nay" → một ngày, nhãn chỉ một ngày', cuoi(goiLog).get('tu') === homNay && cuoi(goiLog).get('den') === homNay && await nhan('ravao') === dmy(homNay), await nhan('ravao'));
  await bam('ravao', 'lui');
  ok('‹ từ "Hôm nay" → "Hôm qua"', cuoi(goiLog).get('tu') === cong(homNay, -1) && await nut('ravao', 'hom-qua').getAttribute('aria-pressed') === 'true');

  await bam('ravao', '7-ngay');
  ok('"7 ngày qua" → 7 ngày tính cả hôm nay', cuoi(goiLog).get('tu') === cong(homNay, -6) && cuoi(goiLog).get('den') === homNay, cuoi(goiLog).toString());
  await bam('ravao', 'lui');
  ok('‹ từ "7 ngày qua" → lùi đúng 7 ngày', cuoi(goiLog).get('tu') === cong(homNay, -13) && cuoi(goiLog).get('den') === cong(homNay, -7), cuoi(goiLog).toString());
  ok('Khoảng không trùng nút nào → "Tùy chỉnh" bật, hiện ô Từ / Đến', await nut('ravao', 'tuy-chinh').getAttribute('aria-pressed') === 'true'
    && await page.locator('#ltg_ravao_tu').count() === 1 && await page.locator('#ltg_ravao_den').count() === 1);

  console.log('\n-- Nhớ lựa chọn sau khi tải lại');
  await page.reload(); await cho('#ltg_ravao');
  ok('Khoảng tự chọn giữ đúng ngày', cuoi(goiLog).get('tu') === cong(homNay, -13) && cuoi(goiLog).get('den') === cong(homNay, -7), cuoi(goiLog).toString());
  await bam('ravao', 'nam-nay');
  await page.reload(); await cho('#ltg_ravao');
  ok('Nút chọn nhanh nhớ theo nút ("Năm nay" vẫn bật)', await nut('ravao', 'nam-nay').getAttribute('aria-pressed') === 'true'
    && cuoi(goiLog).get('tu') === homNay.slice(0, 4) + '-01-01');
  await bam('ravao', 'tat-ca');
  ok('"Tất cả" → không gửi tu/den, ‹ › tắt', !cuoi(goiLog).get('tu') && !cuoi(goiLog).get('den')
    && await nut('ravao', 'lui').isDisabled() && await nut('ravao', 'toi').isDisabled());

  console.log('\n-- Tùy chỉnh: chặn Từ sau Đến');
  await bam('ravao', 'tuy-chinh');
  const soGoi = goiLog.length;
  await page.evaluate(([a, b]) => {
    el('ltg_ravao_den').dataset.iso = a; el('ltg_ravao_tu').dataset.iso = b; locTGNhap('ravao');
  }, [cong(homNay, -5), cong(homNay, -1)]);
  await page.waitForTimeout(400);
  ok('Từ sau Đến → báo lỗi tại ô, không gửi máy chủ', goiLog.length === soGoi && /Ngày kết thúc phải từ ngày bắt đầu trở đi/.test(await page.locator('#ltg_ravao').textContent() || ''));

  console.log('\n-- Nhật ký thao tác');
  await page.goto('/nhat-ky'); await cho('#ltg_nhatky');
  ok('Nhật ký mặc định "Tháng này", gửi tu/den', cuoi(goiNhatKy).get('tu') === dauThang && cuoi(goiNhatKy).get('den') === cuoiT, cuoi(goiNhatKy).toString());
  await bam('nhatky', 'tat-ca');
  ok('Nhật ký "Tất cả" → không gửi khoảng ngày', !cuoi(goiNhatKy).get('tu'));

  console.log('\n-- Phiếu báo (theo kỳ tháng)');
  await page.goto('/tien-phong'); await cho('#ltg_phieu');
  const truoc = await page.evaluate(() => invMonth);
  await bam('phieu', 'toi');
  const sau = await page.evaluate(() => invMonth);
  ok('› sang kỳ sau', sau === (+truoc.slice(5) === 12 ? `${+truoc.slice(0, 4) + 1}-01` : `${truoc.slice(0, 4)}-${String(+truoc.slice(5) + 1).padStart(2, '0')}`), `${truoc} → ${sau}`);
  await bam('phieu', 'thang-nay');
  ok('"Tháng này" ở đúng tháng hiện tại kể cả khi chưa có phiếu (không tự nhảy đi)', await page.evaluate(() => invMonth) === thang, await page.evaluate(() => invMonth));
  ok('Màn theo tháng không có nút Hôm nay / 7 ngày', await nut('phieu', 'hom-nay').count() === 0 && await nut('phieu', '7-ngay').count() === 0);

  console.log('\n-- Doanh thu (theo năm)');
  await page.goto('/doanh-thu'); await cho('#ltg_doanhthu');
  ok('Không cho tiến quá năm hiện tại', await nut('doanhthu', 'toi').isDisabled());
  ok('Nhãn năm hiện rõ khoảng', await nhan('doanhthu') === `01/01/${homNay.slice(0, 4)} – 31/12/${homNay.slice(0, 4)}`, await nhan('doanhthu'));

  console.log('\n-- Gửi xe: bản chốt của an ninh hiện giờ Việt Nam');
  const chot = await page.evaluate(() => pkAdminPanels([], [], { dailies: [{ closed_at: '2026-11-01T20:06:00.000Z', closed_by: 'an ninh', co_mat: 1, vang: 0, so_bao_cao: 0 }], vang_lau: [] }));
  ok('Bản chốt lúc 20:06 UTC hiện "03:06"', /chốt lúc <strong>03:06<\/strong>/.test(chot), chot.slice(0, 300));

  ok('Không có lỗi JavaScript', loi.length === 0, loi.join(' | '));
  await browser.close();
  console.log(fail ? `\n==> ${fail} lỗi` : '\n==> Bộ lọc thời gian chạy đúng');
  process.exit(fail ? 1 : 0);
})();
