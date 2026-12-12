package handlers

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"mime"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
	"golang.org/x/crypto/bcrypt"
	"ktx/internal/auth"
	"ktx/internal/billing"
	"ktx/internal/checkout"
	"ktx/internal/db"
	"ktx/internal/invoicecalc"
	"ktx/internal/meter"
	"ktx/internal/roomleaders"
	"ktx/internal/roomrules"
	"ktx/internal/roomstays"
	"ktx/internal/scope"
	"ktx/internal/storage"
	"ktx/internal/timeutil"
	"ktx/internal/valid"
)

// studentsIsCccdKey: giá trị đã là S3 KEY hợp lệ (không phải data URL). cccd-url.js isCccdKey.
func studentsIsCccdKey(v string) bool {
	return strings.HasPrefix(v, "students/") || strings.HasPrefix(v, "applications/")
}

// studentsUploadCccd: resolveCccd cho tạo/sửa — trả (key mới hoặc giữ, có set cột không, xoá key cũ nào).
// value: data:image/ -> upload; key cũ -> giữ; ” -> xoá (set NULL); khác -> bỏ qua (không đổi).
// server/routes/students.routes.js:43-57
func (h *Handlers) studentsResolveCccd(ctx context.Context, sid int, field, value, oldKey string) (setNull bool, key string, changed bool) {
	if value == "" {
		if studentsIsCccdKey(oldKey) && h.studentsKhoaThuocHoSo(ctx, sid, oldKey) {
			_ = h.Store.DeleteObject(ctx, h.Store.CccdBucket, oldKey)
		}
		return true, "", true // set NULL
	}
	if studentsIsCccdKey(value) {
		return false, "", false // khoá đã qua studentsValidateCccd = đúng khoá hiện tại -> không đổi
	}
	if !strings.HasPrefix(value, "data:image/") {
		return false, "", false // giá trị lạ -> không đổi
	}
	p := storage.ParseDataUrl(value)
	if p == nil {
		return false, "", false // đã validate trước, không tới đây
	}
	k := "students/" + itoa(sid) + "/" + field + "." + p.Ext
	if _, e := h.Store.PutDataUrl(ctx, h.Store.CccdBucket, k, value); e != nil {
		return false, "", false // lỗi kho -> giữ nguyên (không chặn nghiệp vụ)
	}
	if studentsIsCccdKey(oldKey) && oldKey != k && h.studentsKhoaThuocHoSo(ctx, sid, oldKey) {
		_ = h.Store.DeleteObject(ctx, h.Store.CccdBucket, oldKey)
	}
	return false, k, true
}

// studentsKhoaDuoiHoSo: khoá nằm trong thư mục students/<sid>/ của chính hồ sơ.
func studentsKhoaDuoiHoSo(sid int, key string) bool {
	return sid > 0 && strings.HasPrefix(key, "students/"+itoa(sid)+"/")
}

// studentsKhoaThuocHoSo: khoá của chính hồ sơ, hoặc của đơn đăng ký đã được duyệt thành hồ sơ này.
func (h *Handlers) studentsKhoaThuocHoSo(ctx context.Context, sid int, key string) bool {
	if studentsKhoaDuoiHoSo(sid, key) {
		return true
	}
	rest, ok := strings.CutPrefix(key, "applications/")
	if !ok {
		return false
	}
	appID, _, ok := strings.Cut(rest, "/")
	if !ok || !studentsIsDigits(appID) {
		return false
	}
	var one int
	return h.pool().QueryRow(ctx, "SELECT 1 FROM applications WHERE id=$1 AND student_id=$2", appID, sid).Scan(&one) == nil
}

// studentsValidateCccd: 400 nếu gửi khoá S3 khác khoá hồ sơ đang giữ (cur nil = tạo mới), hoặc data:image/
// sai chữ ký. Chỉ xét field có gửi lên. Gọi TRƯỚC khi ghi.
func (h *Handlers) studentsValidateCccd(c *gin.Context, sent, cur map[string]interface{}) bool {
	for _, f := range []string{"cccd_image", "cccd_front", "cccd_back"} {
		rv, ok := sent[f]
		if !ok {
			continue
		}
		v := studentsJSString(rv)
		if studentsIsCccdKey(v) && (cur == nil || v != studentsJSString(cur[f])) {
			badRequest(c, "Ảnh CCCD không hợp lệ — chọn lại ảnh JPG, PNG, WEBP hoặc GIF.")
			return false
		}
		if h.Store != nil && strings.HasPrefix(v, "data:image/") && storage.ParseDataUrl(v) == nil {
			badRequest(c, "Ảnh CCCD không hợp lệ — chọn lại ảnh JPG, PNG, WEBP hoặc GIF.")
			return false
		}
	}
	return true
}

// Handler học viên. requireAuth + role admin|staff; mỗi handler /:id gọi studentsFacilityGuard đầu tiên.
// CHƯA port S3: POST/PUT bỏ phần upload ảnh CCCD (vẫn tạo/sửa bản ghi); GET /:id/cccd/:side -> 501.

// LIST_SELECT — danh sách (không kèm ảnh CCCD). students.routes.js:78-94
// BL-78: KHÔNG trả CCCD, ngày sinh, SĐT phụ huynh, số tài khoản ngân hàng, ghi chú. Bảng danh sách
// không cần tới chúng, mà danh sách thì về trình duyệt sau mỗi thao tác và nằm thường trực trong bộ
// nhớ JS suốt phiên. Cần đủ trường thì mở GET /students/:id.
const studentsListSelect = `
  SELECT s.id, s.code, s.name, s.gender, s.phone, s.room_id, s.check_in_date, s.check_out_date,
    s.planned_check_in, s.planned_check_out, s.checkin_confirmed_at, s.checkout_confirmed_at,
    s.status, s.uses_washing, s.washing_from, s.deposit_amount, s.deposit_status, s.deposit_date, s.deposit_refund_date,
    s.deposit_deduction_note, s.checkout_notice_date, s.checkout_reason, s.class_name, s.email, s.rental_type, s.residency_status,
    s.contract_no, s.contract_date, s.contract_status,
    s.class_start_date, s.expected_departure, s.room_fee_discount_pct, s.facility_id, s.lock_reason,
    s.water_discount_pct, s.electric_discount_pct, s.service_discount_pct, s.washing_discount_pct, s.parking_discount_pct,
    EXISTS (SELECT 1 FROM room_leaders rl WHERE rl.student_id=s.id AND rl.to_date IS NULL) AS is_leader,
    (s.cccd_front IS NOT NULL OR s.cccd_back IS NOT NULL OR s.cccd_image IS NOT NULL) AS has_cccd,
    (s.cccd_front IS NOT NULL) AS has_cccd_front,
    (s.cccd_back IS NOT NULL) AS has_cccd_back,
    (s.contract_scan IS NOT NULL) AS has_contract_scan,
    (s.residency_doc IS NOT NULL) AS has_residency_doc,
    r.name AS room_name, r.floor AS room_floor, r.gender AS room_gender, r.hang AS room_hang,
    u.username AS login_username,
    (u.deleted_at IS NOT NULL) AS login_locked,
    (SELECT COUNT(*) FROM vehicles v WHERE v.student_id=s.id AND v.deleted_at IS NULL)::int AS vehicle_count,
    (SELECT COUNT(*) FROM violations vi WHERE vi.student_id=s.id AND vi.deleted_at IS NULL)::int AS violation_count,
    cref.student_id  AS contract_ref_id,
    cref.name        AS contract_ref_name,
    cref.contract_no AS contract_ref_no
  FROM students s
  LEFT JOIN rooms r ON r.id = s.room_id
  LEFT JOIN users u ON u.student_id = s.id
  -- THAM CHIẾU HỢP ĐỒNG (owner chốt 29/07/2026): phòng thuê trọn chỉ có MỘT hợp đồng, ký với phòng
  -- trưởng; thành viên còn lại KHÔNG ký riêng. Suy ra tại chỗ từ room_leaders thay vì chép số HĐ vào
  -- từng hồ sơ: chép là gán cứng — đổi phòng trưởng hay sửa số HĐ thì các bản chép thành sai lặng lẽ.
  -- Chỉ áp cho người CHƯA có số HĐ của riêng mình; ai có HĐ riêng thì không tham chiếu ai cả.
  LEFT JOIN LATERAL (
    SELECT ls.id AS student_id, ls.name, ls.contract_no
      FROM room_leaders rl
      JOIN students ls ON ls.id = rl.student_id AND ls.deleted_at IS NULL
     WHERE rl.room_id = s.room_id
       AND r.room_type = 'whole'
       AND rl.to_date IS NULL
       AND ls.id <> s.id
       AND COALESCE(btrim(ls.contract_no), '') <> ''
       AND lower(btrim(ls.contract_no)) <> 'x'
       AND COALESCE(btrim(s.contract_no), '') = ''
     LIMIT 1
  ) cref ON TRUE`

// DATE_FIELDS — students.routes.js:17
var studentsDateFields = []string{"birth_date", "check_in_date", "check_out_date", "planned_check_in", "planned_check_out", "contract_date", "deposit_date", "class_start_date", "expected_departure", "checkout_notice_date"}

// Lý do trả phòng hợp lệ. students.routes.js:314,489
var studentsCheckoutReasons = map[string]bool{
	"departure": true, "personal": true, "facility": true, "dropout": true, "reserve": true, "other": true,
}

/* ---------- Helper: mô phỏng ngữ nghĩa JS trên body đã decode thành map[string]interface{} ---------- */

// studentsJSTruthy: `!!v` của JS (nil/""/0/false -> false). Giá trị cur từ RowToMap có thể là int32/int64/float64.
func studentsJSTruthy(v interface{}) bool {
	switch x := v.(type) {
	case nil:
		return false
	case bool:
		return x
	case string:
		return x != ""
	case float64:
		return x != 0
	case float32:
		return x != 0
	case int:
		return x != 0
	case int32:
		return x != 0
	case int64:
		return x != 0
	default:
		return true
	}
}

// studentsJSString: `String(v)` của JS (nil -> "", số -> dạng ngắn, bool -> "true"/"false").
func studentsJSString(v interface{}) string {
	switch x := v.(type) {
	case nil:
		return ""
	case string:
		return x
	case bool:
		if x {
			return "true"
		}
		return "false"
	case float64:
		return numDisp(x)
	case float32:
		return numDisp(float64(x))
	case int:
		return strconv.Itoa(x)
	case int32:
		return strconv.Itoa(int(x))
	case int64:
		return strconv.FormatInt(x, 10)
	default:
		return fmt.Sprintf("%v", x)
	}
}

// studentsStrOr: `v || ”` cho các field chuỗi (falsy -> "").
func studentsStrOr(v interface{}) string {
	if !studentsJSTruthy(v) {
		return ""
	}
	return studentsJSString(v)
}

// studentsNumberJS: `Number(v)` của JS + cờ hữu hạn. ”->0(finite); chuỗi phi số/NaN->(0,false); nil->(0,false).
func studentsNumberJS(v interface{}) (float64, bool) {
	switch x := v.(type) {
	case nil:
		return 0, false
	case bool:
		if x {
			return 1, true
		}
		return 0, true
	case float64:
		return x, true
	case float32:
		return float64(x), true
	case int:
		return float64(x), true
	case int32:
		return float64(x), true
	case int64:
		return float64(x), true
	case string:
		s := strings.TrimSpace(x)
		if s == "" {
			return 0, true
		}
		f, err := strconv.ParseFloat(s, 64)
		if err != nil {
			return 0, false
		}
		return f, true
	}
	return 0, false
}

// studentsDateOrNull: `D(v) = v ? v : null` — chuỗi ngày nếu truthy, else nil (lưu NULL). students.routes.js:99
func studentsDateOrNull(v interface{}) interface{} {
	if studentsJSTruthy(v) {
		return studentsJSString(v)
	}
	return nil
}

// studentsIntPtr: số/chuỗi-số (kể cả 0) -> *int; nil/rỗng/phi-số -> nil. Dùng cho facility_id (ngữ nghĩa ??).
func studentsIntPtr(v interface{}) *int {
	switch x := v.(type) {
	case float64:
		n := int(x)
		return &n
	case float32:
		n := int(x)
		return &n
	case int:
		return &x
	case int32:
		n := int(x)
		return &n
	case int64:
		n := int(x)
		return &n
	case string:
		s := strings.TrimSpace(x)
		if s == "" {
			return nil
		}
		if f, err := strconv.ParseFloat(s, 64); err == nil {
			n := int(f)
			return &n
		}
		return nil
	}
	return nil
}

// studentsRoomIDPtr: `b.room_id || null` -> *int (0/falsy -> nil).
func studentsRoomIDPtr(v interface{}) *int {
	if !studentsJSTruthy(v) {
		return nil
	}
	return studentsIntPtr(v)
}

// studentsPtrArg: *int -> tham số query (nil nếu con trỏ nil).
func studentsPtrArg(p *int) interface{} {
	if p == nil {
		return nil
	}
	return *p
}

// studentsRental: `t === 'phong' ? 'phong' : 'ghep'`. students.routes.js:97
func studentsRental(v interface{}) string {
	if studentsJSString(v) == "phong" {
		return "phong"
	}
	return "ghep"
}

// studentsResidency: `['registered','processing'].includes(r) ? r : 'unregistered'`. students.routes.js:98
func studentsResidency(v interface{}) string {
	s := studentsJSString(v)
	if s == "registered" || s == "processing" {
		return s
	}
	return "unregistered"
}

// studentsContract: whitelist trạng thái HĐ, else 'unsigned'. students.routes.js:96
func studentsContract(v interface{}) string {
	switch studentsJSString(v) {
	case "done", "scanned", "unsigned", "none", "handover":
		return studentsJSString(v)
	}
	return "unsigned"
}

// studentsPct: % giảm tiền phòng, làm tròn + kẹp 0..100, phi số -> 0. students.routes.js:102
func studentsPct(v interface{}) int {
	f, ok := studentsNumberJS(v)
	if !ok {
		return 0
	}
	n := int(math.Floor(f + 0.5)) // Math.round
	if n < 0 {
		return 0
	}
	if n > 100 {
		return 100
	}
	return n
}

// studentsSettingNum: `+settings[key] || 0` (giá trị cài đặt là chuỗi).
func studentsSettingNum(s map[string]string, key string) float64 {
	f, ok := studentsNumberJS(s[key])
	if !ok || f == 0 {
		return 0
	}
	return f
}

func studentsSlice10(s string) string {
	if len(s) > 10 {
		return s[:10]
	}
	return s
}

// studentsPad2: String(seq).padStart(2,'0'). students.routes.js:172
func studentsPad2(seq int) string {
	s := strconv.Itoa(seq)
	if len(s) < 2 {
		return "0" + s
	}
	return s
}

// studentsSoHopDong: SỐ HỢP ĐỒNG theo quy định — "NN/YYYY/HĐKTX-<pháp nhân>", chữ Đ (U+0110).
func studentsSoHopDong(seq int, year, entity string) string {
	return studentsPad2(seq) + "/" + year + "/HĐKTX-" + entity
}

// studentsEntityOf: pháp nhân theo giới tính. students.routes.js:171
func studentsEntityOf(gender string, s map[string]string) string {
	if gender == "female" {
		if v := s["legal_female"]; v != "" {
			return v
		}
		return "E2"
	}
	if v := s["legal_male"]; v != "" {
		return v
	}
	return "S2"
}

// studentsSignCccd: cột CCCD (S3 KEY) -> URL proxy qua app (thuần chuỗi, không gọi S3). cccd-url.js:5-15
func studentsSignCccd(row map[string]interface{}) {
	if row == nil || row["id"] == nil {
		return
	}
	id := studentsJSString(row["id"])
	// Kèm phiên bản bản ghi (nếu có) để URL đổi sau mỗi lần lưu, trình duyệt không hiện lại ảnh cũ.
	phienBan := ""
	if v := studentsJSString(row["_v"]); v != "" {
		phienBan = "?v=" + v
	}
	sides := [][2]string{{"cccd_front", "front"}, {"cccd_back", "back"}, {"cccd_image", "image"}}
	for _, p := range sides {
		field, side := p[0], p[1]
		v, _ := row[field].(string)
		if v != "" && !strings.HasPrefix(v, "data:") && !strings.HasPrefix(v, "http:") && !strings.HasPrefix(v, "https:") {
			row[field] = "/api/students/" + id + "/cccd/" + side + phienBan
		} else if v == "" {
			row[field] = nil
		} else {
			row[field] = v
		}
	}
	// Bản scan HĐ và giấy tạm trú cũng là khoá S3 -> đổi thành đường xem có kiểm quyền, kèm đuôi tệp để biết ảnh hay PDF.
	for _, p := range [][2]string{{"contract_scan", "contract-scan"}, {"residency_doc", "residency-doc"}} {
		cot, duong := p[0], p[1]
		if v, _ := row[cot].(string); v != "" {
			row[cot+"_ext"] = strings.ToLower(strings.TrimPrefix(filepath.Ext(v), "."))
			row[cot] = "/api/students/" + id + "/" + duong + phienBan
		} else {
			row[cot] = nil
		}
	}
}

