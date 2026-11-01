// === app-invoices-settings.js — tach tu app.js (CHANG 4 refactor). Classic script, GIU global scope cho onclick. ===
// KHONG doi thu tu nap trong index.html; boot()/chong-bam/click-listener nam o app-portals-boot.js (cuoi).
// BL-67: đã BỎ invStatusBadge/invActions/setInvStatus — di sản pha QR/tài chính (GĐ2), không nơi gọi.
// Biểu đồ cột mini (sparkline) tiêu thụ điện
function sparkBars(series) {
  const max = Math.max(1, ...series.map(s => s.kwh));
  const w = 9, gap = 3, h = 28;
  const bars = series.map((s, i) => {
    const bh = s.kwh > 0 ? Math.max(2, Math.round(s.kwh / max * h)) : 0;
    const last = i === series.length - 1;
    return `<rect x="${i * (w + gap)}" y="${h - bh}" width="${w}" height="${bh}" rx="1.5" fill="${last ? 'var(--brand)' : 'var(--line2)'}"><title>${monthLabel(s.month)}: ${s.kwh} kWh</title></rect>`;
  }).join('');
  return `<svg width="${series.length * (w + gap)}" height="${h}" style="vertical-align:middle;display:block">${bars}</svg>`;
}
function deltaTag(cur, prev) {
  const d = cur - prev;
  if (!prev && !cur) return '<span class="muted">—</span>';
  if (d === 0) return '<span class="muted">= kỳ trước</span>';
  const up = d > 0;
  return `<span style="color:${up ? 'var(--red-ink)' : 'var(--green-ink)'};font-weight:600">${up ? '▲' : '▼'} ${Math.abs(d)} kWh</span>`;
}
// Pháp nhân của phiếu lấy theo giới tính NGƯỜI, không theo giới tính phòng (HV có thể ở phòng khác giới).
// student_gender do API trả; studentById chỉ là đường lùi vì HV đã khoá không có trong ST.students.
const invLegalEntity = i => legalEntityCell(i.student_gender || (studentById(i.student_id) || {}).gender);
let _invAll = [];   // hoa don thang hien hanh — de phieuBao/invoiceForm/exportCSV tu lay lai theo id (khong nhoi object vao data-args)
let _invTbl = null; // tham chieu bang phieu bao dang hien -> exportCSV/tinh tong doc duoc tap hang dang loc (_visIds)
async function viewInvoices() {
  // Vẽ lại màn (đánh dấu đã thu, tính lại, xoá, lưu phiếu…) không được làm mất PHỄU CỘT đang lọc
  // (state nằm trên table cũ) lẫn vị trí cuộn — chụp lại trước, trả lại sau khi dựng bảng mới.
  const fltCu = (_invTbl && _invTbl._flt && _invTbl._flt.cols && _invTbl._flt.cols.size)
    ? { cols: new Map(_invTbl._flt.cols), page: _invTbl._flt.page || 0 } : null;
  const cuonCu = window.scrollY;
  el('topActions').innerHTML = `<button class="btn" data-act="electricForm">${IC.zap} Chỉ số điện</button><button class="btn" data-act="oneInvoiceForm">${IC.plus} Phiếu báo 1 học viên</button><button class="btn pri" data-act="generateForm">${IC.receipt} Lập phiếu báo tháng</button>`;
  el('content').innerHTML = '<div class="spinner"></div>';
  const months = await guard(() => API.invoiceMonths());
  // Chỉ tự nhảy tới kỳ CÓ hóa đơn khi đang ở kỳ MẶC ĐỊNH (tháng hiện tại) mà nó chưa có hóa đơn.
  // Không ép nữa khi người dùng đã chọn kỳ khác — để chọn được cả kỳ chưa có hóa đơn (BL-53).
  if (months.length && invMonth === curMonth() && !months.includes(invMonth)) invMonth = months[0];
  const all = await guard(() => API.invoices(invMonth));
  _invAll = all;
  let ehist = { months: [], rooms: [] };
  const loiPhu = [];
  try { ehist = await API.electricHistory(invMonth, 6); } catch { loiPhu.push('lịch sử điện theo phòng'); }
  // Kỳ trước — để tính xu hướng cơ cấu doanh thu (▲▼ so kỳ trước)
  let prevAll = [];
  const prevInvMonth = (() => { let [yy, mm] = invMonth.split('-').map(Number); mm--; if (mm === 0) { mm = 12; yy--; } return `${yy}-${String(mm).padStart(2, '0')}`; })();
  let coKyTruoc = true;
  try { prevAll = await API.invoices(prevInvMonth); } catch { coKyTruoc = false; loiPhu.push('phiếu kỳ trước để so sánh'); }
  const elecPanel = ehist.rooms.length ? `<div class="panel"><div class="hd"><h2>${IC.zap} Tiêu thụ điện theo phòng — so với kỳ trước</h2><span class="muted" style="font-size:12px">${ehist.months.length} tháng gần nhất · cột đậm là kỳ này</span></div>
    <div class="table-wrap"><table><thead><tr><th>Phòng</th><th>Xu hướng</th><th class="num">Kỳ này</th><th>Chênh lệch</th></tr></thead><tbody>
      ${ehist.rooms.map(r => { const cur = r.series[r.series.length - 1].kwh; const prev = r.series.length > 1 ? r.series[r.series.length - 2].kwh : 0; return `<tr>
        <td><div class="flex stu-name" data-act="roomDetail" data-args='[${r.room_id}]' role="button" tabindex="0" title="Xem chi tiết phòng — ai đang ở"><div><strong>${esc(r.room_name)}</strong></div><span class="row-chev" aria-hidden="true">${IC.chevronRight}</span></div></td>
        <td>${sparkBars(r.series)}</td>
        <td class="num"><strong>${cur}</strong> kWh</td>
        <td>${deltaTag(cur, prev)}</td>
      </tr>`; }).join('')}
    </tbody></table></div></div>` : '';
  // Phòng thuê nguyên phòng: chỉ người ký HĐ chịu tiền, các thành viên có phiếu 0 đồng.
  // Ẩn phiếu 0 đồng đó cho đỡ rối, nhưng ĐẾM và cho bật lại — ẩn im lặng thì mất dấu vết.
  const laNguyenPhong = i => (roomById(i.room_id) || {}).room_type === 'whole';
  const laThanhVienNP = i => laNguyenPhong(i) && !(+i.total);
  let list = all.slice();
  const soAn = list.filter(laThanhVienNP).length;
  if (!invHienThanhVienNP) list = list.filter(i => !laThanhVienNP(i));
  // Pill Chưa/Đã thu KHÔNG cắt list ở đây nữa — nó là bộ lọc DOM (st.rowPass) chạy chung với tìm kiếm
  // + phễu cột, nên số trên pill đếm đúng TRONG phạm vi đang lọc (owner 04/09: lọc 202 thì đếm của 202).
  // Tìm kiếm áp dụng bằng ẩn/hiện hàng (attachRowSearch)

  const total = all.reduce((a, i) => a + (+i.total || 0), 0);

  // Cơ cấu doanh thu: tách Tổng theo từng khoản (tiền phòng/điện/nước/DV/giặt/xe) + xu hướng so kỳ trước.
  const sumK = (arr, k) => arr.reduce((a, i) => a + (+i[k] || 0), 0); // dùng cho dòng TỔNG cuối bảng
  const coCoc = all.some(i => +i.deposit_charge);   // cột Cọc chỉ chiếm chỗ ở kỳ thật sự có thu cọc
  // Cơ cấu tiền phiếu đã chuyển sang màn Doanh thu (BL-65).

  // #2: Tiền phòng theo phòng — tháng này so kỳ trước (dùng lại all + prevAll, không cần backend).
  const rfCur = {}, rfPrev = {};
  all.forEach(i => { if (i.room_id) { const b = rfCur[i.room_id] || (rfCur[i.room_id] = { name: i.room_name, amt: 0 }); b.amt += (+i.room_charge || 0); } });
  prevAll.forEach(i => { if (i.room_id) rfPrev[i.room_id] = (rfPrev[i.room_id] || 0) + (+i.room_charge || 0); });
  const rfRows = Object.entries(rfCur).map(([rid, v]) => ({ name: v.name, cur: v.amt, prev: rfPrev[rid] || 0 }))
    .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'vi', { numeric: true }));
  const moneyDelta = (cur, prev) => { const d = cur - prev; if (d === 0) return `<span class="muted">—</span>`; return `<span class="muted" style="font-weight:600">${d > 0 ? '▲' : '▼'} ${moneyN(Math.abs(d))}</span>`; };
  const roomFeePanel = rfRows.length && coKyTruoc ? `<div class="panel"><div class="hd"><h2>${IC.home} Tiền phòng theo phòng — so ${monthLabel(prevInvMonth)}</h2><span class="muted" style="font-size:12px">Đơn vị: đồng</span></div>
    <div class="table-wrap card-tbl"><table><thead><tr><th>Phòng</th><th class="num">Kỳ này</th><th>Chênh lệch</th></tr></thead><tbody>
      ${rfRows.map(r => `<tr><td data-label="Phòng"><strong>${esc(r.name || '—')}</strong></td><td class="num" data-label="Kỳ này">${moneyN(r.cur)}</td><td data-label="Chênh lệch">${moneyDelta(r.cur, r.prev)}</td></tr>`).join('')}
    </tbody></table></div></div>` : '';

  el('content').innerHTML = `
    <div class="cards">
      <div class="stat"><div class="l">${IC.calendar} Kỳ</div><div class="v sm"><input id="im" style="font-size:15px;font-weight:600;padding:6px 8px;width:100%" title="Chọn kỳ (tháng)"></div></div>
      <div class="stat"><div class="l">${IC.receipt} Số phiếu</div><div class="v sm">${list.length}</div></div>
      <div class="stat"><div class="l">Tổng tiền phiếu (dự báo)</div><div class="v sm">${money(total)}</div></div>
    </div>
    <div class="panel"><div class="hd"><h2>Phiếu báo tiền phòng ${monthLabel(invMonth)} (<span id="invCount">${list.length}</span>)</h2>
      <span class="muted" style="font-size:12px">Đơn vị: đồng</span>
      <div class="toolbar">
        <div class="search"><span class="i">${IC.search}</span><input id="invs" placeholder="Tìm tên HV / số phòng…" value="${esc(invSearch)}"></div>
        ${Auth.user && Auth.user.role === 'admin' && all.some(i => i.status !== 'paid') ? `<button class="btn sm" data-act="thuCaKyForm" title="Tiền đã thu đủ, chỉ cập nhật trên app">${IC.checkCircle} Đã thu cả kỳ</button>` : ''}
        ${all.length ? `<button class="btn sm" data-act="exportCSV">${IC.download} Xuất Excel (CSV)</button>` : ''}</div></div>
      ${/* invFilter đã có sẵn logic lọc nhưng CHƯA TỪNG có nút bấm — chỉ vào được bằng ?loc= trên URL. */''}
      <div class="pill-row" style="padding:12px 16px 0;margin:0">
        ${[['all', 'Tất cả', list.length],
    ['unpaid', `${IC.clock} Chưa thu`, list.filter(i => i.status !== 'paid').length],
    ['paid', `${IC.checkCircle} Đã thu`, list.filter(i => i.status === 'paid').length]]
    .map(([k, nhan, n]) => `<button class="btn sm ${invFilter === k ? 'pri' : ''}" data-act="invLoc" data-args='["${k}"]'
      aria-pressed="${invFilter === k}">${nhan} <span class="badge ${invFilter === k ? '' : 'gray'}" id="inv_pill_${k}">${n}</span></button>`).join('')}
      </div>
      ${soAn ? `<div class="pad muted" style="font-size:12.5px;padding-bottom:0">${IC.info}
        ${invHienThanhVienNP ? `Đang hiện <strong>${soAn}</strong> phiếu 0 đồng của thành viên phòng thuê nguyên phòng (tiền đã gộp vào phiếu người ký hợp đồng).`
          : `Đã ẩn <strong>${soAn}</strong> phiếu 0 đồng của thành viên phòng thuê nguyên phòng — tiền gộp vào phiếu người ký hợp đồng.`}
        <button class="btn sm ghost" data-act="toggleThanhVienNP">${invHienThanhVienNP ? 'Ẩn đi' : 'Hiện ra'}</button></div>` : ''}
      <div class="table-wrap card-tbl">
      ${all.length === 0 ? `<div class="empty">${trongChuaCo('phiếu báo nào cho kỳ này')}<br><br><button class="btn pri" data-act="generateForm">${IC.receipt} Lập phiếu báo</button></div>` :
      list.length ? `<table><thead><tr><th>Học viên</th><th>Phòng</th><th>Mã pháp nhân</th><th class="num">Ngày ở</th>${['room_charge', 'electric_charge', 'water_charge', 'service_charge', 'washing_charge', 'parking_charge', ...(coCoc ? ['deposit_charge'] : [])].map(k => `<th class="num" title="${tenKhoan(k)}">${tenKhoanNgan(k)}</th>`).join('')}<th class="num">Giảm</th><th class="num">Tổng</th><th></th></tr></thead><tbody>
        ${list.map(i => `<tr class="${laNguyenPhong(i) && +i.total ? 'inv-np' : ''}" data-id="${i.id}" data-thu="${i.status === 'paid' ? 'paid' : 'unpaid'}" data-s="${esc(((i.student_name || '') + ' ' + (i.student_code || '') + ' ' + (i.room_name || '') + ' ' + invLegalEntity(i)).toLowerCase())}">
          <td><div class="flex stu-name" data-act="studentDetail" data-args='[${i.student_id}]' role="button" tabindex="0" title="Xem chi tiết học viên">
            <div><strong>${esc(i.student_name)}</strong>${i.student_code ? `<div class="sub2">${esc(i.student_code)}</div>` : ''}</div>
            <span class="row-chev">${IC.chevronRight}</span></div></td>
          <td data-label="Phòng">${i.room_id
            ? `<div class="flex stu-name" data-act="roomDetail" data-args='[${i.room_id}]' role="button" tabindex="0" title="Xem chi tiết phòng"><div><strong>${esc(i.room_name || '—')}</strong>${laNguyenPhong(i) ? `<div class="sub2"><span class="badge amber">${IC.home} Nguyên phòng</span></div>` : ''}</div><span class="row-chev">${IC.chevronRight}</span></div>`
            : esc(i.room_name || '—')}</td>
          <td data-label="Mã pháp nhân">${invLegalEntity(i)}</td>
          <td class="num" data-label="Ngày ở">${i.days_stayed}</td>
          <td class="num" data-label="Tiền phòng">${moneyN(i.room_charge)}</td>
          <td class="num" data-label="Tiền điện">${moneyN(i.electric_charge)}<div class="muted" style="font-size:10px">${kwh(i.electric_kwh)} kWh</div></td>
          <td class="num" data-label="Tiền nước">${moneyN(i.water_charge)}</td>
          <td class="num" data-label="Phí dịch vụ">${moneyN(i.service_charge)}</td>
          <td class="num" data-label="Máy giặt">${i.washing_charge ? moneyN(i.washing_charge) : '—'}</td>
          <td class="num" data-label="Gửi xe">${i.parking_charge ? moneyN(i.parking_charge) : '—'}</td>
          ${coCoc ? `<td class="num" data-label="Tiền cọc">${+i.deposit_charge ? `<span class="badge blue" title="Tiền cọc thu ở kỳ nhận phòng">${moneyN(i.deposit_charge)}</span>` : '—'}</td>` : ''}
          <td class="num" data-label="Giảm">${(+i.leader_discount || 0) + (+i.room_discount || 0) + (+i.fee_discount || 0)
            ? `<span class="badge green" title="${[+i.room_discount ? 'Giảm tiền phòng ' + money(i.room_discount) : '', +i.fee_discount ? 'Giảm các khoản khác ' + money(i.fee_discount) : '', +i.leader_discount ? 'Giảm phòng trưởng ' + money(i.leader_discount) : ''].filter(Boolean).join(' · ')}">−${moneyN((+i.leader_discount || 0) + (+i.room_discount || 0) + (+i.fee_discount || 0))}</span>`
            : '—'}</td>
          <td class="num" data-label="Tổng"><strong>${moneyN(i.total)}</strong></td>
          <td class="num"><div class="rowbtns" style="justify-content:flex-end">
            ${nutThuTien(i)}
            <button class="btn sm pri" data-act="phieuBao" data-args='[${i.id}]'>${IC.fileText} Phiếu báo</button>
            ${i.status === 'paid' ? `<span class="muted" title="Phiếu đã thu thì chốt — mở khoá về Chưa thu mới sửa được">${IC.lock}</span>` : `
            <button class="btn sm ghost" title="Tính lại theo số ngày ở hiện tại" data-act="recalcInv" data-args='[${i.id}]'>${IC.refresh}</button>
            <button class="btn sm ghost" title="Sửa phiếu" data-act="invoiceForm" data-args='[${i.id}]'>${IC.pencil}</button>
            <button class="btn sm ghost" title="Xóa phiếu" data-act="delInvoice" data-args='[${i.id}]'>${IC.trash}</button>`}
          </div></td></tr>`).join('')}
        ${hangKhongKhop('phiếu báo', coCoc ? 14 : 13)}
      </tbody><tfoot><tr class="tot-row">
        <td><strong>TỔNG</strong></td>
        <td data-label="Phòng" class="muted" data-tot="count">${list.length} phiếu</td>
        <td></td>
        <td class="num"></td>
        <td class="num" data-label="Tiền phòng"><strong data-tot="room_charge">${moneyN(sumK(list, 'room_charge'))}</strong></td>
        <td class="num" data-label="Tiền điện"><strong data-tot="electric_charge">${moneyN(sumK(list, 'electric_charge'))}</strong></td>
        <td class="num" data-label="Tiền nước"><strong data-tot="water_charge">${moneyN(sumK(list, 'water_charge'))}</strong></td>
        <td class="num" data-label="Phí dịch vụ"><strong data-tot="service_charge">${moneyN(sumK(list, 'service_charge'))}</strong></td>
        <td class="num" data-label="Máy giặt"><strong data-tot="washing_charge">${moneyN(sumK(list, 'washing_charge'))}</strong></td>
        <td class="num" data-label="Gửi xe"><strong data-tot="parking_charge">${moneyN(sumK(list, 'parking_charge'))}</strong></td>
        ${coCoc ? `<td class="num" data-label="Tiền cọc"><strong data-tot="deposit_charge">${moneyN(sumK(list, 'deposit_charge'))}</strong></td>` : ''}
        <td class="num" data-label="Giảm"><strong data-tot="discount">${sumK(list, 'leader_discount') + sumK(list, 'room_discount') + sumK(list, 'fee_discount') ? '−' + moneyN(sumK(list, 'leader_discount') + sumK(list, 'room_discount') + sumK(list, 'fee_discount')) : '—'}</strong></td>
        <td class="num" data-label="Tổng"><strong data-tot="total">${moneyN(sumK(list, 'total'))}</strong></td>
        <td class="num"></td>
      </tr></tfoot></table>` : `<div class="empty">${trongKhongKhop('phiếu báo')} ${nutXoaLoc('data-act="toggleThanhVienNP"')}</div>`}
    </div></div>
    ${roomFeePanel}
    ${elecPanel}
    ${loiPhu.length ? `<p class="muted" style="font-size:12.5px">${IC.alert} Không tải được ${loiPhu.join(' và ')}.
      <button class="btn sm" data-act="viewInvoices" style="margin-left:6px">${IC.refresh} Thử lại</button></p>` : ''}`;
  const im = el('im'); if (im) { attachMonth(im, invMonth); im.onchange = () => { invMonth = im.dataset.ym; viewInvoices(); }; }
  const iv = el('invs'); if (iv) { iv.addEventListener('input', () => { invSearch = iv.value; syncFilterUrl(); }); attachRowSearch(iv, 'invCount'); }
  // Dòng TỔNG phải cộng theo ĐÚNG danh sách đang lọc (tìm kiếm + phễu cột), không phải cả kỳ.
  // Gắn danh sách gốc + hook tính lại vào bảng; applyRowFilters sẽ gọi lại mỗi lần lọc đổi.
  const invTbl = iv ? (iv.closest('.panel') || document).querySelector('.card-tbl table') : null;
  _invTbl = invTbl || null; // reset mỗi kỳ để exportCSV không đọc nhầm bảng cũ
  if (invTbl && invTbl._flt) {
    invTbl._invRows = list;
    invTbl._flt.rowPass = tr => invFilter === 'all' || tr.dataset.thu === invFilter;
    invTbl._flt.xoaLoc = () => invLoc('all');
    invTbl._flt.onRows = _invTotalsRecompute;
    if (fltCu) { invTbl._flt.cols = fltCu.cols; invTbl._flt.page = fltCu.page; }
    applyRowFilters(invTbl);
    if (cuonCu) window.scrollTo(0, cuonCu);
  }
  syncFilterUrl(); // BL-17: kỳ (thang, đã nắn theo tháng có dữ liệu) + tìm kiếm lên URL
}
// Tính lại dòng TỔNG cuối bảng phiếu báo theo các hàng ĐANG HIỆN (đã qua tìm kiếm + phễu cột).
// Dùng lại chính đối tượng hoá đơn (khớp theo data-id) để cộng đúng từng đồng, không parse chữ hiển thị.
function _invTotalsRecompute(passing, table, quaLoc) {
  const rows = table._invRows; if (!rows) return;
  const ids = new Set(passing.map(tr => +tr.dataset.id).filter(Boolean));
  const vis = rows.filter(i => ids.has(i.id));
  const S = k => vis.reduce((a, i) => a + (+i[k] || 0), 0);
  // Số trên 3 pill = đếm TRONG phạm vi tìm kiếm + phễu cột (quaLoc), không phải cả kỳ.
  if (quaLoc) {
    const ids0 = new Set(quaLoc.map(tr => +tr.dataset.id).filter(Boolean));
    const vis0 = rows.filter(i => ids0.has(i.id));
    const pill = (k, n) => { const o = el('inv_pill_' + k); if (o) o.textContent = n; };
    pill('all', vis0.length);
    pill('unpaid', vis0.filter(i => i.status !== 'paid').length);
    pill('paid', vis0.filter(i => i.status === 'paid').length);
  }
  table._visIds = ids;   // exportCSV dùng lại đúng tập hàng đang lọc
  const set = (k, txt) => { const n = table.querySelector(`[data-tot="${k}"]`); if (n) n.textContent = txt; };
  set('count', vis.length + ' phiếu');
  ['room_charge', 'electric_charge', 'water_charge', 'service_charge', 'washing_charge', 'parking_charge', 'deposit_charge', 'total'].forEach(k => set(k, moneyN(S(k))));
  const disc = S('leader_discount') + S('room_discount') + S('fee_discount');
  set('discount', disc ? '−' + moneyN(disc) : '—');
}
async function recalcInv(id) { const r = await guard(() => API.recalcInvoice(id)); toast(`Đã tính lại: ${r.days_stayed} ngày ở → ${money(r.total)}`); viewInvoices(); }
async function delInvoice(id) {
  const i = (_invAll || []).find(x => x.id === id) || {};   // BL-30: nêu tên/tổng để tránh xóa nhầm
  const who = [i.student_name, i.room_name].filter(Boolean).join(' · ');
  if (!(await xacNhan(`Xóa phiếu báo${who ? ' của ' + who : ''}${i.total != null ? ' (tổng ' + money(i.total) + ')' : ''}?`, { dongY: 'Xóa phiếu', nguyHiem: true }))) return;
  await guard(() => API.deleteInvoice(id)); toast('Đã xóa');
  await luuXongVeLai(veLaiNen);   // phiếu không nằm trong ST -> màn Tiền phòng tự nạp lại khi vẽ
}

// Đánh dấu ĐÃ THU mọi phiếu chưa thu của kỳ đang xem (tiền đã thu hết ngoài đời, app còn "chưa thu").
// Số phiếu lấy từ máy chủ: gọi không kèm confirm -> 400 kèm would_update, là con số sẽ đổi thật.
async function thuCaKyForm() {
  let n = (_invAll || []).filter(i => i.status !== 'paid').length;
  try { await API.markPaid(invMonth, false); } catch (e) { if (e && e.data && e.data.would_update != null) n = e.data.would_update; }
  openModal(`
    <div class="mh"><h3>${IC.checkCircle} Đã thu cả kỳ ${monthLabel(invMonth)}</h3><button class="x" aria-label="Đóng" data-act="closeModalNgay">×</button></div>
    <div class="mb">
      <p style="margin:0 0 10px">Chuyển <strong>${n} phiếu</strong> đang <em>Chưa thu</em> của kỳ ${monthLabel(invMonth)} sang <strong>Đã thu</strong>, ngày thu = hôm nay (${fmtDate(today())}). Phiếu đã thu rồi giữ nguyên.</p>
      <div class="hint">${IC.alert}<span><strong>Không hoàn tác hàng loạt được</strong> — muốn sửa lại phải mở khoá từng phiếu. Chỉ bấm khi tiền của <strong>tất cả ${n} phiếu</strong> đã thật sự nhận đủ.</span></div>
      <label class="check" style="margin-top:10px"><input type="checkbox" id="tck_ok"> Tôi xác nhận đã thu đủ tiền của cả ${n} phiếu</label>
    </div>
    <div class="mf"><button class="btn" data-act="closeModalNgay">Hủy</button><button class="btn pri" data-act="doThuCaKy">${IC.checkCircle} Đánh dấu đã thu (${n})</button></div>`);
}
async function doThuCaKy() {
  const ok = el('tck_ok');
  if (!ok || !ok.checked) { toast('Đánh dấu ô xác nhận trước khi tiếp tục', 'err'); return; }
  const r = await guard(() => API.markPaid(invMonth, true));
  closeModalNgay(); toast(`Đã đánh dấu đã thu ${r.updated} phiếu kỳ ${monthLabel(invMonth)}`); viewInvoices();
}

