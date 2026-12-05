# VietInfographicQA — nghiệm thu cuối

Website production: <https://ptlocnguyen.github.io/vinfqa-chat-web/>

Research Lab: <https://ptlocnguyen.github.io/vinfqa-chat-web/research.html>

## Phiên bản đang ghi nhận

- Final UI source: `18cdf77506ecf995cd14c8c66ffa5f45ae38eae2`, Pages run `47565123906` (success). This checklist records the feature deployment; documentation-only updates can produce a later Pages run.
- Gateway: Worker version `c425e784-eb46-4e33-a1c1-558c0f029b4c`, source `b7e8044fcb26578c8ee51b7107c90024818432c0`.
- Backend Space: Hub revision `50008cce0d5e272af2e18272249bab217bbb506d`, fingerprint `b08f4d0edd064d50a9bdbdb767c5f3e3325e56db50c6fa4a0cfb25e6d06a5ae3`.

## Sáu model được Gateway quảng bá

1. SSRC v04 4B — một ảnh, 32 tokens.
2. Extended 4B — một ảnh, 64 hoặc 128 tokens.
3. M7 NB136 — 2–4 ảnh theo thứ tự, 96 tokens.
4. Combined Uniform E3 — 1–4 ảnh, 96 tokens.
5. Combined Balanced E3 — 1–4 ảnh, 96 tokens.
6. NB256 Uniform S1 — 1–4 ảnh, 96 tokens. Runtime và provenance đã xác minh; production GPU smoke acceptance còn chờ thao tác Turnstile thật.

Các arm NB256 khác và Frozen không được gửi inference. Q2, M7-text, replay, seed khác, 4B E2, 9B và Ministral vẫn là catalog-only.

## Kiểm tra trình duyệt không dùng GPU

- Mở Chat, Lab, Models & Research và Admin; kiểm tra menu, capability, trạng thái backend, lỗi/đang chờ, theme tối/sáng và màn hình hẹp.
- Chat: thử tạo hội thoại, đổi tên, ghim, tải lại trang và khôi phục hội thoại; không xóa hội thoại thật.
- Lab: chọn một bộ ảnh mẫu, thêm/xóa/đổi thứ tự ảnh, đổi model/lượt, export JSON/CSV/Markdown. Xác nhận Lab không tự đồng bộ vào tài khoản.
- Models & Research: xác nhận capability đến từ Gateway; chart NB256 ghi rõ DEV exploratory, nguồn prediction mới/lịch sử và hash evidence.
- Admin: đăng nhập bằng phiên thật; xác nhận overview, quota, deployment revision và backend state. Không thay đổi configuration từ màn hình read-only.
- Turnstile: xác minh bằng thao tác người dùng trên hostname production; không tái sử dụng token. Đóng/mở widget không được làm mất trạng thái xác minh hợp lệ.

## Ảnh mẫu tổng hợp

Chọn trong “Thư viện mẫu” của Lab để giữ đúng bytes và thứ tự; không cần tải file từ máy:

- `assets/samples/khu-vuc-a.png` — Khu vực A.
- `assets/samples/khu-vuc-b.png` — Khu vực B.
- `assets/samples/khu-vuc-c.png` — Khu vực C.
- `assets/samples/khu-vuc-d.png` — Khu vực D.

Kịch bản nhiều ảnh: chọn mẫu “Tổng bốn khu vực”, hỏi “Tổng lượt khách tháng 2 của cả bốn khu vực là bao nhiêu nghìn lượt?”. Để trống đáp án tham chiếu trước khi gửi; nếu cần đối chiếu thủ công, thư viện mẫu đã khóa tham chiếu `85` nhưng đáp án này không được gửi lên model. Kịch bản kiểm tra chức năng; một câu trả lời đúng không phải bằng chứng benchmark.

## Quy tắc lượt inference thật

- Đọc quota mới ngay trước khi gửi. Chỉ gửi khi còn ít nhất 240 giây nếu muốn giữ 120 giây dự phòng và giới hạn mỗi request 120 giây.
- Tối đa một lượt cho model đang cần nghiệm thu. Mỗi lượt dùng Turnstile mới; không tự retry kể cả khi timeout.
- Ghi answer nguyên văn, request ID, model identity, fingerprint/revision, token count, elapsed time, quota trước/sau và possible truncation từ provenance. Không gửi token, JWT, cookie hoặc Secret trong báo cáo.
- Nếu quota dưới 240 giây, giữ phần UI/API checks và dời inference đến reset tự nhiên. Không thay đổi hardware, billing hoặc giới hạn.
- Nếu lỗi, ghi mã lỗi/HTTP status/request ID và dừng; không gửi lại cùng lượt.

## Phân biệt kết quả

- Unit/mock/browser tests xác nhận code contract và giao diện; chúng không chạy GPU.
- Backend `runtime_diagnostic` là CPU-only, xác nhận startup identity/fingerprint; nó không chứng minh answer.
- Production smoke chỉ xác nhận một đường request/model/input hoạt động và provenance khớp; không chứng minh độ chính xác tổng quát.
- Bảng GitHub ANLS trên Models & Research là đánh giá offline DEV exploratory, không phải TEST mù. Bốn arm S1 trong NB252 dùng predictions lịch sử được chấm lại; source receipt ghi `original_archive_verified=false`.

## Bằng chứng chức năng cập nhật 2026-12-06

- M7 NB136 production: technical inference PASS, answer correctness FAIL. Bốn ảnh; answer `95`, reference `85`, 3/96 tokens, provenance VERIFIED, backend latency 2.407 s, tổng 11.368 s, request ID `7735acc1-c0c0-4a93-aa75-646a04516a66`. Không chạy lại lượt này.
- NB256 Uniform S1: runtime/provenance đã xác minh; production inference acceptance qua Turnstile thật vẫn NOT_VERIFIED. Không đánh đồng capability trong `/health` với inference smoke.
- Manual model routing: chỉ gửi nếu model được Gateway bật. Single-image dùng A; multi-image dùng A–D theo đúng thứ tự. Dùng câu hỏi tổng tháng 2; giữ reference trống trước request. Mẫu đã khóa đáp án `85` chỉ dùng đánh giá sau inference, không đưa vào prompt.
- Final UI browser mock bao gồm Chat, Lab, Models, Admin, persistence, lifecycle, route Combined, Turnstile callbacks, quota errors, dark/light và mobile 320 px. Đây là kiểm thử giao diện/hợp đồng; không dùng GPU và không thay Siteverify hoặc đánh giá VQA.
