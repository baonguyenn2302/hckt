Hãy xây dựng hoàn chỉnh ứng dụng web thi trắc nghiệm cho dự án hiện tại (`hckt`), tham khảo và tái sử dụng toàn bộ kiến trúc, giao diện, hệ thống thiết kế (Design System) và chức năng từ dự án `comp` tại `/Users/baonguyenn/SourceCode/Demos/quiz/comp`, nhưng điều chỉnh chính xác cho bộ dữ liệu chủ đề trong thư mục `topics/` của `hckt`.

### 1. Phân tích dữ liệu đầu vào (`topics/`)
- Đọc toàn bộ các file Markdown trong `topics/` (hiện gồm `chtm.md` và `hc.md`). Xác định tên chủ đề đầy đủ phù hợp cho từng file (ví dụ: `CHTM` và `HC` - Hậu cần kỹ thuật / Chỉ huy tham mưu, hoặc đặt tên hiển thị rõ ràng theo nội dung file).
- Lưu ý định dạng thực tế trong `topics/*.md`:
  - Tiêu đề phân mục dạng `[!b:$I. Câu hỏi dễ$]` (cần bỏ qua khi parse câu hỏi).
  - Câu hỏi dạng `1.[!b:$ Nội dung câu hỏi $]` (không có từ `Câu` phía trước; vẫn hỗ trợ thêm dạng `Câu 1:` nếu có).
  - Phương án dạng `*A. ...`, `B. ...`, `C. ...`, `D. ...` (dấu `*` hoặc thẻ `[!b:$...$]` đánh dấu đáp án đúng).
  - Có chứa HTML entities như `&quot;` cần giải mã sạch sẽ khi chuẩn hóa text (nhưng vẫn escape HTML an toàn khi render DOM).
- Viết script Python `scripts/sync_topics.py` để đồng bộ các file trong `topics/*.md` vào `js/topic_data.js` (`window.RAW_TOPIC_DATA`), giúp web chạy được cả qua HTTP server (`fetch`) lẫn mở trực tiếp qua `file://`.
- Viết script `scripts/analyze_topics.py` để thống kê số câu đọc được, câu hợp lệ, câu lỗi, câu trùng lặp và các phương án phụ thuộc vị trí.

### 2. Kiến trúc & các module JavaScript (`js/`)
Tách rõ trách nhiệm giống `comp`:
1. `js/topic_data.js`: Dữ liệu fallback sinh tự động từ `scripts/sync_topics.py`.
2. `js/parser.js` (`QuestionParser`):
   - Parse câu hỏi, phương án, đáp án đúng, lời giải (nếu có).
   - Loại bỏ thẻ `[!b:$...$]`, giải mã HTML entities cơ bản (`&quot;`, `&amp;`, `&lt;`, `&gt;`, `&#039;`), giữ nguyên nội dung công thức/code nếu có.
   - Gán ID ổn định cho từng câu hỏi (`${topicId}_q${origNumber}_${index + 1}`) và từng phương án (`${questionId}_opt${optIdx + 1}`).
   - Phát hiện và tách riêng câu hỏi lỗi (rỗng, < 2 phương án, không có hoặc có > 1 đáp án `*`) và câu hỏi trùng lặp nội dung (không tự bịa hay sửa dữ liệu).
3. `js/quiz_generator.js` (`QuizGenerator`):
   - Dùng thuật toán Fisher–Yates shuffle (không dùng `sort(() => Math.random() - 0.5)`).
   - Hỗ trợ 2 chế độ sinh đề:
     - **Đề tổng hợp (`combined`)**: Lấy cân bằng câu hỏi từ **2 chủ đề** trong `topics/` (ví dụ mỗi đề 30 câu gồm 15 câu `chtm` + 15 câu `hc`, hoặc cấu hình rõ ràng số câu/chủ đề sao cho phù hợp với tổng số câu hợp lệ thực tế của mỗi file), không trùng câu trong 1 đề, hạn chế tối đa trùng lặp giữa các đề bằng cơ chế theo dõi tần suất sử dụng (`usageMap`), sau đó trộn xen kẽ thứ tự các câu.
     - **Đề theo chủ đề (`topic`)**: Chọn 1 chủ đề (`chtm` hoặc `hc`) và số lượng câu hỏi tùy chọn (slider `10–30` câu, có kiểm tra giới hạn tối đa theo số câu hợp lệ thực tế của chủ đề đó).
   - **Trộn phương án & bảo toàn đáp án đúng**: Trộn ngẫu nhiên các phương án bằng Fisher–Yates rồi gán lại nhãn `A, B, C, D`. Đáp án đúng gắn theo `correct_option_id`. Xử lý riêng các phương án phụ thuộc vị trí/bao trùm (như `"Tất cả các đáp án"`, `"Cả A và B"`, `"Tất cả đều đúng/sai"`) bằng cách giữ ở cuối danh sách trước khi gán lại chữ cái.
   - **Reload sinh đề mới**: Lưu fingerprint của đề đầu tiên vào `sessionStorage` để khi reload trang sẽ sinh bộ đề mới khác lượt trước (khi tổ hợp câu hỏi còn cho phép, giới hạn số lần thử để tránh lặp vô hạn), đồng thời giữ ổn định đề đang làm khi người dùng chọn đáp án hoặc chuyển câu.