/* Lập phiếu báo tự tính cho 1 học viên (VD học viên mới vào giữa tháng) */
function oneInvoiceForm() {
  openModal(`
    <div class="mh"><h3>${IC.plus} Lập phiếu báo cho 1 học viên</h3><button class="x" aria-label="Đóng" data-act="modalBack">×</button></div>
    <div class="mb">
      <div class="hint">${IC.info} Dùng khi có học viên mới vào giữa tháng. Hệ thống <strong>tự tính</strong> theo phòng, số ngày ở và chỉ số điện đã lưu — không ảnh hưởng phiếu báo của người khác (phiếu đã thu được giữ nguyên).</div>
      <div class="field"><label>Học viên ${SAO}</label>
        <div class="search"><span class="i">${IC.search}</span><input id="oi_q" placeholder="Tìm tên, mã HV hoặc số phòng…" autocomplete="off" data-input="locHVHoaDon"></div>
        <select id="oi_stu" size="7" style="margin-top:8px"></select>
        <div class="muted" id="oi_dem" style="font-size:12px;margin-top:6px"></div>
      </div>
      <div class="field"><label>Kỳ (tháng)</label><input id="oi_month"></div>
    </div>
    <div class="mf"><button class="btn" data-act="modalBack">Hủy</button><button class="btn pri" data-act="saveOneInvoice">Tạo &amp; xem phiếu báo</button></div>`);
  attachMonth(el('oi_month'), invMonth);
  locHVHoaDon();
}
// Ô chọn học viên gần 200 dòng: lọc theo tên/mã/số phòng, giữ nguyên người đang chọn nếu còn khớp.
function locHVHoaDon() {
  const o = el('oi_stu'); if (!o) return;
  const q = ((el('oi_q') || {}).value || '').trim().toLowerCase();
  const dangChon = o.value;
  const ds = ST.students.slice().sort((a, b) => (a.name || '').localeCompare(b.name || '', 'vi'))
    .filter(s => !q || `${s.name} ${s.code || ''} ${s.room_name || ''}`.toLowerCase().includes(q));
  o.innerHTML = ds.map(s => `<option value="${s.id}"${String(s.id) === dangChon ? ' selected' : ''}>${esc(s.name)}${s.code ? ' (' + esc(s.code) + ')' : ''}${s.room_name ? ' · ' + esc(s.room_name) : ''}</option>`).join('');
  if (!o.value && ds.length) o.selectedIndex = 0;
  el('oi_dem').textContent = ds.length
    ? `${ds.length}/${ST.students.length} học viên${q ? ' khớp' : ''}`
    : 'Không có học viên nào khớp';
}
async function saveOneInvoice() {
  const student_id = +el('oi_stu').value, month = el('oi_month').dataset.ym;
  if (!student_id) return loiTaiO('oi_stu', 'Chọn học viên');
  if (!month) return loiTaiO('oi_month', 'Chọn kỳ');
  const r = await guard(() => API.generateOneInvoice({ student_id, month }));
  closeModal(); invMonth = month; invFilter = 'all';
  toast(r.created ? 'Đã lập phiếu báo cho học viên' : 'Đã cập nhật phiếu báo');
  viewInvoices();
  if (r.invoice) { r.invoice.room_name = (roomById(r.invoice.room_id) || {}).name || ''; setTimeout(() => phieuBao(r.invoice), 150); }
}
async function generateForm() {
  // Qua openModal chứ KHÔNG tự bật .show: openModal mới là chỗ đẩy mục lịch sử (để Back của hệ điều
  // hành / vuốt mép trái đóng được modal), khoá cuộn trang nền, và chụp ảnh form cho lá chắn "dữ liệu
  // chưa lưu". Tự bật tay là mất cả ba — đây là 1 trong 2 modal duy nhất còn đi cửa sau.
  openModal(`<div class="mb"><div class="spinner"></div></div>`, 'x');
  await renderGenerateForm(invMonth);
}
async function renderGenerateForm(month) {
  // modalThay: vẽ lại CHÍNH lớp này (đổi kỳ vẽ lại nhiều lần). Ghi thẳng innerHTML thì ngăn xếp
  // modal vẫn giữ HTML cũ -> vuốt quay lại trả về đúng cái spinner của lần vẽ đầu.
  modalThay(`<div class="mb"><div class="spinner"></div></div>`);   // BL-34: spinner khi đổi kỳ
  // Điện thu LÙI MỘT KỲ: phiếu kỳ M mang tiền điện kỳ M-1 (tiền phòng thu trước, điện phải đợi
  // số công-tơ cuối tháng). Bảng chỉ số dưới đây vì thế là của KỲ M-1.
  const kyDien = prevKy(month);
  const [rooms, lichSu] = await Promise.all([
    guard(() => API.electric(kyDien)),
    API.electricHistory(kyDien, 6).catch(() => null),   // chỉ để so kỳ trước — hỏng thì bảng vẫn chạy
  ]);
  modalThay(`
    <div class="mh"><h3>${IC.receipt} Lập phiếu báo tháng</h3><button class="x" aria-label="Đóng" data-act="modalBack">×</button></div>
    <div class="mb">
      <div class="field"><label>Kỳ (tháng)</label><input id="g_month"></div>
      <div class="hint">${IC.bulb} Phiếu kỳ <strong>${month}</strong> = tiền phòng/nước/dịch vụ kỳ ${month} (thu trước) + <strong>tiền điện kỳ ${kyDien}</strong>. Nhập <strong>số cuối công-tơ đọc cuối kỳ ${kyDien}</strong>; số đầu tự nối. Tiền điện = (cuối − đầu) × ${money(ST.settings.electric_unit)}, chia theo ngày ở từng chặng.</div>
      ${electricTable(rooms, lichSu)}
      <p class="muted" style="font-size:12px;margin-top:10px">Phiếu báo <strong>chưa thu</strong> sẽ được <strong>tính lại</strong> theo điện & ngày mới; phiếu <strong>đã thu</strong> được giữ nguyên. Phòng có người rời kỳ ${kyDien} mà thiếu chỉ số ngày rời sẽ bị <strong>bỏ qua</strong> — nhập bổ sung ở màn <em>Chỉ số điện</em> rồi chạy lại.</p>
    </div>
    <div class="mf"><button class="btn" data-act="modalBack">Hủy</button><button class="btn pri" data-act="runGenerate">Xem trước</button></div>`);
  // attachMonth phát Event('change') KHÔNG nổi bọt -> data-change (uỷ quyền ở document) không bắt được;
  // phải gắn onchange thẳng vào ô.
  attachMonth(el('g_month'), month);
  el('g_month').onchange = () => renderGenerateForm(el('g_month').dataset.ym);
}
let _kwhTruoc = {};   // room_id -> kWh kỳ trước, để tính chênh lệch ngay khi đang gõ
// Tăng -> đỏ, giảm -> xanh (ngược quy ước chứng khoán: ở đây tăng là tốn thêm tiền).
function deltaKwh(nay, truoc, dinhDang, kemPhanTram) {
  if (truoc == null) return `<span class="delta none">chưa có kỳ trước</span>`;
  const d = Math.round((nay - truoc) * 10) / 10;
  if (!d) return `<span class="delta same">không đổi</span>`;
  const tang = d > 0;
  // % chỉ in ở cột kWh: tiền = kWh × đơn giá nên hai cột luôn bằng nhau.
  const pct = kemPhanTram && truoc > 0 ? Math.round(Math.abs(d) / truoc * 1000) / 10 : null;
  const p = pct == null ? '' : ` · ${tang ? '+' : '−'}${String(pct).replace('.', ',')}%`;
  return `<span class="delta ${tang ? 'up' : 'down'}">${tang ? '▲' : '▼'} ${dinhDang(Math.abs(d))}${p}</span>`;
}
// Sparkline: đường + vùng tô, chấm đậm ở kỳ mới nhất.
function sparkline(series) {
  const v = (series || []).map(s => +s.kwh || 0);
  if (v.length < 2) return '<span class="muted" style="font-size:11px">—</span>';
  const W = 78, H = 26, P = 3;
  const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
  const X = i => (i / (v.length - 1)) * (W - P * 2) + P;
  const Y = n => H - P - ((n - lo) / span) * (H - P * 2);
  const pts = v.map((n, i) => `${X(i).toFixed(1)},${Y(n).toFixed(1)}`).join(' ');
  const tip = series.map(s => `${s.month.slice(5)}/${s.month.slice(2, 4)}: ${s.kwh} kWh`).join('\n');
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Tiêu thụ ${v.length} kỳ gần nhất">
    <title>${esc(tip)}</title>
    <polygon class="spark-fill" points="${P},${H - P} ${pts} ${(W - P).toFixed(1)},${H - P}"/>
    <polyline class="spark-line" points="${pts}"/>
    <circle class="spark-dot" cx="${X(v.length - 1).toFixed(1)}" cy="${Y(v[v.length - 1]).toFixed(1)}" r="2.5"/></svg>`;
}
// Bảng nhập chỉ số điện (số đầu + số cuối đều sửa được)
function electricTable(rooms, lichSu) {
  if (!rooms.length) return `<div class="empty">${trongChuaCo('phòng nào để nhập chỉ số điện cho kỳ này')}</div>`;
  const don = +ST.settings.electric_unit || 0;
  // series kết thúc ở kỳ đang xem -> phần tử áp chót là kỳ trước.
  const ls = new Map(((lichSu && lichSu.rooms) || []).map(x => [x.room_id, x.series || []]));
  _kwhTruoc = {};
  ls.forEach((s, rid) => { if (s.length >= 2) _kwhTruoc[rid] = +s[s.length - 2].kwh || 0; });
  return `<div class="table-wrap" style="max-height:min(560px,62vh);overflow:auto"><table><thead><tr><th>Phòng</th><th class="num">Số đầu</th><th class="num">Số cuối</th><th class="num">Tiêu thụ</th><th class="num">Tiền điện (đ)</th><th class="num">6 kỳ gần nhất</th></tr></thead><tbody>
    ${rooms.map(r => { const st = +r.reading_start || 0, en = +r.reading_end || 0; const bad = en > 0 && en < st; const kwh = Math.max(0, en - st); const tr = _kwhTruoc[r.room_id]; return `<tr>
      <td><div class="flex stu-name" data-act="roomDetail" data-args='[${r.room_id}]' role="button" tabindex="0" title="Xem chi tiết phòng — ai đang ở">
        <div><strong>${esc(r.room_name)}</strong>
          <div class="sub2">${r.gender === 'female' ? 'Nữ' : 'Nam'} · ${r.occupancy ? r.occupancy + ' người ở' : 'trống'}</div></div>
        <span class="row-chev">${IC.chevronRight}</span></div></td>
      <td class="num"><input type="number" min="0" step="0.1" data-estart="${r.room_id}" value="${st || ''}" placeholder="0" style="width:78px;text-align:right" data-input="ecalc" data-args='[${r.room_id}]'></td>
      <td class="num"><input type="number" min="0" step="0.1" data-room="${r.room_id}" value="${en || ''}" placeholder="0" style="width:78px;text-align:right${bad ? ';border-color:var(--red);background:var(--red-bg)' : ''}" data-input="ecalc" data-args='[${r.room_id}]'></td>
      <td class="num" id="ek_${r.room_id}">${bad ? '<span class="err-inline" title="Số cuối nhỏ hơn số đầu — sửa lại">Số cuối &lt; số đầu</span>'
        : `${kwh}${en ? deltaKwh(kwh, tr == null ? null : tr, n => n + ' kWh', true) : ''}`}</td>
      <td class="num" id="em_${r.room_id}">${bad ? '—'
        : `${moneyN(kwh * don)}${en && tr != null ? deltaKwh(kwh * don, tr * don, moneyN) : ''}`}</td>
      <td class="num">${sparkline(ls.get(r.room_id))}</td></tr>`; }).join('')}
  </tbody><tfoot><tr class="tot-row">
    <td><strong>TỔNG</strong></td>
    <td class="num"></td>
    <td class="num"></td>
    <td class="num" id="etong_kwh"><strong>${eTongKwh(rooms)} kWh</strong></td>
    <td class="num" id="etong_tien"><strong>${moneyN(eTongKwh(rooms) * don)}</strong></td>
    <td class="num"></td>
  </tr></tfoot></table></div>`;
}
// Tổng tiêu thụ cả khu: phòng nhập sai (số cuối < số đầu) tính 0, không kéo tổng xuống âm.
function eTongKwh(rooms) {
  return rooms.reduce((s, r) => s + Math.max(0, (+r.reading_end || 0) - (+r.reading_start || 0)), 0);
}
function ecalc(rid) {
  const enInp = document.querySelector(`[data-room="${rid}"]`);
  const st = +document.querySelector(`[data-estart="${rid}"]`).value || 0;
  const en = +enInp.value || 0;
  const bad = en > 0 && en < st;   // BL-34: số cuối < số đầu -> báo lỗi thay vì nắn ngầm về 0
  enInp.style.borderColor = bad ? 'var(--red)' : '';
  enInp.style.background = bad ? 'var(--red-bg)' : '';
  const ek = el('ek_' + rid), em = el('em_' + rid);
  if (bad) { ek.innerHTML = '<span class="err-inline" title="Số cuối nhỏ hơn số đầu — sửa lại">Số cuối &lt; số đầu</span>'; em.textContent = '—'; ecalcTong(); return; }
  const kwh = Math.max(0, en - st), don = +ST.settings.electric_unit || 0;
  const tr = _kwhTruoc[rid];
  ek.innerHTML = `${kwh}${en ? deltaKwh(kwh, tr == null ? null : tr, n => n + ' kWh', true) : ''}`;
  em.innerHTML = `${moneyN(kwh * don)}${en && tr != null ? deltaKwh(kwh * don, tr * don, moneyN) : ''}`;
  ecalcTong();
}
// Cộng lại dòng tổng ngay khi gõ, lấy đúng bảng đang mở.
function ecalcTong() {
  const oKwh = el('etong_kwh'); if (!oKwh) return;
  const bang = oKwh.closest('table'); if (!bang) return;
  const don = +ST.settings.electric_unit || 0;
  let tong = 0;
  bang.querySelectorAll('input[data-room]').forEach(inp => {
    const st = +(bang.querySelector(`[data-estart="${inp.dataset.room}"]`)?.value) || 0;
    tong += Math.max(0, (+inp.value || 0) - st);
  });
  oKwh.innerHTML = `<strong>${tong} kWh</strong>`;
  const oTien = el('etong_tien');
  if (oTien) oTien.innerHTML = `<strong>${moneyN(tong * don)}</strong>`;
}
function readElectricInputs() {
  // Ô trống gửi lên rỗng, KHÔNG phải 0 — server hiểu là chưa đọc và xoá bản ghi.
  return [...document.querySelectorAll('#modal input[data-room]')].map(inp => ({
    room_id: +inp.dataset.room,
    reading_end: inp.value.trim() === '' ? '' : (+inp.value || 0),
    reading_start: +(document.querySelector(`[data-estart="${inp.dataset.room}"]`)?.value) || 0,
  }));
}
// BL-34: phòng có "số cuối < số đầu" (chỉ số điện sai) -> chặn lưu/lập hóa đơn tới khi sửa
function badElectricRooms() {
  return [...document.querySelectorAll('#modal input[data-room]')].filter(inp => {
    const en = +inp.value || 0;
    const st = +(document.querySelector(`[data-estart="${inp.dataset.room}"]`)?.value) || 0;
    return en > 0 && en < st;
  });
}
/* Màn hình nhập chỉ số điện độc lập (lưu, không lập phiếu báo) */
let elecMonth = curMonth();
// thangMo: mở thẳng vào một kỳ (nút trong cảnh báo lập hoá đơn). Bấm từ topActions thì tham số
// đầu là event (data-act không truyền args) -> chỉ nhận chuỗi YYYY-MM.
async function electricForm(thangMo) {
  openModal(`<div class="mb"><div class="spinner"></div></div>`, 'x');   // xem ghi chú ở generateForm
  const m = typeof thangMo === 'string' && /^\d{4}-\d{2}$/.test(thangMo) ? thangMo : elecMonth;
  await renderElectricForm(m);
}
async function moChotGiuaKy(month) {
  closeModalNgay();
  await electricForm(month);
  const o = el('chot_giua_ky');
  if (o) o.scrollIntoView({ block: 'start', behavior: 'smooth' });
}
async function renderElectricForm(month) {
  elecMonth = month;
  modalThay(`<div class="mb"><div class="spinner"></div></div>`);   // BL-34: spinner khi đổi kỳ
  const rooms = await guard(() => API.electric(month));
  const lichSu = await API.electricHistory(month, 6).catch(() => null);
  // Không nuốt lỗi: nuốt thì bảng hiện "không có lượt rời nào" trong khi chưa đọc được gì.
  let reads = null;
  try { reads = await API.electricReads(month); } catch (e) { reads = { loi: (e && e.message) || 'không đọc được' }; }
  modalThay(`
    <div class="mh"><h3>${IC.zap} Chỉ số điện theo tháng</h3><button class="x" aria-label="Đóng" data-act="modalBack">×</button></div>
    <div class="mb">
      <div class="field"><label>Kỳ (tháng)</label><input id="e_month"></div>
      <div class="hint">Nhập số cuối đọc vào cuối kỳ. Số đầu chỉ cần nhập lần đầu, tháng sau tự nối tiếp. Tiền điện kỳ này lên <strong>phiếu kỳ sau</strong> (tiền phòng thu trước, điện thu sau khi có số).</div>
      ${electricTable(rooms, lichSu)}
      <div id="chot_giua_ky">${chotGiuaKyHTML(month, reads, rooms)}</div>
    </div>
    <div class="mf"><button class="btn" data-act="modalBack">Đóng</button><button class="btn pri" data-act="saveElectric">Lưu chỉ số điện</button></div>`);
  attachMonth(el('e_month'), month);
  el('e_month').onchange = () => renderElectricForm(el('e_month').dataset.ym);
}
// Chốt giữa kỳ: chỉ số công-tơ hôm HV rời/chuyển phòng, nhập bù được cho lượt đã check-out.
// Mốc TRƯỚC của một lần chốt = lần chốt liền trước trong kỳ, không có thì lấy chỉ số đầu kỳ.
// kWh của chặng = chỉ số lần này trừ mốc trước; tiền = kWh × đơn giá.
let _cgkPhong = {};
function cgkDungMocTruoc(reads, rooms) {
  _cgkPhong = {};
  (rooms || []).forEach(r => {
    _cgkPhong[r.room_id] = { dau: +r.reading_start || 0, cuoi: +r.reading_end || 0, moc: [] };
  });
  ((reads && reads.reads) || []).forEach(r => {
    const p = _cgkPhong[r.room_id]; if (!p) return;
    p.moc.push({ ngay: String(r.read_date).slice(0, 10), so: +r.reading });
  });
  Object.values(_cgkPhong).forEach(p => p.moc.sort((a, b) => a.ngay.localeCompare(b.ngay)));
}
function cgkMocTruoc(roomID, ngay) {
  const p = _cgkPhong[roomID]; if (!p) return null;
  let truoc = p.dau;
  for (const m of p.moc) { if (m.ngay < ngay) truoc = m.so; }
  return truoc;
}
// Trả nội dung 3 ô: chỉ số cuối kỳ · kWh của chặng · tiền của chặng.
function cgkDoiChieu(roomID, ngay, so) {
  const p = _cgkPhong[roomID];
  const truoc = cgkMocTruoc(roomID, ngay);
  const cuoi = p && p.cuoi ? p.cuoi : null;
  const donGia = +ST.settings.electric_unit || 0;
  const oCuoi = cuoi ? so2(cuoi) : '<span class="muted">chưa chốt</span>';
  if (so == null || !isFinite(so) || truoc == null) {
    return { cuoi: oCuoi, kwh: '<span class="muted">—</span>', tien: '<span class="muted">—</span>' };
  }
  const kwh = so - truoc;
  const loi = kwh < 0 ? 'Nhỏ hơn mốc đầu chặng — công-tơ không quay lùi'
    : (cuoi && so > cuoi) ? 'Lớn hơn chỉ số cuối kỳ' : '';
  const boc = s => loi ? `<span style="color:var(--red-ink);font-weight:700" title="${esc(loi)}">${s} ${IC.alert}</span>` : s;
  return { cuoi: oCuoi, kwh: boc(so2(kwh)), tien: boc(moneyN(Math.round(kwh * donGia))) };
}
const so2 = v => (Math.round((+v || 0) * 100) / 100).toLocaleString('vi-VN');
const cgkKhoa = k => k.replace(/[^a-zA-Z0-9]/g, '_');
// Gõ chỉ số xong hiện ngay kWh và tiền của chặng, khỏi phải lưu rồi mới biết đúng sai.
function onCgkNhap() {
  const k = cgkKhoa(this.dataset.mrkey);
  const v = this.value.trim();
  const r = cgkDoiChieu(+this.dataset.cgkroom, this.dataset.ngay, v === '' ? null : +v);
  for (const [ten, noiDung] of [['cuoi', r.cuoi], ['kwh', r.kwh], ['tien', r.tien]]) {
    const o = el('cgk_' + ten + '_' + k); if (o) o.innerHTML = noiDung;
  }
}
function chotGiuaKyHTML(month, reads, rooms) {
  if (rooms) cgkDungMocTruoc(reads, rooms);
  if (reads && reads.loi) {
    return `<h4 style="margin:18px 0 6px">Chốt giữa kỳ — chỉ số hôm học viên rời phòng</h4>
      <div class="bang-tin" title="${esc(reads.loi)}">${IC.alert} <span><strong>Không đọc được danh sách chốt giữa kỳ.</strong>
      Chưa biết kỳ này có ai rời phòng hay không.
      <button class="btn sm" style="margin-left:6px" data-act="renderElectricForm" data-args='["${month}"]'>${IC.refresh} Thử lại</button></span></div>`;
  }
  const thieu = (reads && reads.missing) || [], daCo = (reads && reads.reads) || [];
  // id khoá theo chỉ số dòng, không theo phòng+ngày (hai HV có thể rời cùng phòng cùng ngày).
  // data-mrkey là khoá BỀN qua lần vẽ lại (chỉ số dòng thì đổi khi danh sách rút ngắn).
  const dongThieu = thieu.map((m, i) => {
    const ngay = String(m.ngay_can_nhap || m.to_date).slice(0, 10);
    const khoa = `${m.room_id}|${ngay}|${m.student_id || 0}`;
    return `
    <tr>
      <td><div class="flex stu-name" data-act="roomDetail" data-args='[${m.room_id}]' role="button" tabindex="0" title="Xem chi tiết phòng — ai đang ở"><div><strong>${esc(m.room_name)}</strong></div><span class="row-chev" aria-hidden="true">${IC.chevronRight}</span></div></td>
      <td>${fmtDate(m.to_date)}${m.la_chuyen_phong ? ' <span class="muted">(chuyển phòng — đọc ngày ' + fmtDate(ngay) + ')</span>' : ''}</td>
      <td>${m.student_id ? `<span class="stu-name" data-act="studentDetail" data-args='[${m.student_id}]' role="button" tabindex="0" title="Xem chi tiết học viên"><strong>${esc(m.student_name || '—')}</strong></span>` : esc(m.student_name || '—')}</td>
      <td>${legalEntityCell(m.student_gender)}</td>
      <td class="num"><input type="number" min="0" step="0.1" id="mr_${i}" data-mrkey="${khoa}" data-mrten="${esc((m.room_name || '') + ' · ' + fmtDate(ngay))}"
        data-input="onCgkNhap" data-cgkroom="${m.room_id}" data-ngay="${ngay}"
        placeholder="Số trên đồng hồ" style="width:110px;text-align:right"></td>
      <td class="num" id="cgk_cuoi_${cgkKhoa(khoa)}">${cgkDoiChieu(m.room_id, ngay, null).cuoi}</td>
      <td class="num" id="cgk_kwh_${cgkKhoa(khoa)}"><span class="muted">—</span></td>
      <td class="num" id="cgk_tien_${cgkKhoa(khoa)}"><span class="muted">—</span></td>
      <td><button class="btn sm pri" data-act="luuChotGiuaKy" data-args='[${i},${m.room_id},"${ngay}",${m.student_id || 0}]'>Lưu</button></td>
    </tr>`;
  }).join('');
  const dongDaCo = daCo.map(r => `
    <tr>
      <td><div class="flex stu-name" data-act="roomDetail" data-args='[${r.room_id}]' role="button" tabindex="0" title="Xem chi tiết phòng — ai đang ở"><div><strong>${esc(r.room_name)}</strong></div><span class="row-chev" aria-hidden="true">${IC.chevronRight}</span></div></td>
      <td>${fmtDate(r.read_date)}</td>
      <td>${r.student_id ? `<span class="stu-name" data-act="studentDetail" data-args='[${r.student_id}]' role="button" tabindex="0" title="Xem chi tiết học viên"><strong>${esc(r.student_name || '—')}</strong></span>` : esc(r.student_name || '—')}</td>
      <td>${legalEntityCell(r.student_gender)}</td>
      <td class="num">${esc(String(r.reading))}</td>
      ${(dc => `<td class="num">${dc.cuoi}</td><td class="num">${dc.kwh}</td><td class="num">${dc.tien}</td>`)(
    cgkDoiChieu(r.room_id, String(r.read_date).slice(0, 10), +r.reading))}
      <td><button class="btn sm ghost" data-act="xoaChotGiuaKy" data-args='[${r.id}]' data-mota="${esc(`phòng ${r.room_name || ''} ngày ${fmtDate(r.read_date)}${r.student_name ? ' — ' + r.student_name : ''}`)}" title="Gỡ lần chốt ghi nhầm">${IC.trash}</button></td>
    </tr>`).join('');
  return `
    <h4 style="margin:18px 0 6px">Chốt giữa kỳ — chỉ số hôm học viên rời phòng</h4>
    ${thieu.length ? `<div class="bang-tin">${IC.alert} <strong>${thieu.length} lượt rời phòng chưa có chỉ số.</strong> Không nhập thì phần điện của người rời đổ sang người ở lại, và phòng bị bỏ qua khi lập phiếu báo kỳ sau.</div>` : ''}
    <div class="table-wrap" id="chot_cuon" style="max-height:300px;overflow:auto"><table>
      <thead><tr><th>Phòng</th><th>Ngày</th><th>Học viên rời</th><th>Mã pháp nhân</th>
        <th class="num">Chỉ số chốt</th><th class="num">Chỉ số cuối kỳ</th>
        <th class="num" title="Số điện của chặng từ mốc trước tới lần chốt này — của cả phòng, chưa chia theo người">kWh chặng</th>
        <th class="num" title="kWh chặng × đơn giá — của cả phòng, chưa chia theo người">Tiền chặng (đ)</th><th></th></tr></thead>
      <tbody>${dongThieu}${dongDaCo || ''}${!thieu.length && !daCo.length ? '<tr><td colspan="9" class="muted">Kỳ này không có lượt rời/chuyển phòng nào.</td></tr>' : ''}</tbody>
    </table></div>
    ${thieu.length > 1 ? `<div style="margin-top:8px;text-align:right"><button class="btn pri" data-act="luuTatCaChotGiuaKy">${IC.check} Lưu tất cả ô đã nhập</button></div>` : ''}`;
}
// Vẽ lại RIÊNG khối chốt giữa kỳ, giữ nguyên bảng chỉ số cuối kỳ phía trên và những ô đang gõ dở.
async function veLaiChotGiuaKy(month) {
  const box = el('chot_giua_ky');
  if (!box) return;
  const giu = giuChotGiuaKy();
  const cuon = (el('chot_cuon') || {}).scrollTop || 0;
  let reads = null;
  try { reads = await API.electricReads(month); } catch (e) { reads = { loi: (e && e.message) || 'không đọc được' }; }
  // Lấy lại chỉ số đầu/cuối kỳ: vừa lưu một mốc là mốc đầu chặng của dòng sau đã khác.
  let rooms = null;
  try { rooms = await API.electric(month); } catch {}
  box.innerHTML = chotGiuaKyHTML(month, reads, rooms);
  doLaiChotGiuaKy(giu);
  if (el('chot_cuon')) el('chot_cuon').scrollTop = cuon;
}
function giuChotGiuaKy() {
  const m = {};
  document.querySelectorAll('#modal input[data-mrkey]').forEach(i => { if (i.value.trim() !== '') m[i.dataset.mrkey] = i.value; });
  return m;
}
function doLaiChotGiuaKy(m) {
  Object.entries(m || {}).forEach(([k, v]) => {
    const inp = document.querySelector(`#modal input[data-mrkey="${k}"]`);
    if (!inp) return;
    inp.value = v;
    onCgkNhap.call(inp);   // đổ lại ô đang gõ thì kWh/tiền phải hiện theo, không để trống lệch
  });
}
// Lưu MỌI ô đã nhập trong một lượt. Chốt cùng phòng phải đi theo thứ tự ngày tăng dần vì
// meter.CheckRead so với lần chốt liền trước/liền sau.
async function luuTatCaChotGiuaKy() {
  const o = [...document.querySelectorAll('#modal input[data-mrkey]')].filter(i => i.value.trim() !== '');
  if (!o.length) return toast('Chưa nhập ô chỉ số nào', 'err');
  const xau = o.filter(i => isNaN(+i.value) || +i.value < 0);
  if (xau.length) return toast(`${xau.length} ô không phải số không âm — sửa lại rồi lưu`, 'err');
  o.sort((a, b) => a.dataset.mrkey.split('|')[1].localeCompare(b.dataset.mrkey.split('|')[1]));
  let ok = 0, hoaDon = 0; const loi = [];
  for (const i of o) {
    const [roomId, date, studentId] = i.dataset.mrkey.split('|');
    try {
      const r = await API.saveMeterRead({ room_id: +roomId, date, reading: +i.value, student_id: +studentId || undefined });
      ok++; hoaDon += r.recalculated || 0;
      i.value = '';                       // đã lưu -> đừng khôi phục lại vào bảng vừa vẽ
    } catch (e) { loi.push(`${i.dataset.mrten}: ${(e && e.message) || 'lỗi'}`); }
  }
  await veLaiChotGiuaKy(el('e_month').dataset.ym || elecMonth);
  if (loi.length) await thongBao(`Lưu được ${ok}/${o.length} ô.\n\nKhông lưu được:\n• ${loi.join('\n• ')}`);
  toast(loi.length ? `Lưu ${ok}/${o.length} ô — ${loi.length} ô lỗi` : `Đã chốt ${ok} chỉ số · tính lại ${hoaDon} phiếu báo`, loi.length ? 'err' : 'ok');
}
// Giữ chỉ số đang gõ dở qua lần vẽ lại modal.
function giuChiSoDangGo() {
  const m = {};
  document.querySelectorAll('#modal input[data-room]').forEach(i => { m['end_' + i.dataset.room] = i.value; });
  document.querySelectorAll('#modal input[data-estart]').forEach(i => { m['start_' + i.dataset.estart] = i.value; });
  return m;
}
function doLaiChiSoDangGo(m) {
  Object.entries(m || {}).forEach(([k, v]) => {
    if (v === '' || v == null) return;
    const [loai, rid] = k.split('_');
    const sel = loai === 'end' ? `#modal input[data-room="${rid}"]` : `#modal input[data-estart="${rid}"]`;
    const inp = document.querySelector(sel);
    if (inp) { inp.value = v; ecalc(+rid); }
  });
}
async function luuChotGiuaKy(idx, roomId, date, studentId) {
  const inp = el(`mr_${idx}`);
  const v = inp ? inp.value.trim() : '';
  if (v === '' || isNaN(+v) || +v < 0) return loiTaiO(inp, 'Nhập chỉ số công-tơ (số không âm)');
  const r = await guard(() => API.saveMeterRead({ room_id: roomId, date, reading: +v, student_id: studentId || undefined }));
  if (inp) inp.value = '';
  toast(`Đã chốt chỉ số · tính lại ${r.recalculated} phiếu báo`);
  await veLaiChotGiuaKy(el('e_month').dataset.ym || elecMonth);
}
async function xoaChotGiuaKy(id) {
  const moTa = (this && this.dataset && this.dataset.mota) || 'này';
  if (!(await xacNhan(`Gỡ lần chốt ${moTa}? Phiếu báo liên quan sẽ được tính lại.`, { dongY: 'Gỡ lần chốt', nguyHiem: true }))) return;
  await guard(() => API.deleteMeterRead(id));
  toast('Đã gỡ lần chốt');
  await veLaiChotGiuaKy(el('e_month').dataset.ym || elecMonth);
}
async function saveElectric() {
  if (badElectricRooms().length) return toast('Có phòng "số cuối < số đầu" — sửa lại chỉ số điện trước khi lưu', 'err');
  // Ô chốt giữa kỳ có nút Lưu riêng, không thuộc bảng này -> cảnh báo trước khi bỏ.
  const goDo = [...document.querySelectorAll('#modal input[id^="mr_"]')].filter(i => i.value.trim() !== '');
  if (goDo.length && !(await xacNhan(
    `Còn ${goDo.length} ô chốt giữa kỳ đang gõ dở chưa lưu.\n\n`
    + `Mỗi dòng chốt giữa kỳ có nút "Lưu" riêng — nút này chỉ lưu bảng chỉ số cuối kỳ phía trên.\n\n`
    + `Vẫn đóng và bỏ những ô đó?`, { dongY: 'Bỏ và đóng', huy: 'Ở lại', nguyHiem: true }))) return;
  const readings = readElectricInputs();
  await guard(() => API.saveElectric({ month: el('e_month').dataset.ym, readings }));
  closeModal(); toast('Đã lưu chỉ số cuối kỳ');
}
const GEN_NHAN = {
  days_stayed: 'Số ngày ở', electric_kwh: 'Số kWh',
  ...Object.fromEntries(Object.keys(KHOAN_TIEN).map(k => [k, tenKhoan(k)])),
  leader_discount: 'Giảm phòng trưởng', room_discount: 'Giảm tiền phòng', fee_discount: 'Giảm khoản khác',
  total: 'TỔNG',
};
// Số ngày và kWh không phải tiền — in bằng money() thì "31" thành "31" nhưng 41,24 kWh thành "41".
const genSo = (k, v) => k === 'days_stayed' ? String(+v || 0) : k === 'electric_kwh' ? kwh(v) : money(v);
let _genKq = null;   // kết quả lần chạy gần nhất, để modal chi tiết tra lại

