import { ArrowRight, Check, CheckCircle2, Home, UtensilsCrossed, BriefcaseBusiness } from 'lucide-react';
import type { Locale } from '../../hooks/useLocale';
import { FairShareBrandMark } from '../ui/FairShareBrandMark';
import './LandingDesktopFigma.css';

type LandingDesktopProps = {
  locale: Locale;
  onStart: () => void;
  onTryGuest?: () => void;
  onNavigate: (id: string) => void;
};

const WORDING = {
  vi: {
    eyebrow: 'CÙNG VUI HƠN · CHIA TIỀN RÕ HƠN',
    headline1: 'Vui hết mình.', headline2: 'Chia tiền công bằng.',
    subtitle: 'Quét hóa đơn, chia từng món và quyết toán minh bạch — để cuộc vui không phải lo chuyện tính tiền.',
    start: 'Chia bill ngay', learn: 'Xem cách hoạt động', try: 'Dùng thử không cần tài khoản',
    reassurance: 'Dành cho những lần tụ họp · Việt · Anh · Nga · Trung',
    weekend: 'Chuyến đi cuối tuần', sample: 'TỔNG NHÓM · VÍ DỤ', expenses: '4 khoản · 4 người', itemized: 'CÁC KHOẢN CHI',
    demoNote: 'Dữ liệu minh họa · Không xử lý thanh toán', payment: 'THANH TOÁN · VÍ DỤ', reported: 'Đã báo · Chưa xác nhận',
    sectionEyebrow: 'MỘT ỨNG DỤNG · CHIA TIỀN RÕ RÀNG', featuresTitle: 'Mọi thứ bạn cần để chia tiền công bằng.',
    step1Tag: '01 / QUÉT & KIỂM TRA', step1Title: 'Hóa đơn được tách thành từng món.', step1Description: 'Quét, kiểm tra và sửa từng dòng trước khi chia.',
    step2Tag: '02 / CHIA CÙNG NHAU', step2Title: 'Công bằng theo từng món.', step2Description: 'Chỉ tính tiền cho những ai được chọn.',
    step3Tag: '03 / QUYẾT TOÁN', step3Title: 'Rõ ràng khi chuyển khoản.', step3Description: 'Đã báo chuyển khoản vẫn cần xác nhận.',
    useEyebrow: 'DÀNH CHO CUỘC SỐNG THẬT', useTitle: 'Từ bữa tối đến những chuyến đi cùng nhau.',
    use1: 'Ăn uống với bạn bè', use1Desc: 'Chỉ trả cho những gì bạn dùng.',
    use2: 'Đi chơi cuối tuần', use2Desc: 'Một chuyến đi, mọi khoản đều được theo dõi.',
    use3: 'Chi tiêu chung hằng ngày', use3Desc: 'Cùng quản lý các khoản chung rõ ràng.',
    faqTitle: 'Câu hỏi thường gặp',
    questions: [
      ['Bạn bè có cần tạo tài khoản không?', 'Không nhất thiết. Bạn có thể thêm khách để chia chi phí; tài khoản giúp đồng bộ, chia sẻ và quản lý lâu dài.'],
      ['FairShare có tự chuyển tiền không?', 'Không. FairShare ghi lại khoản chi và gợi ý chuyển khoản. Việc chuyển tiền thực hiện trong ứng dụng ngân hàng.'],
      ['Tôi có thể kiểm tra kết quả quét hóa đơn không?', 'Có. Bạn có thể kiểm tra và sửa từng món trước khi xác nhận.'],
    ],
    finalTitle: 'Chia tiền dễ. Giữ cuộc vui trọn vẹn.', finalDescription: 'Giữ lại kỷ niệm, không giữ lại những phép tính khó xử.', finalButton: 'Bắt đầu miễn phí',
    finalMeta: 'QUÉT HÓA ĐƠN · CHIA THEO MÓN · KIỂM TRA THANH TOÁN', legal: 'FairShare chỉ ghi lại chi phí. Tiền vẫn ở ứng dụng ngân hàng của bạn.',
    privacy: 'Chính sách bảo mật', terms: 'Điều khoản dịch vụ', faq: 'Hỏi đáp', features: 'Tính năng', how: 'Cách hoạt động', help: 'Hỗ trợ',
  },
  en: {
    eyebrow: 'SHARED MOMENTS. CLEARER SPLITS.', headline1: 'Split the fun.', headline2: 'Not the friendship.',
    subtitle: 'Scan receipts, assign each item, and settle clearly — without awkward math.',
    start: 'Start splitting', learn: 'See how it works', try: 'Try without an account',
    reassurance: 'Built for shared moments · Vietnamese, English, Russian, Chinese',
    weekend: 'Weekend away', sample: 'GROUP TOTAL · EXAMPLE', expenses: '4 expenses · 4 friends', itemized: 'ITEMIZED EXPENSES',
    demoNote: 'Example only · No payment processed', payment: 'PAYMENT STATUS · SAMPLE', reported: 'Reported · Not confirmed',
    sectionEyebrow: 'ONE APP · CLEARER SPLITS', featuresTitle: 'Everything you need for a fairer split.',
    step1Tag: '01 / SCAN SMARTER', step1Title: 'A receipt becomes a clear split.', step1Description: 'Scan, inspect and correct every item before sharing.',
    step2Tag: '02 / SPLIT TOGETHER', step2Title: 'Fair, item-by-item.', step2Description: 'Only the people who shared it pay.',
    step3Tag: '03 / SETTLE CLEARLY', step3Title: 'No guesswork at the end.', step3Description: 'Payment reports stay separate from confirmations.',
    useEyebrow: 'MADE FOR REAL LIFE', useTitle: 'From dinner tables to weekend getaways.',
    use1: 'Dinner with friends', use1Desc: 'Only pay for what you had.',
    use2: 'Weekend getaways', use2Desc: 'One trip, every expense tracked.',
    use3: 'Shared everyday costs', use3Desc: 'Keep household costs clear.',
    faqTitle: 'Frequently asked questions',
    questions: [
      ['Does everyone need an account?', 'No. Guests can be added to a split; accounts help with syncing and sharing.'],
      ['Does FairShare transfer money?', 'No. It records costs and suggests settlements; transfers happen in your banking app.'],
      ['Can I correct scanned items?', 'Yes. Check and edit every scanned line before confirming.'],
    ],
    finalTitle: 'Make every split feel easy.', finalDescription: 'Keep the memories. Leave the awkward math behind.', finalButton: 'Get started free',
    finalMeta: 'SCAN RECEIPTS · SPLIT BY ITEM · REVIEW BALANCES', legal: 'FairShare helps record expenses. Money stays with your bank.',
    privacy: 'Privacy', terms: 'Terms', faq: 'FAQ', features: 'Features', how: 'How it works', help: 'Help',
  },
  ru: {
    eyebrow: 'ОБЩИЕ МОМЕНТЫ · ЧЕСТНЫЙ РАСЧЁТ', headline1: 'Отдыхайте вместе.', headline2: 'Делите счёт легко.',
    subtitle: 'Сканируйте чеки, распределяйте позиции и рассчитывайтесь без неловких подсчётов.',
    start: 'Разделить счёт', learn: 'Как это работает', try: 'Попробовать без регистрации',
    reassurance: 'Для общих моментов · Вьетнамский, английский, русский, китайский',
    weekend: 'Поездка на выходных', sample: 'СУММА ГРУППЫ · ПРИМЕР', expenses: '4 расхода · 4 человека', itemized: 'СПИСОК РАСХОДОВ',
    demoNote: 'Пример · Платежи не проводятся', payment: 'СТАТУС · ПРИМЕР', reported: 'Отмечен · Не подтверждён',
    sectionEyebrow: 'ОДНО ПРИЛОЖЕНИЕ · ЧЕСТНЫЙ РАСЧЁТ', featuresTitle: 'Всё для прозрачного разделения расходов.',
    step1Tag: '01 / СКАНИРОВАНИЕ', step1Title: 'Чек становится списком.', step1Description: 'Проверьте и исправьте позиции перед делением.',
    step2Tag: '02 / РАЗДЕЛЕНИЕ', step2Title: 'Честно, по позициям.', step2Description: 'Платят только те, кто участвовал.',
    step3Tag: '03 / РАСЧЁТ', step3Title: 'Всё ясно до последнего рубля.', step3Description: 'Сообщение о переводе ещё не подтверждение.',
    useEyebrow: 'ДЛЯ РЕАЛЬНОЙ ЖИЗНИ', useTitle: 'От ужина до поездки с друзьями.',
    use1: 'Ужин с друзьями', use1Desc: 'Платите только за свою часть.',
    use2: 'Поездка на выходных', use2Desc: 'Все расходы в одном месте.',
    use3: 'Общие бытовые расходы', use3Desc: 'Прозрачные совместные траты.',
    faqTitle: 'Частые вопросы',
    questions: [
      ['Всем нужен аккаунт?', 'Нет. Можно добавить гостя; аккаунт нужен для синхронизации и совместного доступа.'],
      ['FairShare переводит деньги?', 'Нет. Переводы выполняются в банковском приложении.'],
      ['Можно исправить распознанный чек?', 'Да. Проверьте и исправьте позиции перед подтверждением.'],
    ],
    finalTitle: 'Делить расходы стало проще.', finalDescription: 'Сохраняйте впечатления, а не сложные расчёты.', finalButton: 'Начать бесплатно',
    finalMeta: 'СКАНИРОВАНИЕ · ДЕЛЕНИЕ ПО ПОЗИЦИЯМ · ПРОВЕРКА ПЕРЕВОДОВ', legal: 'Деньги остаются в вашем банковском приложении.',
    privacy: 'Конфиденциальность', terms: 'Условия', faq: 'Вопросы', features: 'Возможности', how: 'Как работает', help: 'Поддержка',
  },
  zh: {
    eyebrow: '共享快乐 · 清晰分摊', headline1: '尽情相聚。', headline2: '轻松分账。',
    subtitle: '扫描收据、逐项分摊并清晰结算，让聚会远离算账烦恼。',
    start: '立即分账', learn: '了解使用方式', try: '无需注册体验',
    reassurance: '为共享时光打造 · 越南语、英语、俄语、中文',
    weekend: '周末出游', sample: '小组总额 · 示例', expenses: '4 笔费用 · 4 人', itemized: '费用明细',
    demoNote: '仅供演示 · 不会处理付款', payment: '付款状态 · 示例', reported: '已报告 · 未确认',
    sectionEyebrow: '一个应用 · 清楚分摊', featuresTitle: '公平分账，所需尽在这里。',
    step1Tag: '01 / 扫描与检查', step1Title: '收据变成明细。', step1Description: '分账之前检查并修改每一项。',
    step2Tag: '02 / 共同分摊', step2Title: '按项目公平分摊。', step2Description: '只有参与的人需要付款。',
    step3Tag: '03 / 清晰结算', step3Title: '结算不再难。', step3Description: '报告转账不等于已确认。',
    useEyebrow: '为真实生活打造', useTitle: '从朋友聚餐到周末旅行。',
    use1: '朋友聚餐', use1Desc: '只为自己吃的付款。',
    use2: '周末旅行', use2Desc: '所有费用集中记录。',
    use3: '日常共同开销', use3Desc: '让共同支出一目了然。',
    faqTitle: '常见问题',
    questions: [
      ['每个人都需要账户吗？', '不需要。可以添加访客；账户可用于同步和分享。'],
      ['FairShare 可以直接转账吗？', '不可以。转账在银行应用中完成。'],
      ['扫描结果可以修改吗？', '可以。确认前可检查并编辑每项费用。'],
    ],
    finalTitle: '让每次分账都很简单。', finalDescription: '留下美好回忆，告别尴尬算账。', finalButton: '免费开始',
    finalMeta: '扫描收据 · 按项目分摊 · 核对结算', legal: '钱仍保存在您的银行账户中。',
    privacy: '隐私政策', terms: '服务条款', faq: '常见问题', features: '功能', how: '使用方式', help: '帮助',
  },
} as const;

