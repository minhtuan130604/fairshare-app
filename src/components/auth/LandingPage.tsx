import { localizeAuthError } from '../../lib/localizeAuthError';
import { useState, useEffect, useLayoutEffect, useRef, type FormEvent } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Camera,
  Check,
  CirclePlay,
  Sparkles,
  Users,
  Mail,
  Lock,
  User,
  ArrowRight,
  AlertCircle,
  Loader2,
  CheckCircle2,
  Compass,
  Coffee,
  Home,
  ShieldCheck,
  X,
  ScanLine,
  Eye,
  EyeOff,
  Zap,
  Languages,
  BadgeCheck,
  CloudCheck,
  UtensilsCrossed,
  BriefcaseBusiness,
} from 'lucide-react';
import { useAuthStore } from '../../store/useAuthStore';
import { useBillStore } from '../../store/useBillStore';
import { useLocale } from '../../hooks/useLocale';
import { LandingHeader } from './LandingHeader';
import { LandingDesktopFigma } from './LandingDesktopFigma';
import { FairShareBrandMark } from '../ui/FairShareBrandMark';
import { SignupConsent, AuthPolicyLinks } from './SignupConsent';
import './LandingClosing.css';
import './LandingFigmaMobile.css';
import './LandingDesktopPolish.css';

