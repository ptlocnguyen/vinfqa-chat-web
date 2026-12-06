# VietInfographicQA Multi-model Chat — GitHub Pages

## Production snapshot — 2026-12-06

- Website: `https://ptlocnguyen.github.io/vinfqa-chat-web/`; final UI source commit `18cdf77506ecf995cd14c8c66ffa5f45ae38eae2`, Pages deployment run `47565123906` (success). The README records the feature deployment; a later documentation-only deployment may follow.
- Gateway: Worker `vinfqa-public-gateway`, version `c425e784-eb46-4e33-a1c1-558c0f029b4c`, source commit `b7e8044fcb26578c8ee51b7107c90024818432c0`.
- Private Extended Space source commit `50008cce0d5e272af2e18272249bab217bbb506d`; runtime fingerprint `b08f4d0edd064d50a9bdbdb767c5f3e3325e56db50c6fa4a0cfb25e6d06a5ae3`.
- Gateway `/health` reports six online model entries: SSRC v04, Extended 4B, M7 NB136, Combined Uniform E3, Combined Balanced E3 and NB256 Uniform S1. NB256 Uniform S1 is runtime/provenance verified; its production GPU smoke acceptance is still pending a real Turnstile action. Other NB256 arms remain disabled.
- Prior component checks: Gateway `npm test` 110/110; backend `python -m unittest discover -s tests -v` 48 PASS, 1 Windows symlink test skipped. Final UI checks are listed below. No GPU inference was run for this release.
- Gateway quota was read-only checked at 2026-12-06 02:19 Asia/Saigon: 290/300 seconds available. The quota can change; check it before any inference. Free-tier quota is an upstream cap, not unlimited capacity.

The Model & Research page includes an offline DEV evidence chart based on the locked NB252 summary. It is explicitly exploratory and not a blind TEST result. Four S1 rows reuse historical predictions, whose original archive receipt is marked unverified; the source package and summary member hashes are displayed. Production synthetic smoke results are functional checks, not model-quality metrics.

## Unified Platform

Điều hướng gồm Chat / Lab / Models & Research / Admin. `research.html` là khu thử nghiệm thủ công. `models.html` đọc capability từ `/health` và kết quả offline từ evidence có nguồn; trạng thái backend phải được kiểm tra riêng. `admin.html` yêu cầu đăng nhập và quyền do Gateway kiểm tra server-side. Các trang mới không tự gửi inference. Admin là read-only; không đưa runtime log thô ra browser.

Chạy `npm test` và `npm run test:browser` để kiểm tra mock; browser tests dùng Playwright và không gọi GPU. Trang Models & Research ghi rõ nguồn và giới hạn của metric offline.

Checklist nghiệm thu thủ công production và ảnh mẫu tổng hợp nằm tại [`docs/FINAL_ACCEPTANCE_CHECKLIST.md`](docs/FINAL_ACCEPTANCE_CHECKLIST.md). Checklist không yêu cầu xóa hội thoại thật, không gửi inference tự động và giữ tối thiểu 120 giây quota ZeroGPU dự phòng.

Frontend HTML/CSS/JavaScript thuần. Chat đọc capabilities từ Gateway cho SSRC v04, Extended 4B, M7 NB136, Combined Uniform E3, Combined Balanced E3 và NB256 Uniform S1; model không được Gateway quảng bá sẽ không thể chọn. Lab gửi từng lượt do người dùng chủ động. Source không chứa checkpoint hay Hugging Face token.

## Cấu trúc