// Một dòng tổng kết trong modal. Bấm được khi có danh sách chi tiết kèm theo.
function genDong(ico, nhan, so, mau, act) {
  if (!so) return '';
  return `<div class="gen-dong${act ? ' co-the-bam' : ''}"${act || ''}>
    <span class="gen-ic ${mau}">${ico}</span>
    <span class="gen-nhan">${nhan}</span>
    <span class="gen-so">${so}</span>
    ${act ? `<span class="row-chev">${IC.chevronRight}</span>` : ''}</div>`;
}
function genTomTat(r, month, xemTruoc) {
  const thieu = r.skipped_missing || 0;
  const kyDien = prevKy(month), dauKyDien = `01/${kyDien.slice(5)}/${kyDien.slice(0, 4)}`;
  const bam = loai => (r[loai + '_list'] || []).length ? ` data-act="genXemDs" data-args='["${loai}"]'` : '';
  return `
    <p class="muted" style="margin:0 0 12px">Kỳ <strong>${monthLabel(month)}</strong> · ${r.total} học viên có phát sinh: đang ở,
      sắp vào trong kỳ, và đã trả phòng từ ${dauKyDien}. Tiền điện của phiếu này là kỳ <strong>${monthLabel(kyDien)}</strong>,
      nên người trả phòng trong kỳ đó vẫn có phiếu.</p>
    <div class="gen-list">
      ${genDong(IC.plus, 'Tạo mới', r.created, 'ic-green', bam('created'))}
      ${genDong(IC.pencil, 'Có thay đổi', r.updated, 'ic-amber', (r.changes || []).length ? ` data-act="genXemThayDoi"` : '')}
      ${genDong(IC.check, 'Không đổi', r.unchanged, 'ic-gray', bam('unchanged'))}
      ${genDong(IC.lock, 'Bỏ qua — đã thu', r.skipped, 'ic-gray', bam('skipped'))}
      ${genDong(IC.info, 'Không lập phiếu — tổng 0 đồng', r.zero, 'ic-gray', bam('zero'))}
      ${genDong(IC.trash, 'Dọn phiếu rỗng của người đã rời', r.cleaned, 'ic-gray')}
      ${genDong(IC.alert, `Bị bỏ qua — phòng thiếu chỉ số điện kỳ ${monthLabel(prevKy(month))}`, thieu, 'ic-red')}
    </div>
    ${thieu ? `<div class="bang-tin" style="border-color:var(--red-ink)">${IC.alert} <span><strong>${thieu} học viên bị bỏ qua</strong> (cả phòng chờ chung, không riêng người rời) — còn thiếu các mốc chốt sau:
      <ul style="margin:8px 0 0 18px;line-height:1.8">${(r.warnings || []).map(w => `<li>${esc(w)}</li>`).join('')}</ul>
      <div style="margin-top:10px"><button type="button" class="btn sm pri" data-act="moChotGiuaKy" data-args='["${prevKy(month)}"]'>${IC.zap} Mở Chốt giữa kỳ ${monthLabel(prevKy(month))}</button>
      <span class="muted" style="font-size:12.5px"> — nhập xong quay lại bấm lập phiếu báo lần nữa.</span></div></span></div>` : ''}
    ${xemTruoc ? `<div class="hint">${IC.info}<span>Đây mới là <strong>xem trước</strong>, chưa ghi gì. Chạy lại bao nhiêu lần cũng được —
      phiếu <strong>đã thu</strong> không bị đụng, học viên vào giữa tháng được lập bù.</span></div>` : ''}`;
}
async function runGenerate() {
  const month = el('g_month').dataset.ym; if (!month) return loiTaiO('g_month', 'Chọn kỳ');
  if (badElectricRooms().length) return toast('Có phòng "số cuối < số đầu" — sửa lại chỉ số điện trước khi lập phiếu báo', 'err');
  const readings = readElectricInputs();
  const pv = await guard(() => API.generateInvoices({ month, readings, preview: true }));   // dry-run, không lưu
  _genKq = { ...pv, month };
  openModal(`
    <div class="mh"><h3>${IC.receipt} Xem trước — lập phiếu báo ${monthLabel(month)}</h3><button class="x" aria-label="Đóng" data-act="modalBack">×</button></div>
    <div class="mb">${genTomTat(pv, month, true)}</div>
    <div class="mf"><button class="btn" data-act="modalBack">Hủy</button>
      <button class="btn pri" data-act="genChot">${IC.check} Lập phiếu báo</button></div>`, true);
}
async function genChot() {
  const { month } = _genKq || {};
  if (!month) return;
  const readings = _genKq.readings || readElectricInputs();
  const r = await guard(() => API.generateInvoices({ month, readings }));
  _genKq = { ...r, month };
  invMonth = month; invFilter = 'all';
  viewInvoices();
  modalThay(`
    <div class="mh"><h3>${IC.checkCircle} Đã lập phiếu báo ${monthLabel(month)}</h3><button class="x" aria-label="Đóng" data-act="modalBack">×</button></div>
    <div class="mb">${genTomTat(r, month, false)}</div>
    <div class="mf"><button class="btn" data-act="closeModal">Đóng</button></div>`);
}
// Danh sách tên sau mỗi dòng tổng kết. Tình trạng (đang ở / sắp vào / đã trả) lấy từ hồ sơ đang nạp.
const GEN_DS = {
  created: [IC.plus, 'phiếu tạo mới'], unchanged: [IC.check, 'phiếu không đổi'],
  skipped: [IC.lock, 'phiếu đã thu — bỏ qua'], zero: [IC.info, 'học viên không lập phiếu — tổng 0 đồng'],
};
function genXemDs(loai) {
  const ds = ((_genKq && _genKq[loai + '_list']) || []).slice().sort((a, b) =>
    String(a.room || '').localeCompare(String(b.room || ''), 'vi', { numeric: true }) || String(a.name || '').localeCompare(String(b.name || ''), 'vi'));
  if (!ds.length || !GEN_DS[loai]) return;
  const [ico, nhan] = GEN_DS[loai];
  const dem = {};
  const dong = ds.map(x => {
    const s = studentById(x.student_id);
    if (s) dem[liveStatus(s)] = (dem[liveStatus(s)] || 0) + 1;
    return `<tr><td data-label="Học viên"><strong>${esc(x.name || '—')}</strong></td><td data-label="Phòng">${esc(x.room || '—')}</td>
      <td data-label="Tình trạng">${s ? statusBadge(s) : '<span class="muted">—</span>'}</td><td class="num" data-label="Tổng (đ)">${moneyN(x.total)}</td></tr>`;
  }).join('');
  const tomTat = Object.keys(STATUS_INFO).filter(k => dem[k]).map(k => `${dem[k]} ${STATUS_INFO[k][0].toLowerCase()}`).join(' · ');
  openModal(`
    <div class="mh"><h3>${ico} ${ds.length} ${nhan}</h3><button class="x" aria-label="Đóng" data-act="modalBack">×</button></div>
    <div class="mb">
      ${tomTat ? `<p class="muted" style="margin:0 0 12px">${tomTat}</p>` : ''}
      <div class="table-wrap card-tbl"><table><thead><tr><th>Học viên</th><th>Phòng</th><th>Tình trạng</th><th class="num">Tổng (đ)</th></tr></thead>
        <tbody>${dong}</tbody></table></div>
    </div>
    <div class="mf"><button class="btn" data-act="modalBack">← Quay lại</button></div>`, true);
}
// Bảng trước/sau: chỉ liệt kê khoản THẬT SỰ lệch, khỏi bắt người đọc tự dò 13 cột giống nhau.
function genXemThayDoi() {
  const ds = (_genKq && _genKq.changes) || [];
  if (!ds.length) return;
  openModal(`
    <div class="mh"><h3>${IC.pencil} ${ds.length} phiếu có thay đổi</h3><button class="x" aria-label="Đóng" data-act="modalBack">×</button></div>
    <div class="mb">
      <p class="muted" style="margin:0 0 12px">Chỉ hiện khoản có lệch. Khoản nào không đổi thì không liệt kê.</p>
      ${ds.map(c => `<div class="form-nhom">
        <h4>${esc(c.name || '—')}${c.room ? ` · phòng ${esc(c.room)}` : ''}</h4>
        <div class="table-wrap"><table><thead><tr><th>Khoản</th><th class="num">Trước</th><th class="num">Sau</th><th class="num">Lệch</th></tr></thead><tbody>
          ${(c.fields || []).map(f => {
    const d = (+f.sau) - (+f.truoc);
    return `<tr${f.field === 'total' ? ' style="background:var(--bg2);font-weight:700"' : ''}>
              <td>${esc(GEN_NHAN[f.field] || f.field)}</td>
              <td class="num muted">${genSo(f.field, f.truoc)}</td>
              <td class="num"><strong>${genSo(f.field, f.sau)}</strong></td>
              <td class="num" style="color:${d > 0 ? 'var(--red-ink)' : 'var(--green-ink)'}">${d > 0 ? '▲ +' : '▼ '}${genSo(f.field, Math.abs(d))}</td>
            </tr>`;
  }).join('')}
        </tbody></table></div></div>`).join('')}
    </div>
    <div class="mf"><button class="btn" data-act="modalBack">← Quay lại</button></div>`, true);
}
function invoiceForm(id) {
  let i = _invAll.find(x => x.id === id) || { student_id: '', month: invMonth, days_stayed: 0, room_charge: 0, electric_kwh: 0, electric_charge: 0, water_charge: 0, service_charge: 0, washing_charge: 0, parking_charge: 0, other_charge: 0, other_note: '' };
  const opts = ST.students.map(s => `<option value="${s.id}" ${i.student_id === s.id ? 'selected' : ''}>${esc(s.name)}${s.code ? ' (' + esc(s.code) + ')' : ''}</option>`).join('');
  const f = (lbl, key, extra = '') => `<div class="field"><label>${lbl}</label><input id="i_${key}" type="number" min="0" value="${esc(i[key] || 0)}" ${extra}></div>`;
  openModal(`
    <div class="mh"><h3>${id ? 'Sửa phiếu báo' : 'Thêm phiếu báo lẻ'}</h3><button class="x" aria-label="Đóng" data-act="modalBack">×</button></div>
    <div class="mb">
      <div class="grid2">
        <div class="field"><label>Học viên ${SAO}</label><select id="i_stu" ${id ? 'disabled' : ''}>${id ? '' : '<option value="">— Chọn học viên —</option>'}${opts}</select></div>
        <div class="field"><label>Kỳ</label><input id="i_month"></div>
      </div>
      <div class="grid2">${f('Số ngày ở', 'days_stayed', 'data-input="phieuTinhTienPhong"')}${f(tenKhoan('room_charge'), 'room_charge')}</div>
      <div class="grid2">${f('Số điện (kWh)', 'electric_kwh', 'step="0.01" data-input="phieuTinhTienDien"')}${f(tenKhoan('electric_charge'), 'electric_charge')}</div>
      <div class="grid2">${f(tenKhoan('water_charge'), 'water_charge')}${f(tenKhoan('service_charge'), 'service_charge')}</div>
      <div class="grid2">${f(tenKhoan('washing_charge'), 'washing_charge')}${f(tenKhoan('parking_charge'), 'parking_charge')}</div>
      <div class="grid2">${f('Khoản khác', 'other_charge')}${f(tenKhoan('deposit_charge'), 'deposit_charge')}</div>
      <div class="field"><label>Ghi chú khoản khác</label><input id="i_other_note" value="${esc(i.other_note || '')}"></div>
      ${(() => {
    // BL-101: chỗ chỉnh GIẢM GIÁ % — nguồn của cột GIẢM. Lưu ở HỒ SƠ (tự áp mỗi kỳ), sửa tại phiếu.
    const s = id ? studentById(i.student_id) : null;
    if (!s) return '';
    return `<div class="field" style="border-top:1px solid var(--line);padding-top:12px;margin-top:4px">
        <label>Giảm giá theo % <span class="opt">(lưu ở hồ sơ — tự áp cho mọi kỳ, đưa về 0 là thôi giảm)</span></label>
        <div class="grid2" style="margin-top:6px">${GIAM_O.map(([k, , nhan]) =>
      `<div class="field" style="margin:0"><label>${nhan} (%)</label><input id="g_${k}" type="number" min="0" max="100" step="1" value="${esc(+s[k] || 0)}"></div>`).join('')}</div>
        ${s.is_leader ? `<div class="hint" style="font-size:12px">${IC.info}<span>Học viên này là <strong>phòng trưởng</strong> — miễn nước + dịch vụ là quy tắc riêng, không nằm trong % ở đây. Muốn bỏ thì miễn nhiệm ở Chi tiết phòng.</span></div>` : ''}
        <div style="margin-top:8px"><button type="button" class="btn sm pri" data-act="luuGiamPct" data-args='[${id},${i.student_id}]'>${IC.check} Lưu % & tính lại phiếu này</button>
        <span class="muted" style="font-size:12px"> — các ô tiền ở trên sẽ được tính lại theo % mới.</span></div>
      </div>`;
  })()}
    </div>
    <div class="mf"><button class="btn" data-act="modalBack">Hủy</button><button class="btn pri" data-act="saveInvoice" data-args='[${id || 0}]'>Lưu</button></div>`, true);
  attachMonth(el('i_month'), i.month);
}
// BL-101: % giảm nằm ở hồ sơ (PUT students chỉ gửi đúng các cột %), xong tính lại phiếu đang mở.
async function luuGiamPct(invoiceId, sid) {
  const body = {};
  GIAM_O.forEach(([k]) => { const o = el('g_' + k); if (o) body[k] = Math.max(0, Math.min(100, +o.value || 0)); });
  const r = await guard(() => withOverloadConfirm(ok => API.updateStudent(sid, { ...body, confirm_overload: ok })));
  if (r === null) return;
  await guard(() => API.recalcInvoice(invoiceId));
  await refreshCache();
  await luuXongVeLai(veLaiNen);
  toast('Đã lưu giảm giá, tính lại phiếu');
}
// Sửa số ngày ở thì tiền phòng theo công thức của máy chủ: (giá phòng tháng ÷ số ngày của tháng) × số ngày ở.
// Phòng miễn tiền phòng và phòng thuê trọn thu theo hạng, không chia theo ngày — giữ nguyên ô tiền.
function phieuTinhTienPhong() {
  const o = el('i_room_charge'), oNgay = el('i_days_stayed'), oThang = el('i_month');
  if (!o || !oNgay || !oThang) return;
  const s = studentById(+((el('i_stu') || {}).value || 0));
  const r = s && roomById(s.room_id);
  if (!r) return;
  const loai = r.room_type || 'shared';
  if (loai === 'security' || loai === 'staff' || loai === 'whole' || s.rental_type === 'phong') return;
  const ym = oThang.dataset.ym || '';
  if (!/^\d{4}-\d{2}$/.test(ym)) return;
  const dim = new Date(+ym.slice(0, 4), +ym.slice(5, 7), 0).getDate();
  const gia = +r.monthly_fee > 0 ? +r.monthly_fee : (+ST.settings.room_fee || 0);
  const ngay = Math.max(0, Math.min(dim, +oNgay.value || 0));
  o.value = Math.round(gia / dim * ngay);
}
// Sửa số kWh thì tiền điện = kWh × đơn giá điện đang đặt ở Cài đặt.
function phieuTinhTienDien() {
  const o = el('i_electric_charge'), oKwh = el('i_electric_kwh');
  if (!o || !oKwh) return;
  o.value = Math.round((+oKwh.value || 0) * (+ST.settings.electric_unit || 0));
}
async function saveInvoice(id) {
  const g = k => +el('i_' + k).value || 0;
  const body = { student_id: +el('i_stu').value, month: el('i_month').dataset.ym, days_stayed: g('days_stayed'),
    room_charge: g('room_charge'), electric_kwh: g('electric_kwh'), electric_charge: g('electric_charge'), water_charge: g('water_charge'),
    service_charge: g('service_charge'), washing_charge: g('washing_charge'), parking_charge: g('parking_charge'),
    other_charge: g('other_charge'), deposit_charge: g('deposit_charge'), other_note: el('i_other_note').value.trim() };
  if (!body.student_id) return loiTaiO('i_stu', 'Chọn học viên');
  await guard(() => id ? API.updateInvoice(id, body) : API.createInvoice(body));
  invMonth = body.month; await luuXongVeLai(veLaiNen); toast('Đã lưu phiếu báo');
}
function toggleThanhVienNP() { invHienThanhVienNP = !invHienThanhVienNP; viewInvoices(); }
// Cặp gạt Chưa thu | Đã thu: hai trạng thái nằm cạnh nhau, cái đang đúng được tô và KHÔNG bấm được
// (nó là trạng thái, không phải nút). Bấm cái kia để chuyển.
function nutThuTien(i) {
  const daThu = i.status === 'paid';
  const o = (nhan, ico, val, dang) => dang
    ? `<span class="seg on" aria-current="true">${ico} ${nhan}</span>`
    : `<button type="button" class="seg" data-act="doiTrangThaiThu" data-args='[${i.id},"${val}"]'>${ico} ${nhan}</button>`;
  return `<div class="seg-thu" role="group" aria-label="Tình trạng thu tiền"
      title="${daThu ? 'Đã thu' + (i.paid_date ? ' ngày ' + fmtDate(i.paid_date) : '') + ' — phiếu đã chốt' : 'Chưa nhận tiền phiếu này'}">
    ${o('Chưa thu', IC.clock, 'pending', !daThu)}${o('Đã thu', IC.checkCircle, 'paid', daThu)}</div>`;
}
async function doiTrangThaiThu(id, status) {
  const inv = (_invAll || []).find(x => x.id === id);
  const ten = inv ? inv.student_name : '';
  if (status === 'pending' && !(await xacNhan(`Mở khoá phiếu của ${ten} về "Chưa thu"?\n\nPhiếu đã thu được chốt — mở ra mới sửa hay tính lại được. Thao tác này có ghi nhật ký.`, { dongY: 'Mở khoá phiếu' }))) return;
  await guard(() => API.setInvoiceStatus(id, status));
  // Đang đứng ở tab ngược với trạng thái mới thì hàng vừa bấm sẽ biến mất — nhảy sang đúng tab để
  // người dùng thấy nó đi đâu, thay vì tưởng mất phiếu.
  if ((status === 'paid' && invFilter === 'unpaid') || (status === 'pending' && invFilter === 'paid')) {
    invFilter = status === 'paid' ? 'paid' : 'unpaid';
  }
  toast(status === 'paid' ? 'Đã thu — phiếu chốt lại, không sửa được nữa' : 'Đã mở khoá, sửa được lại');
  viewInvoices();
}
// Lọc theo tình trạng thu tiền. Bấm lại pill đang chọn thì trả về "tất cả".
// Pill là bộ lọc DOM: đổi nhóm chỉ ẩn/hiện hàng + áp lại lọc, KHÔNG vẽ lại cả màn (giữ ô tìm, phễu
// cột, vị trí cuộn). Bảng chưa dựng (kỳ rỗng) thì mới vẽ lại.
function invLoc(k) {
  invFilter = invFilter === k ? 'all' : k;
  document.querySelectorAll('[data-act="invLoc"]').forEach(b => {
    const on = (JSON.parse(b.dataset.args || '[""]')[0]) === invFilter;
    b.classList.toggle('pri', on);
    b.setAttribute('aria-pressed', on);
    const bg = b.querySelector('.badge'); if (bg) bg.classList.toggle('gray', !on);
  });
  if (_invTbl && document.contains(_invTbl)) applyRowFilters(_invTbl); else viewInvoices();
  syncFilterUrl();
}
// Thẻ "Phiếu báo tháng này" ở Tổng quan: về ĐÚNG kỳ tháng này, bỏ bộ lọc + ô tìm của lần xem trước.
function phieuThangNayGo() { invMonth = curMonth(); invFilter = 'all'; invSearch = ''; adminGo('invoices'); }
async function phieuBao(inv) {
  if (typeof inv !== 'object') inv = _invAll.find(x => x.id === +inv);  // nut truyen id; noi khac (sau khi sinh HD) truyen thang object
  if (!inv) return toast('Không tìm thấy phiếu báo', 'err');
  // Hồ sơ đã khoá thì không có trong ST.students — lùi về bản ghi đang mở ở màn chi tiết, không thì
  // phiếu ra trống họ tên / mã HV / ngày nhận phòng.
  const ct = window._detailStudent;
  const s = studentById(inv.student_id) || (ct && ct.id === inv.student_id ? ct : null) || {};
  const room = roomById(s.room_id) || {};
  const fac = ST.facilities.find(f => f.id === room.facility_id) || {};
  const set = ST.settings;
  // Điện lùi một kỳ: chỉ số và chặng đọc từ kỳ M-1, phòng lấy theo PHIẾU (HV có thể đã chuyển/trả).
  const kyDien = prevKy(inv.month);
  const phongPhieu = inv.room_id || s.room_id || null;
  let er = null, segs = [];
  if (phongPhieu) {
    try { er = (await API.electric(kyDien)).find(x => x.room_id === phongPhieu); } catch {}
    try { segs = ((await API.electricSegments(phongPhieu, kyDien)) || {}).segments || []; } catch {}
  }
  const unit = +set.electric_unit || 0;

  // Phòng cho thuê TRỌN: phiếu đứng tên người ký HĐ và gánh khoản chung của cả phòng. Mô tả phải
  // nói đúng điều đó — ghi "Thuê ghép" trong khi tiền phòng là giá nguyên phòng là đánh lừa người đọc.
  const nguyenPhong = room.room_type === 'whole';
  const giaHang = +set['room_price_' + (room.hang || 'B')] || +set.room_fee || 0;
  // Số lượng suy NGƯỢC từ thành tiền để mọi dòng nhân ra khớp: ở nửa kỳ là nửa suất, nguyên phòng
  // là tổng suất cả phòng — đếm đầu người đang ở thì lệch cả hai ca.
  const suatCua = (tien, dg) => (+dg ? (Math.round((+tien / +dg) * 100) / 100).toLocaleString('vi-VN') : '0');
  const SUAT_CT = 'Một suất = một người ở đủ kỳ; ở nửa kỳ tính nửa suất. Thuê nguyên phòng thì gộp suất của cả phòng.';
  const soNgayThang = new Date(+inv.month.slice(0, 4), +inv.month.slice(5, 7), 0).getDate();

  const rows = [];
  let stt = 0;
  // Đơn giá chỉ giá, Số lượng chỉ số; diễn giải xuống dòng phụ hoặc vào chú thích rê chuột.
  const phu = t => t ? `<span class="rc-sub">${t}</span>` : '';
  const chu = (nhan, ct) => `${nhan}<span class="rc-ttip" tabindex="0" aria-label="${esc(ct)}">${IC.info}<i>${ct}</i></span>`;
  const row = (khoan, dg, sl, tt) => rows.push(
    `<tr><td>${++stt}</td><td><strong>${khoan}</strong></td><td class="n">${dg}</td><td>${sl}</td><td class="n">${moneyN(tt)}</td></tr>`);

  row(tenKhoan('room_charge') + phu(nguyenPhong ? 'nguyên phòng · hạng ' + esc(room.hang || '—') : 'thuê ghép'),
    moneyN(nguyenPhong ? giaHang : set.room_fee),
    `${inv.days_stayed}/${soNgayThang} ngày`,
    inv.room_charge);
  // Kỳ chưa chốt sổ thì reading_end còn 0 — in "910 → 0" là số vô nghĩa, phải nói thẳng là chưa chốt.
  const daChotKy = !!er && +er.reading_end > 0 && +er.reading_end >= +er.reading_start;
  const tongKwh = daChotKy ? Math.round((+er.reading_end - +er.reading_start) * 10) / 10 : null;
  row(chu(tenKhoan('electric_charge') + phu('kỳ ' + monthLabel(kyDien)), nguyenPhong ? `Tính trọn công-tơ phòng kỳ ${monthLabel(kyDien)}`
        : `Điện thu sau một kỳ: công-tơ kỳ ${monthLabel(kyDien)} chạy ${tongKwh == null ? 'chưa chốt sổ' : tongKwh + ' kWh'}, chia theo ngày ở từng chặng`),
    moneyN(unit),
    `${kwh(inv.electric_kwh)} kWh` + phu(!er ? ''
      : daChotKy ? `chỉ số ${er.reading_start} → ${er.reading_end}`
        : `chỉ số đầu kỳ ${er.reading_start} · kỳ chưa chốt sổ`),
    inv.electric_charge);
  // Từng chặng của kỳ điện, cắt tại mỗi lần chốt công-tơ.
  if (!nguyenPhong && segs.length > 1) {
    for (const sg of segs) {
      const my = (sg.roster || []).find(x => x.student_id === inv.student_id);
      if (!my || !my.days) continue;
      const tongNgay = (sg.roster || []).reduce((a, x) => a + x.days, 0) || 1;
      const phanKwh = kwh(sg.kwh * my.days / tongNgay);
      rows.push(`<tr class="rc-seg"><td></td><td colspan="2">· ${fmtDate(sg.from)} → ${fmtDate(sg.to)} — phòng chạy ${Math.round(sg.kwh * 10) / 10} kWh, ${(sg.roster || []).length} người ở</td><td colspan="2">phần của học viên ≈ ${phanKwh} kWh (${my.days} ngày)</td></tr>`);
    }
  }
  // HV rời trong kỳ phiếu: phiếu này gánh thêm điện kỳ phiếu tính TỚI NGÀY RỜI (từ số chốt bàn giao).
  // Chỉ in khi phiếu thật sự có khoản đó.
  if ((s.check_out_date || '').slice(0, 7) === inv.month && +inv.electric_charge > 0) {
    const phanKyTruoc = segs.reduce((a, sg) => {
      const my = (sg.roster || []).find(x => x.student_id === inv.student_id);
      if (!my || !my.days) return a;
      const tongNgay = (sg.roster || []).reduce((b, x) => b + x.days, 0) || 1;
      return a + sg.kwh * my.days / tongNgay;
    }, 0);
    if (+inv.electric_kwh - phanKyTruoc > 0.05) {
      rows.push(`<tr class="rc-seg"><td></td><td colspan="4">· cộng phần điện ${monthLabel(inv.month)} tới ngày trả phòng ${fmtDate(s.check_out_date)} (theo số công-tơ chốt hôm bàn giao)</td></tr>`);
    }
  }
  row(chu(tenKhoan('water_charge'), SUAT_CT), moneyN(set.water_fee), `${suatCua(inv.water_charge, set.water_fee)} suất`, inv.water_charge);
  row(chu(tenKhoan('service_charge'), 'wifi · rác · an ninh. ' + SUAT_CT), moneyN(set.service_fee), `${suatCua(inv.service_charge, set.service_fee)} suất`, inv.service_charge);
  if (+inv.washing_charge) row(tenKhoan('washing_charge'), moneyN(set.washing_fee), `${Math.round(inv.washing_charge / (+set.washing_fee || 1))} người`, inv.washing_charge);
  if (+inv.parking_charge) row(tenKhoan('parking_charge'), moneyN(set.parking_fee), `${Math.round(inv.parking_charge / (+set.parking_fee || 1))} xe`, inv.parking_charge);
  if (+inv.other_charge) row(inv.other_note || 'Khoản khác', '', '', inv.other_charge);
  if (+inv.deposit_charge) row(chu(tenKhoan('deposit_charge') + phu('thu một lần khi nhận phòng'),
    'Khoản giữ hộ, hoàn lại khi trả phòng nếu không có hư hao. Chỉ thu ở kỳ nhận phòng.'),
    moneyN(inv.deposit_charge), '1 lần', inv.deposit_charge);
  // Các khoản GIẢM đứng riêng, ghi số âm — người đọc thấy rõ được ưu đãi gì, vì sao tổng thấp hơn
  if (+inv.room_discount) row(chu('Giảm tiền phòng', 'Ưu đãi riêng cho học viên này'), '', `${+s.room_fee_discount_pct || 0}%`, -inv.room_discount);
  if (+inv.fee_discount) {
    const dg = GIAM_O.filter(([k]) => k !== 'room_fee_discount_pct' && +s[k] > 0)
      .map(([k, , nhan]) => `${nhan} ${+s[k]}%`).join(' · ');
    row(chu('Giảm các khoản khác', dg || 'theo từng khoản'), '', '', -inv.fee_discount);
  }
  if (+inv.leader_discount) row(chu('Giảm phòng trưởng', 'Miễn tiền nước và phí dịch vụ'), '', '1 suất', -inv.leader_discount);

  openModal(`
    <div class="mh rc-noprint"><h3>${IC.fileText} Phiếu báo tiền phòng</h3><button class="x" aria-label="Đóng" data-act="modalBack">×</button></div>
    <div class="mb"><div id="receiptArea"><div class="receipt">
      <div class="rc-head">
        <h2>${esc(set.dorm_name || 'Ký túc xá')}</h2>
        <div class="addr">${esc(fac.address || '')}${set.hotline ? ' · Hotline: ' + esc(set.hotline) : ''}</div>
      </div>
      <div class="rc-title">PHIẾU BÁO TIỀN PHÒNG — ${monthLabel(inv.month).toUpperCase()}</div>
      <div class="rc-info">
        <div><b>Họ và tên:</b> ${esc(s.name)}</div>
        <div><b>Phòng:</b> ${esc(inv.room_name || '—')} (Hạng ${esc(room.hang || '')}) &nbsp;&nbsp; <b style="min-width:0">Mã HV:</b> ${esc(s.code || '—')} &nbsp;&nbsp; <b style="min-width:0">Lớp:</b> ${esc(s.class_name || '—')}</div>
        <div><b>Ngày nhận phòng:</b> ${fmtDate(s.check_in_date)}</div>
      </div>
      <table><thead><tr><th>STT</th><th>Khoản thu</th><th>Đơn giá (đồng)</th><th>Số lượng</th><th class="n">Thành tiền (đồng)</th></tr></thead><tbody>
        ${rows.join('')}
        <tr class="rc-total"><td colspan="4">TỔNG CỘNG PHẢI NỘP</td><td class="n">${moneyN(inv.total)}</td></tr>
      </tbody></table>
      <div class="rc-note">
        ${IC.creditCard} Thanh toán qua <strong>mã QR</strong> do Ban Quản lý gửi trên Zalo. Hạn nộp: <strong>ngày ${set.due_day_from || 1}–${set.due_day_to || 5}</strong> hàng tháng.<br>
        ${IC.pin} Nếu có sai sót, vui lòng báo lại trước ngày ${set.due_day_to || 5}. Xin cảm ơn!
      </div>
    </div></div></div>
    <div class="mf rc-noprint">
      <button class="btn" data-act="modalBack">Đóng</button>
      ${nutThuTien(inv)}
      <button class="btn" data-act="doPrint">${IC.printer} In phiếu</button>
      <button class="btn pri" data-act="downloadPhieuBao" data-args='["phieu-bao-${esc(String(s.code || inv.student_id))}-${inv.month}"]'>${IC.download} Tải phiếu báo</button>
    </div>`, true);
}
// Tải phiếu báo dưới dạng file HTML tự chứa (không in) — mở ra đúng định dạng, tự lưu PDF nếu muốn
function downloadPhieuBao(fname) {
  const inner = el('receiptArea') ? el('receiptArea').innerHTML : '';
  const css = `<style>
    body{margin:0;padding:24px;background:#fff}
    .receipt{font-family:-apple-system,"Segoe UI",Roboto,Arial,sans-serif;color:#2a251f;max-width:620px;margin:0 auto}
    .receipt .rc-head{text-align:center;border-bottom:2px solid #b8863b;padding-bottom:16px;margin-bottom:16px}
    .receipt .rc-head h2{margin:0;font-size:24px;color:#2a251f;text-transform:uppercase;letter-spacing:.04em;font-weight:700}
    .receipt .rc-head .addr{font-size:12.5px;color:#6a6055;margin-top:5px}
    .receipt .rc-title{text-align:center;font-size:15px;font-weight:700;margin:6px 0 16px;letter-spacing:.03em;text-transform:uppercase;color:#8a6528}
    .receipt .rc-info{font-size:13.5px;line-height:1.95}
    .receipt .rc-info b{display:inline-block;min-width:120px;color:#4a443c}
    .receipt table{width:100%;border-collapse:collapse;margin:14px 0;font-size:13px;table-layout:fixed}
    .receipt th,.receipt td{border:1px solid #e2d8ca;padding:9px 11px;text-align:left;white-space:normal;overflow-wrap:anywhere}
    .receipt thead th:nth-child(1){width:52px}
    .receipt thead th:nth-child(1),.receipt tbody tr:not(.rc-total) td:nth-child(1){text-align:center;padding-left:6px;padding-right:6px}
    .receipt thead th:nth-child(2){width:23%}
    .receipt thead th:nth-child(3){width:20%}
    .receipt thead th:nth-child(4){width:27%}
    .receipt th{background:#f5ecd9;font-size:12px;color:#4a443c}
    .receipt td.n,.receipt th.n{text-align:right}
    .receipt td.n{white-space:nowrap}
    .receipt .rc-sub{display:block;font-weight:400;font-size:11.5px;color:#8a8073;margin-top:2px}
    .receipt tr.rc-seg td{font-size:11.5px;color:#6a6055;padding-top:5px;padding-bottom:5px;background:#fdfbf6}
    .receipt .rc-ttip{position:relative;display:inline-block;margin-left:5px;cursor:help;vertical-align:-3px}
    .receipt .rc-ttip svg{width:14px;height:14px;color:#b08c4f}
    .receipt .rc-ttip>i{position:absolute;left:0;top:calc(100% + 6px);z-index:5;display:none;font-style:normal;font-weight:400;font-size:12px;color:#4a443c;width:max-content;max-width:240px;background:#fff;border:1px solid #e2d8ca;border-radius:10px;padding:7px 11px;box-shadow:0 8px 22px rgba(0,0,0,.15)}
    .receipt .rc-ttip:hover>i,.receipt .rc-ttip:focus-within>i{display:block}
    @media(max-width:620px){.receipt{max-width:100%}.receipt table{min-width:470px}body{padding:12px;overflow-x:auto}}
    @media print{.receipt .rc-ttip svg{display:none}
      .receipt .rc-ttip>i{display:inline;position:static;border:none;box-shadow:none;padding:0;background:none;font-size:11.5px;color:#6a6055}
      .receipt .rc-ttip>i::before{content:"("}.receipt .rc-ttip>i::after{content:")"}}
    .receipt .rc-total{background:#fbf4e8}
    .receipt .rc-total td{font-weight:800;font-size:15px;color:#8a6528}
    .receipt .rc-note{font-size:12.5px;color:#6a6055;margin-top:14px;border-top:1px dashed #d8cdbd;padding-top:10px}
    .receipt .rc-note svg{width:15px;height:15px;vertical-align:-2px}
  </style>`;
  const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${esc(fname)}</title>${css}</head><body>${inner}</body></html>`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  a.download = fname + '.html'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('Đã tải phiếu báo');
}
// Ô CSV an toàn với Excel: chặn CSV injection — tên bắt đầu bằng = + - @ (hoặc tab/CR) sẽ chạy như
// CÔNG THỨC khi mở bằng Excel. Người ngoài tự nhập tên ở /dang-ky nên đây là đường tấn công thật (TP-26).
// Thêm dấu ' phía trước để Excel coi là văn bản, rồi bọc ngoặc kép + nhân đôi " như cũ.
function csvCell(c) {
  let s = String(c == null ? '' : c);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
function exportCSV() {
  // Xuất theo ĐÚNG các hàng đang hiện (tìm kiếm + phễu cột). Chưa lọc gì -> _visIds = cả danh sách render.
  // Dự phòng (không có bảng/tập lọc): quay về lọc theo trạng thái đóng/chưa như cũ.
  const visIds = _invTbl && _invTbl._visIds;
  const rows = visIds
    ? _invAll.filter(i => visIds.has(i.id))
    : _invAll.filter(i => invFilter === 'paid' ? i.status === 'paid' : invFilter === 'unpaid' ? i.status !== 'paid' : true);
  // Thứ tự cột phải khớp mảng data bên dưới.
  const head = ['Ho ten', 'Ma HV', 'Phong', 'Ma phap nhan', 'Ky', 'So ngay o', 'Tien phong', 'Dien (kWh)', 'Tien dien', 'Nuoc', 'Dich vu', 'May giat', 'Gui xe', 'Khac', 'Tien coc', 'Giam tien phong', 'Giam khoan khac', 'Giam phong truong', 'Tong'];
  const data = rows.map(i => [i.student_name, i.student_code || '', i.room_name || '', invLegalEntity(i), i.month, i.days_stayed, i.room_charge, i.electric_kwh, i.electric_charge, i.water_charge, i.service_charge, i.washing_charge, i.parking_charge, i.other_charge, i.deposit_charge || 0, i.room_discount || 0, i.fee_discount || 0, i.leader_discount || 0, i.total]);
  const csv = '﻿' + [head, ...data].map(r => r.map(csvCell).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `tien-phong-${invMonth}.csv`; a.click();
  toast('Đã xuất file CSV');
}

/* ---------- CÀI ĐẶT ---------- */
let settingsTab = 'gia'; // nhóm cài đặt đang mở (trang dài -> gom thành menu, mỗi lần hiện 1 nhóm)
function viewSettings() {
  const s = ST.settings;
  // Số tiền 7 chữ số rất dễ gõ dư/thiếu số 0 -> hiện luôn bản đã phân cách nghìn ngay dưới ô, cập nhật khi gõ
  const fee = (lbl, key, note = '') => `<div class="field"><label>${lbl} ${note ? `<span class="opt">${note}</span>` : ''}</label><input id="set_${key}" type="number" min="0" value="${esc(s[key] || 0)}" data-input="feeHint" data-args='["${key}"]'><div class="sub2" id="hint_${key}" style="margin-top:4px">${money(s[key] || 0)}</div></div>`;
  // Menu gom nhóm: mọi panel VẪN nằm trong DOM (chỉ ẩn bằng [hidden]) để nút "Lưu" đọc field chéo
  // panel (vd saveSettings đọc cả phiếu báo + đơn giá + ngưỡng + mã Bravo) và loadAdminUsers/loadDataHealth vẫn chạy.
  const SET_TABS = [
    ['gia', 'Đơn giá & tính tiền', IC.banknote],
    ['coso', 'Cơ sở & tài sản', IC.building],
    ['gioithieu', 'Trang giới thiệu', IC.filePen],
    ['vipham', 'Vi phạm & nội quy', IC.alert],
    ['email', 'Email (SMTP)', IC.mail],
    ['dangnhap', 'Đăng nhập', IC.shield],
    ['nguoidung', 'Người dùng', IC.users],
    ['hethong', 'Hệ thống & dữ liệu', IC.clipboard],
  ];
  // Link/bookmark cũ (hồi 2 nhóm gộp) vẫn vào đúng chỗ thay vì rơi về nhóm đầu.
  const SET_TAB_ALIAS = { baomat: 'dangnhap' };
  if (SET_TAB_ALIAS[settingsTab]) settingsTab = SET_TAB_ALIAS[settingsTab];
  if (!SET_TABS.some(t => t[0] === settingsTab)) settingsTab = 'gia';
  const setNav = `<div class="pill-row set-nav">${SET_TABS.map(([id, label, ic]) =>
    `<button class="btn sm ${settingsTab === id ? 'pri' : ''}" data-tab="${id}" data-act="settingsGo" data-args='["${id}"]' aria-pressed="${settingsTab === id}">${ic} ${label}</button>`).join('')}</div>`;
  const grpOpen = id => `<div class="set-group" data-setgroup="${id}"${settingsTab === id ? '' : ' hidden'}>`;
  // SSO: trạng thái THẬT do máy chủ tính (sso_effective) — vì Tenant/Client có thể đến từ ENV AZURE_*,
  // giao diện không nhìn thấy. Máy chủ cũ chưa trả cờ thì mới tự suy từ giá trị trong CSDL.
  const ssoOn = typeof s.sso_effective === 'boolean'
    ? s.sso_effective
    : (s.sso_enabled !== 'false' && !!s.sso_tenant_id && !!s.sso_client_id);
  el('content').innerHTML = setNav + `
    ${grpOpen('gia')}
    <div class="panel"><div class="hd"><h2>${IC.home} Thông tin hiển thị trên phiếu báo</h2></div><div class="pad">
      <div class="grid2">
        <div class="field"><label>Tên ký túc xá</label><input id="set_dorm_name" value="${esc(s.dorm_name || '')}"></div>
        <div class="field"><label>Hotline <span class="opt">(hiện trên phiếu báo & trang giới thiệu)</span></label><input id="set_hotline" type="tel" inputmode="tel" value="${esc(s.hotline || '')}" placeholder="VD: 028 1234 5678"></div>
      </div>
      <div class="grid2">
        <div class="field"><label>Hạn đóng tiền — từ ngày</label><input id="set_due_day_from" type="number" min="1" max="31" value="${esc(s.due_day_from ?? 1)}"></div>
        <div class="field"><label>Hạn đóng tiền — đến ngày</label><input id="set_due_day_to" type="number" min="1" max="31" value="${esc(s.due_day_to ?? 5)}"></div>
      </div>
      <p class="muted" style="font-size:12px;margin:0">${IC.info} Tên KTX, hotline & hạn đóng hiện trên <strong>phiếu báo</strong>. Địa chỉ lấy theo từng cơ sở (mục <strong>Cơ sở</strong>).</p>
    </div></div>
    <div class="panel"><div class="hd"><h2>${IC.banknote} Đơn giá & quy tắc tính tiền</h2></div><div class="pad">
      <div class="grid2">
        ${fee(tenKhoan('room_charge'), 'room_fee', '/người/tháng')}
        ${fee(tenKhoan('deposit_charge'), 'deposit_fee', 'khi nhận phòng')}
      </div>
      <div class="grid2">
        ${fee(tenKhoan('water_charge'), 'water_fee', '/người/tháng')}
        ${fee(tenKhoan('electric_charge'), 'electric_unit', '/kWh')}
      </div>
      <div class="grid2">
        ${fee(tenKhoan('service_charge'), 'service_fee', '/người/tháng')}
        ${fee(tenKhoan('washing_charge'), 'washing_fee', '/tháng')}
      </div>
      <div class="grid2">
        ${fee(tenKhoan('parking_charge'), 'parking_fee', '/xe/tháng')}
        <div></div>
      </div>
      <div style="font-weight:600;font-size:13px;margin:10px 0 8px">${IC.home} Cấu hình theo hạng phòng <span class="opt" style="font-weight:400">(giá thuê nguyên phòng · trần giường · diện tích)</span></div>
      <div class="table-wrap"><table><thead><tr><th>Hạng</th><th>Giá thuê nguyên phòng <span class="opt">/phòng/tháng</span></th><th>Trần giường <span class="opt">(sức chứa tối đa)</span></th><th>Diện tích <span class="opt">(m², hiện ở cổng HV)</span></th></tr></thead><tbody>
        ${HANGS.map(h => `<tr>
          <td><strong>Hạng ${h}</strong></td>
          <td><input id="set_room_price_${h}" type="number" min="0" value="${esc(s['room_price_' + h] || 0)}" data-input="feeHint" data-args='["room_price_${h}"]'><div class="sub2" id="hint_room_price_${h}" style="margin-top:2px">${money(s['room_price_' + h] || 0)}</div></td>
          <td><input id="set_room_cap_${h}" type="number" min="1" max="20" value="${esc(s['room_cap_' + h] ?? 8)}"></td>
          ${/* Ô CHỮ chứ không phải số: hạng A ghi theo khoảng "24~26" chứ không phải một con số. */''}
          <td><input id="set_room_area_${h}" value="${esc(s['room_area_' + h] || '')}" placeholder="VD: 23 hoặc 24~26"></td>
        </tr>`).join('')}
      </tbody></table></div>
      <div class="grid2">
        <div class="field"><label>Tháng lẻ: ở trên (ngày) → tính 50%</label><input id="set_partial_half_min" type="number" min="0" value="${esc(s.partial_half_min)}"></div>
        <div class="field"><label>Tháng lẻ: ở trên (ngày) → tính 100%</label><input id="set_partial_full_min" type="number" min="0" value="${esc(s.partial_full_min)}"></div>
      </div>
      <div class="grid2">
        <div class="field"><label>Pháp nhân phòng Nữ</label><input id="set_legal_female" value="${esc(s.legal_female || 'E2')}"></div>
        <div class="field"><label>Pháp nhân phòng Nam</label><input id="set_legal_male" value="${esc(s.legal_male || 'S2')}"></div>
      </div>
    </div></div>

    <div class="panel"><div class="hd"><h2>${IC.alert} Ngưỡng nhắc / nghiệp vụ</h2></div><div class="pad">
      <div class="hint">${IC.info} Các mốc nhắc việc & quy tắc — chỉnh ở đây, không cần sửa code.</div>
      <div class="grid2">
        <div class="field"><label>Nhắc việc sau <span class="opt">(ngày)</span></label><input id="set_overdue_remind_days" type="number" min="1" value="${esc(s.overdue_remind_days ?? 7)}">
          <div class="sub2" style="margin-top:4px">Ở quá số ngày này mà chưa ký hợp đồng, chưa tạm trú hoặc chưa lập phiếu thì nhắc.</div></div>
        <div class="field"><label>Ngưỡng thuê ghép ngắn hạn <span class="opt">(ngày)</span></label><input id="set_shortterm_max_days" type="number" min="1" value="${esc(s.shortterm_max_days ?? 60)}">
          <div class="sub2" style="margin-top:4px">Ở dưới số ngày này là ngắn hạn, chỉ ký phiếu.</div></div>
      </div>
      <div class="grid2">
        <div class="field"><label>Hoàn cọc: báo trước tối thiểu <span class="opt">(ngày)</span></label><input id="set_deposit_notice_min_days" type="number" min="0" value="${esc(s.deposit_notice_min_days ?? 30)}"></div>
        <div class="field"><label>Hệ số phí tháng lẻ mức "nửa" <span class="opt">(từ 0 đến 1, VD: 0.5)</span></label><input id="set_partial_half_factor" type="number" min="0" max="1" step="0.05" value="${esc(s.partial_half_factor ?? 0.5)}"></div>
      </div>
      <div class="grid2">
        <div class="field"><label>HV tự xin trả phòng: xa nhất <span class="opt">(ngày tới)</span></label><input id="set_checkout_max_future_days" type="number" min="1" value="${esc(s.checkout_max_future_days ?? 365)}"></div>
        <div class="field"><label>Trần dung lượng tệp</label>
          <div class="ro-in">${TEP_TOI_DA_MB}MB mỗi tệp <span class="muted">— áp cho bản chụp hợp đồng, ảnh CCCD, tài liệu</span></div></div>
      </div>
      <div class="grid2">
        <div class="field"><label>Báo "xe bỏ gửi" khi vắng liên tiếp <span class="opt">(ngày, dùng cho báo cáo bãi xe)</span></label><input id="set_parking_absent_alert_days" type="number" min="1" value="${esc(s.parking_absent_alert_days ?? 7)}"></div>
        <div class="field"><label>Nhắc nếu an ninh chưa chốt bãi xe sau <span class="opt">(giờ HH:MM)</span></label><input id="set_parking_close_alert_time" inputmode="numeric" maxlength="5" value="${esc(s.parking_close_alert_time || '23:00')}" placeholder="23:00"></div>
      </div>
      <div class="field"><label>Email nhận báo cáo bãi xe mỗi ngày</label><input id="set_parking_report_email" inputmode="email" value="${esc(s.parking_report_email || '')}" placeholder="quanly@esuhai.com, truongbp@esuhai.com">
        <div class="sub2" style="margin-top:4px">Nhiều địa chỉ thì cách nhau dấu phẩy; để trống thì gửi cho mọi quản trị viên có email.</div></div>
      <p class="muted" style="font-size:12px;margin:2px 0 0">${IC.info} Trần giường theo hạng gộp chung ở mục <strong>Đơn giá & quy tắc</strong> (bảng "Cấu hình theo hạng phòng").</p>
    </div></div>

    <div class="panel"><div class="hd"><h2>${IC.receipt} Mã sản phẩm Bravo (đối chiếu doanh thu)</h2></div><div class="pad">
      <div class="field"><label>Loại phí chung</label><input id="set_bravo_fee_type" value="${esc(s.bravo_fee_type || '')}" placeholder="T0704" style="max-width:200px"></div>
      <div class="grid2">
        <div class="field"><label>Phí lưu trú (tiền phòng)</label><input id="set_bravo_room" value="${esc(s.bravo_room || '')}" placeholder="GP00180"></div>
        <div class="field"><label>Phí điện</label><input id="set_bravo_electric" value="${esc(s.bravo_electric || '')}" placeholder="GP00184"></div>
      </div>
      <div class="grid2">
        <div class="field"><label>Phí nước</label><input id="set_bravo_water" value="${esc(s.bravo_water || '')}" placeholder="GP00181"></div>
        <div class="field"><label>Phí dịch vụ chung</label><input id="set_bravo_service" value="${esc(s.bravo_service || '')}" placeholder="GP00183"></div>
      </div>
      <div class="grid2">
        <div class="field"><label>Phí gửi xe</label><input id="set_bravo_parking" value="${esc(s.bravo_parking || '')}" placeholder="GP00182"></div>
        <div class="field"><label>Phí máy giặt</label><input id="set_bravo_washing" value="${esc(s.bravo_washing || '')}" placeholder="GP00197"></div>
      </div>
      <div class="grid2">
        <div class="field"><label>Tiền cọc</label><input id="set_bravo_deposit" value="${esc(s.bravo_deposit || '')}" placeholder="chưa có mã"></div>
        <div></div>
      </div>
    </div></div>
    <div class="set-luu"><span class="muted">Một lần lưu cho cả bốn mục ở trang này.</span><button class="btn pri" data-act="saveSettings">Lưu cài đặt</button></div>
    </div>

    ${grpOpen('coso')}
    <div class="panel"><div class="hd"><h2>${IC.building} Cơ sở ký túc xá</h2><button class="btn sm" data-act="facilityForm">${IC.plus} Thêm cơ sở</button></div>
      <div class="table-wrap"><table><thead><tr><th>Tên</th><th>Địa chỉ</th><th class="num">Số phòng</th><th></th></tr></thead><tbody id="setFacRows">
        ${hangCoSo()}
      </tbody></table></div>
    </div>

    <div class="panel"><div class="hd"><h2>${IC.wifi} Wifi & số trực — hiện ở cổng học viên</h2></div><div class="pad">
      <div class="grid2">
        <div class="field"><label>Tên wifi (SSID)</label><input id="set_wifi_ssid" value="${esc(s.wifi_ssid || '')}" placeholder="VD: KTX-Esuhai"></div>
        <div class="field"><label>Mật khẩu wifi</label><input id="set_wifi_password" value="${esc(s.wifi_password || '')}" placeholder="Để trống thì cổng học viên không hiện mật khẩu"></div>
      </div>
      <div class="grid2">
        <div class="field"><label>An ninh ca ngày — số điện thoại</label><input id="set_security_day_phone" type="tel" inputmode="tel" value="${esc(s.security_day_phone || '')}" placeholder="VD: 0909 123 456"></div>
        <div class="field"><label>An ninh ca đêm — số điện thoại</label><input id="set_security_night_phone" type="tel" inputmode="tel" value="${esc(s.security_night_phone || '')}" placeholder="VD: 0938 123 456"></div>
      </div>
      <div class="grid2">
        <div class="field"><label>Ca ngày bắt đầu <span class="opt">(HH:MM)</span></label><input id="set_security_day_from" inputmode="numeric" maxlength="5" value="${esc(s.security_day_from || '06:00')}" placeholder="06:00"></div>
        <div class="field"><label>Ca ngày kết thúc <span class="opt">(HH:MM)</span></label><input id="set_security_day_to" inputmode="numeric" maxlength="5" value="${esc(s.security_day_to || '18:00')}" placeholder="18:00"></div>
      </div>
      <div class="hint" style="font-size:12.5px">${IC.info}<span>Chỉ khai giờ ca ngày, ca đêm là phần còn lại nên hai ca không trùng nhau.
        Số hotline đặt ở mục <strong>Đơn giá &amp; tính tiền</strong>; mật khẩu wifi <strong>chỉ hiện cho học viên đang ở</strong>.</span></div>
      <button class="btn pri" data-act="saveHocVienInfo">Lưu wifi &amp; số trực</button>
    </div></div>

    <div class="panel"><div class="hd"><h2>${IC.armchair} Tài sản / trang thiết bị trong phòng</h2><button class="btn sm" data-act="assetForm">${IC.plus} Thêm tài sản</button></div>
      <div class="table-wrap"><table><thead><tr><th>Tên tài sản</th><th>Loại</th><th>ĐVT</th><th class="num">SL</th><th class="num">Phí bồi hoàn (đ)</th><th></th></tr></thead><tbody id="setAssetRows">
        ${hangTaiSan()}
      </tbody></table></div>
      <div class="pad muted" style="font-size:12.5px">${IC.bulb} Phí bồi hoàn dùng để khấu trừ vào cọc khi học viên trả phòng (nếu tài sản hư/mất/không vệ sinh).</div>
    </div>
    </div>

    ${grpOpen('gioithieu')}
    <div class="panel"><div class="hd"><h2>${IC.filePen} Nội dung trang giới thiệu</h2><a class="btn sm" href="/dang-ky" target="_blank">Xem trang</a></div><div class="pad">
      <div class="hint">${IC.info} Chỉnh tiêu đề &amp; mô tả từng mục ở trang đăng ký công khai. Để trống sẽ dùng nội dung mặc định.</div>
      ${INTRO_FIELDS.map(([k, label, t]) => `<div class="field"><label>${label}</label>${t === 'ta' ? `<textarea id="set_${k}" rows="2">${esc(s[k] || '')}</textarea>` : `<input id="set_${k}" value="${esc(s[k] || '')}">`}</div>`).join('')}
      <button class="btn pri" data-act="saveIntro">Lưu nội dung</button>
    </div></div>

    <div class="panel"><div class="hd"><h2>${IC.building} Ảnh khu nội trú (trang giới thiệu)</h2></div><div class="pad">
      <div class="hint">${IC.info} Ảnh hiển thị ở <strong>trang đăng ký công khai</strong> cho học viên xem. Chọn ảnh từ máy — lưu ngay, <strong>không cần sửa code</strong>. Nên dùng ảnh ngang, dung lượng < 1MB để tải nhanh.</div>
      <div class="media-grid">
        ${INTRO_MEDIA.map(([key, label]) => `<div class="media-slot">
          <div class="media-thumb"><img src="/api/public/image/${key}?t=${Date.now()}" alt="" data-err="onImgFallback"><div class="media-empty" style="display:none">${IC.building}<span>Chưa có ảnh</span></div></div>
          <div class="media-info">${key === 'hero' ? `<strong>${label}</strong><div class="muted" style="font-size:11px">Ảnh nền — không có nhãn</div>` : `<label style="font-size:11px;color:var(--muted);font-weight:600">Nhãn hiển thị</label><input id="set_imgcap_${key}" value="${esc(s['imgcap_' + key] || label)}" placeholder="VD: ${esc(label)}">`}</div>
          <div class="rowbtns">
            <label class="btn sm">${IC.download} Chọn ảnh<input type="file" accept="image/*" style="display:none" data-change="onIntroMedia" data-mkey="${key}"></label>
            <button class="btn sm ghost" title="Xóa ảnh" data-act="removeIntroMedia" data-args='["${key}"]'>${IC.trash}</button>
          </div>
        </div>`).join('')}
      </div>
      <button class="btn pri" style="margin-top:14px" data-act="saveImgCaptions">Lưu nhãn ảnh</button>
    </div></div>
    </div>

    ${grpOpen('vipham')}
    <div class="panel"><div class="hd"><h2>${IC.alert} Loại vi phạm / nhắc nhở</h2><button class="btn sm" data-act="vtypeForm">${IC.plus} Thêm loại</button></div>
      <div class="table-wrap"><table><thead><tr><th>Tên loại vi phạm</th><th>Mức độ</th><th></th></tr></thead><tbody id="setVtypeRows">
        ${hangLoaiVP()}
      </tbody></table></div>
      <div class="pad muted" style="font-size:12.5px">${IC.bulb} Dùng khi ghi nhận vi phạm cho học viên. Đủ số lần quy định (đặt ở nhóm <strong>Email (SMTP)</strong>), hệ thống gửi email nhà trường.</div>
    </div>

    ${rulesDocBlock()}
    </div>

    ${grpOpen('email')}
    <div class="panel"><div class="hd"><h2>${IC.inbox} Nhà trường & Email (SMTP)</h2></div><div class="pad">
      <div class="grid2">
        <div class="field"><label>Tên nhà trường</label><input id="set_school_name" value="${esc(s.school_name || '')}" placeholder="VD: Trường Nhật ngữ …"></div>
        <div class="field"><label>Email nhà trường <span class="opt">(nhận thông báo vi phạm)</span></label><input id="set_school_email" type="email" inputmode="email" value="${esc(s.school_email || '')}" placeholder="daotao@truong.edu.vn"></div>
      </div>
      <div class="field"><label>Gửi email khi vi phạm đủ <span class="opt">(số lần)</span></label><input id="set_violation_mail_threshold" type="number" min="1" value="${esc(s.violation_mail_threshold || 3)}" style="max-width:120px"></div>
      <div class="hint">${IC.info} Điền cấu hình SMTP để hệ thống tự gửi email. Gmail: máy chủ <strong>smtp.gmail.com</strong>, cổng <strong>587</strong>, bảo mật <strong>STARTTLS</strong>, mật khẩu là <strong>App Password</strong> (không phải mật khẩu đăng nhập Gmail).</div>
      <div class="grid2">
        <div class="field"><label>Máy chủ SMTP</label><input id="set_smtp_host" value="${esc(s.smtp_host || '')}" placeholder="smtp.gmail.com"></div>
        <div class="field"><label>Cổng</label><input id="set_smtp_port" inputmode="numeric" value="${esc(s.smtp_port || '587')}" placeholder="587"></div>
      </div>
      <div class="grid2">
        <div class="field"><label>Tài khoản</label><input id="set_smtp_user" value="${esc(s.smtp_user || '')}" placeholder="email gửi đi"></div>
        <div class="field"><label>Mật khẩu (App Password) ${s.smtp_pass_set ? '<span class="badge green" style="font-size:10px">Đã lưu</span>' : ''}</label><input id="set_smtp_pass" type="password" value="" placeholder="${s.smtp_pass_set ? '•••••• (để trống nếu giữ nguyên)' : 'Nhập App Password'}"></div>
      </div>
      <div class="grid2">
        <div class="field"><label>Tên người gửi</label><input id="set_smtp_from" value="${esc(s.smtp_from || '')}" placeholder="Ban Quản lý KTX"></div>
        <div class="field"><label>Bảo mật</label><select id="set_smtp_secure"><option value="false" ${s.smtp_secure !== 'true' ? 'selected' : ''}>STARTTLS (cổng 587)</option><option value="true" ${s.smtp_secure === 'true' ? 'selected' : ''}>SSL/TLS (cổng 465)</option></select></div>
      </div>
      <div class="hint" style="font-size:12px">${IC.lock} Để trống ô mật khẩu khi lưu là giữ nguyên mật khẩu đã lưu.</div>
      <div class="rowbtns" style="margin-top:6px">
        <button class="btn pri" data-act="saveMailSettings">Lưu cấu hình email</button>
        <button class="btn" id="smtpTestBtn" data-act="testSmtpConnection">${IC.mail} Kiểm tra kết nối</button>
        <span id="smtpTestResult" class="muted" style="font-size:12.5px;align-self:center"></span>
      </div>
    </div></div>
    </div>

    ${grpOpen('dangnhap')}
    <div class="panel"><div class="hd"><h2>${IC.shield} Đăng nhập bằng tài khoản Microsoft (SSO)</h2>
      <span class="muted" id="ssoStateBadge" style="font-size:12px">${ssoOn ? '<span class="badge green">Đang bật</span>' : '<span class="badge gray">Đang tắt</span>'}</span></div><div class="pad">
      <div class="hint">${IC.info} Lấy thông số ở <strong>Azure Portal → Microsoft Entra ID → App registrations</strong>; Redirect URI khai
        <code>${esc(location.origin)}/api/auth/sso/callback</code>, quyền <code>openid profile email</code>.
        Điền đủ Tenant ID và Client ID là nút "Đăng nhập bằng Microsoft" hiện ở màn đăng nhập.</div>
      <div class="hint" style="font-size:12px" title="AZURE_TENANT_ID, AZURE_CLIENT_ID, AZURE_CLIENT_SECRET">${IC.lock} Cấu hình đặt sẵn trên máy chủ (biến môi trường) được ưu tiên hơn các ô bên dưới.
        ${s.sso_from_env ? '<strong>Máy chủ này đang dùng Tenant ID và Client ID đặt sẵn</strong> — hai ô đó để trống cũng được.' : ''}</div>
      <div class="grid2">
        <div class="field"><label>Bật đăng nhập Microsoft</label><select id="set_sso_enabled">
          <option value="false" ${s.sso_enabled === 'false' ? 'selected' : ''}>Tắt</option>
          <option value="true" ${s.sso_enabled !== 'false' ? 'selected' : ''}>Bật (tự động khi đủ tham số)</option>
        </select></div>
        <div class="field"><label>Chỉ nhận email thuộc tên miền <span class="opt">(cách nhau dấu phẩy — để trống = mọi email trong tenant)</span></label>
          <input id="set_sso_allowed_domains" value="${esc(s.sso_allowed_domains || '')}" placeholder="esuhai.com, esuhai.vn"></div>
      </div>
      <div class="grid2">
        <div class="field"><label>Tenant ID (Directory ID)</label><input id="set_sso_tenant_id" value="${esc(s.sso_tenant_id || '')}" placeholder="VD: 72f988bf-86f1-41af-91ab-…"></div>
        <div class="field"><label>Client ID (Application ID)</label><input id="set_sso_client_id" value="${esc(s.sso_client_id || '')}" placeholder="VD: 11111111-2222-3333-…"></div>
      </div>
      <div class="field"><label>Client Secret <span class="opt">(tuỳ chọn)</span> ${s.sso_client_secret_set ? '<span class="badge green" style="font-size:10px">Đã lưu</span>' : ''}</label>
        <input id="set_sso_client_secret" type="password" value="" placeholder="${s.sso_client_secret_set ? '•••••• (để trống nếu giữ nguyên)' : 'Để trống nếu app bật public client flows'}"></div>
      <div class="hint" style="font-size:12px">${IC.lock} Để trống khi lưu là giữ nguyên secret đã lưu.
        Có thể bỏ hẳn secret nếu app trên Azure bật <strong>"Allow public client flows"</strong>, nhưng kém an toàn hơn.</div>
      <div class="rowbtns" style="margin-top:6px"><button class="btn pri" data-act="saveSsoSettings">Lưu cấu hình Microsoft</button></div>
    </div></div>
    </div>

    ${grpOpen('nguoidung')}
    <div class="panel" id="pendingPanel"><div class="hd"><h2>${IC.clock} Chờ duyệt (<span id="pendCount">…</span>)</h2>
      <span class="muted" style="font-size:12px">Người mới đăng nhập Microsoft lần đầu</span></div>
      <div class="pad hint" style="margin:0 14px 10px">${IC.info} Người mới bấm <em>“Đăng nhập bằng tài khoản Microsoft”</em> lần đầu sẽ nằm ở đây; bấm <strong>Duyệt</strong>
        rồi chọn <strong>nhân viên</strong> (gán vai, cơ sở) hoặc <strong>học viên</strong> (ghép hồ sơ, chưa có thì tạo mới).
        Học viên có <strong>Email công ty</strong> trong hồ sơ thì vào thẳng, không qua bảng này.</div>
      <div class="table-wrap"><table><thead><tr><th>Tên đăng nhập / Email</th><th>Họ tên</th><th>Đăng nhập lần đầu</th><th></th></tr></thead>
        <tbody id="pendRows"><tr><td colspan="4"><div class="spinner"></div></td></tr></tbody></table></div>
    </div>

    <div class="panel" id="usersPanel"><div class="hd"><h2>${IC.shield} Nhân viên & phân quyền</h2>
      <span class="muted" style="font-size:12px">Đăng nhập bằng Microsoft — không tạo tay</span></div>
      <div class="pad hint" style="margin:0 14px 10px">${IC.lock} Tài khoản <strong>quản trị khởi tạo</strong> vẫn đăng nhập bằng mật khẩu, để vào được khi Microsoft trục trặc.
        Tài khoản học viên nằm ở bảng <em>“Tài khoản học viên”</em> bên dưới.</div>
      <div class="table-wrap"><table><thead><tr><th>Tên đăng nhập</th><th>Họ tên</th><th>Vai trò</th><th>Cơ sở</th><th></th></tr></thead>
        <tbody id="usrRows"><tr><td colspan="5"><div class="spinner"></div></td></tr></tbody></table></div>
      <div class="pad muted" style="font-size:12.5px">${IC.bulb} <strong>Quản trị viên</strong> có toàn quyền; <strong>nhân viên</strong> chỉ làm nghiệp vụ (Học viên, Phòng, Xe, Nhận/trả phòng, Tiền phòng, Tiếp nhận &amp; Hỗ trợ), mọi thao tác đều ghi vào Nhật ký.
        Đổi vai hoặc khoá tài khoản ở đây thì người đó bị đăng xuất ngay.</div>
    </div>

    <div class="panel" id="stuAccPanel"><div class="hd"><h2>${IC.users} Tài khoản học viên (<span id="stuAccCount">…</span>)</h2>
      <div class="search"><span class="i">${IC.search}</span><input id="stuAccSearch" placeholder="Tìm tên, mã HV, tên đăng nhập, phòng…"></div>
    </div>
      <div class="table-wrap"><table><thead><tr><th>Tên đăng nhập</th><th>Học viên</th><th>Phòng</th><th>Mã pháp nhân</th><th>Trạng thái</th><th></th></tr></thead>
        <tbody id="stuAccRows"><tr><td colspan="6"><div class="spinner"></div></td></tr></tbody></table></div>
      <div class="pad muted" style="font-size:12.5px">${IC.bulb} Ở đây đặt lại mật khẩu, thu hồi phiên, khoá hoặc đổi về tài khoản nhân viên.
        <strong>Tạo</strong> tài khoản làm ở <a href="#" data-act="adminGo" data-args='["students"]'>hồ sơ học viên</a>.</div>
    </div>

    <div class="panel"><div class="hd"><h2>${IC.key} Tài khoản của bạn</h2></div><div class="pad">
      ${dungMatKhau()
        ? `<button class="btn" data-act="changePwd">${IC.key} Đổi mật khẩu</button>`
        : `<div class="muted">${IC.shield} Bạn đăng nhập bằng <strong>tài khoản Microsoft</strong> — mật khẩu do Microsoft quản lý, đổi ở trang tài khoản Microsoft của bạn.</div>`}
      <div class="rowbtns" style="margin-top:12px"><button class="btn ghost" data-act="logoutMoiThietBi">${IC.logOut} Thoát khỏi mọi thiết bị</button></div>
      <div class="hint">${IC.shield} Nút <strong>Đăng xuất</strong> ở thanh bên chỉ thoát máy đang dùng. Nút này thu hồi mọi phiên
        trên mọi thiết bị — dùng khi nghi lộ mật khẩu hoặc quên đăng xuất ở máy khác.</div>
    </div></div>
    </div>

    ${grpOpen('hethong')}
    ${dataHealthBlock()}
    </div>`;
  loadAdminUsers();
  loadStudentAccounts();
  refreshRulesDocStatus();
  loadDataHealth();
  chupCaiDat();
  syncFilterUrl(); // nhóm đang mở lên URL (?tab=) — deep-link/F5 vào đúng nhóm
}
// Mốc giá trị các ô Cài đặt lúc vẽ màn: rời màn khi còn ô gõ dở chưa lưu thì hỏi, như form trong modal.
let _caiDatMoc = null;
const _oCaiDat = () => [...document.querySelectorAll('#content [id^="set_"]')].filter(e => e.type !== 'file');
const _giaTriO = e => (e.type === 'checkbox' ? String(e.checked) : e.value);
function chupCaiDat() { _caiDatMoc = new Map(_oCaiDat().map(e => [e.id, _giaTriO(e)])); }
// Lưu xong một nhóm: chỉ dời mốc của các ô vừa lưu — ô gõ dở ở panel khác vẫn tính là chưa lưu.
function datMocCaiDat(keys) {
  if (!_caiDatMoc) return;
  keys.forEach(k => { const e = el('set_' + k); if (e) _caiDatMoc.set(e.id, _giaTriO(e)); });
}
function caiDatDangDo() {
  if (ST.view !== 'settings' || !_caiDatMoc) return false;
  return _oCaiDat().some(e => _caiDatMoc.has(e.id) && _caiDatMoc.get(e.id) !== _giaTriO(e));
}
// Bảng trong Cài đặt: thêm/sửa/xoá xong chỉ vẽ lại đúng bảng đó, không vẽ lại cả màn (mất chữ đang gõ ở panel khác).
function veLaiBangCaiDat(id, hang) { const o = el(id); if (o) o.innerHTML = hang(); }
function hangCoSo() {
  return ST.facilities.map(f => `<tr><td><strong>${esc(f.name)}</strong></td><td class="muted">${esc(f.address || '')}</td><td class="num">${f.room_count}</td>
    <td class="num"><div class="rowbtns" style="justify-content:flex-end"><button class="btn sm ghost" title="Sửa cơ sở" data-act="facilityForm" data-args='[${f.id}]'>${IC.pencil}</button><button class="btn sm ghost" title="Xóa cơ sở" data-act="delFacility" data-args='[${f.id}]'>${IC.trash}</button></div></td></tr>`).join('')
    || `<tr><td colspan="4" class="muted">${trongChuaCo('cơ sở nào')}</td></tr>`;
}
function hangTaiSan() {
  return ST.assets.map(a => `<tr>
    <td><strong>${esc(a.name)}</strong></td>
    <td>${a.category === 'person' ? '<span class="badge blue">Theo người</span>' : '<span class="badge gray">Cố định</span>'}</td>
    <td>${esc(a.unit)}</td><td class="num">${a.quantity}</td><td class="num">${a.fee ? moneyN(a.fee) : '<span class="muted">—</span>'}</td>
    <td class="num"><div class="rowbtns" style="justify-content:flex-end"><button class="btn sm ghost" title="Sửa tài sản" data-act="assetForm" data-args='[${a.id}]'>${IC.pencil}</button><button class="btn sm ghost" data-act="delAsset" data-args='[${a.id}]' title="Xóa tài sản">${IC.trash}</button></div></td>
  </tr>`).join('') || `<tr><td colspan="6" class="muted">${trongChuaCo('tài sản nào')}</td></tr>`;
}
function hangLoaiVP() {
  return (ST.vtypes || []).map(t => `<tr>
    <td><strong>${esc(t.name)}</strong>${t.active === false ? ' <span class="badge gray">Ẩn</span>' : ''}</td>
    <td>${vioSevBadge(t.severity)}</td>
    <td class="num"><div class="rowbtns" style="justify-content:flex-end"><button class="btn sm ghost" title="Sửa loại vi phạm" data-act="vtypeForm" data-args='[${t.id}]'>${IC.pencil}</button><button class="btn sm ghost" data-act="delVtype" data-args='[${t.id}]' title="Xóa loại vi phạm">${IC.trash}</button></div></td>
  </tr>`).join('') || `<tr><td colspan="3" class="muted">${trongChuaCo('loại vi phạm nào')}</td></tr>`;
}
// Ảnh trang giới thiệu: tải/xoá xong chỉ nạp lại đúng ô ảnh đó.
function veLaiAnhGioiThieu(key) {
  const inp = document.querySelector(`#content input[data-mkey="${key}"]`);
  const o = inp && inp.closest('.media-slot');
  if (!o) return;
  inp.value = '';
  const img = o.querySelector('.media-thumb img'), rong = o.querySelector('.media-empty');
  if (rong) rong.style.display = 'none';
  if (img) { img.style.display = ''; img.src = `/api/public/image/${key}?t=${Date.now()}`; }
}
// Menu Cài đặt: đổi nhóm đang hiện, KHÔNG vẽ lại (giữ ảnh đã tải, không chạy lại loadAdminUsers/loadDataHealth).
function settingsGo(t) {
  settingsTab = t;
  document.querySelectorAll('#content .set-group').forEach(g => { g.hidden = g.dataset.setgroup !== t; });
  document.querySelectorAll('#content .set-nav button').forEach(b => {
    b.classList.toggle('pri', b.dataset.tab === t);
    b.setAttribute('aria-pressed', b.dataset.tab === t);
  });
  window.scrollTo({ top: 0 });
  syncFilterUrl(); // KHÔNG vẽ lại viewSettings -> phải tự đồng bộ URL ở đây
}
// Bấm thông báo "N tài khoản Microsoft chờ duyệt" -> vào Cài đặt và CUỘN THẲNG tới bảng Chờ duyệt —
// đó mới là việc đang gọi; bảng nhân viên bên dưới chỉ để tra cứu.
function gotoLoaiViPham() { settingsTab = 'vipham'; adminGo('settings'); }
function gotoUsers() {
  settingsTab = 'nguoidung'; // mục Người dùng nay là nhóm riêng
  adminGo('settings');
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const p = el('pendingPanel') || el('usersPanel'); if (!p) return;
    p.scrollIntoView({ behavior: 'smooth', block: 'start' });
    p.classList.add('flash'); setTimeout(() => p.classList.remove('flash'), 1600);
  }));
}
/* ---------- Quản lý tài khoản nhân viên (chỉ quản trị) ---------- */
async function loadAdminUsers() {
  const box = el('usrRows'); if (!box) return;
  let users = [];
  try { users = await API.adminUsers(); }
  catch (e) {
    // Một lời gọi nạp cả hai bảng -> hỏng thì báo ở cả hai, không để bảng Chờ duyệt quay spinner mãi.
    const loi = n => `<tr><td colspan="${n}" class="muted" title="${esc(e.message || '')}">Không tải được danh sách.
      <button class="btn sm" style="margin-left:8px" data-act="loadAdminUsers">${IC.refresh} Thử lại</button></td></tr>`;
    box.innerHTML = loi(5);
    if (el('pendRows')) el('pendRows').innerHTML = loi(4);
    if (el('pendCount')) el('pendCount').textContent = '—';
    return;
  }
  const me = Auth.user.id;
  // Chờ duyệt tách hẳn sang bảng riêng: nó là VIỆC PHẢI LÀM, còn bảng nhân viên là danh sách để tra
  // cứu. Trộn chung thì người mới nằm lẫn giữa vài chục dòng đã duyệt, dễ bỏ sót — mà họ đang đứng
  // ngoài cổng chờ. Tài khoản đã KHOÁ không tính là chờ duyệt: mở khoá mới là việc của bảng kia.
  const cho = u => u.approved === false && !u.locked;
  veBangChoDuyet(users.filter(cho));
  box.innerHTML = users.filter(u => !cho(u)).map(u => {
    const [rl, rc] = ROLE_LABEL[u.role] || [u.role, 'gray'];
    const khoa = !!u.locked; // đã KHOÁ (không đăng nhập được) — vẫn giữ dữ liệu, mở lại được
    if (khoa) return `<tr style="background:var(--bg2);opacity:.75">
      <td><strong style="text-decoration:line-through">${esc(u.username)}</strong>
        ${u.email ? `<div class="muted" style="font-size:11px">${esc(u.email)}</div>` : ''}</td>
      <td>${esc(u.full_name || '—')}</td>
      <td><span class="badge red" title="Bị khoá: không đăng nhập được. Dữ liệu và nhật ký vẫn còn.">${IC.lock} Đã khoá</span></td>
      <td>${u.facility_id ? esc(u.facility_name || facilityName(u.facility_id)) : '<span class="badge gray">Tất cả</span>'}</td>
      <td class="num"><div class="rowbtns" style="justify-content:flex-end">
        <button class="btn sm green" title="Cho đăng nhập lại" data-act="unlockUserRow" data-args='[${u.id}]' data-uname="${esc(u.username)}">${IC.undo} Mở khoá</button>
      </div></td></tr>`;
    return `<tr>
      <td><strong>${esc(u.username)}</strong>${u.id === me ? ' <span class="badge amber" style="font-size:10px">Bạn</span>' : ''}
        ${u.auth_provider && u.auth_provider !== 'local' ? `<span class="badge blue" style="font-size:10px" title="Đăng nhập bằng Microsoft">${esc(u.auth_provider === 'sso' ? 'Microsoft' : 'Mật khẩu + Microsoft')}</span>` : ''}
        ${u.email ? `<div class="muted" style="font-size:11px">${esc(u.email)}</div>` : ''}</td>
      <td>${esc(u.full_name || '—')}</td>
      <td><span class="badge ${rc}">${rl}</span>
        ${u.student_id ? `<div style="margin-top:3px"><span class="badge ${u.student_deleted ? 'red' : 'green'}" style="font-size:10px" title="${u.student_deleted ? 'Hồ sơ thuê phòng đã bị khoá — nên gỡ liên kết (bấm Sửa)' : 'Nhân viên ở KTX — chuyển được sang cổng học viên'}">${IC.home} Ở KTX${u.student_deleted ? ' · hồ sơ đã khoá' : ''}</span>
          <div class="muted" style="font-size:11px">${esc((u.student_code ? u.student_code + ' · ' : '') + (u.student_room || 'chưa xếp phòng'))}</div></div>` : ''}</td>
      <td>${u.facility_id ? esc(u.facility_name || facilityName(u.facility_id)) : '<span class="badge gray" title="Điều hành — thấy tất cả cơ sở">Tất cả</span>'}</td>
      <td class="num"><div class="rowbtns" style="justify-content:flex-end">
        <button class="btn sm ghost" title="Sửa tài khoản" data-act="userForm" data-args='[${u.id}]'>${IC.pencil}</button>
        ${u.auth_provider === 'sso' ? '' : `<button class="btn sm" title="Chỉ áp dụng cho tài khoản còn dùng mật khẩu" data-act="resetUserPwForm" data-args='[${u.id}]'>${IC.key} Mật khẩu</button>`}
        ${u.id === me ? '' : `<button class="btn sm ghost" title="Khoá tài khoản — chặn đăng nhập, không xoá dữ liệu" data-act="delUserRow" data-args='[${u.id}]' data-uname="${esc(u.username)}">${IC.lock} Khoá</button>`}
      </div></td>
    </tr>`;
  }).join('') || '<tr><td colspan="5" class="muted">Chưa có tài khoản.</td></tr>';
  window._usrCache = users;
}
// Bảng CHỜ DUYỆT — việc phải làm, để riêng và đặt trên cùng.
function veBangChoDuyet(ds) {
  const box = el('pendRows'); if (!box) return;
  const dem = el('pendCount'); if (dem) dem.textContent = ds.length;
  if (!ds.length) {
    box.innerHTML = `<tr><td colspan="4" class="muted" style="padding:14px">${IC.check} Không có tài khoản chờ duyệt.</td></tr>`;
    return;
  }
  box.innerHTML = ds.map(u => `<tr style="background:var(--bg2)">
    <td><strong>${esc(u.username)}</strong>
      ${u.email && u.email !== u.username ? `<div class="muted" style="font-size:11px">${esc(u.email)}</div>` : ''}</td>
    <td>${esc(u.full_name || '—')}</td>
    <td class="muted" style="font-size:12px">${esc(fmtDT(u.created_at))}</td>
    <td class="num"><div class="rowbtns" style="justify-content:flex-end">
      <button class="btn sm pri" data-act="duyetTaiKhoanForm" data-args='[${u.id}]'>Duyệt</button>
      <button class="btn sm ghost" title="Không phải người của mình — khoá lại, chặn đăng nhập" data-act="delUserRow" data-args='[${u.id}]' data-uname="${esc(u.username)}">${IC.lock} Khoá</button>
    </div></td></tr>`).join('');
}
/* ---------- DUYỆT tài khoản chờ (SSO tự tạo) ----------
   Tách khỏi userForm vì hai nhánh khác hẳn nhau về BẢN CHẤT, không chỉ khác giá trị vai:
   · nhân viên -> gán vai + cơ sở (PUT /admin/users/:id, y như cũ)
   · học viên  -> GHÉP HỒ SƠ. Vai 'student' mà thiếu users.student_id là tài khoản rỗng: đăng nhập
     được nhưng không phòng, không hoá đơn, không gì — nên ở đây bắt chọn hồ sơ, chưa có thì tạo. */
