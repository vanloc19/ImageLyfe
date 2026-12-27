export interface AboutSplitBlock {
  heading: string;
  body: string;
  linkLabel?: string;
  linkHref?: string;
  mediaKind?: "portrait" | "square" | "landscape";
  showActionsRow?: boolean;
  showHeartBadge?: boolean;
}

export interface AboutPillarCard {
  tag: string;
  title: string;
  description: string;
}

export interface AboutRelatedLink {
  tag: string;
  title: string;
  description: string;
  href: string;
}

export interface AboutSubpageConfig {
  slug: string; // e.g. "features" or "features/reels"
  seoTitle: string;
  seoDescription: string;
  breadcrumb: Array<{ name: string; path: string }>;
  eyebrow: string;
  heroLeft: string;
  heroRight: string;
  heroImageOffset: number;
  statementTitle: string;
  statementBody: string;
  splitBlocks: AboutSplitBlock[];
  pillarCards?: AboutPillarCard[];
  blackBandText: string;
  blackBandSub: string;
  related: AboutRelatedLink[];
}

export const ABOUT_SUBPAGES: AboutSubpageConfig[] = [
  {
    slug: "about-us",
    seoTitle: "Câu chuyện của chúng tôi",
    seoDescription:
      "Tìm hiểu câu chuyện và định hướng xây dựng ImageLyfe — mạng xã hội Việt Nam tối giản, nhanh và miễn phí trên nền web & PWA.",
    breadcrumb: [
      { name: "ImageLyfe", path: "/" },
      { name: "Giới thiệu", path: "/about" },
      { name: "Câu chuyện của chúng tôi", path: "/about/about-us" },
    ],
    eyebrow: "CÂU CHUYỆN",
    heroLeft: "Nơi khoảnh khắc đời thường",
    heroRight: "kết nối bạn bè",
    heroImageOffset: 0,
    statementTitle: "Một không gian chia sẻ tối giản trên trình duyệt web",
    statementBody:
      "ImageLyfe được xây dựng với mong muốn mang lại trải nghiệm chia sẻ ảnh, video ngắn Reels, Story và nhắn tin mượt mà ngay trên trình duyệt — không bắt buộc cài đặt nặng máy, hỗ trợ cả Sáng và Tối tự động.",
    splitBlocks: [
      {
        heading: "Tập trung vào điều quan trọng",
        body: "Giao diện tinh gọn để ảnh đẹp, video ngắn và cuộc trò chuyện của bạn luôn là trung tâm thay vì bị phân tâm bởi chi tiết thừa.",
        linkLabel: "Khám phá tính năng →",
        linkHref: "/about/features",
        mediaKind: "portrait",
        showActionsRow: true,
      },
      {
        heading: "Minh bạch & tôn trọng quyền riêng tư",
        body: "Người dùng luôn nắm quyền kiểm soát tài khoản riêng tư, bài viết đã đăng và thông tin cá nhân trên nền tảng.",
        linkLabel: "Xem trang An toàn →",
        linkHref: "/about/safety",
        mediaKind: "square",
        showHeartBadge: true,
      },
    ],
    blackBandText: "Chia sẻ thật.\nKết nối gần.\nDễ dàng trên web.",
    blackBandSub: "ImageLyfe (imagelyfe.vercel.app) — Mạng xã hội trực tuyến Việt Nam miễn phí.",
    related: [
      { tag: "TÍNH NĂNG", title: "Tính năng ImageLyfe", description: "Tổng quan Reels, Story, nhắn tin và khám phá.", href: "/about/features" },
      { tag: "AN TOÀN", title: "An toàn & Bảo mật", description: "Các công cụ bảo vệ tài khoản và quyền riêng tư.", href: "/about/safety" },
      { tag: "CỘNG ĐỒNG", title: "Cộng đồng", description: "Xây dựng môi trường tích cực và tôn trọng nhau.", href: "/about/community" },
    ],
  },
  {
    slug: "features",
    seoTitle: "Tính năng — Ảnh, Reels, Story & Nhắn tin",
    seoDescription:
      "Khám phá toàn bộ tính năng trên ImageLyfe: video ngắn Reels 9:16, Story 24h & Highlights, nhắn tin & gọi video trực tuyến, Tìm kiếm & Khám phá.",
    breadcrumb: [
      { name: "ImageLyfe", path: "/" },
      { name: "Giới thiệu", path: "/about" },
      { name: "Tính năng", path: "/about/features" },
    ],
    eyebrow: "TÍNH NĂNG",
    heroLeft: "Chia sẻ điều bạn thích",
    heroRight: "với đúng những người hiểu bạn",
    heroImageOffset: 1,
    statementTitle: "Mọi cách thể hiện bản thân trên cùng một nền tảng",
    statementBody:
      "Từ bài đăng ảnh và album nhiều khung hình đến video ngắn Reels, Story thường ngày và trò chuyện trực tiếp cùng bạn bè.",
    splitBlocks: [
      {
        heading: "Sáng tạo cùng Reels",
        body: "Đăng tải và khám phá các thước phim ngắn 9:16 giàu cảm xúc, tương tác thả tim và bình luận tức thì trên cả điện thoại lẫn máy tính.",
        linkLabel: "Tìm hiểu thêm về Reels →",
        linkHref: "/about/features/reels",
        mediaKind: "portrait",
        showActionsRow: true,
      },
      {
        heading: "Chia sẻ Story hằng ngày",
        body: "Cập nhật nhanh khoảnh khắc với nhạc nền yêu thích, ghim lên trang cá nhân bằng Highlights để bạn bè xem lại bất kỳ lúc nào.",
        linkLabel: "Tìm hiểu thêm về Story →",
        linkHref: "/about/features/stories",
        mediaKind: "square",
        showHeartBadge: true,
      },
      {
        heading: "Trò chuyện trực tiếp qua tin nhắn",
        body: "Nhắn tin thời gian thực, tạo nhóm chat, gửi ảnh/video và gọi thoại hoặc gọi video trực tiếp trên trình duyệt.",
        linkLabel: "Tìm hiểu thêm về Tin nhắn →",
        linkHref: "/about/features/direct",
        mediaKind: "landscape",
      },
    ],
    blackBandText: "Ảnh đẹp.\nReels ngắn.\nStory mỗi ngày.",
    blackBandSub: "Trải nghiệm trọn vẹn ngay trên trình duyệt Chrome, Safari, Edge hoặc cài đặt PWA.",
    related: [
      { tag: "REELS", title: "Video ngắn Reels", description: "Thước phim dọc 9:16 mượt mà trên mọi màn hình.", href: "/about/features/reels" },
      { tag: "STORY", title: "Story 24h & Highlights", description: "Kể câu chuyện mỗi ngày kèm nhạc nền.", href: "/about/features/stories" },
      { tag: "KHÁM PHÁ", title: "Tìm kiếm & Khám phá", description: "Khám phá bài viết và nhà sáng tạo công khai.", href: "/about/features/search-and-explore" },
    ],
  },
  {
    slug: "features/reels",
    seoTitle: "Reels — Video ngắn 9:16",
    seoDescription:
      "Khám phá tính năng video ngắn Reels trên ImageLyfe: xem mượt mà, âm thanh sống động, tương tác thả tim và bình luận tức thì.",
    breadcrumb: [
      { name: "ImageLyfe", path: "/" },
      { name: "Giới thiệu", path: "/about" },
      { name: "Tính năng", path: "/about/features" },
      { name: "Reels", path: "/about/features/reels" },
    ],
    eyebrow: "REELS",
    heroLeft: "Bắt trọn nhịp sống",
    heroRight: "qua từng thước phim ngắn",
    heroImageOffset: 2,
    statementTitle: "Khám phá và chia sẻ video ngắn 9:16",
    statementBody:
      "Luồng Reels trên ImageLyfe được tối ưu cho cả di động lẫn máy tính, hỗ trợ tải video nhanh, giữ khung hình sắc nét và tương tác liền mạch.",
    splitBlocks: [
      {
        heading: "Tối ưu trải nghiệm xem dọc",
        body: "Video được căn khung hợp lý, chuyển clip mượt mà, hỗ trợ tạm dừng, tắt/bật âm thanh trực tiếp và bình luận nhanh mà không gián đoạn.",
        linkLabel: "Xem Reels ngay →",
        linkHref: "/reels",
        mediaKind: "portrait",
        showActionsRow: true,
      },
    ],
    pillarCards: [
      { tag: "KHUNG 9:16", title: "Hiển thị sắc nét", description: "Tối ưu tỷ lệ dọc cho điện thoại và bố cục gọn gàng trên máy tính." },
      { tag: "TƯƠNG TÁC", title: "Thả tim & bình luận", description: "Trao đổi trực tiếp dưới từng video với cập nhật tức thì." },
      { tag: "CÔNG KHAI", title: "Dễ dàng chia sẻ", description: "Mỗi video có đường dẫn riêng để bạn bè xem nhanh ngay cả khi chưa đăng nhập." },
    ],
    blackBandText: "Sáng tạo tự do.\nXem mượt mỗi giây.",
    blackBandSub: "Mở luồng Reels công khai tại imagelyfe.vercel.app/reels.",
    related: [
      { tag: "STORY", title: "Story 24h & Highlights", description: "Chia sẻ khoảnh khắc ngắn kèm nhạc nền.", href: "/about/features/stories" },
      { tag: "TIN NHẮN", title: "Nhắn tin & Gọi video", description: "Gửi nhanh Reels cho bạn bè trong hộp thư.", href: "/about/features/direct" },
      { tag: "KHÁM PHÁ", title: "Tìm kiếm & Khám phá", description: "Tìm nội dung mới theo sở thích.", href: "/about/features/search-and-explore" },
    ],
  },
  {
    slug: "features/stories",
    seoTitle: "Story 24h & Highlights",
    seoDescription:
      "Chia sẻ Story hằng ngày kèm nhạc nền, hiệu ứng chuyển mượt và lưu giữ kỷ niệm với Highlights trên trang cá nhân ImageLyfe.",
    breadcrumb: [
      { name: "ImageLyfe", path: "/" },
      { name: "Giới thiệu", path: "/about" },
      { name: "Tính năng", path: "/about/features" },
      { name: "Stories", path: "/about/features/stories" },
    ],
    eyebrow: "STORIES",
    heroLeft: "Ghi lại từng khoảnh khắc",
    heroRight: "chỉ trong một chạm",
    heroImageOffset: 3,
    statementTitle: "Chia sẻ nhẹ nhàng, kết nối tự nhiên",
    statementBody:
      "Story cho phép bạn đăng ảnh hoặc video nhanh, thêm chú thích và nhạc nền, trả lời trực tiếp bằng tin nhắn và lưu giữ những dịp đặc biệt trên Highlights.",
    splitBlocks: [
      {
        heading: "Trải nghiệm chuyển Story mượt mà",
        body: "Hiệu ứng chuyển khối 3D trực quan trên điện thoại, hỗ trợ giữ để tạm dừng, bấm để chuyển nhanh và xem danh sách lượt xem dành riêng cho chính chủ.",
        linkLabel: "Khám phá trang chủ →",
        linkHref: "/",
        mediaKind: "square",
        showHeartBadge: true,
      },
    ],
    pillarCards: [
      { tag: "ÂM NHẠC", title: "Gắn nhạc nền", description: "Chọn giai điệu yêu thích để câu chuyện thêm cảm xúc." },
      { tag: "HIGHLIGHTS", title: "Ghim tin nổi bật", description: "Sắp xếp lại những kỷ niệm đáng nhớ trên trang cá nhân." },
      { tag: "TƯƠNG TÁC", title: "Trả lời nhanh", description: "Gửi phản hồi hoặc thả tim trực tiếp từ thanh tương tác dưới Story." },
    ],
    blackBandText: "Mỗi ngày một câu chuyện.\nLưu giữ theo cách của bạn.",
    blackBandSub: "Trải nghiệm Story trên cả điện thoại và máy tính tại ImageLyfe.",
    related: [
      { tag: "REELS", title: "Video ngắn Reels", description: "Đăng và xem thước phim dọc 9:16.", href: "/about/features/reels" },
      { tag: "TIN NHẮN", title: "Nhắn tin & Gọi video", description: "Phản hồi Story nối tiếp thành cuộc trò chuyện.", href: "/about/features/direct" },
      { tag: "AN TOÀN", title: "Quyền riêng tư", description: "Tự chủ quyền hiển thị nội dung của bạn.", href: "/about/safety/privacy" },
    ],
  },
  {
    slug: "features/direct",
    seoTitle: "Nhắn tin & Gọi video trực tuyến",
    seoDescription:
      "Trò chuyện thời gian thực, chat nhóm, gửi ảnh/video/ghi âm và gọi video trực tiếp cùng bạn bè trên ImageLyfe.",
    breadcrumb: [
      { name: "ImageLyfe", path: "/" },
      { name: "Giới thiệu", path: "/about" },
      { name: "Tính năng", path: "/about/features" },
      { name: "Tin nhắn", path: "/about/features/direct" },
    ],
    eyebrow: "MESSENGER",
    heroLeft: "Bắt đầu cuộc trò chuyện",
    heroRight: "ở bất cứ đâu",
    heroImageOffset: 4,
    statementTitle: "Kết nối thời gian thực cùng bạn bè và nhóm chat",
    statementBody:
      "Hộp thư ImageLyfe hỗ trợ nhắn tin tức thì, chia sẻ hình ảnh, video, ghi âm, tạo nhóm chat và gọi thoại hoặc gọi video ngay trên trình duyệt.",
    splitBlocks: [
      {
        heading: "Từ tương tác nhỏ đến trò chuyện sâu",
        body: "Trả lời tin nhắn trực tiếp, xem trạng thái hoạt động, chuyển tiếp bài viết và gọi video nhanh chóng không cần cài thêm phần mềm thứ ba.",
        linkLabel: "Mở tin nhắn →",
        linkHref: "/messages",
        mediaKind: "landscape",
      },
    ],
    pillarCards: [
      { tag: "REALTIME", title: "Nhắn tin tức thì", description: "Gửi và nhận tin nhắn đồng bộ nhanh giữa các thiết bị." },
      { tag: "NHÓM CHAT", title: "Trò chuyện cùng hội bạn", description: "Thêm thành viên, đặt tên nhóm và chia sẻ ảnh/video dễ dàng." },
      { tag: "GỌI VIDEO", title: "Gọi thoại & hình trực tiếp", description: "Kết nối trực diện ngay trong trình duyệt web hiện đại." },
    ],
    blackBandText: "Gần nhau hơn\ntrong từng tin nhắn.",
    blackBandSub: "Mở hộp thư cá nhân sau khi đăng nhập tài khoản ImageLyfe.",
    related: [
      { tag: "STORY", title: "Story 24h & Highlights", description: "Chia sẻ nhanh khoảnh khắc hằng ngày.", href: "/about/features/stories" },
      { tag: "AN TOÀN", title: "Bảo mật tài khoản", description: "Bảo vệ phiên đăng nhập và cuộc trò chuyện.", href: "/about/safety/account-security" },
      { tag: "TÍNH NĂNG", title: "Tổng quan tính năng", description: "Xem tất cả công cụ trên ImageLyfe.", href: "/about/features" },
    ],
  },
  {
    slug: "features/search-and-explore",
    seoTitle: "Tìm kiếm & Khám phá",
    seoDescription:
      "Tìm kiếm bạn bè, nhà sáng tạo và duyệt kho ảnh đẹp, video Reels công khai trên ImageLyfe.",
    breadcrumb: [
      { name: "ImageLyfe", path: "/" },
      { name: "Giới thiệu", path: "/about" },
      { name: "Tính năng", path: "/about/features" },
      { name: "Tìm kiếm & Khám phá", path: "/about/features/search-and-explore" },
    ],
    eyebrow: "KHÁM PHÁ",
    heroLeft: "Tìm thấy cảm hứng mới",
    heroRight: "mỗi ngày",
    heroImageOffset: 5,
    statementTitle: "Mở rộng góc nhìn qua cộng đồng sáng tạo",
    statementBody:
      "Trang Khám phá và Tìm kiếm giúp bạn dễ dàng tìm thấy bài viết công khai, video ngắn Reels và hồ sơ nhà sáng tạo phù hợp với sở thích.",
    splitBlocks: [
      {
        heading: "Duyệt công khai ngay cả khi chưa đăng nhập",
        body: "Khách truy cập có thể xem trước lưới ảnh đẹp, danh sách bài viết và trang cá nhân công khai trước khi quyết định tạo tài khoản.",
        linkLabel: "Mở trang Khám phá →",
        linkHref: "/explore",
        mediaKind: "square",
      },
    ],
    blackBandText: "Tìm đúng người.\nKhám phá đúng gu.",
    blackBandSub: "Ghé thăm trang Khám phá tại imagelyfe.vercel.app/explore.",
    related: [
      { tag: "BÀI VIẾT", title: "Danh sách bài viết", description: "Lưới bài viết công khai mới nhất.", href: "/posts" },
      { tag: "REELS", title: "Video ngắn Reels", description: "Xem video ngắn 9:16 trực tuyến.", href: "/about/features/reels" },
      { tag: "CỘNG ĐỒNG", title: "Cộng đồng", description: "Tìm hiểu tinh thần kết nối trên ImageLyfe.", href: "/about/community" },
    ],
  },
  {
    slug: "safety",
    seoTitle: "An toàn trên ImageLyfe",
    seoDescription:
      "Tìm hiểu các công cụ an toàn, quyền riêng tư và bảo mật tài khoản giúp bảo vệ người dùng trên mạng xã hội ImageLyfe.",
    breadcrumb: [
      { name: "ImageLyfe", path: "/" },
      { name: "Giới thiệu", path: "/about" },
      { name: "An toàn", path: "/about/safety" },
    ],
    eyebrow: "AN TOÀN",
    heroLeft: "Giữ cho ImageLyfe",
    heroRight: "luôn an toàn và tích cực",
    heroImageOffset: 2,
    statementTitle: "Chủ động kiểm soát trải nghiệm của riêng bạn",
    statementBody:
      "An toàn và quyền riêng tư được tích hợp từ thiết kế tài khoản đến từng bài viết để bạn yên tâm chia sẻ với đúng người mình tin tưởng.",
    splitBlocks: [
      {
        heading: "Công cụ kiểm soát nội dung và tài khoản",
        body: "Dễ dàng chuyển tài khoản sang chế độ riêng tư, chỉnh sửa bài viết, gỡ gắn thẻ hoặc xóa nội dung bất cứ lúc nào.",
        linkLabel: "Xem công cụ an toàn →",
        linkHref: "/about/safety/account-safety",
        mediaKind: "square",
        showHeartBadge: true,
      },
      {
        heading: "Bảo vệ phiên đăng nhập hiện đại",
        body: "ImageLyfe sử dụng cookie HttpOnly và cơ chế mã hóa mật khẩu, hỗ trợ đăng nhập nhanh qua tài khoản Google an toàn.",
        linkLabel: "Xem bảo mật tài khoản →",
        linkHref: "/about/safety/account-security",
        mediaKind: "landscape",
      },
    ],
    blackBandText: "An toàn là nền tảng.\nTôn trọng là thói quen.",
    blackBandSub: "Tham khảo chi tiết Chính sách quyền riêng tư và Điều khoản sử dụng của ImageLyfe.",
    related: [
      { tag: "CÔNG CỤ", title: "Công cụ an toàn", description: "Quản lý bài viết, gắn thẻ và hiển thị.", href: "/about/safety/account-safety" },
      { tag: "RIÊNG TƯ", title: "Quyền riêng tư", description: "Hiểu rõ quyền kiểm soát dữ liệu cá nhân.", href: "/about/safety/privacy" },
      { tag: "BẢO MẬT", title: "Bảo mật tài khoản", description: "Giữ an toàn phiên đăng nhập và mật khẩu.", href: "/about/safety/account-security" },
    ],
  },
  {
    slug: "safety/account-safety",
    seoTitle: "Công cụ an toàn tài khoản",
    seoDescription:
      "Cách quản lý tài khoản riêng tư, gỡ gắn thẻ và kiểm soát bài viết trên mạng xã hội ImageLyfe.",
    breadcrumb: [
      { name: "ImageLyfe", path: "/" },
      { name: "Giới thiệu", path: "/about" },
      { name: "An toàn", path: "/about/safety" },
      { name: "Công cụ an toàn", path: "/about/safety/account-safety" },
    ],
    eyebrow: "CÔNG CỤ AN TOÀN",
    heroLeft: "Chủ động bảo vệ",
    heroRight: "không gian của bạn",
    heroImageOffset: 3,
    statementTitle: "Mọi thiết lập quan trọng đều trong tầm tay",
    statementBody:
      "Bạn quyết định nội dung nào xuất hiện trên trang cá nhân, ai được phép xem và khi nào cần chỉnh sửa hoặc xóa bỏ.",
    splitBlocks: [
      {
        heading: "Quản lý gắn thẻ và bài đăng",
        body: "Chủ bài viết có thể cập nhật thẻ người dùng; người được gắn thẻ có quyền tự gỡ thẻ khỏi bài viết của người khác.",
        linkLabel: "Xem quyền riêng tư →",
        linkHref: "/about/safety/privacy",
        mediaKind: "portrait",
      },
    ],
    pillarCards: [
      { tag: "RIÊNG TƯ", title: "Khóa tài khoản riêng tư", description: "Chỉ người theo dõi đã chấp thuận mới xem được bài viết." },
      { tag: "GẮN THẺ", title: "Tự gỡ thẻ", description: "Chủ động kiểm soát bài viết có gắn tên bạn." },
      { tag: "NỘI DUNG", title: "Chỉnh sửa & xóa tức thì", description: "Cập nhật chú thích hoặc xóa bài đăng mọi lúc." },
    ],
    blackBandText: "Quyền kiểm soát\nluôn thuộc về bạn.",
    blackBandSub: "Truy cập Cài đặt tài khoản sau khi đăng nhập để điều chỉnh quyền riêng tư.",
    related: [
      { tag: "RIÊNG TƯ", title: "Quyền riêng tư", description: "Tài khoản công khai và riêng tư hoạt động thế nào.", href: "/about/safety/privacy" },
      { tag: "BẢO MẬT", title: "Bảo mật tài khoản", description: "Bảo vệ phiên đăng nhập HttpOnly.", href: "/about/safety/account-security" },
      { tag: "CỘNG ĐỒNG", title: "Chống quấy rối", description: "Cùng giữ môi trường văn minh.", href: "/about/community/anti-bullying" },
    ],
  },
  {
    slug: "safety/privacy",
    seoTitle: "Quyền riêng tư trên ImageLyfe",
    seoDescription:
      "Cách ImageLyfe tôn trọng và trao quyền kiểm soát dữ liệu, bài viết và trạng thái riêng tư cho người dùng.",
    breadcrumb: [
      { name: "ImageLyfe", path: "/" },
      { name: "Giới thiệu", path: "/about" },
      { name: "An toàn", path: "/about/safety" },
      { name: "Quyền riêng tư", path: "/about/safety/privacy" },
    ],
    eyebrow: "QUYỀN RIÊNG TƯ",
    heroLeft: "Dữ liệu của bạn",
    heroRight: "do bạn quyết định",
    heroImageOffset: 4,
    statementTitle: "Minh bạch giữa công khai và riêng tư",
    statementBody:
      "Những nội dung công khai mới xuất hiện trên trang Khám phá và công cụ tìm kiếm. Tài khoản riêng tư, tin nhắn cá nhân và cài đặt không bao giờ được lập chỉ mục công khai.",
    splitBlocks: [
      {
        heading: "Không lập chỉ mục nội dung riêng tư",
        body: "Hộp thư tin nhắn, cài đặt cá nhân và Story không đưa vào sitemap công khai. Bạn có thể đọc chi tiết toàn bộ chính sách tại trang Quyền riêng tư.",
        linkLabel: "Đọc Chính sách quyền riêng tư →",
        linkHref: "/privacy",
        mediaKind: "square",
      },
    ],
    blackBandText: "Riêng tư là mặc định\ncho không gian cá nhân.",
    blackBandSub: "Xem đầy đủ chính sách tại imagelyfe.vercel.app/privacy.",
    related: [
      { tag: "PHÁP LÝ", title: "Chính sách riêng tư đầy đủ", description: "Chi tiết cách xử lý và bảo vệ dữ liệu.", href: "/privacy" },
      { tag: "BẢO MẬT", title: "Bảo mật tài khoản", description: "Cookie HttpOnly và bảo vệ phiên.", href: "/about/safety/account-security" },
      { tag: "AN TOÀN", title: "Tổng quan an toàn", description: "Các công cụ bảo vệ tài khoản.", href: "/about/safety" },
    ],
  },
  {
    slug: "safety/account-security",
    seoTitle: "Bảo mật tài khoản",
    seoDescription:
      "Tìm hiểu cơ chế bảo vệ phiên đăng nhập, mật khẩu và mẹo giữ tài khoản ImageLyfe luôn an toàn.",
    breadcrumb: [
      { name: "ImageLyfe", path: "/" },
      { name: "Giới thiệu", path: "/about" },
      { name: "An toàn", path: "/about/safety" },
      { name: "Bảo mật tài khoản", path: "/about/safety/account-security" },
    ],
    eyebrow: "BẢO MẬT",
    heroLeft: "Bảo vệ tài khoản",
    heroRight: "từ lần đăng nhập đầu tiên",
    heroImageOffset: 5,
    statementTitle: "Xác thực an toàn, phiên đăng nhập sạch sẽ",
    statementBody:
      "Access token chỉ lưu trong bộ nhớ tạm thời (RAM), kết hợp refresh token qua cookie HttpOnly SameSite=Lax để hạn chế rủi ro lộ thông tin đăng nhập.",
    splitBlocks: [
      {
        heading: "Đăng nhập linh hoạt qua email hoặc Google",
        body: "Bạn có thể chọn mật khẩu mạnh riêng cho ImageLyfe hoặc xác thực nhanh thông qua Google OAuth.",
        linkLabel: "Đăng nhập ngay →",
        linkHref: "/accounts/login",
        mediaKind: "landscape",
      },
    ],
    pillarCards: [
      { tag: "HTTPONLY", title: "Cookie bảo vệ phiên", description: "Không lưu refresh token trong localStorage." },
      { tag: "MÃ HÓA", title: "Mật khẩu an toàn", description: "Mật khẩu luôn được băm bảo mật trước khi lưu trữ." },
      { tag: "KHUYẾN NGHỊ", title: "Cảnh giác liên kết lạ", description: "Không chia sẻ mật khẩu hoặc mã xác thực cho người khác." },
    ],
    blackBandText: "Đăng nhập an toàn.\nYên tâm sử dụng.",
    blackBandSub: "Cần hỗ trợ? Kiểm tra Điều khoản sử dụng và Chính sách quyền riêng tư của nền tảng.",
    related: [
      { tag: "RIÊNG TƯ", title: "Quyền riêng tư", description: "Thiết lập tài khoản công khai hoặc riêng tư.", href: "/about/safety/privacy" },
      { tag: "CÔNG CỤ", title: "Công cụ an toàn", description: "Quản lý bài đăng và gắn thẻ.", href: "/about/safety/account-safety" },
      { tag: "ĐIỀU KHOẢN", title: "Điều khoản sử dụng", description: "Quy tắc sử dụng nền tảng.", href: "/terms" },
    ],
  },
  {
    slug: "community",
    seoTitle: "Cộng đồng ImageLyfe",
    seoDescription:
      "ImageLyfe xây dựng cộng đồng chia sẻ ảnh và video ngắn tích cực, tôn trọng và thân thiện cho mọi người.",
    breadcrumb: [
      { name: "ImageLyfe", path: "/" },
      { name: "Giới thiệu", path: "/about" },
      { name: "Cộng đồng", path: "/about/community" },
    ],
    eyebrow: "CỘNG ĐỒNG",
    heroLeft: "Mọi người đều được",
    heroRight: "chào đón tại đây",
    heroImageOffset: 0,
    statementTitle: "Cùng nhau nuôi dưỡng một cộng đồng tích cực",
    statementBody:
      "Mỗi bức ảnh, thước phim và bình luận văn minh đều góp phần tạo nên không gian lành mạnh nơi mọi người thoải mái là chính mình.",
    splitBlocks: [
      {
        heading: "Tôn trọng sự khác biệt",
        body: "Khuyến khích chia sẻ tích cực, tránh bình luận công kích hay quấy rối cá nhân trên mọi không gian công khai và riêng tư.",
        linkLabel: "Tìm hiểu chống quấy rối →",
        linkHref: "/about/community/anti-bullying",
        mediaKind: "square",
        showHeartBadge: true,
      },
      {
        heading: "Kết nối nhà sáng tạo Việt",
        body: "Khám phá góc nhìn đa dạng từ ảnh đời thường, du lịch, ẩm thực đến các clip sáng tạo ngắn ngay trên trang Khám phá.",
        linkLabel: "Xem cộng đồng công khai →",
        linkHref: "/explore",
        mediaKind: "landscape",
      },
    ],
    blackBandText: "Lan tỏa điều tích cực.\nKết nối bằng sự chân thành.",
    blackBandSub: "Khám phá các trang cá nhân và bài viết công khai tại imagelyfe.vercel.app.",
    related: [
      { tag: "TÔN TRỌNG", title: "Chống quấy rối", description: "Nguyên tắc ứng xử văn minh trong cộng đồng.", href: "/about/community/anti-bullying" },
      { tag: "PHỤ HUYNH", title: "Hướng dẫn phụ huynh", description: "Đồng hành cùng con sử dụng mạng xã hội an toàn.", href: "/about/community/parents" },
      { tag: "SÁNG TẠO", title: "Không gian sáng tạo", description: "Xây dựng trang cá nhân giàu bản sắc.", href: "/about/community/programs" },
    ],
  },
  {
    slug: "community/anti-bullying",
    seoTitle: "Tôn trọng & Chống quấy rối",
    seoDescription:
      "Nguyên tắc ứng xử tích cực và cách giữ không gian bình luận lành mạnh trên mạng xã hội ImageLyfe.",
    breadcrumb: [
      { name: "ImageLyfe", path: "/" },
      { name: "Giới thiệu", path: "/about" },
      { name: "Cộng đồng", path: "/about/community" },
      { name: "Chống quấy rối", path: "/about/community/anti-bullying" },
    ],
    eyebrow: "TÔN TRỌNG",
    heroLeft: "Cùng giữ không gian",
    heroRight: "không có sự quấy rối",
    heroImageOffset: 1,
    statementTitle: "Mỗi bình luận tích cực tạo nên sự khác biệt",
    statementBody:
      "ImageLyfe đề cao tinh thần đối thoại tôn trọng. Người dùng có quyền kiểm soát bài viết, gỡ gắn thẻ và giới hạn quyền xem bằng tài khoản riêng tư.",
    splitBlocks: [
      {
        heading: "Chủ động bảo vệ tinh thần khi online",
        body: "Nếu bạn không muốn nhận sự chú ý không mong muốn, hãy chuyển tài khoản sang chế độ riêng tư và chỉ chấp thuận những người bạn tin tưởng.",
        linkLabel: "Xem công cụ an toàn →",
        linkHref: "/about/safety/account-safety",
        mediaKind: "portrait",
      },
    ],
    blackBandText: "Tử tế với nhau\nkể cả sau màn hình.",
    blackBandSub: "Chung tay xây dựng mạng xã hội lành mạnh tại ImageLyfe.",
    related: [
      { tag: "CỘNG ĐỒNG", title: "Tổng quan cộng đồng", description: "Tinh thần kết nối trên ImageLyfe.", href: "/about/community" },
      { tag: "AN TOÀN", title: "An toàn tài khoản", description: "Quản lý quyền riêng tư và bài đăng.", href: "/about/safety/account-safety" },
      { tag: "ĐIỀU KHOẢN", title: "Điều khoản sử dụng", description: "Nguyên tắc chung của nền tảng.", href: "/terms" },
    ],
  },
  {
    slug: "community/parents",
    seoTitle: "Hướng dẫn dành cho phụ huynh",
    seoDescription:
      "Thông tin và gợi ý thực tế giúp phụ huynh đồng hành cùng con trẻ sử dụng ImageLyfe an toàn và cân bằng.",
    breadcrumb: [
      { name: "ImageLyfe", path: "/" },
      { name: "Giới thiệu", path: "/about" },
      { name: "Cộng đồng", path: "/about/community" },
      { name: "Phụ huynh", path: "/about/community/parents" },
    ],
    eyebrow: "PHỤ HUYNH",
    heroLeft: "Đồng hành cùng con",
    heroRight: "trong thế giới trực tuyến",
    heroImageOffset: 3,
    statementTitle: "Trò chuyện cởi mở và thiết lập thói quen lành mạnh",
    statementBody:
      "Phụ huynh có thể cùng con kiểm tra chế độ tài khoản riêng tư, thảo luận về việc chia sẻ thông tin cá nhân và cách ứng xử văn minh khi bình luận.",
    splitBlocks: [
      {
        heading: "Những bước đơn giản nên bắt đầu cùng nhau",
        body: "Rà soát quyền riêng tư, giải thích ý nghĩa của nội dung công khai trên internet và nhắc nhở giữ mật khẩu cẩn thận.",
        linkLabel: "Xem trải nghiệm người trẻ →",
        linkHref: "/about/community/teen-accounts",
        mediaKind: "square",
      },
    ],
    pillarCards: [
      { tag: "THIẾT LẬP", title: "Chế độ riêng tư", description: "Giúp con chủ động chọn người theo dõi và xem bài viết." },
      { tag: "CÂN BẰNG", title: "Thời gian sử dụng", description: "Khuyến khích nghỉ ngơi hợp lý và kết nối ngoài đời thực." },
      { tag: "LẮNG NGHE", title: "Đối thoại cởi mở", description: "Tạo cảm giác an toàn để con chia sẻ khi gặp tình huống khó xử." },
    ],
    blackBandText: "Cùng nhau học cách\ndùng mạng xã hội tích cực.",
    blackBandSub: "Tìm hiểu thêm về các công cụ kiểm soát tại mục An toàn.",
    related: [
      { tag: "NGƯỜI TRẺ", title: "Người trẻ an toàn", description: "Gợi ý bảo vệ tài khoản cho học sinh, sinh viên.", href: "/about/community/teen-accounts" },
      { tag: "RIÊNG TƯ", title: "Quyền riêng tư", description: "Thiết lập tài khoản riêng tư dễ dàng.", href: "/about/safety/privacy" },
      { tag: "TÔN TRỌNG", title: "Chống quấy rối", description: "Gìn giữ không gian tích cực.", href: "/about/community/anti-bullying" },
    ],
  },
  {
    slug: "community/teen-accounts",
    seoTitle: "Trải nghiệm an toàn cho người trẻ",
    seoDescription:
      "Gợi ý thiết lập quyền riêng tư và thói quen an toàn dành cho người dùng trẻ trên ImageLyfe.",
    breadcrumb: [
      { name: "ImageLyfe", path: "/" },
      { name: "Giới thiệu", path: "/about" },
      { name: "Cộng đồng", path: "/about/community" },
      { name: "Người trẻ an toàn", path: "/about/community/teen-accounts" },
    ],
    eyebrow: "NGƯỜI TRẺ",
    heroLeft: "Tự do sáng tạo",
    heroRight: "vẫn luôn an toàn",
    heroImageOffset: 4,
    statementTitle: "Thiết lập thông minh cho người dùng trẻ",
    statementBody:
      "Khuyến khích người dùng trẻ bảo vệ thông tin cá nhân, cân nhắc kỹ trước khi công khai vị trí hoặc số điện thoại và sử dụng chế độ tài khoản riêng tư khi cần.",
    splitBlocks: [
      {
        heading: "Kiểm soát ai thấy khoảnh khắc của bạn",
        body: "Bạn luôn có thể cập nhật trạng thái tài khoản, xóa bài đăng cũ hoặc gỡ thẻ gắn tên khỏi bài viết của người khác.",
        linkLabel: "Xem công cụ bảo mật →",
        linkHref: "/about/safety/account-security",
        mediaKind: "portrait",
      },
    ],
    blackBandText: "Sáng tạo hết mình.\nGiữ an toàn trước tiên.",
    blackBandSub: "ImageLyfe khuyến khích chia sẻ có ý thức và tôn trọng quyền riêng tư.",
    related: [
      { tag: "PHỤ HUYNH", title: "Hướng dẫn phụ huynh", description: "Đồng hành cùng con online.", href: "/about/community/parents" },
      { tag: "AN TOÀN", title: "Công cụ an toàn", description: "Các tùy chọn kiểm soát tài khoản.", href: "/about/safety/account-safety" },
      { tag: "TÍNH NĂNG", title: "Story 24h", description: "Chia sẻ khoảnh khắc cùng bạn bè thân quen.", href: "/about/features/stories" },
    ],
  },
  {
    slug: "community/programs",
    seoTitle: "Không gian sáng tạo & Kết nối",
    seoDescription:
      "Xây dựng trang cá nhân, lưu giữ album ảnh, video Reels và kết nối cộng đồng sáng tạo trên ImageLyfe.",
    breadcrumb: [
      { name: "ImageLyfe", path: "/" },
      { name: "Giới thiệu", path: "/about" },
      { name: "Cộng đồng", path: "/about/community" },
      { name: "Không gian sáng tạo", path: "/about/community/programs" },
    ],
    eyebrow: "SÁNG TẠO",
    heroLeft: "Xây dựng dấu ấn",
    heroRight: "mang phong cách riêng",
    heroImageOffset: 5,
    statementTitle: "Mỗi trang cá nhân là một câu chuyện hình ảnh",
    statementBody:
      "Từ nhiếp ảnh đường phố, cà phê mỗi sáng đến video ngắn du lịch — ImageLyfe giúp bạn sắp xếp, lưu giữ và chia sẻ góc nhìn của riêng mình.",
    splitBlocks: [
      {
        heading: "Trang cá nhân gọn gàng, dễ tìm kiếm",
        body: "Hồ sơ công khai hiển thị lưới ảnh, Reels và Highlights rõ ràng, đi kèm đường dẫn ngắn gọn để bạn dễ dàng giới thiệu với bạn bè.",
        linkLabel: "Khám phá bài viết nổi bật →",
        linkHref: "/posts",
        mediaKind: "landscape",
      },
    ],
    blackBandText: "Kể câu chuyện của bạn\nbằng hình ảnh và chuyển động.",
    blackBandSub: "Tạo tài khoản miễn phí ngay hôm nay tại imagelyfe.vercel.app.",
    related: [
      { tag: "REELS", title: "Video ngắn Reels", description: "Thước phim 9:16 sống động.", href: "/about/features/reels" },
      { tag: "KHÁM PHÁ", title: "Tìm kiếm & Khám phá", description: "Tìm kiếm cảm hứng mới mỗi ngày.", href: "/about/features/search-and-explore" },
      { tag: "CÂU CHUYỆN", title: "Về ImageLyfe", description: "Định hướng xây dựng nền tảng.", href: "/about/about-us" },
    ],
  },
];

export function getAboutSubpage(slugParts: string[]): AboutSubpageConfig | null {
  const joined = slugParts.map((s) => s.toLowerCase()).join("/");
  return ABOUT_SUBPAGES.find((page) => page.slug === joined) || null;
}