- `index.html`: giao diện, thông báo dữ liệu, Turnstile và Content Security Policy.
- `login.html`, `register.html`, `reset-password.html`: Supabase Auth email/password, khôi phục mật khẩu và validation phía trình duyệt.
- `config.js`: chỉ chứa Worker URL, Turnstile site key, Supabase URL và publishable key công khai.
- `assets/app.js`: chat theo capability; single-image dùng `/infer`, M7 dùng `/infer-multi`, Combined/NB256 dùng `/infer-combined`; provenance được kiểm theo model/cap/số ảnh và các lượt Combined/NB256 chỉ giữ trong tab.
- `assets/model-registry.mjs`: ánh xạ registry từ `/health` thành các lựa chọn UI; model bị tắt không thể được chọn.
- `assets/inference-mode.mjs`: chuẩn hóa capability 32/64/128, identity model và trình bày provenance theo mode/cap/output thực tế.
- `assets/conversation-export.mjs`: xuất JSON/Markdown cục bộ theo allowlist metadata; không kèm bytes ảnh hoặc credential.
- `assets/samples/`: bốn infographic tổng hợp dùng làm ảnh mẫu tùy chọn; nạp ảnh không tự gửi câu hỏi.
- `assets/auth.js`, `assets/supabase-auth.js`, `assets/auth.css`: giao diện tài khoản, session/refresh token và kết nối Supabase Auth.
- `assets/quota.js`: đọc quota tài khoản demo qua `/quota` mỗi 120 giây.
- `assets/styles.css`: responsive, dark/light theme và trạng thái quota.

## Mốc production lịch sử — 2026-11-25

Tại thời điểm 2026-11-25, frontend chạy commit `6472c2052a73f58557b35c42a25d9b9d0a1680fc` trên `https://ptlocnguyen.github.io/vinfqa-chat-web/`; GitHub Pages workflow run `45545761595` đã hoàn tất thành công. Gateway Worker production version khi đó là `bb8379fc-efe2-49ce-93f9-8bd4dee615ec`, được triển khai từ Gateway commit `7c2d41ca0e50b4877c4f0233fc2d357c944b1a29`. Extended/M7 Hugging Face Space revision là `5f62891ce2ee42a36c18739554e0c56a380cd5ae`. Các giá trị này là mốc phát hành lịch sử, không mô tả production hiện tại; không thay bằng HEAD mới hơn khi cần khôi phục đúng mốc.

Luồng inference: trình duyệt gửi ảnh, câu hỏi, token Turnstile và JWT tùy chọn tới Cloudflare Worker. Worker xác minh và chuyển request tới private Hugging Face Space. Khi người dùng đăng nhập, Worker lưu câu hỏi, câu trả lời và provenance vào Supabase sau inference thành công. Ảnh chỉ được lưu vào bucket private khi người dùng chủ động bật “Lưu ảnh”; mặc định ảnh không được lưu. Lịch sử chat không được gửi làm prompt; ảnh vẫn đi qua Cloudflare/Hugging Face và có thể được Space lưu tạm. Không tải dữ liệu cá nhân hoặc nhạy cảm.

Trong một tab, người dùng chọn hoặc kéo-thả bộ ảnh một lần khi bắt đầu cuộc trò chuyện; các câu tiếp theo tự dùng lại đúng bộ ảnh và thứ tự đó. Ảnh bị khóa sau câu hỏi đầu tiên. Persistence v3 đã được áp dụng trên production theo mốc release candidate trước đó: người đăng nhập có thể lưu lịch sử M7; bộ ảnh riêng tư chỉ lưu khi chọn lưu. Khách vẫn giữ lịch sử trong tab. Lịch sử S3 một ảnh giữ hành vi tương thích.

Bộ chọn độ dài mặc định 32 tokens. 32 đi tới SSRC v04; 64/128 đi tới Extended 4B; frontend không tự fallback sang model khác. M7, Combined và NB256 nhận 1–4 ảnh theo thứ tự, dùng cố định 96 tokens. M7 một ảnh và Combined/NB256 chỉ giữ trong tab; M7 từ hai ảnh có thể đồng bộ theo Persistence v3.

Tài khoản chỉ hoạt động khi `SUPABASE_URL` và `SUPABASE_PUBLISHABLE_KEY` được cấu hình ở cả frontend và Worker. Mặc định session nằm trong `sessionStorage`; tùy chọn “Ghi nhớ thiết bị này” dùng `localStorage`. Mật khẩu được gửi thẳng tới Supabase Auth qua HTTPS, không đi qua Worker hoặc Hugging Face. Supabase RLS giới hạn lịch sử và ảnh riêng tư theo `auth.uid()`.

