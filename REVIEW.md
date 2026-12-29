# Review độc lập: một luồng xử lý video cho cả Gốc và Cắt

**Gửi Claude Web:** Hãy đóng vai kỹ sư phụ trách hệ thống video của một mạng xã hội nhỏ. Trả lời bằng tiếng Việt, chỉ phân tích và đề xuất, chưa viết code triển khai. Tôi cần quyết định kiến trúc, không cần bạn đồng ý với phương án đã nêu. Hãy chỉ ra điều gì đúng, sai, thiếu bằng chứng và có cách nào tốt hơn. Tài liệu này đủ để review mà không cần truy cập repo.

## 1. Quyết định cần đưa ra

Cùng một video, chọn **Gốc** thì đăng nhanh, đổi sang **1:1, 16:9 hoặc 9:16** làm thay đổi khung hình thì lâu hơn rõ rệt. Tôi muốn giảm thời gian thật từ chọn file đến khi người khác xem được đúng bản đã chỉnh, không chỉ làm spinner biến mất sớm.

**Yêu cầu quan trọng nhất: mọi video, kể cả Gốc, phải qua cùng một quy trình do hệ thống chịu trách nhiệm.** Không để máy mạnh tự encode, máy yếu gửi server, hoặc cho Gốc tự bỏ qua kiểm tra rồi đăng thẳng. Trình duyệt chọn file, hiển thị preview nếu có thể, ghi nhận thao tác chỉnh sửa, truyền dữ liệu và hiển thị trạng thái. Không bắt người dùng có GPU, WebCodecs, bộ mã hóa AAC hay trình duyệt cụ thể để xuất video. Nếu máy không xem trước được HEVC/MOV, hãy đề xuất cách vẫn chỉnh sửa được.

Cần phân biệt **một quy trình** với **mã hóa lại mọi file**. Hãy so sánh hai cách ngay trong cùng quy trình phía server: luôn transcode và luôn kiểm tra nhưng chỉ transcode khi cần. Nếu có thể giữ nguyên luồng hình/tiếng bằng stream copy hoặc remux, hãy nêu điều kiện, cách kiểm chứng và trường hợp không được dùng. Không được biến tối ưu nội bộ này thành hai luồng khác nhau ở client.

## 2. Hiện trạng đã đối chiếu với mã nguồn local