let _apHV = [], _apGY = []; // hồ sơ (bản gốc để lọc tại chỗ) + gợi ý khớp của tài khoản đang duyệt
const apChuan = s => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
// Gợi ý hồ sơ khớp với tài khoản đang duyệt. Hai dấu hiệu, xếp theo độ chắc:
//   3 · mã học viên TRÙNG phần trước @ của email (hồ sơ "DNA123456" ↔ DNA123456@kaizen.edu.vn)
//   2 · họ tên trùng (không phân biệt hoa/thường)
//   1 · mã gần trùng email (bên này là tiền tố của bên kia) — yếu nhất, để cuối
// Chỉ GỢI Ý, không tự chọn: ghép nhầm là học viên nhìn thấy dữ liệu của người khác.
function apGoiY(u, list) {
  const local = apChuan(String(u.email || u.username || '').split('@')[0]);
  const ten = apChuan(u.full_name);
  const out = [];
  list.forEach(s => {
    const ma = apChuan(s.code), tenHS = apChuan(s.name);
    if (ma && local && ma === local) out.push({ s, vi: 'mã trùng email', w: 3 });
    else if (ten && tenHS && ten === tenHS) out.push({ s, vi: 'họ tên trùng', w: 2 });
    else if (ma && local && ma.length >= 4 && (local.startsWith(ma) || ma.startsWith(local))) out.push({ s, vi: 'mã gần trùng email', w: 1 });
  });
  return out.sort((a, b) => b.w - a.w).slice(0, 5);
}
// MỘT ô duy nhất: gõ để lọc, danh sách ngay dưới, bấm một dòng là chọn. Trước đây tách ô tìm riêng
// với ô danh sách riêng — hai thứ cho cùng một việc, admin phải nhìn hai chỗ.
function apDongHV(s, vi) {
  return `<button type="button" class="btn sm ghost" data-act="apChonHV" data-args='[${s.id}]'
    style="display:block;width:100%;text-align:left;border:0;border-bottom:1px solid var(--line);border-radius:0">
    ${esc((s.code ? s.code + ' — ' : '') + (s.name || ''))}${vi ? ` <span class="badge green" style="font-size:10px">${vi}</span>` : ''}${s.phone ? ` <span class="muted" style="font-size:11px">· ${esc(s.phone)}</span>` : ''}
  </button>`;
}
function apFilterHV() {
  const box = el('ap_hvbox'), dem = el('ap_hvcount'), sid = +el('ap_hvid').value;
  if (sid) { // đã chọn -> thu gọn còn một dòng, khỏi phải cuộn qua danh sách nữa
    const s = _apHV.find(x => x.id === sid) || {};
    box.innerHTML = `<div style="padding:10px;display:flex;justify-content:space-between;align-items:center;gap:8px">
      <strong>${esc((s.code ? s.code + ' — ' : '') + (s.name || ''))}</strong>
      <button type="button" class="btn sm" data-act="apBoChonHV">Bỏ chọn</button></div>`;
    dem.textContent = 'Đã chọn hồ sơ này. Bấm "Bỏ chọn" để tìm lại.';
    apToggle();
    return;
  }
  const q = apChuan(el('ap_hvq').value);
  const ds = q ? _apHV.filter(s => apChuan((s.code || '') + ' ' + (s.name || '') + ' ' + (s.phone || '')).includes(q)) : _apHV;
  // Chưa gõ gì thì đẩy gợi ý lên đầu; gõ rồi thì người dùng đang tự tìm, không chen ngang nữa.
  const gy = q ? [] : _apGY;
  const idGY = new Set(gy.map(g => g.s.id));
  const conLai = gy.length ? ds.filter(s => !idGY.has(s.id)) : ds;
  const nhan = t => `<div class="muted" style="padding:6px 10px;font-size:11px;background:var(--bg2)">${t}</div>`;
  box.innerHTML =
    (gy.length ? nhan(`${IC.bulb} Có thể là những hồ sơ này`) + gy.map(g => apDongHV(g.s, g.vi)).join('') + nhan('Tất cả hồ sơ') : '') +
    (conLai.length ? conLai.map(s => apDongHV(s)).join('')
      : `<div class="muted" style="padding:10px">${q ? trongKhongKhop('hồ sơ') : trongChuaCo('hồ sơ nào')}${el('ap_new') ? ' Để trống thì app tạo hồ sơ mới bằng thông tin bên dưới.' : ''}</div>`);
  dem.textContent = q ? `${ds.length}/${_apHV.length} hồ sơ khớp` : `${_apHV.length} hồ sơ`;
  apToggle();
}
function apChonHV(sid) { el('ap_hvid').value = sid; el('ap_hvq').value = ''; apFilterHV(); }
function apBoChonHV() { el('ap_hvid').value = ''; apFilterHV(); }
// Tên phải KHÁC approveForm của app-requests-checkin.js: classic script dùng chung một scope, file này
// nạp sau nên trùng tên là đè mất hàm kia — nút "Thêm vào phòng" im lặng không phản ứng.
function duyetTaiKhoanForm(id, mode) {
  const u = (window._usrCache || []).find(x => x.id === id);
  if (!u) return;
  // mode 'hocvien': tài khoản đã LỠ gán vai nhân viên — chỉ còn một việc là ghép hồ sơ học viên.
  // Máy chủ (approve-student) nhận mọi vai trừ admin; đổi vai xong tự thu hồi vé đăng nhập cũ.
  const chuyen = mode === 'hocvien';
  const hv = (ST.students || []).slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'vi'));
  _apHV = hv;
  _apGY = apGoiY(u, hv);
  openModal(`
    <div class="mh"><h3>${chuyen ? 'Chuyển sang học viên' : 'Duyệt tài khoản'}</h3><button class="x" aria-label="Đóng" data-act="modalBack">×</button></div>
    <div class="mb">
      ${chuyen ? `<div class="bang-tin">${IC.info} Tài khoản <strong>${esc(u.username)}</strong> đang là <strong>nhân viên</strong>.
        Chuyển sang học viên là <strong>ghép hồ sơ</strong> bên dưới; vai nhân viên bị gỡ, phiên đăng nhập cũ bị thu hồi ngay.
        <br><strong>${esc(u.full_name || '—')}</strong> · ${esc(u.email || u.username)}</div>`
    : `<div class="bang-tin">${IC.info} Tài khoản này do <strong>đăng nhập Microsoft</strong> tự tạo — app chưa biết là ai.
        <br><strong>${esc(u.full_name || '—')}</strong> · ${esc(u.email || u.username)}</div>`}
      <div class="field" ${chuyen ? 'hidden' : ''}><label>Người này là ${SAO}</label><select id="ap_kind" data-change="apToggle">
        <option value="staff">Nhân viên</option>
        <option value="student" ${chuyen ? 'selected' : ''}>Học viên</option>
      </select></div>
      <div id="ap_staff">
        <div class="field"><label>Vai trò</label><select id="ap_role">
          <option value="staff">Nhân viên — thao tác nghiệp vụ</option>
          <option value="maintenance">An ninh / Bảo trì — bàn giao phòng, bãi xe, sửa chữa</option>
          <option value="secretary">Thư ký — chỉ xem hồ sơ lưu trữ</option>
          <option value="teacher">Giáo viên ProSkills — chỉ xem trực nhật & vi phạm</option>
          <option value="admin">Quản trị viên — toàn quyền</option>
        </select></div>
        <div class="field"><label>Cơ sở phụ trách</label><select id="ap_facility">
          <option value="">Tất cả cơ sở (điều hành)</option>
          ${(ST.facilities || []).map(f => `<option value="${f.id}">${esc(f.name)}</option>`).join('')}
        </select></div>
      </div>
      <div id="ap_student" hidden>
        <div class="field"><label>Hồ sơ học viên <span class="opt">(gõ để tìm theo mã, họ tên hoặc SĐT — bấm một dòng để chọn)</span></label>
          <input id="ap_hvq" data-input="apFilterHV" placeholder="Gõ vài chữ: TXCC-S2509… hoặc Nguyễn Văn A" autocomplete="off">
          <input type="hidden" id="ap_hvid" value="">
          <div id="ap_hvbox" style="max-height:220px;overflow:auto;border:1px solid var(--line);border-radius:10px;margin-top:6px"></div>
          <div class="sub2" id="ap_hvcount" style="margin-top:4px"></div></div>
        <div id="ap_new">
          <div class="grid2">
            <div class="field"><label>Họ tên ${SAO}</label><input id="ap_name" value="${esc(u.full_name || '')}" placeholder="Nguyễn Văn A" data-change="onTenChuan"></div>
            <div class="field"><label>Mã học viên</label><input id="ap_code" placeholder="TXTS-S25…"></div>
          </div>
          <div class="grid2">
            <div class="field"><label>Giới tính ${SAO}</label><select id="ap_gender"><option value="">— Chọn giới tính —</option><option value="male">Nam</option><option value="female">Nữ</option></select></div>
            <div class="field"><label>Số điện thoại</label><input id="ap_phone" type="tel" inputmode="tel" placeholder="09…"></div>
          </div>
          <div class="field"><label>Lớp</label><input id="ap_class" placeholder="Esu684"></div>
          <div class="hint" style="font-size:12px">${IC.info} Hồ sơ mới để <strong>trống phòng và ngày vào</strong> — duyệt tài khoản không phải là nhận phòng. Xếp phòng ở màn Học viên sau, lúc đó mới phát sinh tiền.</div>
        </div>
        <div class="hint" style="font-size:12px">${IC.lock} Email <strong>${esc(u.email || '—')}</strong> sẽ được ghi vào hồ sơ (nếu hồ sơ chưa có), lần sau học viên đăng nhập Microsoft là vào thẳng, khỏi qua đây.</div>
      </div>
    </div>
    <div class="mf"><button class="btn" data-act="modalBack">Hủy</button><button class="btn pri" data-act="saveApprove" data-args='[${id}]'>${chuyen ? 'Chuyển sang học viên' : 'Duyệt'}</button></div>`);
  apFilterHV(); // vẽ danh sách hồ sơ lần đầu (gợi ý lên trước) — modal vừa dựng xong nên el() có DOM
}
function apToggle() {
  const k = el('ap_kind'); if (!k) return; // userForm tái dùng bộ chọn hồ sơ nhưng không có cặp nhánh NV/HV
  const la = k.value;
  el('ap_staff').hidden = la !== 'staff';
  el('ap_student').hidden = la !== 'student';
  el('ap_new').hidden = !!el('ap_hvid').value; // đã chọn hồ sơ có sẵn -> không cần form tạo mới
}
async function saveApprove(id) {
  if (el('ap_kind').value === 'staff') {
    await guard(() => API.updateUser(id, { role: el('ap_role').value, facility_id: el('ap_facility').value }));
    closeModal(); toast('Đã duyệt — tài khoản nhân viên'); loadAdminUsers();
    return;
  }
  const sid = el('ap_hvid').value;
  const body = sid ? { student_id: +sid } : {
    new_student: {
      name: el('ap_name').value.trim(), code: el('ap_code').value.trim(), gender: el('ap_gender').value,
      phone: el('ap_phone').value.trim(), class_name: el('ap_class').value.trim(),
    },
  };
  if (!sid && !body.new_student.name) return loiTaiO('ap_name', 'Nhập họ tên để tạo hồ sơ học viên');
  if (!sid && !body.new_student.gender) return loiTaiO('ap_gender', 'Chọn giới tính');
  // 409 needs_merge: hồ sơ đã có tài khoản — hỏi rồi gộp hai lối đăng nhập làm một (có Microsoft),
  // hoặc khoá bản thừa (khong_sso: tài khoản đang duyệt không có gì để gộp).
  let r, khongSSO = false, thayMS = false;
  try { r = await API.approveUserAsStudent(id, body); }
  catch (e) {
    if (!(e.data && e.data.needs_merge)) { toast(e.message || 'Có lỗi xảy ra', 'err'); throw e; }
    const a = e.data.account || {};
    khongSSO = !!e.data.khong_sso;
    thayMS = !!e.data.thay_microsoft;
    if (thayMS) {
      const chiTietThay = `\n\nSau khi thay, tài khoản "${a.username}" đăng nhập bằng Microsoft mới`
        + `${a.co_mat_khau ? ' và mật khẩu cũ' : ''}. Microsoft cũ không vào tài khoản này được nữa, các phiên đang mở của tài khoản bị đăng xuất.`;
      if (!(await xacNhan(`${e.data.error}${chiTietThay}`, { dongY: 'Thay tài khoản Microsoft' }))) return;
      r = await guard(() => API.approveUserAsStudent(id, { ...body, merge: true, thay_microsoft: true }));
    } else {
      const chiTiet = khongSSO
        ? `\n\nHồ sơ tiếp tục dùng tài khoản "${a.username}"; tài khoản đang duyệt bị khoá vì thừa. `
        + `Email của nó được ghi vào hồ sơ (nếu hồ sơ chưa có) để lần sau đăng nhập Microsoft là vào thẳng.`
        : `\n\nSau khi gộp chỉ còn tài khoản "${a.username}", đăng nhập được bằng Microsoft`
        + `${a.co_mat_khau ? ' lẫn mật khẩu cũ' : ''}; khoá tài khoản đó là chặn cả hai cách. Bản chờ duyệt này sẽ bị gỡ.`;
      if (!(await xacNhan(`${e.data.error}${chiTiet}`, { dongY: khongSSO ? 'Khoá bản thừa' : 'Gộp tài khoản' }))) return;
      r = await guard(() => API.approveUserAsStudent(id, { ...body, merge: true }));
    }
  }
  closeModal();
  toast(r && r.merged_into
    ? (thayMS ? `Đã thay tài khoản Microsoft của "${r.username}"` : khongSSO ? 'Đã khoá bản thừa' : `Đã gộp vào tài khoản "${r.username}"`)
    : 'Đã duyệt — tài khoản học viên');
  await napLai('students'); // hồ sơ mới -> danh sách học viên phải nạp lại
  loadAdminUsers(); loadStudentAccounts();
}
function userForm(id) {
  const u = id ? (window._usrCache || []).find(x => x.id === id) : { username: '', full_name: '', role: 'staff' };
  if (id && !u) return;
  const roleOpt = (v, l) => `<option value="${v}" ${u.role === v ? 'selected' : ''}>${l}</option>`;
  openModal(`
    <div class="mh"><h3>${id ? 'Sửa tài khoản' : 'Thêm nhân viên'}</h3><button class="x" aria-label="Đóng" data-act="modalBack">×</button></div>
    <div class="mb">
      <div class="field"><label>Tên đăng nhập ${SAO}</label><input id="u_username" value="${esc(u.username)}" ${id ? 'disabled' : ''} placeholder="VD: nhanvien01"></div>
      <div class="field"><label>Họ tên</label><input id="u_full" value="${esc(u.full_name || '')}" placeholder="Nguyễn Văn A"></div>
      <div class="field"><label>Vai trò</label><select id="u_role">${roleOpt('staff', 'Nhân viên — thao tác nghiệp vụ')}${roleOpt('maintenance', 'An ninh / Bảo trì — bàn giao phòng, bãi xe, sửa chữa')}${roleOpt('secretary', 'Thư ký — chỉ xem hồ sơ lưu trữ')}${roleOpt('teacher', 'Giáo viên ProSkills — chỉ xem trực nhật & vi phạm')}${roleOpt('admin', 'Quản trị viên — toàn quyền')}</select></div>
      <div class="field"><label>Cơ sở phụ trách</label><select id="u_facility">
        <option value="">Tất cả cơ sở (điều hành)</option>
        ${(ST.facilities || []).map(f => `<option value="${f.id}" ${u.facility_id === f.id ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}
      </select><div class="sub2" style="margin-top:4px">"Tất cả cơ sở" dành cho điều hành, thấy và quản lý mọi cơ sở; chọn một cơ sở thì chỉ thấy dữ liệu cơ sở đó.</div></div>
      ${id ? '' : `<div class="field"><label>Mật khẩu ${SAO}</label><input id="u_pass" type="text" placeholder="Tối thiểu 6 ký tự"></div>`}
      ${id === Auth.user.id ? `<div class="bang-tin">${IC.info} Bạn không thể tự hạ quyền chính mình.</div>` : ''}
      ${id && u.role !== 'admin' && id !== Auth.user.id ? `<div class="field" style="border-top:1px solid var(--line);padding-top:12px;margin-top:4px"><label>Lỡ tạo nhầm vai?</label>
        <div class="sub2" style="margin-bottom:6px">Người này thật ra là <strong>học viên</strong>: bấm nút dưới để ghép hồ sơ học viên — vai nhân viên bị gỡ, không cần tạo lại tài khoản.</div>
        <button type="button" class="btn sm" data-act="duyetTaiKhoanForm" data-args='[${id},"hocvien"]'>${IC.graduation || IC.user} Chuyển sang học viên</button></div>` : ''}
      ${id ? `<div class="field" style="border-top:1px solid var(--line);padding-top:12px;margin-top:4px"><label>Nhân viên ở KTX — gắn hồ sơ học viên</label>
        ${u.student_id ? `<div class="bang-tin">${IC.home} Đang gắn hồ sơ: <strong>${esc(u.student_name || '—')}</strong>${u.student_code ? ` (${esc(u.student_code)})` : ''}${u.student_room ? ` · phòng ${esc(u.student_room)}` : ''}
          ${u.student_deleted ? `<div style="font-size:12px;margin-top:4px">${IC.alert} Hồ sơ đã bị khoá — nên gỡ liên kết.</div>` : ''}
          <div style="margin-top:8px"><button type="button" class="btn sm ghost" data-act="unlinkTenant" data-args='[${id}]'>Gỡ liên kết</button></div></div>`
      : `<div class="sub2" style="margin-bottom:6px">Nhân viên thuê phòng trong KTX: gắn hồ sơ để chuyển được sang cổng học viên, vai trò giữ nguyên. Chỉ chọn được hồ sơ chưa có tài khoản đăng nhập.</div>
        <input id="ap_hvq" data-input="apFilterHV" aria-label="Tìm hồ sơ học viên" placeholder="Gõ vài chữ: mã HV, họ tên hoặc SĐT — bấm một dòng để chọn" autocomplete="off">
        <input type="hidden" id="ap_hvid" value="">
        <div id="ap_hvbox" style="max-height:180px;overflow:auto;border:1px solid var(--line);border-radius:10px;margin-top:6px"></div>
        <div class="sub2" id="ap_hvcount" style="margin-top:4px"></div>
        <div style="margin-top:8px"><button type="button" class="btn sm pri" data-act="linkTenant" data-args='[${id}]'>${IC.home} Gắn hồ sơ đã chọn</button></div>`}
      </div>` : ''}
    </div>
    <div class="mf"><button class="btn" data-act="modalBack">Hủy</button><button class="btn pri" data-act="saveUser" data-args='[${id || 0}]'>Lưu</button></div>`);
  if (id && !u.student_id) {
    // Tái dùng bộ chọn hồ sơ của duyetTaiKhoanForm; chỉ hồ sơ CHƯA có tài khoản (login_username rỗng).
    _apHV = (ST.students || []).filter(s => !s.login_username)
      .slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'vi'));
    _apGY = [];
    apFilterHV();
  }
}
// Gắn/gỡ hồ sơ kiêm nhiệm — endpoint riêng, KHÔNG đi chung saveUser (thiếu field ≠ gỡ, tránh vết V2-71).
async function linkTenant(id) {
  const sid = +((el('ap_hvid') || {}).value || 0);
  if (!sid) return toast('Chọn một hồ sơ trong danh sách', 'err');
  await guard(() => API.linkStudent(id, sid));
  closeModal(); toast('Đã gắn hồ sơ học viên');
  await napLai('students'); // login_username của hồ sơ vừa gắn đổi -> danh sách chọn phải tươi
  loadAdminUsers();
}
async function unlinkTenant(id) {
  if (!(await xacNhan('Gỡ hồ sơ thuê phòng khỏi tài khoản này? Người này sẽ không vào được cổng học viên nữa.', { dongY: 'Gỡ liên kết', nguyHiem: true }))) return;
  await guard(() => API.unlinkStudent(id));
  closeModal(); toast('Đã gỡ liên kết hồ sơ');
  await napLai('students');
  loadAdminUsers();
}
async function saveUser(id) {
  const body = { full_name: el('u_full').value.trim(), role: el('u_role').value, facility_id: el('u_facility').value };
  if (!id) { body.username = el('u_username').value.trim(); body.password = el('u_pass').value.trim(); if (body.password.length < 6) return toast('Mật khẩu tối thiểu 6 ký tự', 'err'); }
  await guard(() => id ? API.updateUser(id, body) : API.createUser(body));
  closeModal(); toast(id ? 'Đã cập nhật tài khoản' : 'Đã tạo tài khoản'); loadAdminUsers();
}
/* ---------- Tài khoản đăng nhập của HỌC VIÊN (chỉ quản trị) ----------
   Học viên cũng là user (bảng users, role='student', gắn student_id) nhưng /admin/users cố tình
   không trả về, nên trước đây admin không có chỗ nào nhìn thấy. Ở đây CHỈ đọc + 2 thao tác an toàn:
   đặt lại mật khẩu (dùng lại endpoint hồ sơ HV — đã kèm buộc đổi MK + thu hồi phiên) và thu hồi phiên. */
async function loadStudentAccounts() {
  const box = el('stuAccRows'); if (!box) return;
  let list = [];
  try { list = await API.studentAccounts(); }
  catch (e) {
    box.innerHTML = `<tr><td colspan="6" class="muted" title="${esc(e.message || '')}">Không tải được danh sách.
      <button class="btn sm" style="margin-left:8px" data-act="loadStudentAccounts">${IC.refresh} Thử lại</button></td></tr>`;
    if (el('stuAccCount')) el('stuAccCount').textContent = '—';
    return;
  }
  window._stuAccCache = list;
  const cnt = el('stuAccCount'); if (cnt) cnt.textContent = list.length;
  box.innerHTML = list.map(u => {
    const dsxoa = u.student_deleted;
    const dangO = u.student_status === 'in';
    const ds = esc(`${u.username} ${u.student_name || ''} ${u.student_code || ''} ${u.room_name || ''} ${legalEntityCell(u.student_gender)}`.toLowerCase());
    return `<tr data-s="${ds}">
      <td><strong>${esc(u.username)}</strong>
        ${u.auth_provider && u.auth_provider !== 'local' ? `<span class="badge blue" style="font-size:10px" title="Đã liên kết Microsoft">Microsoft</span>` : ''}
        ${u.must_change_password ? '<span class="badge amber" style="font-size:10px" title="Lần đăng nhập tới sẽ bị bắt đổi mật khẩu">Phải đổi mật khẩu</span>' : ''}
        ${u.email ? `<div class="muted" style="font-size:11px">${esc(u.email)}</div>` : ''}</td>
      <td>${u.student_id ? `<div class="flex stu-name" data-act="studentDetail" data-args='[${u.student_id}]' role="button" tabindex="0" title="Xem chi tiết học viên"><div><strong>${esc(u.student_name || u.full_name || '—')}</strong>${u.student_code ? `<div class="muted" style="font-size:11px">${esc(u.student_code)}</div>` : ''}</div><span class="row-chev" aria-hidden="true">${IC.chevronRight}</span></div>` : `${esc(u.student_name || u.full_name || '—')}${u.student_code ? `<div class="muted" style="font-size:11px">${esc(u.student_code)}</div>` : ''}`}</td>
      <td>${esc(u.room_name || '—')}</td>
      <td>${legalEntityCell(u.student_gender)}</td>
      <td>${u.locked ? '<span class="badge red" title="Tài khoản đang khoá — không đăng nhập được. Hồ sơ và tiền phòng không đổi.">Đã khoá</span> ' : ''}${dsxoa ? '<span class="badge red" title="Hồ sơ học viên đã bị khoá — tài khoản này cũng không đăng nhập được">Hồ sơ đã khoá</span>'
        : dangO ? '<span class="badge green">Đang ở</span>' : '<span class="badge gray">Đã trả phòng</span>'}</td>
      <td class="num"><div class="rowbtns" style="justify-content:flex-end">
        ${u.locked ? `<button class="btn sm green" title="${dsxoa ? 'Hồ sơ đang khoá — mở khoá hồ sơ trước' : 'Cho đăng nhập lại'}" data-act="moKhoaStuAcc" data-args='[${u.id}]'>${IC.unlock || IC.key} Mở khoá</button>`
      : `<button class="btn sm" title="Đặt lại mật khẩu" data-act="stuAccPwForm" data-args='[${u.id}]'>${IC.key} Mật khẩu</button>
        <button class="btn sm ghost" title="Đá mọi thiết bị đang đăng nhập (không đổi mật khẩu)" data-act="revokeStuSession" data-args='[${u.id}]'>Thu hồi phiên</button>
        <button class="btn sm ghost" title="Chặn đăng nhập — hồ sơ và tiền phòng giữ nguyên" data-act="khoaStuAccForm" data-args='[${u.id}]'>${IC.lock} Khoá</button>
        <button class="btn sm ghost" title="Lỡ chuyển nhầm sang học viên — đổi về tài khoản nhân viên" data-act="doiVeNhanVienForm" data-args='[${u.id}]'>Đổi về nhân viên</button>`}
        ${u.student_id ? `<button class="btn sm" data-act="studentDetail" data-args='[${u.student_id}]'>Hồ sơ</button>` : ''}
      </div></td>
    </tr>`;
  }).join('') + (list.length ? hangKhongKhop('tài khoản học viên', 6)
    : `<tr><td colspan="6" class="muted">${trongChuaCo('học viên nào có tài khoản đăng nhập')}</td></tr>`);
  const sb = el('stuAccSearch'); if (sb) attachRowSearch(sb, 'stuAccCount');
}
function stuAccPwForm(id) {
  const u = (window._stuAccCache || []).find(x => x.id === id); if (!u) return;
  openModal(`
    <div class="mh"><h3>Đặt lại mật khẩu học viên</h3><button class="x" aria-label="Đóng" data-act="modalBack">×</button></div>
    <div class="mb">
      <p class="muted" style="margin-top:0">Học viên: <strong>${esc(u.student_name || '')}</strong> · Tài khoản: <strong>${esc(u.username)}</strong></p>
      <div class="hint" style="font-size:12px">${IC.key} Máy tự tạo mật khẩu mới và hiện <strong>một lần</strong>. Học viên bị <strong>buộc đổi mật khẩu</strong> ở lần đăng nhập kế, và mọi thiết bị đang đăng nhập bị đá ra ngay.</div>
    </div>
    <div class="mf"><button class="btn" data-act="modalBack">Hủy</button><button class="btn pri" data-act="doStuAccPw" data-args='[${id}]'>Cấp lại mật khẩu</button></div>`);
}
async function doStuAccPw(id) {
  const u = (window._stuAccCache || []).find(x => x.id === id); if (!u) return;
  const r = await guard(() => API.setAccount(u.student_id, {})); // endpoint hồ sơ HV: đặt MK + buộc đổi + thu hồi phiên
  closeModal(); loadStudentAccounts();
  if (r && r.password) credentialModal(r.username, r.password, 'Đã đặt lại mật khẩu học viên.');
  else toast('Đã cấp lại mật khẩu học viên');
}
async function revokeStuSession(id) {
  const u = (window._stuAccCache || []).find(x => x.id === id); if (!u) return;
  if (!(await xacNhan(`Thu hồi mọi phiên đăng nhập của "${u.student_name || u.username}"?\n\nHọc viên sẽ bị đăng xuất khỏi mọi thiết bị và phải đăng nhập lại. Mật khẩu không đổi.`, { dongY: 'Thu hồi phiên', nguyHiem: true }))) return;
  await guard(() => API.revokeStudentSession(id));
  toast('Đã thu hồi phiên đăng nhập');
}
/* ---------- KHOÁ / MỞ KHOÁ đăng nhập của học viên ----------
   Khoá ở đây CHỈ chặn đăng nhập (users.deleted_at) — hồ sơ, tiền phòng, phiếu thu giữ nguyên.
   Khác "Khoá hồ sơ" ở màn Học viên: hồ sơ khoá là thôi tính tiền, không đếm lượt ở.
   Xác nhận trả phòng cũng đặt tài khoản về trạng thái khoá -> nút Mở khoá ở đây là đường quay lại. */
function khoaStuAccForm(id) {
  const u = (window._stuAccCache || []).find(x => x.id === id); if (!u) return;
  openModal(`
    <div class="mh"><h3>Khoá đăng nhập của học viên</h3><button class="x" aria-label="Đóng" data-act="modalBack">×</button></div>
    <div class="mb">
      <p class="muted" style="margin-top:0">Học viên: <strong>${esc(u.student_name || '')}</strong> · Tài khoản: <strong>${esc(u.username)}</strong></p>
      <div class="bang-tin">${IC.lock} Sau khi khoá: học viên <strong>không đăng nhập được</strong> bằng mật khẩu lẫn Microsoft, mọi thiết bị đang mở bị đá ra ngay.</div>
      <div class="hint" style="font-size:12px">${IC.info} <strong>Hồ sơ và tiền phòng không đổi</strong> — vẫn đang ở, vẫn tính tiền, vẫn lập phiếu báo như thường.
        Muốn ngừng tính tiền thì đó là <strong>"Khoá hồ sơ"</strong> ở màn Học viên, không phải nút này.
        Mở lại bất cứ lúc nào ngay tại bảng này.</div>
    </div>
    <div class="mf"><button class="btn" data-act="modalBack">Hủy</button><button class="btn pri" data-act="khoaStuAcc" data-args='[${id}]'>Khoá đăng nhập</button></div>`);
}
async function khoaStuAcc(id) {
  await guard(() => API.lockStudentAccount(id));
  closeModal(); toast('Đã khoá đăng nhập'); loadStudentAccounts();
}
async function moKhoaStuAcc(id) {
  const u = (window._stuAccCache || []).find(x => x.id === id); if (!u) return;
  // Hồ sơ khoá thì mở tài khoản cũng vô nghĩa: đăng nhập vẫn bị chặn vì hồ sơ.
  if (u.student_deleted) return toast('Hồ sơ đang khoá — mở khoá hồ sơ ở màn Học viên trước', 'err');
  if (!(await xacNhan(`Mở khoá đăng nhập cho "${u.student_name || u.username}"?\n\nHọc viên đăng nhập lại được bằng mật khẩu cũ. Nếu không nhớ mật khẩu thì bấm tiếp "Mật khẩu" để cấp lại.`, { dongY: 'Mở khoá' }))) return;
  await guard(() => API.unlockStudentAccount(id));
  toast('Đã mở khoá đăng nhập'); loadStudentAccounts();
}
/* ---------- Đổi NGƯỢC: tài khoản học viên -> nhân viên ----------
   Chiều xuôi nằm ở userForm ("Chuyển sang học viên"). Thiếu chiều này thì chuyển nhầm một
   cái là hết đường lui: vai 'student' rơi khỏi /admin/users nên dòng biến mất khỏi màn Tài khoản.
   Hồ sơ đang gắn hỏi tại chỗ: gỡ hẳn, hay giữ thành nhân viên ở KTX (vào được cổng học viên). */
function doiVeNhanVienForm(id) {
  const u = (window._stuAccCache || []).find(x => x.id === id); if (!u) return;
  const dangO = u.student_status === 'in';
  openModal(`
    <div class="mh"><h3>Đổi về tài khoản nhân viên</h3><button class="x" aria-label="Đóng" data-act="modalBack">×</button></div>
    <div class="mb">
      <div class="bang-tin">${IC.info} Tài khoản <strong>${esc(u.username)}</strong> đang là <strong>học viên</strong>, gắn hồ sơ
        <strong>${esc(u.student_name || '—')}</strong>${u.student_code ? ` (${esc(u.student_code)})` : ''}${u.room_name ? ` · phòng ${esc(u.room_name)}` : ''}.
        <br>Đổi vai xong, mọi thiết bị đang đăng nhập bị đá ra ngay.</div>
      <div class="field"><label>Vai trò mới</label><select id="dv_role">
        <option value="staff">Nhân viên — thao tác nghiệp vụ</option>
        <option value="maintenance">An ninh / Bảo trì — bàn giao phòng, bãi xe, sửa chữa</option>
        <option value="secretary">Thư ký — chỉ xem hồ sơ lưu trữ</option>
        <option value="teacher">Giáo viên ProSkills — chỉ xem trực nhật & vi phạm</option>
      </select><div class="sub2" style="margin-top:4px">Cần quyền <strong>quản trị</strong> thì đổi tiếp ở màn Tài khoản sau khi tài khoản này hiện lại trong danh sách.</div></div>
      <div class="field"><label>Cơ sở phụ trách</label><select id="dv_facility">
        <option value="">Tất cả cơ sở (điều hành)</option>
        ${(ST.facilities || []).map(f => `<option value="${f.id}">${esc(f.name)}</option>`).join('')}
      </select></div>
      <div class="field"><label>Hồ sơ học viên đang gắn</label><select id="dv_keep">
        <option value="0">Gỡ hẳn — tài khoản thành nhân viên thuần</option>
        <option value="1">Giữ — nhân viên ở KTX, vào được cổng học viên</option>
      </select><div class="sub2" style="margin-top:4px">Gỡ hẳn: hồ sơ <strong>vẫn còn nguyên</strong> trong danh sách học viên, chỉ không còn tài khoản đăng nhập — cấp lại được ở màn hồ sơ.
        Giữ: một tài khoản vào được cả màn quản trị lẫn cổng học viên.</div></div>
      ${dangO ? `<div class="hint" style="font-size:12px">${IC.alert} Hồ sơ này <strong>đang ở</strong>. Nếu người đang ở thật là học viên thì gỡ liên kết sẽ lấy mất lối đăng nhập của họ — cân nhắc chọn "Giữ".</div>` : ''}
    </div>
    <div class="mf"><button class="btn" data-act="modalBack">Hủy</button><button class="btn pri" data-act="doiVeNhanVien" data-args='[${id}]'>Đổi về nhân viên</button></div>`);
}
async function doiVeNhanVien(id) {
  const body = { role: el('dv_role').value, facility_id: el('dv_facility').value, keep_student: el('dv_keep').value === '1' };
  await guard(() => API.userToStaff(id, body));
  closeModal(); toast('Đã đổi về tài khoản nhân viên');
  await napLai('students');
  loadStudentAccounts(); loadAdminUsers();
}
function resetUserPwForm(id) {
  const u = (window._usrCache || []).find(x => x.id === id);
  openModal(`
    <div class="mh"><h3>Đặt lại mật khẩu</h3><button class="x" aria-label="Đóng" data-act="modalBack">×</button></div>
    <div class="mb">
      <p class="muted" style="margin-top:0">Tài khoản: <strong>${esc(u ? u.username : '')}</strong></p>
      <div class="field"><label>Mật khẩu mới ${SAO}</label><input id="u_newpass" type="text" placeholder="Tối thiểu 6 ký tự"></div>
    </div>
    <div class="mf"><button class="btn" data-act="modalBack">Hủy</button><button class="btn pri" data-act="doResetUserPw" data-args='[${id}]'>Đổi mật khẩu</button></div>`);
}
async function doResetUserPw(id) {
  const pw = el('u_newpass').value.trim();
  if (pw.length < 6) return toast('Mật khẩu tối thiểu 6 ký tự', 'err');
  await guard(() => API.resetUserPw(id, pw));
  closeModal(); toast('Đã đổi mật khẩu');
}
// KHOÁ (không xoá): chặn đăng nhập + đá mọi phiên đang mở, dữ liệu và nhật ký giữ nguyên, mở lại được.
async function delUser(id, name) {
  if (!(await xacNhan(`Khoá tài khoản "${name}"?\n\nNgười này không đăng nhập được nữa và bị đăng xuất khỏi mọi thiết bị ngay. Dữ liệu và nhật ký thao tác vẫn giữ — mở lại được bằng nút "Mở khoá".`, { dongY: 'Khoá tài khoản', nguyHiem: true }))) return;
  await guard(() => API.deleteUser(id));
  toast('Đã khoá tài khoản'); loadAdminUsers();
}
async function unlockUser(id, name) {
  if (!(await xacNhan(`Mở khoá tài khoản "${name}"? Người này sẽ đăng nhập lại được.`, { dongY: 'Mở khoá' }))) return;
  await guard(() => API.unlockUser(id));
  toast('Đã mở khoá tài khoản'); loadAdminUsers();
}
/* Ảnh trang giới thiệu (upload trong Cài đặt) */
function uploadIntroMedia(key, input) {
  const f = input.files[0]; if (!f) return;
  if (!tepHopLe(input, f, 'Ảnh trang giới thiệu', ['image/png', 'image/jpeg'])) return;
  const r = new FileReader();
  r.onload = async () => {
    try {
      await guard(() => API.uploadMedia(key, r.result));
      toast('Đã cập nhật ảnh'); veLaiAnhGioiThieu(key);
    } catch (e) { input.value = ''; }
  };
  r.readAsDataURL(f);
}
async function removeIntroMedia(key) {
  const nhan = (INTRO_MEDIA.find(m => m[0] === key) || [])[1] || key;
  if (!(await xacNhan(`Xóa ảnh "${nhan}"? Trang giới thiệu sẽ hiện ô mẫu.`, { dongY: 'Xóa ảnh', nguyHiem: true }))) return;
  await guard(() => API.deleteMedia(key)); toast('Đã xóa ảnh'); veLaiAnhGioiThieu(key);
}

/* Nội quy ký túc xá (PDF) — học viên xem ở trang "Phòng của tôi" */
function uploadRulesDoc(input) {
  const f = input.files[0]; if (!f) return;
  if (!tepHopLe(input, f, 'Tài liệu', ['application/pdf'])) return;
  const r = new FileReader();
  r.onload = async () => {
    try { await guard(() => API.uploadDoc('noi-quy', r.result)); toast('Đã cập nhật nội quy'); refreshRulesDocStatus(); }
    catch (e) { input.value = ''; }
  };
  r.readAsDataURL(f);
}
async function removeRulesDoc() {
  if (!(await xacNhan('Xóa file nội quy?\n\nHọc viên sẽ không còn thấy mục "Nội quy ký túc xá" trong trang Phòng của tôi.', { dongY: 'Xóa file', nguyHiem: true }))) return;
  await guard(() => API.deleteMedia('noi-quy')); toast('Đã xóa nội quy'); refreshRulesDocStatus();
}
/* ---- Tình trạng dữ liệu ----
   CSDL có tuyến phòng thủ chặn rác (tiền âm, trùng mã, trùng CCCD...). Nhưng ràng buộc CHỈ áp được
   khi dữ liệu đang sạch — chỗ nào còn vi phạm thì ràng buộc đó nằm im. Màn này bày ra ĐÍCH DANH
   bản ghi cần sửa; không có nó thì ràng buộc trượt trong im lặng và ai cũng tưởng đã được bảo vệ. */
function dataHealthBlock() {
  return `<div class="panel"><div class="hd"><h2>${IC.shield} Tình trạng dữ liệu</h2>
    <button class="btn sm" data-act="loadDataHealth">${IC.refresh} Kiểm tra lại</button></div>
    <div class="pad" id="dataHealth"><span class="muted">Đang kiểm tra…</span></div></div>`;
}
async function loadDataHealth() {
  const box = el('dataHealth'); if (!box) return;
  box.innerHTML = '<span class="muted">Đang kiểm tra…</span>';
  let d;
  try { d = await API.dataHealth(); }
  catch (e) {
    box.innerHTML = `<span class="muted" title="${esc(e.message || '')}">Không kiểm tra được dữ liệu.
      <button class="btn sm" style="margin-left:6px" data-act="loadDataHealth">${IC.refresh} Thử lại</button></span>`;
    return;
  }

  if (d.sach) {
    box.innerHTML = `<div class="bang-tin" style="margin:0">${IC.checkCircle}<span><strong>Dữ liệu sạch.</strong>
      Mọi ràng buộc bảo vệ đang hoạt động — dữ liệu sai không lưu vào được.</span></div>`;
    return;
  }
  const loi = d.checks.filter(c => c.so_luong > 0);
  box.innerHTML = `
    ${d.guards.length ? `<div class="bang-tin" style="margin:0 0 16px;border-color:var(--red);background:var(--red-bg)" title="${esc(d.guards.map(g => g.ten).join(', '))}">${IC.alert}<span>
      <strong>${d.guards.length} ràng buộc bảo vệ đang tắt</strong> vì dữ liệu bên dưới còn sai.
      Sửa xong các mục bên dưới thì chúng <strong>tự bật lại</strong>.</span></div>` : ''}
    ${loi.map(c => `
      <div style="margin-bottom:18px">
        <h4 class="asset-h" style="color:var(--red-ink)">${IC.alert} ${esc(c.ten)} — ${c.so_luong} chỗ</h4>
        <p class="muted" style="margin:0 0 8px;font-size:13px">${esc(c.vi_sao)}<br><strong>Cách sửa:</strong> ${esc(c.cach_sua)}</p>
        <div class="table-wrap"><table><thead><tr><th>Trùng ở</th><th>Cụ thể</th></tr></thead><tbody>
          ${c.rows.map(r => `<tr><td><strong>${esc(r.khoa || '—')}</strong></td><td>${esc(r.chi_tiet || '')}</td></tr>`).join('')}
        </tbody></table></div>
      </div>`).join('')}
    ${!loi.length ? `<div class="bang-tin" style="margin:0">${IC.checkCircle}<span>Không có dữ liệu sai ở các mục đang kiểm.</span></div>` : ''}`;
}

// viewSettings() là hàm đồng bộ, không đợi API được -> vẽ khung trước, hỏi trạng thái file sau.
function rulesDocBlock() {
  return `<div class="panel"><div class="hd"><h2>${IC.clipboard} Nội quy ký túc xá</h2></div><div class="pad">
    <div class="flex" style="justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:center">
      <div id="rulesDocStatus" class="muted">Đang kiểm tra…</div>
      <div class="rowbtns" id="rulesDocBtns">
        <label class="btn sm pri" style="cursor:pointer;margin:0">${IC.plus} Tải file PDF
          <input type="file" accept="application/pdf" style="display:none" data-change="onRulesDoc"></label>
      </div>
    </div>
    <div id="rulesDocPreview" style="margin-top:14px"></div>
    <div class="hint" style="margin:14px 0 0">${IC.info}<span>File PDF, tối đa 15MB. Học viên xem ở trang
      <strong>Phòng của tôi</strong>; người đang tìm hiểu cũng đọc được trước khi đăng ký.</span></div>
  </div></div>`;
}
async function refreshRulesDocStatus() {
  const st = el('rulesDocStatus'), bt = el('rulesDocBtns');
  if (!st || !bt) return;
  // Hỏi danh sách media (đã có sẵn 'noi-quy') thay vì đi thử gọi file — thử gọi thì chưa có file
  // là console đỏ một dòng 404 mỗi lần mở Cài đặt.
  let m = null;
  try { m = (await API.mediaList()).find(x => x.key === 'noi-quy'); } catch {}
  const up = !!(m && m.uploaded);
  st.innerHTML = up ? `${IC.checkCircle} Đã tải lên${m.updated_at ? ` <span class="muted">— cập nhật ${fmtDate(String(m.updated_at).slice(0, 10))}</span>` : ''} — học viên xem được ở trang <strong>Phòng của tôi</strong>.`
    : 'Chưa có file. Học viên sẽ không thấy mục Nội quy.';
  st.className = up ? '' : 'muted';
  bt.innerHTML = `${up ? `<a class="btn sm" href="/api/public/doc/noi-quy" target="_blank" rel="noopener">Mở tệp</a>
      <button class="btn sm ghost" title="Xóa file nội quy" data-act="removeRulesDoc">${IC.trash}</button>` : ''}
    <label class="btn sm pri" style="cursor:pointer;margin:0">${IC.plus} ${up ? 'Thay file' : 'Tải file PDF'}
      <input type="file" accept="application/pdf" style="display:none" data-change="onRulesDoc"></label>`;
  // XEM NGAY file đang dùng — trước đây chỉ upload một chiều, muốn kiểm nội dung phải mở tab khác.
  // Kèm ?t= theo lần cập nhật để sau khi thay file không bị trình duyệt hiện lại bản cũ (server cache 5 phút).
  const pv = el('rulesDocPreview'); if (!pv) return;
  pv.innerHTML = up
    ? `<iframe src="/api/public/doc/noi-quy?t=${encodeURIComponent(String(m.updated_at || ''))}#view=FitH"
         title="Nội quy ký túc xá (bản đang dùng)" loading="lazy"
         style="width:100%;height:520px;border:1px solid var(--line);border-radius:12px;background:var(--bg2)"></iframe>`
    : '';
}
async function saveIntro() {
  const body = {};
  INTRO_FIELDS.forEach(([k]) => body[k] = el('set_' + k).value);
  await guard(() => API.updateSettings(body));
  datMocCaiDat(Object.keys(body));
  await napLai('settings'); toast('Đã lưu nội dung trang giới thiệu'); // BL-24: không re-render, giữ input panel khác
}
async function saveImgCaptions() {
  const body = {};
  INTRO_MEDIA.forEach(([key]) => { const inp = el('set_imgcap_' + key); if (inp) body['imgcap_' + key] = inp.value; });
  await guard(() => API.updateSettings(body));
  datMocCaiDat(Object.keys(body));
  await napLai('settings'); toast('Đã lưu nhãn ảnh');
}
function vtypeForm(id) {
  const t = id ? (ST.vtypes || []).find(x => x.id === id) : { name: '', severity: 'minor', active: true };
  const sevOpt = (v, l) => `<option value="${v}" ${t.severity === v ? 'selected' : ''}>${l}</option>`;
  openModal(`
    <div class="mh"><h3>${id ? 'Sửa loại vi phạm' : 'Thêm loại vi phạm'}</h3><button class="x" aria-label="Đóng" data-act="modalBack">×</button></div>
    <div class="mb">
      <div class="field"><label>Tên loại vi phạm ${SAO}</label><input id="vt_name" value="${esc(t.name)}" placeholder="VD: Về trễ giờ quy định"></div>
      <div class="grid2">
        <div class="field"><label>Mức độ</label><select id="vt_sev">${sevOpt('minor', 'Nhẹ')}${sevOpt('major', 'Nặng')}${sevOpt('severe', 'Nghiêm trọng')}</select></div>
        ${id ? `<div class="field"><label>Trạng thái</label><select id="vt_active"><option value="1" ${t.active !== false ? 'selected' : ''}>Đang dùng</option><option value="0" ${t.active === false ? 'selected' : ''}>Ẩn</option></select></div>` : ''}
      </div>
    </div>
    <div class="mf"><button class="btn" data-act="modalBack">Hủy</button><button class="btn pri" data-act="saveVtype" data-args='[${id || 0}]'>Lưu</button></div>`);
  setTimeout(() => el('vt_name').focus(), 50);
}
async function saveVtype(id) {
  const body = { name: el('vt_name').value.trim(), severity: el('vt_sev').value, active: id ? el('vt_active').value === '1' : true };
  if (!body.name) return loiTaiO('vt_name', 'Nhập tên loại vi phạm');
  await guard(() => id ? API.updateVType(id, body) : API.createVType(body));
  await napLai('vtypes'); closeModal(); toast('Đã lưu loại vi phạm'); veLaiBangCaiDat('setVtypeRows', hangLoaiVP);
}
async function delVtype(id) {
  const t = (ST.vtypes || []).find(x => x.id === id) || {};
  if (!(await xacNhan(`Xóa loại vi phạm "${t.name || ''}"?`, { dongY: 'Xóa', nguyHiem: true }))) return;
  await guard(() => API.deleteVType(id)); await napLai('vtypes'); toast('Đã xóa'); veLaiBangCaiDat('setVtypeRows', hangLoaiVP);
}
async function saveSsoSettings() {
  const body = {
    sso_enabled: el('set_sso_enabled').value,
    sso_tenant_id: el('set_sso_tenant_id').value.trim(),
    sso_client_id: el('set_sso_client_id').value.trim(),
    sso_allowed_domains: el('set_sso_allowed_domains').value.trim(),
  };
  // Chỉ gửi secret khi người dùng THỰC SỰ nhập — để trống nghĩa là giữ nguyên cái đã lưu.
  const sec = el('set_sso_client_secret').value;
  if (sec.trim()) body.sso_client_secret = sec;
  // Chỉ chặn khi CHẮC CHẮN thiếu: máy chủ có ENV AZURE_* thì ô ở đây để trống là chuyện bình thường.
  if (body.sso_enabled === 'true' && !ST.settings.sso_from_env && !(body.sso_tenant_id && body.sso_client_id)) {
    return toast('Bật SSO cần ít nhất Tenant ID + Client ID', 'err');
  }
  await guard(() => API.updateSettings(body));
  datMocCaiDat([...Object.keys(body), 'sso_client_secret']);
  await napLai('settings'); toast('Đã lưu cấu hình đăng nhập Microsoft'); // BL-24: không re-render, giữ input panel khác
  // Badge "Đang bật/Đang tắt" do máy chủ tính -> vẽ lại riêng nó cho khớp, không re-render cả màn.
  const badge = el('ssoStateBadge');
  if (badge) badge.innerHTML = ST.settings.sso_effective
    ? '<span class="badge green">Đang bật</span>' : '<span class="badge gray">Đang tắt</span>';
}
async function saveMailSettings() {
  const body = {
    school_name: el('set_school_name').value.trim(),
    school_email: el('set_school_email').value.trim(),
    violation_mail_threshold: +el('set_violation_mail_threshold').value || 3,
    smtp_host: el('set_smtp_host').value.trim(),
    smtp_port: el('set_smtp_port').value.trim() || '587',
    smtp_secure: el('set_smtp_secure').value,
    smtp_user: el('set_smtp_user').value.trim(),
    smtp_pass: el('set_smtp_pass').value,
    smtp_from: el('set_smtp_from').value.trim(),
  };
  await guard(() => API.updateSettings(body));
  datMocCaiDat(Object.keys(body));
  await napLai('settings'); toast('Đã lưu cấu hình email'); // BL-24: không re-render, giữ input panel khác
}
async function testSmtpConnection() {
  const btn = el('smtpTestBtn'), out = el('smtpTestResult');
  const body = {
    smtp_host: el('set_smtp_host').value.trim(),
    smtp_port: el('set_smtp_port').value.trim() || '587',
    smtp_secure: el('set_smtp_secure').value,
    smtp_user: el('set_smtp_user').value.trim(),
    smtp_pass: el('set_smtp_pass').value, // để trống -> server dùng mật khẩu đã lưu
  };
  if (btn) { btn.disabled = true; }
  if (out) { out.className = 'muted'; out.style.fontSize = '12.5px'; out.style.whiteSpace = 'pre-line'; out.textContent = 'Đang kiểm tra…'; out.title = ''; }
  try {
    const r = await API.testSmtp(body);
    if (out) {
      if (r.ok) { out.style.color = 'var(--green)'; out.textContent = '✔ Kết nối SMTP thành công'; }
      else { out.style.color = 'var(--red)'; out.textContent = '✖ ' + (r.reason || 'Không kết nối được'); }
    }
  } catch (e) {
    if (out) { out.style.color = 'var(--red)'; out.textContent = '✖ Không kiểm tra được — xem lại máy chủ, cổng, tài khoản và mật khẩu.'; out.title = e.message || ''; }
  } finally { if (btn) btn.disabled = false; }
}
function assetForm(id) {
  const a = id ? ST.assets.find(x => x.id === id) : { name: '', unit: 'Cái', category: 'fixed', quantity: 1, fee: 0, note: '' };
  openModal(`
    <div class="mh"><h3>${id ? 'Sửa tài sản' : 'Thêm tài sản'}</h3><button class="x" aria-label="Đóng" data-act="modalBack">×</button></div>
    <div class="mb">
      <div class="field"><label>Tên tài sản ${SAO}</label><input id="as_name" value="${esc(a.name)}" placeholder="VD: Remote máy lạnh"></div>
      <div class="grid2">
        <div class="field"><label>Loại</label><select id="as_cat"><option value="person" ${a.category === 'person' ? 'selected' : ''}>Theo người</option><option value="fixed" ${a.category === 'fixed' ? 'selected' : ''}>Cố định trong phòng</option></select></div>
        <div class="field"><label>Đơn vị tính</label><input id="as_unit" value="${esc(a.unit)}" placeholder="Cái / Lần…"></div>
      </div>
      <div class="grid2">
        <div class="field"><label>Số lượng</label><input id="as_qty" type="number" min="0" value="${esc(a.quantity)}"></div>
        <div class="field"><label>Phí bồi hoàn <span class="opt">(đồng)</span></label><input id="as_fee" type="number" min="0" value="${esc(a.fee)}"></div>
      </div>
    </div>
    <div class="mf"><button class="btn" data-act="modalBack">Hủy</button><button class="btn pri" data-act="saveAsset" data-args='[${id || 0}]'>Lưu</button></div>`);
  setTimeout(() => el('as_name').focus(), 50);
}
async function saveAsset(id) {
  const body = { name: el('as_name').value.trim(), category: el('as_cat').value, unit: el('as_unit').value.trim() || 'Cái', quantity: +el('as_qty').value || 0, fee: +el('as_fee').value || 0 };
  if (!body.name) return loiTaiO('as_name', 'Nhập tên tài sản');
  await guard(() => id ? API.updateAsset(id, body) : API.createAsset(body));
  await napLai('assets'); closeModal(); toast('Đã lưu tài sản'); veLaiBangCaiDat('setAssetRows', hangTaiSan);
}
async function delAsset(id) {
  const a = ST.assets.find(x => x.id === id) || {};
  if (!(await xacNhan(`Xóa tài sản "${a.name || ''}"?`, { dongY: 'Xóa', nguyHiem: true }))) return;
  await guard(() => API.deleteAsset(id)); await napLai('assets'); toast('Đã xóa'); veLaiBangCaiDat('setAssetRows', hangTaiSan);
}
// Wifi + số trực: nút Lưu riêng (như saveIntro) để lưu một nhóm mà không đụng panel khác.
async function saveHocVienInfo() {
  const body = {};
  ['wifi_ssid', 'wifi_password', 'security_day_phone', 'security_night_phone', 'security_day_from', 'security_day_to']
    .forEach(k => { const inp = el('set_' + k); if (inp) body[k] = inp.value.trim(); });
  await guard(() => API.updateSettings(body));
  datMocCaiDat(Object.keys(body));
  await napLai('settings'); toast('Đã lưu wifi & số trực');   // BL-24: không re-render, giữ input panel khác
}
function feeHint(key) { const h = el('hint_' + key), i = el('set_' + key); if (h && i) h.textContent = money(i.value || 0); }
async function saveSettings() {
  const keys = ['room_fee', 'deposit_fee', 'water_fee', 'electric_unit', 'service_fee', 'washing_fee', 'parking_fee', 'partial_half_min', 'partial_full_min', 'room_price_A', 'room_price_B', 'room_price_C', 'room_price_D'];
  const body = {}; keys.forEach(k => body[k] = +el('set_' + k).value || 0);
  body.legal_female = el('set_legal_female').value.trim() || 'E2';
  body.legal_male = el('set_legal_male').value.trim() || 'S2';
  body.dorm_name = el('set_dorm_name').value.trim() || 'Ký túc xá';
  body.hotline = el('set_hotline').value.trim(); // BL-66: hotline gom về panel "Thông tin trên phiếu báo"
  // Ngưỡng nhắc / nghiệp vụ (Đợt 3) — gửi RAW (chuỗi) để backend validate khoảng + giữ số thập phân (0.5).
  ['overdue_remind_days', 'shortterm_max_days', 'deposit_notice_min_days', 'partial_half_factor',
    'room_cap_A', 'room_cap_B', 'room_cap_C', 'room_cap_D', 'checkout_max_future_days', 'max_cccd_mb',
    'due_day_from', 'due_day_to', 'parking_absent_alert_days', 'parking_close_alert_time', 'parking_report_email',
    'room_area_A', 'room_area_B', 'room_area_C', 'room_area_D']
    .forEach(k => { const inp = el('set_' + k); if (inp) body[k] = inp.value; });
  ['bravo_fee_type', 'bravo_room', 'bravo_electric', 'bravo_water', 'bravo_service', 'bravo_parking', 'bravo_washing', 'bravo_deposit']
    .forEach(k => { const inp = el('set_' + k); if (inp) body[k] = inp.value.trim(); });
  await guard(() => API.updateSettings(body));
  datMocCaiDat(Object.keys(body));
  // BL-24: KHÔNG re-render toàn trang sau khi lưu — giữ input đang gõ ở các panel khác (mọi panel
  // đều nằm trong DOM). Giá trị hiển thị đã là giá trị vừa gõ = giá trị đã lưu, không cần vẽ lại.
  await napLai('settings'); toast('Đã lưu cài đặt');
}
function facilityForm(id) {
  const f = id ? ST.facilities.find(x => x.id === id) : { name: '', address: '' };
  openModal(`
    <div class="mh"><h3>${id ? 'Sửa cơ sở' : 'Thêm cơ sở'}</h3><button class="x" aria-label="Đóng" data-act="modalBack">×</button></div>
    <div class="mb">
      <div class="field"><label>Tên cơ sở ${SAO}</label><input id="fc_name" value="${esc(f.name)}" placeholder="VD: Cơ sở 2"></div>
      <div class="field"><label>Địa chỉ</label><input id="fc_addr" value="${esc(f.address || '')}"></div>
    </div>
    <div class="mf"><button class="btn" data-act="modalBack">Hủy</button><button class="btn pri" data-act="saveFacility" data-args='[${id || 0}]'>Lưu</button></div>`);
  setTimeout(() => el('fc_name').focus(), 50);
}
async function saveFacility(id) {
  const body = { name: el('fc_name').value.trim(), address: el('fc_addr').value.trim() };
  if (!body.name) return loiTaiO('fc_name', 'Nhập tên cơ sở');
  await guard(() => id ? API.updateFacility(id, body) : API.createFacility(body));
  await refreshCache(); closeModal(); toast('Đã lưu cơ sở'); veLaiBangCaiDat('setFacRows', hangCoSo);
}
async function delFacility(id) {
  const f = (ST.facilities || []).find(x => x.id === id) || {};   // BL-30 + BL-35[11a]: nêu tên + cảnh báo dây chuyền
  if (!(await xacNhan(`Xóa cơ sở "${f.name || ''}"${f.room_count ? ` — đang có ${f.room_count} phòng, xóa có thể ảnh hưởng dữ liệu liên quan` : ''}?`, { dongY: 'Xóa cơ sở', nguyHiem: true }))) return;
  await guard(() => API.deleteFacility(id)); await refreshCache(); toast('Đã xóa'); veLaiBangCaiDat('setFacRows', hangCoSo);
}

/* ---------- ĐỔI MẬT KHẨU ---------- */
function changePwd() {
  openModal(`
    <div class="mh"><h3>${IC.key} Đổi mật khẩu</h3><button class="x" aria-label="Đóng" data-act="modalBack">×</button></div>
    <div class="mb">
      <div class="field"><label>Mật khẩu mới <span class="opt">(tối thiểu 6 ký tự)</span></label><input id="cp_new" type="password"></div>
      <div class="field"><label>Nhập lại mật khẩu mới</label><input id="cp_new2" type="password"></div>
    </div>
    <div class="mf"><button class="btn" data-act="modalBack">Hủy</button><button class="btn pri" data-act="doChangePwd">Đổi mật khẩu</button></div>`);
}
async function doChangePwd() {
  const n1 = el('cp_new').value, n2 = el('cp_new2').value;
  if (n1.length < 6) return loiTaiO('cp_new', 'Mật khẩu mới tối thiểu 6 ký tự');
  if (n1 !== n2) return loiTaiO('cp_new2', 'Nhập lại mật khẩu không khớp');
  await guard(() => API.changePassword(n1));
  closeModal(); toast('Đã đổi mật khẩu');
}

