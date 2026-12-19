// BL-137 (owner chốt 24/09): tên người chỉ một kiểu chữ — hoa chữ cái đầu mỗi từ, phần còn lại thường,
// bỏ khoảng trắng thừa. Máy chủ chuẩn lại khi lưu ở MỌI đường vào, kể cả đơn đăng ký công khai.
const P = '__test_tenchuan';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const NGAY_VAO = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);   // máy chủ chặn ngày đã qua

const clean = async db => {
  await db.query(`DELETE FROM users WHERE username LIKE '${P}%'`);
  await db.query(`DELETE FROM applications WHERE lower(name) LIKE lower('${P}%')`);
  await db.query(`DELETE FROM students WHERE lower(name) LIKE lower('${P}%')`);
};

module.exports = {
  name: 'Tên người chuẩn hoá một kiểu (BL-137)',
  needsServer: true,
  cleanup: t => clean(t.db),

  async run(t) {
    const T = await t.login('admin', process.env.ADMIN_P);
    await clean(t.db);
    const tenTrongCSDL = async id => (await t.db.query('SELECT name FROM students WHERE id=$1', [id])).rows[0].name;
    try {
      // ── Tạo hồ sơ: gõ IN HOA → lưu hoa đầu từ ────────────────────────────────────────
      const tao = await t.api('POST', '/api/students', T, {
        name: P + ' NGUYỄN HOÀI THỦY TIÊN', gender: 'female', birth_date: '2004-05-06',
        check_in_date: '2026-07-01', rental_type: 'ghep',
      });
      t.eq('Tạo hồ sơ → 201', tao.status, 201, `HTTP ${tao.status} ${tao.json && tao.json.error || ''}`);
      t.eq('Tên IN HOA được chuẩn lại khi lưu', await tenTrongCSDL(tao.json.id), P + ' Nguyễn Hoài Thủy Tiên');
      t.eq('Hồ sơ trả về cũng là tên đã chuẩn', tao.json.name, P + ' Nguyễn Hoài Thủy Tiên');

      // ── Sửa hồ sơ: gõ thường + thừa khoảng trắng → cũng chuẩn ────────────────────────
      const sua = await t.api('PUT', `/api/students/${tao.json.id}`, T, { name: P + '   nguyễn   hữu   đạt ' });
      t.eq('Sửa hồ sơ → 200', sua.status, 200, `HTTP ${sua.status} ${sua.json && sua.json.error || ''}`);
      t.eq('Tên viết thường + thừa khoảng trắng được chuẩn lại', await tenTrongCSDL(tao.json.id), P + ' Nguyễn Hữu Đạt');

      // ── Tài khoản học viên bám theo tên hồ sơ ───────────────────────────────────────
      const acc = await t.api('POST', `/api/students/${tao.json.id}/account`, T, { username: P + '_u1' });
      if (acc.status === 200) {
        await t.api('PUT', `/api/students/${tao.json.id}`, T, { name: P + ' VÕ ĐÔNG TRIỀU' });
        const fn = (await t.db.query('SELECT full_name FROM users WHERE lower(username)=lower($1)', [P + '_u1'])).rows[0].full_name;
        t.eq('Tên trên tài khoản đăng nhập cũng theo chuẩn', fn, P + ' Võ Đông Triều');
      }

      // ── Duyệt tài khoản Microsoft thành học viên: tên Microsoft thường IN HOA ────────
      const taoChoDuyet = async (hau, ten) => (await t.db.query(
        `INSERT INTO users (username, password_hash, role, full_name, email, auth_provider, approved)
         VALUES ($1, 'x', 'pending', $2, $1, 'sso', false) RETURNING id`, [P + hau + '@esuhai.test', ten])).rows[0].id;
      const tkMoi = await taoChoDuyet('_ms1', P + ' ĐẶNG NGUYỄN PHƯƠNG THỦY');
      const dt = await t.api('POST', `/api/admin/users/${tkMoi}/approve-student`, T, {
        new_student: { name: P + ' ĐẶNG NGUYỄN PHƯƠNG THỦY', gender: 'female' },
      });
      t.eq('Duyệt tài khoản Microsoft, tạo hồ sơ mới → 200', dt.status, 200, `HTTP ${dt.status} ${dt.json && dt.json.error || ''}`);
      if (dt.json && dt.json.student_id) {
        t.eq('Hồ sơ mới mang tên đã chuẩn, không giữ IN HOA của Microsoft',
          await tenTrongCSDL(dt.json.student_id), P + ' Đặng Nguyễn Phương Thủy');
      }
      const fnMoi = (await t.db.query('SELECT full_name FROM users WHERE id=$1', [tkMoi])).rows[0].full_name;
      t.eq('… tên trên tài khoản đăng nhập theo hồ sơ', fnMoi, P + ' Đặng Nguyễn Phương Thủy');

      const hsCo = await t.api('POST', '/api/students', T, {
        name: P + ' Lý Thị Mai', gender: 'female', birth_date: '2004-05-06', rental_type: 'ghep',
      });
      const tkCu = await taoChoDuyet('_ms2', P + ' LY THI MAI');
      const gan = await t.api('POST', `/api/admin/users/${tkCu}/approve-student`, T, { student_id: hsCo.json && hsCo.json.id });
      t.eq('Gắn tài khoản Microsoft vào hồ sơ có sẵn → 200', gan.status, 200, `HTTP ${gan.status} ${gan.json && gan.json.error || ''}`);
      const fnCu = (await t.db.query('SELECT full_name FROM users WHERE id=$1', [tkCu])).rows[0].full_name;
      t.eq('… tên trên tài khoản lấy theo hồ sơ, không giữ tên Microsoft', fnCu, P + ' Lý Thị Mai');

      // ── Đơn đăng ký công khai ───────────────────────────────────────────────────────
      const fac = (await t.db.query('SELECT id FROM facilities WHERE deleted_at IS NULL ORDER BY id LIMIT 1')).rows[0];
      const don = await t.api('POST', '/api/public/apply', null, {
        name: P + ' LÊ HUỲNH YẾN NHI', phone: '0900777888', gender: 'female', facility_id: fac && fac.id,
        birth_date: '2005-03-04', desired_check_in: NGAY_VAO, rental_type: 'ghep', cccd_front: PNG, cccd_back: PNG,
      });
      if (don.status === 501) { t.ok('S3 chưa cấu hình — bỏ qua phần đơn công khai', true, '501'); return; }
      t.eq('Gửi đơn đăng ký → 201', don.status, 201, `HTTP ${don.status} ${don.json && don.json.error || ''}`);
      const tenDon = (await t.db.query(`SELECT name FROM applications WHERE phone='0900777888' ORDER BY id DESC LIMIT 1`)).rows[0].name;
      t.eq('Tên trên đơn đăng ký được chuẩn lại', tenDon, P + ' Lê Huỳnh Yến Nhi');

      // ── Đơn cũ còn tên IN HOA: duyệt xong hồ sơ phải là tên chuẩn ───────────────────
      const donCu = (await t.db.query(
        `INSERT INTO applications (name, phone, gender, birth_date, status, facility_id) VALUES ($1,'0900777999','male','2004-01-02','pending',$2) RETURNING id`,
        [P + ' TRẦN VĂN BỐN', fac && fac.id])).rows[0].id;
      const duyet = await t.api('POST', `/api/applications/${donCu}/approve`, T, {});
      t.eq('Duyệt đơn cũ → 200', duyet.status, 200, `HTTP ${duyet.status} ${duyet.json && duyet.json.error || ''}`);
      t.eq('Hồ sơ tạo từ đơn cũ mang tên đã chuẩn', duyet.json.student.name, P + ' Trần Văn Bốn');
    } finally {
      await clean(t.db);
    }
  },
};
