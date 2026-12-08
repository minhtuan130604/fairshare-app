import { useState, useEffect, useCallback, useRef, type FormEvent } from 'react';
import { MessageSquareText, X, Star, Send, RefreshCw, MessageCircle, ChevronDown, ChevronUp, ArrowLeft, Bug } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { captureIdentitySession } from '../../lib/accountIdentity';
import { useAuthStore } from '../../store/useAuthStore';
import { useProfileStore } from '../../store/useProfileStore';
import { useLocale, t } from '../../hooks/useLocale';
import { PipCoverageArt } from '../ui/PipCoverageArt';
import { SUPPORT_FAQ } from './supportFaq';
import './SupportFullPage.css';

type MessageType = 'support' | 'feedback' | 'bug';

interface SupportHistoryItem {
  id: string;
  type: MessageType;
  message: string;
  admin_reply: string | null;
  created_at: string;
}

interface SupportWidgetProps {
  isOpenExternal?: boolean;
  onCloseExternal?: () => void;
}

export function SupportWidget({ isOpenExternal, onCloseExternal }: SupportWidgetProps) {
  const { user } = useAuthStore();
  const { profile } = useProfileStore();
  const { locale } = useLocale();

  const [isOpen, setIsOpen] = useState(false);
  const [type, setType] = useState<MessageType>('support');
  const [message, setMessage] = useState('');
  const [rating, setRating] = useState<number>(0);
  const [activeFaq, setActiveFaq] = useState<number | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedMessage, setSubmittedMessage] = useState('');
  const userId = user?.id;
  const [history, setHistory] = useState<{ owner: string; type: MessageType; items: SupportHistoryItem[] } | null>(null);
  const historyRequest = useRef(0);
  const [historyRevision, setHistoryRevision] = useState(0);

  // Đồng bộ trạng thái mở từ props bên ngoài (nếu có)
  useEffect(() => {
    if (isOpenExternal !== undefined) {
      setIsOpen(isOpenExternal);
    }
  }, [isOpenExternal]);

  useEffect(() => {
    if (!isOpen) return;
    const onEscape = (event: KeyboardEvent) => {if(event.key === 'Escape') {setIsOpen(false);onCloseExternal?.();}};
    document.addEventListener('keydown',onEscape);
    return () => document.removeEventListener('keydown',onEscape);
  }, [isOpen, onCloseExternal]);

  const handleClose = () => {
    setIsOpen(false);
    if (onCloseExternal) onCloseExternal();
  };

  const loadHistory = useCallback(async () => {
    const client = supabase;
    const session = captureIdentitySession();
    if (!userId || !client || session.owner !== userId) return;
    const request = ++historyRequest.current;
    try {
      const { data, error } = await client
        .from('support_messages')
        .select('id, type, message, admin_reply, created_at')
        .eq('user_id', userId)
        .eq('type', type)
        .order('created_at', { ascending: false })
        .limit(5);
      if (!error && data && session.current() && request === historyRequest.current) {
        setHistory({ owner: userId, type, items: data as SupportHistoryItem[] });
      }
    } catch (err) {
      console.error('Unable to load support history:', err);
    }
  }, [type, userId]);

  useEffect(() => {
    if (isOpen) void loadHistory();
  }, [isOpen, loadHistory, historyRevision]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if ((!message.trim() && (type !== 'feedback' || rating === 0)) || !supabase) return;

    setIsSubmitting(true);
    setSubmittedMessage('');

    try {
      const { error } = await supabase.from('support_messages').insert({
        user_id: user?.id || null,
        user_email: user?.email || 'guest',
        user_name: profile?.display_name || user?.user_metadata?.display_name || 'Guest User',
        type,
        message: message.trim() || `Rating: ${rating}/5`,
        rating: type === 'feedback' ? rating : null,
        status: 'pending',
      });

      if (error) throw error;

      setMessage('');
      setSubmittedMessage(t('feedbackSuccess', locale) || 'Message sent successfully!');
      setHistoryRevision(revision => revision + 1);
      setTimeout(() => setSubmittedMessage(''), 4500);
    } catch {
      setSubmittedMessage(t('saveError', locale) || 'Failed to send message.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const copy = {
    vi: {eyebrow:'FAIRSHARE / LUÔN SẴN SÀNG GIÚP ĐỠ', title:'Trợ giúp & Hỗ trợ', sub:'Tìm câu trả lời hoặc gửi tin nhắn cho chúng tớ.',help:'Trợ giúp',rate:'Đánh giá ứng dụng',hand:'Cần giúp gì? Có Pip đây!',handSub:'Giải đáp nhanh và luôn sẵn sàng lắng nghe.',quick:'Câu hỏi thường gặp',quickSub:'Chọn một câu hỏi để xem câu trả lời',feedback:'Ý kiến của cậu rất quan trọng',how:'FairShare thế nào rồi?',feedbackSub:'Đánh giá giúp FairShare ngày càng tốt hơn.',rating:'ĐÁNH GIÁ TRẢI NGHIỆM',more:'CHIA SẺ THÊM (KHÔNG BẮT BUỘC)',bug:'Báo lỗi',send:'Gửi phản hồi',msg:'Gửi câu hỏi cho chúng tớ', questions:[['Quét hóa đơn hoạt động thế nào?','Chụp hoặc tải ảnh rõ nét. AI sẽ đọc từng món và giá. Cậu kiểm tra và sửa trước khi thêm vào hóa đơn.'],['Nếu quét bị lỗi thì sao?','Cậu có thể thử ảnh khác, quét lại hoặc nhập món thủ công.'],['Các khoản chi được chia thế nào?','Gán thành viên cho từng món hoặc chia đều theo món. Thuế và phí được tính cùng phần chi phí.'],['Xác nhận thanh toán ra sao?','Người chuyển báo đã thanh toán; người nhận kiểm tra ngoài ứng dụng rồi xác nhận.'],['Tôi có sửa hóa đơn được chia sẻ không?','Quyền chỉnh sửa tùy thuộc người sở hữu hóa đơn; hóa đơn được nhận có thể chỉ xem.']]},
    en: {eyebrow:'FAIRSHARE / WE’RE HERE TO HELP',title:'Help & Support',sub:'Find answers or send us a message.',help:'Get help',rate:'Rate the app',hand:'Need a hand? Pip is here!',handSub:'Quick answers and a friendly place to ask for help.',quick:'Quick answers',quickSub:'Choose a question to expand',feedback:'YOUR FEEDBACK MATTERS',how:'How’s FairShare doing?',feedbackSub:'Your feedback helps make FairShare better for everyone.',rating:'RATE YOUR EXPERIENCE',more:'TELL US MORE (OPTIONAL)',bug:'Report a bug',send:'Send feedback',msg:'Send us a question',questions:[['How does receipt scanning work?','Take or upload a clear photo. FairShare reads items and prices, then lets you review and fix any mistakes before adding them to the bill.'],['What if the scan fails?','Try another image, scan again, or enter items manually.'],['How are expenses divided?','Assign members to each item or split an item evenly. Taxes and fees are included in the calculation.'],['How are payments confirmed?','The sender reports a transfer; the recipient checks their bank and confirms receipt.'],['Can I edit a bill shared with me?','Depending on permissions, received bills may be view-only.']]},
    ru: {eyebrow:'FAIRSHARE / МЫ РЯДОМ',title:'Помощь и поддержка',sub:'Найдите ответ или отправьте сообщение.',help:'Помощь',rate:'Оценить приложение',hand:'Нужна помощь? Пип рядом!',handSub:'Быстрые ответы и помощь по приложению.',quick:'Частые вопросы',quickSub:'Нажмите на вопрос, чтобы увидеть ответ',feedback:'ВАШ ОТЗЫВ ВАЖЕН',how:'Как вам FairShare?',feedbackSub:'Ваш отзыв помогает улучшить FairShare.',rating:'ОЦЕНИТЕ ПРИЛОЖЕНИЕ',more:'ДОПОЛНИТЕЛЬНЫЙ ОТЗЫВ',bug:'Сообщить об ошибке',send:'Отправить отзыв',msg:'Задать вопрос',questions:[['Как работает сканирование чека?','Сделайте чёткое фото. FairShare распознает позиции и цены, а вы проверите их перед добавлением.'],['Что делать, если сканирование не удалось?','Попробуйте другое фото или добавьте позиции вручную.'],['Как делятся расходы?','Назначьте участников для каждой позиции или разделите её поровну.'],['Как подтвердить перевод?','Отправитель отмечает перевод, а получатель проверяет банк и подтверждает получение.'],['Можно ли изменить полученный счёт?','Доступ зависит от прав; полученные счета могут быть только для просмотра.']]},
    zh: {eyebrow:'FAIRSHARE / 随时为您提供帮助',title:'帮助与支持',sub:'查找答案或给我们留言。',help:'获取帮助',rate:'评价应用',hand:'需要帮忙？Pip 在这里！',handSub:'快速解答，随时为您提供支持。',quick:'常见问题',quickSub:'点击问题展开答案',feedback:'您的反馈很重要',how:'FairShare 使用体验如何？',feedbackSub:'您的意见帮助 FairShare 变得更好。',rating:'评价体验',more:'更多反馈（选填）',bug:'报告问题',send:'提交反馈',msg:'发送问题',questions:[['如何扫描收据？','拍摄或上传清晰照片，检查 AI 识别的商品和价格后再添加。'],['扫描失败怎么办？','换一张照片、重试或手动输入。'],['费用如何分摊？','为商品分配成员，也可以平均分摊。'],['如何确认付款？','付款人报告转账，收款人核对银行后确认。'],['能编辑别人分享的账单吗？','取决于权限，收到的账单可能仅可查看。']]},
  }[locale] ?? undefined;
  const historyCopy = {
    vi: { title: 'Lịch sử yêu cầu', reply: 'Phản hồi từ bộ phận hỗ trợ', waiting: 'Chưa có phản hồi' },
    en: { title: 'Request history', reply: 'Support reply', waiting: 'No reply yet' },
    ru: { title: 'История обращений', reply: 'Ответ поддержки', waiting: 'Ответа пока нет' },
    zh: { title: '请求记录', reply: '支持回复', waiting: '暂无回复' },
  }[locale];
  const visibleHistory = history?.owner === userId && history?.type === type ? history?.items ?? [] : [];
  const historyDate = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
  const faq = SUPPORT_FAQ[locale as keyof typeof SUPPORT_FAQ] ?? SUPPORT_FAQ.vi;
  const ui = copy ?? {
    eyebrow:'FAIRSHARE',title:'Help & Support',sub:'Find answers',help:'Get help',rate:'Rate the app',hand:'Pip is here!',handSub:'We can help',quick:'Quick answers',quickSub:'Tap to expand',feedback:'YOUR FEEDBACK MATTERS',how:'How is FairShare?',feedbackSub:'Tell us what you think',rating:'RATE YOUR EXPERIENCE',more:'TELL US MORE',bug:'Report a bug',send:'Send',msg:'Send a question',questions:[] as string[][]
  };
  return (
    <div className="support-widget">
      <button type="button" className="support-launcher" onClick={() => setIsOpen(true)} aria-label={ui.title} aria-expanded={isOpen}>
        <MessageSquareText size={22} />
      </button>
      {isOpen && (
        <div className="fs-support-overlay" role="presentation" onMouseDown={(event) => {if(event.target === event.currentTarget) handleClose();}}>
          <section className="fs-support-page" role="dialog" aria-modal="true" aria-label={ui.title}>
            <div className="fs-support-scroll">
              <div className="fs-support-heading">
                <span className="fs-support-eyebrow">{ui.eyebrow}</span>
                <div className="fs-support-heading-row"><button type="button" className="fs-support-back" onClick={handleClose} aria-label={t('close', locale)}><ArrowLeft size={22}/></button><h2>{ui.title}</h2><button type="button" className="fs-support-close" onClick={handleClose} aria-label={t('close', locale)}><X size={20}/></button></div>
                <p>{ui.sub}</p>
              </div>
              <div className="fs-support-tabs" role="tablist" aria-label={ui.title}>
                <button role="tab" type="button" aria-selected={type !== 'feedback'} className={type !== 'feedback' ? 'active' : ''} onClick={() => {setType('support');setSubmittedMessage('');}}>{ui.help}</button>
                <button role="tab" type="button" aria-selected={type === 'feedback'} className={type === 'feedback' ? 'active' : ''} onClick={() => {setType('feedback');setSubmittedMessage('');}}>{ui.rate}</button>
              </div>
              {type !== 'feedback' ? <>
                <div className="fs-support-intro"><div><h3>{ui.hand}</h3><p>{ui.handSub}</p></div><PipCoverageArt scene="support"/></div>
                <div className="fs-support-section-title"><h3>{ui.quick}</h3><p>{ui.quickSub} · {faq.length}</p></div>
                <div className="fs-support-faq">{faq.map(([q,a],i) => <div key={q} className="fs-support-faq-item"><button type="button" onClick={() => setActiveFaq(activeFaq===i?null:i)} aria-expanded={activeFaq===i}>{q}{activeFaq===i?<ChevronUp size={19}/>:<ChevronDown size={19}/>}</button>{activeFaq===i&&<p>{a}</p>}</div>)}</div>
                <div className="fs-support-contact" role="group" aria-label={ui.msg}>
                  <button type="button" className={type === 'support' ? 'active' : ''} aria-pressed={type === 'support'} onClick={() => {setType('support');setSubmittedMessage('');}}><MessageCircle size={16}/>{ui.msg}</button>
                  <button type="button" className={type === 'bug' ? 'active' : ''} aria-pressed={type === 'bug'} onClick={() => {setType('bug');setSubmittedMessage('');}}><Bug size={16}/>{ui.bug}</button>
                </div>
              </> : <>
                <div className="fs-support-feedback-intro"><div><span>{ui.feedback}</span><h3>{ui.how}</h3><p>{ui.feedbackSub}</p></div><PipCoverageArt scene="feedback"/></div>
                <label className="fs-support-section-label">{ui.rating}</label>
                <div className="fs-support-stars" role="group" aria-label={ui.rating}>{[1,2,3,4,5].map(star=><button type="button" key={star} aria-label={`${star}/5`} aria-pressed={star===rating} onClick={() => setRating(star)}><Star size={34} fill={star<=rating?'currentColor':'none'}/></button>)}</div>
              </>}
              {(type === 'support' || type === 'feedback' || type === 'bug') && <form className="fs-support-form" onSubmit={handleSubmit}>
                <label htmlFor="fs-support-message">{type === 'feedback'?ui.more:type === 'bug'?ui.bug:ui.msg}</label>
                <textarea id="fs-support-message" value={message} onChange={(e)=>setMessage(e.target.value)} placeholder={type==='bug'?t('bugPlaceholder',locale):type==='feedback'?t('feedbackPlaceholder',locale):t('supportPlaceholder',locale)} required={type !== 'feedback'} />
                <button className="fs-support-cta" type="submit" disabled={isSubmitting || (type==='feedback' ? rating===0 : !message.trim())}>{isSubmitting?<RefreshCw size={17} className="animate-spin"/>:<Send size={17}/>} {type === 'support' ? ui.msg : ui.send}</button>
              </form>}
              {submittedMessage&&<p className="fs-support-notice" role="status">{submittedMessage}</p>}
              {visibleHistory.length > 0 && (
                <section className="fs-support-history" aria-labelledby="fs-support-history-title">
                  <h3 id="fs-support-history-title">{historyCopy.title}</h3>
                  <ul>
                    {visibleHistory.map(item => (
                      <li key={item.id} className="fs-support-history__item">
                        {Number.isFinite(Date.parse(item.created_at)) && (
                          <time dateTime={item.created_at}>{historyDate.format(new Date(item.created_at))}</time>
                        )}
                        <p>{item.message}</p>
                        {item.admin_reply ? (
                          <div className="fs-support-history__reply">
                            <h4>{historyCopy.reply}</h4>
                            <p>{item.admin_reply}</p>
                          </div>
                        ) : <p className="fs-support-history__waiting">{historyCopy.waiting}</p>}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