const LANDING_COPY = {
  vi: {
    badge: 'AI nhận diện hóa đơn, chia bill cùng bạn bè',
    heroTitle: 'Đi ăn vui hết mình.',
    heroTitleAccent: 'Chia tiền để FairShare lo.',
    heroSub:
      'Quét hóa đơn để AI nhận diện từng món. Chia chi phí với bạn bè và xem rõ ai cần trả cho ai',
    scanCta: 'Chia bill ngay',
    howCta: 'Xem cách hoạt động',
    freeTag: 'Hóa đơn rõ ràng · Chia tiền minh bạch',

    demoLabel: 'Minh họa chia hóa đơn với dữ liệu giả',
    demoTag: 'Hóa đơn minh họa',
    demoSteps: ['Chụp hóa đơn', 'AI nhận diện món ăn', 'Chia tiền với bạn bè'],
    demoBenefits: ['Quét hóa đơn bằng AI', 'Chia tiền công bằng', 'Thanh toán dễ dàng'],
    demoItems: ['Phở bò đặc biệt', 'Bánh xèo miền Tây', 'Gỏi cuốn (4)', 'Cà phê Việt Nam (2)', 'Bia Saigon'],
    subtotal: 'Tạm tính',
    fees: 'Phụ phí',
    total: 'Tổng cộng',
    yourShare: 'Phần của bạn',
    equalSplit: 'Chia đều cho 4 người',
    itemsDetected: 'AI đã nhận diện 5 món',
    whoPaysWhat: 'Ai trả bao nhiêu',
    taxTipIncluded: 'Đã gồm thuế 7% & tip',
    members: [
      { name: 'Linh', amount: '$17.24', color: 'bg-emerald-600', initial: 'LT' },
      { name: 'Minh', amount: '$17.24', color: 'bg-blue-600', initial: 'MN' },
      { name: 'Sasha', amount: '$17.24', color: 'bg-sky-600', initial: 'SV' },
      { name: 'Wei', amount: '$17.24', color: 'bg-amber-600', initial: 'WC' },
    ],
    stat1Val: 'Chuẩn xác',
    stat1Label: 'Tối ưu khi chụp đủ sáng',
    stat2Val: '~5 - 15s',
    stat2Label: 'Tốc độ bóc tách siêu tốc',
    stat3Val: '4 Ngôn ngữ',
    stat3Label: 'Việt · Anh · Nga · Trung',
    stat4Val: 'Đồng bộ Realtime',
    stat4Label: 'Tự động cập nhật tức thì',
    navHow: 'Cách hoạt động',
    navFeatures: 'Tính năng',
    navAudience: 'Dành cho ai',
    navFaq: 'Hỏi đáp',
    navLogin: 'Đăng nhập',
    navStart: 'Bắt đầu',
    howBadge: 'Quy trình 3 bước',
    howHeading: "Một hóa đơn. Rõ phần mỗi người",
    howSub: 'Chụp nhanh, để AI đọc món, rồi chia tiền cùng bạn bè. Gọn gàng trong ba bước',
    howStep1Title: 'Chụp hóa đơn',
    howStep1Desc: "Chụp hoặc tải ảnh hóa đơn, không cần nhập tay",
    howStep2Title: "Kiểm tra món AI đọc",
    howStep2Desc: "Kiểm tra tên món và giá trước khi chia",
    howStep3Title: 'Chia tiền với bạn bè',
    howStep3Desc: "Chia đều hoặc theo món, rõ phần mỗi người",
    howScanHint: 'Đặt hóa đơn trong khung',
    howReady: 'Sẵn sàng chia tiền',
    howPreviewLabel: 'Ví dụ minh họa bằng dữ liệu giả',
    featBadge: "Cùng chia sẻ, thêm gắn kết",
    featHeading: "Chuyện tiền gọn lại. Cuộc vui dài thêm",
    featSub: "Hóa đơn, chi phí và phần chia ở cùng một nơi",
    featCards: [
      ["AI đọc. Bạn kiểm tra.","Đọc món và giá bằng 4 ngôn ngữ. Kiểm tra trước khi chia."],
      ["Một chuyến đi. Gom mọi khoản.","Gom chi phí ăn ở, theo dõi ai đã trả."],
      ["Rõ ai cần trả cho ai.","Bù trừ tiền đã ứng, xem gợi ý chuyển tiền."],
      ["Thông tin chuyển tiền sẵn có.","Lấy VietQR hoặc СБП từ hồ sơ, chuyển qua app ngân hàng."],
      ["Chia xong, gửi bạn bè.","Gửi liên kết hoặc ảnh phần chia cho cả nhóm."],
      ["Tiếp tục trên mọi thiết bị.","Đăng nhập để lưu và đồng bộ hóa đơn."],
    ],
    featReview: "Kiểm tra món đã nhận diện",
    featTrip: "Chuyến đi cuối tuần",
    featDay: "Ngày 1",
    featDinner: "Bữa tối",
    featCoffee: "Cà phê",
    featStay: "Lưu trú",
    featPaidBy: "Đã trả bởi",
    featShare: "Phần mỗi người · 4 bạn",
    featTransfers: "Gợi ý chuyển tiền",
    featPaymentNote: "Thông tin từ hồ sơ thành viên · Thanh toán trong ứng dụng ngân hàng",
    featRecipient: "Người nhận",
    featAccount: "Số tài khoản",
    featPhone: "Số điện thoại СБП",
    featLink: "Liên kết hóa đơn",
    featImage: "Ảnh phần chia",
    featCloudSaved: "Đã lưu trên cloud",
    featCloudNote: "Hóa đơn của bạn, trên các thiết bị của bạn",
    audBadge: 'Dành cho ai',
    audHeading: 'Những khoản chung, những người thân quen',
    aud1Title: 'Ăn uống cùng bạn bè',
    aud1Desc: 'Một bữa lẩu, một buổi cà phê. Chia tiền nhẹ nhàng để lần sau lại hẹn',
    aud2Title: 'Những chuyến đi cùng nhau',
    aud2Desc: 'Tiền phòng, vé xe, bữa ăn dọc đường. Cùng chia chi phí, cùng giữ kỷ niệm',
    aud3Title: 'Bạn cùng nhà',
    aud3Desc: 'Tiền điện nước, internet, đồ dùng chung. Rõ phần mỗi người, thoải mái sống cùng nhau',
    faqBadge: 'Câu hỏi thường gặp',
    faqHeading: 'Mọi điều bạn cần biết về FairShare',
    faqs: [
      {
        q: 'Hóa đơn bị nhăn, mờ hoặc in nhiệt nhạt màu thì AI có đọc được không?',
        a: 'Có. Mô hình AI OCR của FairShare được huấn luyện chuyên sâu cho hóa đơn thực tế tại nhà hàng, có khả năng tự cân bằng sáng và khôi phục ký tự bị mờ.',
      },
      {
        q: 'Chế độ nhóm hóa đơn hoạt động thế nào?',
        a: 'Bạn có thể thêm nhiều hóa đơn nhỏ trong suốt chuyến đi (khách sạn, vé xe, ăn uống). Hệ thống sẽ tự bù trừ các khoản chi chéo nhau và rút gọn số lần chuyển khoản ít nhất có thể.',
      },
      {
        q: 'Báo cáo chi tiêu cá nhân có được bảo mật không?',
        a: 'Toàn bộ dữ liệu chi tiêu hàng tháng và danh sách bạn bè chỉ hiển thị cho riêng bạn, giúp bạn nắm rõ cơ cấu tài chính cá nhân.',
      },
      {
        q: 'Các thành viên khác có bắt buộc phải tải app hay tạo tài khoản không?',
        a: 'Hoàn toàn không. Chỉ cần 1 người quét bill và chia sẻ liên kết hoặc ảnh QR, mọi người chỉ việc mở app ngân hàng quét mã.',
      },
    ],
    ctaHeading: 'Vui cùng nhau. Chia thật dễ',
    ctaSub: 'Quét hóa đơn, kiểm tra từng món và chia tiền cùng bạn bè. Bắt đầu với FairShare',
    ctaCreateBtn: 'Bắt đầu chia bill',
    footerBrandDesc:
      'Rõ phần mỗi người. Trọn niềm vui chung',
    footerNavTitle: 'Điều hướng',
    footerSupportTitle: 'Hỗ trợ',
    footerSupportDesc: 'Mọi thắc mắc hoặc yêu cầu hỗ trợ kỹ thuật, hãy gửi thư tới:',
    footerSupportEmail: 'fairshare.app.admin@gmail.com',
    footerSupportTime: 'Thường phản hồi trong 45 phút (10:00 - 22:00)',
    legalPrivacyTitle: 'Chính sách bảo mật',
    legalPrivacyBody: `FairShare cam kết bảo vệ dữ liệu người dùng tuyệt đối:
1. Dữ liệu xử lý: Ảnh chụp hóa đơn chỉ được truyền qua API xử lý OCR để bóc tách món ăn và số tiền.
2. Lưu trữ: Chúng tôi không lưu trữ vĩnh viễn hình ảnh hóa đơn trên máy chủ công cộng nếu bạn không yêu cầu lưu lại lịch sử.
3. Bảo mật: Mọi dữ liệu cá nhân không bao giờ được cung cấp hoặc bán cho bất kỳ bên thứ ba nào.`,
    legalTermsTitle: 'Điều khoản dịch vụ',
    legalTermsBody: `Điều khoản khi sử dụng nền tảng FairShare:
1. Kiểm tra dữ liệu: Người dùng có trách nhiệm rà soát lại các mục món ăn và giá trị được AI nhận diện trước khi thực hiện chuyển tiền thực tế.
2. Thanh toán: FairShare chỉ tạo mã QR chuyển khoản theo cú pháp ngân hàng, giao dịch thực tế diễn ra trực tiếp trên ứng dụng Mobile Banking của bạn.
3. Giới hạn: Nhóm sử dụng thông thường hỗ trợ tối đa 8 người dùng để đảm bảo hiệu suất tính toán tối ưu nhất.`,
    legalSecurityTitle: 'Bảo mật thanh toán',
    legalSecurityBody: `Cơ chế an toàn thanh toán tại FairShare:
1. Mã hóa chuẩn cao: Toàn bộ phiên kết nối được mã hóa đầu cuối bằng giao thức HTTPS/TLS 256-bit.
2. Không lưu thẻ/mật khẩu: Ứng dụng không yêu cầu số thẻ tín dụng, mã CVV hay mật khẩu tài khoản ngân hàng.
3. Chuyển khoản an toàn: Tiền được chuyển khoản trực tiếp giữa tài khoản cá nhân thông qua chuẩn VietQR và СБП.`,
    legalCloseBtn: 'Đã hiểu & Đóng',
    loginTab: 'Đăng nhập',
    signupTab: 'Đăng ký',
    welcomeBack: 'Chào mừng bạn quay lại',
    welcomeSub: 'Đăng nhập để đồng bộ lịch sử hóa đơn và danh sách nhóm của bạn',
    createNew: 'Tạo tài khoản FairShare',
    createSub: 'Bắt đầu miễn phí. Quản lý và chia sẻ chi phí nhóm dễ dàng cùng FairShare.',
    forgotSub: 'Nhập email đã đăng ký, chúng tôi sẽ gửi liên kết đặt lại mật khẩu',
    displayName: 'Tên hiển thị của bạn',
    email: 'Địa chỉ Email',
    password: 'Mật khẩu (tối thiểu 6 ký tự)',
    signInBtn: 'Đăng nhập vào ứng dụng',
    signUpBtn: 'Đăng ký & Bắt đầu ngay',
    googleBtn: 'Tiếp tục nhanh với Google',
    or: 'hoặc tiếp tục với',
    forgotPassword: 'Quên mật khẩu?',
    forgotTitle: 'Khôi phục mật khẩu',
    sendReset: 'Gửi liên kết khôi phục',
    backToLogin: '← Quay lại màn hình đăng nhập',
    resetSent: 'Nếu email này hợp lệ, hướng dẫn khôi phục sẽ được gửi tới hộp thư của bạn.',
    signupSuccess: 'Đăng ký thành công! Hãy đăng nhập để trải nghiệm đầy đủ.',
    securityNote: 'Đăng nhập an toàn · Không nhập mật khẩu ngân hàng',
    closeDialog: 'Đóng hộp thoại',
    showPassword: 'Hiện mật khẩu',
  },
  en: {
    badge: 'AI receipt splitting for your crew',
    heroTitle: 'Good times together.',
    heroTitleAccent: 'Bills made simple.',
    heroSub:
      'Scan a receipt and let AI recognize the items. Split costs with friends and see who owes whom',
    scanCta: 'Split a bill now',
    howCta: 'See how it works',
    freeTag: 'Clear receipts · Simple, fair splitting',
    demoLabel: 'Bill splitting illustration with sample data',
    demoTag: 'Sample receipt',
    demoSteps: ['Snap a receipt', 'AI reads the items', 'Split with friends'],
    demoBenefits: ['AI receipt scanning', 'Fair splitting', 'Easy payments'],
    demoItems: ['Special beef pho', 'Vietnamese pancake', 'Spring rolls (4)', 'Vietnamese coffee (2)', 'Saigon lager'],
    subtotal: 'Subtotal',
    fees: 'Extra charges',
    total: 'Total',
    yourShare: 'Your share',
    equalSplit: 'Split equally · 4 friends',
    itemsDetected: 'AI detected 5 items',
    whoPaysWhat: 'Who pays what',
    taxTipIncluded: 'Includes 7% tax & tip',
    members: [
      { name: 'Linh', amount: '$17.24', color: 'bg-emerald-600', initial: 'LT' },
      { name: 'Minh', amount: '$17.24', color: 'bg-blue-600', initial: 'MN' },
      { name: 'Sasha', amount: '$17.24', color: 'bg-sky-600', initial: 'SV' },
      { name: 'Wei', amount: '$17.24', color: 'bg-amber-600', initial: 'WC' },
    ],
    stat1Val: 'High Precision',
    stat1Label: 'Optimized for clear snaps',
    stat2Val: '~5 - 15s',
    stat2Label: 'Lightning-fast OCR speed',
    stat3Val: '4 Languages',
    stat3Label: 'VI · EN · RU · ZH Support',
    stat4Val: 'Realtime Sync',
    stat4Label: 'Updates instantly across devices',
    navHow: 'How it works',
    navFeatures: 'Features',
    navAudience: 'Who it’s for',
    navFaq: 'FAQ',
    navLogin: 'Log in',
    navStart: 'Get started',
    howBadge: '3-Step Workflow',
    howHeading: 'One receipt. Everyone’s share',
    howSub: 'Snap it, let AI read it, then split with friends. Three simple steps, together',
    howStep1Title: 'Scan a receipt',
    howStep1Desc: "Snap or upload a receipt. Skip the typing",
    howStep2Title: "Review what AI reads",
    howStep2Desc: "Check item names and prices before splitting",
    howStep3Title: 'Split with friends',
    howStep3Desc: "Split equally or by item. See everyone’s share",
    howScanHint: 'Keep the receipt inside the frame',
    howReady: 'Ready to split',
    howPreviewLabel: 'Illustration with fictional sample data',
    featBadge: "Better, together",
    featHeading: "Less bill admin. More good company",
    featSub: "Receipts, expenses and everyone’s share in one place",
    featCards: [
      ["AI reads. You review.","Read items and prices in 4 languages. Check before splitting."],
      ["One trip. All expenses.","Keep meals and stays together. See who paid."],
      ["Know who owes whom.","Balance paid expenses and see suggested transfers."],
      ["Payment details, at hand.","Get VietQR or SBP from profiles. Pay in your banking app."],
      ["Split it. Share it.","Send your group a bill link or an image of the split."],
      ["Pick up on any device.","Sign in to save and sync your bills."],
    ],
    featReview: "Review recognized items",
    featTrip: "Weekend away",
    featDay: "Day 1",
    featDinner: "Dinner",
    featCoffee: "Coffee",
    featStay: "Stay",
    featPaidBy: "Paid by",
    featShare: "Each share · 4 friends",
    featTransfers: "Suggested transfers",
    featPaymentNote: "Details from member profiles · Pay in your banking app",
    featRecipient: "Recipient",
    featAccount: "Account number",
    featPhone: "SBP phone number",
    featLink: "Bill link",
    featImage: "Split image",
    featCloudSaved: "Saved to cloud",
    featCloudNote: "Your bills, across your devices",
    audBadge: 'Who it’s for',
    audHeading: 'Shared moments. Everyday expenses',
    aud1Title: 'Food, coffee & friends',
    aud1Desc: 'Weekend hotpot or a quick coffee catch-up. Share the bill and make plans for next time',
    aud2Title: 'Trips with your crew',
    aud2Desc: 'A place to stay, a ride, a meal along the way. Share the costs and keep the memories',
    aud3Title: 'Roommates & shared living',
    aud3Desc: 'Utilities, internet and household essentials. Keep everyone’s share clear and home life easy',
    faqBadge: 'Frequently Asked Questions',
    faqHeading: 'Everything you need to know about FairShare',
    faqs: [
      {
        q: 'Can the AI read crumpled, blurry, or faded thermal receipts?',
        a: 'Yes. FairShare’s OCR engine is specifically trained on restaurant receipts, enhancing contrast and reconstructing faded text.',
      },
      {
        q: 'How does group expenses mode work?',
        a: 'You can add multiple small expenses throughout a long trip. The app cancels out cross-debts and calculates the minimum number of transfers.',
      },
      {
        q: 'Is personal financial analytics data secure?',
        a: 'All monthly analytics and friends statistics are completely private and visible only to your authenticated account.',
      },
      {
        q: 'Do my friends need to download an app or create an account?',
        a: 'Not at all. Friends simply scan the QR code with their banking app without registering.',
      },
    ],
    ctaHeading: 'Good company. Easy splits',
    ctaSub: 'Scan a receipt, review the items and split with friends. Start with FairShare',
    ctaCreateBtn: 'Start splitting',
    footerBrandDesc:
      'Everyone’s share. More moments together',
    footerNavTitle: 'Navigation',
    footerSupportTitle: 'Support',
    footerSupportDesc: 'For questions or technical feedback, contact us directly:',
    footerSupportEmail: 'fairshare.app.admin@gmail.com',
    footerSupportTime: 'Usually replies within 45 minutes (10:00 - 22:00)',
    legalPrivacyTitle: 'Privacy Policy',
    legalPrivacyBody: `FairShare is committed to securing your personal information:
1. Data Processing: Receipt images are only processed through OCR algorithms to extract line items.
2. Storage: We do not permanently store receipt images on public servers unless saved to your personal history.
3. Third Parties: Your data is never sold or shared with advertisers or third-party brokers.`,
    legalTermsTitle: 'Terms of Service',
    legalTermsBody: `Terms of using the FairShare application:
1. Accuracy Verification: Users are responsible for double-checking OCR results before making financial transfers.
2. Settlements: FairShare provides QR formats; monetary transactions occur directly via your banking apps.
3. Limits: Standard accounts support up to 8 members per bill to ensure real-time performance.`,
    legalSecurityTitle: 'Payment Security',
    legalSecurityBody: `Security standards implemented at FairShare:
1. End-to-End Encryption: All transmissions are secured with 256-bit HTTPS/TLS protocols.
2. Zero Sensitive Storage: We never request or store credit card numbers, CVVs, or bank passwords.
3. Direct Transfers: Money moves directly between user accounts via authorized QR payment standards.`,
    legalCloseBtn: 'Understood & Close',
    loginTab: 'Log In',
    signupTab: 'Sign Up',
    welcomeBack: 'Welcome back',
    welcomeSub: 'Sign in to sync your receipt history and saved friend groups',
    createNew: 'Create your FairShare account',
    createSub: 'Get started for free. Manage and share group expenses easily with FairShare.',
    forgotSub: 'Enter your registered email and we will send you a password reset link',
    displayName: 'Your Display Name',
    email: 'Email address',
    password: 'Password (min 6 chars)',
    signInBtn: 'Sign In to FairShare',
    signUpBtn: 'Sign Up & Get Started',
    googleBtn: 'Continue with Google',
    or: 'or continue with',
    forgotPassword: 'Forgot password?',
    forgotTitle: 'Reset your password',
    sendReset: 'Send reset link',
    backToLogin: '← Back to sign in',
    resetSent: 'If this email is registered, password recovery instructions are on the way.',
    signupSuccess: 'Account created! Please sign in to proceed.',
    securityNote: 'Secure sign-in · Never enter your bank password',
    closeDialog: 'Close dialog',
    showPassword: 'Show password',
  },
  ru: {
    badge: 'ИИ распознаёт чек и помогает разделить счёт',
    heroTitle: 'Наслаждайтесь встречами.',
    heroTitleAccent: 'Счёт разделит FairShare.',
    heroSub:
      'Сканируйте чек — ИИ распознает позиции. Делите расходы с друзьями и сразу видите, кто кому должен',
    scanCta: 'Разделить счёт',
    howCta: 'Как это работает',
    freeTag: 'Понятный чек · Честный расчёт',
    demoLabel: 'Пример разделения счёта с вымышленными данными',
    demoTag: 'Пример чека',
    demoSteps: ['Сфотографируйте чек', 'ИИ распознаёт блюда', 'Разделите с друзьями'],
    demoBenefits: ['ИИ сканирует чек', 'Честный расчёт', 'Простая оплата'],
    demoItems: ['Фо бо с говядиной', 'Вьетнамский блин', 'Спринг-роллы (4)', 'Вьетнамский кофе (2)', 'Пиво Saigon'],
    subtotal: 'Подытог',
    fees: 'Доп. сборы',
    total: 'Итого',
    yourShare: 'Ваша доля',
    equalSplit: 'Поровну на четверых',
    itemsDetected: 'ИИ распознал 5 позиций',
    whoPaysWhat: 'Кто сколько платит',
    taxTipIncluded: 'С учетом налога 7% и чаевых',
    members: [
      { name: 'Linh', amount: '$17.24', color: 'bg-emerald-600', initial: 'LT' },
      { name: 'Minh', amount: '$17.24', color: 'bg-blue-600', initial: 'MN' },
      { name: 'Sasha', amount: '$17.24', color: 'bg-sky-600', initial: 'SV' },
      { name: 'Wei', amount: '$17.24', color: 'bg-amber-600', initial: 'WC' },
    ],
    stat1Val: 'Точно',
    stat1Label: 'Лучший результат при хорошем свете',
    stat2Val: '~5 - 15с',
    stat2Label: 'Мгновенное распознавание',
    stat3Val: '4 Языка',
    stat3Label: 'RU · EN · VI · ZH',
    stat4Val: 'Онлайн-синхр.',
    stat4Label: 'Мгновенное обновление данных',
    navHow: 'Как работает',
    navFeatures: 'Возможности',
    navAudience: 'Для кого',
    navFaq: 'Вопросы',
    navLogin: 'Вход',
    navStart: 'Начать',
    howBadge: 'Процесс из 3 шагов',
    howHeading: 'Один чек. Понятная доля каждого',
    howSub: 'Сфотографируйте чек, проверьте результат ИИ и разделите расходы с друзьями',
    howStep1Title: 'Сфотографируйте чек',
    howStep1Desc: "Сфотографируйте или загрузите чек без ручного ввода",
    howStep2Title: "Проверьте результат ИИ",
    howStep2Desc: "Проверьте блюда и цены перед разделением счёта",
    howStep3Title: 'Разделите с друзьями',
    howStep3Desc: "Делите поровну или по блюдам. Доля каждого видна",
    howScanHint: 'Поместите чек в рамку',
    howReady: 'Всё готово к расчёту',
    howPreviewLabel: 'Пример с вымышленными данными',
    featBadge: "Вместе проще",
    featHeading: "Меньше расчётов. Больше общения",
    featSub: "Чеки, расходы и доля каждого в одном месте",
    featCards: [
      ["ИИ читает. Вы проверяете.","Блюда и цены на 4 языках. Проверьте перед расчётом."],
      ["Одна поездка. Все расходы.","Соберите траты на еду и жильё. Видно, кто платил."],
      ["Понятно, кто кому должен.","Учтите оплаченные расходы и посмотрите, кому перевести."],
      ["Реквизиты под рукой.","VietQR или СБП из профилей. Переводите в приложении банка."],
      ["Разделите и поделитесь.","Отправьте друзьям ссылку или изображение расчёта."],
      ["Продолжайте с любого устройства.","Войдите, чтобы сохранять и синхронизировать счета."],
    ],
    featReview: "Проверьте распознанные позиции",
    featTrip: "Поездка на выходные",
    featDay: "День 1",
    featDinner: "Ужин",
    featCoffee: "Кофе",
    featStay: "Жильё",
    featPaidBy: "Оплатил(а)",
    featShare: "Доля каждого · 4 друга",
    featTransfers: "Предложенные переводы",
    featPaymentNote: "Данные из профилей участников · Оплата в приложении банка",
    featRecipient: "Получатель",
    featAccount: "Номер счёта",
    featPhone: "Телефон СБП",
    featLink: "Ссылка на счёт",
    featImage: "Изображение расчёта",
    featCloudSaved: "Сохранено в облаке",
    featCloudNote: "Ваши счета на ваших устройствах",
    audBadge: 'Для кого',
    audHeading: 'Общие моменты. Повседневные расходы',
    aud1Title: 'Еда, кофе и друзья',
    aud1Desc: 'Ужин в выходные или встреча за кофе. Делите счёт и планируйте следующую встречу',
    aud2Title: 'Поездки своей компанией',
    aud2Desc: 'Жильё, дорога и обед в пути. Делите расходы и сохраняйте тёплые воспоминания',
    aud3Title: 'Соседи по квартире',
    aud3Desc: 'Коммунальные услуги, интернет и покупки для дома. Каждому понятна своя доля — вместе жить проще',
    faqBadge: 'Частые вопросы',
    faqHeading: 'Ответы на популярные вопросы о FairShare',
    faqs: [
      {
        q: 'Распознает ли ИИ мятые или размытые кассовые чеки?',
        a: 'Да. Алгоритмы FairShare обучены на ресторанных чеках и автоматически улучшают контрастность.',
      },
      {
        q: 'Как работает режим группы счетов?',
        a: 'Вы можете вносить множество мелких трат за все дни отпуска. Приложение автоматически взаимозачтет долги.',
      },
      {
        q: 'Безопасны ли личные финансовые данные?',
        a: 'Вся аналитика доступна исключительно вам после авторизации и не передается третьим лицам.',
      },
      {
        q: 'Нужно ли друзьям устанавливать приложение?',
        a: 'Нет. Достаточно одному отсканировать чек, остальные сканируют QR-код через мобильный банк.',
      },
    ],
    ctaHeading: 'Вместе веселее. Делить проще',
    ctaSub: 'Сканируйте чек, проверьте позиции и разделите расходы с друзьями. Начните с FairShare',
    ctaCreateBtn: 'Разделить счёт',
    footerBrandDesc:
      'Каждому своя доля. Больше времени вместе',
    footerNavTitle: 'Навигация',
    footerSupportTitle: 'Поддержка',
    footerSupportDesc: 'По вопросам и предложениям пишите напрямую разработчику:',
    footerSupportEmail: 'fairshare.app.admin@gmail.com',
    footerSupportTime: 'Обычно отвечаем в течение 45 минут (10:00 - 22:00)',
    legalPrivacyTitle: 'Политика конфиденциальности',
    legalPrivacyBody: `FairShare гарантирует защиту ваших данных:
1. Обработка: Изображения чеков обрабатываются исключительно для распознавания позиций.
2. Хранение: Мы не сохраняем чеки на публичных серверах без вашего запроса.
3. Конфиденциальность: Личные данные никогда не передаются сторонним организациям.`,
    legalTermsTitle: 'Условия использования',
    legalTermsBody: `Правила использования сервиса FairShare:
1. Проверка: Пользователь проверяет распознанные данные перед переводом средств.
2. Платежи: FairShare формирует QR-коды, транзакции проходят в вашем банковском приложении.
3. Ограничения: Бесплатный режим поддерживает до 8 участников в одном счете.`,
    legalSecurityTitle: 'Безопасность платежей',
    legalSecurityBody: `Стандарты безопасности FairShare:
1. Шифрование: Все соединения защищены современными сертификатами HTTPS/TLS 256-бит.
2. Без хранения карт: Сервис не запрашивает и не сохраняет данные банковских карт и пароли.
3. Прямые расчеты: Переводы производятся напрямую между счетами по системе QR-платежей.`,
    legalCloseBtn: 'Понятно и закрыть',
    loginTab: 'Вход',
    signupTab: 'Регистрация',
    welcomeBack: 'С возвращением',
    welcomeSub: 'Войдите, чтобы синхронизировать историю чеков и списки друзей',
    createNew: 'Создать аккаунт FairShare',
    createSub: 'Начните бесплатно. Управляйте совместными расходами легко и прозрачно с FairShare.',
    forgotSub: 'Введите ваш email, и мы отправим ссылку для восстановления пароля',
    displayName: 'Ваше отображаемое имя',
    email: 'Электронная почта',
    password: 'Пароль (мин. 6 символов)',
    signInBtn: 'Войти в приложение',
    signUpBtn: 'Зарегистрироваться',
    googleBtn: 'Продолжить через Google',
    or: 'или продолжить через',
    forgotPassword: 'Забыли пароль?',
    forgotTitle: 'Восстановление пароля',
    sendReset: 'Отправить ссылку',
    backToLogin: '← Вернуться ко входу',
    resetSent: 'Инструкции по восстановлению отправлены на вашу почту.',
    signupSuccess: 'Регистрация завершена! Пожалуйста, войдите.',
    securityNote: 'Безопасный вход · Не вводите банковские пароли',
    closeDialog: 'Закрыть диалог',
    showPassword: 'Показать пароль',
  },
  zh: {
    badge: 'AI 识别小票，和朋友轻松分账',
    heroTitle: '聚会尽情享受。',
    heroTitleAccent: '分账交给 FairShare。',
    heroSub:
      '扫描小票，AI 识别每项消费。和朋友分摊费用，清楚查看谁需要转给谁',
    scanCta: '立即分账',
    howCta: '了解如何运作',
    freeTag: '账单清晰 · 分摊简单公平',
    demoLabel: '使用虚构数据的分账演示',
    demoTag: '示例账单',
    demoSteps: ['拍摄账单', 'AI 识别菜品', '与朋友分账'],
    demoBenefits: ['AI 扫描账单', '公平分账', '轻松付款'],
    demoItems: ['招牌牛肉河粉', '越南煎饼', '鲜虾春卷（4）', '越南咖啡（2）', '西贡啤酒'],
    subtotal: '小计',
    fees: '附加费用',
    total: '合计',
    yourShare: '您应付',
    equalSplit: '4 人平均分账',
    itemsDetected: 'AI 已精准识别 5 项菜品',
    whoPaysWhat: '各成员应付明细',
    taxTipIncluded: '已含 7% 税费及服务费',
    members: [
      { name: 'Linh', amount: '$17.24', color: 'bg-emerald-600', initial: 'LT' },
      { name: 'Minh', amount: '$17.24', color: 'bg-blue-600', initial: 'MN' },
      { name: 'Sasha', amount: '$17.24', color: 'bg-sky-600', initial: 'SV' },
      { name: 'Wei', amount: '$17.24', color: 'bg-amber-600', initial: 'WC' },
    ],
    stat1Val: '精准提取',
    stat1Label: '平整光线下识别最佳',
    stat2Val: '~5 - 15秒',
    stat2Label: '极速秒级识别解析',
    stat3Val: '4 种语言',
    stat3Label: '中 · 越 · 英 · 俄全支持',
    stat4Val: '实时同步',
    stat4Label: '数据即时更新',
    navHow: '工作原理',
    navFeatures: '核心功能',
    navAudience: '适用场景',
    navFaq: '常见问题',
    navLogin: '登录',
    navStart: '立即体验',
    howBadge: '三步极简流程',
    howHeading: '一张账单，每个人的份额都清楚',
    howSub: '拍下账单，让 AI 识别菜品，再与朋友分账。三步轻松完成',
    howStep1Title: '扫描账单',
    howStep1Desc: "拍摄或上传账单，无需手动输入",
    howStep2Title: "核对 AI 识别结果",
    howStep2Desc: "分账前，核对菜名与价格",
    howStep3Title: '与朋友分账',
    howStep3Desc: "按人均或菜品分摊，各自份额一目了然",
    howScanHint: '请将账单放入取景框内',
    howReady: '可以开始分账了',
    howPreviewLabel: '使用虚构数据的示例',
    featBadge: "一起分，更轻松",
    featHeading: "少些算账，多些相聚",
    featSub: "账单、开支与各自份额，一处看清",
    featCards: [
      ["AI 识别，你来核对。","支持 4 种语言识别菜品与价格，核对后再分账。"],
      ["一次旅行，汇总开支。","汇总餐饮与住宿费用，清楚记录谁已付款。"],
      ["谁该付给谁，一目了然。","抵扣已垫付费用，查看转账建议。"],
      ["转账信息，随手可查。","从成员资料获取 VietQR 或 SBP，在银行应用中转账。"],
      ["分好账，分享给朋友。","向群组发送账单链接或分账图片。"],
      ["换个设备，接着处理。","登录即可保存并同步账单。"],
    ],
    featReview: "核对已识别的菜品",
    featTrip: "周末之旅",
    featDay: "第 1 天",
    featDinner: "晚餐",
    featCoffee: "咖啡",
    featStay: "住宿",
    featPaidBy: "付款人",
    featShare: "每人份额 · 4 位朋友",
    featTransfers: "建议转账",
    featPaymentNote: "信息来自成员资料 · 请在银行应用中付款",
    featRecipient: "收款人",
    featAccount: "银行账号",
    featPhone: "SBP 手机号",
    featLink: "账单链接",
    featImage: "分账图片",
    featCloudSaved: "已保存到云端",
    featCloudNote: "在你的设备上查看你的账单",
    audBadge: '适用人群',
    audHeading: '一起度过的时光，一起分担的日常',
    aud1Title: '好友聚餐与咖啡小聚',
    aud1Desc: '周末吃顿火锅，午后喝杯咖啡。轻松分摊账单，期待下次再聚',
    aud2Title: '和朋友结伴旅行',
    aud2Desc: '住宿、车费、沿途的美食。一起分担旅费，留下美好回忆',
    aud3Title: '室友与合租生活',
    aud3Desc: '水电、网络、日常用品。每个人的分摊清清楚楚，一起住更自在',
    faqBadge: '常见问题解答',
    faqHeading: '关于 FairShare 您想了解的一切',
    faqs: [
      {
        q: '如果小票有折痕或模糊，AI 还能识别吗？',
        a: '可以。FairShare 的模型针对真实小票深度优化，能够自动增强对比度并识别文字。',
      },
      {
        q: '账单分组模式是如何工作的？',
        a: '您可以把一次旅行中产生的所有多笔小票加入同一行程，系统自动对冲交叉债务，将转账次数降到最少。',
      },
      {
        q: '个人财务报告数据是否安全？',
        a: '您的月度分析数据受端到端加密保护，仅供您登录后个人查阅，绝不公开。',
      },
      {
        q: '同行的朋友也需要注册账号吗？',
        a: '完全不需要。一人扫码生成结算单，其他人直接使用手机银行 App 扫码转账即可。',
      },
    ],
    ctaHeading: '相聚尽兴，分账轻松',
    ctaSub: '扫描账单，核对明细，与朋友一起分摊费用。从 FairShare 开始',
    ctaCreateBtn: '开始分账',
    footerBrandDesc:
      '每人账目清晰，共享更多欢乐',
    footerNavTitle: '快速导航',
    footerSupportTitle: '支持',
    footerSupportDesc: '如有任何疑问或技术建议，欢迎联系我们：',
    footerSupportEmail: 'fairshare.app.admin@gmail.com',
    footerSupportTime: '通常在 45 分钟内回复 (10:00 - 22:00)',
    legalPrivacyTitle: '隐私政策',
    legalPrivacyBody: `FairShare 严格守护您的个人隐私安全：
1. 数据处理：您上传的小票图片仅用于 OCR 提取菜品及价格。
2. 数据存储：除非您主动保存至账户历史，否则系统不会永久留存您的小票照片。
3. 严格保密：我们绝不向任何第三方或商业广告网络透露或出售您的数据。`,
    legalTermsTitle: '服务条款',
    legalTermsBody: `使用 FairShare 平台之相关准则：
1. 信息核对：用户在进行真实资金转账前，应对 OCR 识别的金额与项目进行二次确认。
2. 资金安全：本平台仅提供转账码及明细，实际交易全过程由您的手机银行完成。
3. 容量规则：基础模式支持单张小票分摊至最多8位成员，保障毫秒级计算性能。`,
    legalSecurityTitle: '支付安全',
    legalSecurityBody: `FairShare 支付安全防范机制：
1. 全程高强度加密：所有交互均采用行业标准的 256 位 HTTPS/TLS 安全传输。
2. 零敏感信息存储：我们不收集也不保存您的银行密码、CVV 码或信用卡卡号。
3. 点对点交易：所有款项直接在各银行 App 间点对点流转，平台不沉淀任何资金。`,
    legalCloseBtn: '知晓并关闭',
    loginTab: '登录',
    signupTab: '注册',
    welcomeBack: '欢迎回来',
    welcomeSub: '登录您的账户以同步历史账单与常用好友分组',
    createNew: '创建 FairShare 免费账户',
    createSub: '免费开始。使用 FairShare 轻松管理和分摊共同开支。',
    forgotSub: '输入您的注册邮箱，我们将向您发送密码重置链接',
    displayName: '您的显示名称',
    email: '电子邮箱地址',
    password: '密码（至少6位字符）',
    signInBtn: '登录进入系统',
    signUpBtn: '立即注册并开始',
    googleBtn: '使用 Google 账号继续',
    or: '或通过以下方式继续',
    forgotPassword: '忘记密码？',
    forgotTitle: '重置您的密码',
    sendReset: '发送重置链接',
    backToLogin: '← 返回登录界面',
    resetSent: '密码重置说明已发送至您的邮箱，请注意查收。',
    signupSuccess: '注册成功！请使用您的新凭据登录。',
    securityNote: '安全登录 · 切勿输入银行密码',
    closeDialog: '关闭对话框',
    showPassword: '显示密码',
  },
} as const;