## Chạy kiểm tra tĩnh cục bộ

Không mở file trực tiếp bằng `file://` vì ES module/CSP có thể hoạt động khác HTTP. Có thể phục vụ thư mục bằng static server bất kỳ, sau đó kiểm tra desktop/mobile. Khi chạy trên localhost, hostname Turnstile và CORS production sẽ không hợp lệ nếu chưa có cấu hình dev riêng; không hạ kiểm tra production chỉ để test local.

Kiểm tra cú pháp không gọi network hoặc inference:

```powershell
node --check .\assets\app.js
node --test .\test\*.test.mjs
node --check .\assets\quota.js
node --check .\assets\auth.js
node --check .\assets\supabase-auth.js
node --check .\assets\reset-password.js
```

## Deploy GitHub Pages

1. Review diff và xác nhận `config.js` chỉ có giá trị công khai.
2. Nếu đổi Worker URL, cập nhật cả `API_BASE_URL` và directive `connect-src` trong CSP ở `index.html`.
3. Push commit đã duyệt lên branch dùng cho Pages; không đưa Secrets vào repository.
4. Trong GitHub: **Settings → Pages → Deploy from a branch → main / (root)**.
5. Sau khi Pages hoàn tất, hard refresh và kiểm tra `/health`, Turnstile, quota, responsive và một smoke inference duy nhất nếu chấp nhận dùng ZeroGPU.

## Giới hạn khoa học và vận hành

- Mỗi câu hỏi là một inference độc lập với ảnh hiện tại.
- UI giới hạn ảnh 8 MiB, 12 megapixel và câu hỏi 1.000 ký tự; gateway kiểm lại phía server.
- Client dừng chờ sau 4 phút; gateway có các timeout upstream riêng và lease tối đa 300 giây.
- Output SSRC v04 được giới hạn 32 token; Extended hỗ trợ 32/64/128; M7 cố định 96 token. Có thể gặp output chạm giới hạn.
- Thanh ZeroGPU hiển thị quota của tài khoản demo, không phải hạn mức riêng của từng khách truy cập.

## Ghi nhận phát hành PRODUCTION_RELEASED

- Luồng 32 tokens → Space SSRC v04 bất biến, API `generate` với hợp đồng `[image, question]`.
- Luồng 64/128 → Space Extended, API `generate` với `[image, question, max_new_tokens]`.
- Luồng M7 → cùng Space Extended, API `generate_multi`, 1–4 ảnh có thứ tự, model `Qwen/Qwen2.5-VL-7B-Instruct` revision `cc594898137f460bfe9f0759e9844b3ce807cfb5` và adapter NB136. Lượt một ảnh chỉ giữ trong tab cho đến khi schema lưu trữ được mở rộng riêng.
- Artifact M7: private repo revision `a3c1de52625fb5ce6d810c8bccfecef6bb55c013`; adapter SHA-256 `78065f44555a6fbee907400c61fe6e6121ac31f70b5dc4468964634b103eb131`.
- Ba production smoke test dùng ảnh tổng hợp nguyên gốc đều PASS: Extended@64 trả `20` (3/64 tokens); M7 hai ảnh trả `30` (3/96); M7 bốn ảnh trả `41` (3/96). Thời gian giao diện lần lượt khoảng 1,633; 1,267; 1,515 giây theo định dạng thập phân `vi-VN`. Quota HF ghi nhận giảm 291→279 giây trong chiến dịch.
- Đây là kiểm tra routing/inference trên ví dụ tổng hợp, không phải đánh giá benchmark hay bằng chứng tăng chất lượng VQA. UI hiển thị model và số token; JSON provenance chi tiết vẫn thu gọn trong ảnh kiểm thử nên các trường ẩn chưa được đối chiếu độc lập. VRAM/RAM thực tế không được đo.
- Không bật dịch vụ GPU trả phí hoặc đổi billing. Đây là mức dùng ZeroGPU miễn phí trong quota được cấp; không bảo đảm quota luôn sẵn có hoặc không bị thay đổi theo chính sách Hugging Face. Quota tài khoản chia sẻ còn 279/300 giây ở lần đọc sau smoke tests (reset dự kiến `2026-11-25T17:38:49Z`). Gateway production từ 2026-11-25 đã bỏ giới hạn inference/ngày do ứng dụng đặt trên toàn hệ thống và theo IP. Durable Object vẫn cho một inference đồng thời; Turnstile, upload limits, timeout và quota ZeroGPU Hugging Face vẫn áp dụng. Không tự động retry lỗi hết quota.

