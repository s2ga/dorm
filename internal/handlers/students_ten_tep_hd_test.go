package handlers

import (
	"mime"
	"testing"
)

func TestTenTepHopDong(t *testing.T) {
	ca := []struct{ soHD, ten, duoi, mong string }{
		{"44/2026/HĐKTX-E2", "Nguyễn Văn A", "pdf", "44-2026-HĐKTX-E2 - Nguyễn Văn A.pdf"},
		{"", "Nguyễn Văn A", "jpg", "Hợp đồng - Nguyễn Văn A.jpg"},
		{"x", "Lê Thị B", "pdf", "Hợp đồng - Lê Thị B.pdf"},
		{" X ", "Lê Thị B", "pdf", "Hợp đồng - Lê Thị B.pdf"},
		{" 12/2026 ", "  Lê   Thị  B ", "png", "12-2026 - Lê Thị B.png"},
		{`a\b:c*d?e"f<g>h|i`, "C", "pdf", "a-b-c-d-e-f-g-h-i - C.pdf"},
		{"5/2026", "", "pdf", "5-2026.pdf"},
		{"", "", "pdf", "Hợp đồng.pdf"},
		{"7/2026", "Trần D.", "", "7-2026 - Trần D"},
	}
	for _, c := range ca {
		if got := tenTepHopDong(c.soHD, c.ten, c.duoi); got != c.mong {
			t.Errorf("tenTepHopDong(%q, %q, %q) = %q, mong %q", c.soHD, c.ten, c.duoi, got, c.mong)
		}
	}
}

// Tên có dấu phải đi qua header Content-Disposition nguyên vẹn để trình duyệt lưu đúng tên.
func TestTenTepHopDongQuaHeader(t *testing.T) {
	ten := tenTepHopDong("44/2026/HĐKTX-E2", "Nguyễn Thị Ánh", "pdf")
	cd := mime.FormatMediaType("inline", map[string]string{"filename": ten})
	kieu, p, err := mime.ParseMediaType(cd)
	if err != nil || kieu != "inline" || p["filename"] != ten {
		t.Fatalf("header %q đọc lại ra (%q, %q, %v), mong (inline, %q)", cd, kieu, p["filename"], err, ten)
	}
}
