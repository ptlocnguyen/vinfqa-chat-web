# Unified Platform — Release Candidate

Ngày chuẩn bị: 2026-12-02. Phạm vi đã khóa: Chat, Lab, Models & Research và Admin cùng Gateway tương ứng. Tài liệu này là hướng dẫn phát hành; source trên feature branch chưa được merge vào `main`.

## Mốc và hợp đồng

| Thành phần | Production trước RC | RC |
| --- | --- | --- |
| Frontend | `149b943dd1429f63bf434313ec6fe0e075e7f004`, GitHub Pages run `46476433367` | SHA của `feat/unified-platform-20261201` tại thời điểm chốt |
| Gateway | `2e8caf0f5579aa5be97de5184cd07b24b807a170`, Worker version `6380427a-127d-4fa6-93b8-2616c5f93aea` | SHA của `feat/unified-platform-20261201` tại thời điểm chốt |
| Hugging Face | Space v04 và Extended/M7 hiện hành | Không đổi |
| Supabase | Persistence v3 production hiện hành | Không migration hoặc sửa RLS |

Frontend chỉ dùng các capability `/health` để cho phép model và token limit. `/backend-status` kiểm tra từng model; `/backend/wake` cần Turnstile thật và không gọi inference. `/admin/overview` và `/admin/backend/wake` đòi Supabase JWT được Gateway xác minh, cộng UUID trong allowlist `ADMIN_USER_IDS`. Trang Admin không tin quyền do frontend tự khai báo. Lab chỉ gửi một lượt khi người dùng bấm, không tự retry; archive trong tab không lưu bytes ảnh hoặc dữ liệu lên Supabase.

Gateway trả `deployment.worker_version_id` từ Cloudflare version metadata binding. `deployment.gateway_source_revision` chỉ có giá trị khi lệnh deploy truyền SHA thực tế qua `--var GATEWAY_SOURCE_REVISION:<sha>`; nếu thiếu, UI hiển thị `NOT_VERIFIED`. Không điền sẵn SHA của chính commit vào source. Các revision backend và adapter lấy từ Wrangler variables đã khóa. `ADMIN_USER_IDS` lưu dưới dạng Worker Secret, không ghi UUID tài khoản vào Git.

## Staging và giới hạn

Staging Worker: `https://vinfqa-public-gateway-staging.ptlocnguyen.workers.dev`. Staging Pages: `https://vinfqa-chat-staging.pages.dev`. Các cờ `PUBLIC_DEMO_ENABLED`, `EXTENDED_DEMO_ENABLED`, `M7_DEMO_ENABLED`, `PERSISTENCE_V3_SCHEMA_ENABLED`, `PERSISTENCE_V3_ENABLED` đều tắt trên staging; Supabase URL/key ở staging trống. Vì vậy staging kiểm chứng asset, CORS, `/health`, trạng thái khóa inference và hành vi không xác thực, nhưng **không** chứng minh Admin có quyền hoặc persistence với dữ liệu production. Không kết nối staging vào Supabase production chỉ để lấy kết quả PASS.

## Thứ tự phát hành sau phê duyệt

1. Kiểm tra CI cả hai commit RC, `git status`, production Worker version, Pages run và tên Secrets. Ghi lại mốc mới trước deploy. Chỉ deploy source từ commit RC đã duyệt.
2. Xác định UUID của tài khoản Admin trong Supabase Auth bằng Dashboard hoặc truy vấn metadata read-only trên máy operator. Cấu hình **chỉ** Secret `ADMIN_USER_IDS` của Worker production bằng UUID đó; không gửi UUID/JWT/password vào chat hoặc source. Secret này không cấp quyền nếu user chưa đăng nhập thật.
3. Deploy Gateway production với toàn bộ `wrangler.jsonc` hiện hành, thêm `--var GATEWAY_SOURCE_REVISION:<SHA-GATEWAY-RC>`. Không đổi các cờ inference, Persistence v3, quota hoặc Secrets khác. Xác nhận `/health`, các model/token caps, CORS và version ID mới.
4. Fast-forward hoặc merge không force vào frontend `main`, để GitHub Pages phát hành. Xác nhận source SHA, Pages run và Chat/Lab/Models/Admin tải đúng asset mới. Không dùng cấu hình staging trên GitHub Pages.
5. Chạy đợt nghiệm thu tập trung dưới đây. Không chạy GPU tự động.