- Web Next.js 15/React 19 trên Vercel. Gateway Node.js/Express trên Render cấu hình thấp, MongoDB, Socket.IO. Ảnh và poster dùng ImageKit; video/audio dùng Cloudflare R2. Hệ thống có ba kho nối tiếp cho mỗi nhà cung cấp; backend chọn kho và giữ chỗ theo hạn mức. Không mặc định ba kho đồng nghĩa ba lần hạn mức miễn phí.
- Luồng trực tiếp hiện tại: **chọn → chỉnh → Chia sẻ → kiểm tra nhanh, lưu job trong trình duyệt → chuẩn bị file và poster trên thiết bị → upload thẳng tới kho → xác minh → trình duyệt gọi API tạo bài**. Render và Vercel không chuyển tiếp file video trong luồng này. Chưa có worker FFmpeg phía server.
- `apps/web/src/utils/videoOptimize.ts:380–425`: Gốc có thể bỏ qua encode nếu MIME là MP4, cạnh dài ≤1280, cạnh ngắn ≤720, file dưới 25 MiB và không crop, trim hay mute. **Đây không phải kiểm tra codec thực.** Gốc 4K hoặc file lớn vẫn có thể phải encode. Chọn một tỉ lệ trùng khung gốc không nhất thiết phải cắt.
- `videoOptimize.ts:260–377`: khi cần xuất lại, code gọi `video.play()`, lấy frame theo nhịp phát qua `requestVideoFrameCallback` hoặc timer, vẽ crop lên Canvas, encode H.264 bằng `VideoEncoder`, ghép MP4 trong RAM. Thời gian xử lý vì vậy có xu hướng bám theo thời lượng đoạn chọn; đây là nhận định từ code, không phải số đo tốc độ production. Khi phải đổi vùng ảnh thật, chỉ thay container thường không đủ.
- `videoOptimize.ts:224–258`: đã dùng Mediabunny để sao chép gói AAC khi phù hợp. Từng gặp Chrome phát được AAC nhưng không encode được AAC; trước khi sửa, file xuất mất tiếng. Đã kiểm tra lại bằng FFmpeg với clip tổng hợp và kho giả lập. Chưa đo hiệu năng trên thiết bị thật hay máy chủ FFmpeg.
- `apps/web/src/upload/engine.ts` và `transport.ts`: hàng đợi dùng chung ngoài modal, IndexedDB theo tài khoản trong 24 giờ, Web Locks, retry và resume. R2 dùng PUT hoặc multipart từ 16 MiB, mỗi phần 8 MiB. Hiện trình duyệt còn chịu trách nhiệm hoàn tất và gọi tạo bài; **file tới kho chưa có nghĩa là có thể đóng tab an toàn**.
- `services/media/services/direct.js:7–18,70–129`: API hiện nhận video MP4/WebM, tối đa 100 MiB cho mỗi video bài viết/Story, 10 MiB cho tệp chat. Đây là giới hạn trên tệp gửi tới kho sau bước chuẩn bị, không phải chính sách nhận nguồn 4K/MOV. Hiện chỉ chat được đánh dấu riêng tư theo mục đích. Không thể tái sử dụng nguyên trạng đường upload bài công khai cho nguồn chưa cắt. Xác minh object hiện có không thay thế kiểm tra nội dung video bằng công cụ đọc stream.
- Bài viết có thể gồm tối đa 10 mục ảnh/video. Reels giới hạn **đoạn chọn** 180 giây tại editor và bước kiểm tra trước khi đăng; cho phép chọn đoạn muộn hơn từ nguồn dài. Story có quy tắc riêng 60 giây. Không đổi giới hạn hay quyền riêng tư của Messenger. Phạm vi chính là Post/Reels/carousel và Story; hãy giải thích cách dùng chung lõi với các nơi khác mà vẫn giữ chính sách từng loại.

## 3. Ràng buộc không được đánh đổi ngầm

1. Không chạy FFmpeg nặng trên Render, không đi vòng qua Vercel Function với file lớn. Giữ truyền trực tiếp và khả năng tiếp tục phần dở. Ưu tiên tận dụng hạ tầng hiện có.
2. Bản phát phải đúng vùng crop, vị trí kéo/zoom, hướng xoay, thời lượng, ảnh bìa và lựa chọn âm thanh. Mục tiêu MP4 H.264 tối đa 720p, AAC nếu có và được bật, phát nhanh trên iOS/Android/web. Không tự mất tiếng, không phát phần đã cắt bỏ, không rò nội dung gốc qua poster, URL hay metadata. Nếu có nhạc Story, phân biệt tiếng gốc với nhạc chọn thêm.
3. Xác nhận nhận bài khác với xuất bản thành công. Giữ spinner ngắn, một dấu tích, tiến độ thật trên ô mờ ở profile, báo lỗi và cho thử lại hoặc bỏ. Không dùng timer làm phần trăm. Không đăng trùng, không thông báo hai lần. Không mất cả carousel vì một video cần retry.
4. Ưu tiên **0 USD/tháng, không tự phát sinh phí**. Nếu không thể đáp ứng đồng thời tốc độ, chất lượng và ngân sách, hãy nói thẳng mức tải tối đa có thể phục vụ, cách từ chối hoặc xếp hàng khi hết hạn mức và chi phí tối thiểu nếu sau này tôi duyệt. Không mặc định tôi đồng ý thêm thẻ, chuyển gói hay mua dịch vụ.

## 4. Hướng đang cân nhắc — hãy phản biện, không coi là quyết định