// studentsMeterVal: mô phỏng Node cho meter_reading trên giá trị đã decode.
// hasMeter = mr != null && String(mr).trim() !== ” (students.routes.js:497);
// finite = Number.isFinite(Number(reading)) (meter.js:14).
func studentsMeterVal(v interface{}) (hasMeter bool, reading float64, finite bool) {
	switch x := v.(type) {
	case nil:
		return false, 0, false
	case float64:
		return true, x, true
	case string:
		if strings.TrimSpace(x) == "" {
			return false, 0, false
		}
		n, err := strconv.ParseFloat(strings.TrimSpace(x), 64)
		if err != nil {
			return true, 0, false
		}
		return true, n, true
	default:
		return true, 0, false
	}
}

// studentsLocaleVN: Number.prototype.toLocaleString('vi-VN') — nhóm nghìn bằng '.'.
func studentsLocaleVN(n float64) string {
	neg := n < 0
	if neg {
		n = -n
	}
	intPart := math.Floor(n)
	digits := strconv.FormatFloat(intPart, 'f', 0, 64)
	out := studentsGroupThousands(digits)
	if frac := n - intPart; frac > 1e-9 {
		fs := strconv.FormatFloat(frac, 'f', 3, 64) // "0.xyz"
		if len(fs) > 2 {
			dec := strings.TrimRight(fs[2:], "0")
			if dec != "" {
				out = out + "," + dec
			}
		}
	}
	if neg {
		out = "-" + out
	}
	return out
}

func studentsGroupThousands(digits string) string {
	n := len(digits)
	if n <= 3 {
		return digits
	}
	var b strings.Builder
	pre := n % 3
	if pre > 0 {
		b.WriteString(digits[:pre])
		b.WriteByte('.')
	}
	for i := pre; i < n; i += 3 {
		b.WriteString(digits[i : i+3])
		if i+3 < n {
			b.WriteByte('.')
		}
	}
	return b.String()
}

// studentsReadBody đọc body 1 lần -> (bytes gốc, map giá trị). Body rỗng/hỏng -> {} (như express.json).
func studentsReadBody(c *gin.Context) ([]byte, map[string]interface{}) {
	data, _ := c.GetRawData()
	var b map[string]interface{}
	if len(data) > 0 {
		_ = json.Unmarshal(data, &b)
	}
	if b == nil {
		b = map[string]interface{}{}
	}
	return data, b
}

// studentsOrderedKeys: khoá cấp cao nhất của object JSON theo THỨ TỰ xuất hiện (như Object.keys).
func studentsOrderedKeys(data []byte) []string {
	dec := json.NewDecoder(bytes.NewReader(data))
	tok, err := dec.Token()
	if err != nil {
		return nil
	}
	if delim, ok := tok.(json.Delim); !ok || delim != '{' {
		return nil
	}
	var keys []string
	for dec.More() {
		kt, err := dec.Token()
		if err != nil {
			break
		}
		if key, ok := kt.(string); ok {
			keys = append(keys, key)
		}
		if err := studentsSkipJSONValue(dec); err != nil {
			break
		}
	}
	return keys
}

func studentsSkipJSONValue(dec *json.Decoder) error {
	t, err := dec.Token()
	if err != nil {
		return err
	}
	if delim, ok := t.(json.Delim); ok && (delim == '{' || delim == '[') {
		depth := 1
		for depth > 0 {
			tt, err := dec.Token()
			if err != nil {
				return err
			}
			if d, ok := tt.(json.Delim); ok {
				if d == '{' || d == '[' {
					depth++
				} else {
					depth--
				}
			}
		}
	}
	return nil
}

// studentsRejectUnknown: field lạ -> câu lỗi; "" nếu ok. valid.js:68-71
func studentsRejectUnknown(keys, allowed []string) string {
	allow := map[string]bool{}
	for _, a := range allowed {
		allow[a] = true
	}
	var extra []string
	for _, k := range keys {
		if !allow[k] {
			extra = append(extra, k)
		}
	}
	if len(extra) == 0 {
		return ""
	}
	return "Dữ liệu gửi lên có ô không nhận ra — tải lại trang rồi thử lại."
}

// studentsBlockOrConfirm: lỗi CHẶN -> 400; cảnh báo chưa xác nhận -> 409 needs_confirm. room-rules.js:69-80
func studentsBlockOrConfirm(c *gin.Context, res *roomrules.Result, confirmed bool) bool {
	if len(res.Errors) > 0 {
		badRequest(c, strings.Join(res.Errors, " · "))
		return true
	}
	if len(res.Warnings) > 0 && !confirmed {
		msgs := make([]string, len(res.Warnings))
		for i, w := range res.Warnings {
			msgs[i] = w.Message
		}
		conflict(c, gin.H{
			"error":         strings.Join(msgs, " · "),
			"needs_confirm": true,
			"warnings":      res.Warnings,
			"hint":          `Gửi lại kèm "confirm_overload": true để xác nhận vẫn xếp. Việc này sẽ được ghi vào nhật ký.`,
		})
		return true
	}
	return false
}

// studentsLogOverloads: ghi vết mọi cảnh báo QUÁ TẢI. students.routes.js:351,415,454,565
func studentsLogOverloads(ctx context.Context, q db.Querier, c *gin.Context, u *auth.User, sid int, name string, warnings []roomrules.Warning) {
	var uid *int
	uname, role := "", ""
	if u != nil {
		uid = &u.ID
		uname = u.Username
		role = u.Role
	}
	path := c.Request.URL.Path
	for _, w := range warnings {
		roomrules.LogOverload(ctx, q, uid, uname, role, c.Request.Method, path, sid, name, w)
	}
}

// studentsIsDigits: `/^\d+$/`. students.routes.js:28
func studentsIsDigits(s string) bool {
	if s == "" {
		return false
	}
	for _, ch := range s {
		if ch < '0' || ch > '9' {
			return false
		}
	}
	return true
}

// studentsFacilityGuard: (router.param 'id') mọi thao tác /:id phải thuộc cơ sở người dùng. students.routes.js:25-35
// Trả true = đi tiếp; false = ĐÃ phản hồi (403/500).
// studentsChiSuaThongTin: lần lưu KHÔNG đổi phòng (người đang ở: cả giới tính + loại thuê) -> chỉ là
// sửa thông tin, đừng bắt qua luật xếp phòng.
func studentsChiSuaThongTin(cur map[string]interface{}, b map[string]interface{}) bool {
	if cur == nil {
		return false
	}
	moi, cuID := studentsRoomIDPtr(b["room_id"]), intPtrFromDB(cur["room_id"])
	cungPhong := (moi == nil && cuID == nil) || (moi != nil && cuID != nil && *moi == *cuID)
	if !cungPhong {
		return false
	}
	co := studentsSlice10(studentsJSString(cur["check_out_date"]))
	if co != "" && co <= timeutil.Today() {
		return true
	}
	return studentsJSString(b["gender"]) == studentsJSString(cur["gender"]) &&
		studentsJSString(b["rental_type"]) == studentsJSString(cur["rental_type"])
}

func (h *Handlers) studentsFacilityGuard(c *gin.Context, u *auth.User, idStr string) bool {
	if scope.IsExecutive(u) {
		return true
	}
	if !studentsIsDigits(idStr) {
		notFound(c, "Không tìm thấy học viên") // BL-105: phi số -> 404, không nhả cho handler
		return false
	}
	var fid *int
	err := h.pool().QueryRow(c.Request.Context(), "SELECT facility_id FROM students WHERE id=$1", idStr).Scan(&fid)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return true // không tồn tại -> để handler trả 404 (students.routes.js:30)
		}
		serverErr(c)
		return false
	}
	if fe := scope.AssertFacility(u, fid); fe != nil {
		c.JSON(fe.Status, gin.H{"error": fe.Error})
		return false
	}
	return true
}

// studentsFindDuplicate: CHẶN tạo trùng hồ sơ. Trả (existing, errMsg, err); existing nil = không trùng.
// students.routes.js:110-134
func studentsFindDuplicate(ctx context.Context, q db.Querier, code, idCard string, exceptID *int) (map[string]interface{}, string, error) {
	cc := strings.TrimSpace(code)
	ic := strings.TrimSpace(idCard)
	var where []string
	var params []interface{}
	if cc != "" {
		params = append(params, cc)
		where = append(where, fmt.Sprintf("lower(btrim(s.code)) = lower(btrim($%d))", len(params)))
	}
	if ic != "" {
		params = append(params, ic)
		where = append(where, fmt.Sprintf("btrim(s.id_card) = btrim($%d)", len(params)))
	}
	if len(where) == 0 {
		return nil, "", nil
	}
	sql := `SELECT s.id, s.name, s.code, s.id_card, s.status, s.check_out_date, r.name AS room_name
               FROM students s LEFT JOIN rooms r ON r.id = s.room_id
              WHERE s.deleted_at IS NULL AND (` + strings.Join(where, " OR ") + `)`
	if exceptID != nil {
		params = append(params, *exceptID)
		sql += fmt.Sprintf(" AND s.id <> $%d", len(params))
	}
	rows, err := q.Query(ctx, sql+" LIMIT 1", params...)
	if err != nil {
		return nil, "", err
	}
	d, err := db.RowToMap(rows)
	if err != nil || d == nil {
		return nil, "", err
	}
	name := studentsJSString(d["name"])
	dcode := studentsJSString(d["code"])
	trungMa := cc != "" && strings.ToLower(strings.TrimSpace(dcode)) == strings.ToLower(cc)
	dangO := studentsJSString(d["status"]) == "in"
	idPart := `trùng CCCD "` + studentsJSString(d["id_card"]) + `"`
	if trungMa {
		idPart = `trùng mã học viên "` + dcode + `"`
	}
	msg := name + " đã có hồ sơ trong hệ thống (" + idPart + ")"
	if dangO {
		rn := studentsJSString(d["room_name"])
		if rn == "" {
			rn = "chưa xếp"
		}
		msg += " — đang ở phòng " + rn + "." +
			` Nếu học viên đổi phòng, dùng "Chuyển phòng" trên hồ sơ cũ — tạo hồ sơ mới sẽ khiến học viên bị tính tiền 2 lần.`
	} else {
		co := studentsJSString(d["check_out_date"])
		coStr := ""
		if co != "" {
			coStr = " ngày " + timeutil.NgayVN(studentsSlice10(co))
		}
		msg += " — đã trả phòng" + coStr + "." +
			` Nếu học viên quay lại ở, dùng "Nhận phòng lại" trên hồ sơ cũ thay vì tạo mới.`
	}
	return d, msg, nil
}

// studentsCoreFields: 16 giá trị $1..$16 (code..contract_status). studentFields(b). students.routes.js:243-250
// checkIn != nil -> ép check_in_date (POST dùng b.check_in_date || today); nil -> D(b.check_in_date) (PUT).
func studentsCoreFields(b map[string]interface{}, checkIn interface{}) []interface{} {
	name := valid.TenChuan(studentsStrOr(b["name"])) // owner chốt 24/09: một kiểu chữ duy nhất cho tên
	gender := "male"
	if studentsJSString(b["gender"]) == "female" {
		gender = "female"
	}
	ci := checkIn
	if ci == nil {
		ci = studentsDateOrNull(b["check_in_date"])
	}
	return []interface{}{
		studentsStrOr(b["code"]),
		name,
		gender,
		studentsStrOr(b["phone"]),
		studentsStrOr(b["id_card"]),
		studentsDateOrNull(b["birth_date"]),
		studentsStrOr(b["class_name"]),
		studentsPtrArg(studentsRoomIDPtr(b["room_id"])),
		ci,
		studentsStrOr(b["note"]),
		studentsJSTruthy(b["uses_washing"]),
		studentsRental(b["rental_type"]),
		studentsResidency(b["residency_status"]),
		studentsStrOr(b["contract_no"]),
		studentsDateOrNull(b["contract_date"]),
		studentsContract(b["contract_status"]),
	}
}

/* ============================ HANDLERS ============================ */

// studentsCccdCol: whitelist side -> cột (chống SQL injection). cccd-url.js SIDE_COL.
var studentsCccdCol = map[string]string{"front": "cccd_front", "back": "cccd_back", "image": "cccd_image"}

// studentsThieuCccd: tên các mặt CCCD còn thiếu, rỗng nghĩa là đủ 2 mặt.
// Cột cũ cccd_image (1 mặt) KHÔNG tính — mẫu tạm trú gửi công an đòi cả trước lẫn sau.
func studentsThieuCccd(truoc, sau string) string {
	var thieu []string
	if strings.TrimSpace(truoc) == "" {
		thieu = append(thieu, "mặt trước")
	}
	if strings.TrimSpace(sau) == "" {
		thieu = append(thieu, "mặt sau")
	}
	return strings.Join(thieu, " và ")
}

// StudentCccdImage: GET /:id/cccd/:side — proxy ảnh CCCD từ S3 (bucket riêng tư). students.routes.js:60-75
func (h *Handlers) StudentCccdImage(c *gin.Context) {
	col, ok := studentsCccdCol[c.Param("side")]
	if !ok {
		c.Status(http.StatusNotFound)
		return
	}
	obj, ok := h.studentsMoGiayTo(c, col)
	if !ok {
		return
	}
	studentsTraTep(c, obj, "image/jpeg")
}

// studentsMoGiayTo: kiểm quyền xem giấy tờ của hồ sơ :id rồi mở object S3 của cột col.
// Chính chủ xem được; admin/staff/secretary xem được hồ sơ thuộc cơ sở mình. false = đã phản hồi.
func (h *Handlers) studentsMoGiayTo(c *gin.Context, col string) (*storage.Object, bool) {
	idStr := c.Param("id")
	if !studentsIsDigits(idStr) {
		c.Status(http.StatusNotFound)
		return nil, false
	}
	id, _ := strconv.Atoi(idStr)
	u := auth.CurrentUser(c)
	chinhChu := u != nil && u.StudentID != nil && *u.StudentID == id
	nhanVien := u != nil && (u.Role == "admin" || u.Role == "staff" || u.Role == "secretary")
	if !chinhChu && !nhanVien {
		c.Status(http.StatusForbidden)
		return nil, false
	}
	ctx := c.Request.Context()
	var k *string
	var fid *int
	err := h.pool().QueryRow(ctx, "SELECT "+col+", facility_id FROM students WHERE id=$1 AND deleted_at IS NULL", id).Scan(&k, &fid)
	if errors.Is(err, pgx.ErrNoRows) {
		c.Status(http.StatusNotFound)
		return nil, false
	}
	if err != nil {
		serverErr(c)
		return nil, false
	}
	if !chinhChu {
		if fe := scope.AssertFacility(u, fid); fe != nil {
			c.JSON(fe.Status, gin.H{"error": fe.Error})
			return nil, false
		}
	}
	if k == nil || *k == "" || h.Store == nil {
		c.Status(http.StatusNotFound)
		return nil, false
	}
	obj, err := h.Store.GetObject(ctx, h.Store.CccdBucket, *k)
	if err != nil {
		c.Status(http.StatusNotFound)
		return nil, false
	}
	return obj, true
}