## Rollback

1. Tắt M7 trước bằng cách đặt `M7_DEMO_ENABLED=false` cho Worker production; xác nhận `/health` báo M7 disabled và 32/64/128 vẫn bật. Trong `wrangler.jsonc`, M7 hiện mặc định `false`; production đã được bật bằng override triển khai.
2. Nếu cần khôi phục toàn bộ Worker về trạng thái trước khi bật M7, dùng Cloudflare version `a6f3341f-334c-481a-8173-75eefc12e8e4`; sau rollback kiểm tra Extended vẫn bật và M7 đã tắt. Bản bỏ quota lượt/ngày được phát hành ở Worker version `0edd4b71-e6ff-42a9-9ff2-df566d9f51db`; tránh rollback về bản cũ nếu cần giữ chính sách này.
3. Mốc frontend trước lần hoàn thiện UI ngày 2026-11-27 là GitHub Pages workflow run `45545761595`, commit `6472c2052a73f58557b35c42a25d9b9d0a1680fc`. Có thể revert commit UI mới trên `main` rồi chờ Pages workflow hoàn tất.
4. Không rollback hay chỉnh Space SSRC v04. Chỉ rollback Space Extended nếu lỗi thuộc backend; revision trước multi-model là `ff784e9cd72c032e42c8dbf2bd231139e65c09c2`. Worker rollback không tự hoàn tác quota, Durable Object state hoặc Secrets.

## Bổ sung model/checkpoint hoặc pipeline mới

Tạo checkpoint trong private artifact repository riêng, cố định immutable revision và SHA-256 manifest, rồi xác minh quyền đọc bằng token read-only riêng. Đăng ký model ID/API contract và provenance riêng; thêm load/public gate độc lập để có thể nạp kiểm tra kín trước khi công bố. Kiểm tra tương thích prompt/preprocessing, RAM/VRAM, thời gian khởi động, concurrency chung và quota trước khi phát hành. Bổ sung mock tests cho routing, validation, timeout, provenance và rollback; chỉ chạy số lượt GPU tối thiểu đã được duyệt. Không ghi đè checkpoint cũ; không áp dụng migration Supabase cho đến khi được phê duyệt riêng.

## Hoàn thiện giao diện và bằng chứng — 2026-11-27

- Giao diện phân biệt SSRC v04, Extended 4B và M7 7B. M7 không nhận nhãn branch S3 khi provenance không có branch/route.
- Chỉ trình bày provenance VERIFIED khi backend gửi `verification_status=VERIFIED`, cap đúng với mode và output token count không vượt cap. Metadata thiếu hoặc không hợp lệ hiển thị `NOT_VERIFIED`; cap M7 không bị mặc định về 32.
- Model ID lạ không tự chuyển sang v04. Trước lượt hỏi đầu, có thể thay ảnh single-image mà không bị tính nhầm vào giới hạn ảnh.
- Gợi ý câu hỏi theo model. Nút “Ảnh mẫu” nạp một ảnh giả lập cho S3/Extended hoặc bốn ảnh giả lập đúng thứ tự cho M7; không tự gửi yêu cầu.
- Copy answer/provenance và tải JSON/Markdown chạy phía trình duyệt. Export chứa văn bản, thứ tự/kích thước ảnh và provenance allowlist; không kèm tên file hay bytes ảnh. Một số mẫu credential phổ biến được che khỏi văn bản; hãy rà soát nội dung trước khi chia sẻ. JWT, Turnstile token và Secret không được lấy từ storage hoặc state ứng dụng. M7 chỉ lưu hội thoại trong tab.
- Kiểm tra local: 13 unit tests PASS, cú pháp JavaScript PASS, tương tác mock browser cho chọn M7, gợi ý M7, nạp 4 ảnh và nạp/thay 1 ảnh PASS. Không gọi inference hoặc GPU. Turnstile thật chưa thể kiểm chứng localhost; CORS production chặn localhost.
- Các smoke test production trước đây được ghi riêng ở trên và không chạy lại cho thay đổi giao diện. Smoke test xác nhận luồng chức năng trên mẫu tổng hợp, không chứng minh độ chính xác hoặc chất lượng mô hình.

