import type { BillState, BillStoreGet, BillStoreSet } from './billStoreTypes';
import { type Member, type MemberGroup } from '../types/bill';
import { useAuthStore } from './useAuthStore';
import { useProfileStore } from './useProfileStore';
import { isValidUUID } from '../utils/isValidUUID';
import { copyMemberForNewSnapshot } from '../utils/paymentSnapshots';
import { isVersionedBill } from '../utils/billFinancialLifecycle';
import { withBillInHistory } from './billSnapshot';
import { AVATAR_COLORS, generateId, USER_SELF_ID } from './billStoreIdentity';
import { withExpandedBillMembers } from './billStoreMemberAssignments';

type GroupActionDependencies = {
  get: BillStoreGet;
  set: BillStoreSet;
};

type GroupActions = Pick<BillState,
  'addMemberToGroup' | 'linkGroupMemberAccount' | 'updateGroupDetails' |
  'updateGroupAvatar' | 'removeMemberFromGroup' | 'saveCurrentMembersAsGroup' |
  'applyGroupToBill' | 'deleteGroup'>;

export function createBillGroupActions(deps: GroupActionDependencies): GroupActions {
  const { get, set } = deps;
  return {
    addMemberToGroup: (groupId: string, member: Omit<Member, 'id'>) => {
      const { savedGroups } = get();
      const updated = savedGroups.map((g) => {
        if (g.id !== groupId) return g;
        if (g.members.some((m) => member.userId ? m.userId === member.userId : !m.userId && m.name.toLowerCase() === member.name.toLowerCase())) {
          return g;
        }
        return {
          ...g,
          members: [...g.members, copyMemberForNewSnapshot(member, useAuthStore.getState().user?.id)],
        };
      });
      set({ savedGroups: updated });
      void get().syncGroupsToCloud(updated);
    },

    linkGroupMemberAccount: (groupId: string, index: number, accountId: string) => {
      if (!isValidUUID(accountId)) return;
      const groups = get().savedGroups;
      const target = groups.find(group => group.id === groupId);
      if (!target || !target.members[index] || target.members[index].userId === accountId) return;
      if (target.members.some((member, i) => i !== index && member.userId === accountId)) return;
      const updated = groups.map(group => group.id !== groupId ? group : {
        ...group,
        members: group.members.map((member, i) => i === index ? { ...member, userId: accountId } : member),
      });
      set({ savedGroups: updated });
      void get().syncGroupsToCloud(updated);
    },

    updateGroupDetails: (groupId: string, updates: { name?: string; avatar_url?: string }) => {
      const name = updates.name?.trim();
      if (updates.name !== undefined && !name) return;
      const current = get().savedGroups;
      if (!current.some(group => group.id === groupId)) return;
      const updated = current.map(group => group.id === groupId ? { ...group, ...(name !== undefined ? { name: name.slice(0, 80) } : {}), ...(updates.avatar_url !== undefined ? { avatar_url: updates.avatar_url } : {}) } : group);
      set({ savedGroups: updated });
      void get().syncGroupsToCloud(updated);
    },

    updateGroupAvatar: (groupId: string, url: string) => {
      if (!get().savedGroups.some(g => g.id === groupId)) return;
      const updated = get().savedGroups.map(g => g.id === groupId ? { ...g, avatar_url: url } : g);
      set({ savedGroups: updated });
      void get().syncGroupsToCloud(updated);
    },

    removeMemberFromGroup: (groupId: string, memberName: string) => {
      const { savedGroups } = get();
      const updated = savedGroups.map((g) => {
        if (g.id !== groupId) return g;
        return {
          ...g,
          members: g.members.filter(
            (m) => m.name.toLowerCase() !== memberName.toLowerCase()
          ),
        };
      });
      set({ savedGroups: updated });
      void get().syncGroupsToCloud(updated);
    },

    saveCurrentMembersAsGroup: (name: string, selectedMembers?: Omit<Member, 'id'>[], avatarUrl?: string) => {
      const { currentBill, savedGroups } = get();
      if (!name.trim()) return;
      const groupMembers: Omit<Member, 'id'>[] = selectedMembers ?? (currentBill?.members || []).map(original => {
        const { id, ...member } = copyMemberForNewSnapshot(original, useAuthStore.getState().user?.id);
        return copyMemberForNewSnapshot({
    name: member.name,
    userId: member.userId || (useAuthStore.getState().user?.id === id ? id : undefined),
    avatarColor: member.avatarColor,
    avatar_url: member.avatar_url,
    bank_name: member.bank_name,
    account_number: member.account_number,
    account_holder: member.account_holder,
    phone_number: member.phone_number,
    russia_bank: member.russia_bank,
    custom_qr_url: member.custom_qr_url,
    russia_account_holder: member.russia_account_holder,
    russia_qr_url: member.russia_qr_url,
    bankInfo: member.bankInfo,
        }, useAuthStore.getState().user?.id);
      });
      if (!groupMembers.length) return;
      const newGroup: MemberGroup = {
        id: generateId(),
        name: name.trim(),
        ...(avatarUrl ? { avatar_url: avatarUrl } : {}),
        members: groupMembers.map(member => copyMemberForNewSnapshot(member, useAuthStore.getState().user?.id)),
        createdAt: new Date().toISOString(),
      };
      const updated = [newGroup, ...savedGroups];
      set({ savedGroups: updated });
      void get().syncGroupsToCloud(updated, true);
    },

    applyGroupToBill: (groupId: string) => {
      const { currentBill, savedGroups } = get();
      if (!currentBill || isVersionedBill(currentBill) || currentBill.isSharedBill) return;
      const group = savedGroups.find((g) => g.id === groupId);
      if (!group || !Array.isArray(group.members) || group.members.length === 0) return;
      const user = useAuthStore.getState().user;
      const profile = useProfileStore.getState().profile;
      const myId = user?.id || profile?.id || USER_SELF_ID;
      const myLatestAvatar = profile?.avatar_url || user?.user_metadata?.avatar_url || user?.user_metadata?.picture || '';
      const safeMembers = Array.isArray(currentBill.members) ? currentBill.members : [];
      const safeItems = Array.isArray(currentBill.items) ? currentBill.items : [];
      const currentMemberNames = new Set(
        safeMembers.filter(m => !m.userId).map((m) => (m.name || '').trim().toLowerCase())
      );
      const currentMemberAccounts = new Set(safeMembers.map(m => m.userId).filter(Boolean));
      const newMembersToAdd: Member[] = [];
      group.members.forEach((gm, idx) => {
        const rawName = (gm.name || '').trim();
        if (!rawName) return;
        const verifiedId = isValidUUID(gm.userId || '') ? gm.userId : undefined;
        const norm = (name: string) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
        const ownDisplayName = profile?.display_name || user?.user_metadata?.display_name || user?.email?.split('@')[0] || '';
        // Only suppress a duplicate self entry; never infer an account link by display name.
        if (verifiedId === user?.id || (!verifiedId && ownDisplayName && norm(rawName) === norm(ownDisplayName))) return;
        if (verifiedId && currentMemberAccounts.has(verifiedId)) return;
        if (!verifiedId && currentMemberNames.has(rawName.toLowerCase())) return;
        const isMe = Boolean(verifiedId && user?.id && verifiedId === user.id);
        const sourceMember = copyMemberForNewSnapshot(gm, user?.id);
        newMembersToAdd.push({
    id: isMe ? myId : generateId(),
    name: isMe && profile?.display_name ? profile.display_name : rawName,
    userId: isMe ? (user?.id || undefined) : (isValidUUID(gm.userId || '') ? gm.userId : undefined),
    avatarColor:
      gm.avatarColor ||
      AVATAR_COLORS[(safeMembers.length + idx) % AVATAR_COLORS.length],
    avatar_url: isMe ? (myLatestAvatar || gm.avatar_url || '') : (gm.avatar_url || ''),
    ...(verifiedId ? {} : {
      bank_name: sourceMember.bank_name,
      account_number: sourceMember.account_number,
      account_holder: sourceMember.account_holder,
      phone_number: sourceMember.phone_number,
      russia_bank: sourceMember.russia_bank,
      custom_qr_url: sourceMember.custom_qr_url,
      russia_account_holder: sourceMember.russia_account_holder,
      russia_qr_url: sourceMember.russia_qr_url,
      bankInfo: sourceMember.bankInfo,
    }),
        });
        if (verifiedId) currentMemberAccounts.add(verifiedId);
        else currentMemberNames.add(rawName.toLowerCase());
      });

      const syncedExistingMembers = safeMembers.map((m) => {
        const isMe = m.id === myId || m.id === USER_SELF_ID || Boolean(user?.id && m.userId === user.id);
        if (!isMe) return m;
        return {
    ...m,
    avatar_url: myLatestAvatar || m.avatar_url,
        };
      });
      const updatedMembers = [...syncedExistingMembers, ...newMembersToAdd];
      const updatedBill = withExpandedBillMembers(currentBill, safeItems, safeMembers, updatedMembers, updatedMembers[0]?.id || '');
      set((state) => ({ currentBill: updatedBill, history: withBillInHistory(state, updatedBill) }));
      void get().saveBillToCloud(updatedBill);
    },

    deleteGroup: (groupId: string) => {
      const { savedGroups } = get();
      const updated = savedGroups.filter((g) => g.id !== groupId);
      set({ savedGroups: updated });
      void get().syncGroupsToCloud(updated);
    },


  };
}
