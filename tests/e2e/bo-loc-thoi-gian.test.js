// Bộ lọc thời gian dùng chung ở máy chủ: ?tu=&den= tính trọn ngày theo giờ Việt Nam, khoảng [tu 00:00, den+1 00:00).
// Soi đúng các mốc biên (ngày đầu, ngày cuối, ngay trước và ngay sau khoảng) — lệch một giờ là lệch một ngày.
const P = '__test_loctg';

async function clean(db) {
  await db.query(`DELETE FROM audit_log WHERE username LIKE '${P}%'`);
  await db.query(`DELETE FROM students WHERE code LIKE '${P}%' OR name LIKE '${P}%'`);
}

module.exports = {
  name: 'Bộ lọc thời gian — ?tu=&den= đúng biên theo giờ Việt Nam',
  needsServer: true,
  cleanup: t => clean(t.db),

  async run(t) {
    const T = await t.login('admin', process.env.ADMIN_P);
    await clean(t.db);
    const sid = (await t.db.query(
      `INSERT INTO students (name, code, gender) VALUES ($1,$2,'male') RETURNING id`, [P + ' An', P + '_MA'])).rows[0].id;

    // ── Lịch sử ra / vào: cột DATE ────────────────────────────────────────────────
    for (const [ngay, loai] of [['2026-10-31', 'out'], ['2026-11-01', 'in'], ['2026-11-30', 'out'], ['2026-12-01', 'in']]) {
      await t.db.query(`INSERT INTO logs (student_id, type, date, note) VALUES ($1,$2,$3,'thử')`, [sid, loai, ngay]);
    }
    const ngayLog = async q => {
      const r = await t.api('GET', `/api/logs?student_id=${sid}&limit=50&${q}`, T);
      return { status: r.status, ngay: ((r.json && r.json.rows) || []).map(x => String(x.date).slice(0, 10)).sort(), json: r.json };
    };
    let r = await ngayLog('tu=2026-11-01&den=2026-11-30');
    t.eq('Tháng 11: lấy đúng ngày đầu và ngày cuối tháng, bỏ 31/10 và 01/12', JSON.stringify(r.ngay), '["2026-11-01","2026-11-30"]', JSON.stringify(r.ngay));
    t.eq('Tổng số đếm theo bộ lọc', r.json.total, 2);
    r = await ngayLog('tu=2026-11-30&den=2026-11-30');
    t.eq('Một ngày: tu = den vẫn lấy trọn ngày đó', JSON.stringify(r.ngay), '["2026-11-30"]');
    r = await ngayLog('tu=2026-11-15');
    t.eq('Chỉ có tu: lấy từ ngày đó trở đi', JSON.stringify(r.ngay), '["2026-11-30","2026-12-01"]');
    r = await ngayLog('den=2026-10-31');
    t.eq('Chỉ có den: lấy tới hết ngày đó', JSON.stringify(r.ngay), '["2026-10-31"]');
    r = await ngayLog('');
    t.eq('Không lọc ngày: đủ 4 lượt', r.ngay.length, 4);
    r = await ngayLog('tu=2026-11-30&den=2026-11-01');
    t.eq('Từ sau Đến → 400, không lặng lẽ trả rỗng', r.status, 400, JSON.stringify(r.json));
    t.ok('Câu lỗi nêu ngày theo kiểu Việt Nam', /30\/11\/2026/.test((r.json && r.json.error) || ''), (r.json || {}).error);
    r = await ngayLog('tu=2026-02-30&den=2026-03-01');
    t.eq('Ngày không có thật → 400', r.status, 400);

    // ── Nhật ký thao tác: cột TIMESTAMPTZ, biên tính theo giờ Việt Nam ────────────
    const moc = [
      ['2026-10-31 23:59:59+07', 'truoc'], ['2026-11-01 00:00:00+07', 'dau'],
      ['2026-11-30 23:59:59.999+07', 'cuoi'], ['2026-12-01 00:00:00+07', 'sau'],
      ['2026-11-01 06:30:00+07', 'sang-som'],
    ];
    for (const [luc, ten] of moc) {
      await t.db.query(`INSERT INTO audit_log (username, method, path, detail, at) VALUES ($1,'GET','/thu',$2,$3)`, [P + '_u', ten, luc]);
    }
    const nhatKy = async q => {
      const x = await t.api('GET', `/api/admin/audit?user=${P}_u&limit=50&${q}`, T);
      return { status: x.status, ten: ((x.json && x.json.rows) || []).map(y => y.detail).sort() };
    };
    let a = await nhatKy('tu=2026-11-01&den=2026-11-30');
    t.eq('Nhật ký tháng 11: lấy 00:00 ngày 01/11 và 23:59 ngày 30/11, bỏ hai mốc ngoài',
      JSON.stringify(a.ten), JSON.stringify(['cuoi', 'dau', 'sang-som']), JSON.stringify(a.ten));
    a = await nhatKy('tu=2026-11-01&den=2026-11-01');
    t.eq('06:30 sáng 01/11 giờ VN (23:30 UTC 31/10) vẫn thuộc ngày 01/11', JSON.stringify(a.ten), JSON.stringify(['dau', 'sang-som']));
    a = await nhatKy('from=2026-12-01&to=2026-12-01');
    t.eq('Giao diện cũ gửi from/to vẫn lọc đúng', JSON.stringify(a.ten), JSON.stringify(['sau']));
    a = await nhatKy('tu=2026-12-01&den=2026-11-01');
    t.eq('Nhật ký: Từ sau Đến → 400', a.status, 400);

    // ── Thống kê vi phạm: số liệu theo khoảng, số cần báo nhà trường tính mọi lần ──
    for (const ngay of ['2025-12-31', '2026-01-01', '2026-12-31', '2027-01-01']) {
      await t.db.query(`INSERT INTO violations (student_id, type_name, date) VALUES ($1,'Thử',$2)`, [sid, ngay]);
    }
    const tk = async q => (await t.api('GET', `/api/violations/stats?${q}`, T)).json;
    const nam = await tk('tu=2026-01-01&den=2026-12-31');
    const cuaHV = s => (s.byStudent || []).find(x => x.id === sid);
    t.eq('Năm 2026: học viên có đúng 2 lần (01/01 và 31/12)', (cuaHV(nam) || {}).cnt, 2, JSON.stringify(cuaHV(nam)));
    const tatCa = await tk('');
    t.eq('Không lọc: học viên có đủ 4 lần', (cuaHV(tatCa) || {}).cnt, 4);
    t.eq('Số cần báo nhà trường không đổi theo khoảng đang xem', nam.needMail, tatCa.needMail, `${nam.needMail} / ${tatCa.needMail}`);
    t.eq('Năm sai dạng → 400', (await t.api('GET', '/api/violations/stats?year=abcd', T)).status, 400);

    // ── Biên bản an ninh theo tháng: ngày dự kiến ở hai đầu tháng ─────────────────
    const hv = async (ten, ngay) => (await t.db.query(
      `INSERT INTO students (name, code, gender, planned_check_in) VALUES ($1,$2,'male',$3) RETURNING id`, [P + ten, P + ten, ngay])).rows[0].id;
    const cuoiThang = await hv('_cuoi', '2026-11-30'), dauThangSau = await hv('_dau', '2026-12-01'), dauThang = await hv('_dau11', '2026-11-01');
    const ho = await t.api('GET', '/api/maintenance/handovers?month=2026-11', T);
    const ids = ((ho.json && ho.json.checkins) || []).map(x => x.id);
    t.ok('Biên bản tháng 11 có người nhận phòng ngày 01/11 và 30/11', ids.includes(dauThang) && ids.includes(cuoiThang), JSON.stringify(ids));
    t.ok('… không có người nhận phòng ngày 01/12', !ids.includes(dauThangSau));

    // ── Doanh thu theo năm ──────────────────────────────────────────────────────────
    const dt = await t.api('GET', '/api/reports/revenue?year=2026', T);
    t.ok('Doanh thu năm 2026 chỉ gồm các kỳ 2026-xx', dt.status === 200 && (dt.json || []).every(m => /^2026-\d{2}$/.test(m.month)), JSON.stringify((dt.json || []).map(m => m.month)));
    t.eq('Năm sai dạng → 400', (await t.api('GET', '/api/reports/revenue?year=20x6', T)).status, 400);
  },
};
