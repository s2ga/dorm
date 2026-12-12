// ---- Tiện ích giao diện dùng chung ----
const $ = s => document.querySelector(s);
const el = id => document.getElementById(id);

const esc = s => (s == null ? '' : String(s)).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Đơn vị tiền theo Luật Ngân hàng Nhà nước 2010 (Điều 17): "đồng", ký hiệu "đ".
// money: số tiền đứng riêng (ô tổng, câu, thông báo) -> "1.500.000 đ" (khoảng trắng không ngắt dòng).
// moneyN: ô tiền trong bảng — không kèm đơn vị, đơn vị ghi một lần ở tiêu đề cột hoặc "Đơn vị: đồng".
const moneyN = n => (Number(n) || 0).toLocaleString('vi-VN');
const money = n => moneyN(n) + ' đ';
// Ghi chú nhật ký ra/vào: bản ghi cũ lưu chữ "Check-in"/"Check-out" — hiện theo thuật ngữ hiện hành.
const ghiChuRaVao = n => ({ 'Check-in': 'Nhận phòng', 'Check-out': 'Trả phòng' }[n] || n || '');
// Số kWh: 2 số lẻ, cắt số 0 thừa ở đuôi. Chốt 2 chứ không hơn vì hệ thống tài chính bên đối tác
// chỉ nhận tới 2 số lẻ — ghi khác nhau là hai bên lệch số.
const kwh = n => (Number(n) || 0).toLocaleString('vi-VN', { maximumFractionDigits: 2 });
// Ngày/giờ theo giờ Việt Nam (UTC+7) dù máy đặt múi giờ nào. Nhận Date hoặc mốc có múi giờ ("...Z" của máy chủ);
// chuỗi ngày "YYYY-MM-DD" giữ nguyên.
const _mocVN = v => {
  const d = v instanceof Date ? v : /T.*(Z|[+-]\d{2}:?\d{2})$/.test(String(v)) ? new Date(v) : null;
  return d && !isNaN(d) ? new Date(d.getTime() + 7 * 3600000) : null;
};
const ngayVN = v => {
  if (!v) return '';
  const t = _mocVN(v);
  return t ? `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}` : String(v).slice(0, 10);
};
const gioVN = v => {
  if (!v) return '';
  const t = _mocVN(v), d = t ? null : new Date(v);
  if (!t && isNaN(d)) return '';
  const [h, m] = t ? [t.getUTCHours(), t.getUTCMinutes()] : [d.getHours(), d.getMinutes()];
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};
const today = () => ngayVN(new Date());
const curMonth = () => today().slice(0, 7);
const themThang = (ym, n) => { const t = +ym.slice(0, 4) * 12 + +ym.slice(5, 7) - 1 + n; return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}`; };
const prevKy = m => { const d = new Date(m + '-15T00:00:00'); d.setMonth(d.getMonth() - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function fmtDate(d) { if (!d) return '—'; const p = ngayVN(d).split('-'); return `${p[2]}/${p[1]}/${p[0]}`; }
// Tên người: hoa chữ cái đầu mỗi từ, phần còn lại thường, bỏ khoảng trắng thừa (khớp valid.TenChuan).
const tenChuan = s => String(s == null ? '' : s).trim().split(/\s+/).filter(Boolean)
  .map(t => t[0].toUpperCase() + t.slice(1).toLowerCase()).join(' ');
// Tuổi tròn tại mốc (mặc định hôm nay), so theo bộ ba năm/tháng/ngày như máy chủ.
const soTuoi = (ngaySinh, moc = today()) => {
  const ns = String(ngaySinh || '').slice(0, 10);
  if (ns.length !== 10) return -1;
  return Number(moc.slice(0, 4)) - Number(ns.slice(0, 4)) - (moc.slice(5) < ns.slice(5) ? 1 : 0);
};
// BL-95: gói TOÀN BỘ nội dung mỗi .hint vào một lớp phủ, thay bằng đúng một nút "Ghi chú". Làm ở đây
// thay vì sửa 68 chỗ dựng HTML. Mặt nút dựng mới, không lấy icon có sẵn trong note.
function gonNote(goc) {
  (goc || document).querySelectorAll('.hint:not([data-gon])').forEach(h => {
    h.dataset.gon = '1';
    h.tabIndex = 0;                                  // chạm/tab được -> điện thoại và bàn phím vẫn mở được
    h.setAttribute('role', 'button');
    h.setAttribute('aria-label', 'Ghi chú — rê chuột, chạm hoặc di chuyển tới bằng bàn phím để xem');
    const boc = document.createElement('span');
    boc.className = 'hint-noi-dung';
    [...h.childNodes].forEach(n => boc.appendChild(n));
    h.innerHTML = `${IC.info}<span class="hint-nhan">Ghi chú</span>`;
    h.appendChild(boc);
    // Note ngay dưới tiêu đề panel: dời lên đứng cạnh tiêu đề, khỏi chiếm nguyên một hàng trống.
    const tren = h.parentElement && h.parentElement.classList.contains('panel') && h.previousElementSibling;
    if (tren && tren.classList.contains('hd')) { h.style.margin = ''; (tren.querySelector('h2') || tren).appendChild(h); }
    h.addEventListener('pointerenter', () => datViTriNote(h));
    h.addEventListener('focus', () => datViTriNote(h));
  });
}
// Lớp phủ dùng position:fixed nên phải tự tính chỗ: treo dưới nút, lệch vào nếu chạm mép phải,
// lật lên trên nếu chạm mép dưới.
function datViTriNote(h) {
  const p = h.lastElementChild; if (!p) return;
  p.style.cssText = 'display:block;visibility:hidden';
  const rong = p.offsetWidth, cao = p.offsetHeight, b = h.getBoundingClientRect();
  p.style.cssText = '';
  p.style.left = Math.max(8, Math.min(b.left, innerWidth - 8 - rong)) + 'px';
  p.style.top = (b.bottom + 7 + cao > innerHeight - 8 ? Math.max(8, b.top - 7 - cao) : b.bottom + 7) + 'px';
}
// Đầu bảng ghim dưới thanh tiêu đề trên điện thoại -> cần biết thanh đó cao bao nhiêu. Chiều cao đổi
// theo màn (tên dài ngắn, có/không nút thao tác, nút xuống dòng) nên đo lại mỗi lần DOM đổi.
function doChieuCaoThanhTren() {
  const t = document.querySelector('.top');
  if (t) document.documentElement.style.setProperty('--top-h', t.offsetHeight + 'px');
}
addEventListener('resize', doChieuCaoThanhTren);
let _henGonNote = 0;
new MutationObserver(() => {
  if (_henGonNote) return;
  _henGonNote = requestAnimationFrame(() => { _henGonNote = 0; gonNote(); doChieuCaoThanhTren(); });
}).observe(document.documentElement, { childList: true, subtree: true });
function monthLabel(m) { const [y, mm] = m.split('-'); return `Tháng ${mm}/${y}`; }
function initials(name) { const p = (name || '?').trim().split(/\s+/); return ((p[0] || '')[0] || '') + ((p[p.length - 1] || '')[0] || ''); }

// Tài khoản CHỈ đăng nhập bằng Microsoft (auth_provider='sso') KHÔNG có mật khẩu trong hệ thống này
// -> ẩn nút "Đổi mật khẩu" (mật khẩu do Microsoft quản). Học viên và quản trị khởi tạo (bootstrap)
// dùng mật khẩu nên vẫn thấy; tài khoản 'both' (có cả hai) cũng thấy vì mật khẩu vẫn còn hiệu lực.
const dungMatKhau = () => !!Auth.user && Auth.user.auth_provider !== 'sso';

// Thời gian hiện theo độ dài câu (đủ để đọc): tối thiểu 3 giây, lỗi 5 giây, tối đa 10 giây; có nút × để tắt sớm.
function toast(msg, type = 'ok') {
  const t = el('toast');
  t.className = 'toast show ' + type;
  t.setAttribute('role', type === 'err' ? 'alert' : 'status');
  t.innerHTML = `${type === 'err' ? IC.alert : type === 'info' ? IC.info : IC.checkCircle} <span>${esc(msg)}</span>`
    + '<button type="button" class="toast-x" aria-label="Đóng thông báo" data-act="tatToast">×</button>';
  clearTimeout(t._t);
  t._t = setTimeout(tatToast, Math.min(10000, Math.max(type === 'err' ? 5000 : 3000, String(msg || '').length * 65)));
}
function tatToast() { const t = el('toast'); clearTimeout(t._t); t.className = 'toast'; }

// Hộp xác nhận của app thay confirm()/alert()/prompt() gốc: nút tiếng Việt, hành động nguy hiểm tô đỏ, con trỏ đứng ở
// "Hủy", Tab chỉ đi trong hộp. Lớp phủ riêng (không đụng ngăn xếp #modal) nên gọi được cả khi đang mở modal. Trả Promise.
// opts: dongY (nhãn nút đồng ý), huy (nhãn nút huỷ; null = chỉ một nút), nguyHiem, oNhap (placeholder ô lý do).
let _xnDem = 0;
function hopHoi(cau, opts = {}) {
  const { dongY = 'Đồng ý', huy = 'Hủy', nguyHiem = false, oNhap = null } = opts;
  return new Promise(res => {
    const truoc = document.activeElement, ma = 'xnCau' + (++_xnDem);
    const nen = document.createElement('div');
    nen.className = 'xn-nen';
    nen.innerHTML = `<div class="xn-hop" role="alertdialog" aria-modal="true" aria-labelledby="${ma}">
      <div class="xn-cau" id="${ma}">${esc(cau).replace(/\n/g, '<br>')}</div>
      ${oNhap != null ? `<textarea class="xn-o" rows="3" placeholder="${esc(oNhap)}" aria-label="${esc(oNhap || 'Lý do')}"></textarea>` : ''}
      <div class="xn-nut">${huy == null ? '' : `<button type="button" class="btn" data-xn="0">${esc(huy)}</button>`}
        <button type="button" class="btn ${nguyHiem ? 'danger' : 'pri'}" data-xn="1">${esc(dongY)}</button></div></div>`;
    const o = nen.querySelector('.xn-o');
    const xong = v => {
      document.removeEventListener('keydown', phim, true); nen.remove();
      if (truoc && truoc.isConnected && truoc.focus) truoc.focus();
      res(v);
    };
    const tra = dongYThat => oNhap != null ? (dongYThat ? o.value.trim() : null) : dongYThat;
    const phim = e => {
      if (nen !== [...document.querySelectorAll('.xn-nen')].pop()) return;   // chỉ hộp trên cùng nhận phím
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); xong(tra(false)); }
      else if (e.key === 'Tab') {
        const ds = [...nen.querySelectorAll('textarea, button')], i = ds.indexOf(document.activeElement);
        e.preventDefault();
        ds[i < 0 ? 0 : (i + (e.shiftKey ? -1 : 1) + ds.length) % ds.length].focus();
      }
    };
    nen.addEventListener('click', e => {
      const b = e.target.closest('[data-xn]');
      if (b) xong(tra(b.dataset.xn === '1'));
      else if (e.target === nen) xong(tra(false));
    });
    document.addEventListener('keydown', phim, true);
    document.body.appendChild(nen);
    (o || nen.querySelector('[data-xn="0"]') || nen.querySelector('[data-xn="1"]')).focus();
  });
}
const xacNhan = (cau, opts) => hopHoi(cau, opts);
const thongBao = cau => hopHoi(cau, { dongY: 'Đã hiểu', huy: null });
const nhapLyDo = (cau, opts = {}) => hopHoi(cau, { dongY: 'Gửi', ...opts, oNhap: opts.oNhap || '' });
// BL-30: sao chép văn bản vào clipboard (credential HV, SĐT, số HĐ...). navigator.clipboard chạy ở HTTPS/localhost;
// execCommand là dự phòng cho ngữ cảnh không an toàn.
function copyToClipboard(text) {
  const ok = () => toast('Đã sao chép');
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok).catch(() => _copyFallback(text, ok));
  else _copyFallback(text, ok);
}
function _copyFallback(text, ok) {
  const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); ok(); } catch { toast('Không sao chép được — chọn chữ rồi chép tay', 'err'); }
  document.body.removeChild(ta);
}

/* ---- Bảo vệ công sức nhập liệu ----
   Form học viên có ~20 ô. Điền dở rồi lỡ bấm X / Esc / bấm ra nền / đổi menu là MẤT SẠCH,
   phải gõ lại từ đầu — trên điện thoại thì bỏ cuộc luôn.
   Cách làm: chụp lại nội dung form lúc MỞ, so lúc ĐÓNG. Có khác thì mới hỏi.
   Cờ window._dangLuu do chongBam2Lan (app.js) bật trong lúc hàm lưu chạy — nhờ vậy 126 chỗ gọi
   closeModal() sau khi lưu xong KHÔNG bị hỏi nhầm, mà không phải sửa 126 chỗ đó. */
function _chupForm() {
  return [...el('modal').querySelectorAll('input,select,textarea')]
    .map(f => (f.type === 'checkbox' || f.type === 'radio') ? (f.checked ? '1' : '0') : f.value).join('');
}
let _formLucMo = null;
function formDangDo() { return _formLucMo !== null && el('overlay').classList.contains('show') && _chupForm() !== _formLucMo; }

/* ---- MODAL: trên điện thoại là MÀN HÌNH, không phải hộp nổi ----------------------------------
   CSS ≤620px kéo modal ra toàn màn. Kèm theo đó là 2 việc của phần JS:

   ① NGĂN XẾP. App chỉ có MỘT #modal, mở modal khác là ghi đè innerHTML — nên trước đây "quay lại"
      không có gì để quay về (bấm Hủy ở Sửa phòng là đóng sạch, không trở lại Chi tiết phòng).
      Nay giữ lại chuỗi HTML của từng lớp: lùi = vẽ lại lớp trước. Rẻ vì modal vốn là chuỗi HTML.
   ② LỊCH SỬ. Modal toàn màn hình mà bấm Back (nút cứng Android / vuốt mép iOS) lại đổi màn phía
      SAU trong khi modal vẫn nằm nguyên trên mặt — đó là lỗi có sẵn. Nay mở modal đẩy MỘT mục lịch
      sử cho cả phiên; Back = lùi một lớp modal, hết lớp thì đóng.
   KHÔNG đẩy mỗi lớp một mục: syncFilterUrl() (12 chỗ, có cả ô tìm kiếm) gọi replaceState và sẽ
   xoá dấu mục modal — càng nhiều mục càng dễ lệch. Một mục cho cả phiên thì lùi mấy lớp cũng an toàn. */
let _lopModal = [];          // ngăn xếp HTML từng lớp: [{html, wide}]
let _modalCoLichSu = false;  // phiên modal này đã đẩy mục lịch sử chưa
let _boQuaPopKe = false;     // cú popstate kế tiếp là do CHÍNH TA gọi history.back() -> đừng xử lý lại
let _henTraLichSu = null;    // hẹn trả mục lịch sử (hoãn 1 tick, xem closeModalNgay)

function _veModal(lop) {
  // wide: true -> 720px · 'x' -> 1000px (bảng nhiều cột như chỉ số điện) · bỏ trống -> 560px
  el('modal').className = 'modal' + (lop.wide === 'x' ? ' xwide' : lop.wide ? ' wide' : '');
  el('modal').removeAttribute('style');   // dọn transform còn sót của cử chỉ vuốt lần trước
  el('modal').innerHTML = lop.html;
  el('modal').scrollTop = 0;
  const mb = el('modal').querySelector('.mb'); if (mb) mb.scrollTop = 0;
}
// Chốt lớp đang hiện trước khi bị lớp con che: đồng bộ giá trị ô nhập từ property sang attribute
// rồi chụp lại HTML, để lùi lớp về còn nguyên những gì đang nhập dở.
function _chotLopHienTai() {
  if (!_lopModal.length) return;
  const m = el('modal');
  m.querySelectorAll('input,select,textarea').forEach(e => {
    if (e.type === 'checkbox' || e.type === 'radio') e.toggleAttribute('checked', e.checked);
    else if (e.tagName === 'TEXTAREA') e.textContent = e.value;
    else if (e.tagName === 'SELECT') [...e.options].forEach(o => o.toggleAttribute('selected', o.selected));
    else e.setAttribute('value', e.value);
  });
  _lopModal[_lopModal.length - 1].html = m.innerHTML;
}
function openModal(html, wide) {
  const dangMo = el('overlay').classList.contains('show');
  if (!dangMo) {
    _lopModal = [];
    document.body.classList.add('modal-open');   // khoá cuộn trang nền (toàn màn hình thì bắt buộc)
    if (_henTraLichSu) {
      // Vừa đóng modal xong lại mở modal khác NGAY trong cùng một tick — mẫu này có ở ~11 chỗ
      // ("đóng rồi mở phiếu báo", data-close rồi mở form...). Đừng trả rồi mượn lại: giữ nguyên mục
      // lịch sử đang có. Nếu trả, cú history.back() bất đồng bộ sẽ đua với pushState của modal mới.
      clearTimeout(_henTraLichSu); _henTraLichSu = null; _modalCoLichSu = true;
    } else {
      // Đẩy mục lịch sử để Back của HỆ ĐIỀU HÀNH đóng modal thay vì thoát app / đổi màn sau lưng.
      // Giữ nguyên URL: modal không phải một địa chỉ, chỉ là một lớp phủ lên màn đang đứng.
      try {
        const st = Object.assign({}, history.state || {}, { modal: true });
        history.pushState(st, '', location.href);
        _modalCoLichSu = true;
      } catch (e) { _modalCoLichSu = false; }
    }
  }
  else _chotLopHienTai();   // mở lớp CON -> chốt những gì đang gõ ở lớp dưới trước khi bị che
  _lopModal.push({ html, wide: wide === 'x' ? 'x' : !!wide });
  _veModal(_lopModal[_lopModal.length - 1]);
  el('overlay').classList.add('show');
  _formLucMo = _chupForm();
  // BL-23: nhiều form gọi attachDate(...) NGAY SAU openModal (điền ngày vào ô đang rỗng). Ảnh chụp ở
  // trên (lúc ô ngày còn rỗng) khác ảnh sau khi điền → formDangDo() báo NHẦM "chưa lưu" ở MỌI lần Sửa
  // học viên (ai cũng có ngày sinh). Chụp LẠI sau tick hiện tại, khi các lời gọi đồng bộ hậu-openModal
  // (attachDate…) đã chạy xong — vẫn bắt được thay đổi thật vì người dùng chưa kịp gõ trong ~0ms này.
  setTimeout(() => { if (el('overlay').classList.contains('show')) _formLucMo = _chupForm(); }, 0);
}
// THAY nội dung lớp đang đứng (không thêm lớp mới). Dùng cho màn tự vẽ lại chính mình nhiều lần —
// vd đổi kỳ ở form nhập chỉ số điện: nếu ghi thẳng el('modal').innerHTML thì ngăn xếp vẫn giữ HTML
// cũ, vuốt quay lại sẽ trả về đúng cái spinner của lần vẽ đầu.
function modalThay(html) {
  // Đóng mất rồi thì THÔI, tuyệt đối không mở lại: renderElectricForm/renderGenerateForm vẽ spinner
  // rồi `await` gọi API; người dùng bấm × trong lúc chờ mà ta lại mở modal khi API về thì nó tự hiện
  // lại sau 1-2 giây như ma, còn mất cả cờ `wide` lẫn đúng một mục lịch sử.
  if (!_lopModal.length || !el('overlay').classList.contains('show')) return;
  _lopModal[_lopModal.length - 1].html = html;
  el('modal').innerHTML = html;
  // Chụp LẠI mốc form: vẽ lại lớp = nội dung mới hoàn toàn (mọi thứ người dùng gõ đã bị chính lần vẽ
  // này xoá), mốc cũ vô nghĩa. Không chụp lại thì mốc kẹt ở ảnh của spinner (chuỗi rỗng) trong khi
  // form thật đã có sẵn giá trị (kỳ tháng, chỉ số điện) -> đóng ra là bị hỏi "có dữ liệu chưa lưu"
  // dù chưa ai gõ gì.
  _formLucMo = _chupForm();
  // Chụp thêm lần nữa sau tick này: attachDate/attachMonth gọi ngay sau modalThay điền ô ngày (như openModal).
  setTimeout(() => { if (el('overlay').classList.contains('show')) _formLucMo = _chupForm(); }, 0);
}
// Mở lớp chờ NGAY khi bấm (bấm thêm lần nữa không mở thêm lớp), tải xong vẽ nội dung bằng modalThay.
// Tải hỏng thì gỡ lớp chờ — lỗi đã được guard báo bằng toast.
async function moModalCho(wide, nap) {
  openModal(`<div class="mb"><div class="spinner"></div></div>`, wide);
  try { return await nap(); }
  catch (e) { if (el('overlay').classList.contains('show')) modalBack(); throw e; }
}
// LÙI MỘT LỚP: còn lớp dưới thì vẽ lại lớp đó (vd Sửa phòng -> về Chi tiết phòng), hết thì đóng hẳn.
// Dùng cho: vuốt mép trái, nút ‹ trên đầu modal, Back của hệ điều hành.
function modalBack() {
  if (!el('overlay').classList.contains('show')) return false;
  if (_lopModal.length > 1) {
    if (!window._dangLuu && formDangDo()
        && !confirm('Bạn có dữ liệu chưa lưu.\n\nQuay lại và bỏ những gì vừa nhập?')) return true;
    _lopModal.pop();
    _veModal(_lopModal[_lopModal.length - 1]);
    _formLucMo = _chupForm();
    return true;
  }
  closeModal();
  return true;
}
function closeModal() {
  if (!window._dangLuu && formDangDo()
      && !confirm('Bạn có dữ liệu chưa lưu.\n\nĐóng lại và bỏ những gì vừa nhập?')) return;
  closeModalNgay();
}
// Đóng thẳng, không hỏi — dùng khi người dùng ĐÃ đồng ý bỏ (vd đã xác nhận ở adminGo)
function closeModalNgay() {
  const dangMo = el('overlay').classList.contains('show');
  _formLucMo = null; _lopModal = []; _manChiTiet = null;
  el('overlay').classList.remove('show');
  el('modal').removeAttribute('style');
  document.body.classList.remove('modal-open');
  // Trả lại mục lịch sử đã mượn, CHỈ khi modal đang thật sự mở (closeModal gọi ở ~139 chỗ, nhiều chỗ
  // gọi lúc không có modal — lùi lịch sử ở đó là văng khỏi màn). Hoãn một tick vì nhiều chỗ đóng modal
  // rồi mở modal khác trong cùng cú bấm: hoãn thì openModal kịp huỷ hẹn và dùng lại mục đang có.
  if (dangMo && _modalCoLichSu) {
    _modalCoLichSu = false;
    clearTimeout(_henTraLichSu);
    _henTraLichSu = setTimeout(() => {
      _henTraLichSu = null;
      if (el('overlay').classList.contains('show')) return;   // đã có modal khác mở lên -> giữ mục đó
      // CHỈ trả khi ta còn đang ĐỨNG trên đúng mục đã mượn. Rất nhiều chỗ làm "đóng modal rồi đi màn
      // khác" ngay trong một cú bấm (stuGoAdmin, reloadView, lưu hoá đơn xong nhảy màn...) — lúc đó
      // adminGo đã đẩy mục MỚI, mục mượn nằm phía sau; back() sẽ kéo URL ngược về màn cũ trong khi
      // màn hình đang hiện màn mới (F5 là văng, copy link là sai màn). Mục mượn để lại cũng vô hại:
      // nó thành "màn trước" hợp lệ, Back kế tiếp rơi vào popstate thường và router vẽ đúng.
      if (!(history.state && history.state.modal)) return;
      _boQuaPopKe = true;               // cú popstate sinh ra từ đây là của ta, đừng diễn giải lại
      try { history.back(); } catch (e) { _boQuaPopKe = false; }
    }, 0);
  }
}
// Màn chi tiết gọi datManChiTiet(hàm, ...args) khi vẽ; form con lưu xong gọi luuXongVeLai(lamTuoiNen)
// -> vẽ lại màn chi tiết bằng dữ liệu mới, người dùng đứng nguyên chỗ cũ. Không đứng trong màn chi
// tiết nào -> đóng modal + làm tươi màn nền, đúng hành vi cũ.
let _manChiTiet = null;
function datManChiTiet(fn, ...args) { _manChiTiet = { fn, args }; }
async function luuXongVeLai(lamTuoiNen) {
  const ct = _manChiTiet;
  window._dangLuu = true;
  try {
    if (ct && el('overlay').classList.contains('show')) {
      _lopModal.length = 0;   // ảnh chụp các lớp cũ đã lỗi thời — màn chi tiết vẽ mới thành lớp gốc
      try { await ct.fn(...ct.args); } catch (e) { closeModalNgay(); }
    } else {
      closeModalNgay();
    }
    if (typeof lamTuoiNen === 'function') await lamTuoiNen();
  } finally { window._dangLuu = false; }
}

// Router (app-admin-core.js) và các cổng gọi hàm này TRƯỚC khi xử lý popstate của mình.
// Trả true = sự kiện đã được modal tiêu thụ, đừng đổi màn.
function modalXuLyPop() {
  if (_boQuaPopKe) {
    _boQuaPopKe = false;
    // Cú lùi này ta đã tính trước: hoặc do chính closeModalNgay gọi, hoặc do TRÌNH DUYỆT tự lùi cho
    // cùng một cú vuốt mép mà ta vừa xử lý (Chrome Android bắt vuốt mép trái làm cử chỉ back của
    // nó, song song với cử chỉ của app). Đừng lùi thêm lớp nữa.
    if (_henTraLichSu) { clearTimeout(_henTraLichSu); _henTraLichSu = null; }  // trình duyệt lùi hộ rồi
    _modalCoLichSu = false;                                    // mục lịch sử đã bị lấy đi
    if (el('overlay').classList.contains('show')) _muonMucLichSu();   // còn modal -> mượn lại mục khác
    return true;
  }
  if (!el('overlay').classList.contains('show')) return false;
  _modalCoLichSu = false;              // mục vừa bị trình duyệt lấy đi rồi
  modalBack();
  // Còn lớp nữa (hoặc người dùng bấm Huỷ ở hộp "chưa lưu") -> mượn lại một mục để lần Back sau
  // vẫn rơi vào modal chứ không nhảy ra khỏi màn.
  if (el('overlay').classList.contains('show')) _muonMucLichSu();
  return true;
}
function _muonMucLichSu() {
  try {
    history.pushState(Object.assign({}, history.state || {}, { modal: true }), '', location.href);
    _modalCoLichSu = true;
  } catch (e) { _modalCoLichSu = false; }   // không đẩy được thì thôi, lần Back sau sẽ đổi màn
}
// Cử chỉ vuốt mép trái gọi hàm này thay cho modalBack(): trên trình duyệt (không phải PWA standalone),
// vuốt mép trái CŨNG là cử chỉ back của Chrome/Safari -> ngay sau đó sẽ có một popstate cho CÙNG một
// thao tác của người dùng. Không chặn thì nó lùi tiếp lớp thứ hai, tức vuốt một cái mất hai màn.
function modalCuChiLui() {
  if (!el('overlay').classList.contains('show')) return;
  _boQuaPopKe = true;
  setTimeout(() => { _boQuaPopKe = false; }, 700);   // trình duyệt không lùi thì cờ tự tan, không kẹt
  modalBack();
}

// F5 / đóng tab / bấm Back của trình duyệt khi form đang dở -> nhờ trình duyệt hỏi hộ.
// closeModal chỉ cứu được đường TRONG app; F5 là đường của trình duyệt, phải chặn ở đây.
window.addEventListener('beforeunload', e => {
  if (window._dangLuu || !(formDangDo() || (typeof caiDatDangDo === 'function' && caiDatDangDo()))) return;
  e.preventDefault(); e.returnValue = '';   // trình duyệt tự hiện hộp "Rời khỏi trang?"
});

// Esc và bấm nền LÙI MỘT LỚP, giống nút × và Back của hệ điều hành. Gọi closeModal ở đây thì
// huỷ một hộp xác nhận là cuốn theo cả màn phía dưới. modalBack tự đóng hẳn khi chỉ còn một lớp,
// và vẫn hỏi trước khi bỏ dữ liệu đang nhập dở.
el('overlay').addEventListener('click', e => { if (e.target.id === 'overlay') modalBack(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') modalBack(); });

// Bọc lời gọi API trong try/catch + toast lỗi
async function guard(fn) {
  try { return await fn(); }
  catch (e) { toast(e.message || 'Có lỗi xảy ra', 'err'); throw e; }
}

// Trì hoãn gọi hàm cho tới khi ngừng gõ
function debounce(fn, ms = 180) {
  let t;
  return function (...args) { clearTimeout(t); t = setTimeout(() => fn.apply(this, args), ms); };
}

// ===== TÌM KIẾM + LỌC CỘT (dùng CHUNG một bộ hiển thị) =====================================
// Ô tìm kiếm lọc theo data-s (mọi cột). Phễu ▾ trên tiêu đề lọc theo TỪNG cột: cột ít giá trị
// (trạng thái, hợp đồng…) -> danh sách tick kiểu Excel; cột nhiều giá trị (họ tên…) -> ô gõ chữ
// "chứa". Cả hai đi qua applyRowFilters() nên HỢP với nhau, chỉ ẩn/hiện <tr> (mượt, không dựng lại
// bảng). State gắn trên table._flt (mất khi bảng render lại — chấp nhận). CSP: chỉ addEventListener.
// <= số giá trị phân biệt này -> danh sách tick; nhiều hơn -> ô gõ chữ.
// Phải phủ được cột Phòng: 29 phòng vượt ngưỡng cũ (12) nên phễu rơi về ô gõ tay, người dùng phải
// tự nhớ tên phòng. Danh sách có max-height 236px + cuộn nên dài hơn vẫn dùng được.
const COLFILT_MAX = 60;
const _FUNNEL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"></polygon></svg>';
const _stripSel = '.sub2,.sub,.rowbtns,button,.col-filt,.sort-ar,.rz-handle';
function _cellText(cell) {
  if (!cell) return '';
  const c = cell.cloneNode(true);
  c.querySelectorAll(_stripSel).forEach(n => n.remove());
  return (c.textContent || '').replace(/\s+/g, ' ').trim();
}
function _tableState(t) { return t._flt || (t._flt = { q: '', cols: new Map(), countId: null, page: 0, pageSize: 0, pagerId: null }); }

// Nguồn sự thật hiển thị hàng: qua ô tìm kiếm (data-s) VÀ mọi bộ lọc cột đang bật.
function applyRowFilters(table) {
  const st = table._flt; if (!st) return;
  const head = table.tHead && table.tHead.rows[0]; const nCol = head ? head.cells.length : 0;
  const body = table.tBodies && table.tBodies[0]; if (!body) return;
  // BL-56: bảng bật numWord + query SỐ thuần -> khớp nguyên token (gõ "301" ra đúng phòng 301, không lẫn
  // mã/SĐT chứa "301"). Query có chữ (tên/mã) -> vẫn khớp chứa-chuỗi như cũ.
  let qre = null; if (st.q && st.numWord && /^\d+$/.test(st.q)) qre = new RegExp('(?:^|\\D)' + st.q + '(?:\\D|$)');
  // quaLoc = hàng qua TÌM KIẾM + PHỄU CỘT, trước st.rowPass (bộ lọc nhóm của màn — vd pill Chưa/Đã thu).
  // Nhờ vậy onRows đếm được từng nhóm TRONG phạm vi đang lọc thay vì đếm cả bảng.
  const passing = [], quaLoc = [];
  for (const tr of body.rows) {
    if (tr.classList.contains('no-result')) continue;
    if (nCol && tr.cells.length !== nCol) continue; // hàng tổng/đặc biệt (colspan) -> để yên
    let show = true;
    if (st.q) { const ds = tr.getAttribute('data-s'); if (ds != null && (qre ? !qre.test(ds) : ds.indexOf(st.q) === -1)) show = false; }
    if (show) for (const [idx, f] of st.cols) {
      const v = _cellText(tr.cells[idx]);
      if (f.type === 'set') { if (f.set.size && !f.set.has(v)) { show = false; break; } }
      else if (f.text && v.toLowerCase().indexOf(f.text) === -1) { show = false; break; }
    }
    if (!show) { tr.style.display = 'none'; continue; }
    quaLoc.push(tr);
    if (st.rowPass && !st.rowPass(tr)) { tr.style.display = 'none'; continue; }
    passing.push(tr);
  }
  const n = passing.length, size = st.pageSize || 0;
  // BL-12: phân trang tại LỚP DOM — mọi hàng vẫn nằm trong DOM (phễu cột/tìm kiếm đọc được), chỉ ẩn hàng
  // ngoài trang hiện tại trong SỐ HÀNG ĐÃ QUA LỌC. Bảng không bật pageSize -> hiện hết như cũ.
  if (size > 0 && n > size) {
    const pages = Math.ceil(n / size);
    let page = st.page || 0; if (page >= pages) page = pages - 1; if (page < 0) page = 0; st.page = page;
    passing.forEach((tr, i) => { tr.style.display = (i >= page * size && i < (page + 1) * size) ? '' : 'none'; });
    _renderPager(table, st, n, page, pages);
  } else { passing.forEach(tr => { tr.style.display = ''; }); st.page = 0; _renderPager(table, st, n, 0, 1); }
  if (st.countId) { const c = el(st.countId); if (c) c.textContent = n; }
  // Bảng có dòng TỔNG (vd phiếu báo): tính lại tổng theo ĐÚNG các hàng đang lọc, không chỉ theo trang.
  if (st.onRows) { try { st.onRows(passing, table, quaLoc); } catch (e) { console.error('[onRows]', e); } }
  const er = table.querySelector('.no-result'); if (er) er.style.display = n === 0 ? '' : 'none';
  if (head) for (const th of head.cells) {
    const fn = th.querySelector('.col-filt'); if (!fn) continue;
    const f = st.cols.get(th.cellIndex);
    fn.classList.toggle('on', !!(f && (f.type === 'set' ? f.set.size : f.text)));
  }
}
// BL-12: khung phân trang (chỉ hiện khi >1 trang). Nút ‹ › đổi trang rồi áp lại bộ lọc.
function _renderPager(table, st, total, page, pages) {
  if (!st.pagerId) return;
  const box = el(st.pagerId); if (!box) return;
  if (!st.pageSize || pages <= 1) { box.innerHTML = ''; return; }
  const from = page * st.pageSize + 1, to = Math.min(total, (page + 1) * st.pageSize);
  box.innerHTML = `<button class="btn sm" ${page <= 0 ? 'disabled' : ''} data-pg="prev">‹ Trước</button>
    <span class="muted" style="font-size:13px">${from}–${to} / ${total} · trang ${page + 1}/${pages}</span>
    <button class="btn sm" ${page >= pages - 1 ? 'disabled' : ''} data-pg="next">Sau ›</button>`;
  box.querySelectorAll('[data-pg]').forEach(b => b.onclick = () => {
    st.page = (b.dataset.pg === 'next') ? page + 1 : page - 1;
    applyRowFilters(table);
    const p = table.closest('.panel'); if (p) window.scrollTo({ top: p.offsetTop - 60, behavior: 'smooth' });
  });
}
// Bật phân trang cho bảng trong cùng panel với `input` (thường là ô tìm kiếm). Gọi SAU attachRowSearch.
function enablePaging(input, pagerId, pageSize) {
  const panel = input && input.closest ? (input.closest('.panel') || document) : document;
  const table = panel.querySelector('table'); if (!table) return;
  const st = _tableState(table); st.pageSize = pageSize; st.pagerId = pagerId; st.page = 0;
  applyRowFilters(table);
}

// Nút xoá lọc dùng chung (thanh "Đang lọc", câu danh sách rỗng, hàng .no-result); attrs = data-act của màn.
const nutXoaLoc = attrs => `<button type="button" class="btn sm ghost" ${attrs}>${IC.x} ${NHAN_XOA_LOC}</button>`;
// Hàng báo rỗng của bảng có ô tìm/phễu cột — applyRowFilters hiện nó khi mọi hàng bị ẩn.
const hangKhongKhop = (dt, soCot) => `<tr class="no-result" style="display:none"><td colspan="${soCot}"><div class="empty">${trongKhongKhop(dt)} ${nutXoaLoc('data-act="xoaLocBang"')}</div></td></tr>`;
// Bỏ ô tìm, mọi phễu cột rồi tới bộ lọc riêng của màn (st.xoaLoc — có thể vẽ lại cả màn từ biến trạng thái,
// nên ô tìm phải xoá trước để listener của màn kịp đặt lại biến đó).
function xoaLocBang() {
  const table = this.closest('table'), st = table && table._flt; if (!st) return;
  st.cols.clear(); st.page = 0; st.q = '';
  if (st.oTim && st.oTim.value) { st.oTim.value = ''; st.oTim.dispatchEvent(new Event('input', { bubbles: true })); }
  if (st.xoaLoc) st.xoaLoc(); else applyRowFilters(table);
}

// Tìm kiếm tức thì (ô search) — nay đi qua applyRowFilters để HỢP với lọc cột.
function attachRowSearch(input, countId, opts) {
  if (!input) return;
  const panel = input.closest('.panel') || document;
  const table = panel.querySelector('table'); if (!table) return;
  const st = _tableState(table); st.countId = countId; st.oTim = input;
  if (opts && opts.numWord) st.numWord = true; else delete st.numWord;   // BL-56: query thuần số -> khớp nguyên token
  if (opts && opts.xoaLoc) st.xoaLoc = opts.xoaLoc;                      // bộ lọc riêng của màn, cho nút "Xóa bộ lọc"
  const run = () => { st.q = input.value.trim().toLowerCase(); st.page = 0; applyRowFilters(table); }; // BL-12: đổi tìm kiếm -> về trang 1
  input.addEventListener('input', run);
  if (input.value) run(); else applyRowFilters(table);
}

function _distinctCol(table, idx) {
  const body = table.tBodies[0], nCol = table.tHead.rows[0].cells.length, m = new Map();
  for (const tr of body.rows) {
    if (tr.classList.contains('no-result') || tr.cells.length !== nCol) continue;
    const v = _cellText(tr.cells[idx]); m.set(v, (m.get(v) || 0) + 1);
  }
  return m;
}
function _closeColPop() { const p = el('colPop'); if (p) p.remove(); document.removeEventListener('mousedown', _colPopOutside, true); }
function _colPopOutside(e) { const p = el('colPop'); if (p && !p.contains(e.target) && !e.target.closest('.col-filt')) _closeColPop(); }

function openColFilter(table, idx, anchor) {
  const prev = el('colPop'); _closeColPop();
  if (prev && prev._ci === idx && prev._t === table) return; // bấm lại phễu đang mở = đóng
  const st = _tableState(table);
  const dist = _distinctCol(table, idx);
  const cur = st.cols.get(idx);
  const th = table.tHead.rows[0].cells[idx];
  const label = _cellText(th) || 'Cột';
  // th có data-filt="list" -> luôn danh sách tick, dù bao nhiêu giá trị phân biệt
  const useList = dist.size > 0 && (th.dataset.filt === 'list' || dist.size <= COLFILT_MAX);
  const pop = document.createElement('div'); pop.id = 'colPop'; pop.className = 'col-pop'; pop._ci = idx; pop._t = table;
  let html = `<div class="cp-hd">Lọc: ${esc(label)}</div>`;
  if (useList) {
    const vals = [...dist.keys()].sort((a, b) => a.localeCompare(b, 'vi'));
    const sel = cur && cur.type === 'set' ? cur.set : null;
    html += `<label class="cp-all"><input type="checkbox" id="cpAll"> <b>Chọn tất cả</b></label><div class="cp-list">` +
      vals.map(v => `<label><input type="checkbox" class="cpv" value="${esc(v)}" ${(!sel || sel.has(v)) ? 'checked' : ''}><span>${esc(v || '(trống)')}</span><span class="cp-n">${dist.get(v)}</span></label>`).join('') +
      `</div><div class="cp-ft"><button class="btn sm ghost" id="cpClear">Xoá lọc</button><button class="btn sm pri" id="cpApply">Áp dụng</button></div>`;
  } else {
    html += `<div class="cp-tx"><input id="cpText" placeholder="Chứa chữ…" value="${cur && cur.type === 'text' ? esc(cur.text) : ''}"></div>` +
      `<div class="cp-ft"><button class="btn sm ghost" id="cpClear">Xoá lọc</button><button class="btn sm pri" id="cpApply">Áp dụng</button></div>`;
  }
  pop.innerHTML = html; document.body.appendChild(pop);
  const r = anchor.getBoundingClientRect();
  pop.style.top = (r.bottom + window.scrollY + 5) + 'px';
  let left = r.left + window.scrollX;
  if (left + pop.offsetWidth > window.scrollX + window.innerWidth - 8) left = window.scrollX + window.innerWidth - pop.offsetWidth - 8;
  pop.style.left = Math.max(window.scrollX + 8, left) + 'px';
  el('cpClear').addEventListener('click', () => { st.cols.delete(idx); applyRowFilters(table); _closeColPop(); });
  if (useList) {
    const all = el('cpAll'), boxes = [...pop.querySelectorAll('.cpv')];
    const sync = () => { all.checked = boxes.every(b => b.checked); all.indeterminate = !all.checked && boxes.some(b => b.checked); };
    sync();
    all.addEventListener('change', () => boxes.forEach(b => (b.checked = all.checked)));
    boxes.forEach(b => b.addEventListener('change', sync));
    el('cpApply').addEventListener('click', () => {
      const chosen = boxes.filter(b => b.checked).map(b => b.value);
      if (chosen.length === 0 || chosen.length === boxes.length) st.cols.delete(idx); // rỗng / tất cả = không lọc
      else st.cols.set(idx, { type: 'set', set: new Set(chosen) });
      applyRowFilters(table); _closeColPop();
    });
  } else {
    const inp = el('cpText'); setTimeout(() => inp.focus(), 0);
    const apply = () => { const t = inp.value.trim().toLowerCase(); if (t) st.cols.set(idx, { type: 'text', text: t }); else st.cols.delete(idx); applyRowFilters(table); };
    el('cpApply').addEventListener('click', () => { apply(); _closeColPop(); });
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') { apply(); _closeColPop(); } });
  }
  setTimeout(() => document.addEventListener('mousedown', _colPopOutside, true), 0);
}

// Gắn phễu ▾ vào tiêu đề mọi bảng danh sách (.table-wrap table). Cột trống (thao tác) -> bỏ qua.
function enhanceColFilters(root) {
  (root || document).querySelectorAll('.table-wrap table').forEach(table => {
    if (table._fltEnhanced) return;
    const head = table.tHead && table.tHead.rows[0], body = table.tBodies && table.tBodies[0];
    if (!head || !body || !body.querySelector('tr')) return;
    table._fltEnhanced = true; _tableState(table);
    for (const th of head.cells) {
      if (!_cellText(th) || th.querySelector('.col-filt')) continue;
      const f = document.createElement('span');
      f.className = 'col-filt'; f.title = 'Lọc cột'; f.innerHTML = _FUNNEL;
      f.addEventListener('click', e => { e.stopPropagation(); e.preventDefault(); openColFilter(table, th.cellIndex, f); });
      th.appendChild(f);
    }
  });
}
// Báo lỗi ngay tại ô (viền đỏ + dòng chữ dưới ô) và đưa con trỏ tới ô; gõ hoặc chọn lại là tự gỡ. Không thấy ô thì về toast.
function loiTaiO(id, cau) {
  const o = typeof id === 'string' ? el(id) : id;
  if (!o) return toast(cau, 'err');
  const f = o.closest('.field') || o.parentElement;
  f.classList.add('co-loi');
  let d = f.querySelector('.loi-o');
  if (!d) { d = document.createElement('div'); d.className = 'loi-o'; d.setAttribute('role', 'alert'); f.appendChild(d); }
  d.textContent = cau;
  const go = () => { f.classList.remove('co-loi'); d.remove(); o.removeEventListener('input', go); o.removeEventListener('change', go); };
  o.addEventListener('input', go); o.addEventListener('change', go);
  o.scrollIntoView({ block: 'center' }); o.focus({ preventScroll: true });
}

/* ---- Bộ lọc thời gian dùng chung ----
   Mọi màn lọc theo thời gian khai ở LTG_MAN. kieu: khoang (khoảng ngày) · thang (kỳ tháng) · nam (năm).
   chiKhoang: chỉ hai ô Từ / Đến, không nút chọn nhanh; bỏ trống một đầu = không chặn đầu đó.
   Giá trị là { tu, den } dạng YYYY-MM-DD, tính trọn ngày theo giờ Việt Nam; cả hai rỗng = tất cả.
   Máy chủ lọc [tu 00:00, den + 1 ngày 00:00). Lựa chọn gần nhất nhớ theo màn, theo tài khoản, trên từng máy. */
const LTG_NUT = {
  'hom-nay': 'Hôm nay', 'hom-qua': 'Hôm qua', '7-ngay': '7 ngày qua', 'thang-nay': 'Tháng này',
  'thang-truoc': 'Tháng trước', 'nam-nay': 'Năm nay', 'tat-ca': 'Tất cả',
};
const LTG_KIEU = {
  khoang: ['hom-nay', 'hom-qua', '7-ngay', 'thang-nay', 'thang-truoc', 'nam-nay'],
  thang: ['thang-nay', 'thang-truoc'],
  nam: ['nam-nay'],
};
const LTG_MAN = {
  phieu: { kieu: 'thang', macDinh: 'thang-nay' },
  dien: { kieu: 'thang', macDinh: 'thang-nay' },
  tamtru: { kieu: 'khoang', macDinh: 'tat-ca', chiKhoang: true },
  bienban: { kieu: 'thang', macDinh: 'thang-nay' },
  doanhthu: { kieu: 'nam', macDinh: 'nam-nay' },
  vipham: { kieu: 'nam', macDinh: 'tat-ca', tatCa: true },
  nhatky: { kieu: 'khoang', macDinh: 'thang-nay', tatCa: true },
  ravao: { kieu: 'khoang', macDinh: 'thang-nay', tatCa: true },
  guixe: { kieu: 'khoang', macDinh: '7-ngay', bo: ['nam-nay'] },
  baocao: { kieu: 'khoang', macDinh: 'thang-nay', bo: ['nam-nay'] },
};
const cuoiThang = ym => addDays(themThang(ym, 1) + '-01', -1);
function khoangThoiGian(nut, moc = today()) {
  const m = moc.slice(0, 7), y = moc.slice(0, 4);
  switch (nut) {
    case 'hom-nay': return { tu: moc, den: moc };
    case 'hom-qua': { const d = addDays(moc, -1); return { tu: d, den: d }; }
    case '7-ngay': return { tu: addDays(moc, -6), den: moc };
    case 'thang-nay': return { tu: m + '-01', den: cuoiThang(m) };
    case 'thang-truoc': { const t = themThang(m, -1); return { tu: t + '-01', den: cuoiThang(t) }; }
    case 'nam-nay': return { tu: y + '-01-01', den: y + '-12-31' };
    case 'tat-ca': return { tu: '', den: '' };
  }
  return null;
}
// ‹ ›: khoảng trọn năm / trọn tháng thì nhảy năm / tháng, còn lại nhảy đúng bằng độ dài khoảng.
function dichKhoang(k, huong) {
  const { tu, den } = k;
  if (tu.slice(5) === '01-01' && den === tu.slice(0, 4) + '-12-31') {
    const y = +tu.slice(0, 4) + huong;
    return { tu: `${y}-01-01`, den: `${y}-12-31` };
  }
  if (tu.slice(8) === '01' && den === cuoiThang(tu.slice(0, 7))) {
    const t = themThang(tu.slice(0, 7), huong);
    return { tu: t + '-01', den: cuoiThang(t) };
  }
  const n = Math.round((Date.parse(den) - Date.parse(tu)) / 86400000) + 1;
  return { tu: addDays(tu, huong * n), den: addDays(den, huong * n) };
}
const nhanKhoang = k => !k.tu ? 'Tất cả thời gian' : k.tu === k.den ? fmtDate(k.tu) : `${fmtDate(k.tu)} – ${fmtDate(k.den)}`;
const _ltgNut = man => { const c = LTG_MAN[man]; return c.chiKhoang ? [] : LTG_KIEU[c.kieu].filter(n => !(c.bo || []).includes(n)).concat(c.tatCa ? ['tat-ca'] : []); };
const _ltgKhop = (man, k) => _ltgNut(man).find(n => { const r = khoangThoiGian(n); return r.tu === k.tu && r.den === k.den; }) || '';
const _ltgKhoa = man => `ktx_loctg:${(Auth.user || {}).username || ''}:${man}`;
// Lựa chọn đã nhớ của màn: nút chọn nhanh tính lại theo hôm nay ("Tháng này" sang tháng sau vẫn là tháng này),
// khoảng tự chọn giữ đúng ngày. Chưa nhớ gì thì lấy mặc định của màn.
function locTGDoc(man) {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(_ltgKhoa(man)) || 'null'); } catch (e) { s = null; }
  if (s && s.nut && _ltgNut(man).includes(s.nut)) return khoangThoiGian(s.nut);
  const ngay = /^\d{4}-\d{2}-\d{2}$/;
  if (LTG_MAN[man].chiKhoang) {
    const tu = s && ngay.test(s.tu || '') ? s.tu : '', den = s && ngay.test(s.den || '') ? s.den : '';
    return tu && den && tu > den ? khoangThoiGian('tat-ca') : { tu, den };
  }
  if (s && ngay.test(s.tu || '') && ngay.test(s.den || '') && s.tu <= s.den) return { tu: s.tu, den: s.den };
  return khoangThoiGian(LTG_MAN[man].macDinh);
}
const _LTG = {};
// Thanh lọc của màn `man` đang ở khoảng k; onDoi(k) chạy khi người dùng đổi. opt: { min, max } (YYYY-MM-DD).
function locTG(man, k, onDoi, opt) {
  const c = LTG_MAN[man], o = opt || {};
  const s = _LTG[man] = Object.assign(_LTG[man] || {}, { k, onDoi, min: o.min || '', max: o.max || '' });
  const khop = _ltgKhop(man, k);
  const vuot = x => (s.max && x.tu > s.max) || (s.min && x.den < s.min);
  const luiDuoc = !!k.tu && !vuot(dichKhoang(k, -1)), toiDuoc = !!k.tu && !vuot(dichKhoang(k, 1));
  const tuyChinh = c.kieu !== 'nam' && (s.mo || (!khop && !!k.tu));
  const vien = (n, chu, bat) => `<button type="button" class="btn sm ${bat ? 'pri' : ''}" aria-pressed="${bat}" data-act="locTGBam" data-args='["${man}","${n}"]'>${chu}</button>`;
  const dich = (h, chu, nhan, duoc) => `<button type="button" class="btn sm ghost loc-tg-dich" data-act="locTGBam" data-args='["${man}","${h}"]' aria-label="${nhan}" title="${nhan}"${duoc ? '' : ' disabled'}>${chu}</button>`;
  const oNgay = (dau, iso, nhan) => `<label class="loc-tg-o">${nhan} <input readonly class="date-in" id="ltg_${man}_${dau}" data-iso="${iso}" value="${iso ? fmtDate(iso) : ''}"
    placeholder="Chọn ngày" aria-label="${nhan} ngày"${s.max ? ` data-max="${s.max}"` : ''}${s.min ? ` data-min="${s.min}"` : ''} data-act="locTGLich" data-args='["${man}","${dau}"]'></label>`;
  if (c.chiKhoang) {
    return `<div class="loc-tg" id="ltg_${man}" role="group" aria-label="Lọc theo khoảng ngày">${oNgay('tu', k.tu, 'Từ')}${oNgay('den', k.den, 'Đến')}${k.tu || k.den
      ? `<button type="button" class="btn sm ghost" data-act="locTGBam" data-args='["${man}","tat-ca"]'>Xoá lọc</button>` : ''}</div>`;
  }
  const ym = (k.tu || today()).slice(0, 7);
  const oTuyChinh = !tuyChinh ? '' : c.kieu === 'thang'
    ? `<label class="loc-tg-o">Kỳ <input readonly class="date-in" id="ltg_${man}_thang" data-ym="${ym}" value="${monthLabel(ym)}" aria-label="Chọn kỳ"
        ${s.max ? ` data-max="${s.max.slice(0, 7)}"` : ''}${s.min ? ` data-min="${s.min.slice(0, 7)}"` : ''} data-act="locTGLich" data-args='["${man}","thang"]'></label>`
    : oNgay('tu', k.tu, 'Từ') + oNgay('den', k.den, 'Đến');
  return `<div class="loc-tg" id="ltg_${man}" role="group" aria-label="Lọc theo thời gian">
    <div class="loc-tg-ky">${dich('lui', '‹', 'Kỳ trước', luiDuoc)}<span class="loc-tg-khoang">${IC.calendar} ${nhanKhoang(k)}</span>${dich('toi', '›', 'Kỳ sau', toiDuoc)}</div>
    <div class="loc-tg-nut">${_ltgNut(man).map(n => vien(n, LTG_NUT[n], khop === n)).join('')}${c.kieu === 'nam' ? '' : vien('tuy-chinh', 'Tùy chỉnh', tuyChinh)}</div>
    ${oTuyChinh ? `<div class="loc-tg-tuy">${oTuyChinh}</div>` : ''}
  </div>`;
}
function _ltgApDung(man, k) {
  const s = _LTG[man];
  const khop = _ltgKhop(man, k);
  try { localStorage.setItem(_ltgKhoa(man), JSON.stringify(khop ? { nut: khop } : k)); } catch (e) { /* trình duyệt chặn bộ nhớ: vẫn lọc, chỉ không nhớ */ }
  s.k = k;
  s.onDoi(k);
}
function locTGBam(man, hd) {
  const s = _LTG[man];
  if (!s) return;
  if (hd === 'tuy-chinh') {
    s.mo = true;
    const o = el('ltg_' + man);
    if (o) o.outerHTML = locTG(man, s.k, s.onDoi, { min: s.min, max: s.max });
    return;
  }
  const k = hd === 'lui' || hd === 'toi' ? dichKhoang(s.k, hd === 'lui' ? -1 : 1) : khoangThoiGian(hd);
  if (!k) return;
  s.mo = false;
  _ltgApDung(man, k);
}
function locTGLich(man, dau) {
  this.onchange = () => locTGNhap(man);
  if (dau === 'thang') openMonthPicker(this); else openCalendar(this);
}
function locTGNhap(man) {
  if (!_LTG[man]) return;
  if (LTG_MAN[man].kieu === 'thang') {
    const ym = el(`ltg_${man}_thang`).dataset.ym;
    if (ym) _ltgApDung(man, { tu: ym + '-01', den: cuoiThang(ym) });
    return;
  }
  const tu = el(`ltg_${man}_tu`).dataset.iso, den = el(`ltg_${man}_den`).dataset.iso;
  if (!LTG_MAN[man].chiKhoang && (!tu || !den)) return;
  if (tu && den && tu > den) return loiTaiO(`ltg_${man}_den`, 'Ngày kết thúc phải từ ngày bắt đầu trở đi.');
  _ltgApDung(man, { tu, den });
}
// Trần một tệp gửi lên: 25MB (owner chốt 12/08/2026). Body máy chủ để 36MB vì base64 phồng ~4/3.
const TEP_TOI_DA_MB = 25;
const TEP_NHAN = ['application/pdf', 'image/png', 'image/jpeg'];
// Báo lỗi NẰM LẠI ngay dưới ô chọn tệp — toast trôi mất thì người ta tưởng bấm xong là xong.
function _tepLoi(input, chu) {
  input.value = '';
  let o = input.parentElement && input.parentElement.querySelector('.tep-loi');
  if (!o) {
    o = document.createElement('div'); o.className = 'tep-loi';
    (input.parentElement || document.body).appendChild(o);
  }
  o.textContent = chu;
  toast(chu, 'err');
  return false;
}
function tepHopLe(input, f, nhan, loai) {
  const o = input.parentElement && input.parentElement.querySelector('.tep-loi');
  if (o) o.remove();
  const nhanLoai = loai || TEP_NHAN;
  const mb = (f.size / 1024 / 1024).toFixed(1);
  if (f.size > TEP_TOI_DA_MB * 1024 * 1024) {
    return _tepLoi(input, `${nhan}: tệp ${mb}MB, vượt mức cho phép ${TEP_TOI_DA_MB}MB. Nén hoặc chụp lại nhỏ hơn.`);
  }
  if (f.type && !nhanLoai.includes(f.type)) {
    const ten = nhanLoai.map(x => ({ 'application/pdf': 'PDF', 'image/png': 'PNG', 'image/jpeg': 'JPG' }[x] || x)).join(' · ');
    const duoi = (/\.([a-z0-9]{1,6})$/i.exec(f.name || '') || [])[1];
    return _tepLoi(input, `${nhan}: chỉ nhận ${ten}. Tệp bạn chọn là ${duoi ? 'tệp ' + duoi.toUpperCase() : 'loại khác'} — ảnh iPhone (HEIC) phải đổi sang JPG trước.`);
  }
  return true;
}

/* ===== SỬA ẢNH DÙNG CHUNG (CCCD): xoay hai chiều + cắt ==========================================
   Thẻ chụp lệch hướng thì không phép xử lý tự động nào sửa được, phải xoay tay (BL-108). Dùng ở
   trang in tạm trú và form Sửa hồ sơ, nên để chung đây. Nơi gọi tự quyết lưu đi đâu qua `xong`. */
const ANH_CHAT = 0.92;
const ANH_MOC = { tt: [1, 1], tp: [0, 1], dt: [1, 0], dp: [0, 0] };  // góc kéo -> neo là góc đối diện
// Vẽ lại ảnh sau khi quay `goc` độ (bội số của 90) — canvas đảo cạnh khi quay 90/270.
function anhVeXoay(src, goc) {
  const g = ((goc % 360) + 360) % 360, nga = g === 90 || g === 270;
  const cv = document.createElement('canvas');
  cv.width = nga ? src.height : src.width; cv.height = nga ? src.width : src.height;
  const cx = cv.getContext('2d');
  cx.translate(cv.width / 2, cv.height / 2); cx.rotate(g * Math.PI / 180);
  cx.drawImage(src, -src.width / 2, -src.height / 2);
  return cv;
}
// Nạp bằng thẻ <img>, KHÔNG dùng fetch: CSP connect-src chỉ mở 'self' nên fetch một data: URL bị
// chặn — ảnh vừa chọn từ máy (FileReader) hay vừa xoay xong đều là data: URL, xoay/cắt lần nữa là hỏng.
// img-src đã mở data: và blob: nên đường này chạy cho mọi nguồn.
async function anhNap(nguon) {
  const img = new Image();
  img.decoding = 'async';
  img.src = nguon;
  await new Promise((xong, loi) => {
    if (img.complete && img.naturalWidth) return xong();
    img.onload = xong;
    img.onerror = () => loi(new Error('không đọc được ảnh'));
  });
  if (!img.naturalWidth) throw new Error('không đọc được ảnh');
  return createImageBitmap(img);
}
// Mỗi lượt ghi là một lượt nén JPEG nên màn này gom mọi thao tác, bấm Lưu mới ghi MỘT lần.
let _anhSua = null;
async function anhSuaMo(nguon, tieuDe, xong) {
  let bm;
  try { bm = await anhNap(nguon); }
  catch (e) { toast('Không mở được ảnh — thử lại hoặc chọn ảnh khác', 'err'); return; }
  _anhSua = { bm, goc: 0, box: { x: 0, y: 0, w: 1, h: 1 }, xong };
  openModal(`
    <div class="mh"><h3>${IC.crop} ${esc(tieuDe || 'Cắt & xoay ảnh')}</h3><button class="x" aria-label="Đóng" data-act="anhSuaDong">×</button></div>
    <div class="mb">
      <div class="muted" style="font-size:12.5px;line-height:1.5">${IC.info} Kéo trong ảnh để khoanh vùng, kéo góc để co giãn, kéo giữa khung để dời; bấm <strong>Xong</strong> mới áp dụng.</div>
      <div style="text-align:center;margin-top:10px"><div id="anhKhung" class="anh-khung"><canvas id="anhNen"></canvas>
        <div id="anhVung" class="anh-vung">${Object.keys(ANH_MOC).map(g => `<div class="anh-moc" data-goc="${g}"></div>`).join('')}</div></div></div>
      <div class="flex" style="gap:8px;justify-content:center;margin-top:12px;flex-wrap:wrap">
        <button class="btn sm" type="button" data-act="anhSuaXoay" data-args='[-1]'>${IC.rotateLeft} Xoay trái</button>
        <button class="btn sm" type="button" data-act="anhSuaXoay" data-args='[1]'>${IC.rotateRight} Xoay phải</button>
        <button class="btn sm" type="button" data-act="anhSuaChonHet">${IC.undo} Chọn cả ảnh</button>
      </div>
    </div>
    <div class="mf"><button class="btn" data-act="anhSuaDong">Huỷ</button>
      <button class="btn pri" data-act="anhSuaLuu">${IC.check} Xong</button></div>`, true);
  anhSuaVe();
  anhSuaKeo();
}
function anhSuaVe() {
  const cv = el('anhNen'); if (!cv || !_anhSua) return;
  const anh = anhVeXoay(_anhSua.bm, _anhSua.goc);
  cv.width = anh.width; cv.height = anh.height;
  cv.getContext('2d').drawImage(anh, 0, 0);
  anhSuaVeVung();
}
function anhSuaVeVung() {
  const v = el('anhVung'); if (!v || !_anhSua) return;
  const b = _anhSua.box, pc = n => (n * 100) + '%';
  v.style.left = pc(b.x); v.style.top = pc(b.y); v.style.width = pc(b.w); v.style.height = pc(b.h);
}
// Khung chọn tính theo TỈ LỆ 0–1 của ảnh nên không phụ thuộc cỡ hiển thị.
function anhSuaKeo() {
  const khung = el('anhKhung'), vung = el('anhVung');
  if (!khung) return;
  let kieu = null, dau = null, neo = null;
  const ke = (v, min, max) => Math.min(max, Math.max(min, v));
  const viTri = e => {
    const r = khung.getBoundingClientRect();
    return { x: ke((e.clientX - r.left) / r.width, 0, 1), y: ke((e.clientY - r.top) / r.height, 0, 1) };
  };
  // Khung đang phủ kín ảnh thì kéo trong ảnh là VẼ VÙNG MỚI — dời khung to bằng cả ảnh thì vô nghĩa.
  const phuKin = () => _anhSua.box.w > 0.995 && _anhSua.box.h > 0.995;
  khung.addEventListener('pointerdown', e => {
    if (!_anhSua) return;
    const moc = e.target.closest ? e.target.closest('.anh-moc') : null;
    kieu = moc ? moc.dataset.goc : (vung.contains(e.target) && !phuKin() ? 'keo' : 'moi');
    dau = viTri(e); neo = Object.assign({}, _anhSua.box);
    khung.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  khung.addEventListener('pointermove', e => {
    if (!kieu || !_anhSua) return;
    const p = viTri(e);
    if (kieu === 'keo') {
      _anhSua.box = { x: ke(neo.x + p.x - dau.x, 0, 1 - neo.w), y: ke(neo.y + p.y - dau.y, 0, 1 - neo.h), w: neo.w, h: neo.h };
    } else {
      const m = ANH_MOC[kieu];
      const ax = m ? neo.x + (m[0] ? neo.w : 0) : dau.x;
      const ay = m ? neo.y + (m[1] ? neo.h : 0) : dau.y;
      _anhSua.box = { x: Math.min(p.x, ax), y: Math.min(p.y, ay), w: Math.abs(p.x - ax), h: Math.abs(p.y - ay) };
    }
    anhSuaVeVung();
  });
  // Quệt hụt ra nền để lại khung bé xíu, cắt ra là mất ảnh -> trả về chọn cả ảnh.
  const buong = () => {
    if (!kieu) return;
    kieu = null;
    if (_anhSua && (_anhSua.box.w < 0.03 || _anhSua.box.h < 0.03)) anhSuaChonHet();
  };
  khung.addEventListener('pointerup', buong);
  khung.addEventListener('pointercancel', buong);
}
function anhSuaChonHet() {
  if (!_anhSua) return;
  _anhSua.box = { x: 0, y: 0, w: 1, h: 1 };
  anhSuaVeVung();
}
// Xoay cả khung chọn theo ảnh để người dùng khỏi khoanh lại từ đầu.
function anhSuaXoay(chieu) {
  if (!_anhSua) return;
  const b = _anhSua.box, phai = chieu > 0;
  _anhSua.goc += phai ? 90 : -90;
  _anhSua.box = phai
    ? { x: 1 - (b.y + b.h), y: b.x, w: b.h, h: b.w }
    : { x: b.y, y: 1 - (b.x + b.w), w: b.h, h: b.w };
  anhSuaVe();
}
function anhSuaCatRa(t) {
  const anh = anhVeXoay(t.bm, t.goc), b = t.box;
  const sw = Math.max(1, Math.round(b.w * anh.width)), sh = Math.max(1, Math.round(b.h * anh.height));
  const out = document.createElement('canvas'); out.width = sw; out.height = sh;
  out.getContext('2d').drawImage(anh, Math.round(b.x * anh.width), Math.round(b.y * anh.height), sw, sh, 0, 0, sw, sh);
  return out;
}
async function anhSuaLuu() {
  if (!_anhSua) return;
  const nut = this, t = _anhSua;
  nut.disabled = true;
  try {
    await t.xong(anhSuaCatRa(t));
    anhSuaDong();
  } catch (e) {
    toast('Lưu ảnh thất bại: ' + (e.message || 'lỗi kết nối'), 'err');
    nut.disabled = false;
  }
}
function anhSuaDong() {
  if (_anhSua && _anhSua.bm && _anhSua.bm.close) _anhSua.bm.close();
  _anhSua = null;
  closeModal();
}

// Nhấp tiêu đề cột để SẮP XẾP — áp cho mọi bảng danh sách. Màn Học viên có sắp xếp riêng (dựng lại
// từ dữ liệu, th mang data-sort) nên bỏ qua, không gắn đè.
// Sắp ở lớp DOM: đảo thứ tự <tr> rồi gọi applyRowFilters để phễu/tìm kiếm/phân trang khớp lại.
function _sortKhoa(s) {
  const t = (s || '').trim();
  if (!t || t === '—') return { n: null, s: '' };
  // Ngày, kèm giờ nếu có (màn Lịch sử: "11/08/2026 · 17:06") — bỏ giờ thì mọi dòng cùng ngày
  // ra khoá bằng nhau, nhấp vào không thấy đổi gì.
  const ngay = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\D+(\d{1,2}):(\d{2}))?/);
  if (ngay) {
    const d = ngay[3] + ngay[2].padStart(2, '0') + ngay[1].padStart(2, '0');
    const g = ngay[4] ? ngay[4].padStart(2, '0') + ngay[5] : '0000';
    return { n: +(d + g), s: t };
  }
  const so = t.replace(/[.\s]/g, '').replace(',', '.');
  if (/^[+-]?\d+(\.\d+)?$/.test(so)) return { n: parseFloat(so), s: t };
  return { n: null, s: t.toLowerCase() };
}
function sapXepCot(table, idx) {
  const st = _tableState(table);
  st.sort = st.sort && st.sort.idx === idx ? { idx, dir: -st.sort.dir } : { idx, dir: 1 };
  const body = table.tBodies[0];
  const nCol = table.tHead.rows[0].cells.length;
  const hang = [...body.rows].filter(tr => tr.cells.length === nCol && !tr.classList.contains('no-result'));
  const khac = [...body.rows].filter(tr => !hang.includes(tr));
  hang.sort((a, b) => {
    const x = _sortKhoa(_cellText(a.cells[idx])), y = _sortKhoa(_cellText(b.cells[idx]));
    if (x.n !== null && y.n !== null) return (x.n - y.n) * st.sort.dir;
    if (x.n !== null) return -1;
    if (y.n !== null) return 1;
    return x.s.localeCompare(y.s, 'vi') * st.sort.dir;
  });
  hang.forEach(tr => body.appendChild(tr));
  khac.forEach(tr => body.appendChild(tr));
  for (const th of table.tHead.rows[0].cells) {
    const ar = th.querySelector('.sort-ar');
    if (ar) ar.textContent = th.cellIndex === idx ? (st.sort.dir === 1 ? '▲' : '▼') : '';
  }
  applyRowFilters(table);
}
function enhanceColSort(root) {
  (root || document).querySelectorAll('.table-wrap table').forEach(table => {
    if (table._sortEnhanced) return;
    const head = table.tHead && table.tHead.rows[0], body = table.tBodies && table.tBodies[0];
    if (!head || !body || !body.querySelector('tr')) return;
    if ([...head.cells].some(th => th.dataset.sort)) return; // bảng tự lo sắp xếp
    table._sortEnhanced = true; _tableState(table);
    for (const th of head.cells) {
      if (!_cellText(th)) continue;
      th.classList.add('sortable');
      th.title = th.title || 'Bấm để sắp xếp theo cột này';
      if (!th.querySelector('.sort-ar')) {
        const a = document.createElement('span'); a.className = 'sort-ar'; th.appendChild(a);
      }
      th.addEventListener('click', e => {
        if (e.target.closest && e.target.closest('.rz-handle,.col-filt')) return;
        sapXepCot(table, th.cellIndex);
      });
    }
  });
}
const _enhColScan = debounce(() => { enhanceColFilters(document); enhanceColSort(document); }, 60);
if (typeof MutationObserver !== 'undefined') new MutationObserver(_enhColScan).observe(document.body, { childList: true, subtree: true });
