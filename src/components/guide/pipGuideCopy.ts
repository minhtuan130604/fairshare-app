import type { Locale } from '../../hooks/useLocale';

type Step = readonly [title: string, description: string];
export type GuideKind = 'single' | 'group' | 'reports';
type GuideCopy = { skip: string; back: string; next: string; done: string } & Record<GuideKind, readonly Step[]>;

export const guideCopy = {
  vi: {
    skip: 'Bỏ qua', back: 'Quay lại', next: 'Tiếp', done: 'Xong',
    single: [
      ['Quét hóa đơn', 'Chụp hoặc tải ảnh rõ nét. Kiểm tra tên món, số lượng và giá trước khi thêm.'],
      ['Thêm món bằng tay', 'Nhập tên món, số lượng và đơn giá nếu không có ảnh hóa đơn.'],
      ['Thêm người tham gia', 'Thêm người vào hóa đơn, rồi chọn ai dùng từng món trong danh sách.'],
      ['Xem ai trả cho ai', 'Chọn người ứng tiền và xem các khoản cần chuyển ở phần Thanh toán.'],
    ],
    group: [
      ['Thêm người tham gia', 'Thêm thành viên vào hóa đơn nhóm trước khi ghi các khoản chi.'],
      ['Thêm khoản chi', 'Chọn người trả và những người cùng chia khoản chi.'],
      ['Kiểm tra chuyển khoản', 'Xem ai cần trả cho ai trước khi xác nhận.'],
    ],
    reports: [
      ['Chọn thời gian', 'Chọn tuần, tháng hoặc năm. Dùng mũi tên để chuyển sang kỳ khác.'],
      ['Đọc tổng chi tiêu', 'Xem phần chi tiêu của bạn và tổng chi tiêu của nhóm trong kỳ đã chọn.'],
      ['Xem chi tiêu theo danh mục', 'Biểu đồ cho biết tỷ trọng từng danh mục. Chọn Xem tất cả để xem chi tiết khi có dữ liệu.'],
    ],
  },
  en: {
    skip: 'Skip', back: 'Back', next: 'Next', done: 'Done',
    single: [
      ['Scan a receipt', 'Take or upload a clear photo. Review the items, quantities and prices before adding them.'],
      ['Add items by hand', 'Enter the item name, quantity and unit price if you do not have a receipt photo.'],
      ['Add participants', 'Add people to the bill, then choose who shared each item in the list.'],
      ['See who pays whom', 'Select who paid upfront, then check the transfers in the settlement section.'],
    ],
    group: [
      ['Add group members', 'Add the people sharing this group bill before adding expenses.'],
      ['Add an expense', 'Choose who paid and who shares each expense.'],
      ['Review group transfers', 'Check who owes whom before confirming a transfer.'],
    ],
    reports: [
      ['Choose a period', 'Choose a week, month or year. Use the arrows to switch periods.'],
      ['Read your spending', 'See your share of spending and the group total for the selected period.'],
      ['See spending by category', 'The chart shows each category’s share. Choose View all for details when data is available.'],
    ],
  },
  ru: {
    skip: 'Пропустить', back: 'Назад', next: 'Далее', done: 'Готово',
    single: [
      ['Отсканируйте чек', 'Сфотографируйте чек или загрузите чёткое фото. Проверьте позиции, количество и цены.'],
      ['Добавьте позиции вручную', 'Если фото чека нет, введите название, количество и цену за единицу.'],
      ['Добавьте участников', 'Добавьте людей в счёт, затем отметьте в списке, кто делит каждую позицию.'],
      ['Узнайте, кто кому платит', 'Укажите, кто заплатил, и проверьте суммы в разделе переводов.'],
    ],
    group: [
      ['Добавьте участников группы', 'Добавьте участников счёта перед внесением расходов.'],
      ['Добавьте расход', 'Укажите плательщика и тех, кто делит расход.'],
      ['Проверьте переводы группы', 'Посмотрите, кто кому должен, перед подтверждением перевода.'],
    ],
    reports: [
      ['Выберите период', 'Выберите неделю, месяц или год. Стрелками можно перейти к другому периоду.'],
      ['Посмотрите расходы', 'Здесь видны ваша доля расходов и общая сумма группы за выбранный период.'],
      ['Посмотрите расходы по категориям', 'Диаграмма показывает доли категорий. Когда есть данные, нажмите «Все категории».'],
    ],
  },
  zh: {
    skip: '跳过', back: '上一步', next: '继续', done: '完成',
    single: [
      ['扫描小票', '拍摄或上传清晰的小票照片。添加前请核对项目、数量和价格。'],
      ['手动添加项目', '没有小票照片时，可以输入项目名称、数量和单价。'],
      ['添加参与者', '先添加参与者，再在列表中选择分摊每个项目的人。'],
      ['查看转账明细', '选择垫付人，然后在结算区查看谁应向谁转账。'],
    ],
    group: [
      ['添加组员', '录入费用前，先添加参与分摊的成员。'],
      ['添加费用', '选择付款人和参与分摊这笔费用的成员。'],
      ['核对小组转账', '确认转账前，查看谁应向谁付款。'],
    ],
    reports: [
      ['选择时间范围', '选择周、月或年，也可用箭头切换到其他周期。'],
      ['查看支出总额', '查看所选周期内自己的支出份额和小组总支出。'],
      ['查看分类支出', '图表显示各分类的占比。有数据时可以选择查看全部。'],
    ],
  },
} satisfies Record<Locale, GuideCopy>;
