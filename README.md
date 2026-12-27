# Cloudflare Workers Manager

Ứng dụng quản lý nhiều tài khoản Cloudflare chạy trên một Worker trung tâm. Hono + TypeScript ở backend; React + Tailwind CSS ở frontend; D1 + Cron Triggers + Workers Secrets. UI tiếng Việt, sáng/tối và responsive.

## 1. Cài đặt trên Windows

Cài [Git cho Windows](https://git-scm.com/download/win) và [Node.js](https://nodejs.org/) 22.13 trở lên (khuyến nghị Node.js 24 LTS). Mở PowerShell tại thư mục bạn muốn lưu dự án.

### Lần đầu cài đặt

```powershell
git clone https://github.com/minhhieuphamit/cloudflare-workers-manager.git
cd cloudflare-workers-manager
Copy-Item wrangler.example.toml wrangler.toml
npm ci
npm run check
npm test
npm run build
```

### Cập nhật bản đã clone

Mở PowerShell trong thư mục dự án và chạy các lệnh sau.

```powershell
git pull --ff-only
npm ci
```

Git giữ nguyên cấu hình riêng trong `wrangler.toml`. Nếu bản mới thay đổi `wrangler.example.toml`, hãy đối chiếu hai file và bổ sung các mục cần thiết.

Không cần VPS. Máy Windows chỉ dùng để thiết lập/deploy; sau đó Worker trung tâm hoạt động trực tuyến độc lập.

## 2. Thử trên máy local (tùy chọn)

Tạo file .dev.vars từ mẫu .dev.vars.example; không lưu file thật vào Git. Tạo hai khóa ngẫu nhiên độc lập:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

Đặt ADMIN_PASSWORD thành mật khẩu ngẫu nhiên dài ít nhất 16 ký tự, ENCRYPTION_KEY là khóa Base64 đầu tiên (32 byte), SESSION_SECRET là khóa thứ hai (ít nhất 32 ký tự). Không dùng giá trị mẫu.

```powershell
Copy-Item .dev.vars.example .dev.vars
notepad .dev.vars
npm run db:local
npm run dev
```

Mở http://localhost:8787, đăng nhập bằng mật khẩu vừa đặt. Thử hai theme từ icon mặt trăng/mặt trời.

## 3. Deploy thật lên nick Cloudflare quản lý trung tâm

Chạy lệnh và đăng nhập **chỉ một nick trung tâm**. Nếu Wrangler thông báo CLI mới, vẫn có thể dùng quy trình Wrangler ở đây.

```powershell
npx wrangler login
npx wrangler whoami
npx wrangler d1 create workers-manager
```

Copy database_id trả về vào wrangler.toml, thay UUID toàn số 0. Kiểm tra binding = "DB", database_name = "workers-manager". Nếu Wrangler đề xuất tự cập nhật config, chỉ chấp nhận khi đúng database. Có thể đổi trường name nếu trùng Worker đã có. Đừng trùng tên với Worker đang chạy cần giữ nguyên.

```powershell
npm run db:remote
npm run deploy
```

Worker chưa có Secrets sẽ từ chối login. Tiếp theo đặt 3 Secrets:

```powershell
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put ENCRYPTION_KEY
npx wrangler secret put SESSION_SECRET
```

Nhập mật khẩu và hai khóa riêng mới theo phần 2. Backup khóa mã hóa ở nơi an toàn: mất hoặc đổi khóa ENCRYPTION_KEY đồng nghĩa không giải mã được token đã lưu; cần nhập lại tất cả token. Không copy vào chat, mã nguồn, biến frontend, hoặc Git.

Wrangler in URL workers.dev sau khi deploy. Truy cập URL và đăng nhập. Có thể cài domain riêng; nên bật Cloudflare Access cho dashboard như lớp bảo vệ bổ sung (không miễn trừ login ứng dụng). Chỉ HTTPS production. Không cấp quyền truy cập dashboard cho người không tin cậy.

## 4. Kết nối tài khoản

Mỗi tài khoản tạo token tại https://dash.cloudflare.com/profile/api-tokens → Create Token → Custom Token, giới hạn đúng Account Resources của nick:

- Token đọc: Account / Workers Scripts / Read; Account Analytics / Read; Workers Observability Read (hoặc tên quyền Observability Read hiện tại) nếu cần logs.
- Để triển khai từ dashboard, chọn Workers Scripts Edit thay cho Read trên cùng token rồi bật **Cho phép deploy**. Tắt tùy chọn nếu chỉ theo dõi.
- Account ID: lấy từ Cloudflare Dashboard của nick tương ứng, 32 ký tự hex.
- Nếu token bị giới hạn IP thì cần tương thích với nơi Worker chạy; không mở rộng quyền một cách không cần thiết.

Vào Tài khoản → Thêm tài khoản → điền tên, Account ID, token, ngưỡng quota → Lưu. Token đọc được thử gọi API list trước khi lưu. Token deploy cũng kiểm tra list, nhưng điều này không chứng minh đã có quyền ghi. Chọn Đồng bộ để không phải đợi Cron. Chỉnh sửa: bỏ trống token để giữ giá trị cũ; xóa quyền deploy nếu cần; xóa tài khoản chỉ xóa dữ liệu trong Manager, không xóa Worker ngoài Cloudflare.

Import: dán JSON array trong mục Import, tối đa 10 mỗi lượt. Ví dụ:

```json
[
  {"name":"Nick CF 01","id":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","token":"TOKEN_READ_1","quota":100000},
  {"name":"Nick CF 02","id":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","token":"TOKEN_READ_2","quota":100000}
]
```

Dữ liệu ví dụ không dùng được thật. Có thể thêm deployToken tùy chọn. Import cập nhật theo ID, token bỏ trống giữ nguyên. Không lưu file import có token ở thư mục đồng bộ công khai.

## 5. Tính năng và giới hạn

- **Biểu đồ** hiển thị requests và lỗi theo 24 mốc giờ gần nhất. Mặc định xem tất cả tài khoản, có thể lọc theo tài khoản hoặc tìm tên Worker.

- **Dashboard:** số tài khoản, Workers, health check, requests/errors hôm nay theo ngày UTC, tỷ lệ quota và phạm vi có dữ liệu.
- **Analytics:** tổng hợp GraphQL workersInvocationsAdaptive theo script. Đây là số liệu quan sát, có thể sampling, trễ hoặc khác số liệu billing. Quota 100.000 là ngưỡng mặc định có thể chỉnh; không tự phát hiện gói, không phải số quota chính thức. Dấu — là chưa có dữ liệu; không coi là 0. Không dùng để lách quota hay điều khoản CF.
- **Monitor:** chỉ các Worker đã cấu hình endpoint HTTPS dạng `https://worker.subdomain.workers.dev/health`. Không suy đoán URL từ tên Worker; cron-only hoặc Workers không public vẫn có thể liệt kê nhưng không health check. Chọn Worker → Trạng thái → Lưu URL → Kiểm tra ngay. Chỉ dùng endpoint do bạn quản lý, GET không làm thay đổi dữ liệu. HTTP 2xx = hoạt động; 3xx/4xx/5xx hoặc timeout = lỗi kiểm tra (có thể endpoint cần auth, không nhất thiết Worker chết). Không hỗ trợ custom domain để tránh tùy ý fetch vào địa chỉ không đáng tin.
- **Code:** xem/tải code JavaScript một file (modules hoặc service worker); cần token đọc. Tải bản sao trước khi sửa; nhập tên Worker để xác nhận cập nhật production. API content-only giữ cấu hình/metadata; API này đang được Cloudflare đánh dấu deprecated. Không hỗ trợ project nhiều file, TS build, dependencies, assets deployment, migration Durable Objects hoặc rollback tự động. Dùng Wrangler cho các dự án phức tạp. Deploy thử trên Worker test trước. Kiểm tra revision giảm ghi đè nhưng không khóa thay đổi bên ngoài Manager.
- **Logs:** query Workers Observability REST API cho 60 phút gần nhất, tối đa 100 events; cần đã enable Workers Logs và token có quyền đọc. Không phải realtime streaming. Có thể không có log nếu chưa bật observability, hết retention hoặc sampling. Không lưu log từ xa vào D1; log có thể chứa nội dung nhạy cảm.
- **Telegram:** thiết lập ở phần 6. Cảnh báo sức khỏe sau 3 lần lỗi liên tiếp, phục hồi, quota vượt 80% và 95% theo UTC, chống lặp theo trạng thái/ngày. Nếu gửi Telegram lỗi có thể thử lại lần tiếp theo.
- **Giới hạn:** 500 Worker/tài khoản cho đồng bộ. Không thiết kế cho hàng nghìn Worker. Mỗi Cron chỉ quét lô nhỏ; có lock D1 chống chạy đồng thời. Không hứa luôn nằm trong gói Free: tùy số lượng, D1 rows, thời gian CPU, số subrequest, Analytics, log và hạn mức hiện tại. Quota Manager riêng không phải quota tổng của những nick khác.

### Theo dõi gần thời gian thực

Khi có người xem, các tab nhận cùng dữ liệu WebSocket từ một Durable Object. Mặc định mỗi 60 giây, hệ thống lấy số liệu theo giờ, cộng các mốc từ 00:00 UTC (07:00 giờ Việt Nam) và ghi vào D1. Dashboard, lệnh Telegram và cảnh báo hạn mức dùng chung số liệu. Requests mang tên `__unknown__` chỉ tính vào tổng tài khoản. Cloudflare Analytics có thể trễ.

Khi không còn tab hiển thị, WebSocket dừng cập nhật. Cron vẫn đồng bộ danh sách Worker, bỏ qua truy vấn Analytics nếu số liệu trong ngày còn mới và lấy lại khi đến hạn. Nút **Đồng bộ** của từng tài khoản vẫn cho phép cập nhật ngay. Kiểm tra URL và cảnh báo tình trạng Worker chạy theo lịch riêng.

Nếu nâng cấp bản cục bộ, hãy sao chép hai khối `[[durable_objects.bindings]]` và `[[migrations]]` từ wrangler.example.toml sang wrangler.toml. GitHub Actions tự dùng file mẫu.


## 6. Cấu hình Telegram trên dashboard

1. Tạo bot bằng [@BotFather](https://t.me/BotFather). Mở cuộc trò chuyện với bot và bấm **Start**, hoặc thêm bot vào nhóm đích. Với kênh, cấp quyền đăng tin cho bot.
2. Vào **Cài đặt → Thông báo Telegram**. Dán **Bot Token** hoặc để trống nếu đã lưu token. Gửi `/start` cho bot hoặc gửi lệnh trong nhóm, bấm **Tìm Chat ID** và chọn cuộc trò chuyện theo tên và ID. Bạn cũng có thể nhập ID thủ công (giữ dấu trừ nếu có) hoặc dùng `@ten_kenh` cho kênh công khai.
3. Chọn **Bật thông báo Telegram** rồi bấm **Lưu Telegram**. Bấm **Gửi tin nhắn thử** để kiểm tra quyền gửi và nơi nhận. Lưu thành công chỉ xác nhận cấu hình đã được ghi.
4. Khi đổi Chat ID, để trống ô token để giữ token cũ. Muốn dừng gửi, bỏ chọn **Bật thông báo Telegram** rồi lưu. Thao tác này giữ lại token.

**Tìm Chat ID** đọc tối đa 100 cập nhật chưa xác nhận qua [Telegram getUpdates](https://core.telegram.org/bots/api#getupdates). Ứng dụng chỉ trả về tên và ID, không lưu nội dung tin nhắn. Nếu bot dùng webhook hoặc ứng dụng khác đã nhận tin, hãy nhập ID thủ công.

D1 lưu Bot Token và Chat ID dưới dạng mã hóa bằng ENCRYPTION_KEY. Dashboard chỉ trả trạng thái token và Chat ID cho quản trị viên đã đăng nhập. Nếu chưa từng lưu trên giao diện, ứng dụng dùng TELEGRAM_BOT_TOKEN và TELEGRAM_CHAT_ID từ Worker Secrets nếu đã cấu hình. Sau lần lưu đầu tiên, cấu hình D1 được ưu tiên, kể cả khi tắt thông báo.

### Xem báo cáo ngay trong Telegram

Lưu Bot Token và Chat ID cá nhân rồi chọn **Bật lệnh bot**. Worker đăng ký webhook HTTPS và menu riêng cho chat này. Nếu đã có webhook của ứng dụng khác, Manager sẽ dừng để tránh ghi đè. Chỉ người gửi trong chat riêng đã lưu mới nhận được báo cáo.

| Lệnh | Nội dung |
| --- | --- |
| /status | Tổng quan, số Worker hoạt động và thời điểm đồng bộ |
| /workers | Danh sách Worker, HTTP và độ trễ. Dùng /workers 2 để xem trang sau |
| /worker 1 | Chi tiết theo số thứ tự hoặc tên, ví dụ /worker my-api |
| /errors | Lỗi kiểm tra, đồng bộ và lỗi thực thi hôm nay |
| /quota | Requests đã dùng và ngưỡng theo từng tài khoản |
| /top | 10 Worker có nhiều requests nhất trong ngày |
| /help | Danh sách lệnh và ví dụ |

Các lệnh đọc dữ liệu đã lưu trong D1. Lệnh và thông báo tự động có thể bật tắt độc lập. Chọn **Tắt lệnh bot** trước khi đổi token hoặc Chat ID. Khi webhook Manager đang bật, **Tìm Chat ID** hiển thị chat đã lưu và tối đa 10 chat đã gửi /start trong 24 giờ gần đây. Tên và ID được mã hóa trong D1, không lưu nội dung tin nhắn.

## 7. Chu kỳ giám sát

Vào **Cài đặt → Chu kỳ giám sát**, chỉnh thông số rồi bấm **Lưu chu kỳ**. Không cần deploy lại. Các giá trị áp dụng cho toàn bộ tài khoản từ lượt xử lý tiếp theo.

| Thông số | Mặc định | Giá trị cho phép |
| --- | ---: | --- |
| Cập nhật khi đang xem | 60 giây | 30, 60 hoặc 120 giây |
| Đồng bộ nền | 15 phút | 5–1.440 phút, bước 5 |
| Kiểm tra URL | 5 phút | 5–1.440 phút, bước 5 |
| Tài khoản mỗi lượt | Tự động | 1–5 |
| URL mỗi lượt | Tự động | 1–12 |

**Cài đặt nâng cao** mặc định tự xử lý tối đa 5 tài khoản và 12 URL mỗi lượt. Bỏ chọn chế độ tự động để giới hạn thủ công. Bản nâng cấp giữ giới hạn đã lưu trước đó. WebSocket luân phiên tài khoản nên mỗi tài khoản có thể phải chờ nhiều lượt. Chọn 30 giây sẽ tăng số lượt gọi Analytics và ghi D1 khi dashboard mở.

Cron chạy mỗi 5 phút và chọn các mục đã đến hạn, ưu tiên mục chờ lâu nhất. Chu kỳ đã chọn là khoảng thời gian tối thiểu giữa hai lần xử lý. Ví dụ, nếu 20 URL cùng đến hạn và mỗi lượt kiểm tra 8 URL, hệ thống cần ít nhất 3 lượt. Kiểm tra URL tạo yêu cầu GET thật đến Worker đích.

**Nâng cấp từ bản cũ** — Chạy `npm run db:remote` trước khi triển khai để áp dụng các migration còn thiếu. Bản 0003_analytics.sql thêm thời điểm cập nhật Analytics và số requests chưa xác định vào bảng accounts. Với D1 cục bộ, chạy `npm run db:local`. Cấu hình D1 được giữ qua các lần deploy dùng cùng database và khóa mã hóa.


## 8. Bảo mật và vận hành

Một admin duy nhất. Session cookie HMAC 8 tiếng, HttpOnly, SameSite Strict, Secure trên HTTPS. Login được giới hạn theo IP; các API ghi yêu cầu Origin chính xác và JSON. Token được mã hóa AES-256-GCM với nonce ngẫu nhiên và AAD theo account/loại token, không có API đọc lại token. D1 chỉ lưu ciphertext, khóa ở Secrets. Không chống được việc chính nick trung tâm hoặc admin bị chiếm quyền. Logout xóa cookie ở trình duyệt; nếu cần vô hiệu hóa các session đang tồn tại, đổi SESSION_SECRET rồi deploy lại. Cần thu hồi token từ Cloudflare nếu nghi bị lộ. Tránh đưa token deploy của các Worker quan trọng nếu chỉ cần theo dõi.

## 9. Kiểm chứng

- npm run check: TypeScript.
- npm run build: bundle frontend.
- npm test: kiểm tra mã hóa token, AAD, session HMAC, expiration và whitelist URL.
- npm run db:local: áp dụng schema D1.
- Kiểm thử tích hợp giả lập (Node 24): chạy `npx wrangler deploy --dry-run --outdir .test-bundle` rồi `node tests/integration.mjs`. Test login, Origin, lưu token mã hóa, đồng bộ, metrics, health check và kiểm tra quyền deploy trên SQLite + Cloudflare API giả lập.
- npm run dev: mở local, đăng nhập, thử API kết nối trên tài khoản test.
- npm run deploy: deploy lên Cloudflare khi đã cấu hình ID và login đúng account.

Kiểm thử tích hợp dùng SQLite và dịch vụ giả lập. Để kiểm tra Telegram thật, gửi tin thử từ trang Cài đặt sau khi lưu thông tin bot.

## Cấu trúc

```
src/index.ts       Hono API, login, quản lý tài khoản
src/security.ts    Mã hóa, xác thực session
src/cf.ts          Cloudflare API & Analytics
src/settings.ts    Lưu cấu hình giám sát và Telegram trong D1
src/live.ts        WebSocket và cập nhật trực tiếp
src/today.ts       Tổng hợp Analytics theo ngày UTC
src/monitor.ts     Cron, kiểm tra health, Telegram
src/editor.ts      Xem và cập nhật code
web/main.tsx       React dashboard
web/style.css      Tailwind + giao diện sáng/tối
migrations/        Schema D1
tests/             Unit test 
wrangler.example.toml  Workers, assets, D1, cron
```

## CI/CD với GitHub Actions

Pull request vào main chạy kiểm tra TypeScript, unit test, kiểm thử tích hợp giả lập và build. Khi push hoặc merge vào main, GitHub chạy lại các bước này rồi deploy Worker nếu tất cả đều đạt. Có thể chạy lại từ Actions → Workers Manager → Run workflow trên main. Commit chỉ ở máy cá nhân chưa kích hoạt pipeline.

Cấu hình tại Settings → Secrets and variables → Actions → Repository secrets.

- CLOUDFLARE_API_TOKEN — token deploy dành riêng cho tài khoản đích, có quyền Workers Scripts Edit.
- CLOUDFLARE_ACCOUNT_ID — ID tài khoản đích.
- D1_DATABASE_ID — UUID database D1 đã khởi tạo và áp dụng migrations.

Workflow dùng wrangler.example.toml để tạo cấu hình tạm. File wrangler.toml riêng trên máy được Git bỏ qua. Khi thay đổi cấu hình chung, cập nhật cả file mẫu. Migrations D1 vẫn chạy thủ công. Giữ ADMIN_PASSWORD, ENCRYPTION_KEY và SESSION_SECRET trong Cloudflare Workers Secrets.