// studentsTraTep: stream object với no-cache + ETag — trình duyệt hỏi lại mỗi lần, tệp chưa đổi thì nhận 304.
func studentsTraTep(c *gin.Context, obj *storage.Object, ctMacDinh string) {
	defer obj.Body.Close()
	c.Header("Cache-Control", "private, no-cache")
	c.Header("X-Content-Type-Options", "nosniff")
	if obj.ETag != "" {
		c.Header("ETag", obj.ETag)
		if studentsEtagKhop(c.GetHeader("If-None-Match"), obj.ETag) {
			c.Status(http.StatusNotModified)
			return
		}
	}
	ct := obj.ContentType
	if ct == "" {
		ct = ctMacDinh
	}
	c.Header("Content-Type", ct)
	_, _ = io.Copy(c.Writer, obj.Body)
}

// studentsEtagKhop: If-None-Match (một hoặc nhiều giá trị, có thể dạng W/) có chứa etag không.
func studentsEtagKhop(ifNoneMatch, etag string) bool {
	chuan := strings.TrimPrefix(etag, "W/")
	for _, v := range strings.Split(ifNoneMatch, ",") {
		v = strings.TrimSpace(v)
		if v == "*" || strings.TrimPrefix(v, "W/") == chuan {
			return true
		}
	}
	return false
}

// StudentContractScan: GET /:id/contract-scan — proxy bản scan HĐ từ bucket riêng tư.
func (h *Handlers) StudentContractScan(c *gin.Context) {
	obj, ok := h.studentsMoGiayTo(c, "contract_scan")
	if !ok {
		return
	}
	// inline: PDF/ảnh mở thẳng trong tab, không ép tải về; filename là tên gợi ý khi lưu về máy.
	id, _ := strconv.Atoi(c.Param("id"))
	var ten, soHD, khoa string
	_ = h.pool().QueryRow(c.Request.Context(),
		"SELECT COALESCE(name,''), COALESCE(contract_no,''), COALESCE(contract_scan,'') FROM students WHERE id=$1", id).
		Scan(&ten, &soHD, &khoa)
	cd := mime.FormatMediaType("inline", map[string]string{"filename": tenTepHopDong(soHD, ten, strings.TrimPrefix(filepath.Ext(khoa), "."))})
	if cd == "" {
		cd = "inline"
	}
	c.Header("Content-Disposition", cd)
	studentsTraTep(c, obj, "application/octet-stream")
}

// tenTepHopDong: "<số HĐ> - <tên HV>.<đuôi>"; chưa có số HĐ thì "Hợp đồng - <tên HV>".
// Ký tự Windows không cho đặt trong tên tệp (số HĐ có "/") đổi thành "-".
func tenTepHopDong(soHD, ten, duoi string) string {
	dau := strings.TrimSpace(soHD)
	if dau == "" || strings.EqualFold(dau, "x") {
		dau = "Hợp đồng"
	}
	if t := strings.TrimSpace(ten); t != "" {
		dau += " - " + t
	}
	var b strings.Builder
	for _, r := range dau {
		if r < 32 || strings.ContainsRune(`\/:*?"<>|`, r) {
			r = '-'
		}
		b.WriteRune(r)
	}
	kq := strings.TrimRight(strings.Join(strings.Fields(b.String()), " "), ". ")
	if duoi != "" {
		kq += "." + duoi
	}
	return kq
}

// UploadContractScan: POST /:id/contract-scan (admin,staff) — nhận ẢNH hoặc PDF dạng data URL.
func (h *Handlers) UploadContractScan(c *gin.Context) {
	if !h.storeOr501(c) {
		return
	}
	u := auth.CurrentUser(c)
	if !h.studentsFacilityGuard(c, u, c.Param("id")) {
		return
	}
	id, ok := paramInt(c, "id")
	if !ok {
		notFound(c, "Không tìm thấy học viên")
		return
	}
	var body struct {
		Data string `json:"data"`
	}
	_ = c.ShouldBindJSON(&body)
	// Chuỗi base64 phồng ~4/3 so với tệp gốc: 34MB chuỗi ≈ 25MB tệp (owner chốt 12/08/2026).
	if len(body.Data) > 34*1024*1024 {
		badRequest(c, "Tệp quá lớn (tối đa 25MB)")
		return
	}
	p := storage.ParseDataUrl(body.Data)
	if p == nil {
		p = storage.ParsePdfDataUrl(body.Data)
	}
	if p == nil {
		badRequest(c, "Chỉ nhận ảnh (JPG, PNG, WEBP, GIF) hoặc tệp PDF — chọn lại.")
		return
	}
	ctx := c.Request.Context()
	var cu *string
	if h.pool().QueryRow(ctx, "SELECT contract_scan FROM students WHERE id=$1 AND deleted_at IS NULL", id).Scan(&cu) != nil {
		notFound(c, "Không tìm thấy học viên")
		return
	}
	key := "hopdong/" + itoa(id) + "." + p.Ext
	if _, err := h.Store.PutBuffer(ctx, h.Store.CccdBucket, key, p.Buffer, p.ContentType); err != nil {
		handleStorageErr(c, err)
		return
	}
	if _, err := h.pool().Exec(ctx, "UPDATE students SET contract_scan=$1 WHERE id=$2", key, id); err != nil {
		serverErr(c)
		return
	}
	// Đổi từ .jpg sang .pdf thì tệp cũ thành rác trong bucket — dọn sau khi đã ghi khoá mới.
	if cu != nil && *cu != "" && *cu != key {
		_ = h.Store.DeleteObject(ctx, h.Store.CccdBucket, *cu)
	}
	c.JSON(http.StatusOK, gin.H{"ok": true, "ext": p.Ext, "hoan_tat": h.hopDongDuBaThuLaHoanTat(ctx, id)})
}

// Có bản scan + số HĐ + ngày ký thì hợp đồng là "Đã hoàn tất" (owner chốt 17/09/2026). Dùng chung cho
// lúc lưu hồ sơ, lúc tải scan và migration 0007 dọn dữ liệu cũ.
const studentsSQLHopDongDuBaThu = `contract_scan IS NOT NULL AND btrim(contract_scan) <> ''
   AND btrim(COALESCE(contract_no, '')) <> '' AND lower(btrim(contract_no)) <> 'x' AND contract_date IS NOT NULL`

// hopDongDuBaThuLaHoanTat: đủ ba thứ mà chưa "done" thì nâng lên "done"; trả true nếu vừa nâng.
func (h *Handlers) hopDongDuBaThuLaHoanTat(ctx context.Context, id int) bool {
	tag, err := h.pool().Exec(ctx, `UPDATE students SET contract_status = 'done'
	   WHERE id = $1 AND `+studentsSQLHopDongDuBaThu+` AND contract_status IS DISTINCT FROM 'done'`, id)
	return err == nil && tag.RowsAffected() > 0
}