## UX/UI progressive disclosure (2026-11)

The production chat interface is being refreshed on feature branch `feat/ux-progressive-disclosure-20261127`. It groups model and token selection, quota details, system status, account/theme actions, attachment actions, help and response exports into compact native disclosure menus while preserving the existing inference, authentication, Turnstile, history, image, provenance and export code paths. The sidebar supports desktop collapse and mobile drawer behavior; image galleries can be collapsed and reopened.

Local browser preview was checked at 1920×1080, 390×844 and 320×700. The 320 px mobile viewport had no document-level horizontal overflow. Local preview cannot verify production CORS, Turnstile Siteverify or backend requests; do not treat those expected localhost restrictions as production failures. The production deployment revision is recorded in the GitHub Pages workflow after release.

## Research Workspace (GitHub Pages production, 2026-11-28)

Trang `research.html` tách khỏi composer Chat và dùng cùng design tokens. Branch `feat/research-workspace-20261128` được fast-forward vào `main` từ mốc frontend `0722fe50fa4399471132ed1a43e849ae7be6b747`; rollback tag ở điểm này là `rollback/frontend-before-research-workspace-20261128`. Người dùng đã xác nhận Turnstile thật trên Chat production trước khi phát hành Research. Turnstile thật trên trang Research cần kiểm tra riêng, không cần gửi inference.

So sánh Extended 4B 64/128 là thay đổi token limit trong cùng backend. So sánh SSRC v04 32 với Extended 4B 64/128 thay đổi backend nên không quy khác biệt kết quả chỉ cho token limit. Loại so sánh và lượt mốc được ghi trong JSON, CSV và Markdown. Khi sửa đáp án tham chiếu sau inference, đánh giá thủ công trở về `NOT_ASSESSED`; answer và provenance đã nhận vẫn được giữ. Chat và Research dùng chung cấu hình widget, callback recovery và diễn giải mã lỗi Turnstile trong `assets/turnstile-contract.mjs`; phần hiển thị riêng vẫn nằm tại từng trang. Nút `Ẩn` của hội thoại cloud chỉ ẩn khỏi tab, không xóa bản ghi tài khoản.

- `assets/research-core.mjs`: thư viện tình huống tổng hợp, kiểm tra compatibility theo `/health`, form `/infer` hoặc `/infer-multi`, kiểm tra contract trả về và export JSON/CSV/Markdown. `assets/model-registry.mjs` thêm metadata client cho ba model; Gateway vẫn là nguồn quyết định model nào bật và token limit nào được cấp.
- `assets/research.js`: chỉ gửi đúng một request khi người dùng bấm **Gửi một lượt** sau một Turnstile token mới. Không tự chạy danh sách, không gửi song song, không retry, không đính JWT hay tham số lưu lịch sử. Kết quả Research chỉ giữ trong tab; export không chứa bytes ảnh, token Turnstile, JWT hoặc Secret.
- `assets/samples/khu-vuc-{a,b,c,d}.png`: bốn infographic tổng hợp đã có. Tám tình huống thuộc đọc biểu đồ, tính toán, truy xuất và so sánh nhiều ảnh. SHA-256 khóa từng PNG với đáp án tham chiếu; nếu file đổi, trang từ chối nạp như mẫu đã kiểm tra. Khi đổi câu hỏi/thứ tự ảnh, đáp án tham chiếu bị xóa để người dùng kiểm tra lại. Những mẫu này không thuộc DEV/TEST và không dùng làm benchmark.
- Chat thêm tìm kiếm theo tiêu đề/nội dung, đổi tên và ghim **chỉ trong tab**, cùng xóa phiên trong tab. Hội thoại đã đồng bộ tài khoản chỉ được ẩn khỏi tab; bản ghi cloud không bị xóa và sẽ hiện lại khi tải trang. Chưa có API cập nhật tên/ghim trên Supabase. Endpoint xóa cloud hiện có chưa được nối vào UI này vì Gateway xóa ảnh trước khi xóa bản ghi hội thoại, có nguy cơ trạng thái không nhất quán nếu bước sau thất bại.
- Kiểm thử local: `npm test`, `npm run test:browser`. Browser test intercept toàn bộ Gateway/Turnstile để không gọi GPU. Screenshot tại `visual-qa/2026-11-28-research-workspace/` đều là local mock.

