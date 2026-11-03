// Ngày giờ hiển thị theo giờ Việt Nam dù máy đặt múi giờ nào. Mốc của máy chủ là chuỗi UTC ("...Z"):
// cắt 10 ký tự đầu thì việc làm từ 0h tới 7h sáng hiện lùi một ngày.
const fs = require('fs');
const path = require('path');

const JS = path.join(__dirname, '..', '..', 'public', 'js');

module.exports = {
  name: 'Ngày giờ theo giờ Việt Nam — không phụ thuộc múi giờ của máy',

  run(t) {
    const src = fs.readFileSync(path.join(JS, 'ui.js'), 'utf8');
    const khoi = (src.match(/^const _mocVN = [\s\S]*?^const themThang = .*$/m) || [])[0];
    const fmt = (src.match(/^function fmtDate\(d\) .*$/m) || [])[0];
    t.ok('Tìm thấy khối hàm ngày giờ và fmtDate trong ui.js', !!khoi && !!fmt);
    if (!khoi || !fmt) return;
    const nap = () => new Function(`${khoi}\n${fmt}\nreturn { ngayVN, gioVN, today, curMonth, themThang, fmtDate };`)();
    const homNayVN = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());

    const tzCu = process.env.TZ;
    try {
      for (const tz of ['America/New_York', 'UTC', 'Asia/Tokyo', 'Asia/Ho_Chi_Minh']) {
        process.env.TZ = tz;
        const f = nap();
        t.eq(`[${tz}] 03:06 sáng 02/11 giờ VN (20:06 UTC 01/11) là ngày 2026-11-02`, f.ngayVN('2026-11-01T20:06:31.696Z'), '2026-11-02');
        t.eq(`[${tz}] giờ của mốc đó là 03:06`, f.gioVN('2026-11-01T20:06:31.696Z'), '03:06');
        t.eq(`[${tz}] fmtDate mốc UTC hiện ngày VN`, f.fmtDate('2026-11-01T20:06:31.696Z'), '02/11/2026');
        t.eq(`[${tz}] 16:59 UTC vẫn còn là 23:59 cùng ngày VN`, f.ngayVN('2026-11-01T16:59:59.000Z'), '2026-11-01');
        t.eq(`[${tz}] mốc có múi giờ +07:00 giữ đúng ngày`, f.ngayVN('2026-11-03T00:00:00+07:00'), '2026-11-03');
        t.eq(`[${tz}] chuỗi ngày YYYY-MM-DD giữ nguyên`, f.fmtDate('2026-11-03'), '03/11/2026');
        t.eq(`[${tz}] today() là hôm nay theo giờ VN`, f.today(), homNayVN());
        t.eq(`[${tz}] curMonth() là tháng hiện tại theo giờ VN`, f.curMonth(), homNayVN().slice(0, 7));
      }
    } finally {
      if (tzCu === undefined) delete process.env.TZ; else process.env.TZ = tzCu;
    }

    const { themThang, fmtDate, ngayVN, gioVN } = nap();
    t.eq('themThang qua năm: 2026-12 + 1 = 2027-01', themThang('2026-12', 1), '2027-01');
    t.eq('themThang lùi năm: 2026-01 − 1 = 2025-12', themThang('2026-01', -1), '2025-12');
    t.eq('themThang giữa năm: 2026-11 + 1 = 2026-12', themThang('2026-11', 1), '2026-12');
    t.eq('fmtDate rỗng hiện "—"', fmtDate(null), '—');
    t.eq('ngayVN rỗng trả chuỗi rỗng', ngayVN(''), '');
    t.eq('gioVN chuỗi hỏng trả chuỗi rỗng', gioVN('không phải ngày'), '');

    const sot = [];
    for (const f of fs.readdirSync(JS).filter(x => x.endsWith('.js'))) {
      fs.readFileSync(path.join(JS, f), 'utf8').split('\n').forEach((dong, i) => {
        if (/_at\b[^;\n]{0,40}\)\.slice\(0, ?10\)/.test(dong) || /toISOString\(\)\.slice\(0, ?(7|10)\)/.test(dong)) sot.push(`${f}:${i + 1}`);
      });
    }
    t.ok('Không còn chỗ nào cắt mốc UTC lấy ngày (…_at).slice(0, 10) hay toISOString().slice', sot.length === 0, sot.join(', '));
  },
};
