import { ChevronDown, LogOut, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { Avatar } from '../ui/Avatar';
import type { Member, MemberGroup } from '../../types/bill';

import type { FriendProfile } from './groupModels';

interface SavedGroupCardProps {
  g: MemberGroup;
  expanded: boolean;
  currentUserMember: Pick<Member, 'name' | 'avatar_url'>;
  guestInput: string;
  suggestions: FriendProfile[];
  ui: { members: string; removeMember: string };
  groupForm: { change: string; leave: string };
  memberEntryCopy: { label: string; suggestions: string; hint: string };
  memberUi: { input: string; add: string };
  onToggle: () => void;
  onEdit: () => void;
  onRemoveMember: (name: string) => void;
  onGuestInput: (value: string) => void;
  onAddMember: () => void;
  onAddFriend: (friend: FriendProfile) => void;
  onRemoveGroup: () => void;
}

export function SavedGroupCard({
  g,
  expanded,
  currentUserMember,
  guestInput,
  suggestions,
  ui,
  groupForm,
  memberEntryCopy,
  memberUi,
  onToggle,
  onEdit,
  onRemoveMember,
  onGuestInput,
  onAddMember,
  onAddFriend,
  onRemoveGroup,
}: SavedGroupCardProps) {
  return (
    <article className="groups-neo__group">
      <button className="groups-neo__group-top" type="button" aria-expanded={expanded} onClick={onToggle}>
        <span className="groups-neo__group-icon">{g.avatar_url ? <img src={g.avatar_url} alt="" className="groups-neo__group-photo" /> : <Users size={20} aria-hidden="true" />}</span>
        <span className="groups-neo__group-summary"><strong>{g.name}</strong><small>{g.members.length} {ui.members}</small></span>
        <ChevronDown className={expanded ? 'is-open' : ''} size={18} aria-hidden="true" />
      </button>
      <div className="groups-neo__group-avatars" aria-label={`${g.members.length} ${ui.members}`}>
        {g.members.slice(0, 4).map((m, idx) => <Avatar key={`${g.id}-avatar-${idx}`} avatarColor={m.avatarColor} avatarUrl={m.name === currentUserMember.name ? currentUserMember.avatar_url : m.avatar_url} name={m.name} size="sm" />)}
        {g.members.length > 4 && <span className="groups-neo__avatar-more">+{g.members.length - 4}</span>}
      </div>
      {expanded && (
        <div className="groups-neo__group-details">
          <div className="groups-neo__avatar-editor groups-neo__avatar-editor--single-action">
            <button type="button" className="groups-neo__avatar-upload" onClick={onEdit}><Pencil size={16} />{groupForm.change}</button>
          </div>
          <div className="groups-neo__member-list">{g.members.map((m, idx) => (
            <div className="groups-neo__member" key={`${g.id}-${idx}`}>
              <Avatar avatarColor={m.avatarColor} avatarUrl={m.name === currentUserMember.name ? currentUserMember.avatar_url : m.avatar_url} name={m.name} size="sm" />
              <span>{m.name}</span>
              {m.name !== currentUserMember.name && <button type="button" aria-label={`${ui.removeMember}: ${m.name}`} title={ui.removeMember} onClick={() => onRemoveMember(m.name)}><Trash2 size={17} /></button>}
            </div>
          ))}</div>
          <div className="groups-neo__group-manage">
            <label className="groups-neo__manage-label" htmlFor={`group-member-${g.id}`}>{memberEntryCopy.label}</label>
            <div className="groups-neo__member-entry groups-neo__member-entry--inline">
              <input
                id={`group-member-${g.id}`}
                placeholder={memberUi.input}
                value={guestInput}
                onChange={event => onGuestInput(event.target.value)}
                onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); onAddMember(); } }}
              />
              <button type="button" className="groups-neo__add-icon" onClick={onAddMember} disabled={!guestInput.trim()} aria-label={memberUi.add} title={memberUi.add}><Plus size={19} /></button>
            </div>
            {suggestions.length > 0 && <div className="groups-neo__suggestions groups-neo__saved-suggestions" aria-label={memberEntryCopy.suggestions}>
              {suggestions.map(friend => <button key={friend.id} type="button" onClick={() => onAddFriend(friend)}>
                <Avatar avatarUrl={friend.avatar_url} name={friend.display_name} size="sm" />
                <span><strong>{friend.display_name}</strong><small>{friend.email}</small></span>
                <Plus size={17} aria-hidden="true" />
              </button>)}
            </div>}
            <p className="groups-neo__member-hint">{memberEntryCopy.hint}</p>
            <div className="groups-neo__group-actions">
              <button type="button" className="groups-neo__delete-link" onClick={onRemoveGroup}><LogOut size={15} />{groupForm.leave}</button>
            </div>
          </div>
        </div>
      )}
    </article>
  );
}