Research Workspace giúp kiểm thử chức năng có kiểm soát; đánh giá đúng/sai là thủ công. Metadata export phía trình duyệt có thể chỉnh sửa và không thay thế provenance server hay đánh giá khoa học trên tập nghiên cứu.

## Unified Platform feature branch — 2026-12-02 (chưa deploy)

- Chat và Lab có thao tác đánh thức backend riêng khi trạng thái `Sleeping`. Mỗi thao tác cần Turnstile hợp lệ; sau đó chỉ thăm dò trạng thái `Starting` theo chu kỳ giới hạn, không gửi lại inference. Câu hỏi và ảnh đang chọn được giữ để người dùng bấm Gửi thủ công sau khi `Ready`.
- Lab có tối đa năm bản ghi phiên trong `sessionStorage`, xem lại kết quả và thống kê đánh giá thủ công, nhập tệp JSON export hợp lệ, tạo phiên mới, xuất JSON/CSV/Markdown. Bản ghi không chứa bytes ảnh và không đồng bộ tài khoản; SHA-256 giữ thứ tự ảnh. Bản nhập có thể chỉnh sửa, không dùng làm benchmark hoặc quyền chạy lại inference.
- Models & Research nêu registry, luồng suy luận và giới hạn bằng chứng, kèm liên kết tới model cards Qwen, bài báo QLoRA và ZeroGPU docs. Trạng thái capability chỉ đọc từ `/health`, không suy ra độ chính xác mô hình.
- Admin cần tài khoản Supabase trong allowlist Gateway; hiển thị quota, lifecycle, revision cấu hình, registry chỉ đọc và nhật ký chẩn đoán tối giản. Nếu chưa cấu hình allowlist thì màn hình từ chối quyền. Không hiển thị credential hay raw runtime logs.
- Kiểm thử browser dùng Gateway/Turnstile mock và không gọi GPU. Trang này chưa được merge/deploy production; xác minh Siteverify thật, tài khoản Admin thật và khôi phục dữ liệu Supabase production còn ngoài phạm vi kiểm thử local.
- Quy trình RC, nghiệm thu tập trung và rollback: `docs/UNIFIED_PLATFORM_RC.md`. Admin hiển thị liên kết đăng nhập cho guest; Worker version ID lấy từ binding Cloudflare sau deploy, còn source SHA chưa được gán nếu lệnh deploy thiếu biến tương ứng.

### UX refinement 2026-11-28

- Chat gộp ghim, đổi tên và xóa/ẩn vào menu dấu ba chấm của từng hội thoại. Hội thoại cloud chỉ ẩn khỏi tab; không gọi API xóa trên tài khoản.
- Research dùng bố cục workspace hai cột, tải ảnh trước, thư viện tám tình huống trong disclosure theo nhóm, menu **Thêm lượt** và **Xuất** trên toolbar. Trạng thái Gateway và backend được đọc riêng; quota dùng lại `assets/quota.js` với một chu kỳ polling trên trang.
- Ảnh tải lên được kiểm tra trùng nội dung và phân biệt tên trùng giống Chat. Kết quả, thứ tự ảnh, SHA-256, assessment và JSON/CSV/Markdown giữ nguyên contract. Turnstile vẫn cần người dùng xác minh và bấm gửi thủ công cho từng lượt.
- Browser QA và screenshot tại `visual-qa/2026-11-28-research-ux-refinement/` chỉ dùng mock Gateway và Turnstile, không chứng minh chất lượng mô hình hoặc Siteverify thật sau phát hành.

