// === app-requests-checkin.js — tach tu app.js (CHANG 4 refactor). Classic script, GIU global scope cho onclick. ===
// KHONG doi thu tu nap trong index.html; boot()/chong-bam/click-listener nam o app-portals-boot.js (cuoi).
let regFilter = 'pending';   // BL-59: màn Đăng ký mặc định chỉ hiện đơn CẦN XỬ LÝ (Chờ duyệt)
let coutFilter = 'pending';  // Trả phòng: mặc định đơn chờ xác nhận — cùng con số với ô Tổng quan
let dmgFilter = 'open';      // Báo hư hỏng: mặc định việc chưa xong — cùng con số với ô Tổng quan
let fbFilter = 'open';       // Góp ý: mặc định việc chưa xong — cùng con số với badge trên menu
let vioFilter = 'all';       // Vi phạm: 'canbao' = chỉ HV đủ ngưỡng chưa báo nhà trường
async function viewRequests() {
  const view = ST.view;
  const cuonToiDon = _cuonPanelDon; _cuonPanelDon = false;   // lấy cờ ra ngay: tải lỗi thì cờ không sót lại lần sau
  el('content').innerHTML = '<div class="spinner"></div>';
  let apps = [], damage = [], couts = [], vios = [], vstats = null, hoReports = [];
  try { [apps, damage, couts, vios, vstats, hoReports] = await Promise.all([API.applications(), API.damageAll(), API.checkoutReqs(), API.violations(), API.violationStats().catch(() => null), API.handoverReports('pending').catch(() => ST.hoReports || [])]); }
  catch (e) { return renderViewError(ST.view, e); } // BL-21: khối lỗi + Thử lại thay vì kẹt spinner
  Object.assign(ST, { applications: apps, damage, couts, vstats, hoReports }); updateNavBadges();
  const threshold = (vstats && vstats.threshold) || 3;

  // 5 trang nhóm "Tiếp nhận & hỗ trợ" dùng CHUNG một kiểu đầu panel: tiêu đề danh sách + số lượng + nút.
  // Không lặp lại tiêu đề/mô tả đã có ở thanh trên.
  let body = '', hd = '', actions = '', note = '', banner = '';
  if (view === 'reg') {
    // BL-59: mặc định chỉ hiện đơn CẦN XỬ LÝ (Chờ duyệt) — đơn đã thêm/từ chối không nằm lại làm rối màn duyệt.
    // Pill để xem các trạng thái khác khi cần (giữ được bản ghi mà không lộn xộn).
    const counts = { pending: 0, approved: 0, rejected: 0 };
    apps.forEach(a => { counts[a.status] = (counts[a.status] || 0) + 1; });
    const shown = regFilter === 'all' ? apps : apps.filter(a => a.status === regFilter);
    hd = `${IC.filePen} Đơn đăng ký (${shown.length})`;   // số trong tiêu đề = số dòng đang hiện, khớp ô Tổng quan
    actions = `<button class="btn sm pri" data-act="appForm">${IC.plus} Tạo đơn đăng ký</button>`;
    note = `${IC.info} Mọi học viên đều vào qua đơn đăng ký rồi duyệt. Học viên tự đăng ký tại trang công khai, hoặc tạo đơn hộ tại đây.`;
    const pill = (f, tx, n) => `<button class="btn sm ${regFilter === f ? 'pri' : ''}" data-act="regGo" data-args='["${f}"]' aria-pressed="${regFilter === f}">${tx} (${n})</button>`;
    const pills = `<div class="pill-row" style="padding:12px 14px 0">${['pending', 'approved', 'rejected'].map(k => pill(k, nhanTTDon(k)[0], counts[k])).join('')}${pill('all', 'Tất cả', apps.length)}</div>`;
    const emptyTx = !apps.length ? trongChuaCo('đơn đăng ký nào')
      : regFilter === 'pending' ? 'Không có đơn đăng ký chờ duyệt.'
        : `${trongKhongKhop('đơn đăng ký')} ${nutXoaLoc(`data-act="regGo" data-args='["all"]'`)}`;
    // BL-117: đã duyệt + tới ngày dự kiến mà chưa ai xác nhận đã vào -> BQL xác nhận (Check-in ghi ngày
    // thật) hoặc bấm "Không đến" (khoá hồ sơ, nhả chỗ). Tới lúc đó họ KHÔNG được tính là đang ở.
    banner = canXuLyPhongPanel('checkin');
    body = pills + (shown.length ? `<div class="table-wrap card-tbl"><table><thead><tr><th>Ngày gửi</th><th>Họ tên</th><th>SĐT</th><th>GT</th><th>Hình thức</th><th>Muốn nhận phòng</th><th>Nguyện vọng</th><th>Trạng thái</th><th></th></tr></thead><tbody>
      ${shown.map(a => `<tr>
        <td data-label="Ngày gửi">${fmtDate(a.created_at)}</td>
        <td>${a.student_id ? `<a href="#" data-act="studentDetail" data-args='[${a.student_id}]' title="Xem chi tiết học viên"><strong>${esc(a.name)}</strong></a>` : `<strong>${esc(a.name)}</strong>`}${a.class_name ? `<div class="muted" style="font-size:11px">${esc(a.class_name)}</div>` : ''}${a.facility_name ? `<div class="sub2">${IC.building} ${esc(a.facility_name)}</div>` : ''}</td>
        <td data-label="SĐT">${esc(a.phone)}</td><td data-label="Giới tính">${genderLabel(a.gender)}</td>
        <td data-label="Hình thức" class="muted" style="font-size:12px">${RENTAL_LABEL[a.rental_type] || 'Thuê ghép'}</td>
        <td data-label="Muốn nhận phòng" style="font-size:12px;white-space:nowrap">${a.desired_check_in ? fmtDate(a.desired_check_in) : '<span class="muted">chưa nêu</span>'}</td>
        <td data-label="Nguyện vọng" style="font-size:12px">${a.pref ? esc(a.pref) : (a.wants_washing || a.wants_parking || a.plate || a.note || a.admin_note ? '' : '<span class="muted">—</span>')}${a.wants_washing || a.wants_parking || a.plate ? `<div style="margin-top:3px">${a.wants_washing ? `<span class="badge gray">${IC.washer} Máy giặt</span> ` : ''}${a.wants_parking || a.plate ? `<span class="badge gray">${IC.bike} Gửi xe${a.plate ? ' · ' + esc(a.plate) : ''}</span>` : ''}</div>` : ''}${a.note ? `<div class="muted" style="margin-top:3px">${esc(a.note)}</div>` : ''}${noteLine(a.admin_note)}</td>
        <td data-label="Trạng thái"><span class="badge ${nhanTTDon(a.status)[1]}">${nhanTTDon(a.status)[0]}</span></td>
        <td class="num"><div class="rowbtns" style="justify-content:flex-end">
          ${a.status === 'pending' ? `<button class="btn sm green" data-act="approveForm" data-args='[${a.id}]'>${IC.check} Duyệt</button><button class="btn sm" data-act="rejectApp" data-args='[${a.id}]'>Từ chối</button>` : ''}
          <button class="btn sm ghost" title="Ghi chú" data-act="noteForm" data-args='["app", ${a.id}]'>${IC.filePen}</button>
          <button class="btn sm ghost" title="Xóa đơn" data-act="delApp" data-args='[${a.id}]'>${IC.trash}</button>
        </div></td></tr>`).join('')}
    </tbody></table></div>` : `<div class="empty">${emptyTx}</div>`);
  } else if (view === 'checkout') {
    // Mặc định chỉ đơn CHỜ XÁC NHẬN (cùng con số với ô "Trả phòng" ở Tổng quan); pill xem trạng thái khác.
    const cc = { pending: 0, done: 0, rejected: 0 };
    couts.forEach(c => { cc[c.status] = (cc[c.status] || 0) + 1; });
    const shownC = coutFilter === 'all' ? couts : couts.filter(c => c.status === coutFilter);
    const pillC = (f, tx, n) => `<button class="btn sm ${coutFilter === f ? 'pri' : ''}" data-act="coutGo" data-args='["${f}"]' aria-pressed="${coutFilter === f}">${tx} (${n})</button>`;
    const pillsC = `<div class="pill-row" style="padding:12px 14px 0">${['pending', 'done', 'rejected'].map(k => pillC(k, nhanTTDon(k)[0], cc[k])).join('')}${pillC('all', 'Tất cả', couts.length)}</div>`;
    const emptyC = !couts.length ? trongChuaCo('đơn trả phòng nào')
      : coutFilter === 'pending' ? 'Không có đơn trả phòng chờ duyệt.'
        : `${trongKhongKhop('đơn trả phòng')} ${nutXoaLoc(`data-act="coutGo" data-args='["all"]'`)}`;
    hd = `${IC.logOut} Đơn trả phòng (${shownC.length})`;
    banner = canXuLyPhongPanel('checkout');
    body = pillsC + (shownC.length ? `<div class="table-wrap card-tbl"><table><thead><tr><th>Ngày gửi</th><th>Học viên</th><th>Phòng</th><th>Ngày trả</th><th>Lý do</th><th>Trạng thái</th><th></th></tr></thead><tbody>
      ${shownC.map(c => `<tr>
        <td data-label="Ngày gửi">${fmtDate(c.created_at)}</td>
        <td>${c.student_id ? `<a href="#" data-act="studentDetail" data-args='[${c.student_id}]' title="Xem chi tiết học viên">${esc(c.student_name || '—')}</a>` : esc(c.student_name || '—')}</td><td data-label="Phòng">${(studentById(c.student_id) || {}).room_id ? `<a href="#" data-act="roomDetail" data-args='[${(studentById(c.student_id) || {}).room_id}]' title="Xem chi tiết phòng">${esc(c.room_name || '—')}</a>` : esc(c.room_name || '—')}</td>
        ${/* Ngày trả = lịch MỚI NHẤT trên hồ sơ (đổi lịch sau khi duyệt thì cột này đổi theo); ngày xin ban đầu
              chỉ còn trong lịch sử hồ sơ — owner chốt 26/08: hiển thị cái mới nhất thôi. */''}
        <td data-label="Ngày trả">${fmtDate(c.status === 'done' ? (c.student_check_out || c.student_planned_check_out || c.desired_date) : c.desired_date)}</td>
        <td data-label="Lý do">${REASON_LABEL[c.reason] || 'Khác'}${c.note ? `<div class="muted" style="font-size:12px">${esc(c.note)}</div>` : ''}${noteLine(c.admin_note)}</td>
        <td data-label="Trạng thái">${nhanDonTraPhong(c)}</td>
        <td class="num"><div class="rowbtns" style="justify-content:flex-end">
          ${c.status === 'pending' ? `<button class="btn sm green" data-act="confirmCout" data-args='[${c.id}]' title="Duyệt lịch trả dự kiến — chưa phải trả phòng thật">Duyệt</button><button class="btn sm" data-act="rejectCout" data-args='[${c.id}]'>Từ chối</button>` : ''}
          <button class="btn sm ghost" title="Ghi chú" data-act="noteForm" data-args='["cout", ${c.id}]'>${IC.filePen}</button>
        </div></td></tr>`).join('')}
    </tbody></table></div>` : `<div class="empty">${emptyC}</div>`);
  } else if (view === 'repair') {
    // Chỉ báo hư hỏng cơ sở vật chất (category=damage) → duyệt & chuyển bảo trì.
    // Mặc định chỉ việc CHƯA XONG (cùng con số với ô "Bảo trì" ở Tổng quan); pill xem đã xử lý / tất cả.
    const dsAll = damage.filter(d => (d.category || 'damage') === 'damage');
    const ds = dmgFilter === 'all' ? dsAll : dmgFilter === 'done' ? dsAll.filter(d => d.status === 'done') : dsAll.filter(d => d.status !== 'done');
    const pillD = (f, tx, n) => `<button class="btn sm ${dmgFilter === f ? 'pri' : ''}" data-act="dmgGo" data-args='["${f}"]' aria-pressed="${dmgFilter === f}">${tx} (${n})</button>`;
    const pillsD = `<div class="pill-row" style="padding:12px 14px 0">${pillD('open', 'Chưa xong', dsAll.filter(d => d.status !== 'done').length)}${pillD('done', 'Đã xử lý', dsAll.filter(d => d.status === 'done').length)}${pillD('all', 'Tất cả', dsAll.length)}</div>`;
    const tbl = pillsD + (ds.length ? `<div class="table-wrap card-tbl"><table><thead><tr><th>Ngày</th><th>Học viên</th><th>Phòng</th><th>Nội dung</th><th>Trạng thái</th><th></th></tr></thead><tbody>
      ${ds.map(d => `<tr>
        <td data-label="Ngày">${fmtDate(d.created_at)}</td>
        <td>${d.student_id ? `<a href="#" data-act="studentDetail" data-args='[${d.student_id}]' title="Xem chi tiết học viên">${esc(d.student_name || '—')}</a>` : esc(d.student_name || '—')}</td><td data-label="Phòng">${d.room_id ? `<a href="#" data-act="roomDetail" data-args='[${d.room_id}]' title="Xem chi tiết phòng">${esc(d.room_name || '—')}</a>` : esc(d.room_name || '—')}</td>
        <td data-label="Nội dung"><strong>${esc(d.title)}</strong>${d.description ? `<div class="muted" style="font-size:12px">${esc(d.description)}</div>` : ''}${noteLine(d.admin_note)}</td>
        <td data-label="Trạng thái">${d.status === 'done' ? '<span class="badge green">Đã xử lý</span>'
          : d.status === 'blocked' ? `<span class="badge red">Bảo trì: chưa xử lý được</span>${d.admin_note ? `<div style="font-size:11px;color:var(--red-ink)">Lý do: ${esc(d.admin_note)}</div>` : ''}`
          : d.assigned_at ? `<span class="badge blue">${IC.wrench} Đã chuyển bảo trì</span>`
          : d.status === 'processing' ? '<span class="badge blue">Đang xử lý</span>' : '<span class="badge amber">Mới</span>'}</td>
        <td class="num"><div class="rowbtns" style="justify-content:flex-end">
          ${!d.assigned_at && d.status !== 'done' ? `<button class="btn sm pri" data-act="assignMaint" data-args='[${d.id}]'>${IC.wrench} Duyệt & chuyển bảo trì</button>` : ''}
          <button class="btn sm ghost" title="Ghi chú" data-act="noteForm" data-args='["damage", ${d.id}]'>${IC.filePen}</button>
        </div></td></tr>`).join('')}
    </tbody></table></div>` : `<div class="empty">${!dsAll.length ? trongChuaCo('báo hư hỏng nào')
      : dmgFilter === 'open' ? 'Không có báo hư hỏng chưa xử lý.'
        : `${trongKhongKhop('báo hư hỏng')} ${nutXoaLoc(`data-act="dmgGo" data-args='["all"]'`)}`}</div>`);
    hd = `${IC.wrench} Báo hư hỏng (${ds.length})`;
    note = `${IC.info} Duyệt và chuyển bộ phận bảo trì xử lý.`;
    body = tbl;
  } else if (view === 'violations') {
    // Chuông/Tổng quan đếm SỐ HỌC VIÊN cần báo nhà trường (đủ ngưỡng, chưa báo lần nào) — bấm vào
    // phải ra đúng nhóm đó, không phải toàn bộ lượt vi phạm của mọi người.
    const theoHV = new Map();
    vios.forEach(v => { const b = theoHV.get(v.student_id) || { n: 0, daBao: false }; b.n++; if (v.notified_school) b.daBao = true; theoHV.set(v.student_id, b); });
    const hvCanBao = id => { const b = theoHV.get(id); return !!b && b.n >= threshold && !b.daBao; };
    const soHVCanBao = [...theoHV.keys()].filter(hvCanBao).length;
    const dsVio = vioFilter === 'canbao' ? vios.filter(v => hvCanBao(v.student_id)) : vios;
    const pillV = (f, tx, n) => `<button class="btn sm ${vioFilter === f ? 'pri' : ''}" data-act="vioGo" data-args='["${f}"]'
      aria-pressed="${vioFilter === f}">${tx} <span class="badge ${vioFilter === f ? '' : 'gray'}">${n}</span></button>`;
    const pillsV = `<div class="pill-row" style="padding:12px 14px 0">
      ${pillV('canbao', `${IC.alert} Cần báo nhà trường`, soHVCanBao + ' học viên')}${pillV('all', 'Tất cả', vios.length + ' lượt')}</div>`;
    const vioRows = dsVio.map(v => `<tr>
      <td data-label="Ngày">${fmtDate(v.date)}</td>
      <td><a href="#" data-act="studentDetail" data-args='[${v.student_id}]'><strong>${esc(v.student_name)}</strong></a>${v.student_code ? `<div class="muted" style="font-size:11px">${esc(v.student_code)}</div>` : ''}${v.room_name ? `<div class="muted" style="font-size:11px">${(studentById(v.student_id) || {}).room_id ? `<a href="#" data-act="roomDetail" data-args='[${(studentById(v.student_id) || {}).room_id}]' title="Xem chi tiết phòng">${esc(v.room_name)}</a>` : esc(v.room_name)}</div>` : ''}</td>
      <td data-label="Loại vi phạm">${esc(v.type_name)}${v.note ? `<div class="muted" style="font-size:12px">${esc(v.note)}</div>` : ''}</td>
      <td data-label="Mức độ">${vioSevBadge(v.severity)}</td>
      <td data-label="Lần" class="num"><span class="badge ${v.level >= threshold ? 'red' : 'gray'}">Lần ${v.level}</span></td>
      <td data-label="Nhà trường">${v.notified_school ? '<span class="badge green">Đã báo</span>' : (v.level >= threshold ? '<span class="badge amber">Cần báo</span>' : '<span class="muted">—</span>')}</td>
      <td class="num"><div class="rowbtns" style="justify-content:flex-end">
        ${v.level >= threshold && !v.notified_school ? `<button class="btn sm" data-act="notifySchool" data-args='[${v.student_id}]'>${IC.inbox} Gửi email</button>` : ''}
        <button class="btn sm ghost" data-act="delViolation" data-args='[${v.id}]' data-mota="${esc(`"${v.type_name || ''}" ngày ${fmtDate(v.date)} của ${v.student_name || ''}`)}" title="Xóa vi phạm">${IC.trash}</button>
      </div></td></tr>`).join('');
    hd = vioFilter === 'canbao'
      ? `${IC.alert} Vi phạm cần báo nhà trường (${soHVCanBao} học viên · ${dsVio.length} lượt)`
      : `${IC.alert} Danh sách vi phạm (${dsVio.length})`;
    actions = `<button class="btn sm" data-act="violationStatsModal">${IC.trendingUp} Thống kê</button>
      <button class="btn sm pri" data-act="violationForm">${IC.plus} Ghi nhận vi phạm</button>`;
    banner = (vstats && vstats.needMail) ? `<div class="bang-tin" style="background:var(--red-bg);border-color:#e3b8ad;color:var(--red-ink)">${IC.alert} <strong>${vstats.needMail} học viên</strong> vi phạm từ ${threshold} lần trở lên cần báo nhà trường. Cấu hình SMTP trong <a href="#" data-act="adminGo" data-args='["settings"]'>Cài đặt</a> để gửi email tự động, hoặc bấm <strong>Gửi email</strong> ở từng dòng.</div>` : '';
    body = pillsV + (dsVio.length ? `<div class="table-wrap card-tbl"><table><thead><tr><th>Ngày</th><th>Học viên</th><th>Loại vi phạm</th><th>Mức độ</th><th class="num">Lần</th><th>Nhà trường</th><th></th></tr></thead><tbody>${vioRows}</tbody></table></div>`
      : `<div class="empty">${!vios.length ? `${trongChuaCo('vi phạm nào')} Bấm <strong>Ghi nhận vi phạm</strong> hoặc mở chi tiết học viên.` : 'Không có học viên vi phạm cần báo nhà trường.'}</div>`);
  } else {
    // Hộp thư góp ý: học viên báo vi phạm / cần hỗ trợ khác (category violation, other).
    // Badge trên menu đếm việc CHƯA XONG nên màn mặc định cũng mở đúng nhóm đó (giống Báo hư hỏng).
    const fbAll = damage.filter(d => ['violation', 'other'].includes(d.category));
    const fb = fbFilter === 'all' ? fbAll : fbFilter === 'done' ? fbAll.filter(d => d.status === 'done') : fbAll.filter(d => d.status !== 'done');
    const pillF = (f, tx, n) => `<button class="btn sm ${fbFilter === f ? 'pri' : ''}" data-act="fbGo" data-args='["${f}"]' aria-pressed="${fbFilter === f}">${tx} (${n})</button>`;
    const pillsF = `<div class="pill-row" style="padding:12px 14px 0">${pillF('open', 'Chưa xong', fbAll.filter(d => d.status !== 'done').length)}${pillF('done', 'Đã xử lý', fbAll.filter(d => d.status === 'done').length)}${pillF('all', 'Tất cả', fbAll.length)}</div>`;
    const tbl = pillsF + (fb.length ? `<div class="table-wrap card-tbl"><table><thead><tr><th>Ngày</th><th>Loại</th><th>Học viên</th><th>Phòng</th><th>Nội dung</th><th>Trạng thái</th><th></th></tr></thead><tbody>
      ${fb.map(d => `<tr>
        <td data-label="Ngày">${fmtDate(d.created_at)}</td>
        <td data-label="Loại">${supCatBadge(d.category)}</td>
        <td>${d.student_id ? `<a href="#" data-act="studentDetail" data-args='[${d.student_id}]' title="Xem chi tiết học viên">${esc(d.student_name || '—')}</a>` : esc(d.student_name || '—')}</td><td data-label="Phòng">${d.room_id ? `<a href="#" data-act="roomDetail" data-args='[${d.room_id}]' title="Xem chi tiết phòng">${esc(d.room_name || '—')}</a>` : esc(d.room_name || '—')}</td>
        <td data-label="Nội dung"><strong>${esc(d.title)}</strong>${d.description ? `<div class="muted" style="font-size:12px">${esc(d.description)}</div>` : ''}${noteLine(d.admin_note)}</td>
        <td data-label="Trạng thái">${d.status === 'done' ? '<span class="badge green">Đã xử lý</span>' : d.status === 'processing' ? '<span class="badge blue">Đang xử lý</span>' : '<span class="badge amber">Mới</span>'}</td>
        <td class="num"><div class="rowbtns" style="justify-content:flex-end">
          ${d.status === 'new' ? `<button class="btn sm" data-act="setDamage" data-args='[${d.id},"processing"]'>Đang xử lý</button>` : ''}
          ${d.category === 'violation' ? `<button class="btn sm" data-act="vioFromFeedback" data-args='[${d.id}]'>${IC.alert} Ghi nhận vi phạm</button>` : ''}
          ${d.status !== 'done' ? `<button class="btn sm green" data-act="setDamage" data-args='[${d.id},"done"]'>${IC.check} Xong</button>` : `<button class="btn sm" data-act="setDamage" data-args='[${d.id},"new"]'>Mở lại</button>`}
          <button class="btn sm ghost" title="Ghi chú" data-act="noteForm" data-args='["damage", ${d.id}]'>${IC.filePen}</button>
        </div></td></tr>`).join('')}
    </tbody></table></div>` : `<div class="empty">${!fbAll.length ? trongChuaCo('góp ý / yêu cầu hỗ trợ nào')
      : fbFilter === 'open' ? 'Không có góp ý / yêu cầu hỗ trợ chưa xử lý.'
        : `${trongKhongKhop('góp ý / yêu cầu hỗ trợ')} ${nutXoaLoc(`data-act="fbGo" data-args='["all"]'`)}`}</div>`);
    hd = `${IC.inbox} Góp ý / yêu cầu hỗ trợ (${fb.length})`;
    body = tbl;
  }
  el('content').innerHTML = `${banner}<div class="panel" id="pnDon"><div class="hd"><h2>${hd}</h2>${actions ? `<div class="toolbar">${actions}</div>` : ''}</div>${note ? `<div class="pad muted" style="font-size:12.5px">${note}</div>` : ''}${body}</div>`;
  if (cuonToiDon) el('pnDon').scrollIntoView({ block: 'start' });
}
function regGo(f) { regFilter = f; viewRequests(); }   // BL-59: đổi bộ lọc trạng thái đơn đăng ký
function coutGo(f) { coutFilter = f; viewRequests(); }
// Khối "chờ xác nhận" (BL-117): đã tới ngày dự kiến mà chưa ai bấm xác nhận. Mọi con số/nút ở đây đi
// theo liveStatus dùng chung, không tự đếm.
const _quaNgay = iso => Math.max(0, Math.floor((Date.parse(today()) - Date.parse(String(iso).slice(0, 10))) / DAY_MS));
// Khối đầu màn Đăng ký / Trả phòng: tiêu đề là ĐÚNG con số trên thẻ Tổng quan (cùng nguoiCanXuLyPhong).
function canXuLyPhongPanel(kind) {
  const n = nguoiCanXuLyPhong(kind);
  if (!n.tong) return '';
  const vao = kind === 'checkin';
  const phan = [
    n.bienBan ? `${n.bienBan} có biên bản an ninh chờ xác nhận` : '',
    n.ngay ? `${n.ngay} đã tới ngày dự kiến ${vao ? 'vào' : 'trả'}` : '',
  ].filter(Boolean).join(' · ');
  const trung = n.trung ? ` · ${n.trung} người nằm ở cả hai nhóm nên chỉ đếm một lần` : '';
  return `<div class="panel"><div class="hd"><h2>${vao ? IC.key : IC.logOut} ${vao ? 'Nhận phòng' : 'Trả phòng'} — ${n.tong} người cần xác nhận</h2></div>
    <div class="pad muted" style="font-size:12.5px">${phan}${trung}</div>
    ${bienBanChoDuyetHTML(kind)}${vao ? choXacNhanVaoHTML() : choXacNhanRaHTML()}<div style="height:14px"></div></div>`;
}
function choXacNhanVaoHTML() {
  const ds = ST.students.filter(choXacNhanVao).sort((a, b) => String(a.planned_check_in).localeCompare(String(b.planned_check_in)));
  if (!ds.length) return '';
  return `<div class="bang-tin" style="margin:12px 14px 0;display:block">
    <div class="flex" style="justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
      <strong>${IC.alert} Chờ xác nhận nhận phòng (${ds.length})</strong>
      <span class="muted" style="font-size:12.5px">Đã tới ngày dự kiến mà chưa ai xác nhận — chưa tính là đang ở, chưa lập phiếu.</span>
    </div>
    <div class="table-wrap" style="margin-top:8px"><table>
      <thead><tr><th>Học viên</th><th>Phòng</th><th>Dự kiến vào</th><th class="num">Quá hạn</th><th></th></tr></thead>
      <tbody>${ds.map(s => `<tr>
        <td><a href="#" data-act="studentDetail" data-args='[${s.id}]'><strong>${esc(s.name)}</strong></a>${s.code ? `<div class="sub2">${esc(s.code)}</div>` : ''}</td>
        <td data-label="Phòng">${esc(s.room_name || '—')}</td>
        <td data-label="Dự kiến vào">${fmtDate(s.planned_check_in)}</td>
        <td class="num" data-label="Quá hạn">${_quaNgay(s.planned_check_in)} ngày</td>
        <td class="num"><div class="rowbtns" style="justify-content:flex-end">
          <button class="btn sm green" data-act="checkInForm" data-args='[${s.id}]'>${IC.key} Xác nhận đã vào</button>
          <button class="btn sm ghost" title="Không đến ở: khoá hồ sơ, nhả chỗ" data-act="khongDenForm" data-args='[${s.id}]'>Không đến</button>
        </div></td></tr>`).join('')}</tbody></table></div></div>`;
}
function choXacNhanRaHTML() {
  const ds = ST.students.filter(choXacNhanRa).sort((a, b) => String(a.planned_check_out).localeCompare(String(b.planned_check_out)));
  if (!ds.length) return '';
  return `<div class="bang-tin" style="margin:12px 14px 0;display:block">
    <div class="flex" style="justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
      <strong>${IC.alert} Chờ xác nhận trả phòng (${ds.length})</strong>
      <span class="muted" style="font-size:12.5px">Đã tới ngày dự kiến trả mà chưa ai xác nhận — vẫn đang ở, vẫn tính tiền tới ngày xác nhận.</span>
    </div>
    <div class="table-wrap" style="margin-top:8px"><table>
      <thead><tr><th>Học viên</th><th>Phòng</th><th>Dự kiến trả</th><th class="num">Quá hạn</th><th></th></tr></thead>
      <tbody>${ds.map(s => `<tr>
        <td><a href="#" data-act="studentDetail" data-args='[${s.id}]'><strong>${esc(s.name)}</strong></a>${s.code ? `<div class="sub2">${esc(s.code)}</div>` : ''}</td>
        <td data-label="Phòng">${esc(s.room_name || '—')}</td>
        <td data-label="Dự kiến trả">${fmtDate(s.planned_check_out)}</td>
        <td class="num" data-label="Quá hạn">${_quaNgay(s.planned_check_out)} ngày</td>
        <td class="num"><div class="rowbtns" style="justify-content:flex-end">
          <button class="btn sm danger" data-act="checkOutForm" data-args='[${s.id}]'>${IC.logOut} Xác nhận đã trả</button>
        </div></td></tr>`).join('')}</tbody></table></div></div>`;
}
// "Không đến" = khoá hồ sơ với lý do — owner chốt: khoá là vô hiệu hoá tất cả, nhả chỗ, không tính tiền.
async function khongDenForm(id) {
  const s = studentById(id); if (!s) return;
  if (!(await xacNhan(`${s.name} không đến nhận phòng?\n\nHồ sơ sẽ bị khoá (lý do: không đến), chỗ đã đặt được nhả ra. Mở khoá được sau nếu học viên quay lại.`, { dongY: 'Khoá hồ sơ', nguyHiem: true }))) return;
  const r = await guard(() => API.deleteStudent(id, 'Không đến nhận phòng (dự kiến ' + fmtDate(s.planned_check_in) + ')'));
  if (r === null) return;
  await refreshCache(); toast('Đã khoá hồ sơ — chỗ đã nhả'); viewRequests();
}
function dmgGo(f) { dmgFilter = f; viewRequests(); }
function fbGo(f) { fbFilter = f; viewRequests(); }
function vioGo(f) { vioFilter = f; viewRequests(); }
// Đi từ một CON SỐ (ô Tổng quan, chuông, badge menu) sang màn danh sách: đặt đúng bộ lọc TRƯỚC khi
// sang, để số bấm vào == số hiện ra. Không có bước này thì rơi vào bộ lọc của lần xem trước.
// muc = 'don': cuộn tới panel đơn chờ duyệt (số đơn trên chuông nằm ở panel đó, không phải khối đầu trang).
// Cuộn sau khi viewRequests VẼ XONG — màn này còn chờ tải API nên hẹn giờ cố định sẽ trượt.
let _cuonPanelDon = false;
function nhanPhongGo(muc) { regFilter = 'pending'; _cuonPanelDon = muc === 'don'; adminGo('reg'); }
function traPhongGo(muc) { coutFilter = 'pending'; _cuonPanelDon = muc === 'don'; adminGo('checkout'); }
function baoTriGo() { dmgFilter = 'open'; adminGo('repair'); }
function gopYGo() { fbFilter = 'open'; adminGo('feedback'); }
function viPhamGo(f) { vioFilter = f || 'canbao'; adminGo('violations'); }
/* ---- Ghi chú xử lý cho đơn hỗ trợ ---- */
function noteForm(type, id) {
  const cur = (type === 'app' ? (ST.applications.find(a => a.id === id) || {}).admin_note
    : type === 'cout' ? (ST.couts.find(c => c.id === id) || {}).admin_note
      : (ST.damage.find(d => d.id === id) || {}).admin_note) || '';
  openModal(`
    <div class="mh"><h3>${IC.filePen} Ghi chú xử lý</h3><button class="x" aria-label="Đóng" data-act="modalBack">×</button></div>
    <div class="mb"><div class="field"><label>Ghi chú nội bộ <span class="opt">(chỉ quản lý thấy)</span></label><textarea id="nf_note" rows="4" placeholder="VD: đã gọi điện, hẹn xử lý…">${esc(cur || '')}</textarea></div></div>
    <div class="mf"><button class="btn" data-act="modalBack">Hủy</button><button class="btn pri" data-act="saveNote" data-args='["${type}", ${id}]'>Lưu ghi chú</button></div>`);
  setTimeout(() => el('nf_note').focus(), 50);
}
async function saveNote(type, id) {
  const note = el('nf_note').value.trim();
  if (type === 'app') await guard(() => API.setAppNote(id, note));
  else if (type === 'cout') await guard(() => API.setCoutNote(id, note));
  else { const d = ST.damage.find(x => x.id === id) || {}; await guard(() => API.updateDamage(id, { status: d.status || 'new', admin_note: note })); }
  await napLai('applications', 'couts', 'damage'); await luuXongVeLai(veLaiNen); toast('Đã lưu ghi chú');
}
const noteLine = n => n ? `<div class="sub2" style="color:var(--brand-d);white-space:pre-wrap;margin-top:3px">${IC.filePen} ${esc(n)}</div>` : '';
// Duyệt đơn chỉ chốt LỊCH (planned_check_out). "Đã trả phòng" chỉ khi hồ sơ có ngày trả THẬT
// (đã xác nhận). Lịch đã qua mà chưa xác nhận -> "Chờ xác nhận trả" để BQL vào ô Trả phòng chốt.
function nhanDonTraPhong(c) {
  if (c.status === 'rejected' || c.status !== 'done') {
    const [nhan, mau] = nhanTTDon(c.status === 'rejected' ? 'rejected' : 'pending');
    return `<span class="badge ${mau}">${nhan}</span>`;
  }
  if (c.student_check_out) return `<span class="badge green">Đã trả phòng · ${fmtDate(c.student_check_out)}</span>`;
  const ngay = String(c.student_planned_check_out || c.desired_date || '').slice(0, 10);
  if (ngay && ngay > today()) {
    return `<span class="badge blue" title="Đã duyệt lịch — tới ${fmtDate(ngay)} Ban Quản lý xác nhận trả phòng thật">Đã duyệt · trả ${fmtDate(ngay)}</span>`;
  }
  return `<span class="badge amber" title="Tới lịch rồi nhưng chưa ai xác nhận học viên đã rời — vào Tổng quan › Trả phòng để chốt">Chờ xác nhận trả${ngay ? ' · ' + fmtDate(ngay) : ''}</span>`;
}