```text
Thiết bị ── file nguồn ──► R2 riêng tư, có hạn lưu
    └── ý định Chia sẻ + thông số chỉnh sửa ──► API trên Render
                           ↓ khi đã có cả nguồn hợp lệ và ý định đăng
                    Job bền vững phía server
                           ↓
         Worker độc lập: kiểm tra → xử lý → kiểm tra đầu ra
                           ↓
           R2 bản phát + ImageKit poster → xuất bản một lần
                           ↓
             Cập nhật profile, dọn nguồn và bản tạm
```

Một giả thuyết là dùng Fly Machines chạy FFmpeg/ffprobe theo nhu cầu, tận dụng MongoDB làm hàng đợi. **Chưa chọn Fly.io, chưa có benchmark.** Hãy chủ động đề xuất kiến trúc khác trước khi đánh giá nhà cung cấp. So sánh ít nhất với một máy chủ chi phí cố định và một dịch vụ xử lý video được quản lý hoặc chạy theo job. Kiểm tra chúng có hỗ trợ crop theo tọa độ tùy ý, trim chính xác, mute, xuất file về R2 và giữ quyền riêng tư hay không. Không coi dịch vụ chỉ lưu/phát video là có sẵn chức năng chỉnh sửa.

Các điểm cần phản biện cụ thể:

- **Thời điểm gửi nguồn:** khi nhấn Chia sẻ hay tải trước trong lúc chỉnh? Nếu tải trước, người dùng chưa đồng ý đăng, có thể hủy hoặc chỉ muốn đăng một đoạn ngắn. Hãy tính cả quyền riêng tư, đồng thuận, dữ liệu di động, file bỏ dở và quota. Không tự coi việc chọn file là cho phép tải lên. Làm sao tránh gửi lại khi đổi crop hoặc caption?
- **Nguồn rất lớn:** clip 4K dài nhưng chỉ chọn 15 giây. Có cách giảm lượng byte gửi mà không bắt trình duyệt giải mã/encode không? Nêu điều kiện áp dụng, giới hạn keyframe, container, độ chính xác và phương án khi không khả thi. Đề xuất giới hạn nguồn tách biệt với giới hạn đầu ra; không tự tăng giới hạn hiện có.
- **Đóng tab:** nếu người dùng nhấn Chia sẻ trước khi upload xong, hoặc upload xong nhưng chưa nhấn Chia sẻ, điều gì xảy ra? Xác định mốc server có đủ nguồn và ý định đăng đã lưu để tự hoàn tất mà không cần client gọi thêm. Phân biệt tab đóng giữa lúc gửi byte với tab đóng sau khi bàn giao.
- **Hàng đợi:** nếu Render ngủ và worker cũng tắt thì ai đánh thức worker? Nếu tín hiệu bị mất, job chạy hai lần, worker chết giữa chừng, callback đến muộn sau khi hủy hoặc người dùng sửa bản nháp, hệ thống phục hồi thế nào? Đề xuất cơ chế tối giản cho khóa có hạn, retry, chống trùng, quản lý phiên bản và dọn file. Giữ quyền ghi bài ở dịch vụ social, quyền quản lý file ở media.
- **An toàn và chi phí:** giữ nguồn riêng tư, cấp quyền ngắn hạn đúng file, xác thực chủ sở hữu, giới hạn tài nguyên xử lý, kiểm tra đầu ra trước khi công khai. Tính chỗ cho cả nguồn, đầu ra, poster và lần thử lại; không đổi kho giữa phiên multipart. Nếu hết quota sau khi đã nhận nguồn thì sao?
- **Các hướng từng được đề xuất:** tối ưu WebCodecs/Worker trên máy người dùng; crop bằng CSS khi phát; cho Gốc bỏ qua server; đưa mọi video qua worker. Chấm từng hướng là giữ, sửa hay loại và giải thích. Đặc biệt, CSS không loại bỏ pixel khỏi file công khai; tăng tốc phần cứng trên client không đáp ứng yêu cầu nếu đó là điều kiện bắt buộc để đăng.

## 5. Cần chứng minh tốc độ, không chỉ dời chỗ chờ

