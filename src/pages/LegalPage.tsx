import { useEffect, useState, type MouseEvent } from 'react';
import { ArrowLeft, ArrowUpRight, FileText, LockKeyhole, Mail, ShieldCheck } from 'lucide-react';
import { useLocale } from '../hooks/useLocale';
import { FairShareBrandMark } from '../components/ui/FairShareBrandMark';
import { useBillStore } from '../store/useBillStore';
import './LegalPage.css';

export type LegalKind = 'privacy' | 'terms';
type Section = { id: string; title: string; paragraphs: string[]; bullets?: string[] };
type LegalDocument = { title: string; summary: string; sections: Section[] };
type LegalLanguage = {
  eyebrow: string; back: string; updated: string; toc: string; contactLabel: string; contact: string;
  note: string; privacy: string; terms: string; home: string;
  privacyDoc: LegalDocument; termsDoc: LegalDocument;
};

const CONTACT = 'fairshare.app.admin@gmail.com';

const COPY: Record<'vi' | 'en' | 'ru' | 'zh', LegalLanguage> = {
  vi: {
    eyebrow: 'FAIRSHARE / THÔNG TIN PHÁP LÝ', back: 'Về FairShare', updated: 'Cập nhật 27/11/2026', toc: 'Trong tài liệu này',
    contactLabel: 'Bạn cần giải thích thêm?', contact: 'Liên hệ bộ phận hỗ trợ', note: 'FairShare hỗ trợ ghi nhận và chia sẻ chi phí; việc chuyển tiền thực tế được thực hiện bên ngoài ứng dụng.',
    privacy: 'Chính sách bảo mật', terms: 'Điều khoản sử dụng', home: 'Về trang chủ',
    privacyDoc: { title: 'Chính sách bảo mật', summary: 'Cách FairShare xử lý thông tin khi bạn tạo tài khoản, quét hóa đơn, chia chi phí và cộng tác với người khác.', sections: [
      { id: 'scope', title: '1. Phạm vi áp dụng', paragraphs: ['Tài liệu này giải thích việc xử lý dữ liệu trong ứng dụng FairShare. Các liên kết hoặc dịch vụ ngân hàng bên ngoài có chính sách riêng.'] },
      { id: 'data', title: '2. Thông tin được xử lý', paragraphs: ['Tùy cách sử dụng, FairShare có thể xử lý email, tên hiển thị, username, ảnh đại diện, danh sách bạn bè và nhóm, dữ liệu hóa đơn, phần chia, xác nhận chuyển khoản và yêu cầu hỗ trợ.', 'Khi dùng chức năng quét hóa đơn, hình ảnh được gửi đến hệ thống nhận diện để trích xuất tên món, số lượng và giá. Người dùng có thể kiểm tra và chỉnh sửa kết quả.'] },
      { id: 'purposes', title: '3. Mục đích sử dụng', paragraphs: ['Thông tin được sử dụng để đăng nhập, đồng bộ hóa đơn, tính phần chi phí, chia sẻ với thành viên được chọn, phản hồi yêu cầu hỗ trợ, cải thiện độ ổn định và ngăn chặn hành vi lạm dụng.'] },
      { id: 'sharing', title: '4. Chia sẻ và đơn vị xử lý', paragraphs: ['FairShare sử dụng các dịch vụ hạ tầng và xử lý cần thiết cho hoạt động ứng dụng, bao gồm Supabase và dịch vụ nhận diện ảnh. Dữ liệu mà bạn chủ động chia sẻ có thể được hiển thị cho thành viên hoặc người có liên kết theo quyền truy cập của hóa đơn.', 'Không gửi mật khẩu ngân hàng cho FairShare. QR hoặc thông tin chuyển khoản được mở bằng dịch vụ ngân hàng bên ngoài khi bạn lựa chọn.'] },
      { id: 'retention', title: '5. Lưu trữ và bảo vệ dữ liệu', paragraphs: ['Dữ liệu tài khoản và hóa đơn có thể được lưu để hỗ trợ lịch sử và đồng bộ. Thời gian lưu phụ thuộc loại dữ liệu, chức năng và nhu cầu vận hành; yêu cầu xóa hoặc sửa dữ liệu sẽ được xem xét theo quy định áp dụng.', 'FairShare sử dụng kiểm soát truy cập ứng dụng và kết nối bảo mật phù hợp; tuy nhiên không hệ thống trực tuyến nào có thể bảo đảm an toàn tuyệt đối.'] },
      { id: 'choices', title: '6. Lựa chọn và quyền của bạn', paragraphs: ['Bạn có thể xem, chỉnh sửa một số thông tin hồ sơ và dữ liệu hóa đơn trong ứng dụng. Để yêu cầu truy cập, cập nhật hoặc xóa dữ liệu không thể tự quản lý, hãy liên hệ địa chỉ hỗ trợ bên dưới.'] },
      { id: 'updates', title: '7. Thay đổi chính sách và liên hệ', paragraphs: ['Nội dung có thể được cập nhật khi sản phẩm hoặc cách xử lý dữ liệu thay đổi. Phiên bản mới sẽ được công bố trong ứng dụng. Nếu cần giải thích về dữ liệu cá nhân, hãy gửi email cho FairShare.'] },
    ] },
    termsDoc: { title: 'Điều khoản sử dụng', summary: 'Những quy tắc cơ bản giúp mọi người sử dụng FairShare minh bạch, an toàn và đúng mục đích.', sections: [
      { id: 'service', title: '1. FairShare cung cấp gì?', paragraphs: ['FairShare giúp ghi nhận hóa đơn, nhận diện nội dung bằng AI, phân chia chi phí, lưu lịch sử và hiển thị thông tin để các thành viên tự thanh toán.', 'FairShare không phải ngân hàng hay đơn vị trung gian chuyển tiền. Mọi giao dịch thực tế diễn ra trong ứng dụng hoặc dịch vụ thanh toán mà bạn lựa chọn.'] },
      { id: 'account', title: '2. Tài khoản và trách nhiệm', paragraphs: ['Bạn cần cung cấp thông tin phù hợp, bảo mật quyền truy cập tài khoản và chỉ sử dụng dữ liệu mà bạn có quyền cung cấp. Không chia sẻ nội dung vi phạm quyền riêng tư hoặc quyền của người khác.'] },
      { id: 'accuracy', title: '3. Kiểm tra hóa đơn và phần chia', paragraphs: ['Kết quả AI có thể sai, thiếu hoặc nhầm số. Trước khi yêu cầu người khác thanh toán, bạn cần kiểm tra tên món, số lượng, giá, thuế, phí và người được gán.', 'Các gợi ý chuyển khoản và trạng thái xác nhận được suy ra từ thông tin trong ứng dụng, không phải xác nhận từ ngân hàng.'] },
      { id: 'collaboration', title: '4. Chia sẻ và cộng tác', paragraphs: ['Khi gửi hóa đơn hoặc liên kết, người được chia sẻ có thể thấy thông tin theo quyền truy cập được cấp. Bạn cần cân nhắc dữ liệu cá nhân trước khi chia sẻ và không sử dụng tính năng nhóm để quấy rối hoặc lừa đảo.'] },
      { id: 'availability', title: '5. Tính khả dụng và giới hạn', paragraphs: ['Một số tính năng phụ thuộc vào kết nối internet, tài khoản hoặc dịch vụ bên thứ ba. FairShare có thể thay đổi hoặc tạm ngừng tính năng để bảo trì, xử lý lỗi và bảo đảm an toàn.'] },
      { id: 'external', title: '6. Dịch vụ ngoài FairShare', paragraphs: ['Khi sử dụng VietQR, СБП, ngân hàng hoặc dịch vụ của bên thứ ba, bạn phải tự xem xét điều khoản và kiểm tra thông tin người nhận, số tiền trước khi thực hiện giao dịch.'] },
      { id: 'changes', title: '7. Thay đổi và liên hệ', paragraphs: ['Điều khoản có thể được cập nhật khi tính năng hoặc yêu cầu pháp lý thay đổi. Đối với phản hồi hoặc vấn đề liên quan tài khoản, hãy liên hệ bộ phận hỗ trợ.'] },
    ] },
  },
  en: {
    eyebrow: 'FAIRSHARE / LEGAL', back: 'About FairShare', updated: 'Updated 27 November 2026', toc: 'On this page',
    contactLabel: 'Need clarification?', contact: 'Contact support', note: 'FairShare helps record and split expenses; actual money transfers take place outside the app.',
    privacy: 'Privacy policy', terms: 'Terms of service', home: 'Return home',
    privacyDoc: { title: 'Privacy policy', summary: 'How FairShare handles information when you create an account, scan receipts, split expenses and collaborate.', sections: [
      { id: 'scope', title: '1. Scope', paragraphs: ['This policy explains data handling within FairShare. External banking and payment services have their own policies.'] },
      { id: 'data', title: '2. Information processed', paragraphs: ['Depending on your use, FairShare may process email addresses, display names, usernames, avatars, friends, groups, bills, assignments, payment confirmations and support requests.', 'Receipt images are sent to a recognition service to extract items and prices. You can review and correct the results.'] },
      { id: 'purposes', title: '3. Why we process information', paragraphs: ['We use information for account access, synchronization, expense calculations, sharing with selected members, support, service reliability and abuse prevention.'] },
      { id: 'sharing', title: '4. Sharing and processors', paragraphs: ['FairShare relies on infrastructure and image-processing services, including Supabase and an OCR provider. Information you choose to share may be visible to members or link recipients according to bill permissions.', 'You should never provide a banking password to FairShare. Any transfer or QR-based payment is handled by an external banking service you choose.'] },
      { id: 'retention', title: '5. Storage and protection', paragraphs: ['Account and bill data may be retained to provide history and synchronization. Retention depends on the type of information, features and operational requirements; requests to correct or delete data are considered under applicable rules.', 'We use application access controls and appropriate secure connections, but no online service can guarantee absolute security.'] },
      { id: 'choices', title: '6. Your choices', paragraphs: ['You can manage parts of your profile and bills within the app. Contact support to request access, correction or deletion of information you cannot manage yourself.'] },
      { id: 'updates', title: '7. Changes and contact', paragraphs: ['We may update this policy as the product and data practices evolve. The current version will be made available in the app. Contact FairShare for privacy questions.'] },
    ] },
    termsDoc: { title: 'Terms of service', summary: 'The basics for using FairShare fairly, safely and transparently.', sections: [
      { id: 'service', title: '1. What FairShare does', paragraphs: ['FairShare helps capture receipts, recognize content with AI, allocate expenses, save history and display information for members to settle payments themselves.', 'FairShare is not a bank or a money-transfer service. Actual transfers happen through payment services chosen by users.'] },
      { id: 'account', title: '2. Accounts and responsibilities', paragraphs: ['Provide appropriate information, protect account access and only upload or share data you are entitled to use. Do not misuse the service or disclose other people’s private information without authorization.'] },
      { id: 'accuracy', title: '3. Review bills and allocations', paragraphs: ['AI output may be incomplete or incorrect. Check quantities, prices, taxes, fees and assigned members before requesting payment.', 'Suggested transfers and confirmation states reflect information recorded in the app, not bank verification.'] },
      { id: 'collaboration', title: '4. Sharing and collaboration', paragraphs: ['Recipients may view information according to the permissions granted by the bill link or group. Review personal information before sharing and do not use collaboration features to harass or defraud others.'] },
      { id: 'availability', title: '5. Availability', paragraphs: ['Features may depend on connectivity, accounts and third-party providers. FairShare may change or temporarily interrupt features for maintenance, stability or security.'] },
      { id: 'external', title: '6. Third-party payments', paragraphs: ['When using VietQR, СБП, a bank or other payment provider, review the provider’s terms and double-check recipients and amounts before transferring funds.'] },
      { id: 'changes', title: '7. Changes and contact', paragraphs: ['We may update these terms as features and requirements change. Contact support with questions about the service or your account.'] },
    ] },
  },
  ru: {
    eyebrow: 'FAIRSHARE / ПРАВОВАЯ ИНФОРМАЦИЯ', back: 'О FairShare', updated: 'Обновлено 27.11.2026', toc: 'Содержание',
    contactLabel: 'Остались вопросы?', contact: 'Связаться с поддержкой', note: 'FairShare помогает учитывать и делить расходы; денежные переводы выполняются вне приложения.',
    privacy: 'Политика конфиденциальности', terms: 'Условия использования', home: 'На главную',
    privacyDoc: { title: 'Политика конфиденциальности', summary: 'Как FairShare обрабатывает данные при регистрации, сканировании чеков, разделении расходов и совместной работе.', sections: [
      { id: 'scope', title: '1. Область применения', paragraphs: ['Политика описывает обработку данных в FairShare. Для банков и внешних платёжных сервисов действуют их собственные правила.'] },
      { id: 'data', title: '2. Какие данные обрабатываются', paragraphs: ['В зависимости от используемых функций могут обрабатываться email, имя, username, аватар, друзья, группы, счета, доли участников, подтверждения переводов и обращения в поддержку.', 'Изображения чеков передаются сервису распознавания для извлечения позиций и цен. Результат можно проверить и исправить.'] },
      { id: 'purposes', title: '3. Цели обработки', paragraphs: ['Данные используются для авторизации, синхронизации, расчёта расходов, предоставления доступа выбранным участникам, поддержки, надёжности и предотвращения злоупотреблений.'] },
      { id: 'sharing', title: '4. Передача данных и поставщики услуг', paragraphs: ['FairShare использует инфраструктурные сервисы и распознавание изображений, в том числе Supabase и поставщика OCR. Данные, которыми вы делитесь, могут быть доступны участникам или получателям ссылки в пределах разрешений.', 'Не вводите банковский пароль в FairShare. Переводы и платежи по QR выполняются выбранным вами внешним банковским сервисом.'] },
      { id: 'retention', title: '5. Хранение и защита', paragraphs: ['Данные аккаунта и счетов могут храниться для истории и синхронизации. Сроки зависят от типа данных и технических требований; обращения об исправлении и удалении рассматриваются согласно применимым правилам.', 'Используются механизмы разграничения доступа и защищённые соединения, но абсолютную безопасность онлайн-сервиса гарантировать нельзя.'] },
      { id: 'choices', title: '6. Ваши возможности', paragraphs: ['Часть данных профиля и счетов можно редактировать самостоятельно. По вопросам доступа, исправления или удаления остальных данных обращайтесь в поддержку.'] },
      { id: 'updates', title: '7. Изменения и связь', paragraphs: ['Политика может меняться по мере развития сервиса. Актуальная версия публикуется в приложении. По вопросам обработки данных пишите в поддержку.'] },
    ] },
    termsDoc: { title: 'Условия использования', summary: 'Основные правила прозрачного и безопасного использования FairShare.', sections: [
      { id: 'service', title: '1. Назначение сервиса', paragraphs: ['FairShare помогает учитывать чеки, распознавать позиции с помощью ИИ, распределять расходы, сохранять историю и показывать данные для самостоятельных расчётов между участниками.', 'FairShare не является банком или платёжным посредником. Реальные переводы выполняются через выбранные пользователями сервисы.'] },
      { id: 'account', title: '2. Аккаунт и ответственность', paragraphs: ['Указывайте корректные данные, защищайте доступ к аккаунту и используйте только информацию, которой вправе распоряжаться. Не нарушайте права и конфиденциальность других лиц.'] },
      { id: 'accuracy', title: '3. Проверка чеков', paragraphs: ['ИИ может ошибаться. Перед запросом оплаты проверьте позиции, количество, цены, налоги, сборы и участников.', 'Расчёты и статусы подтверждения основаны на данных приложения, а не на проверке банковской транзакции.'] },
      { id: 'collaboration', title: '4. Совместное использование', paragraphs: ['Получатели ссылок и участники групп могут видеть информацию согласно предоставленным правам. Проверяйте состав данных перед отправкой и не используйте сервис для мошенничества или преследования.'] },
      { id: 'availability', title: '5. Доступность', paragraphs: ['Некоторые функции зависят от интернета, учётной записи или сторонних сервисов. Функции могут изменяться либо временно отключаться для обслуживания и обеспечения безопасности.'] },
      { id: 'external', title: '6. Внешние платежи', paragraphs: ['При использовании VietQR, СБП и банковских приложений ознакомьтесь с правилами провайдера и проверьте реквизиты и сумму перед переводом.'] },
      { id: 'changes', title: '7. Изменения и контакты', paragraphs: ['Условия могут обновляться при изменении сервиса или требований. По вопросам использования обращайтесь в поддержку.'] },
    ] },
  },
  zh: {
    eyebrow: 'FAIRSHARE / 法律信息', back: '关于 FairShare', updated: '更新于 2026年11月27日', toc: '本文目录',
    contactLabel: '需要更多帮助？', contact: '联系支持团队', note: 'FairShare 用于记录和分摊费用；实际转账在应用外完成。',
    privacy: '隐私政策', terms: '服务条款', home: '返回首页',
    privacyDoc: { title: '隐私政策', summary: '了解在注册、扫描小票、分摊费用和协作时，FairShare 如何处理信息。', sections: [
      { id: 'scope', title: '1. 适用范围', paragraphs: ['本政策说明 FairShare 应用内的数据处理方式。银行和外部付款服务适用各自的隐私政策。'] },
      { id: 'data', title: '2. 处理的信息', paragraphs: ['根据使用方式，可能处理邮箱、显示名称、用户名、头像、好友、群组、账单、分摊记录、转账确认和支持请求。', '上传的小票图片会发送至识别服务以提取条目和价格。用户可以检查和更正结果。'] },
      { id: 'purposes', title: '3. 使用目的', paragraphs: ['信息用于账户登录、数据同步、费用计算、向指定成员共享、客户支持、服务稳定性及防止滥用。'] },
      { id: 'sharing', title: '4. 数据共享与服务提供商', paragraphs: ['FairShare 使用基础设施和图像识别服务，包括 Supabase 和 OCR 服务商。用户主动分享的信息可能在账单权限范围内被成员或链接接收者查看。', '请勿向 FairShare 提供银行密码。二维码和转账由您选择的外部银行服务处理。'] },
      { id: 'retention', title: '5. 保存与保护', paragraphs: ['账户和账单数据可能为历史记录及同步而保存。具体保存时间取决于数据类型和服务需求；更正或删除请求将根据适用规定处理。', '应用采用访问控制和适当的安全连接，但任何在线服务都无法保证绝对安全。'] },
      { id: 'choices', title: '6. 您的选择', paragraphs: ['您可以在应用中管理部分个人资料及账单。如需访问、更正或删除其他信息，可联系支持团队。'] },
      { id: 'updates', title: '7. 更新与联系', paragraphs: ['随着产品及数据处理方式变化，本政策可能更新；当前版本将在应用中提供。如有隐私问题，请联系支持团队。'] },
    ] },
    termsDoc: { title: '服务条款', summary: '帮助大家安全、透明地使用 FairShare 的基本规则。', sections: [
      { id: 'service', title: '1. 服务内容', paragraphs: ['FairShare 帮助记录小票、使用 AI 识别内容、分摊费用、保存历史并展示结算信息。', 'FairShare 不是银行或转账服务。实际转账通过用户选择的外部支付服务完成。'] },
      { id: 'account', title: '2. 账户与责任', paragraphs: ['请提供适当的信息，保护账户安全，并仅上传或分享您有权使用的数据。不得滥用服务或侵害他人隐私。'] },
      { id: 'accuracy', title: '3. 检查账单', paragraphs: ['AI 识别可能不准确。请求他人付款前，请检查商品、数量、金额、税费及分摊对象。', '转账建议与确认状态来自应用内记录，并不代表银行已核实交易。'] },
      { id: 'collaboration', title: '4. 分享与协作', paragraphs: ['链接接收者和群组成员可按授权查看信息。分享前请检查个人数据，并勿用于欺诈或骚扰。'] },
      { id: 'availability', title: '5. 服务可用性', paragraphs: ['部分功能依赖网络、账户或第三方服务。为维护稳定与安全，功能可能调整或暂时中断。'] },
      { id: 'external', title: '6. 第三方支付', paragraphs: ['使用 VietQR、СБП 或银行服务时，请阅读服务条款并在转账前核对收款人与金额。'] },
      { id: 'changes', title: '7. 变更与联系', paragraphs: ['服务条款可能随着产品或法规要求调整。如有疑问，请联系支持团队。'] },
    ] },
  },
};