/* ---- Vi phạm / nhắc nhở ---- */
// BL-45 #3: nối "phản ánh vi phạm" (góp ý category=violation) sang form ghi nhận vi phạm, chép sẵn nội dung.
// studentId=0 -> dropdown BẬT để QL tự chọn người BỊ phản ánh (người bị nêu là chữ tự do, tránh gắn sai).
function vioFromFeedback(id) {
  const d = (ST.damage || []).find(x => x.id === id) || {};
  const who = d.student_name ? `${d.student_name}${d.room_name ? ' · ' + d.room_name : ''}` : '';
  const prefill = `Từ phản ánh${who ? ' của ' + who : ''}: ${d.title || ''}${d.description ? ' — ' + d.description : ''}`;
  violationForm(0);
  setTimeout(() => { const n = el('vf_note'); if (n) n.value = prefill; }, 60);
}
function violationForm(studentId) {
  const students = ST.students.slice().sort((a, b) => (a.name || '').localeCompare(b.name || '', 'vi'));
  const sOpts = students.map(s => `<option value="${s.id}" ${studentId === s.id ? 'selected' : ''}>${esc(s.name)}${s.code ? ' (' + esc(s.code) + ')' : ''}</option>`).join('');
  const types = (ST.vtypes || []).filter(t => t.active !== false);
  const tOpts = types.map(t => `<option value="${t.id}">${esc(t.name)} — ${VIO_SEV[t.severity] ? VIO_SEV[t.severity][0] : ''}</option>`).join('');
  const thr = (ST.settings && ST.settings.violation_mail_threshold) || 3;
  openModal(`
    <div class="mh"><h3>${IC.alert} Ghi nhận vi phạm</h3><button class="x" aria-label="Đóng" data-act="modalBack">×</button></div>
    <div class="mb">
      <div class="field"><label>Học viên ${SAO}</label><select id="vf_stu" ${studentId ? 'disabled' : ''}>${studentId ? '' : '<option value="">— Chọn học viên —</option>'}${sOpts}</select></div>
      <div class="grid2">
        <div class="field"><label>Loại vi phạm ${SAO}</label><select id="vf_type">${tOpts ? '<option value="">— Chọn loại vi phạm —</option>' + tOpts : '<option value="">(Chưa có loại vi phạm)</option>'}</select>
          ${tOpts ? '' : Auth.user.role === 'admin'
    ? '<div class="sub2" style="margin-top:4px"><a href="#" data-close data-act="gotoLoaiViPham">Thêm loại vi phạm trong Cài đặt</a></div>'
    : '<div class="sub2" style="margin-top:4px">Nhờ quản trị viên thêm loại vi phạm trong Cài đặt.</div>'}</div>
        <div class="field"><label>Ngày</label><input id="vf_date"></div>
      </div>
      <div class="field"><label>Ghi chú / diễn giải</label><textarea id="vf_note" rows="2" placeholder="Mô tả cụ thể sự việc…"></textarea></div>
      <div class="hint">${IC.info} Khi học viên vi phạm đủ <strong>${thr} lần</strong>, hệ thống sẽ gửi email cho nhà trường (nếu đã cấu hình SMTP trong Cài đặt).</div>
    </div>
    <div class="mf"><button class="btn" data-act="modalBack">Hủy</button><button class="btn pri" data-act="saveViolation" data-args='[${studentId || 0}]'>Lưu vi phạm</button></div>`);
  attachDate(el('vf_date'), today());
}
async function saveViolation(studentId) {
  const sid = studentId || +el('vf_stu').value;
  const type_id = +el('vf_type').value || null;
  if (!sid) return loiTaiO('vf_stu', 'Chọn học viên');
  if (!type_id) return loiTaiO('vf_type', 'Chọn loại vi phạm (thêm trong Cài đặt nếu chưa có)');
  const r = await guard(() => API.createViolation({ student_id: sid, type_id, date: el('vf_date').dataset.iso, note: el('vf_note').value.trim() }));
  await refreshCache(); await luuXongVeLai(veLaiNen);
  if (r.mail && r.mail.queued) toast(`Đã ghi vi phạm lần ${r.level} · đang gửi email nhà trường…`);
  else toast(`Đã ghi nhận vi phạm lần ${r.level}`);
}
async function delViolation(id, studentId) {
  const moTa = (this && this.dataset && this.dataset.mota) || 'này';
  if (!(await xacNhan(`Xóa vi phạm ${moTa}?`, { dongY: 'Xóa vi phạm', nguyHiem: true }))) return;
  await guard(() => API.deleteViolation(id)); await napLai('students', 'vstats'); toast('Đã xóa vi phạm');
  await luuXongVeLai(veLaiNen);
}
async function notifySchool(studentId) {
  const hv = studentById(studentId);
  if (!(await xacNhan(`Gửi email thông báo vi phạm của ${hv ? hv.name : 'học viên này'} cho nhà trường?`, { dongY: 'Gửi email' }))) return;
  const r = await guard(() => API.notifyViolation(studentId));
  await refreshCache();
  if (r.mail && r.mail.sent) toast('Đã gửi email cho nhà trường');
  else {
    const lyDo = (r.mail && r.mail.reason) || 'Kiểm tra cấu hình email ở Cài đặt';
    toast('Chưa gửi được email — ' + lyDo.charAt(0).toLowerCase() + lyDo.slice(1), 'err');
  }
  if (el('overlay').classList.contains('show')) studentDetail(studentId); else veLaiNen();
}
let _vpKhoang = null;
async function violationStatsModal() {
  _vpKhoang = _vpKhoang || locTGDoc('vipham');
  const st = await guard(() => API.violationStats(_vpKhoang));
  openModal(thongKeViPhamHTML(st), true);
}
function thongKeViPhamHTML(st) {
  const sev = k => (st.bySeverity.find(x => x.severity === k) || { c: 0 }).c;
  const locNam = locTG('vipham', _vpKhoang, async k => {
    _vpKhoang = k;
    const moi = await guard(() => API.violationStats(k));
    modalThay(thongKeViPhamHTML(moi));
  }, { max: today().slice(0, 4) + '-12-31' });
  return `
    <div class="mh"><h3>${IC.trendingUp} Thống kê vi phạm</h3><button class="x" aria-label="Đóng" data-act="modalBack">×</button></div>
    <div class="mb">
      <div class="loc-tg-dong">${locNam}</div>
      <div class="kpis" style="margin-bottom:16px">
        <div class="kpi"><span class="ic ic-gray">${IC.alert}</span><div><div class="v">${st.total}</div><div class="l">Tổng lượt vi phạm</div></div></div>
        <div class="kpi"><span class="ic ic-red">${IC.inbox}</span><div><div class="v">${st.needMail}</div><div class="l">HV cần báo nhà trường (≥${st.threshold})</div></div></div>
        <div class="kpi"><span class="ic ic-amber">${IC.flag}</span><div><div class="v">${sev('severe')}</div><div class="l">Vi phạm nghiêm trọng</div></div></div>
      </div>
      <h4 style="margin:6px 0 8px">Học viên vi phạm nhiều nhất</h4>
      ${st.byStudent.length ? `<div class="table-wrap"><table><thead><tr><th>Học viên</th><th>Phòng</th><th class="num">Số lần</th><th>Lần cuối</th><th>Nhà trường</th></tr></thead><tbody>
        ${st.byStudent.slice(0, 20).map(x => `<tr><td><a href="#" data-close data-act="studentDetail" data-args='[${x.id}]'><strong>${esc(x.name)}</strong></a>${x.code ? `<div class="muted" style="font-size:11px">${esc(x.code)}</div>` : ''}</td><td>${(studentById(x.id) || {}).room_id ? `<a href="#" data-close data-act="roomDetail" data-args='[${(studentById(x.id) || {}).room_id}]' title="Xem chi tiết phòng">${esc(x.room_name || '—')}</a>` : esc(x.room_name || '—')}</td><td class="num"><span class="badge ${x.cnt >= st.threshold ? 'red' : 'gray'}">${x.cnt}</span></td><td>${fmtDate(x.last_date)}</td><td>${x.notified ? '<span class="badge green">Đã báo</span>' : (x.cnt >= st.threshold ? '<span class="badge amber">Cần báo</span>' : '—')}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">Chưa có dữ liệu.</p>'}
      <h4 style="margin:16px 0 8px">Theo loại vi phạm</h4>
      ${st.byType.length ? `<div class="table-wrap"><table><thead><tr><th>Loại vi phạm</th><th class="num">Số lượt</th></tr></thead><tbody>
        ${st.byType.map(x => `<tr><td>${esc(x.type_name || '—')}</td><td class="num">${x.c}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">—</p>'}
    </div>
    <div class="mf"><button class="btn" data-act="modalBack">Đóng</button></div>`;
}

function approveForm(id) {
  const a = (ST.applications || []).find(x => x.id === id);   // viewRequests da dong bo ST.applications
  if (!a) return toast('Không tìm thấy đơn', 'err');
  quenPhongMoc();
  openModal(`
    <div class="mh"><h3>${IC.check} Duyệt đơn đăng ký — ${esc(a.name)}</h3><button class="x" aria-label="Đóng" data-act="modalBack">×</button></div>
    <div class="mb">
      <p class="muted">${esc(a.phone)} · ${genderLabel(a.gender)} · ${RENTAL_LABEL[a.rental_type] || 'Thuê ghép'}${a.pref ? ' · Nguyện vọng: ' + esc(a.pref) : ''}</p>
      ${a.wants_washing || a.wants_parking || a.plate ? `<div class="bang-tin">Dịch vụ đăng ký: ${a.wants_washing ? `${IC.washer} Máy giặt ` : ''}${a.wants_parking || a.plate ? `${IC.bike} Gửi xe${a.plate ? ' (' + esc(a.plate) + ')' : ''}` : ''} — sẽ tự thêm khi duyệt.</div>` : ''}
      <div class="grid2">
        <div class="field"><label>Xếp phòng <span class="opt">(để trống nếu xếp sau)</span></label><select id="ap_room">${roomOptions('', a.gender)}</select></div>
        <div class="field"><label>Ngày dự kiến nhận phòng${a.desired_check_in ? ' <span class="opt">(học viên muốn ' + fmtDate(a.desired_check_in) + ')</span>' : ''}</label><input id="ap_date"></div>
      </div>
      <div class="hint">${IC.info} Duyệt đơn chỉ là <strong>xếp chỗ ở</strong>. <strong>Hợp đồng</strong> nhập ở màn hồ sơ học viên khi ký thật; <strong>tiền cọc</strong> tự đánh dấu đã đóng khi phiếu báo kỳ nhận phòng được đánh dấu đã thu.</div>
      <label class="check" style="margin-top:8px"><input type="checkbox" id="ap_login" checked data-change="onApLoginToggle"> ${IC.key} Tạo tài khoản đăng nhập cho học viên</label>
      <div id="apLogin" style="background:var(--bg2);padding:12px;border-radius:10px;margin-top:8px">
        <div class="field" style="margin:0"><label>Tên đăng nhập <span class="opt">(để trống sẽ dùng SĐT)</span></label><input id="ap_user" value="${esc(a.phone || '')}"></div>
        <div class="hint" style="margin-top:8px">${IC.key} Mật khẩu do máy tự tạo và chỉ hiện <strong>một lần</strong> sau khi lưu — đưa tận tay học viên, lần đầu đăng nhập học viên phải đổi.</div>
      </div>
    </div>
    <div class="mf"><button class="btn" data-act="modalBack">Hủy</button><button class="btn pri" data-act="doApprove" data-args='[${a.id}]'>Duyệt</button></div>`);
  attachDate(el('ap_date'), (a.desired_check_in || '').slice(0, 10) || today(), { choTrong: 1, gt: a.gender });
  noNgayVoiPhong(el('ap_date'), 'ap_room', a.gender);   // BL-107: chỗ trống theo ngày vào, không theo hôm nay
}
async function doApprove(id) {
  // Không gửi hợp đồng/cọc: máy chủ để mặc định "chưa ký HĐ" + "chưa đóng cọc" khi vắng các ô này.
  const body = {
    room_id: el('ap_room').value || null, check_in_date: el('ap_date').dataset.iso,
  };
  // Không gửi login_password: máy chủ tự sinh rồi trả về một lần (credentialModal).
  if (el('ap_login').checked) { body.create_login = true; body.login_username = el('ap_user').value.trim(); }
  const r = await guard(() => withDuplicateGuide(() => withOverloadConfirm(ok => API.approveApplication(id, { ...body, confirm_overload: ok }))));
  if (r === null) return; // đã có hồ sơ (modal kia đã chỉ đường) hoặc hủy ở hộp xác nhận quá tải
  await refreshCache(); await luuXongVeLai(veLaiNen);
  if (r.account) credentialModal(r.account.username, r.account.password, 'Đã duyệt đơn và tạo tài khoản.');
  else toast('Đã duyệt đơn — đã tạo hồ sơ học viên');
}
// BL-30: hộp tài khoản có nút Sao chép thay alert() (alert không copy được, dễ gõ sai khi gửi HV).
// dauDong: câu mở đầu theo việc vừa làm (duyệt đơn / cấp tài khoản / đặt lại mật khẩu).
function credentialModal(username, password, dauDong) {
  openModal(`
    <div class="mh"><h3>${IC.key} Tài khoản đăng nhập học viên</h3><button class="x" aria-label="Đóng" data-act="modalBack">×</button></div>
    <div class="mb">
      <div class="bang-tin">${IC.checkCircle} ${esc(dauDong || 'Đã tạo mật khẩu mới.')} Gửi thông tin này cho học viên — <strong>đóng hộp là không xem lại được</strong> (cần cấp lại thì vào hồ sơ học viên, bấm Đặt lại mật khẩu).</div>
      <div class="field"><label>Tên đăng nhập</label>
        <div class="flex" style="gap:6px"><input id="cred_user" value="${esc(username)}" readonly style="flex:1">
        <button type="button" class="btn sm" data-act="copyCred" data-args='["cred_user"]'>${IC.clipboard} Sao chép</button></div></div>
      <div class="field" style="margin-bottom:0"><label>Mật khẩu</label>
        <div class="flex" style="gap:6px"><input id="cred_pass" value="${esc(password)}" readonly style="flex:1">
        <button type="button" class="btn sm" data-act="copyCred" data-args='["cred_pass"]'>${IC.clipboard} Sao chép</button></div></div>
    </div>
    <div class="mf"><button class="btn" data-act="modalBack">Đóng</button><button class="btn pri" data-act="copyCredBoth">${IC.clipboard} Sao chép cả hai</button></div>`);
}
function copyCred(inputId) { const inp = el(inputId); if (inp) copyToClipboard(inp.value); }
function copyCredBoth() { copyToClipboard(`Tên đăng nhập: ${el('cred_user').value}\nMật khẩu: ${el('cred_pass').value}`); }
const tenDon = id => ((ST.applications || []).find(a => a.id === id) || {}).name || '';
async function rejectApp(id) {
  if (!(await xacNhan(`Từ chối đơn đăng ký${tenDon(id) ? ' của ' + tenDon(id) : ''}?`, { dongY: 'Từ chối', nguyHiem: true }))) return;
  await guard(() => API.rejectApplication(id)); toast('Đã từ chối'); viewRequests();
}
async function delApp(id) {
  if (!(await xacNhan(`Xóa đơn đăng ký${tenDon(id) ? ' của ' + tenDon(id) : ''}?`, { dongY: 'Xóa đơn', nguyHiem: true }))) return;
  await guard(() => API.deleteApplication(id)); toast('Đã xóa'); viewRequests();
}
async function setDamage(id, status) { await guard(() => API.updateDamage(id, { status })); toast('Đã cập nhật'); viewRequests(); }
async function assignMaint(id) {
  const d = (ST.damage || []).find(x => x.id === id) || {};
  const moTa = [d.title ? `"${d.title}"` : '', d.room_name ? `phòng ${d.room_name}` : ''].filter(Boolean).join(' — ');
  if (!(await xacNhan(`Duyệt báo hư hỏng${moTa ? ' ' + moTa : ''} và chuyển cho bộ phận bảo trì xử lý?`, { dongY: 'Duyệt và chuyển' }))) return;
  await guard(() => API.assignMaintenance(id));
  toast('Đã chuyển cho bộ phận bảo trì'); viewRequests();
}
// BL-25: duyệt đơn trả phòng đi qua CÙNG luồng như check-out thủ công — thu chỉ số công-tơ lúc rời phòng
// (tính đúng tiền điện kỳ cuối) + xử lý tiền cọc — thay vì confirm() trống gửi {} (bỏ chốt công-tơ + cọc).
function confirmCout(id) {
  const cr = (ST.couts || []).find(c => c.id === id) || {};
  const s = cr.student_id ? studentById(cr.student_id) : null;
  const roomName = (s && s.room_name) || cr.room_name || '';
  const hasRoom = !!((s && s.room_id) || roomName);
  // BL-117: duyệt đơn = chốt LỊCH DỰ KIẾN. Ngày rời thật, chỉ số công-tơ, tiền, cọc — tất cả ở bước
  // xác nhận trả phòng (Check-out / an ninh bàn giao). Không hỏi công-tơ ở đây nữa: nhập là nhập số đoán.
  openModal(`
    <div class="mh"><h3>${IC.doorOpen} Duyệt đơn trả phòng — ${esc(cr.student_name || (s && s.name) || '')}</h3><button class="x" aria-label="Đóng" data-act="modalBack">×</button></div>
    <div class="mb">
      <div class="field"><label>Ngày dự kiến trả${hasRoom ? ` <span class="muted">· phòng ${esc(roomName)}</span>` : ''}</label><input id="cc_date"></div>
      <div class="hint">${IC.info}<span>Đây mới là <strong>lịch</strong>. Tới ngày, học viên bàn giao xong thì bấm <strong>Xác nhận đã trả</strong> (hoặc xác nhận biên bản an ninh gửi) để ghi ngày rời thật, chốt công-tơ và tính tiền. Học viên vẫn "đang ở" cho tới lúc đó.</span></div>
    </div>
    <div class="mf"><button class="btn" data-act="modalBack">Hủy</button><button class="btn green" data-act="doConfirmCout" data-args='[${id}]'>Duyệt</button></div>`);
  attachDate(el('cc_date'), cr.desired_date ? String(cr.desired_date).slice(0, 10) : today());
}
async function doConfirmCout(id) {
  const r = await guard(() => API.confirmCheckoutReq(id, { date: el('cc_date').dataset.iso }));
  if (r === null) return;
  await refreshCache(); await luuXongVeLai(veLaiNen);
  toast(`Đã duyệt — lịch trả phòng ${fmtDate(r.planned_check_out)}. Học viên vẫn đang ở tới khi xác nhận đã trả`);
}
async function rejectCout(id) {
  const ten = ((ST.couts || []).find(c => c.id === id) || {}).student_name || '';
  if (!(await xacNhan(`Từ chối đơn trả phòng${ten ? ' của ' + ten : ''}?`, { dongY: 'Từ chối', nguyHiem: true }))) return;
  await guard(() => API.rejectCheckoutReq(id)); toast('Đã từ chối'); viewRequests();
}

/* ---------- CHECK-IN / OUT ---------- */
/* ---- Biên bản bàn giao của an ninh (BL-121): quản trị xác nhận mới đổi hồ sơ ---- */
const HO_VS_NHAN = { sach: ['Sạch', 'green'], ban_nhe: ['Bẩn nhẹ', 'amber'], ban_nang: ['Bẩn nặng', 'red'] };
const hoReportById = id => (ST.hoReports || []).find(r => r.id === id);
// Mở Check-in/out từ hồ sơ hay danh sách (không kèm hoId) vẫn phải thấy biên bản an ninh ĐANG CHỜ của
// học viên đó — không thì quản trị bị hỏi lại số công-tơ mà an ninh đã bắt buộc nhập.
const hoChoCuaHV = (sid, kind) => (ST.hoReports || []).find(r => r.student_id === sid && r.kind === kind && r.status === 'pending');
const hoHuHaoText = r => {
  const ls = Array.isArray(r.damages) ? r.damages : [];
  if (!ls.length) return '';
  return ls.map(l => `${l.name} ×${l.quantity}`).join(', ') + ` = ${money(+r.damage_amount || 0)}`;
};
// Dòng tóm tắt biên bản trên đầu modal Check-in / Check-out: quản trị biết mình đang xác nhận cái gì.
const hoBanner = bb => bb ? `<div class="bang-tin" style="display:block">${IC.filePen} <strong>Biên bản #${bb.id}</strong> — an ninh ${esc(bb.created_by || '')} ghi ${fmtDate(bb.created_at)}:
    ngày thật ${fmtDate(String(bb.actual_date).slice(0, 10))}${bb.meter_reading != null ? ` · số điện <strong>${esc(String(bb.meter_reading))}</strong>` : ''}${bb.cleanliness && HO_VS_NHAN[bb.cleanliness] ? ` · vệ sinh ${HO_VS_NHAN[bb.cleanliness][0].toLowerCase()}` : ''}${bb.keys_count != null ? ` · ${bb.keys_count} chìa` : ''}${bb.plates ? ` · xe ${esc(bb.plates)}` : ''}${hoHuHaoText(bb) ? `<div style="margin-top:4px">Hư hao: ${esc(hoHuHaoText(bb))} — <em>đề xuất, đưa vào phiếu báo / tất toán cọc ở màn sẵn có</em></div>` : ''}${bb.note ? `<div class="muted" style="margin-top:4px">${esc(bb.note)}</div>` : ''}
    <div class="muted" style="font-size:12px;margin-top:4px">Số liệu đã điền sẵn bên dưới, sửa được trước khi xác nhận.</div></div>` : '';
function bienBanChoDuyetHTML(kind) {
  const ds = (ST.hoReports || []).filter(r => r.kind === kind && r.status === 'pending');
  if (!ds.length) return '';
  const laNhan = kind === 'checkin';
  return `<div class="bang-tin" style="margin:12px 14px 0;display:block;border-color:var(--brand)">
    <div class="flex" style="justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
      <strong>${IC.filePen} Biên bản ${laNhan ? 'nhận' : 'trả'} phòng an ninh gửi — chờ xác nhận (${ds.length})</strong>
      <span class="muted" style="font-size:12.5px">Xác nhận = ${laNhan ? 'nhận phòng' : 'trả phòng'} thật với số liệu an ninh đã ghi; hồ sơ chỉ đổi khi bạn bấm xác nhận.</span>
    </div>
    <div class="table-wrap" style="margin-top:8px"><table>
      <thead><tr><th>Học viên</th><th>Phòng</th><th>Ngày thật</th><th class="num">Số điện</th><th>Hư hao</th><th>Vệ sinh · chìa · xe</th><th>Ghi chú · người lập</th><th></th></tr></thead>
      <tbody>${ds.map(r => `<tr>
        <td><a href="#" data-act="studentDetail" data-args='[${r.student_id}]'><strong>${esc(r.student_name)}</strong></a>${r.student_code ? `<div class="sub2">${esc(r.student_code)}</div>` : ''}</td>
        <td data-label="Phòng">${esc(r.room_name || '—')}</td>
        <td data-label="Ngày thật">${fmtDate(String(r.actual_date).slice(0, 10))}</td>
        <td class="num" data-label="Số điện">${r.meter_reading == null ? '<span class="muted">—</span>' : esc(String(r.meter_reading))}</td>
        <td data-label="Hư hao" style="font-size:12px">${hoHuHaoText(r) ? esc(hoHuHaoText(r)) : '<span class="muted">không</span>'}</td>
        <td data-label="Vệ sinh" style="font-size:12px">${r.cleanliness && HO_VS_NHAN[r.cleanliness] ? `<span class="badge ${HO_VS_NHAN[r.cleanliness][1]}">${HO_VS_NHAN[r.cleanliness][0]}</span>` : '<span class="muted">—</span>'}${r.keys_count != null ? ` · ${r.keys_count} chìa` : ''}${r.plates ? `<div class="muted">${IC.bike} ${esc(r.plates)}</div>` : ''}</td>
        <td data-label="Ghi chú" style="font-size:12px">${r.note ? esc(r.note) : '<span class="muted">—</span>'}<div class="muted" style="font-size:11px">${esc(r.created_by || '')} · ${fmtDate(r.created_at)}</div></td>
        <td class="num"><div class="rowbtns" style="justify-content:flex-end">
          <button class="btn sm ${laNhan ? 'green' : 'danger'}" data-act="${laNhan ? 'checkInForm' : 'checkOutForm'}" data-args='[${r.student_id},${r.id}]'>${laNhan ? IC.key + ' Xác nhận đã vào' : IC.logOut + ' Xác nhận đã trả'}</button>
          <button class="btn sm ghost" title="Trả lại để an ninh lập lại" data-act="bienBanTraLai" data-args='[${r.id}]'>${IC.undo} Trả lại</button>
        </div></td></tr>`).join('')}</tbody></table></div></div>`;
}
async function bienBanTraLai(id) {
  const ly = await nhapLyDo('Trả lại biên bản cho an ninh lập lại. An ninh sẽ thấy lý do này.', { dongY: 'Trả lại', oNhap: 'Lý do trả lại' });
  if (ly === null) return;
  if (!ly) return toast('Nhập lý do trả lại', 'err');
  const r = await guard(() => API.handoverReportReturn(id, ly.trim()));
  if (r === null) return;
  try { ST.hoReports = await API.handoverReports('pending'); } catch {}
  updateNavBadges(); toast('Đã trả biên bản lại cho an ninh'); viewRequests();
}
// hoId (tuỳ chọn) = mở từ biên bản an ninh: điền sẵn số liệu, lưu qua đường xác nhận biên bản.
function checkInForm(id, hoId) {
  const s = studentById(id);
  const bb = hoId ? hoReportById(hoId) : hoChoCuaHV(id, 'checkin');
  // Đủ 2 mặt CCCD mới nhận phòng được (owner chốt 12/09/2026) — máy chủ chặn, đây là báo trước.
  const thieuCccd = [!s.has_cccd_front ? 'mặt trước' : null, !s.has_cccd_back ? 'mặt sau' : null].filter(Boolean).join(' và ');
  quenPhongMoc();
  openModal(`
    <div class="mh"><h3>${IC.key} Nhận phòng — ${esc(s.name)}</h3><button class="x" aria-label="Đóng" data-act="modalBack">×</button></div>
    <div class="mb">
      ${thieuCccd ? `<div class="bang-tin" style="display:block;border-color:var(--red)">${IC.alert} <strong>Thiếu ảnh CCCD ${thieuCccd}</strong> — chưa nhận phòng được.
        <div class="muted" style="font-size:12.5px;margin-top:4px">Hồ sơ đăng ký tạm trú gửi công an bắt buộc đủ 2 mặt. Học viên đang ở đây thì chụp bổ sung ngay, đi rồi rất khó đòi.</div>
        <button class="btn sm" style="margin-top:8px" data-act="studentForm" data-args='[${id}]'>${IC.filePen} Bổ sung ảnh CCCD</button></div>` : ''}
      ${hoBanner(bb)}
      <div class="grid2">
        <div class="field"><label>Ngày vào</label><input id="c_date"></div>
        <div class="field"><label>Phòng</label><select id="c_room">${roomOptions(s.room_id, s.gender)}</select></div>
      </div>
      <div class="grid2">
        <div class="field"><label>Ngày dự kiến trả <span class="opt">(bỏ trống nếu ở dài hạn)</span></label><input id="c_pout"></div>
        <div class="field"><label>Ghi chú</label><input id="c_note" placeholder="VD: quay lại ở"></div>
      </div>
      ${bb && s.room_id ? meterField('c_meter', s.room_name, 'nhận phòng', bb.meter_reading != null ? 'an ninh đã ghi ở biên bản, sửa nếu đọc lại khác' : '') : ''}
      <div class="hint">${IC.info}<span>Ở <strong>dưới ${shortTermMaxDays()} ngày</strong> (điền ngày dự kiến trả) → ký phiếu bàn giao.
        Số hợp đồng lấy bằng nút ${IC.zap} trong hồ sơ học viên.</span></div>
    </div>
    <div class="mf"><button class="btn" data-act="modalBack">Hủy</button><button class="btn green" data-act="doCheckIn" data-args='[${id}${bb ? ',' + bb.id : ''}]'${thieuCccd ? ' disabled title="Thiếu ảnh CCCD — bổ sung ảnh trước"' : ''}>Xác nhận nhận phòng</button></div>`);
  attachDate(el('c_date'), bb ? String(bb.actual_date).slice(0, 10) : today(), { choTrong: 1, gt: s.gender });
  attachDate(el('c_pout'), (s.planned_check_out || '').slice(0, 10));
  noNgayVoiPhong(el('c_date'), 'c_room', s.gender);
  if (bb) {
    if (el('c_meter') && bb.meter_reading != null) el('c_meter').value = bb.meter_reading;
    if (bb.note) el('c_note').value = bb.note;
  }
}
async function doCheckIn(id, hoId) {
  const body = ok => {
    const b = { date: el('c_date').dataset.iso, room_id: el('c_room').value || null, note: el('c_note').value.trim(),
      planned_check_out: el('c_pout').dataset.iso || null, confirm_overload: ok };
    if (hoId) { const m = el('c_meter') ? el('c_meter').value.trim() : ''; b.meter_reading = m || undefined; }
    return b;
  };
  const r = await guard(() => withOverloadConfirm(ok => hoId ? API.handoverReportApprove(hoId, body(ok)) : API.checkIn(id, body(ok))));
  if (r === null) return;
  await refreshCache(); await luuXongVeLai(veLaiNen);
  toast(hoId ? 'Đã xác nhận biên bản — học viên đã nhận phòng' : 'Đã nhận phòng');
}
// hoId (tuỳ chọn) = mở từ biên bản an ninh: điền sẵn số liệu, lưu qua đường xác nhận biên bản.
function checkOutForm(id, hoId) {
  const s = studentById(id);
  const bb = hoId ? hoReportById(hoId) : hoChoCuaHV(id, 'checkout');
  openModal(`
    <div class="mh"><h3>${IC.doorOpen} Trả phòng — ${esc(s.name)}</h3><button class="x" aria-label="Đóng" data-act="modalBack">×</button></div>
    <div class="mb">
      ${hoBanner(bb)}
      <div class="grid2">
        <div class="field"><label>Ngày báo trả phòng ${SAO}</label><input id="c_notice"></div>
        <div class="field"><label>Ngày rời thực tế ${SAO}</label><input id="c_date"></div>
      </div>
      <div class="field"><label>Lý do trả phòng</label><select id="c_reason">
        ${CHECKOUT_REASONS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}
      </select></div>
      <div class="field"><label>Ghi chú</label><input id="c_note" placeholder="VD: hết hạn ở, chuyển đi…"></div>
      ${s.room_id ? meterField('c_meter', s.room_name, 'rời phòng', bb && bb.meter_reading != null ? 'an ninh đã ghi ở biên bản, sửa nếu đọc lại khác' : '') : ''}
      <div class="hint">${IC.info} Ngày báo trả phòng quyết định điều kiện hoàn cọc (báo trước tối thiểu ${+(ST.settings || {}).deposit_notice_min_days || 30} ngày).
        Ô này để sẵn hôm nay nếu hồ sơ chưa ghi ngày báo — giữ hôm nay nghĩa là báo gấp, có thể không đủ điều kiện hoàn cọc.</div>
    </div>
    <div class="mf"><button class="btn" data-act="modalBack">Hủy</button><button class="btn danger" data-act="doCheckOut" data-args='[${id}${bb ? ',' + bb.id : ''}]'>Xác nhận trả phòng</button></div>`);
  attachDate(el('c_notice'), s.checkout_notice_date ? String(s.checkout_notice_date).slice(0, 10) : today());
  // Ngày rời THẬT: lịch không cho bấm sang ngày chưa tới (máy chủ cũng chặn).
  attachDate(el('c_date'), bb ? String(bb.actual_date).slice(0, 10) : today(), { max: today() });
  if (bb) {
    if (el('c_meter') && bb.meter_reading != null) el('c_meter').value = bb.meter_reading;
    if (bb.note) el('c_note').value = bb.note;
    if (s.checkout_reason) el('c_reason').value = s.checkout_reason;
  }
}
// Sửa ngày trả của hồ sơ ĐÃ rời. Check-out chặn gọi lần hai nên phải đi đường riêng.
function suaNgayTraForm(id) {
  const s = studentById(id);
  const cu = (s.check_out_date || '').slice(0, 10);
  openModal(`
    <div class="mh"><h3>${IC.calendar} Sửa ngày trả phòng — ${esc(s.name)}</h3><button class="x" aria-label="Đóng" data-act="modalBack">×</button></div>
    <div class="mb">
      <div class="bang-tin">${IC.info} Đang ghi nhận trả phòng ngày <strong>${esc(fmtDate(cu))}</strong>.
        Đổi ngày sẽ tính lại phiếu của <strong>cả tháng cũ lẫn tháng mới</strong>, và tính lại phần điện của người cùng phòng.</div>
      <div class="field"><label>Ngày rời thực tế ${SAO}</label><input id="sn_date"></div>
      <div class="field"><label>Lý do trả phòng</label><select id="sn_reason">
        ${CHECKOUT_REASONS.map(([v, l]) => `<option value="${v}" ${s.checkout_reason === v ? 'selected' : ''}>${l}</option>`).join('')}
      </select></div>
      <div class="field"><label>Ghi chú</label><input id="sn_note" placeholder="VD: học viên báo nhầm ngày"></div>
      ${s.room_id ? meterField('sn_meter', s.room_name, 'rời phòng') : ''}
      <div class="hint">${IC.info}<span>Bỏ trống chỉ số công-tơ nếu không cần chốt lại — phần điện vẫn được chia lại theo ngày mới.</span></div>
    </div>
    <div class="mf"><button class="btn" data-act="modalBack">Hủy</button><button class="btn pri" data-act="doSuaNgayTra" data-args='[${id}]'>Lưu ngày mới</button></div>`);
  attachDate(el('sn_date'), cu, { max: today() }); // ngày rời thật — không nhận ngày chưa tới
}
async function doSuaNgayTra(id) {
  const iso = el('sn_date').dataset.iso;
  if (!iso) return toast('Chưa chọn ngày rời', 'err');
  const meter = el('sn_meter') ? el('sn_meter').value.trim() : '';
  const r = await guard(() => API.suaNgayTra(id, {
    date: iso, reason: el('sn_reason').value, note: el('sn_note').value.trim(), meter_reading: meter || undefined,
  }));
  await refreshCache(); await luuXongVeLai(veLaiNen);
  const n = (r.recalced_roommates || []).length;
  toast(`Đã đổi ngày trả ${fmtDate(r.cu)} → ${fmtDate(r.moi)}${n ? ` · ${n} người cùng phòng được tính lại tiền điện` : ''}`);
  if (r.canh_bao) await thongBao(r.canh_bao);   // phiếu kỳ này ĐÃ THU — app không tự sửa, phải nói to
}
async function doCheckOut(id, hoId) {
  const s = studentById(id);
  const meter = el('c_meter') ? el('c_meter').value.trim() : '';
  const body = { date: el('c_date').dataset.iso, notice_date: el('c_notice').dataset.iso, reason: el('c_reason').value, note: el('c_note').value.trim(), meter_reading: meter || undefined };
  const r = await guard(() => hoId ? API.handoverReportApprove(hoId, body) : API.checkOut(id, body));
  if (r === null) return;
  await refreshCache(); await luuXongVeLai(veLaiNen);
  const nRoom = r.recalced_roommates ? r.recalced_roommates.length : 0;
  toast(r.recalced
    ? `Đã ${hoId ? 'xác nhận biên bản' : 'trả phòng'} · phiếu tháng tính lại ${r.recalced.days_stayed} ngày ở${nRoom ? ` · ${nRoom} người cùng phòng cũng được tính lại tiền điện` : ''}`
    : (hoId ? 'Đã xác nhận biên bản — học viên đã trả phòng' : 'Đã trả phòng'));
  if (r.canh_bao) await thongBao(r.canh_bao);   // phiếu kỳ này ĐÃ THU — app không tự sửa, phải nói to
  if (s && s.deposit_status === 'held') depositSettlePrompt(id, r.refund);
}
// Gợi ý cho form ghi kết quả cọc: đủ điều kiện -> Hoàn cọc; không đủ -> Không hoàn cọc, lý do lấy từ máy chủ.
let _goiYCoc = {};
function ghiKetQuaCocSauTra(id) { const g = _goiYCoc.id === id ? _goiYCoc : {}; return xuLyCocForm(id, g.kq, g.ly); }
function depositSettlePrompt(id, refund) {
  _goiYCoc = { id, kq: refund.eligible ? 'refund' : 'forfeit', ly: refund.eligible ? '' : (refund.reason || '') };
  openModal(`
    <div class="mh"><h3>${IC.lock} Xử lý tiền cọc</h3><button class="x" aria-label="Đóng" data-act="reloadView">×</button></div>
    <div class="mb">
      <div class="bang-tin" style="background:${refund.eligible ? 'var(--green-bg)' : 'var(--red-bg)'};border-color:${refund.eligible ? 'var(--green)' : 'var(--red)'};color:${refund.eligible ? 'var(--green-ink)' : 'var(--red-ink)'}">
        ${refund.eligible ? IC.checkCircle+' Đủ điều kiện hoàn cọc' : IC.alert+' Chưa đủ điều kiện hoàn cọc'} — ${esc(refund.reason)}
      </div>
    </div>
    <div class="mf">
      <button class="btn" data-act="reloadView">Để sau</button>
      <button class="btn pri" data-act="ghiKetQuaCocSauTra" data-args='[${id}]'>${IC.handCoins} Ghi kết quả xử lý cọc</button>
    </div>`);
}
let logFilter = 'all', logKhoang = null;
async function viewCheckin() {
  el('topActions').innerHTML = `<button class="btn green" data-act="quickPick" data-args='["in"]'><span class="dot-svg dot-green">${IC.dot}</span> Nhận phòng</button><button class="btn danger" data-act="quickPick" data-args='["out"]'><span class="dot-svg" style="color:var(--red)">${IC.dot}</span> Trả phòng</button>`;
  el('content').innerHTML = '<div class="spinner"></div>';
  logKhoang = logKhoang || locTGDoc('ravao');
  const res = await API.logs({ type: logFilter === 'all' ? null : logFilter, limit: 500, tu: logKhoang.tu, den: logKhoang.den }); // BL-21: lỗi -> reject -> adminGo bắt -> renderViewError
  const logs = res.rows || [], tong = res.total || logs.length;
  el('content').innerHTML = `
    <div class="loc-tg-dong">${locTG('ravao', logKhoang, k => { logKhoang = k; viewCheckin(); })}</div>
    <div class="pill-row">
      <button class="btn sm ${logFilter === 'all' ? 'pri' : ''}" data-act="logGo" data-args='["all"]' aria-pressed="${logFilter === 'all'}">Tất cả</button>
      <button class="btn sm ${logFilter === 'in' ? 'pri' : ''}" data-act="logGo" data-args='["in"]' aria-pressed="${logFilter === 'in'}"><span class="dot-svg dot-green">${IC.dot}</span> Nhận phòng</button>
      <button class="btn sm ${logFilter === 'out' ? 'pri' : ''}" data-act="logGo" data-args='["out"]' aria-pressed="${logFilter === 'out'}"><span class="dot-svg" style="color:var(--red)">${IC.dot}</span> Trả phòng</button>
    </div>
    <div class="panel"><div class="hd"><h2>Lịch sử ra / vào (${tong})</h2></div><div class="table-wrap">${logs.length || !logKhoang.tu ? logsTable(logs) : `<div class="empty">${trongKhongKhop('lượt ra / vào nào')} ${nutXoaLoc(`data-act="locTGBam" data-args='["ravao","tat-ca"]'`)}</div>`}</div>
      ${logs.length < tong ? `<div class="pad muted" style="font-size:12px">${IC.info} Đang hiện ${logs.length} lượt gần nhất trong tổng số ${tong} lượt.</div>` : ''}</div>`;
  syncFilterUrl(); // BL-17: bộ lọc ra/vào (loai) lên URL
}
function quickPick(type) {
  // Check-out nhanh: chỉ người ĐANG THỰC SỰ Ở (isOccupying — tính theo ngày). Trước đây dùng cột tĩnh
  // status==='in' nên HV "sắp vào" (status='in' nhưng chưa tới ngày nhận phòng) lọt vào pool check-out.
  const pool = type === 'in' ? ST.students.filter(s => s.status !== 'in') : ST.students.filter(isOccupying);
  if (!pool.length) return toast(type === 'in' ? 'Không có học viên nào đang ở ngoài' : 'Không có học viên nào đang ở', 'info');
  openModal(`
    <div class="mh"><h3>${type === 'in' ? IC.check+' Chọn học viên nhận phòng' : IC.undo+' Chọn học viên trả phòng'}</h3><button class="x" aria-label="Đóng" data-act="modalBack">×</button></div>
    <div class="mb"><div class="field"><label>Học viên ${SAO}</label>
      <select id="q_stu"><option value="">— Chọn học viên —</option>${pool.map(s => `<option value="${s.id}">${esc(s.name)} ${s.code ? '(' + esc(s.code) + ')' : ''}</option>`).join('')}</select></div></div>
    <div class="mf"><button class="btn" data-act="modalBack">Hủy</button><button class="btn pri" data-act="quickPickGo" data-args='["${type}"]'>Tiếp tục</button></div>`);
}

/* ---------- TIỀN PHÒNG / HÓA ĐƠN ---------- */
let invMonth = curMonth(), invFilter = 'all', invSearch = '';
let _invKyTuChon = false;   // người dùng đã tự chọn kỳ: không tự nhảy sang kỳ có phiếu nữa
let invHienThanhVienNP = false;   // hiện cả phiếu 0đ của thành viên phòng thuê nguyên phòng
