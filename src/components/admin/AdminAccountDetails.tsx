import { useState } from 'react';
import type { AdminUserRow } from '../../lib/adminModels';
import type { Locale, Role } from '../../lib/adminExpansionService';

// A missing or inconsistent membership is protected, never treated as an ordinary user.
export function roleForRow(row: AdminUserRow): Role | 'super_admin' | null {
  if (row.is_admin === false && row.role === 'user') return 'user';
  if (row.is_admin === true && (row.role === 'admin' || row.role === 'super_admin')) return row.role;
  return null;
}
const copy = {
  en: { title:'Account details', empty:'Select an account to see its details.', unavailable:'Admin account creation is temporarily unavailable. Normal registration remains available.', close:'Close details', role:'Role', registered:'Registered', signin:'Last sign-in', bills:'Bills', shares:'Shared bills', qr:'Payment QR configured', yes:'Yes', no:'No', unknown:'Unknown / protected', grant:'Grant Admin', revoke:'Revoke Admin', confirm:'Confirm role change', cancel:'Cancel', warning:'This changes administrative access. Confirm the selected account and role.', protected:'Only Super Admin can change ordinary account roles. Self and protected accounts cannot be changed.', refresh:'Refresh accounts', stale:'Refresh accounts before another role change.' },
  vi: { title:'Chi tiết tài khoản', empty:'Chọn tài khoản để xem chi tiết.', unavailable:'Tạm dừng tạo tài khoản từ Admin Center. Đăng ký thông thường vẫn khả dụng.', close:'Đóng chi tiết', role:'Vai trò', registered:'Ngày đăng ký', signin:'Đăng nhập gần nhất', bills:'Hóa đơn', shares:'Hóa đơn chia sẻ', qr:'Đã thiết lập QR', yes:'Có', no:'Không', unknown:'Không rõ / được bảo vệ', grant:'Cấp quyền Admin', revoke:'Thu hồi quyền Admin', confirm:'Xác nhận đổi quyền', cancel:'Hủy', warning:'Thao tác thay đổi quyền quản trị. Kiểm tra tài khoản và vai trò trước khi xác nhận.', protected:'Chỉ Super Admin được đổi quyền thông thường. Không đổi quyền chính mình hoặc tài khoản được bảo vệ.', refresh:'Làm mới tài khoản', stale:'Làm mới danh sách trước khi đổi quyền tiếp.' },
  ru: { title:'Данные аккаунта', empty:'Выберите аккаунт.', unavailable:'Создание аккаунтов в панели недоступно. Обычная регистрация работает.', close:'Закрыть', role:'Роль', registered:'Регистрация', signin:'Последний вход', bills:'Счета', shares:'Общие счета', qr:'QR настроен', yes:'Да', no:'Нет', unknown:'Неизвестно / защищён', grant:'Выдать права', revoke:'Отозвать права', confirm:'Подтвердить роль', cancel:'Отмена', warning:'Изменение прав администратора. Проверьте аккаунт и роль.', protected:'Только Super Admin может менять обычные роли. Своя и защищённые роли недоступны.', refresh:'Обновить аккаунты', stale:'Обновите список перед изменением роли.' },
  zh: { title:'账号详情', empty:'选择账号查看详情。', unavailable:'管理中心暂时无法创建账号，普通注册仍可使用。', close:'关闭详情', role:'角色', registered:'注册时间', signin:'最近登录', bills:'账单', shares:'共享账单', qr:'已配置付款二维码', yes:'是', no:'否', unknown:'未知 / 受保护', grant:'授予管理员权限', revoke:'撤销管理员权限', confirm:'确认角色变更', cancel:'取消', warning:'此操作会更改管理权限，请确认账号和角色。', protected:'仅超级管理员可更改普通角色，不能更改自身或受保护账号。', refresh:'刷新账号', stale:'再次更改角色前请刷新列表。' },
} satisfies Record<Locale, Record<string,string>>;
type Props = { account: AdminUserRow | undefined; locale: Locale; actorId: string | undefined; canManageRoles: boolean; busy: boolean; refreshRequired: boolean; onClose: () => void; onRoleChange: (row: AdminUserRow, expected: Role, next: Role) => Promise<void>; onRefresh: () => void };
export function AdminAccountDetails(props: Props) {
  return <AccountPanel key={props.account?.id ?? 'empty'} {...props} />;
}
function AccountPanel({account,locale,actorId,canManageRoles,busy,refreshRequired,onClose,onRoleChange,onRefresh}: Props) {
  const c=copy[locale];
  const [confirm,setConfirm]=useState<Role | null>(null);
  const role=account ? roleForRow(account) : null;
  const allowed=Boolean(account && actorId && account.id !== actorId && canManageRoles && !refreshRequired && (role === 'user' || role === 'admin'));
  const next=role === 'user' ? 'admin' : 'user';
  const date=(v:string|null)=>v && Number.isFinite(Date.parse(v)) ? new Date(v).toLocaleString(locale) : '—';
  const fields=account ? [[c.role,role ?? c.unknown],[c.registered,date(account.created_at)],[c.signin,date(account.last_sign_in_at)],[c.bills,account.bills_count],[c.shares,account.shared_count],[c.qr,account.has_qr?c.yes:c.no]] : [];
  return <aside aria-label={c.title} className="h-fit min-w-0 rounded-2xl border border-line bg-surface p-4 space-y-4 xl:sticky xl:top-4">
    <div className="flex items-center justify-between gap-2"><h2 className="font-semibold text-ink-1">{c.title}</h2>{account && <button type="button" className="btn btn-secondary text-xs" onClick={onClose}>{c.close}</button>}</div>
    {!account ? <><p className="text-sm text-ink-2">{c.empty}</p><p className="text-xs text-ink-3">{c.unavailable}</p></> : <>
      <div className="flex items-center gap-3"><span aria-hidden="true" className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-surface-2 font-semibold">{(account.display_name || account.email || '?').slice(0,2).toUpperCase()}</span><div className="min-w-0"><p className="break-words font-semibold">{account.display_name}</p><p className="break-all text-xs text-ink-3">{account.email}</p></div></div>
      <dl className="space-y-2 border-y border-line py-3 text-xs">{fields.map(([label,value])=><div key={label} className="flex justify-between gap-3"><dt className="text-ink-3">{label}</dt><dd className="text-right break-words">{value}</dd></div>)}</dl>
      {allowed && confirm === null && <button type="button" disabled={busy} className="btn btn-secondary w-full" onClick={()=>setConfirm(next)}>{next === 'admin'?c.grant:c.revoke}</button>}
      {allowed && confirm === next && (role === 'user'||role === 'admin') && <div className="space-y-2 rounded-xl border border-line p-3"><p className="text-xs">{c.warning}</p><p className="break-all text-xs font-medium">{account.email} · {role} → {next}</p><button type="button" disabled={busy} className="btn btn-primary w-full" onClick={()=>{setConfirm(null);void onRoleChange(account,role,next);}}>{c.confirm}</button><button type="button" className="btn btn-secondary w-full" onClick={()=>setConfirm(null)}>{c.cancel}</button></div>}
      {!allowed && <p className="text-xs text-ink-3">{c.protected}</p>}
    </>}
    {refreshRequired && <><p className="text-xs text-ink-3">{c.stale}</p><button type="button" className="btn btn-secondary w-full" disabled={busy} onClick={onRefresh}>{c.refresh}</button></>}
  </aside>;
}