type AuthMode = 'login' | 'signup' | 'forgot';

export function LandingPage({ onTryGuest, initialAuthMode }: { onTryGuest?: () => void; initialAuthMode?: 'signup' | 'login' } = {}) {
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [isSignupTransitioning, setIsSignupTransitioning] = useState(false);

  const {
    signInWithEmail,
    signUpWithEmail,
    signInWithGoogle,
    requestPasswordReset,
    isLoading,
    error,
    clearError,
  } = useAuthStore();
  const { theme, toggleTheme } = useBillStore();
  const { locale } = useLocale();

  const copy =
    LANDING_COPY[locale as keyof typeof LANDING_COPY] ?? LANDING_COPY.vi;
  const isDark = theme === 'dark';
  const reduceHowMotion = useReducedMotion();
  const heroAccentRef = useRef<HTMLSpanElement>(null);
  const heroUnderlineRef = useRef<SVGSVGElement>(null);
  const authDialogRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const dialog = authDialogRef.current;
    if (!dialog || !isAuthModalOpen) return;

    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const getFocusable = () => Array.from(dialog.querySelectorAll<HTMLElement>(
      'button:not(:disabled), input:not(:disabled), a[href], select:not(:disabled), textarea:not(:disabled), [tabindex="0"]',
    )).filter((element) => element.tabIndex >= 0 && element.getClientRects().length > 0);
    const focusFirst = () => (getFocusable()[0] ?? dialog).focus();
    focusFirst();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setIsAuthModalOpen(false);
      }
      if (event.key !== 'Tab') return;
      const focusable = getFocusable();
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) {
        event.preventDefault();
        dialog.focus();
      } else if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialog)) {
        event.preventDefault();
        first.focus();
      }
    };
    const onFocusIn = (event: FocusEvent) => {
      if (event.target instanceof Node && !dialog.contains(event.target)) focusFirst();
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('focusin', onFocusIn);
      if (opener?.isConnected) opener.focus();
    };
  }, [isAuthModalOpen]);

  useEffect(() => {
    const text = heroAccentRef.current;
    const underline = heroUnderlineRef.current;
    const wrapper = text?.parentElement;
    if (!text || !underline || !wrapper) return;

    // Measure the final rendered line so the curve follows wrapping in every locale.
    const updateUnderline = () => {
      const range = document.createRange();
      range.selectNodeContents(text);
      const lines = range.getClientRects();
      const lastLine = lines[lines.length - 1];
      if (!lastLine) return;
      const bounds = wrapper.getBoundingClientRect();
      Object.assign(underline.style, {
        left: `${lastLine.left - bounds.left}px`,
        top: `${lastLine.bottom - bounds.top + 2}px`,
        width: `${lastLine.width}px`,
        visibility: 'visible',
      });
    };

    updateUnderline();
    const observer = new ResizeObserver(updateUnderline);
    observer.observe(wrapper);
    document.fonts.addEventListener('loadingdone', updateUnderline);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener('loadingdone', updateUnderline);
    };
  }, [copy.heroTitleAccent]);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [isDark]);

  const scrollToSection = (id: string) => {
    const mobileTargets: Record<string, string> = {
      'how-it-works': 'landing-mobile-how-it-works',
      features: 'landing-mobile-features',
      audience: 'landing-mobile-audience',
    };
    const primary = document.getElementById(id);
    const useMobile = typeof window !== 'undefined' && window.innerWidth < 768;
    const fallback = useMobile ? document.getElementById(mobileTargets[id] ?? '') : null;
    const target = fallback ?? primary;
    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const openAuth = (targetMode: 'login' | 'signup') => {
    setMode(targetMode);
    setAcceptedTerms(false);
    setShowPassword(false);
    clearError();
    setSuccessMessage('');
    setIsAuthModalOpen(true);
  };

  const closeAuth = () => {
    setIsAuthModalOpen(false);
    setPassword('');
    setAcceptedTerms(false);
    setShowPassword(false);
  };

  // Open the existing real signup flow when a visitor leaves Guest Trial.
  useLayoutEffect(() => {
    if (!initialAuthMode) return;
    // This opens the existing auth flow after guest-trial navigation.
    // oxlint-disable-next-line react(set-state-in-effect)
    setMode(initialAuthMode);
    setIsAuthModalOpen(true);
    setAcceptedTerms(false);
    clearError();
  }, [initialAuthMode, clearError]);

  const handleModeChange = (next: 'login' | 'signup') => {
    setMode(next);
    setAcceptedTerms(false);
    setPassword('');
    setShowPassword(false);
    setSuccessMessage('');
    clearError();
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    clearError();
    setSuccessMessage('');
    if (isLoading || isSignupTransitioning || (mode === 'signup' && !acceptedTerms)) return;
    try {
      const ok =
        mode === 'login'
          ? await signInWithEmail(email, password)
          : mode === 'signup'
          ? await signUpWithEmail(email, password, displayName)
          : await requestPasswordReset(email);
      if (!ok) return;
      if (mode === 'signup') {
        setAcceptedTerms(false);
        setMode('login');
        setSuccessMessage(copy.signupSuccess);
        setIsSignupTransitioning(false);
        return;
      }
      if (mode === 'forgot') {
        setPassword('');
        setSuccessMessage(copy.resetSent);
      } else {
        setPassword('');
      }
    } catch {
      setIsSignupTransitioning(false);
    }
  };

  // Presentation-only sample data; prices are line totals.
  const receiptItems = copy.demoItems.map((name, index) => ({
    name,
    price: ['$16.50', '$14.00', '$12.00', '$13.00', '$9.00'][index],
  }));


  const mobileLandingCopy = locale === 'vi' ? {
    stepsLabel: 'CÁCH FAIRSHARE GIÚP BẠN',
    step1Tag: '01 / QUÉT & KIỂM TRA',
    step1Title: 'Từ ảnh sang từng món',
    step1Desc: 'Kiểm tra từng dòng trước khi chia tiền',
    step2Tag: '02 / CHIA',
    step2Title: 'Chia tiền theo từng món',
    step2Desc: 'Ai dùng gì sẽ thấy rõ phần đó',
    step3Tag: '03 / CHỐT',
    step3Title: 'Quyết toán thật rõ ràng',
    step3Desc: 'Đã báo chuyển khoản vẫn cần xác nhận',
    useCasesLabel: 'DÀNH CHO TÌNH HUỐNG THẬT',
    ctaTitle: 'Chia bill nhẹ nhàng hơn mỗi ngày',
    ctaMeta: 'QUÉT HÓA ĐƠN  ·  CHIA THEO MÓN  ·  KIỂM TRA CHUYỂN KHOẢN',
    footerNote: 'Tiền vẫn ở trong ứng dụng ngân hàng của bạn.',
    footerLinks: 'Tính năng · Cách hoạt động · Hỗ trợ · Riêng tư',
  } : locale === 'ru' ? {
    stepsLabel: 'КАК FAIRSHARE ПОМОГАЕТ',
    step1Tag: '01 / СКАНИРОВАНИЕ',
    step1Title: 'От фото к позициям',
    step1Desc: 'Проверьте каждую строку перед разделением',
    step2Tag: '02 / ДЕЛЕЖ',
    step2Title: 'Делите по позициям',
    step2Desc: 'Каждый видит только свою долю',
    step3Tag: '03 / РАСЧЁТ',
    step3Title: 'Закрывайте долги ясно',
    step3Desc: 'Отмеченный перевод ещё не подтверждён',
    useCasesLabel: 'ДЛЯ РЕАЛЬНОЙ ЖИЗНИ',
    ctaTitle: 'Пусть каждый общий счёт будет проще',
    ctaMeta: 'СКАН ЧЕКА  ·  ДЕЛЕНИЕ ПО ПОЗИЦИЯМ  ·  ПРОВЕРКА БАЛАНСА',
    footerNote: 'Деньги остаются в вашем банковском приложении.',
    footerLinks: 'Возможности · Как работает · Поддержка · Конфиденциальность',
  } : locale === 'zh' ? {
    stepsLabel: 'FAIRSHARE 如何帮助您',
    step1Tag: '01 / 扫描与检查',
    step1Title: '从照片到条目',
    step1Desc: '分账前先检查每一行',
    step2Tag: '02 / 分摊',
    step2Title: '按条目逐项分摊',
    step2Desc: '每个人都能看到自己的份额',
    step3Tag: '03 / 结算',
    step3Title: '结算清晰明了',
    step3Desc: '已上报的转账仍需确认',
    useCasesLabel: '适用于真实生活',
    ctaTitle: '让每一次分账都更轻松',
    ctaMeta: '扫描小票  ·  按条目分摊  ·  核对结算',
    footerNote: '资金始终留在您的银行应用中。',
    footerLinks: '功能 · 工作方式 · 帮助 · 隐私',
  } : {
    stepsLabel: 'HOW FAIRSHARE HELPS',
    step1Tag: '01 / SCAN & REVIEW',
    step1Title: 'From photo to items',
    step1Desc: 'Review every line before splitting',
    step2Tag: '02 / SHARE',
    step2Title: 'Split item by item',
    step2Desc: 'Everyone sees only their own share',
    step3Tag: '03 / SETTLE',
    step3Title: 'Settle with clarity',
    step3Desc: 'A reported payment is not yet confirmed',
    useCasesLabel: 'MADE FOR REAL LIFE',
    ctaTitle: 'Make every split feel easy',
    ctaMeta: 'SCAN RECEIPTS  ·  SPLIT BY ITEM  ·  REVIEW BALANCES',
    footerNote: 'Money stays with your bank.',
    footerLinks: 'Features · How it works · Help · Privacy',
  };

  return (
    <div
      className={`fs-p262-landing min-h-screen transition-colors duration-200 selection:bg-[#155EEF] selection:text-white ${
        isDark ? 'bg-[#080d0b] text-zinc-100' : 'bg-slate-50 text-slate-800'
      }`}
    >
      <style>{`
        .fairshare-hero-demo { container-type: inline-size; }
        .fairshare-hero-receipt { font-size: clamp(5.5px, 2cqw, 11px); line-height: 1.4; }
        .fairshare-hero-step { font-size: clamp(9px, 2.3cqw, 13px); }
        .fairshare-hero-float { animation: fairshareHeroFloat 6s ease-in-out infinite; }
        @keyframes fairshareHeroFloat {
          0%, 100% { translate: 0 0; }
          50% { translate: 0 -6px; }
        }
        @media (prefers-reduced-motion: reduce) {
          .fairshare-hero .fairshare-hero-float { animation: none; }
          .fairshare-hero button { transition: none; }
        }
      `}</style>

      {/* HEADER NAVIGATION */}
      <LandingHeader
        locale={locale}
        isDark={isDark}
        copy={copy}
        onNavigate={scrollToSection}
        onAuth={openAuth}
        onToggleTheme={toggleTheme}
      />

      <LandingDesktopFigma locale={locale} onStart={() => openAuth('signup')} onTryGuest={onTryGuest} onNavigate={scrollToSection} />

      {/* MOBILE FIGMA HERO — live CTAs, sample data explicitly marked, no financial persistence */}
      <section className="fs-p262-mobile-hero" aria-label={copy.heroTitle}>
        <div className="fs-p262-badge">{locale === 'vi' ? 'CHIA ĐỀU · VUI HƠN' : locale === 'ru' ? 'ДЕЛИТЕ СЧЕТА · ДРУЖИТЕ' : locale === 'zh' ? '公平分账 · 共享快乐' : 'FAIR SPLITS · GOOD TIMES'}</div>
        <h1>{locale === 'vi' ? <>Vui hết mình.<span>Chia tiền gọn nhẹ.</span></> : locale === 'ru' ? <>Вместе веселее.<span>Делить счёт проще.</span></> : locale === 'zh' ? <>聚会更开心。<span>分账更简单。</span></> : <>Split the fun.<span>Not the friendship.</span></>}</h1>
        <p>{copy.heroSub}</p>
        <button type="button" className="fs-p262-mobile-cta" onClick={() => openAuth('signup')}>{copy.scanCta}<ArrowRight size={18}/></button>
        {onTryGuest && <button type="button" className="fs-p268-try-guest" onClick={onTryGuest}>{locale === 'vi' ? 'Dùng thử không cần tài khoản' : locale === 'ru' ? 'Попробовать без регистрации' : locale === 'zh' ? '无需注册，立即试用' : 'Try without an account'}</button>}
        <div id="landing-mobile-features" className="fs-p262-example-shell">
          <div className="fs-p262-example">
            <div className="fs-p262-example-head"><FairShareBrandMark decorative size={24}/>{locale==='vi'?'Chuyến đi cuối tuần':locale==='ru'?'Поездка на выходных':locale==='zh'?'周末旅行':'Weekend away'}</div>
            <div className="fs-p262-total"><span>{locale==='vi'?'TỔNG NHÓM · VÍ DỤ':locale==='ru'?'СУММА ГРУППЫ · ПРИМЕР':locale==='zh'?'小组总额 · 示例':'GROUP TOTAL · EXAMPLE'}</span><strong>$182.00</strong><small>4 {locale==='vi'?'khoản · 4 người':locale==='ru'?'расхода · 4 человека':locale==='zh'?'笔费用 · 4人':'expenses · 4 friends'}</small><div className="fs-p262-avatars"><b>AL</b><b>MI</b><b>YO</b></div></div>
            <div className="fs-p262-item-title">{locale==='vi'?'CÁC KHOẢN CHI':locale==='ru'?'РАСХОДЫ':locale==='zh'?'费用明细':'ITEMIZED EXPENSES'}</div>
            {[['Dinner at Lilia','$86.00'],['Lunch','$48.00'],['Taxi','$32.00'],['Coffee','$16.00']].map(([label,amount],i)=><div className="fs-p262-item" key={label}><span>{i+1}</span><b>{label}</b><strong>{amount}</strong></div>)}
            <small className="fs-p262-sample-note">{locale==='vi'?'Chỉ minh họa · Không xử lý thanh toán':locale==='ru'?'Пример · Платежи не проводятся':locale==='zh'?'仅供演示 · 不会处理付款':'Example only · No payment processed'}</small>
          </div>
        </div>
        <div className="fs-p262-status-row"><div><small>{locale==='vi'?'THANH TOÁN · VÍ DỤ':locale==='ru'?'ПЕРЕВОД · ПРИМЕР':locale==='zh'?'付款状态 · 示例':'PAYMENT STATUS · SAMPLE'}</small><strong>{locale==='vi'?'Đã báo · Chưa xác nhận':locale==='ru'?'Отмечен · Не подтверждён':locale==='zh'?'已报告 · 未确认':'Reported · Not confirmed'}</strong></div><div className="fs-p262-mobile-pip"><img src="/mascots/pip-home-light.png" alt=""/></div></div>
        <div id="landing-mobile-how-it-works" className="fs-p262-bottom-title"><small>{mobileLandingCopy.stepsLabel}</small><h2>{locale==='vi'?'Cùng vui hơn. Chia công bằng hơn.':locale==='ru'?'Вместе лучше. Честнее каждый раз.':locale==='zh'?'一起更好。每次更公平。':'Better together. Fairer every time.'}</h2></div>
        <div className="fs-p262-mobile-bottom">
          <div className="fs-p262-mobile-steps">
            <article className="fs-p262-step-card fs-p262-step-card-main">
              <span className="fs-p262-step-tag">{mobileLandingCopy.step1Tag}</span>
              <div className="fs-p262-step-main-row">
                <div>
                  <h3>{mobileLandingCopy.step1Title}</h3>
                  <p>{mobileLandingCopy.step1Desc}</p>
                </div>
                <div className="fs-p262-step-art" aria-hidden="true">
                  <div className="fs-p262-step-sheet"><span/><span/><span/></div>
                </div>
              </div>
            </article>
            <div className="fs-p262-step-grid">
              <article className="fs-p262-step-card">
                <span className="fs-p262-step-tag">{mobileLandingCopy.step2Tag}</span>
                <div className="fs-p262-step-bubbles" aria-hidden="true"><b>AL</b><b>MI</b><b>YO</b></div>
                <h3>{mobileLandingCopy.step2Title}</h3>
                <p>{mobileLandingCopy.step2Desc}</p>
              </article>
              <article className="fs-p262-step-card fs-p262-step-card-green">
                <span className="fs-p262-step-tag">{mobileLandingCopy.step3Tag}</span>
                <div className="fs-p262-step-pay" aria-hidden="true"><span/><span/><i/></div>
                <h3>{mobileLandingCopy.step3Title}</h3>
                <p>{mobileLandingCopy.step3Desc}</p>
              </article>
            </div>
          </div>

          <div id="landing-mobile-audience" className="fs-p262-mobile-usecases">
            <small>{mobileLandingCopy.useCasesLabel}</small>
            {[
              { title: copy.aud1Title, desc: locale === 'vi' ? 'Chỉ trả cho những gì bạn dùng' : locale === 'ru' ? 'Платите только за свою часть' : locale === 'zh' ? '只为自己使用的部分付款' : 'Only pay for what you had', icon: <UtensilsCrossed size={20} /> },
              { title: copy.aud2Title, desc: locale === 'vi' ? 'Một chuyến đi, mọi khoản đều được theo dõi' : locale === 'ru' ? 'Одна поездка, все траты под контролем' : locale === 'zh' ? '一次旅行，所有费用都清晰记录' : 'One trip, every expense tracked', icon: <BriefcaseBusiness size={20} /> },
              { title: copy.aud3Title, desc: locale === 'vi' ? 'Giữ các khoản chung luôn minh bạch' : locale === 'ru' ? 'Делайте бытовые траты понятными' : locale === 'zh' ? '让日常共同费用一目了然' : 'Keep household costs clear', icon: <Home size={20} /> },
            ].map((item, index) => (
              <article key={item.title} className={`fs-p262-usecase-card ${index === 2 ? 'fs-p262-usecase-card-green' : ''}`}>
                <span aria-hidden="true" className="fs-p262-usecase-icon">{item.icon}</span>
                <div>
                  <h3>{item.title}</h3>
                  <p>{item.desc}</p>
                </div>
              </article>
            ))}
          </div>

          <section className="fs-p262-mobile-cta-panel" aria-labelledby="fs-p262-mobile-cta-title">
            <div className="fs-p262-mobile-cta-head">
              <h3 id="fs-p262-mobile-cta-title">{mobileLandingCopy.ctaTitle}</h3>
              <div className="fs-p262-mobile-cta-pip" aria-hidden="true">
                <img className="fs-p262-mobile-cta-pip-light" src="/mascots/pip-home-light.png" alt="" />
                <img className="fs-p262-mobile-cta-pip-dark" src="/mascots/pip-home-dark.png" alt="" />
              </div>
            </div>
            <button type="button" className="fs-p262-mobile-cta-secondary" onClick={() => openAuth('signup')}>{locale === 'vi' ? 'Bắt đầu miễn phí' : locale === 'ru' ? 'Начать бесплатно' : locale === 'zh' ? '免费开始' : 'Get started free'}</button>
            <p>{mobileLandingCopy.ctaMeta}</p>
          </section>

          <p className="fs-p262-mobile-footer-note">{mobileLandingCopy.footerNote}</p>
          <footer id="landing-mobile-footer" className="fs-p262-mobile-footer">
            <div className="fs-p262-mobile-footer-brand"><FairShareBrandMark decorative size={22}/> <span>FairShare</span></div>
            <div className="fs-p262-mobile-footer-links">
              <button type="button" onClick={() => scrollToSection('how-it-works')}>{copy.navHow}</button>
              <a href="#landing-mobile-audience">{copy.navAudience}</a>
              <a href="/privacy">{copy.legalPrivacyTitle}</a>
              <a href="/terms">{copy.legalTermsTitle}</a>
            </div>
          </footer>
        </div>
      </section>

      {/* HERO SECTION */}
      <section className={`fairshare-hero fs-p262-legacy-hero relative isolate overflow-hidden pt-8 pb-10 sm:pt-14 sm:pb-16 lg:pt-16 lg:pb-24 ${isDark ? 'bg-[#071713]' : 'bg-[#fcfdf9]'}`}>
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_80%_40%,rgba(52,211,153,0.18),transparent_60%)]" />
        <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-8 px-4 sm:px-6 lg:grid-cols-2 lg:gap-8 lg:px-8">
          <div className="min-w-0 space-y-5 sm:space-y-6 lg:py-8">
            <div className="inline-flex max-w-full items-center gap-2 rounded-full border border-accent/15 bg-accent-soft px-3.5 py-2 text-xs font-semibold text-accent">
              <Sparkles aria-hidden="true" className="h-4 w-4 shrink-0" /><span>{copy.badge}</span>
            </div>
            <h1 className={`max-w-2xl text-[clamp(2rem,10vw,2.5rem)] font-extrabold leading-[1.12] tracking-[-0.045em] sm:text-5xl xl:text-[3.75rem] ${isDark ? 'text-white' : 'text-[#0c1b24]'}`}>
              <span className="block">{copy.heroTitle} </span>
              <span className="relative block pb-3 text-balance text-accent">
                <span ref={heroAccentRef}>{copy.heroTitleAccent}</span>
                <svg ref={heroUnderlineRef} aria-hidden="true" viewBox="0 0 320 14" preserveAspectRatio="none" className="pointer-events-none absolute h-3 overflow-visible text-emerald-400" style={{ visibility: 'hidden' }}>
                  <path d="M2 10 Q158 0 318 9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                </svg>
              </span>
            </h1>
            <p className={`max-w-xl text-base leading-relaxed sm:text-lg ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>{copy.heroSub}</p>
            <div className="flex flex-col items-stretch gap-3 pt-2 sm:flex-row sm:flex-wrap sm:items-center">
              <button type="button" onClick={() => openAuth('signup')} className="btn btn-primary min-h-12 rounded-2xl px-6 shadow-[0_6px_18px_rgba(16,185,129,0.22)] motion-safe:transition-transform motion-safe:hover:-translate-y-0.5">
                <ScanLine aria-hidden="true" className="h-5 w-5 shrink-0" /><span>{copy.scanCta}</span><ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0" />
              </button>
              {onTryGuest && <button type="button" onClick={onTryGuest} className="btn btn-secondary min-h-12 rounded-2xl px-5">{locale === 'vi' ? 'Dùng thử' : locale === 'ru' ? 'Попробовать' : locale === 'zh' ? '试用' : 'Try demo'}</button>}
              <button type="button" onClick={() => scrollToSection('how-it-works')} className="btn btn-secondary min-h-12 rounded-2xl px-5">
                <CirclePlay aria-hidden="true" className="h-5 w-5 shrink-0 text-accent" /><span>{copy.howCta}</span>
              </button>
            </div>
          </div>

          <figure aria-label={copy.demoLabel} className="fairshare-hero-demo relative mx-auto aspect-[1.08] w-full min-w-0 max-w-[360px] sm:max-w-[440px] lg:max-w-[560px]">
            <div aria-hidden="true" className="absolute inset-x-[10%] inset-y-[8%] rotate-[-18deg] rounded-[40%_60%_55%_45%] bg-gradient-to-br from-emerald-300/20 via-emerald-300/30 to-emerald-500/10 dark:from-emerald-500/5 dark:via-emerald-400/15 dark:to-emerald-600/10" />
            <div className="absolute left-[22%] top-[4%] h-[90%] w-[50%] rotate-[7deg] rounded-[13%/8%] border-[3px] border-[#397e69] bg-gradient-to-br from-[#204e40] to-[#071c17] p-[2%] shadow-[12px_24px_35px_-10px_rgba(6,78,59,0.4),inset_2px_2px_0_rgba(255,255,255,0.2)]">
              <div className="relative flex h-full flex-col overflow-hidden rounded-[11%/7%] bg-[#102e25] px-[4%] pb-[6%] pt-[5%]">
                <div aria-hidden="true" className="mb-[6%] flex items-center justify-between px-[3%] text-[clamp(7px,1.8cqw,10px)] font-semibold text-white">
                  <span>9:41</span><span className="absolute left-[34%] top-[2%] h-[3%] w-[34%] rounded-full bg-[#071c17]" /><span>••• ▰</span>
                </div>
                <div className="mb-[6%] flex items-center justify-between gap-1 text-white">
                  <span className="flex items-center gap-1.5 text-[clamp(10px,2.8cqw,16px)] font-bold"><FairShareBrandMark decorative size={24}/>FairShare</span>
                  <div aria-hidden="true" className="flex -space-x-1.5">
                    {copy.members.slice(0, 3).map((member) => <span key={member.initial} className={`flex h-[clamp(14px,4cqw,22px)] w-[clamp(14px,4cqw,22px)] items-center justify-center rounded-full border border-white/80 text-[clamp(5px,1.3cqw,8px)] font-bold ${member.color}`}>{member.initial}</span>)}
                  </div>
                </div>
                <div className="fairshare-hero-receipt relative flex min-h-0 flex-1 flex-col rounded-[7%] bg-[#fffefa] px-[7%] py-[5%] text-slate-800 shadow-lg">
                  <div className="text-center"><h2 className="text-[1.25em] font-black tracking-tight">MAMA SAIGON</h2><p className="mt-1 text-[0.85em] text-slate-500">{copy.demoTag}</p></div>
                  <div className="my-auto space-y-[0.4em] py-[0.6em]">
                    {receiptItems.map((item) => <div key={item.name} className="flex items-start justify-between gap-2 border-b border-slate-100 pb-[0.5em]"><span className="min-w-0 font-medium">{item.name}</span><span className="shrink-0 font-mono tabular-nums">{item.price}</span></div>)}
                  </div>
                  <dl className="space-y-[0.6em] border-t border-dashed border-slate-300 pt-[0.8em]">
                    <div className="flex justify-between gap-2"><dt>{copy.subtotal}</dt><dd className="font-mono">$64.50</dd></div>
                    <div className="flex justify-between gap-2 text-slate-500"><dt>{copy.fees}</dt><dd className="font-mono">$4.46</dd></div>
                    <div className="flex justify-between gap-2 rounded-lg bg-emerald-100 px-[0.5em] py-[0.6em] text-[1.15em] font-extrabold text-emerald-950"><dt>{copy.total}</dt><dd className="font-mono">$68.96</dd></div>
                  </dl>
                </div>
                <div className="mt-[5%] flex items-center justify-center gap-1 text-[clamp(6px,1.65cqw,10px)] font-medium text-emerald-200"><CheckCircle2 size="1.2em" className="shrink-0" />{copy.itemsDetected}</div>
              </div>
            </div>
            <ol className="absolute inset-0">
              {copy.demoSteps.map((step, index) => {
                const Icon = [Camera, Sparkles, Users][index];
                return <li key={step} className={`fairshare-hero-step fairshare-hero-float absolute flex w-[26%] flex-col items-center gap-2 rounded-[20px] border px-[2%] py-[4%] text-center font-bold leading-snug shadow-[0_12px_28px_-8px_rgba(6,78,59,0.2)] backdrop-blur-xl ${isDark ? 'border-emerald-300/15 bg-[#183d32]/95 text-emerald-50' : 'border-white bg-white/95 text-slate-900'} ${index === 0 ? 'left-0 top-[18%] -rotate-6' : index === 1 ? 'left-[1%] top-[52%] -rotate-6' : 'right-0 top-[15%] rotate-3'}`} style={{ animationDelay: `-${index * 2}s` }}><Icon aria-hidden="true" className="h-[2.4em] w-[2.4em] rounded-xl bg-emerald-400/15 p-1 text-accent" /><span>{index + 1}. {step}</span></li>;
              })}
            </ol>
            <div className={`fairshare-hero-float absolute bottom-[5%] right-0 w-[34%] rotate-[-3deg] rounded-[20px] border p-[2.5%] shadow-[0_16px_32px_-8px_rgba(6,78,59,0.25)] backdrop-blur-xl ${isDark ? 'border-emerald-300/20 bg-[#184634]/95 text-white' : 'border-white bg-white/95 text-slate-950'}`} style={{ animationDelay: '-3s' }}>
              <p className="text-[clamp(10px,2.4cqw,14px)] font-medium">{copy.yourShare}</p>
              <div className="mt-1 flex items-center justify-between gap-1"><span className="text-[clamp(17px,5.5cqw,32px)] font-extrabold tracking-tight tabular-nums">$17.24</span><span aria-hidden="true" className="rounded-full bg-emerald-500 p-1 text-white shadow-md"><Check className="h-[clamp(12px,3cqw,20px)] w-[clamp(12px,3cqw,20px)]" /></span></div>
              <p className={`mt-1 text-[clamp(8px,1.8cqw,11px)] ${isDark ? 'text-emerald-100/80' : 'text-slate-500'}`}>{copy.equalSplit}</p>
              <ul className="mt-3 flex justify-between gap-0.5">
                {copy.members.map((member) => <li key={member.initial} title={`${member.name}: ${member.amount}`} aria-label={`${member.name}: ${member.amount}`} className={`flex h-[clamp(16px,5cqw,30px)] w-[clamp(16px,5cqw,30px)] shrink-0 items-center justify-center rounded-full border-2 border-white/80 text-[clamp(7px,1.8cqw,10px)] font-bold text-white ${member.color}`}>{member.initial}</li>)}
              </ul>
            </div>
          </figure>
        </div>

        {/* METRICS STRIP */}
        <div className="mx-auto mt-8 max-w-7xl sm:mt-12 px-4 sm:px-6 lg:px-8">
          <div
            className={`grid grid-cols-2 gap-x-4 gap-y-5 border-t pt-6 sm:grid-cols-4 sm:gap-6 sm:pt-8 ${
              isDark
                ? 'border-white/10'
                : 'border-slate-200'
            }`}
          >
            <div className="flex min-w-0 items-start gap-2 sm:gap-3.5">
              <div className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400 sm:flex">
                <BadgeCheck className="h-5 w-5" />
              </div>
              <div>
                <div className="font-bold text-ink text-sm sm:text-base leading-tight break-words">{copy.stat1Val}</div>
                <div className="text-xs text-ink-2">{copy.stat1Label}</div>
              </div>
            </div>
            <div className="flex min-w-0 items-start gap-2 sm:gap-3.5">
              <div className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400 sm:flex">
                <Zap className="h-5 w-5" />
              </div>
              <div>
                <div className="font-bold text-ink text-sm sm:text-base leading-tight break-words">{copy.stat2Val}</div>
                <div className="text-xs text-ink-2">{copy.stat2Label}</div>
              </div>
            </div>
            <div className="flex min-w-0 items-start gap-2 sm:gap-3.5">
              <div className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400 sm:flex">
                <Languages className="h-5 w-5" />
              </div>
              <div>
                <div className="font-bold text-ink text-sm sm:text-base leading-tight break-words">{copy.stat3Val}</div>
                <div className="text-xs text-ink-2">{copy.stat3Label}</div>
              </div>
            </div>
            <div className="flex min-w-0 items-start gap-2 sm:gap-3.5">
              <div className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400 sm:flex">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <div className="font-bold text-ink text-sm sm:text-base leading-tight break-words">{copy.stat4Val}</div>
                <div className="text-xs text-ink-2">{copy.stat4Label}</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section
        id="how-it-works"
        aria-labelledby="how-it-works-title"
        className={`relative border-t py-12 scroll-mt-20 sm:py-20 sm:scroll-mt-16 ${isDark ? 'border-white/10 bg-[#081914]' : 'border-emerald-100/70 bg-[#fcfdf9]'}`}
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl space-y-4 text-center sm:space-y-5">
            <p className="text-xs font-semibold tracking-wide text-accent">
              {copy.howBadge}
            </p>
            <h2 id="how-it-works-title" className="text-balance text-2xl font-extrabold leading-[1.25] tracking-[-0.02em] text-ink sm:text-4xl">
              {copy.howHeading}
            </h2>
          </div>

          <ol className="mt-8 grid grid-cols-1 gap-8 sm:mt-10 lg:grid-cols-3 lg:gap-8">
            {[
              { icon: Camera, title: copy.howStep1Title, description: copy.howStep1Desc, accent: 'bg-accent-soft text-accent' },
              { icon: ScanLine, title: copy.howStep2Title, description: copy.howStep2Desc, accent: 'bg-sky-100 text-sky-700 dark:bg-sky-400/15 dark:text-sky-300' },
              { icon: Users, title: copy.howStep3Title, description: copy.howStep3Desc, accent: 'bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-200' },
            ].map(({ icon: Icon, ...step }, index) => (
              <li key={step.title} className="relative min-w-0 rounded-3xl border border-line bg-surface/70 p-5 sm:p-6">
                <div className="mb-4 flex items-center justify-between gap-4">
                  <span aria-hidden="true" className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${step.accent}`}>
                    <Icon className="h-6 w-6" strokeWidth={1.75} />
                  </span>
                  <span aria-hidden="true" className="font-mono text-sm font-semibold tabular-nums tracking-wider text-ink-3">{String(index + 1).padStart(2, '0')}</span>
                </div>
                <div className="min-w-0">
                  <h3 className="text-lg font-bold leading-snug tracking-[-0.01em] text-ink">{step.title}</h3>
                  <p className="mt-2 max-w-[38ch] text-sm leading-relaxed text-ink-2">{step.description}</p>
                </div>
                {index < 2 && (
                  <span aria-hidden="true" className="absolute -bottom-[33px] left-7 z-10 flex h-8 w-8 items-center justify-center lg:-right-[33px] lg:bottom-auto lg:left-auto lg:top-8">
                    <span className="absolute h-full w-px bg-accent/25 lg:h-px lg:w-full" />
                    <ArrowRight className="relative h-5 w-5 rotate-90 rounded-full bg-surface p-0.5 text-accent lg:rotate-0" strokeWidth={1.75} />
                  </span>
                )}
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* FEATURE SHOWCASE */}
      <section id="features" aria-labelledby="features-title" className="py-12 scroll-mt-20 sm:py-20 sm:scroll-mt-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
            <div className="max-w-2xl">
              <p className="mb-4 text-xs font-semibold tracking-wide text-accent">{copy.featBadge}</p>
              <h2 id="features-title" className="text-balance text-2xl font-extrabold leading-[1.25] tracking-[-0.02em] text-ink sm:text-4xl">{copy.featHeading}</h2>
            </div>
            <p className="max-w-[38ch] text-sm leading-[1.7] text-ink-2 lg:pb-1">{copy.featSub}</p>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-4 sm:mt-10 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3">
            <motion.article
              initial={reduceHowMotion ? false : { opacity: 0, y: 12 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.12 }}
              transition={{ duration: reduceHowMotion ? 0 : 0.35 }}
              className="min-w-0 rounded-3xl border border-emerald-300/15 bg-[#123e30] p-5 text-white sm:col-span-2 sm:p-6 dark:bg-[#103629]"
            >
              <div className="mb-4 flex items-center justify-between gap-4">
                <span aria-hidden="true" className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-300/15 text-emerald-200"><ScanLine className="h-5 w-5" strokeWidth={1.75} /></span>
                <span className="rounded-full border border-emerald-200/20 px-3 py-1 text-xs font-semibold text-emerald-100">VI · EN · RU · ZH</span>
              </div>
              <h3 className="text-lg font-bold leading-snug tracking-[-0.01em] sm:text-xl">{copy.featCards[0][0]}</h3>
              <p className="mt-2 max-w-[60ch] text-sm leading-relaxed text-emerald-50/80">{copy.featCards[0][1]}</p>
              <figure aria-label={copy.howPreviewLabel} className="mt-5 grid min-w-0 gap-3 sm:grid-cols-2">
                <div className="min-w-0 rounded-2xl bg-[#fcfdf9] p-4 text-slate-800 shadow-sm">
                  <p className="mb-3 border-b border-dashed border-slate-300 pb-2 text-xs font-semibold leading-relaxed text-slate-600">{copy.demoTag}</p>
                  <ul className="space-y-2 text-xs leading-relaxed">
                    {[copy.demoItems[0], copy.featCoffee, copy.demoItems[2]].map((item, index) => (
                      <li key={item} className="flex items-start justify-between gap-3"><span className="min-w-0">{item}</span><span className="shrink-0 font-mono tabular-nums">{['$24.00', '$8.00', '$6.00'][index]}</span></li>
                    ))}
                  </ul>
                  <p className="mt-3 flex justify-between gap-3 border-t border-dashed border-slate-300 pt-2 text-xs font-bold leading-relaxed"><span>{copy.total}</span><span className="shrink-0 font-mono tabular-nums">$38.00</span></p>
                </div>
                <div className="min-w-0 rounded-2xl border border-emerald-200/20 bg-black/10 p-4">
                  <p className="mb-3 flex items-start gap-2 text-xs font-semibold leading-relaxed text-emerald-100"><Sparkles aria-hidden="true" className="h-4 w-4 shrink-0" />{copy.featReview}</p>
                  <ul className="space-y-2">
                    {[copy.demoItems[0], copy.featCoffee, copy.demoItems[2]].map((item, index) => (
                      <li key={item} className="flex items-start gap-2 rounded-lg bg-emerald-200/10 px-2.5 py-2 text-xs leading-relaxed"><Check aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-300" /><span className="min-w-0 flex-1">{item}</span><span className="shrink-0 font-mono tabular-nums text-emerald-100">{['$24.00', '$8.00', '$6.00'][index]}</span></li>
                    ))}
                  </ul>
                </div>
              </figure>
            </motion.article>

            <article className="min-w-0 rounded-3xl border border-line bg-surface p-5 text-ink sm:col-span-2 sm:p-6 lg:col-span-1">
              <span aria-hidden="true" className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-sky-100 text-sky-700 dark:bg-sky-400/15 dark:text-sky-300"><Compass className="h-5 w-5" strokeWidth={1.75} /></span>
              <h3 className="max-w-[28ch] text-lg font-bold leading-snug tracking-[-0.01em] sm:text-xl">{copy.featCards[1][0]}</h3>
              <p className="mt-2 max-w-[44ch] text-sm leading-relaxed text-ink-2">{copy.featCards[1][1]}</p>
              <ol aria-label={copy.featTrip} className="mt-5 space-y-2 text-xs font-medium text-ink-2">
                {[copy.featDinner, copy.featCoffee, copy.featStay].map((label, index) => (
                  <li key={label} className="flex items-center gap-3 rounded-xl bg-surface-2 px-3 py-2.5"><span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" /><span className="min-w-0 flex-1">{label}</span><span className="shrink-0 font-mono tabular-nums">{['$38', '$12', '$96'][index]}</span></li>
                ))}
              </ol>
            </article>

            <article className="min-w-0 rounded-3xl border border-accent/15 bg-accent-soft/60 p-5 text-ink sm:p-6">
              <span aria-hidden="true" className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-surface text-accent"><Users className="h-5 w-5" strokeWidth={1.75} /></span>
              <h3 className="max-w-[28ch] text-lg font-bold leading-snug tracking-[-0.01em] sm:text-xl">{copy.featCards[2][0]}</h3>
              <p className="mt-2 max-w-[44ch] text-sm leading-relaxed text-ink-2">{copy.featCards[2][1]}</p>
              <div className="mt-5 border-t border-accent/15 pt-5">
                <h3 className="text-lg font-bold leading-snug tracking-[-0.01em] sm:text-xl">{copy.featCards[3][0]}</h3>
                <p className="mt-2 max-w-[44ch] text-sm leading-relaxed text-ink-2">{copy.featCards[3][1]}</p>
                <p className="mt-3 text-xs font-semibold tracking-wide text-accent">VietQR <span aria-hidden="true" className="mx-2 font-normal opacity-50">/</span>{locale === 'ru' || locale === 'vi' ? 'СБП' : 'SBP'}</p>
              </div>
            </article>

            <article className="grid min-w-0 self-start gap-5 rounded-3xl border border-line bg-surface p-5 text-ink sm:p-6 lg:col-span-2 lg:grid-cols-2">
              <div className="min-w-0">
                <span aria-hidden="true" className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-200"><Users className="h-5 w-5" strokeWidth={1.75} /></span>
                <h3 className="max-w-[28ch] text-lg font-bold leading-snug tracking-[-0.01em] sm:text-xl">{copy.featCards[4][0]}</h3>
                <p className="mt-2 max-w-[38ch] text-sm leading-relaxed text-ink-2">{copy.featCards[4][1]}</p>
                <div aria-hidden="true" className="mt-4 flex -space-x-1.5">
                  {copy.members.map(member => <span key={member.initial} className={`flex h-7 w-7 items-center justify-center rounded-full border-2 border-surface text-[8px] font-bold text-white ${member.color}`}>{member.initial}</span>)}
                </div>
              </div>
              <div className="min-w-0 border-t border-line pt-5 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
                <span aria-hidden="true" className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-accent-soft text-accent"><CloudCheck className="h-5 w-5" strokeWidth={1.75} /></span>
                <h3 className="max-w-[28ch] text-lg font-bold leading-snug tracking-[-0.01em] sm:text-xl">{copy.featCards[5][0]}</h3>
                <p className="mt-2 max-w-[38ch] text-sm leading-relaxed text-ink-2">{copy.featCards[5][1]}</p>
                <p className="mt-3 flex items-center gap-2 text-xs font-medium text-accent"><CloudCheck aria-hidden="true" className="h-4 w-4 shrink-0" />{copy.featCloudSaved}</p>
              </div>
            </article>
          </div>
        </div>
      </section>

      {/* AUDIENCE */}
      <section
        id="audience"
        aria-labelledby="audience-title"
        className="scroll-mt-16 border-t border-line bg-surface-2/50 py-10 sm:py-16"
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl space-y-3 text-center">
            <p className="text-xs font-semibold tracking-wide text-accent">
              {copy.audBadge}
            </p>
            <h2 id="audience-title" className="text-balance text-2xl font-extrabold leading-tight tracking-tight text-ink sm:text-3xl">
              {copy.audHeading}
            </h2>
          </div>
          <div className="mt-6 grid grid-cols-1 gap-3 sm:mt-8 lg:grid-cols-3 lg:gap-5">
            {[
              { icon: Coffee, title: copy.aud1Title, description: copy.aud1Desc, accent: 'bg-accent-soft text-accent' },
              { icon: Compass, title: copy.aud2Title, description: copy.aud2Desc, accent: 'bg-sky-50 text-sky-700 dark:bg-sky-400/10 dark:text-sky-300' },
              { icon: Home, title: copy.aud3Title, description: copy.aud3Desc, accent: 'bg-warn-soft text-warn' },
            ].map(({ icon: Icon, title, description, accent }) => (
              <article key={title} className="flex min-w-0 items-start gap-4 rounded-2xl border border-line bg-surface p-5 lg:flex-col lg:gap-0 lg:p-6">
                <span aria-hidden="true" className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl lg:mb-4 ${accent}`}>
                  <Icon className="h-5 w-5" strokeWidth={1.75} />
                </span>
                <div className="min-w-0">
                  <h3 className="text-base font-bold leading-snug tracking-tight text-ink">{title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-ink-2">{description}</p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* CTA BANNER */}
      <section aria-labelledby="final-cta-title" className="landing-final-cta py-8 sm:py-12">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="landing-final-panel">
            <div className="landing-final-copy">
              <span aria-hidden="true" className="landing-final-mark">
                <Users /><span>FairShare</span>
              </span>
              <h2 id="final-cta-title">{copy.ctaHeading}</h2>
              <p>{copy.ctaSub}</p>
            </div>
            <button
              type="button"
              onClick={() => openAuth('signup')}
              className="landing-final-button"
            >
              <span>{copy.ctaCreateBtn}</span>
              <ArrowRight aria-hidden="true" className="h-5 w-5 shrink-0" />
            </button>
          </div>
        </div>
      </section>

      {/* FOOTER */}
      <footer className="landing-footer border-t border-line bg-surface text-ink-2 py-8 sm:py-10">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 gap-7 sm:grid-cols-2 sm:gap-8 lg:grid-cols-12">
            {/* Cột 1: Brand */}
            <div className="min-w-0 space-y-3 sm:col-span-2 lg:col-span-4">
              <div className="flex items-center gap-2.5">
                <div className="relative flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-emerald-500/30 bg-surface shadow-sm">
                  <FairShareBrandMark decorative size={32}/>
                </div>
                <span className="text-base font-bold text-ink">FairShare</span>
              </div>
              <p className="text-xs text-ink-2 leading-relaxed max-w-sm">
                {copy.footerBrandDesc}
              </p>
            </div>

            {/* Cột 2: Điều hướng */}
            <nav aria-label={copy.footerNavTitle} className="min-w-0 space-y-3 lg:col-span-4">
              <h4 className="text-xs font-bold uppercase tracking-wider text-ink">
                {copy.footerNavTitle}
              </h4>
              <ul className="landing-footer-navigation text-sm text-ink-2">
                <li>
                  <button
                    type="button"
                    onClick={() => scrollToSection('how-it-works')}
                    className="hover:text-accent transition-colors cursor-pointer"
                  >
                    {copy.navHow}
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => scrollToSection('features')}
                    className="hover:text-accent transition-colors cursor-pointer"
                  >
                    {copy.navFeatures}
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => scrollToSection('audience')}
                    className="hover:text-accent transition-colors cursor-pointer"
                  >
                    {copy.navAudience}
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => openAuth('login')}
                    className="hover:text-accent transition-colors cursor-pointer"
                  >
                    {copy.navLogin}
                  </button>
                </li>
              </ul>
            </nav>

            {/* Cột 3: Chăm sóc khách hàng */}
            <div className="min-w-0 space-y-3 lg:col-span-4">
              <h4 className="text-xs font-bold uppercase tracking-wider text-ink">
                {copy.footerSupportTitle}
              </h4>
              <div className="space-y-2 text-xs pt-1">
                <a
                  href={`mailto:${copy.footerSupportEmail}`}
                  className="landing-footer-email inline-flex max-w-full items-center gap-2 rounded-xl border border-line bg-accent-soft px-3 py-3 text-accent hover:underline"
                >
                  <Mail className="h-4 w-4 shrink-0" />
                  <span className="min-w-0 break-words">{copy.footerSupportEmail}</span>
                </a>
              </div>
            </div>
          </div>

          {/* Legal Links */}
          <div className="mt-7 flex flex-col gap-4 border-t border-line pt-5 text-xs text-ink-2 lg:flex-row lg:items-center lg:justify-between">
            <p className="shrink-0">© 2026 FairShare</p>
            <div className="flex flex-wrap gap-x-6 gap-y-2 font-medium">
              <a href="/privacy" className="hover:text-accent transition-colors">{copy.legalPrivacyTitle}</a>
              <a href="/terms" className="hover:text-accent transition-colors">{copy.legalTermsTitle}</a>
              <a href="/privacy#retention" className="hover:text-accent transition-colors">{copy.legalSecurityTitle}</a>
            </div>
          </div>
        </div>
      </footer>

      {/* AUTH MODAL (ĐÃ GỠ BỎ NÚT TIẾP TỤC VỚI TƯ CÁCH KHÁCH) */}
      {isAuthModalOpen && (
        <div
          className="fs-p262-auth-overlay fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-md bg-black/70 animate-in fade-in duration-200"
          onClick={closeAuth}
        >
          <div
            ref={authDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="landing-auth-title"
            aria-describedby="landing-auth-description"
            tabIndex={-1}
            onClick={(e) => e.stopPropagation()}
            className={`fs-p262-auth-dialog relative w-full max-w-[420px] overflow-hidden rounded-3xl border p-6 sm:p-8 transition-all ${
              isDark
                ? 'border-white/15 bg-[#0b1310]/95 text-white shadow-[0_25px_70px_rgba(0,0,0,0.85),inset_0_1px_1px_rgba(255,255,255,0.1)]'
                : 'border-slate-200 bg-white text-slate-800 shadow-2xl'
            }`}
          >
            <div className="pointer-events-none absolute -top-20 left-1/2 -translate-x-1/2 h-36 w-64 rounded-full bg-emerald-500/25 blur-3xl" />
            <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-emerald-400 to-transparent" />

            <button
              type="button"
              onClick={closeAuth}
              aria-label={copy.closeDialog}
              className="absolute top-4 right-4 rounded-xl p-1.5 text-ink-2 hover:bg-white/10 hover:text-ink transition-colors cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="fs-p262-auth-heading flex flex-col items-center text-center mb-6">
              <div className="relative mb-3 flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-line bg-surface shadow-sm">
                <FairShareBrandMark decorative size={48}/>
              </div>
              <h3 id="landing-auth-title" className="text-xl font-extrabold tracking-tight">
                {mode === 'login'
                  ? copy.welcomeBack
                  : mode === 'signup'
                  ? copy.createNew
                  : copy.forgotTitle}
              </h3>
              <p id="landing-auth-description" className="mt-1 text-xs text-ink-2 max-w-xs leading-relaxed">
                {mode === 'login'
                  ? copy.welcomeSub
                  : mode === 'signup'
                  ? copy.createSub
                  : copy.forgotSub}
              </p>
            </div>

            {mode !== 'forgot' && (
              <div
                className={`grid grid-cols-2 rounded-2xl border p-1 mb-5 ${
                  isDark ? 'border-white/10 bg-black/50' : 'border-slate-200 bg-slate-100'
                }`}
              >
                <button
                  type="button"
                  onClick={() => handleModeChange('login')}
                  className={`rounded-xl py-2 text-xs font-semibold transition-all cursor-pointer ${
                    mode === 'login'
                      ? 'border border-emerald-400/30 bg-gradient-to-r from-[#1f543e] to-[#286a4e] text-white shadow-[0_2px_12px_rgba(31,84,62,0.5)]'
                      : 'text-ink-2 hover:text-ink'
                  }`}
                >
                  {copy.loginTab}
                </button>
                <button
                  type="button"
                  onClick={() => handleModeChange('signup')}
                  className={`rounded-xl py-2 text-xs font-semibold transition-all cursor-pointer ${
                    mode === 'signup'
                      ? 'border border-emerald-400/30 bg-gradient-to-r from-[#1f543e] to-[#286a4e] text-white shadow-[0_2px_12px_rgba(31,84,62,0.5)]'
                      : 'text-ink-2 hover:text-ink'
                  }`}
                >
                  {copy.signupTab}
                </button>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="mb-4 flex items-start gap-2.5 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-400"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{localizeAuthError(error, locale)}</span>
              </div>
            )}

            {successMessage && (
              <div
                role="status"
                className="mb-4 flex items-start gap-2.5 rounded-xl border border-emerald-500/30 bg-[#14231c] p-3 text-xs text-emerald-300"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <span>{successMessage}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="fs-p262-auth-form space-y-3.5">
              {mode === 'signup' && (
                <div className="relative group">
                  <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500 group-focus-within:text-emerald-400 transition-colors" />
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={copy.displayName}
                    aria-label={copy.displayName}
                    className={`w-full rounded-xl border py-2.5 pr-4 pl-10 text-sm transition-all focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 ${
                      isDark
                        ? 'border-white/10 bg-black/40 text-white placeholder-zinc-500'
                        : 'border-slate-300 bg-slate-50 text-slate-800 placeholder-slate-400'
                    }`}
                    autoComplete="name"
                    required
                  />
                </div>
              )}

              <div className="relative group">
                <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500 group-focus-within:text-emerald-400 transition-colors" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={copy.email}
                  aria-label={copy.email}
                  className={`w-full rounded-xl border py-2.5 pr-4 pl-10 text-sm transition-all focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 ${
                    isDark
                      ? 'border-white/10 bg-black/40 text-white placeholder-zinc-500'
                      : 'border-slate-300 bg-slate-50 text-slate-800 placeholder-slate-400'
                  }`}
                  autoComplete="email"
                  required
                />
              </div>

              {mode !== 'forgot' && (
                <div className="space-y-1.5">
                  <div className="relative group">
                    <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500 group-focus-within:text-emerald-400 transition-colors" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={copy.password}
                      aria-label={copy.password}
                      className={`w-full rounded-xl border py-2.5 pr-10 pl-10 text-sm transition-all focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 ${
                        isDark
                          ? 'border-white/10 bg-black/40 text-white placeholder-zinc-500'
                          : 'border-slate-300 bg-slate-50 text-slate-800 placeholder-slate-400'
                      }`}
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      minLength={6}
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-2 hover:text-ink cursor-pointer"
                      aria-label={copy.showPassword}
                      aria-pressed={showPassword}
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                  {mode === 'login' && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          setMode('forgot');
                          setPassword('');
                          setSuccessMessage('');
                          clearError();
                        }}
                        className="text-xs font-medium text-emerald-400 hover:text-emerald-300 hover:underline cursor-pointer"
                      >
                        {copy.forgotPassword}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {mode === 'signup' && <SignupConsent locale={locale} id="fs-landing-signup-consent" checked={acceptedTerms} onChange={setAcceptedTerms} />}

              <button
                type="submit"
                disabled={isLoading || (mode === 'signup' && !acceptedTerms)}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-400/30 bg-gradient-to-r from-[#1f543e] to-[#2b7254] py-3 text-sm font-semibold text-white shadow-[0_6px_20px_rgba(31,84,62,0.45)] transition-all hover:from-[#25664b] hover:to-[#328562] active:scale-[0.99] disabled:opacity-60 cursor-pointer"
              >
                {isLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin text-white" />
                ) : (
                  <>
                    <span>
                      {mode === 'login'
                        ? copy.signInBtn
                        : mode === 'signup'
                        ? copy.signUpBtn
                        : copy.sendReset}
                    </span>
                    <ArrowRight className="fs-auth-submit-arrow h-4 w-4" aria-hidden="true" />
                  </>
                )}
              </button>
            </form>

            {mode === 'forgot' ? (
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setPassword('');
                  setSuccessMessage('');
                  clearError();
                }}
                className="mt-4 w-full rounded-xl border border-white/10 py-2.5 text-center text-xs font-medium text-ink-2 hover:text-ink hover:bg-white/5 transition-all cursor-pointer"
              >
                {copy.backToLogin}
              </button>
            ) : (
              <div className="mt-5 space-y-3">
                <div className="relative flex items-center justify-center">
                  <div
                    className={`w-full border-t ${
                      isDark ? 'border-white/10' : 'border-slate-200'
                    }`}
                  />
                  <span
                    className={`px-3 font-mono text-[10px] uppercase tracking-wider shrink-0 ${
                      isDark ? 'bg-[#0b1310] text-zinc-500' : 'bg-white text-slate-400'
                    }`}
                  >
                    {copy.or}
                  </span>
                  <div
                    className={`w-full border-t ${
                      isDark ? 'border-white/10' : 'border-slate-200'
                    }`}
                  />
                </div>

                <button
                  type="button"
                  onClick={() => { if (mode !== 'signup' || acceptedTerms) void signInWithGoogle(); }}
                  disabled={isLoading || (mode === 'signup' && !acceptedTerms)}
                  className={`flex w-full items-center justify-center gap-2.5 rounded-xl border py-2.5 text-xs font-semibold transition-all cursor-pointer ${
                    isDark
                      ? 'border-white/10 bg-white/[0.04] text-zinc-200 hover:bg-white/10'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none">
                    <path
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                      fill="#4285F4"
                    />
                    <path
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                      fill="#34A853"
                    />
                    <path
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                      fill="#FBBC05"
                    />
                    <path
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                      fill="#EA4335"
                    />
                  </svg>
                  <span>{copy.googleBtn}</span>
                </button>
              </div>
            )}

            <div className="mt-5 pt-4 border-t border-line flex items-center justify-center gap-1.5 text-[11px] text-ink-2">
              <ShieldCheck className="h-3.5 w-3.5 text-accent" />
              <span>{copy.securityNote}</span>
            </div>
            <AuthPolicyLinks locale={locale} />
          </div>
        </div>
      )}

    </div>
  );
}