## Final UI/product release — 2026-12-06

- Chat lấy model khả dụng từ Gateway và hiển thị riêng SSRC v04, Extended 4B, M7 NB136, Combined Uniform E3, Combined Balanced E3, NB256 Uniform S1. Combined/NB256 gửi tới `/infer-combined`, yêu cầu provenance khớp model ID, mode, giới hạn 96 tokens và đúng số ảnh; không fallback sang model khác. Kết quả Combined/NB256 chỉ giữ trong tab.
- Lab đã bỏ selector catalog trùng lặp. Model đích hiển thị cạnh nút gửi từng lượt; mỗi lượt vẫn cần thao tác gửi riêng và Turnstile mới. Mock xác nhận route Combined gửi đúng model ID và bộ bốn ảnh.
- M7 production evidence người dùng cung cấp: request `7735acc1-c0c0-4a93-aa75-646a04516a66`, bốn ảnh, answer `95`, tham chiếu `85`, 3/96 tokens, provenance VERIFIED, backend 2.407 s, tổng 11.368 s. Technical smoke PASS; answer correctness FAIL. Không chạy lại inference.
- NB256 Uniform S1 vẫn chưa được xác nhận bằng production inference qua Turnstile thật. Xem [`docs/FINAL_ACCEPTANCE_CHECKLIST.md`](docs/FINAL_ACCEPTANCE_CHECKLIST.md) để chạy một lượt thủ công nếu người dùng chọn nghiệm thu và quota đủ. Ảnh mẫu tổng hợp A–D có sẵn tại `assets/samples/`; để trống reference khi gửi.
- Unit tests 41/41; browser mock của Chat, Lab, Models, Admin, persistence, lifecycle đều PASS. Browser coverage gồm Turnstile callbacks, Combined routing, lỗi quota, dark/light và viewport 320 px. Không chạy GPU. Mock không xác minh Siteverify thật, startup backend hay chất lượng mô hình.

## Rà soát chất lượng cuối 06/12/2026

Sáu model được Gateway công bố gồm SSRC v04, Extended 4B, M7 NB136, Combined Uniform/Balanced E3 và NB256 Uniform S1. Chỉ capability của Gateway và trạng thái runtime tại thời điểm kiểm tra quyết định model có thể chọn; HTTP 200 đơn lẻ không chứng minh inference thành công. NB256 dùng `NB256_MATCHED_DEV`, khác mode `COMBINED_7B_E3` của E3 dù dùng cùng endpoint `/infer-combined`.

Người dùng báo cáo lượt NB256 Uniform S1 trên bốn ảnh A–D: answer 95, reference 85, backend 1.560 giây, tổng 10.449 giây, 3/96 tokens, provenance hiển thị VERIFIED. Đây là **technical smoke PASS; answer correctness FAIL** theo báo cáo. Workspace không có JSON response gốc để đối chiếu độc lập, nên các số này được đánh dấu REPORTED. Không dùng lượt này làm benchmark chất lượng.

Rà soát UI/logic cuối sửa chẩn đoán inference trùng giữa câu trả lời và banner Chat. Khi một lượt hoàn thành trong lúc readiness trước đó chưa xác minh, Chat cập nhật theo bằng chứng của lượt đó rồi chủ động kiểm tra lại sau 5 giây; không giữ Ready vô thời hạn từ kết quả cũ. Focused unit 25/25 và browser mocks Chat, Lab, Models/Admin PASS; mock không tiêu thụ GPU. Các thao tác cần phiên đăng nhập Admin thật, Turnstile Siteverify và inference thật không được xác nhận bằng browser mock. Gói bàn giao V4 ngoài Git chứa snapshot source, revisions và giới hạn bằng chứng.