4. `js/scoring.js` (`ScoringEngine`):
   - Chấm điểm theo `correct_option_id`.
   - Tính điểm thang 10 (1 chữ số thập phân), phần trăm, xếp loại (`Xuất sắc` >= 9.0, `Giỏi` >= 8.0, `Khá` >= 6.5, `Trung bình` >= 5.0, `Chưa đạt` < 5.0), nhận xét và thống kê chi tiết theo từng chủ đề.
5. `js/app.js`:
   - Điều khiển toàn bộ UI, state từng đề (`answers`, `submitted`, `scores`), timer đếm ngược 30 phút (cảnh báo đỏ khi còn < 5 phút, tự nộp bài khi hết giờ).

### 3. Giao diện & trải nghiệm người dùng (`index.html`, `styles.css`)
Giữ nguyên phong cách thiết kế hiện đại, hỗ trợ Dark/Light mode (`localStorage`), font `Plus Jakarta Sans` & `JetBrains Mono`, responsive đầy đủ cho desktop, tablet và mobile (`<= 1024px`, `<= 720px`, `<= 640px`):
- **Header**: Logo/Icon (`HCKT`), tiêu đề, subtitle hiển thị danh sách chủ đề & badge tự động xáo trộn, cùng 4 nút: `🎲 Sinh Đề Mới`, `⚙️ Cấu Hình Đề`, `📋 Chất Lượng Dữ Liệu`, và nút đổi giao diện Sáng/Tối.
- **Navigation Tabs**: Các tab đề thi (`Đề 1` .. `Đề N`, mặc định 7 đề, cấu hình 1–10 đề) + 3 tab tiện ích:
  - `📊 Bảng Đáp Án Chi Tiết`: Ma trận đáp án toàn bộ các đề và nút tải file `.txt`.
  - `📚 Ngân Hàng Câu Hỏi Gốc`: Tra cứu, lọc theo chủ đề, tìm kiếm câu hỏi gốc, xem đáp án đúng và các đề mà câu hỏi đã xuất hiện.
  - `📋 Báo Cáo Dữ Liệu`: Hiển thị 4 thẻ tổng quan (Tổng đọc được, Hợp lệ & duy nhất, Trùng đã lọc, Lỗi định dạng) và bảng chi tiết lý do loại bỏ cho từng chủ đề.
- **Khu vực làm bài & Sidebar**:
  - Info bar hiển thị tên đề, thời gian, số câu, badge phân bổ chủ đề và đồng hồ đếm ngược.
  - Thẻ câu hỏi với pill số câu, pill chủ đề (màu riêng cho `chtm` và `hc`), tag nguồn câu gốc, danh sách phương án và khối hiển thị đáp án đúng + lời giải sau khi nộp bài.
  - Sidebar sticky: thanh tiến độ (%), lưới nút chuyển nhanh câu hỏi (đổi màu khi đã chọn / đúng / sai), và 3 nút: `Nộp Bài & Chấm Điểm`, `Làm Lại Đề Này`, `Tải Đề Thi (.txt)`.
- **Modals**:
  - Modal Kết Quả (`#resultModal`): Vòng tròn điểm thang 10, xếp loại, số câu đúng/sai/chưa làm, bảng kết quả theo từng chủ đề, nút làm lại / xem lại bài làm.
  - Modal Cấu Hình (`#configModal`): Chọn loại đề (Tổng hợp / Theo chủ đề), chọn chủ đề, slider số câu (10–30) kèm gợi ý số câu hợp lệ hiện có, nhập số lượng đề (1–10), hiển thị lỗi rõ ràng khi vượt quá ngân hàng câu hỏi.

### 4. Kiểm thử & Bàn giao
- Tạo `tests/test_quiz_generator.js` (chạy được bằng `node` hoặc `jsc`) kiểm tra: parse chính xác `chtm.md` và `hc.md`, lọc lỗi/trùng lặp, sinh đề tổng hợp cân bằng đủ số câu không lặp, sinh đề theo từng chủ đề, trộn phương án bảo toàn `correct_option_id`, xử lý phương án bao trùm và chấm điểm chính xác.
- Chạy `scripts/sync_topics.py` và chạy bộ test để đảm bảo tất cả test cases đều pass, sau đó tóm tắt các file đã tạo, cấu hình phân bổ câu hỏi cho 2 chủ đề và cách chạy/kiểm tra ứng dụng.