const SAMPLE_AMOUNTS = ['$86.00', '$48.00', '$32.00', '$16.00'];
const SAMPLE_NAMES = ['Dinner at Lilia', 'Lunch', 'Taxi', 'Coffee'];

export function LandingDesktopFigma({ locale, onStart, onTryGuest, onNavigate }: LandingDesktopProps) {
  const t = WORDING[locale] ?? WORDING.vi;

  const scroll = (id: string) => onNavigate(id);
  return (
    <main className="fs-desktop-landing">
      <section className="fs-dl-hero" aria-labelledby="fs-dl-hero-title">
        <div className="fs-dl-shell fs-dl-hero-grid">
          <div className="fs-dl-hero-copy">
            <span className="fs-dl-eyebrow fs-dl-eyebrow-pill">{t.eyebrow}</span>
            <h1 id="fs-dl-hero-title">{t.headline1}<span>{t.headline2}</span></h1>
            <p>{t.subtitle}</p>
            <div className="fs-dl-hero-actions">
              <button type="button" className="fs-dl-btn fs-dl-btn-primary" onClick={onStart}>{t.start}</button>
              <button type="button" className="fs-dl-btn fs-dl-btn-secondary" onClick={() => scroll('how-it-works')}>{t.learn}</button>
              {onTryGuest && <button type="button" className="fs-dl-btn fs-dl-btn-text" onClick={onTryGuest}>{t.try}</button>}
            </div>
            <div className="fs-dl-assurance"><span aria-hidden="true" />{t.reassurance}</div>
          </div>
          <div className="fs-dl-hero-visual" role="img" aria-label={`${t.weekend}: $182.00 — ${t.demoNote}`}>
            <div className="fs-dl-preview">
              <div className="fs-dl-preview-title"><FairShareBrandMark size={20} decorative/><strong>{t.weekend}</strong></div>
              <div className="fs-dl-preview-total"><small>{t.sample}</small><strong>$182.00</strong><span>{t.expenses}</span><div className="fs-dl-avatar-stack"><b>AL</b><b>MI</b><b>YO</b></div></div>
              <div className="fs-dl-preview-section">{t.itemized}</div>
              {SAMPLE_NAMES.map((name,i)=><div className="fs-dl-preview-item" key={name}><span>{i+1}</span><p>{name}</p><strong>{SAMPLE_AMOUNTS[i]}</strong></div>)}
              <small className="fs-dl-preview-note">{t.demoNote}</small>
            </div>
            <div className="fs-dl-pip"><img src="/mascots/pip-home-light.png" alt=""/></div>
            <div className="fs-dl-payment"><small>{t.payment}</small><strong>{t.reported}</strong></div>
          </div>
        </div>
      </section>

      <section className="fs-dl-feature-section fs-dl-shell" id="how-it-works" aria-labelledby="fs-dl-features-title">
        <span className="fs-dl-eyebrow">{t.sectionEyebrow}</span>
        <h2 id="fs-dl-features-title">{t.featuresTitle}</h2>
        <div className="fs-dl-feature-grid" id="features">
          <article className="fs-dl-feature fs-dl-feature-main"><span className="fs-dl-feature-tag">{t.step1Tag}</span><div><h3>{t.step1Title}</h3><p>{t.step1Description}</p></div><div className="fs-dl-receipt-icon" aria-hidden="true"><span className="fs-dl-receipt-lines"><i/><i/><i/><i/></span><CheckCircle2 size={26}/></div></article>
          <article className="fs-dl-feature"><span className="fs-dl-feature-tag">{t.step2Tag}</span><div className="fs-dl-bubble-row" aria-hidden="true"><b>AL</b><b>MI</b><b>YO</b></div><h3>{t.step2Title}</h3><p>{t.step2Description}</p></article>
          <article className="fs-dl-feature fs-dl-feature-green"><span className="fs-dl-feature-tag">{t.step3Tag}</span><div className="fs-dl-check-art" aria-hidden="true"><Check size={27}/><span/><span/></div><h3>{t.step3Title}</h3><p>{t.step3Description}</p></article>
        </div>
      </section>

      <section id="audience" className="fs-dl-uses fs-dl-shell" aria-labelledby="fs-dl-uses-title">
        <span className="fs-dl-eyebrow">{t.useEyebrow}</span>
        <h2 id="fs-dl-uses-title">{t.useTitle}</h2>
        <div className="fs-dl-use-grid">
          {[{ title:t.use1,description:t.use1Desc,icon:<UtensilsCrossed/> },{title:t.use2,description:t.use2Desc,icon:<BriefcaseBusiness/>},{title:t.use3,description:t.use3Desc,icon:<Home/>}].map((item,i)=><article key={item.title} className={`fs-dl-use fs-dl-use-${i}`}><div aria-hidden="true">{item.icon}</div><span><strong>{item.title}</strong><small>{item.description}</small></span></article>)}
        </div>
      </section>

      <section className="fs-dl-final fs-dl-shell" aria-labelledby="fs-dl-final-title">
        <div className="fs-dl-final-panel"><div><h2 id="fs-dl-final-title">{t.finalTitle}</h2><p>{t.finalDescription}</p><small>{t.finalMeta}</small></div><img src="/mascots/pip-home-light.png" alt=""/><button type="button" onClick={onStart}>{t.finalButton}<ArrowRight size={17} aria-hidden="true"/></button></div>
        <p className="fs-dl-legal">{t.legal}</p>
      </section>

      <footer className="fs-dl-footer"><div className="fs-dl-shell fs-dl-footer-inner"><div className="fs-dl-footer-brand"><FairShareBrandMark decorative size={24}/><strong>FairShare</strong><small>© 2026</small></div><nav aria-label="Footer"><button type="button" onClick={()=>scroll('features')}>{t.features}</button><button type="button" onClick={()=>scroll('how-it-works')}>{t.how}</button><a href="/privacy">{t.privacy}</a><a href="/terms">{t.terms}</a></nav></div></footer>
    </main>
  );
}