export function LegalPage({ kind }: { kind: LegalKind }) {
  const { locale } = useLocale();
  const theme = useBillStore((state) => state.theme);
  // Public direct links still work. Switching legal tabs is local React state,
  // so the app/session does not initialize again on each click.
  const [activeKind, setActiveKind] = useState<LegalKind>(kind);
  useEffect(() => { document.documentElement.classList.toggle('dark', theme === 'dark'); }, [theme]);
  useEffect(() => {
    const onHistoryNavigation = () => {
      const path = window.location.pathname.replace(/\/+$/, '');
      if (path === '/privacy' || path === '/terms') {
        setActiveKind(path === '/privacy' ? 'privacy' : 'terms');
      } else {
        // Back to a route outside the legal page: let the top-level app load it.
        window.location.assign(window.location.href);
      }
    };
    window.addEventListener('popstate', onHistoryNavigation);
    return () => window.removeEventListener('popstate', onHistoryNavigation);
  }, []);
  const selectDocument = (event: MouseEvent<HTMLAnchorElement>, next: LegalKind) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (next === activeKind) return;
    window.history.pushState(null, '', `/${next}`);
    setActiveKind(next);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };
  const copy = COPY[locale] ?? COPY.en;
  const doc = activeKind === 'privacy' ? copy.privacyDoc : copy.termsDoc;
  useEffect(() => {
    document.title = `${doc.title} · FairShare`;
    return () => { document.title = 'FairShare'; };
  }, [doc.title]);

  return (
    <div className="fairshare-legal-page">
      <header className="fairshare-legal-header">
        <a href="/" className="fairshare-legal-brand" aria-label={copy.home}>
          <FairShareBrandMark decorative size={32} /><span>FairShare</span>
        </a>
        <a href="/" className="fairshare-legal-back"><ArrowLeft size={17} /> {copy.back}</a>
      </header>
      <main className="fairshare-legal-shell">
        <div className="fairshare-legal-intro">
          <span className="fairshare-legal-eyebrow"><FileText size={14} /> {copy.eyebrow}</span>
          <h1>{doc.title}</h1>
          <p>{doc.summary}</p>
          <span className="fairshare-legal-updated">{copy.updated}</span>
        </div>
        <div className="fairshare-legal-tabs" aria-label={copy.eyebrow}>
          <a href="/privacy" onClick={event => selectDocument(event, 'privacy')} aria-current={activeKind === 'privacy' ? 'page' : undefined}><LockKeyhole size={17} /> {copy.privacy}</a>
          <a href="/terms" onClick={event => selectDocument(event, 'terms')} aria-current={activeKind === 'terms' ? 'page' : undefined}><FileText size={17} /> {copy.terms}</a>
        </div>
        <div className="fairshare-legal-grid">
          <nav className="fairshare-legal-toc" aria-label={copy.toc}>
            <h2>{copy.toc}</h2>
            {doc.sections.map(section => <a href={`#${section.id}`} key={section.id}>{section.title}</a>)}
          </nav>
          <article className="fairshare-legal-article">
            {doc.sections.map(section => (
              <section id={section.id} key={section.id}>
                <h2>{section.title}</h2>
                {section.paragraphs.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
                {section.bullets && <ul>{section.bullets.map(bullet => <li key={bullet}>{bullet}</li>)}</ul>}
              </section>
            ))}
            <aside className="fairshare-legal-note"><ShieldCheck size={21}/><p>{copy.note}</p></aside>
            <div className="fairshare-legal-contact"><div><strong>{copy.contactLabel}</strong><p><Mail size={15}/> {CONTACT}</p></div><a href={`mailto:${CONTACT}`}>{copy.contact} <ArrowUpRight size={17}/></a></div>
          </article>
        </div>
      </main>
      <footer className="fairshare-legal-footer"><span>© 2026 FairShare</span><a href="/">{copy.home}</a></footer>
    </div>
  );
}
