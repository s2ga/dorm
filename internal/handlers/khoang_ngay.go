package handlers

import (
	"strings"

	"github.com/gin-gonic/gin"

	"ktx/internal/timeutil"
	"ktx/internal/valid"
)

// Bộ lọc thời gian dùng chung: khoảng [tu 00:00, den+1 00:00) theo giờ Việt Nam (phiên CSDL đã ghim múi giờ).
// So thẳng trên cột gốc để dùng được index — không bọc cột trong to_char / ::date.

// docKhoangNgay đọc ?tu=&den= (YYYY-MM-DD; nhận cả from/to của giao diện cũ). Thiếu một đầu thì để hở đầu đó.
func docKhoangNgay(c *gin.Context) (tu, den, loi string) {
	lay := func(moi, cu string) string {
		if v := strings.TrimSpace(c.Query(moi)); v != "" {
			return v
		}
		return strings.TrimSpace(c.Query(cu))
	}
	tu, den = lay("tu", "from"), lay("den", "to")
	if (tu != "" && !valid.IsValidYmd(tu)) || (den != "" && !valid.IsValidYmd(den)) {
		return "", "", "Khoảng ngày không hợp lệ — chọn lại ngày."
	}
	if tu != "" && den != "" && tu > den {
		return "", "", loiKhoangNguoc(tu, den)
	}
	return tu, den, ""
}

func loiKhoangNguoc(tu, den string) string {
	return "Ngày bắt đầu (" + timeutil.NgayVN(tu) + ") sau ngày kết thúc (" + timeutil.NgayVN(den) + ") — chọn lại khoảng ngày."
}

// themKhoangNgay thêm "cot >= tu" và "cot < den + 1 ngày" vào cond (đầu nào rỗng thì bỏ).
func themKhoangNgay(cot, tu, den string, cond *[]string, params *[]interface{}) {
	if tu != "" {
		*params = append(*params, tu)
		*cond = append(*cond, cot+" >= $"+itoa(len(*params))+"::date")
	}
	if den != "" {
		*params = append(*params, den)
		*cond = append(*cond, cot+" < $"+itoa(len(*params))+"::date + 1")
	}
}

// dieuKienThang: biểu thức nằm trong tháng ym ("YYYY-MM") — [ngày 1, ngày 1 tháng sau).
func dieuKienThang(bieuThuc, ym string, params *[]interface{}) string {
	*params = append(*params, ym+"-01")
	p := "$" + itoa(len(*params)) + "::date"
	return bieuThuc + " >= " + p + " AND " + bieuThuc + " < " + p + " + interval '1 month'"
}