Đo riêng từ **chọn file → xem trước**, **Chia sẻ → có thể rời màn hình**, **Chia sẻ → có thể đóng tab**, **Chia sẻ → người khác phát được** và **chọn file → phát được**. Tách thời gian truyền, đợi hàng, khởi động máy, đọc nguồn, xử lý, ghi kết quả, xác minh và xuất bản. Nếu các bước chồng lấp, chỉ tính đoạn còn nằm trên đường chờ thực tế.

Ví dụ giả định, không phải số đo: nguồn 60 MB, bản xuất 15 MB, mạng gửi 20 Mbps. Bỏ qua overhead, gửi nguồn mất 24 giây thay vì 6 giây. Nếu không tải trước thì phương án server phải bù **ít nhất 18 giây chênh lệch truyền** để hòa vốn, chưa kể chi phí khác. Với Gốc nhỏ vốn không encode, worker còn có thể làm chậm hơn. Hãy tính ngưỡng hòa vốn và cách giữ Gốc nhanh mà không bỏ qua quy trình chung. Không dùng giả định “FFmpeg xử lý 60 giây video trong 15 giây” như kết quả đo.

Chưa có thống kê lưu lượng thực. Dùng kịch bản giả định để so sánh, không gán cho ứng dụng: 10/100/1.000 video mỗi ngày, cao điểm 1/5/20 lượt đồng thời; clip 15/60/180 giây; mạng gửi 5/20/50 Mbps. Chọn vài tổ hợp đại diện, nêu giả định về kích thước, tỉ lệ crop, lượt hủy và thời gian lưu. Tính chi phí theo phút video, theo tháng, tải hàng đợi và điểm bắt đầu quá tải. Bao gồm CPU, RAM, đĩa tạm, máy nhàn rỗi, băng thông **từng chiều**, thao tác kho và dung lượng lưu tích lũy. Phân biệt MB với MiB.

## 6. Định dạng câu trả lời mong muốn

1. **Kết luận trước:** chọn một kiến trúc cho hiện tại, một phương án dự phòng và điều kiện cụ thể khiến bạn đổi lựa chọn. Nếu thiếu số liệu, đưa kết luận có điều kiện thay vì chỉ trả lời “tùy”.
2. **Bảng phản biện:** nhận định cũ → đúng/sai/có điều kiện → bằng chứng → cách sửa. Chỉ rõ phần nên giữ và phần phải bỏ trong hệ thống hiện tại.
3. **Sơ đồ và trách nhiệm:** một luồng từ chọn file tới xuất bản, trạng thái job, dữ liệu tối thiểu client/API/worker trao đổi, ai chịu trách nhiệm tiếp tục sau khi đóng tab, tiến độ và xử lý lỗi.
4. **Bảng so sánh tốc độ và chi phí:** ghi rõ số đo, phép tính giả định và dữ liệu chưa biết. Kiểm tra tài liệu chính thức hiện hành, ghi link, ngày tra cứu và vùng tính giá. Riêng Fly.io hãy xác minh free plan/trial, tự nâng gói, cảnh báo so với trần chi phí thực, CPU chia sẻ và việc đánh thức máy. Nếu không truy cập web được, ghi “chưa xác minh”, không đoán giá.
5. **Thử nghiệm trước khi đầu tư:** nêu thử nghiệm nhỏ nhất có thể bác bỏ phương án đề xuất. Đo p50/p95 với worker nóng/lạnh, Gốc và crop trên cùng file, clip dọc có metadata xoay, HEVC, âm thanh bật/tắt, mất mạng và nhiều job cùng lúc. Đề xuất ngưỡng đạt/không đạt cho tốc độ, chất lượng, đồng bộ tiếng và chi phí; không trình bày ngưỡng đề xuất như kết quả thực tế.
6. **Kế hoạch chuyển đổi:** thay đổi tối thiểu, cách xử lý job cũ, kiểm thử, rollback, và tối đa 5 câu hỏi quan trọng nhất tôi cần quyết trước khi viết code. Không đề nghị sửa spinner để che thời gian xử lý.