## Nghiệm thu tập trung

Ngân sách tối đa **một lượt M7 GPU tổng cộng** cho toàn bộ đợt, kể cả lượt người vận hành bấm thủ công. Không chạy lại nếu thất bại.

| Hạng mục | Thao tác | Bằng chứng cần ghi |
| --- | --- | --- |
| Admin | Đăng nhập tài khoản được allowlist; tài khoản khác/guest phải bị chặn. Mở Admin và bấm Cập nhật. | 200 với tài khoản được phép, 401/403 với tài khoản khác; version ID, source revision, quota timestamp, registry, backend timestamps; không lộ token. |
| Turnstile và wake | Trên Chat hoặc Lab, khi backend Sleeping, xác minh Turnstile thật rồi bấm Đánh thức. Chờ Ready, xác minh token mới trước khi gửi. | Siteverify hợp lệ đúng hostname/action; không gọi `/infer` khi wake; câu hỏi và thứ tự ảnh còn nguyên; không tự gửi inference. Nếu backend đã Ready, ghi `NOT_RUN` cho wake thật. |
| Persistence v3 | Với tài khoản thật, mở lịch sử 4B cũ, ảnh private, reload, đổi tên/ghim trên hội thoại thử; đăng xuất và đăng nhập lại. Không sửa hội thoại nghiên cứu. | Số và thứ tự ảnh, owner, model, câu hỏi/answer giữ đúng; guest chỉ lưu trong tab; Research không tự đồng bộ cloud. |
| M7 | Ưu tiên mở hội thoại M7 đã lưu và reload để kiểm tra bộ ảnh. Chỉ nếu không có dữ liệu phù hợp và quota cho phép mới chạy **một** lượt M7 bằng ảnh tổng hợp, qua Turnstile thật. | Số/thứ tự ảnh, answer/provenance, `history_saved`/`image_saved`, khôi phục sau reload; ghi quota trước/sau và số GPU thực dùng. |

Các browser/unit tests dùng mock chỉ xác nhận contract và UI; không được gọi là Siteverify hay Supabase production E2E. Nếu thiếu quyền Admin thật hoặc backend không Sleeping thì hạng mục tương ứng là `NOT_VERIFIED` hoặc `NOT_RUN`, không gán PASS.

## Dừng và rollback

Nếu 32 tokens, lịch sử 4B hoặc website bị gián đoạn, dừng nghiệm thu và rollback frontend/Gateway theo đúng cặp baseline ở bảng trên. Với Worker, `wrangler rollback 6380427a-127d-4fa6-93b8-2616c5f93aea` là đích trước RC; xác nhận lại version/flags sau rollback. Với GitHub Pages, revert merge commit RC trên `main` rồi để Pages build lại baseline; không force-push. Nếu chỉ Admin lỗi, không cấp thêm quyền rộng: bỏ/tắt `ADMIN_USER_IDS` và giữ các tính năng khác nếu an toàn. Nếu M7 write lỗi, đặt `PERSISTENCE_V3_ENABLED=false` trước, giữ schema v3 và khả năng đọc 4B; không DROP bảng hay xóa Storage object. Secret thay đổi cần đối chiếu phiên bản Worker thực tế sau thao tác.

Không rollback Hugging Face Space, checkpoint, prompt, Supabase migration 0003 hoặc dữ liệu người dùng trong đợt này. Không tăng quota công khai, không tạo keep-alive, không vượt Turnstile và không đăng ký tài nguyên trả phí.