// DeleteContractScan: DELETE /:id/contract-scan (admin,staff).
func (h *Handlers) DeleteContractScan(c *gin.Context) {
	u := auth.CurrentUser(c)
	if !h.studentsFacilityGuard(c, u, c.Param("id")) {
		return
	}
	id, ok := paramInt(c, "id")
	if !ok {
		notFound(c, "Không tìm thấy học viên")
		return
	}
	ctx := c.Request.Context()
	var cu *string
	if h.pool().QueryRow(ctx, "SELECT contract_scan FROM students WHERE id=$1 AND deleted_at IS NULL", id).Scan(&cu) != nil {
		notFound(c, "Không tìm thấy học viên")
		return
	}
	if _, err := h.pool().Exec(ctx, "UPDATE students SET contract_scan=NULL WHERE id=$1", id); err != nil {
		serverErr(c)
		return
	}
	if cu != nil && *cu != "" && h.Store != nil {
		_ = h.Store.DeleteObject(ctx, h.Store.CccdBucket, *cu)
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// StudentResidencyDoc: GET /:id/residency-doc — proxy giấy tạm trú từ bucket riêng tư.
func (h *Handlers) StudentResidencyDoc(c *gin.Context) {
	obj, ok := h.studentsMoGiayTo(c, "residency_doc")
	if !ok {
		return
	}
	c.Header("Content-Disposition", "inline")
	studentsTraTep(c, obj, "application/octet-stream")
}

// UploadResidencyDoc: POST /:id/residency-doc (admin,staff) — nhận ẢNH hoặc PDF dạng data URL.
// Có giấy là đã đăng ký: chuyển residency_status sang 'registered' (gỡ giấy không đổi lại).
func (h *Handlers) UploadResidencyDoc(c *gin.Context) {
	if !h.storeOr501(c) {
		return
	}
	u := auth.CurrentUser(c)
	if !h.studentsFacilityGuard(c, u, c.Param("id")) {
		return
	}
	id, ok := paramInt(c, "id")
	if !ok {
		notFound(c, "Không tìm thấy học viên")
		return
	}
	var body struct {
		Data string `json:"data"`
	}
	_ = c.ShouldBindJSON(&body)
	if len(body.Data) > 34*1024*1024 {
		badRequest(c, "Tệp quá lớn (tối đa 25MB)")
		return
	}
	p := storage.ParseDataUrl(body.Data)
	if p == nil {
		p = storage.ParsePdfDataUrl(body.Data)
	}
	if p == nil {
		badRequest(c, "Chỉ nhận ảnh (JPG, PNG, WEBP, GIF) hoặc tệp PDF — chọn lại.")
		return
	}
	ctx := c.Request.Context()
	var cu, tinhTrang *string
	if h.pool().QueryRow(ctx, "SELECT residency_doc, residency_status FROM students WHERE id=$1 AND deleted_at IS NULL", id).Scan(&cu, &tinhTrang) != nil {
		notFound(c, "Không tìm thấy học viên")
		return
	}
	key := "tamtru/" + itoa(id) + "." + p.Ext
	if _, err := h.Store.PutBuffer(ctx, h.Store.CccdBucket, key, p.Buffer, p.ContentType); err != nil {
		handleStorageErr(c, err)
		return
	}
	if _, err := h.pool().Exec(ctx, "UPDATE students SET residency_doc=$1, residency_status='registered' WHERE id=$2", key, id); err != nil {
		serverErr(c)
		return
	}
	if cu != nil && *cu != "" && *cu != key {
		_ = h.Store.DeleteObject(ctx, h.Store.CccdBucket, *cu)
	}
	c.JSON(http.StatusOK, gin.H{"ok": true, "ext": p.Ext, "da_dang_ky": tinhTrang == nil || *tinhTrang != "registered"})
}

// DeleteResidencyDoc: DELETE /:id/residency-doc (admin,staff).
func (h *Handlers) DeleteResidencyDoc(c *gin.Context) {
	u := auth.CurrentUser(c)
	if !h.studentsFacilityGuard(c, u, c.Param("id")) {
		return
	}
	id, ok := paramInt(c, "id")
	if !ok {
		notFound(c, "Không tìm thấy học viên")
		return
	}
	ctx := c.Request.Context()
	var cu *string
	if h.pool().QueryRow(ctx, "SELECT residency_doc FROM students WHERE id=$1 AND deleted_at IS NULL", id).Scan(&cu) != nil {
		notFound(c, "Không tìm thấy học viên")
		return
	}
	if _, err := h.pool().Exec(ctx, "UPDATE students SET residency_doc=NULL WHERE id=$1", id); err != nil {
		serverErr(c)
		return
	}
	if cu != nil && *cu != "" && h.Store != nil {
		_ = h.Store.DeleteObject(ctx, h.Store.CccdBucket, *cu)
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// ListStudents: GET / (admin,staff). ?deleted ?facility ?q ?page ?limit. students.routes.js:136-168
func (h *Handlers) ListStudents(c *gin.Context) {
	u := auth.CurrentUser(c)
	ctx := c.Request.Context()
	del := "s.deleted_at IS NULL"
	if c.Query("deleted") == "1" {
		del = "s.deleted_at IS NOT NULL"
	}
	cond := []string{del}
	params := []interface{}{}
	// Đa cơ sở: điều hành lọc tuỳ chọn ?facility; quản lý cơ sở bị ÉP theo cơ sở của mình.
	if scope.IsExecutive(u) {
		if f := c.Query("facility"); f != "" {
			fv, _ := strconv.ParseFloat(f, 64)
			params = append(params, int(fv))
			cond = append(cond, "s.facility_id = $"+itoa(len(params)))
		}
	} else {
		scope.ApplyFacilityFilter(u, "s.facility_id", &cond, &params)
	}
	if q := strings.TrimSpace(c.Query("q")); q != "" {
		params = append(params, "%"+q+"%")
		i := itoa(len(params))
		cond = append(cond, "(s.name ILIKE $"+i+" OR s.code ILIKE $"+i+" OR s.phone ILIKE $"+i+" OR r.name ILIKE $"+i+")")
	}
	where := "WHERE " + joinAnd(cond)

	_, hasPage := c.GetQuery("page")
	_, hasLimit := c.GetQuery("limit")
	if hasPage || hasLimit {
		limit := 50
		if v := c.Query("limit"); v != "" {
			if fv, err := strconv.ParseFloat(v, 64); err == nil && fv != 0 {
				limit = int(fv)
			}
		}
		if limit < 1 {
			limit = 1
		}
		if limit > 200 {
			limit = 200
		}
		page := 1
		if v := c.Query("page"); v != "" {
			if fv, err := strconv.ParseFloat(v, 64); err == nil && fv != 0 {
				page = int(fv)
			}
		}
		if page < 1 {
			page = 1
		}
		var total int
		if err := h.pool().QueryRow(ctx, "SELECT COUNT(*)::int c FROM students s LEFT JOIN rooms r ON r.id = s.room_id "+where, params...).Scan(&total); err != nil {
			serverErr(c)
			return
		}
		params = append(params, limit)
		pL := itoa(len(params))
		params = append(params, (page-1)*limit)
		pO := itoa(len(params))
		rows, err := h.pool().Query(ctx, studentsListSelect+" "+where+" ORDER BY s.name LIMIT $"+pL+" OFFSET $"+pO, params...)
		if err != nil {
			serverErr(c)
			return
		}
		list, err := db.RowsToMaps(rows)
		if err != nil {
			serverErr(c)
			return
		}
		c.JSON(http.StatusOK, gin.H{"rows": list, "total": total, "page": page, "limit": limit})
		return
	}
	rows, err := h.pool().Query(ctx, studentsListSelect+" "+where+" ORDER BY s.name", params...)
	if err != nil {
		serverErr(c)
		return
	}
	list, err := db.RowsToMaps(rows)
	if err != nil {
		serverErr(c)
		return
	}
	c.JSON(http.StatusOK, list)
}

// ListStudentsArchive: GET /archive (admin,staff,secretary) — hồ sơ lưu trữ rút gọn: họ tên, ngày
// sinh, trường/lớp, số HĐ, ngày nhận/trả phòng + cờ scan HĐ/CCCD. Cắt các trường khác từ server.
func (h *Handlers) ListStudentsArchive(c *gin.Context) {
	u := auth.CurrentUser(c)
	cond := []string{"s.deleted_at IS NULL"}
	params := []interface{}{}
	scope.ApplyFacilityFilter(u, "s.facility_id", &cond, &params)
	rows, err := h.pool().Query(c.Request.Context(), `
	  SELECT s.id, s.name, s.birth_date, s.class_name, s.contract_no,
	    s.check_in_date, s.check_out_date,
	    (s.contract_scan IS NOT NULL) AS has_contract_scan,
	    (s.cccd_front IS NOT NULL) AS has_cccd_front,
	    (s.cccd_back IS NOT NULL) AS has_cccd_back,
	    (s.residency_doc IS NOT NULL) AS has_residency_doc
	  FROM students s WHERE `+joinAnd(cond)+` ORDER BY s.name`, params...)
	if err != nil {
		serverErr(c)
		return
	}
	list, err := db.RowsToMaps(rows)
	if err != nil {
		serverErr(c)
		return
	}
	c.JSON(http.StatusOK, list)
}

// ContractNoNext: GET /contract-no/next (admin,staff). students.routes.js:175-189
func (h *Handlers) ContractNoNext(c *gin.Context) {
	ctx := c.Request.Context()
	st, err := h.DB.GetSettings(ctx)
	if err != nil {
		serverErr(c)
		return
	}
	gender := "male"
	if c.Query("gender") == "female" {
		gender = "female"
	}
	entity := studentsEntityOf(gender, st)
	// Năm của số HĐ lấy theo NGÀY KÝ do form gửi lên (dãy đếm theo từng năm), không có thì lấy hôm nay.
	year := timeutil.Today()[:4]
	if dq := studentsSlice10(c.Query("date")); len(dq) >= 4 && valid.IsValidYmd(dq) {
		year = dq[:4]
	}
	var n int
	if err := h.pool().QueryRow(ctx, studentsSQLMaxSoHD("$1", "$2"), year, entity).Scan(&n); err != nil {
		serverErr(c)
		return
	}
	// student_id chỉ để nhận diện thành viên phòng thuê trọn (dùng chung HĐ của người ký, không số riêng).
	// KHÔNG giữ chỗ theo ngày nhận phòng nữa: số chính thức cấp tại lúc bấm Xác nhận nhận phòng.
	if sid := queryIntDefault(c, "student_id", 0); sid > 0 {
		tron, e := h.laThanhVienTron(ctx, sid)
		if e != nil {
			serverErr(c)
			return
		}
		if tron {
			c.JSON(http.StatusOK, gin.H{"contract_no": "", "dung_chung": true, "entity": entity})
			return
		}
	}
	c.JSON(http.StatusOK, gin.H{
		"contract_no": studentsSoHopDong(n+1, year, entity), "entity": entity, "seq": n + 1, "year": year})
}

// studentsSQLMaxSoHD: số lớn nhất đã cấp trong CÙNG năm + pháp nhân. Lớp ký tự H[DĐ]KTX là bắt buộc —
// Postgres so khớp chính xác nên khuôn chữ Đ KHÔNG thấy số cũ viết chữ D và ngược lại, đếm sót là
// cấp trùng số hợp đồng giấy. KHÔNG lọc deleted_at: số đã cấp thì không cấp lại.
func studentsSQLMaxSoHD(pYear, pEnt string) string {
	return `SELECT COALESCE(MAX((split_part(contract_no,'/',1))::int), 0)::int
	   FROM students
	  WHERE btrim(contract_no) ~ ('^[0-9]+/' || ` + pYear + ` || '/H[DĐ]KTX-' || ` + pEnt + ` || '$')`
}

// laThanhVienTron: thành viên phòng thuê trọn (không phải phòng trưởng đương nhiệm) dùng chung HĐ
// của người ký — không cấp số riêng.
func (h *Handlers) laThanhVienTron(ctx context.Context, studentID int) (bool, error) {
	var tron bool
	err := h.pool().QueryRow(ctx,
		`SELECT COALESCE(r.room_type = 'whole' AND NOT EXISTS (
		    SELECT 1 FROM room_leaders rl WHERE rl.student_id = s.id AND rl.to_date IS NULL), false)
		   FROM students s LEFT JOIN rooms r ON r.id = s.room_id WHERE s.id = $1`, studentID).Scan(&tron)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	return tron, err
}

// GetStudent: GET /:id (admin,staff). Kèm vehicles, violations, _v (xmin). students.routes.js:219-241
func (h *Handlers) GetStudent(c *gin.Context) {
	u := auth.CurrentUser(c)
	if !h.studentsFacilityGuard(c, u, c.Param("id")) {
		return
	}
	id, ok := paramInt(c, "id")
	if !ok {
		notFound(c, "Không tìm thấy học viên")
		return
	}
	ctx := c.Request.Context()
	rows, err := h.pool().Query(ctx, `
      SELECT s.*, r.name AS room_name, r.floor AS room_floor, r.gender AS room_gender, r.hang AS room_hang,
        u.username AS login_username,
        (u.deleted_at IS NOT NULL) AS login_locked,
        s.xmin::text AS _v
      FROM students s
      LEFT JOIN rooms r ON r.id = s.room_id
      LEFT JOIN users u ON u.student_id = s.id
      WHERE s.id=$1`, id)
	if err != nil {
		serverErr(c)
		return
	}
	row, err := db.RowToMap(rows)
	if err != nil {
		serverErr(c)
		return
	}
	if row == nil {
		notFound(c, "Không tìm thấy học viên")
		return
	}
	vehRows, err := h.pool().Query(ctx, "SELECT * FROM vehicles WHERE student_id=$1 AND deleted_at IS NULL ORDER BY id", id)
	if err != nil {
		serverErr(c)
		return
	}
	veh, err := db.RowsToMaps(vehRows)
	if err != nil {
		serverErr(c)
		return
	}
	row["vehicles"] = veh
	vioRows, err := h.pool().Query(ctx, "SELECT * FROM violations WHERE student_id=$1 AND deleted_at IS NULL ORDER BY date DESC, id DESC", id)
	if err != nil {
		serverErr(c)
		return
	}
	vio, err := db.RowsToMaps(vioRows)
	if err != nil {
		serverErr(c)
		return
	}
	row["violations"] = vio
	studentsSignCccd(row)
	c.JSON(http.StatusOK, row)
}

// CreateStudent: POST / (admin,staff). students.routes.js:252-355
func (h *Handlers) CreateStudent(c *gin.Context) {
	u := auth.CurrentUser(c)
	ctx := c.Request.Context()
	_, b := studentsReadBody(c)

	// ---- KIỂM TRA trước khi mở transaction ----
	if strings.TrimSpace(studentsStrOr(b["name"])) == "" {
		badRequest(c, "Nhập họ tên học viên")
		return
	}
	if pv := b["phone"]; pv != nil {
		ps := studentsJSString(pv)
		if strings.TrimSpace(ps) != "" && !valid.IsValidPhone(ps) {
			badRequest(c, "Số điện thoại không hợp lệ (cần 8–15 chữ số).")
			return
		}
	}
	if pv := b["parent_phone"]; pv != nil {
		ps := studentsJSString(pv)
		if strings.TrimSpace(ps) != "" && !valid.IsValidPhone(ps) {
			badRequest(c, "Số điện thoại phụ huynh không hợp lệ (cần 8–15 chữ số).")
			return
		}
	}
	for _, k := range studentsDateFields {
		if v, ok := b[k]; ok && v != nil {
			s := studentsJSString(v)
			if s != "" && !valid.IsValidYmd(s) {
				badRequest(c, valid.Nhan(k)+" không hợp lệ — chọn lại từ lịch.")
				return
			}
		}
	}
	// BL-78: lớp chặn XSS thứ hai, ở tầng ghi. esc() phía frontend là lớp duy nhất và nó nằm rải
	// trong hàng trăm template viết tay — sót một chỗ là hút được cả khối dữ liệu.
	if e := valid.KhongChoHTML(func(k string) (string, bool) {
		v, ok := b[k]
		if !ok || v == nil {
			return "", false
		}
		return studentsJSString(v), true
	}, []string{"name", "code", "class_name", "note", "deposit_bank", "deposit_account", "checkout_reason"}); e != "" {
		badRequest(c, e)
		return
	}
	ciCheck := studentsJSString(b["check_in_date"])
	coCheck := studentsJSString(b["check_out_date"])
	if valid.IsValidYmd(ciCheck) && valid.IsValidYmd(coCheck) && coCheck < ciCheck {
		badRequest(c, "Ngày trả phòng không thể trước ngày nhận phòng")
		return
	}
	// Trùng mã HV / CCCD -> 409
	dup, dupMsg, err := studentsFindDuplicate(ctx, h.pool(), studentsJSString(b["code"]), studentsJSString(b["id_card"]), nil)
	if err != nil {
		serverErr(c)
		return
	}
	if dup != nil {
		conflict(c, gin.H{"error": dupMsg, "existing": dup, "duplicate": true})
		return
	}
	// LUẬT XẾP PHÒNG
	roomIDPtr := studentsRoomIDPtr(b["room_id"])
	chk, err := roomrules.CheckRoomAssignment(ctx, h.pool(), nil, studentsJSString(b["gender"]), studentsJSString(b["rental_type"]), roomIDPtr)
	if err != nil {
		serverErr(c)
		return
	}
	if studentsBlockOrConfirm(c, chk, b["confirm_overload"] == true) {
		return
	}
	// Đa cơ sở: HV theo cơ sở của phòng; không xếp phòng -> theo cơ sở người tạo.
	var facIDArg interface{}
	if studentsJSTruthy(b["room_id"]) {
		var rmFac *int
		e := h.pool().QueryRow(ctx, "SELECT facility_id FROM rooms WHERE id=$1 AND deleted_at IS NULL", studentsPtrArg(roomIDPtr)).Scan(&rmFac)
		if e != nil {
			if errors.Is(e, pgx.ErrNoRows) {
				badRequest(c, "Phòng không tồn tại")
				return
			}
			serverErr(c)
			return
		}
		if fe := scope.AssertFacility(u, rmFac); fe != nil {
			c.JSON(fe.Status, gin.H{"error": fe.Error})
			return
		}
		facIDArg = studentsPtrArg(rmFac)
	} else {
		facIDArg = studentsPtrArg(scope.ResolveFacilityForCreate(u, studentsIntPtr(b["facility_id"])))
	}
	// Tài khoản đăng nhập (tuỳ chọn)
	createLogin := studentsJSTruthy(b["create_login"])
	var uname, pass string
	matKhauTuSinh := false
	if createLogin {
		if studentsJSTruthy(b["login_username"]) {
			uname = studentsJSString(b["login_username"])
		} else if studentsJSTruthy(b["code"]) {
			uname = studentsJSString(b["code"])
		}
		uname = strings.TrimSpace(uname)
		if uname == "" {
			badRequest(c, "Nhập tên đăng nhập (hoặc mã học viên) để tạo tài khoản.")
			return
		}
		// Không gửi khoá login_password = máy tự sinh, trả về MỘT LẦN cho nhân viên đưa học viên.
		if _, co := b["login_password"]; !co {
			mk, e := auth.MatKhauNgauNhien()
			if e != nil {
				serverErr(c, e)
				return
			}
			pass, matKhauTuSinh = mk, true
		} else {
			pass = strings.TrimSpace(studentsJSString(b["login_password"]))
			if len([]rune(pass)) < valid.InitialPasswordMin {
				badRequest(c, "Mật khẩu tài khoản tối thiểu "+itoa(valid.InitialPasswordMin)+" ký tự")
				return
			}
		}
		var one int
		if h.pool().QueryRow(ctx, "SELECT 1 FROM users WHERE lower(username)=lower($1) AND deleted_at IS NULL", uname).Scan(&one) == nil {
			badRequest(c, `Tên đăng nhập "`+uname+`" đã tồn tại`)
			return
		}
	}

	today := timeutil.Today()
	checkIn := today
	if studentsJSTruthy(b["check_in_date"]) {
		checkIn = studentsJSString(b["check_in_date"])
	}
	checkOut := ""
	if studentsJSTruthy(b["check_out_date"]) {
		checkOut = studentsJSString(b["check_out_date"])
	}
	// BL-128: tạo hồ sơ kèm xếp phòng và vào ở ngay = một bước nhận phòng -> bắt buộc ngày sinh đúng
	// khoảng tuổi; các trường hợp còn lại chỉ kiểm khi có nhập.
	if e := h.kiemNgaySinh(ctx, studentsJSString(b["birth_date"]), roomIDPtr,
		studentsJSTruthy(b["room_id"]) && checkIn <= today); e != "" {
		badRequest(c, e)
		return
	}
	status := "in"
	if checkOut != "" && checkOut <= today {
		status = "out"
	}
	settings, err := h.DB.GetSettings(ctx)
	if err != nil {
		serverErr(c)
		return
	}
	takeDeposit := studentsJSTruthy(b["deposit_paid"])
	depositFee := studentsSettingNum(settings, "deposit_fee")

	// Giá trị theo cột INSERT (students.routes.js:305-316)
	var checkOutArg interface{}
	if checkOut != "" {
		checkOutArg = checkOut
	}
	var depositAmountArg interface{} = 0
	depositStatusArg := "none"
	var depositDateArg interface{}
	if takeDeposit {
		depositAmountArg = depositFee
		depositStatusArg = "held"
		depositDateArg = checkIn
	}
	reasonStr := studentsJSString(b["checkout_reason"])
	var checkoutReasonArg interface{}
	if checkOut != "" && studentsCheckoutReasons[reasonStr] {
		checkoutReasonArg = reasonStr
	} else if checkOut != "" {
		checkoutReasonArg = "other"
	}
	name := valid.TenChuan(studentsStrOr(b["name"]))

	params := studentsCoreFields(b, checkIn) // $1..$16
	params = append(params,
		nil,               // $17 cccd_image (upload sau — CHƯA port S3)
		status,            // $18
		checkOutArg,       // $19
		depositAmountArg,  // $20
		depositStatusArg,  // $21
		depositDateArg,    // $22
		nil,               // $23 cccd_front
		nil,               // $24 cccd_back
		checkoutReasonArg, // $25
		studentsDateOrNull(b["class_start_date"]),                     // $26
		studentsDateOrNull(b["expected_departure"]),                   // $27
		studentsStrOr(b["parent_phone"]),                              // $28
		studentsPct(b["room_fee_discount_pct"]),                       // $29
		facIDArg,                                                      // $30
		studentsPct(b["water_discount_pct"]),                          // $31
		studentsPct(b["electric_discount_pct"]),                       // $32
		studentsPct(b["service_discount_pct"]),                        // $33
		studentsPct(b["washing_discount_pct"]),                        // $34
		studentsPct(b["parking_discount_pct"]),                        // $35
		strings.ToLower(strings.TrimSpace(studentsStrOr(b["email"]))), // $36 — hạ chữ thường để khớp SSO không phụ thuộc hoa/thường
	)

	if !h.studentsValidateCccd(c, b, nil) { // 400 nếu ảnh CCCD sai (trước khi ghi)
		return
	}
	var student map[string]interface{}
	txErr := h.DB.WithTx(ctx, func(tx pgx.Tx) error {
		rows, e := tx.Query(ctx, `INSERT INTO students
          (code, name, gender, phone, id_card, birth_date, class_name, room_id, check_in_date, note,
           uses_washing, rental_type, residency_status, contract_no, contract_date, contract_status, cccd_image,
           status, check_out_date, deposit_amount, deposit_status, deposit_date, cccd_front, cccd_back, checkout_reason,
           class_start_date, expected_departure, parent_phone, room_fee_discount_pct, facility_id,
           water_discount_pct, electric_discount_pct, service_discount_pct, washing_discount_pct, parking_discount_pct,
           email, washing_from)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,`+washingFromMoiSQL("$11")+`) RETURNING *`,
			params...)
		if e != nil {
			return e
		}
		st, e := db.RowToMap(rows)
		if e != nil {
			return e
		}
		student = st
		sid := intFromDB(st["id"])
		// BL-117: ngày còn ở TƯƠNG LAI = dự kiến, chưa ai xác nhận -> chuyển sang planned_*, không mở lượt
		// ở, không ghi nhật ký "vào ở". Ngày hôm nay/quá khứ do admin nhập tay = đã xác nhận.
		vaoThat := checkIn <= today
		if !vaoThat {
			if _, e := tx.Exec(ctx, "UPDATE students SET planned_check_in=check_in_date, check_in_date=NULL WHERE id=$1", sid); e != nil {
				return e
			}
			student["planned_check_in"], student["check_in_date"] = checkIn, nil
		}
		if checkOut != "" && checkOut > today {
			if _, e := tx.Exec(ctx, "UPDATE students SET planned_check_out=check_out_date, check_out_date=NULL WHERE id=$1", sid); e != nil {
				return e
			}
			student["planned_check_out"], student["check_out_date"] = checkOut, nil
		}
		// (CCCD upload BỎ — CHƯA port S3; bản ghi vẫn được tạo với cccd_* = null)
		if studentsJSTruthy(b["room_id"]) && vaoThat {
			if e := roomstays.OpenStay(ctx, tx, sid, roomIDPtr, checkIn); e != nil {
				return e
			}
			if checkOut != "" && checkOut <= today {
				if e := roomstays.CloseStay(ctx, tx, sid, checkOut); e != nil {
					return e
				}
			}
		}
		if vaoThat {
			if _, e := tx.Exec(ctx,
				`INSERT INTO logs (student_id, type, date, room_id, note, source) VALUES ($1,'in',$2,$3,'Đăng ký & vào ở','admin')`,
				sid, checkIn, studentsPtrArg(roomIDPtr)); e != nil {
				return e
			}
		}
		if createLogin {
			hash, e := bcrypt.GenerateFromPassword([]byte(pass), 10)
			if e != nil {
				return e
			}
			if _, e := tx.Exec(ctx,
				`INSERT INTO users (username, password_hash, role, full_name, student_id, must_change_password) VALUES ($1,$2,'student',$3,$4,true)`,
				uname, string(hash), name, sid); e != nil {
				return e
			}
		}
		return nil
	})
	if txErr != nil {
		serverErr(c)
		return
	}
	// Upload ảnh CCCD -> S3 + cập nhật key (sau commit; lỗi kho không huỷ hồ sơ đã tạo).
	if h.Store != nil {
		sid := intFromDB(student["id"])
		for _, f := range []string{"cccd_image", "cccd_front", "cccd_back"} {
			if _, key, changed := h.studentsResolveCccd(ctx, sid, f, studentsJSString(b[f]), ""); changed && key != "" {
				_, _ = h.pool().Exec(ctx, "UPDATE students SET "+f+"=$1 WHERE id=$2", key, sid)
				student[f] = key
			}
		}
	}
	studentsLogOverloads(ctx, h.pool(), c, u, intFromDB(student["id"]), studentsJSString(student["name"]), chk.Warnings)
	studentsSignCccd(student)
	student["warnings"] = chk.Warnings
	if matKhauTuSinh {
		student["account"] = gin.H{"username": uname, "password": pass}
	}
	c.JSON(http.StatusCreated, student)
}

// UpdateStudent: PUT /:id (admin,staff). MERGE + khoá lạc quan xmin. students.routes.js:357-418
func (h *Handlers) UpdateStudent(c *gin.Context) {
	u := auth.CurrentUser(c)
	if !h.studentsFacilityGuard(c, u, c.Param("id")) {
		return
	}
	id, ok := paramInt(c, "id")
	if !ok {
		notFound(c, "Không tìm thấy học viên")
		return
	}
	ctx := c.Request.Context()
	_, raw := studentsReadBody(c)

	curRows, err := h.pool().Query(ctx, "SELECT * FROM students WHERE id=$1 AND deleted_at IS NULL", id)
	if err != nil {
		serverErr(c)
		return
	}
	cur, err := db.RowToMap(curRows)
	if err != nil {
		serverErr(c)
		return
	}
	if cur == nil {
		notFound(c, "Không tìm thấy học viên")
		return
	}
	// MERGE: b = {...cur}, ghi đè bằng field GỬI lên (kể cả null).
	b := map[string]interface{}{}
	for k, v := range cur {
		b[k] = v
	}
	for k, v := range raw {
		b[k] = v
	}
	// Chặn ngày ảo trong dữ liệu GỬI LÊN (raw)
	for _, k := range studentsDateFields {
		if v, ok := raw[k]; ok && v != nil {
			s := studentsJSString(v)
			if s != "" && !valid.IsValidYmd(s) {
				badRequest(c, valid.Nhan(k)+" không hợp lệ — chọn lại từ lịch.")
				return
			}
		}
	}
	// BL-128: chỉ xét khi lần lưu này ĐỔI ngày sinh — hồ sơ cũ đang sai tuổi vẫn sửa được thứ khác
	// (owner chốt 19/09: liệt kê ở Kiểm dữ liệu, không chặn cứng), nhưng không được xoá trắng.
	if rv, sent := raw["birth_date"]; sent {
		moi, cu := studentsSlice10(studentsJSString(rv)), studentsSlice10(studentsJSString(cur["birth_date"]))
		if moi == "" && cu != "" {
			badRequest(c, "Không được xoá trắng ngày sinh của hồ sơ.")
			return
		}
		if moi != "" && moi != cu {
			if e := h.kiemNgaySinh(ctx, moi, studentsRoomIDPtr(b["room_id"]), false); e != "" {
				badRequest(c, e)
				return
			}
		}
	}
	// BL-78: lớp chặn XSS thứ hai, xét ĐÚNG những trường lần này gửi lên.
	if e := valid.KhongChoHTML(func(k string) (string, bool) {
		v, ok := raw[k]
		if !ok || v == nil {
			return "", false
		}
		return studentsJSString(v), true
	}, []string{"name", "code", "class_name", "note", "deposit_bank", "deposit_account", "checkout_reason"}); e != "" {
		badRequest(c, e)
		return
	}
	ciM := studentsJSString(b["check_in_date"])
	coM := studentsJSString(b["check_out_date"])
	if valid.IsValidYmd(ciM) && valid.IsValidYmd(coM) && studentsSlice10(coM) < studentsSlice10(ciM) {
		badRequest(c, "Ngày trả phòng không thể trước ngày nhận phòng")
		return
	}
	// Ngày trả phòng chỉ ĐẶT/ĐỔI được sang ngày TƯƠNG LAI. Ngày đã qua là việc đã rồi — phiếu tháng
	// đó đã phát, công-tơ đã chốt — sửa ở đây là làm lệch sổ mà không ai thấy.
	homNay := timeutil.Today()
	coThat := studentsSlice10(studentsJSString(cur["check_out_date"]))
	lichCu := studentsSlice10(studentsJSString(cur["planned_check_out"]))
	coMoi := studentsSlice10(coM)
	if coThat != "" {
		if coMoi != coThat {
			badRequest(c, "Học viên đã trả phòng ngày "+timeutil.NgayVN(coThat)+". Ngày đã qua không sửa được ở đây.")
			return
		}
	} else if coMoi != lichCu {
		if coMoi != "" && coMoi <= homNay {
			badRequest(c, "Ngày trả phòng phải sau hôm nay ("+timeutil.NgayVN(homNay)+"). Trả phòng hôm nay hoặc đã trả rồi thì dùng nút Trả phòng.")
			return
		}
		if coMoi != "" {
			msg, e := checkout.BadCheckoutDate(ctx, h.pool(), id, coMoi, studentsSlice10(ciM))
			if e != nil {
				serverErr(c)
				return
			}
			if msg != "" {
				badRequest(c, msg)
				return
			}
		}
	}
	if pv := b["phone"]; pv != nil {
		ps := studentsJSString(pv)
		if strings.TrimSpace(ps) != "" && !valid.IsValidPhone(ps) {
			badRequest(c, "Số điện thoại không hợp lệ (cần 8–15 chữ số).")
			return
		}
	}
	// Chặn trùng cả ở đường SỬA
	dup, dupMsg, err := studentsFindDuplicate(ctx, h.pool(), studentsJSString(b["code"]), studentsJSString(b["id_card"]), &id)
	if err != nil {
		serverErr(c)
		return
	}
	if dup != nil {
		conflict(c, gin.H{"error": dupMsg, "existing": dup, "duplicate": true})
		return
	}
	// LUẬT XẾP PHÒNG ở đường SỬA — bỏ qua khi hồ sơ đã rời mà phòng KHÔNG đổi: đó chỉ là sửa thông
	// tin, không phải xếp ai vào đâu.
	chkU := &roomrules.Result{Errors: []string{}, Warnings: []roomrules.Warning{}}
	if !studentsChiSuaThongTin(cur, b) {
		chkU, err = roomrules.CheckRoomAssignment(ctx, h.pool(), &id, studentsJSString(b["gender"]), studentsJSString(b["rental_type"]), studentsRoomIDPtr(b["room_id"]))
		if err != nil {
			serverErr(c)
			return
		}
		if studentsBlockOrConfirm(c, chkU, raw["confirm_overload"] == true) {
			return
		}
	}
	// Lịch dự kiến trả ($27): payload KHÔNG gửi check_out_date -> GIỮ nguyên lịch cũ (đúng hợp đồng ở
	// saveStudent: ô vắng mặt = không gửi = server giữ nguyên). Gửi rỗng = cố ý huỷ báo trả; gửi ngày = đặt/đổi.
	// Trước đây field vắng vẫn bị hiểu là null -> sửa việc khác (vd hợp đồng) xoá nhầm ngày trả đã duyệt.
	var pco interface{}
	if _, sent := raw["check_out_date"]; sent {
		pco = studentsDateOrNull(b["check_out_date"])
	} else if lichCu != "" {
		pco = lichCu
	}
	params := studentsCoreFields(b, nil) // $1..$16
	params = append(params,
		studentsDateOrNull(b["class_start_date"]),                     // $17
		studentsDateOrNull(b["expected_departure"]),                   // $18
		studentsStrOr(b["parent_phone"]),                              // $19
		studentsPct(b["room_fee_discount_pct"]),                       // $20
		studentsPct(b["water_discount_pct"]),                          // $21
		studentsPct(b["electric_discount_pct"]),                       // $22
		studentsPct(b["service_discount_pct"]),                        // $23
		studentsPct(b["washing_discount_pct"]),                        // $24
		studentsPct(b["parking_discount_pct"]),                        // $25
		strings.ToLower(strings.TrimSpace(studentsStrOr(b["email"]))), // $26
		pco, // $27 — lịch dự kiến trả (xem pco phía trên)
	)
	// BL-117: form hồ sơ KHÔNG xác nhận vào/ra. Chưa xác nhận (check_in_date NULL) thì ô "ngày vào" sửa
	// lịch dự kiến; đã xác nhận thì sửa ngày thật (Reconcile lượt ở như cũ). Ô "ngày trả" luôn là dự kiến.
	cols := `code=$1, name=$2, gender=$3, phone=$4, id_card=$5, birth_date=$6, class_name=$7, room_id=$8,
      check_in_date=CASE WHEN check_in_date IS NULL THEN NULL ELSE $9::date END,
      planned_check_in=CASE WHEN check_in_date IS NULL THEN $9::date ELSE planned_check_in END,
      note=$10, washing_from=` + washingFromSQL("$11") + `, washing_to=` + washingToSQL("$11") + `, uses_washing=$11,
      rental_type=$12, residency_status=$13,
      contract_no=$14, contract_date=$15, contract_status=$16,
      class_start_date=$17, expected_departure=$18, parent_phone=$19, room_fee_discount_pct=$20,
      water_discount_pct=$21, electric_discount_pct=$22, service_discount_pct=$23,
      washing_discount_pct=$24, parking_discount_pct=$25, email=$26,
      planned_check_out=CASE WHEN check_out_date IS NOT NULL THEN planned_check_out ELSE $27::date END`
	// (CCCD extra BỎ — CHƯA port S3; cột cccd_* không đổi ở PUT)
	params = append(params, id) // $28
	sql := "UPDATE students SET " + cols + " WHERE id=$28"
	if studentsJSTruthy(raw["_v"]) {
		params = append(params, studentsJSString(raw["_v"])) // $29
		sql = "UPDATE students SET " + cols + " WHERE id=$28 AND xmin::text = $29"
	}
	sql += " RETURNING *"

	if !h.studentsValidateCccd(c, raw, cur) { // 400 nếu ảnh CCCD sai (trước khi ghi)
		return
	}
	upRows, err := h.pool().Query(ctx, sql, params...)
	if err != nil {
		serverErr(c)
		return
	}
	row, err := db.RowToMap(upRows)
	if err != nil {
		serverErr(c)
		return
	}
	if row == nil {
		var conName string
		if h.pool().QueryRow(ctx, "SELECT name FROM students WHERE id=$1 AND deleted_at IS NULL", id).Scan(&conName) != nil {
			notFound(c, "Không tìm thấy học viên")
			return
		}
		conflict(c, gin.H{
			"conflict": true,
			"error": `Hồ sơ "` + conName + `" vừa được người khác sửa sau khi bạn mở ra.` + "\n\n" +
				"Lưu bây giờ sẽ đè mất thay đổi của họ. Đóng hộp này, mở lại để xem bản mới nhất rồi sửa tiếp.",
		})
		return
	}
	// BL-09: đồng bộ tên sang users.full_name (tài khoản đăng nhập của HV). Không có dòng này thì cổng
	// HV vẫn chào bằng tên cũ (/me đọc users.full_name) — lệch DỮ LIỆU trong CSDL, đăng xuất/vào lại
	// KHÔNG cứu được. Không có tài khoản -> 0 dòng bị ảnh hưởng (vô hại).
	_, _ = h.pool().Exec(ctx, "UPDATE users SET full_name=$1 WHERE student_id=$2", studentsJSString(row["name"]), id)
	// Sửa ô Phòng/Ngày = ĐÍNH CHÍNH lượt ở
	ciStr := ""
	if studentsJSTruthy(row["check_in_date"]) {
		ciStr = studentsSlice10(studentsJSString(row["check_in_date"]))
	}
	coStr := ""
	if studentsJSTruthy(row["check_out_date"]) {
		coStr = studentsSlice10(studentsJSString(row["check_out_date"]))
	}
	if err := roomstays.Reconcile(ctx, h.pool(), intFromDB(row["id"]), intPtrFromDB(row["room_id"]), ciStr, coStr); err != nil {
		serverErr(c)
		return
	}
	// Lịch vào/ra nay là ngày TÍNH TIỀN (owner 04-05/09): sửa lịch ở form thì phiếu các kỳ chạm tới
	// phải tính lại ngay, không đợi ai bấm "Tính lại". Phiếu đã thu được RecalcInvoice tự bỏ qua.
	hieuLuc := func(m map[string]interface{}) [2]string {
		ci := studentsSlice10(studentsJSString(m["check_in_date"]))
		if ci == "" {
			ci = studentsSlice10(studentsJSString(m["planned_check_in"]))
		}
		co := studentsSlice10(studentsJSString(m["check_out_date"]))
		if co == "" {
			co = studentsSlice10(studentsJSString(m["planned_check_out"]))
		}
		return [2]string{ci, co}
	}
	if truoc, sauKhiLuu := hieuLuc(cur), hieuLuc(row); truoc != sauKhiLuu {
		thang := map[string]bool{}
		for _, d := range []string{truoc[0], truoc[1], sauKhiLuu[0], sauKhiLuu[1]} {
			if len(d) >= 7 {
				thang[d[:7]] = true
			}
		}
		for m := range thang {
			_, _ = invoicecalc.RecalcInvoice(ctx, h.DB, id, m)
		}
	}
	// Upload/đổi/xoá ảnh CCCD (resolveCccd cho sửa: chỉ field CÓ gửi lên).
	if h.Store != nil {
		for _, f := range []string{"cccd_image", "cccd_front", "cccd_back"} {
			rv, sent := raw[f]
			if !sent {
				continue
			}
			setNull, key, changed := h.studentsResolveCccd(ctx, intFromDB(row["id"]), f, studentsJSString(rv), studentsJSString(cur[f]))
			if !changed {
				continue
			}
			if setNull {
				_, _ = h.pool().Exec(ctx, "UPDATE students SET "+f+"=NULL WHERE id=$1", id)
				row[f] = nil
			} else if key != "" {
				_, _ = h.pool().Exec(ctx, "UPDATE students SET "+f+"=$1 WHERE id=$2", key, id)
				row[f] = key
			}
		}
	}
	studentsLogOverloads(ctx, h.pool(), c, u, intFromDB(row["id"]), studentsJSString(row["name"]), chkU.Warnings)
	if h.hopDongDuBaThuLaHoanTat(ctx, intFromDB(row["id"])) {
		row["contract_status"] = "done"
	}
	studentsSignCccd(row)
	row["warnings"] = chkU.Warnings
	c.JSON(http.StatusOK, row)
}

// DeleteStudent: DELETE /:id (admin,staff) — xoá mềm. students.routes.js:421-424
func (h *Handlers) DeleteStudent(c *gin.Context) {
	u := auth.CurrentUser(c)
	if !h.studentsFacilityGuard(c, u, c.Param("id")) {
		return
	}
	id, ok := paramInt(c, "id")
	if !ok {
		serverErr(c) // id phi số -> câu lệnh SQL vỡ như Node (500)
		return
	}
	_, b := studentsReadBody(c)
	// Chỉ nhận CHUỖI. studentsJSString biến object/mảng thành chuỗi rác, mà Go với Node còn
	// ra chuỗi rác khác nhau -> hai backend lệch dữ liệu.
	thoRaw, _ := b["reason"].(string)
	if e := valid.KhongChoHTML(func(k string) (string, bool) { return thoRaw, k == "reason" },
		[]string{"reason"}); e != "" {
		badRequest(c, e)
		return
	}
	lyDo := studentsLyDoKhoa(thoRaw)
	tag, err := h.pool().Exec(c.Request.Context(),
		"UPDATE students SET deleted_at=now(), lock_reason=$2 WHERE id=$1", id, lyDo)
	if err != nil {
		serverErr(c)
		return
	}
	if tag.RowsAffected() == 0 {
		notFound(c, "Không tìm thấy học viên")
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true, "lock_reason": lyDo})
}

// studentsLyDoKhoa: lý do khoá hồ sơ. Bỏ trống -> lý do mặc định, không để trống trơn.
// Ký tự vô hình (zero-width, BOM) cũng tính là trống — không thì ô "Lý do khoá" hiện ra trắng trơn.
func studentsLyDoKhoa(s string) string {
	v := strings.TrimSpace(s)
	v = strings.Map(func(r rune) rune {
		if unicode.Is(unicode.Cf, r) {
			return -1
		}
		return r
	}, v)
	v = strings.TrimSpace(v)
	if v == "" {
		return studentsLyDoKhoaMacDinh
	}
	if len([]rune(v)) > 300 {
		v = string([]rune(v)[:300])
	}
	return v
}

const studentsLyDoKhoaMacDinh = "Ngừng dịch vụ thuê phòng"

// RestoreStudent: POST /:id/restore (admin,staff). students.routes.js:427-430
func (h *Handlers) RestoreStudent(c *gin.Context) {
	u := auth.CurrentUser(c)
	if !h.studentsFacilityGuard(c, u, c.Param("id")) {
		return
	}
	id, ok := paramInt(c, "id")
	if !ok {
		serverErr(c)
		return
	}
	// Mở khoá thì lý do hết hiệu lực — để lại sẽ hiện lẫn với hồ sơ đang hoạt động.
	if _, err := h.pool().Exec(c.Request.Context(), "UPDATE students SET deleted_at=NULL, lock_reason='' WHERE id=$1", id); err != nil {
		serverErr(c)
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

// StudentWashing: POST /:id/washing (admin,staff). students.routes.js:433-440
func (h *Handlers) StudentWashing(c *gin.Context) {
	u := auth.CurrentUser(c)
	if !h.studentsFacilityGuard(c, u, c.Param("id")) {
		return
	}
	id, ok := paramInt(c, "id")
	if !ok {
		serverErr(c)
		return
	}
	_, b := studentsReadBody(c)
	on := studentsJSTruthy(b["on"])
	rows, err := h.pool().Query(c.Request.Context(),
		"UPDATE students SET washing_from="+washingFromSQL("$1")+", washing_to="+washingToSQL("$1")+", uses_washing=$1 WHERE id=$2 AND deleted_at IS NULL RETURNING id", on, id)
	if err != nil {
		serverErr(c)
		return
	}
	row, err := db.RowToMap(rows)
	if err != nil {
		serverErr(c)
		return
	}
	if row == nil {
		notFound(c, "Không tìm thấy học viên")
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true, "on": on})
}

// StudentCheckin: POST /:id/checkin (admin,staff). students.routes.js:443-467
func (h *Handlers) StudentCheckin(c *gin.Context) {
	u := auth.CurrentUser(c)
	if !h.studentsFacilityGuard(c, u, c.Param("id")) {
		return
	}
	id, ok := paramInt(c, "id")
	if !ok {
		serverErr(c)
		return
	}
	ctx := c.Request.Context()
	data, b := studentsReadBody(c)
	if bad := studentsRejectUnknown(studentsOrderedKeys(data), []string{"date", "room_id", "note", "confirm_overload", "planned_check_out"}); bad != "" {
		badRequest(c, bad)
		return
	}
	if dv := b["date"]; dv != nil && !valid.IsValidYmd(studentsJSString(dv)) {
		badRequest(c, "Ngày nhận phòng không hợp lệ")
		return
	}
	if pv := b["planned_check_out"]; studentsJSTruthy(pv) && !valid.IsValidYmd(studentsJSString(pv)) {
		badRequest(c, "Ngày dự kiến trả không hợp lệ")
		return
	}
	meRows, err := h.pool().Query(ctx, "SELECT gender, rental_type, name, cccd_front, cccd_back, room_id, birth_date::text AS birth_date, planned_check_in::text AS lich_vao, planned_check_out::text AS lich_tra FROM students WHERE id=$1 AND deleted_at IS NULL", id)
	if err != nil {
		serverErr(c)
		return
	}
	me, err := db.RowToMap(meRows)
	if err != nil {
		serverErr(c)
		return
	}
	if me == nil {
		notFound(c, "Không tìm thấy học viên")
		return
	}
	// Đủ 2 mặt CCCD là điều kiện nhận phòng (owner chốt 12/09/2026): học viên đang đứng tại chỗ,
	// chụp bổ sung được ngay; qua bước này rồi thì rất khó đòi.
	if thieu := studentsThieuCccd(studentsJSString(me["cccd_front"]), studentsJSString(me["cccd_back"])); thieu != "" {
		badRequest(c, "Chưa có ảnh CCCD "+thieu+" trong hồ sơ. Bấm Sửa hồ sơ để tải ảnh lên rồi xác nhận nhận phòng.")
		return
	}
	roomIDPtr := studentsRoomIDPtr(b["room_id"])
	if roomIDPtr == nil {
		roomIDPtr = intPtrFromDB(me["room_id"])
	}
	// BL-128: nhận phòng là cửa chốt cuối — tới đây vẫn thiếu/sai ngày sinh thì không cho qua.
	if e := h.kiemNgaySinh(ctx, studentsJSString(me["birth_date"]), roomIDPtr, true); e != "" {
		badRequest(c, e)
		return
	}
	chkI, err := roomrules.CheckRoomAssignment(ctx, h.pool(), &id, studentsJSString(me["gender"]), studentsJSString(me["rental_type"]), roomIDPtr)
	if err != nil {
		serverErr(c)
		return
	}
	if studentsBlockOrConfirm(c, chkI, b["confirm_overload"] == true) {
		return
	}
	studentsLogOverloads(ctx, h.pool(), c, u, id, studentsJSString(me["name"]), chkI.Warnings)
	d := timeutil.Today()
	if studentsJSTruthy(b["date"]) {
		d = studentsJSString(b["date"])
	}
	if d > timeutil.Today() {
		badRequest(c, "Ngày nhận phòng thật không thể ở tương lai. Muốn đặt lịch thì sửa ngày dự kiến ở hồ sơ.")
		return
	}
	// Diện HĐ hay phiếu bàn giao xét theo NGÀY DỰ KIẾN TRẢ: ưu tiên ô trên form, không có thì lấy ngày
	// đã đăng ký trong hồ sơ (phải đọc TRƯỚC vì xacNhanNhanPhong xoá cột này).
	pout := studentsSlice10(studentsStrOr(b["planned_check_out"]))
	if pout != "" && pout <= d {
		badRequest(c, "Ngày dự kiến trả phải sau ngày nhận phòng")
		return
	}
	if pout == "" {
		if lt := studentsSlice10(studentsJSString(me["lich_tra"])); lt > d {
			pout = lt
		}
	}
	// BL-117: đây là BƯỚC XÁC NHẬN — ngày thật, lượt ở, nhật ký cùng một hàm với an ninh bàn giao.
	note := studentsStrOr(b["note"])
	if note == "" {
		note = "Nhận phòng"
	}
	if err := h.xacNhanNhanPhong(ctx, id, roomIDPtr, d, note, "admin"); err != nil {
		serverErr(c)
		return
	}
	// Phiếu kỳ này có thể đã lập theo NGÀY DỰ KIẾN — xác nhận xong tính lại theo ngày thật
	// (và cả kỳ dự kiến cũ nếu vào lệch tháng).
	_, _ = invoicecalc.RecalcInvoice(ctx, h.DB, id, d[:7])
	if lich := studentsSlice10(studentsJSString(me["lich_vao"])); len(lich) >= 7 && lich[:7] != d[:7] {
		_, _ = invoicecalc.RecalcInvoice(ctx, h.DB, id, lich[:7])
	}
	if pout != "" { // giữ lại ngày dự kiến trả (bước xác nhận vừa xoá cột này theo luật BL-117)
		_, _ = h.pool().Exec(ctx, "UPDATE students SET planned_check_out=$1 WHERE id=$2", pout, id)
	}
	rows, err := h.pool().Query(ctx, "SELECT * FROM students WHERE id=$1", id)
	if err != nil {
		serverErr(c)
		return
	}
	row, err := db.RowToMap(rows)
	if err != nil {
		serverErr(c)
		return
	}
	if row == nil {
		notFound(c, "Không tìm thấy học viên")
		return
	}
	c.JSON(http.StatusOK, row)
}

// traPhongIn: đầu vào của lõi trả phòng thật.
type traPhongIn struct {
	Date, NoticeDate, Reason, Note string
	HasMeter                       bool
	Meter                          float64
}

// traPhongLoi: đẩy mã lỗi của traPhong ra response.
func traPhongLoi(c *gin.Context, code int, msg string) {
	if code == http.StatusInternalServerError {
		serverErr(c)
		return
	}
	c.JSON(code, gin.H{"error": msg})
}

// StudentCheckout: POST /:id/checkout (admin,staff). students.routes.js:470-530
func (h *Handlers) StudentCheckout(c *gin.Context) {
	u := auth.CurrentUser(c)
	if !h.studentsFacilityGuard(c, u, c.Param("id")) {
		return
	}
	id, ok := paramInt(c, "id")
	if !ok {
		serverErr(c)
		return
	}
	data, b := studentsReadBody(c)
	if bad := studentsRejectUnknown(studentsOrderedKeys(data), []string{"date", "notice_date", "reason", "note", "meter_reading"}); bad != "" {
		badRequest(c, bad)
		return
	}
	if dv := b["date"]; dv != nil && !valid.IsValidYmd(studentsJSString(dv)) {
		badRequest(c, "Ngày trả phòng không hợp lệ")
		return
	}
	if nv := b["notice_date"]; nv != nil {
		ns := studentsJSString(nv)
		if ns != "" && !valid.IsValidYmd(ns) {
			badRequest(c, "Ngày báo trả phòng không hợp lệ")
			return
		}
	}
	in := traPhongIn{Reason: studentsJSString(b["reason"]), Note: studentsStrOr(b["note"])}
	if studentsJSTruthy(b["date"]) {
		in.Date = studentsJSString(b["date"])
	}
	if studentsJSTruthy(b["notice_date"]) {
		in.NoticeDate = studentsJSString(b["notice_date"])
	}
	hasMeter, reading, finite := studentsMeterVal(b["meter_reading"])
	if hasMeter && !finite {
		badRequest(c, "Chỉ số công-tơ phải là số không âm")
		return
	}
	in.HasMeter, in.Meter = hasMeter, reading
	out, code, msg := h.traPhong(c.Request.Context(), u, id, in)
	if code != 0 {
		traPhongLoi(c, code, msg)
		return
	}
	c.JSON(http.StatusOK, out)
}

// traPhong: lõi trả phòng THẬT — Check-out của quản trị và xác nhận biên bản bàn giao (BL-121) đi cùng
// một đường. Ngày rời ≤ hôm nay thì đặt luôn mốc xác nhận (checkout_confirmed_at / checkout_actual_date).
// Trả (kết quả, mã HTTP lỗi, thông điệp); mã 0 = xong.
func (h *Handlers) traPhong(ctx context.Context, u *auth.User, id int, in traPhongIn) (gin.H, int, string) {
	d := in.Date
	if d == "" {
		d = timeutil.Today()
	}
	// Ngày rời THẬT không thể ở tương lai — đặt lịch trả thì sửa ngày dự kiến ở hồ sơ.
	if d > timeutil.Today() {
		return nil, http.StatusBadRequest, "Ngày trả phòng thực tế không thể ở tương lai. Muốn đặt lịch trả thì sửa ngày dự kiến ở hồ sơ."
	}
	ciRows, err := h.pool().Query(ctx, "SELECT check_in_date, status, check_out_date FROM students WHERE id=$1 AND deleted_at IS NULL", id)
	if err != nil {
		return nil, http.StatusInternalServerError, ""
	}
	ci, err := db.RowToMap(ciRows)
	if err != nil {
		return nil, http.StatusInternalServerError, ""
	}
	if ci == nil {
		return nil, http.StatusNotFound, "Không tìm thấy học viên"
	}
	// M-2: chặn check-out LẦN 2 — nhưng chỉ khi đã rời THẬT. Ngày trả còn ở tương lai là hồ sơ cũ
	// kẹt từ trước bản vá; người thật còn trong phòng nên vẫn phải cho ghi ngày rời thực tế.
	if studentsJSString(ci["status"]) == "out" {
		co := studentsSlice10(studentsJSString(ci["check_out_date"]))
		if co == "" || co <= timeutil.Today() {
			coStr := ""
			if co != "" {
				coStr = " ngày " + co
			}
			return nil, http.StatusConflict, "Học viên đã trả phòng" + coStr + ". Rời sớm/muộn hơn ngày đã ghi thì mở hồ sơ bấm \"Sửa ngày trả\"."
		}
	}
	badDate, err := checkout.BadCheckoutDate(ctx, h.pool(), id, d, studentsJSString(ci["check_in_date"]))
	if err != nil {
		return nil, http.StatusInternalServerError, ""
	}
	if badDate != "" {
		return nil, http.StatusBadRequest, badDate
	}
	rs := "other"
	if studentsCheckoutReasons[in.Reason] {
		rs = in.Reason
	}
	curRows, err := h.pool().Query(ctx, "SELECT room_id FROM students WHERE id=$1", id)
	if err != nil {
		return nil, http.StatusInternalServerError, ""
	}
	curRow, err := db.RowToMap(curRows)
	if err != nil {
		return nil, http.StatusInternalServerError, ""
	}
	if curRow == nil {
		return nil, http.StatusNotFound, "Không tìm thấy học viên"
	}
	roomID := intPtrFromDB(curRow["room_id"]) // room_id || null

	// CHỐT CHỈ SỐ ĐIỆN NGÀY TRẢ — kiểm TRƯỚC khi ghi
	if in.HasMeter {
		if roomID == nil {
			return nil, http.StatusBadRequest, "Học viên không ở phòng nào — không có công-tơ để chốt chỉ số"
		}
		errMsg, e := meter.CheckRead(ctx, h.pool(), *roomID, d, in.Meter)
		if e != nil {
			return nil, http.StatusInternalServerError, ""
		}
		if errMsg != "" {
			return nil, http.StatusBadRequest, errMsg
		}
	}
	settings, err := h.DB.GetSettings(ctx)
	if err != nil {
		return nil, http.StatusInternalServerError, ""
	}
	elig := billing.DepositRefundEligible(in.NoticeDate, d, rs, int(studentsSettingNum(settings, "deposit_notice_min_days")))

	var noticeParam interface{}
	if in.NoticeDate != "" {
		noticeParam = in.NoticeDate
	}
	daRoi := d <= timeutil.Today()
	upRows, err := h.pool().Query(ctx,
		`UPDATE students SET status='out', check_out_date=$1, checkout_notice_date=$2, checkout_reason=$3,
		   checkout_confirmed_at = CASE WHEN $5 THEN now() ELSE checkout_confirmed_at END,
		   checkout_actual_date  = CASE WHEN $5 THEN $1::date ELSE checkout_actual_date END
		 WHERE id=$4 RETURNING *`,
		d, noticeParam, rs, id, daRoi)
	if err != nil {
		return nil, http.StatusInternalServerError, ""
	}
	student, err := db.RowToMap(upRows)
	if err != nil {
		return nil, http.StatusInternalServerError, ""
	}
	if in.HasMeter {
		if _, e := meter.RecordRead(ctx, h.pool(), *roomID, d, in.Meter, "checkout", &id,
			"Chốt chỉ số lúc "+studentsJSString(student["name"])+" trả phòng", u.Username); e != nil {
			return nil, http.StatusInternalServerError, ""
		}
	}
	note := in.Note
	if note == "" {
		note = "Trả phòng"
		// Đã có lịch trả trước đó (đơn duyệt / lần chốt trước) mà ngày khác -> nhật ký phải nói rõ là ĐỔI
		// lịch, hồ sơ hiện ngày mới nhất còn vết cũ nằm ở đây.
		if cu := studentsSlice10(studentsJSString(ci["check_out_date"])); cu != "" && cu != d {
			note = "Đổi ngày trả phòng: " + cu + " -> " + d
		}
	}
	if _, err := h.pool().Exec(ctx, `INSERT INTO logs (student_id, type, date, room_id, note, source) VALUES ($1,'out',$2,$3,$4,'admin')`,
		id, d, studentsPtrArg(roomID), note); err != nil {
		return nil, http.StatusInternalServerError, ""
	}
	// BLK-1: đóng lượt ở + phòng trưởng + dọn phiếu kỳ sau + tính lại phiếu tháng trả
	dropped, err := checkout.FinalizeCheckout(ctx, h.pool(), h.DB, id, d)
	if err != nil {
		return nil, http.StatusInternalServerError, ""
	}
	h.khoaTaiKhoanHocVien(ctx, id) // BL-117: xác nhận trả phòng -> tự khoá tài khoản đăng nhập
	if dropped == nil {
		dropped = []string{}
	}
	// recalced = phiếu tháng trả sau khi tính lại (FinalizeCheckout đã recalc; đọc lại để trả field — idempotent)
	var recalced interface{}
	if r, e := invoicecalc.RecalcInvoice(ctx, h.DB, id, d[:7]); e == nil && r != nil {
		recalced = r
	}
	recalcedRoommates := []int{}
	if in.HasMeter {
		aff, e := meter.AffectedStudents(ctx, h.pool(), *roomID, d)
		if e == nil {
			for _, sid := range aff {
				if sid == id {
					continue
				}
				// Điện lùi kỳ: khối điện kỳ d nằm trên phiếu kỳ SAU của người còn ở — phải tính lại cả hai.
				if invoicecalc.RecalcQuanhKy(ctx, h.DB, sid, d[:7]) > 0 {
					recalcedRoommates = append(recalcedRoommates, sid)
				}
			}
		}
	}
	return gin.H{
		"student":                 student,
		"refund":                  gin.H{"eligible": elig.Eligible, "reason": elig.Reason},
		"recalced":                recalced,
		"recalced_roommates":      recalcedRoommates,
		"dropped_future_invoices": dropped,
		"canh_bao":                h.canhBaoPhieuDaThu(ctx, id, d[:7]),
	}, 0, ""
}

// canhBaoPhieuDaThu: phiếu kỳ `thang` ĐÃ THU nên mọi phép tính lại đều né (luật chốt tiền đã thu) —
// số ngày trên phiếu lệch ngày ở thật thì phải NÓI RA cho người xác nhận xử phần chênh, không im lặng.
func (h *Handlers) canhBaoPhieuDaThu(ctx context.Context, sid int, thang string) string {
	var days, tong float64
	var ci, co *time.Time
	err := h.pool().QueryRow(ctx,
		`SELECT i.days_stayed, i.total, COALESCE(s.check_in_date, s.planned_check_in), COALESCE(s.check_out_date, s.planned_check_out)
		   FROM invoices i JOIN students s ON s.id = i.student_id
		  WHERE i.student_id=$1 AND i.month=$2 AND i.status='paid' AND i.deleted_at IS NULL`, sid, thang).
		Scan(&days, &tong, &ci, &co)
	if err != nil || ci == nil {
		return ""
	}
	coStr := ""
	if co != nil {
		coStr = co.Format("2006-01-02")
	}
	that := billing.DaysStayedInMonth(ci.Format("2006-01-02"), coStr, thang)
	if that == int(days) {
		return ""
	}
	return fmt.Sprintf(`Phiếu %s đã thu với %.0f ngày ở (tổng %.0f đ) trong khi ngày ở thật là %d ngày — app không tự sửa phiếu đã thu. Mở khoá phiếu về "Chưa thu" rồi bấm Tính lại; phần chênh xử lý hoàn lại hoặc trừ kỳ sau.`, timeutil.ThangVN(thang), days, tong, that)
}

// UpdateCheckoutDate: PUT /:id/checkout-date (admin,staff). Sửa ngày trả của hồ sơ ĐÃ rời —
// làm lại đúng việc check-out làm nhưng cho ngày mới, tính lại cả tháng cũ lẫn tháng mới.
func (h *Handlers) UpdateCheckoutDate(c *gin.Context) {
	u := auth.CurrentUser(c)
	if !h.studentsFacilityGuard(c, u, c.Param("id")) {
		return
	}
	id, ok := paramInt(c, "id")
	if !ok {
		notFound(c, "Không tìm thấy học viên")
		return
	}
	ctx := c.Request.Context()
	data, b := studentsReadBody(c)
	if bad := studentsRejectUnknown(studentsOrderedKeys(data), []string{"date", "notice_date", "reason", "note", "meter_reading"}); bad != "" {
		badRequest(c, bad)
		return
	}
	d := studentsSlice10(studentsJSString(b["date"]))
	if !valid.IsValidYmd(d) {
		badRequest(c, "Ngày trả phòng không hợp lệ")
		return
	}
	// Ngày rời THẬT không thể ở tương lai — đặt lịch trả thì sửa ngày dự kiến ở hồ sơ.
	if d > timeutil.Today() {
		badRequest(c, "Ngày trả phòng thực tế không thể ở tương lai. Muốn đặt lịch trả thì sửa ngày dự kiến ở hồ sơ.")
		return
	}
	if nv := b["notice_date"]; nv != nil {
		ns := studentsJSString(nv)
		if ns != "" && !valid.IsValidYmd(ns) {
			badRequest(c, "Ngày báo trả phòng không hợp lệ")
			return
		}
	}
	curRows, err := h.pool().Query(ctx,
		"SELECT name, status, check_in_date, check_out_date, room_id FROM students WHERE id=$1 AND deleted_at IS NULL", id)
	if err != nil {
		serverErr(c)
		return
	}
	cur, err := db.RowToMap(curRows)
	if err != nil {
		serverErr(c)
		return
	}
	if cur == nil {
		notFound(c, "Không tìm thấy học viên")
		return
	}
	if studentsJSString(cur["status"]) != "out" {
		conflict(c, gin.H{"error": "Học viên chưa trả phòng. Dùng nút Trả phòng trước."})
		return
	}
	cuStr := studentsSlice10(studentsJSString(cur["check_out_date"]))
	badDate, err := checkout.BadCheckoutDate(ctx, h.pool(), id, d, studentsJSString(cur["check_in_date"]))
	if err != nil {
		serverErr(c)
		return
	}
	if badDate != "" {
		badRequest(c, badDate)
		return
	}
	// BadCheckoutDate chỉ soi lượt đang MỞ, mà hồ sơ đã rời thì lượt đã đóng -> nó bỏ qua.
	// Không chặn ở đây thì lùi ngày về trước lần chuyển phòng cuối sẽ XOÁ lượt đó, để hồ sơ ghi một
	// ngày còn lịch sử ở ghi một ngày khác — chênh lệch đó chảy thẳng vào phần chia tiền điện.
	last, err := roomstays.LastStayOf(ctx, h.pool(), id)
	if err != nil {
		serverErr(c)
		return
	}
	if last != nil && d < last.FromDate {
		badRequest(c, "Ngày trả phòng ("+timeutil.NgayVN(d)+") không thể trước ngày bắt đầu lượt ở cuối ("+timeutil.NgayVN(last.FromDate)+
			") — học viên đã chuyển phòng ngày đó. Chọn từ ngày chuyển trở đi, hoặc sửa lại lịch sử chuyển phòng trước.")
		return
	}
	roomID := intPtrFromDB(cur["room_id"])

	// Chốt lại chỉ số công-tơ theo ngày MỚI — kiểm trước khi ghi, giống check-out.
	hasMeter, reading, finite := studentsMeterVal(b["meter_reading"])
	if hasMeter {
		if roomID == nil {
			badRequest(c, "Học viên không ở phòng nào — không có công-tơ để chốt chỉ số")
			return
		}
		if !finite {
			badRequest(c, "Chỉ số công-tơ phải là số không âm")
			return
		}
		errMsg, e := meter.CheckRead(ctx, h.pool(), *roomID, d, reading)
		if e != nil {
			serverErr(c)
			return
		}
		if errMsg != "" {
			badRequest(c, errMsg)
			return
		}
	}
	// Ngày bàn giao an ninh (checkout_actual_date) phải chạy theo, không thì màn Bảo trì còn hiện ngày cũ.
	sets := []string{"check_out_date=$1",
		"checkout_actual_date=CASE WHEN checkout_confirmed_at IS NOT NULL THEN $1::date ELSE checkout_actual_date END"}
	args := []interface{}{d}
	if b["notice_date"] != nil {
		sets = append(sets, "checkout_notice_date=$"+itoa(len(args)+1))
		args = append(args, studentsDateOrNull(b["notice_date"]))
	}
	if studentsCheckoutReasons[studentsJSString(b["reason"])] {
		sets = append(sets, "checkout_reason=$"+itoa(len(args)+1))
		args = append(args, studentsJSString(b["reason"]))
	}
	args = append(args, id)
	upRows, err := h.pool().Query(ctx,
		"UPDATE students SET "+strings.Join(sets, ", ")+" WHERE id=$"+itoa(len(args))+" RETURNING *", args...)
	if err != nil {
		serverErr(c)
		return
	}
	student, err := db.RowToMap(upRows)
	if err != nil {
		serverErr(c)
		return
	}
	// Lượt ở đã ĐÓNG rồi nên CloseStay không chạm tới được — phải dời thẳng ngày kết thúc.
	if err := roomstays.MoveLastToDate(ctx, h.pool(), id, d); err != nil {
		serverErr(c)
		return
	}
	if err := roomleaders.CloseStudent(ctx, h.pool(), id, d); err != nil {
		serverErr(c)
		return
	}
	if hasMeter {
		if _, e := meter.RecordRead(ctx, h.pool(), *roomID, d, reading, "checkout", &id,
			"Sửa ngày trả — chốt lại chỉ số của "+studentsJSString(student["name"]), u.Username); e != nil {
			serverErr(c)
			return
		}
	}
	note := studentsStrOr(b["note"])
	if note == "" {
		note = "Sửa ngày trả phòng: " + cuStr + " -> " + d
	}
	if _, err := h.pool().Exec(ctx, `INSERT INTO logs (student_id, type, date, room_id, note, source) VALUES ($1,'out',$2,$3,$4,'admin')`,
		id, d, studentsPtrArg(roomID), note); err != nil {
		serverErr(c)
		return
	}
	// Dời ngày làm phiếu của CẢ HAI tháng sai: tháng cũ thừa/thiếu ngày, tháng mới chưa có phiếu.
	// Dọn phiếu sau tháng mới trước, rồi mới tính lại — thứ tự ngược lại là vừa tính vừa xoá.
	dropped := []string{}
	rows, err := h.pool().Query(ctx,
		"UPDATE invoices SET deleted_at=now() WHERE student_id=$1 AND month > $2 AND deleted_at IS NULL RETURNING month", id, d[:7])
	if err != nil {
		serverErr(c)
		return
	}
	for rows.Next() {
		var m string
		if e := rows.Scan(&m); e != nil {
			rows.Close()
			serverErr(c)
			return
		}
		dropped = append(dropped, m)
	}
	rows.Close()
	thang := map[string]bool{d[:7]: true}
	if cuStr != "" {
		thang[cuStr[:7]] = true
	}
	// Kéo ngày trả về SAU: những kỳ mà lần check-out trước đã dọn nay có người ở thật -> trả lại.
	// Chỉ đụng đúng khoảng (kỳ cũ, kỳ mới], không đào lại phiếu bị xoá vì lý do khác.
	restored := []string{}
	if cuStr != "" && cuStr[:7] < d[:7] {
		rRows, e := h.pool().Query(ctx,
			`UPDATE invoices SET deleted_at=NULL WHERE student_id=$1 AND month > $2 AND month <= $3
			   AND deleted_at IS NOT NULL AND status <> 'paid' RETURNING month`, id, cuStr[:7], d[:7])
		if e != nil {
			serverErr(c)
			return
		}
		for rRows.Next() {
			var m string
			if rRows.Scan(&m) == nil {
				restored = append(restored, m)
				thang[m] = true
			}
		}
		rRows.Close()
	}
	for m := range thang {
		_, _ = invoicecalc.RecalcInvoice(ctx, h.DB, id, m)
	}
	// Bạn cùng phòng gánh phần điện của người rời -> đổi ngày rời là phần của họ đổi theo.
	recalcedRoommates := []int{}
	if roomID != nil {
		nguoi := map[int]bool{}
		for m := range thang {
			if aff, e := meter.AffectedStudents(ctx, h.pool(), *roomID, m+"-01"); e == nil {
				for _, sid := range aff {
					if sid != id {
						nguoi[sid] = true
					}
				}
			}
		}
		for sid := range nguoi {
			for m := range thang {
				if invoicecalc.RecalcQuanhKy(ctx, h.DB, sid, m) > 0 {
					recalcedRoommates = append(recalcedRoommates, sid)
					break
				}
			}
		}
	}
	studentsSignCccd(student)
	c.JSON(http.StatusOK, gin.H{
		"student":                 student,
		"cu":                      cuStr,
		"moi":                     d,
		"recalced_roommates":      recalcedRoommates,
		"dropped_future_invoices": dropped,
		"restored_invoices":       restored,
		"canh_bao":                h.canhBaoPhieuDaThu(ctx, id, d[:7]),
	})
}

// StudentTransfer: POST /:id/transfer (admin,staff). students.routes.js:533-593
func (h *Handlers) StudentTransfer(c *gin.Context) {
	u := auth.CurrentUser(c)
	if !h.studentsFacilityGuard(c, u, c.Param("id")) {
		return
	}
	id, ok := paramInt(c, "id")
	if !ok {
		serverErr(c)
		return
	}
	ctx := c.Request.Context()
	data, b := studentsReadBody(c)
	if bad := studentsRejectUnknown(studentsOrderedKeys(data), []string{"room_id", "date", "note", "confirm_overload", "meter_reading"}); bad != "" {
		badRequest(c, bad)
		return
	}
	if !studentsJSTruthy(b["room_id"]) {
		badRequest(c, "Chọn phòng mới")
		return
	}
	if dv := b["date"]; dv != nil && !valid.IsValidYmd(studentsJSString(dv)) {
		badRequest(c, "Ngày chuyển phòng không hợp lệ")
		return
	}
	d := timeutil.Today()
	if studentsJSTruthy(b["date"]) {
		d = studentsJSString(b["date"])
	}
	curRows, err := h.pool().Query(ctx, "SELECT room_id, gender, rental_type, name, facility_id FROM students WHERE id=$1 AND deleted_at IS NULL", id)
	if err != nil {
		serverErr(c)
		return
	}
	cur, err := db.RowToMap(curRows)
	if err != nil {
		serverErr(c)
		return
	}
	if cur == nil {
		notFound(c, "Không tìm thấy học viên")
		return
	}
	if fe := scope.AssertFacility(u, intPtrFromDB(cur["facility_id"])); fe != nil {
		c.JSON(fe.Status, gin.H{"error": fe.Error})
		return
	}
	oldRoom := intPtrFromDB(cur["room_id"])
	newRoomID := studentsRoomIDPtr(b["room_id"])
	if studentsJSString(cur["room_id"]) == studentsJSString(b["room_id"]) {
		badRequest(c, "Học viên đang ở chính phòng này")
		return
	}
	var newRoomFac *int
	nrErr := h.pool().QueryRow(ctx, "SELECT facility_id FROM rooms WHERE id=$1 AND deleted_at IS NULL", studentsPtrArg(newRoomID)).Scan(&newRoomFac)
	if nrErr != nil {
		if errors.Is(nrErr, pgx.ErrNoRows) {
			badRequest(c, "Phòng mới không tồn tại")
			return
		}
		serverErr(c)
		return
	}
	if fe := scope.AssertFacility(u, newRoomFac); fe != nil {
		c.JSON(fe.Status, gin.H{"error": fe.Error})
		return
	}
	chkT, err := roomrules.CheckRoomAssignment(ctx, h.pool(), &id, studentsJSString(cur["gender"]), studentsJSString(cur["rental_type"]), newRoomID)
	if err != nil {
		serverErr(c)
		return
	}
	if studentsBlockOrConfirm(c, chkT, b["confirm_overload"] == true) {
		return
	}
	// CHỐT CHỈ SỐ PHÒNG CŨ ngày chuyển — kiểm trước khi ghi
	hasMeter, reading, finite := studentsMeterVal(b["meter_reading"])
	if hasMeter {
		if oldRoom == nil {
			badRequest(c, "Học viên chưa ở phòng nào — không có công-tơ phòng cũ để chốt")
			return
		}
		if !finite {
			badRequest(c, "Chỉ số công-tơ phải là số không âm")
			return
		}
		errMsg, e := meter.CheckRead(ctx, h.pool(), *oldRoom, d, reading)
		if e != nil {
			serverErr(c)
			return
		}
		if errMsg != "" {
			badRequest(c, errMsg)
			return
		}
	}
	studentsLogOverloads(ctx, h.pool(), c, u, id, studentsJSString(cur["name"]), chkT.Warnings)
	upRows, err := h.pool().Query(ctx, "UPDATE students SET room_id=$1, facility_id=$3 WHERE id=$2 RETURNING *",
		studentsPtrArg(newRoomID), id, studentsPtrArg(newRoomFac))
	if err != nil {
		serverErr(c)
		return
	}
	student, err := db.RowToMap(upRows)
	if err != nil {
		serverErr(c)
		return
	}
	if err := roomstays.Transfer(ctx, h.pool(), id, newRoomID, d); err != nil {
		serverErr(c)
		return
	}
	if err := roomleaders.CloseStudent(ctx, h.pool(), id, billing.AddDays(d, -1)); err != nil {
		serverErr(c)
		return
	}
	oldName := "—"
	if oldRoom != nil {
		var n string
		if h.pool().QueryRow(ctx, "SELECT name FROM rooms WHERE id=$1", *oldRoom).Scan(&n) == nil {
			oldName = n
		} else {
			oldName = ""
		}
	}
	var newName string
	_ = h.pool().QueryRow(ctx, "SELECT name FROM rooms WHERE id=$1", studentsPtrArg(newRoomID)).Scan(&newName)
	if hasMeter {
		if _, e := meter.RecordRead(ctx, h.pool(), *oldRoom, d, reading, "transfer", &id,
			"Chốt chỉ số phòng "+oldName+" lúc "+studentsJSString(cur["name"])+" chuyển đi", u.Username); e != nil {
			serverErr(c)
			return
		}
	}
	note := studentsStrOr(b["note"])
	if note == "" {
		note = "Chuyển phòng " + oldName + " → " + newName
	}
	if _, err := h.pool().Exec(ctx, `INSERT INTO logs (student_id, type, date, room_id, note, source) VALUES ($1,'in',$2,$3,$4,'admin')`,
		id, d, studentsPtrArg(newRoomID), note); err != nil {
		serverErr(c)
		return
	}
	recalced := []int{}
	if hasMeter {
		month := d[:7]
		aff, e := meter.AffectedStudents(ctx, h.pool(), *oldRoom, d)
		if e != nil {
			serverErr(c)
			return
		}
		// Set([...affected, +id]) — giữ thứ tự, thêm id nếu chưa có
		ids := append([]int{}, aff...)
		found := false
		for _, x := range ids {
			if x == id {
				found = true
				break
			}
		}
		if !found {
			ids = append(ids, id)
		}
		for _, sid := range ids {
			// Điện lùi kỳ: chốt chỉ số lúc chuyển phòng đổi khối điện kỳ này -> phiếu kỳ SAU mới mang nó.
			if invoicecalc.RecalcQuanhKy(ctx, h.DB, sid, month) > 0 {
				recalced = append(recalced, sid)
			}
		}
	}
	student["recalced"] = recalced
	c.JSON(http.StatusOK, student)
}

// StudentDeposit: POST /:id/deposit (admin,staff). students.routes.js:596-612
func (h *Handlers) StudentDeposit(c *gin.Context) {
	u := auth.CurrentUser(c)
	if !h.studentsFacilityGuard(c, u, c.Param("id")) {
		return
	}
	id, ok := paramInt(c, "id")
	if !ok {
		serverErr(c)
		return
	}
	ctx := c.Request.Context()
	data, b := studentsReadBody(c)
	if bad := studentsRejectUnknown(studentsOrderedKeys(data), []string{"amount", "date", "undo"}); bad != "" {
		badRequest(c, bad)
		return
	}
	// undo: gỡ ghi nhận đóng cọc, đưa hồ sơ về "chưa đóng". Ghi nhầm mà không có đường lùi thì cọc
	// vừa không đòi được (TienCoc thấy 'held' nên trả 0) vừa hiện "đang giữ" ở cổng học viên.
	if b["undo"] == true {
		rows, err := h.pool().Query(ctx,
			`UPDATE students SET deposit_amount=0, deposit_status='none', deposit_date=NULL, deposit_refund_date=NULL
			  WHERE id=$1 AND deleted_at IS NULL AND deposit_status='held' RETURNING *`, id)
		if err != nil {
			serverErr(c)
			return
		}
		row, err := db.RowToMap(rows)
		if err != nil {
			serverErr(c)
			return
		}
		if row == nil {
			badRequest(c, "Chỉ gỡ được hồ sơ đang giữ cọc. Cọc đã hoàn hoặc không hoàn thì dùng màn tất toán.")
			return
		}
		c.JSON(http.StatusOK, row)
		return
	}
	settings, err := h.DB.GetSettings(ctx)
	if err != nil {
		serverErr(c)
		return
	}
	var amount float64
	var amountFinite bool
	if av := b["amount"]; av != nil {
		amount, amountFinite = studentsNumberJS(av)
	} else {
		amount, amountFinite = studentsSettingNum(settings, "deposit_fee"), true
	}
	if !amountFinite || amount < 0 {
		badRequest(c, "Tiền cọc phải là số không âm (đang nhận: "+studentsJSString(b["amount"])+")")
		return
	}
	if dv := b["date"]; dv != nil && !valid.IsValidYmd(studentsJSString(dv)) {
		badRequest(c, "Ngày đóng cọc không hợp lệ")
		return
	}
	// Không gửi ngày = hôm nay; gửi "date": null = không rõ ngày đóng (cọc đóng ngoài app từ trước).
	var date interface{} = timeutil.Today()
	if dv, co := b["date"]; co && dv == nil {
		date = nil
	} else if studentsJSTruthy(b["date"]) {
		date = studentsJSString(b["date"])
	}
	rows, err := h.pool().Query(ctx,
		`UPDATE students SET deposit_amount=$1, deposit_status='held', deposit_date=$2, deposit_refund_date=NULL WHERE id=$3 RETURNING *`,
		amount, date, id)
	if err != nil {
		serverErr(c)
		return
	}
	row, err := db.RowToMap(rows)
	if err != nil {
		serverErr(c)
		return
	}
	if row == nil {
		notFound(c, "Không tìm thấy học viên")
		return
	}
	c.JSON(http.StatusOK, row)
}

// StudentDepositSettle: POST /:id/deposit-settle (admin,staff). Chỉ GHI KẾT QUẢ xử lý cọc của người đã trả
// phòng (tiền thật do Bravo chuyển): action='refund' -> Đã hoàn, còn lại -> Không hoàn (bắt buộc lý do ở deduction_note).
func (h *Handlers) StudentDepositSettle(c *gin.Context) {
	u := auth.CurrentUser(c)
	if !h.studentsFacilityGuard(c, u, c.Param("id")) {
		return
	}
	id, ok := paramInt(c, "id")
	if !ok {
		serverErr(c)
		return
	}
	ctx := c.Request.Context()
	data, b := studentsReadBody(c)
	if bad := studentsRejectUnknown(studentsOrderedKeys(data), []string{"action", "date", "deduction", "deductions", "bank", "account", "deduction_note", "override_reason"}); bad != "" {
		badRequest(c, bad)
		return
	}
	action := "forfeited"
	if studentsJSString(b["action"]) == "refund" {
		action = "refunded"
	}
	if dv := b["date"]; dv != nil && !valid.IsValidYmd(studentsJSString(dv)) {
		badRequest(c, "Ngày hoàn cọc không hợp lệ")
		return
	}
	date := timeutil.Today()
	if studentsJSTruthy(b["date"]) {
		date = studentsJSString(b["date"])
	}

	var deduction float64
	var deductionNote string
	if arr, isArr := b["deductions"].([]interface{}); isArr {
		var sum float64
		var parts []string
		for _, lineAny := range arr {
			line, _ := lineAny.(map[string]interface{})
			qtyVal := interface{}(nil)
			var assetVal interface{}
			if line != nil {
				qtyVal = line["quantity"]
				assetVal = line["asset_id"]
			}
			qty, qFin := studentsNumberJS(qtyVal)
			if !qFin || qty != math.Trunc(qty) || qty < 0 {
				badRequest(c, `Số lượng khấu trừ không hợp lệ: "`+studentsJSString(qtyVal)+`"`)
				return
			}
			if qty == 0 {
				continue
			}
			aRows, err := h.pool().Query(ctx, "SELECT name, fee FROM assets WHERE id=$1 AND deleted_at IS NULL", studentsPtrArg(studentsIntPtr(assetVal)))
			if err != nil {
				serverErr(c)
				return
			}
			a, err := db.RowToMap(aRows)
			if err != nil {
				serverErr(c)
				return
			}
			if a == nil {
				badRequest(c, "Một mục hư hao trỏ tới tài sản đã bị xoá — chọn lại.")
				return
			}
			fee, _ := studentsNumberJS(a["fee"])
			lineTotal := qty * fee
			sum += lineTotal
			parts = append(parts, studentsJSString(a["name"])+" x"+numDisp(qty)+" = "+studentsLocaleVN(lineTotal))
		}
		deduction = sum
		deductionNote = strings.Join(parts, "; ")
	} else {
		f, ok := studentsNumberJS(b["deduction"])
		if ok && f != 0 {
			deduction = f
		} else {
			deduction = 0
		}
		deductionNote = studentsStrOr(b["deduction_note"])
	}

	stuRows, err := h.pool().Query(ctx, "SELECT deposit_amount, deposit_status, checkout_notice_date, check_out_date, checkout_reason FROM students WHERE id=$1 AND deleted_at IS NULL", id)
	if err != nil {
		serverErr(c)
		return
	}
	stu, err := db.RowToMap(stuRows)
	if err != nil {
		serverErr(c)
		return
	}
	if stu == nil {
		notFound(c, "Không tìm thấy học viên")
		return
	}
	coc := toFloat(stu["deposit_amount"])
	ds := studentsJSString(stu["deposit_status"])
	// M-1: MÁY TRẠNG THÁI cọc
	if ds == "refunded" || ds == "forfeited" {
		xuLy := "không hoàn"
		if ds == "refunded" {
			xuLy = "đã hoàn"
		}
		conflict(c, gin.H{"error": "Cọc đã được tất toán (" + xuLy + ") — không tất toán lại. Nếu cần điều chỉnh, liên hệ quản trị viên."})
		return
	}
	if coc <= 0 || ds == "none" {
		badRequest(c, "Học viên không có khoản cọc đang giữ để tất toán.")
		return
	}
	if !studentsJSTruthy(stu["check_out_date"]) {
		badRequest(c, "Học viên chưa trả phòng — tất toán cọc sau khi trả phòng.")
		return
	}
	if deduction < 0 { // Number.isFinite(deduction) luôn đúng ở đây (đã ép về số hữu hạn)
		badRequest(c, "Khấu trừ hư hao không được âm (đang nhận: "+studentsJSString(b["deduction"])+")")
		return
	}
	if deduction > coc {
		badRequest(c, "Khấu trừ "+studentsLocaleVN(deduction)+" vượt quá số cọc đang giữ "+studentsLocaleVN(coc)+". Nếu cần đòi thêm, lập khoản thu riêng.")
		return
	}
	if action == "forfeited" && strings.TrimSpace(deductionNote) == "" {
		badRequest(c, "Ghi lý do không hoàn cọc")
		return
	}
	rows, err := h.pool().Query(ctx,
		`UPDATE students SET deposit_status=$1, deposit_refund_date=$2, deposit_bank=$3, deposit_account=$4,
         deposit_deduction=$5, deposit_deduction_note=$6 WHERE id=$7 RETURNING *`,
		action, date, studentsStrOr(b["bank"]), studentsStrOr(b["account"]), deduction, deductionNote, id)
	if err != nil {
		serverErr(c)
		return
	}
	row, err := db.RowToMap(rows)
	if err != nil {
		serverErr(c)
		return
	}
	if row == nil {
		notFound(c, "Không tìm thấy học viên")
		return
	}
	c.JSON(http.StatusOK, row)
}

// StudentAccount: POST /:id/account (admin,staff) — tạo/đặt lại tài khoản đăng nhập. students.routes.js:693-722
func (h *Handlers) StudentAccount(c *gin.Context) {
	u := auth.CurrentUser(c)
	if !h.studentsFacilityGuard(c, u, c.Param("id")) {
		return
	}
	id, ok := paramInt(c, "id")
	if !ok {
		serverErr(c)
		return
	}
	ctx := c.Request.Context()
	_, b := studentsReadBody(c)
	// Không gửi khoá password = máy tự sinh và trả về MỘT LẦN; có gửi thì giữ luật tối thiểu 6 ký tự.
	_, coMatKhau := b["password"]
	password, tuSinh := studentsStrOr(b["password"]), false
	if !coMatKhau {
		mk, e := auth.MatKhauNgauNhien()
		if e != nil {
			serverErr(c, e)
			return
		}
		password, tuSinh = mk, true
	} else if password == "" || len([]rune(password)) < valid.InitialPasswordMin {
		badRequest(c, "Mật khẩu tối thiểu "+itoa(valid.InitialPasswordMin)+" ký tự")
		return
	}
	stRows, err := h.pool().Query(ctx, "SELECT * FROM students WHERE id=$1", id)
	if err != nil {
		serverErr(c)
		return
	}
	st, err := db.RowToMap(stRows)
	if err != nil {
		serverErr(c)
		return
	}
	if st == nil {
		notFound(c, "Không tìm thấy học viên")
		return
	}
	exRows, err := h.pool().Query(ctx, "SELECT * FROM users WHERE student_id=$1", id)
	if err != nil {
		serverErr(c)
		return
	}
	existing, err := db.RowToMap(exRows)
	if err != nil {
		serverErr(c)
		return
	}
	// Tài khoản đang khoá thì đổi mật khẩu là vô nghĩa: đăng nhập vẫn bị chặn (auth.go:118).
	if existing != nil && existing["deleted_at"] != nil {
		badRequest(c, "Tài khoản đang bị khoá — mở khoá ở bảng Tài khoản học viên (Cài đặt › Người dùng) trước, rồi mới đặt lại mật khẩu.")
		return
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), 10)
	if err != nil {
		serverErr(c)
		return
	}
	if existing != nil {
		exID := intFromDB(existing["id"])
		if _, err := h.pool().Exec(ctx, "UPDATE users SET password_hash=$1, must_change_password=true WHERE id=$2", string(hash), exID); err != nil {
			serverErr(c)
			return
		}
		if err := h.Auth.RevokeTokens(ctx, exID); err != nil {
			serverErr(c)
			return
		}
		out := gin.H{"ok": true, "username": studentsJSString(existing["username"])}
		if tuSinh {
			out["password"] = password
		}
		c.JSON(http.StatusOK, out)
		return
	}
	// Cùng thứ tự lùi với đường duyệt đơn (applications.go): hồ sơ vào từ đơn đăng ký chưa có mã HV,
	// không lùi về SĐT thì đường này tắc còn đường kia chạy.
	uname := ""
	for _, v := range []interface{}{b["username"], st["code"], st["phone"]} {
		if studentsJSTruthy(v) {
			uname = strings.TrimSpace(studentsJSString(v))
			if uname != "" {
				break
			}
		}
	}
	if uname == "" {
		badRequest(c, "Hồ sơ chưa có mã học viên lẫn số điện thoại — nhập tên đăng nhập để tạo tài khoản.")
		return
	}
	var one int
	if h.pool().QueryRow(ctx, "SELECT 1 FROM users WHERE lower(username)=lower($1) AND deleted_at IS NULL", uname).Scan(&one) == nil {
		badRequest(c, `Tên đăng nhập "`+uname+`" đã tồn tại`)
		return
	}
	if _, err := h.pool().Exec(ctx,
		`INSERT INTO users (username, password_hash, role, full_name, student_id, must_change_password) VALUES ($1,$2,'student',$3,$4,true)`,
		uname, string(hash), studentsJSString(st["name"]), id); err != nil {
		serverErr(c)
		return
	}
	out := gin.H{"ok": true, "username": uname}
	if tuSinh {
		out["password"] = password
	}
	c.JSON(http.StatusOK, out)
}
