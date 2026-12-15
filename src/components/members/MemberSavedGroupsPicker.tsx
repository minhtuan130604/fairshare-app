import { Users, ChevronDown, ChevronRight } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import type { MemberGroup } from '../../types/bill';
import { t, type Locale } from '../../hooks/useLocale';
import { Avatar } from '../ui/Avatar';

interface MemberSavedGroupsPickerProps {
  neoPresentation: boolean;
  savedGroups: MemberGroup[];
  groupsExpanded: boolean;
  setGroupsExpanded: Dispatch<SetStateAction<boolean>>;
  expandedGroupIds: Set<string>;
  setExpandedGroupIds: Dispatch<SetStateAction<Set<string>>>;
  selectedGroupMembers: Set<string>;
  setSelectedGroupMembers: Dispatch<SetStateAction<Set<string>>>;
  getEligibleGroupMemberKeys: (groupId: string) => string[];
  getGroupMemberKey: (groupId: string, memberIndex: number) => string;
  handleConfirmSelectedGroupMembers: () => void;
  isReadOnly: boolean;
  locale: Locale;
}

export function MemberSavedGroupsPicker({
  neoPresentation, savedGroups, groupsExpanded, setGroupsExpanded,
  expandedGroupIds, setExpandedGroupIds, selectedGroupMembers, setSelectedGroupMembers,
  getEligibleGroupMemberKeys, getGroupMemberKey, handleConfirmSelectedGroupMembers, isReadOnly, locale,
}: MemberSavedGroupsPickerProps) {
  return (
    <>
      {neoPresentation && savedGroups.length > 0 && (
        <button type="button" className="member-mobile-groups-trigger" onClick={() => setGroupsExpanded(value => !value)} aria-expanded={groupsExpanded}>
          <span>{t('savedGroupsShortcut', locale)}</span><span aria-hidden="true">›</span>
        </button>
      )}
      {neoPresentation && groupsExpanded && savedGroups.length > 0 && <div className="member-mobile-groups">{savedGroups.map(group => {
        const isExpanded = expandedGroupIds.has(group.id);
        const eligibleKeys = getEligibleGroupMemberKeys(group.id);
        const selectedEligibleCount = eligibleKeys.filter(key => selectedGroupMembers.has(key)).length;
        return <section className="member-mobile-group" key={group.id}>
          <button type="button" className="member-mobile-group-row" onClick={() => setExpandedGroupIds(previous => {
            const next = new Set(previous);
            if (next.has(group.id)) next.delete(group.id); else next.add(group.id);
            return next;
          })} aria-expanded={isExpanded}>
            <Users className="member-mobile-group-icon" aria-hidden="true" />
            <span className="member-mobile-group-name">{group.name}</span>
            <span className="member-mobile-group-count">{group.members.length}</span>
            {isExpanded ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
          </button>
          {isExpanded && <div className="member-mobile-group-members">
            <div className="member-mobile-group-actions">
              <button type="button" onClick={() => setSelectedGroupMembers(previous => new Set([...previous, ...eligibleKeys]))} disabled={isReadOnly || selectedEligibleCount === eligibleKeys.length}>{t('selectAll', locale)}</button>
              <button type="button" onClick={() => setSelectedGroupMembers(previous => {
                const next = new Set(previous);
                eligibleKeys.forEach(key => next.delete(key));
                return next;
              })} disabled={isReadOnly || selectedEligibleCount === 0}>{t('deselectAll', locale)}</button>
            </div>
            {group.members.map((groupMember, index) => {
              const key = getGroupMemberKey(group.id, index);
              const isSelected = selectedGroupMembers.has(key);
              const isExisting = !eligibleKeys.includes(key);
              return <label className={`member-mobile-group-member${isExisting ? ' is-existing' : ''}`} key={key}>
                <Avatar name={groupMember.name} avatarUrl={groupMember.avatar_url} avatarColor={groupMember.avatarColor} size="sm" />
                <span className="member-mobile-group-member-name">{groupMember.name}</span>
                <input type="checkbox" checked={isSelected} disabled={isReadOnly || isExisting} onChange={() => setSelectedGroupMembers(previous => {
                  const next = new Set(previous);
                  if (next.has(key)) next.delete(key); else next.add(key);
                  return next;
                })} />
              </label>;
            })}
          </div>}
        </section>;
      })}</div>}
      {neoPresentation && groupsExpanded && savedGroups.length > 0 && <button type="button" className="member-mobile-import" onClick={handleConfirmSelectedGroupMembers} disabled={isReadOnly || selectedGroupMembers.size === 0}>{t('groupMembersAddAction', locale, { count: selectedGroupMembers.size })}</button>}
    </>
  );
}
