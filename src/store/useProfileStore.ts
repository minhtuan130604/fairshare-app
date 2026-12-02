
import { create } from 'zustand';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { useAuthStore } from './useAuthStore';
import { useBillStore, captureGroupsRevision, hydrateGroups } from './useBillStore';
import { bounded } from './saveQueue';

export interface UserProfile {
  id: string;
  display_name: string;
  username?: string | null;
  bank_name: string;
  account_number: string;
  account_holder: string;
  phone_number?: string;
  russia_bank?: string;
  custom_qr_url?: string;
  russia_account_holder?: string;
  russia_qr_url?: string;
  avatar_url?: string;
  updated_at?: string;
}

interface ProfileState {
  saveMode: 'local' | 'cloud' | null;
  profile: UserProfile | null;
  isLoading: boolean;
  error: string | null;
  fetchProfile: () => Promise<void>;
  saveProfile: (data: Omit<UserProfile, 'id'>) => Promise<boolean>;
  clearProfile: () => void;
}

const profileRecovery = new Map<string, UserProfile>();
const usernameClaimAttempted = new Set<string>();
const LOCAL_PROFILE_KEY = 'fairshare_local_profile';

const PROFILE_FETCH_COOLDOWN_MS = 60 * 1000;
let lastFetchProfileTime = 0;
let isFetchingProfile = false;
let lastLocalMutationTime = 0;
let profileSaveGeneration = 0;
let profileSession = 0;
let profileDirty = false;
let profileFetchGeneration = 0;
const pendingProfile = new Set<() => void>();
async function profileRequest<T>(request: PromiseLike<T>): Promise<T | undefined> {
  let cancel!: () => void;
  const cancelled = new Promise<undefined>(resolve => { cancel = () => resolve(undefined); });
  pendingProfile.add(cancel);
  try { return await bounded(Promise.race([Promise.resolve(request), cancelled])); }
  finally { pendingProfile.delete(cancel); }
}

const stripBase64ProfileImages = (profile: UserProfile): UserProfile => ({
  ...profile,
  avatar_url: profile.avatar_url?.startsWith('data:image') ? '' : profile.avatar_url,
  custom_qr_url: profile.custom_qr_url?.startsWith('data:image') ? '' : profile.custom_qr_url,
  russia_qr_url: profile.russia_qr_url?.startsWith('data:image') ? '' : profile.russia_qr_url,
});
export const getLastLocalProfileMutationTime = (): number => lastLocalMutationTime;



const getInitialProfile = (): UserProfile | null => {
  // Authentication is restored asynchronously. A synchronous localStorage read
  // cannot establish ownership, so it must never become active profile state.
  // fetchProfile performs the account check and moves foreign data to recovery.
  return null;
};

export const useProfileStore = create<ProfileState>((set, get) => ({
  saveMode: null,
  profile: getInitialProfile(),
  isLoading: false,
  error: null,

  fetchProfile: async () => {
    const authUser = useAuthStore.getState().user;
    if (!authUser) return;
    const session = profileSession;
    const mutation = profileSaveGeneration;
    const dirtyAtStart = profileDirty;
    const groupsRevision = captureGroupsRevision();
    const validOwner = () => session === profileSession && useAuthStore.getState().user?.id === authUser?.id;
    const now = Date.now();
    if (isFetchingProfile || (now - lastFetchProfileTime < PROFILE_FETCH_COOLDOWN_MS && get().profile !== null)) return;

    const generation = ++profileFetchGeneration;
    const valid = () => validOwner() && generation === profileFetchGeneration;
    isFetchingProfile = true;
    if (!profileDirty) set({ isLoading: true, error: null });
    try {
      // Không bao giờ hydrate profile của user khác (hoặc profile local không có owner).
      const localRaw = localStorage.getItem(LOCAL_PROFILE_KEY);
      let localProfile: UserProfile | null = null;
      if (localRaw) {
        try {
          const parsed = JSON.parse(localRaw) as UserProfile;
          if (authUser?.id && parsed.id === authUser.id) {
            localProfile = stripBase64ProfileImages(parsed);
            if (!profileDirty) set({ profile: localProfile });
          } else {
            if (parsed.id) {
              profileRecovery.set(parsed.id, parsed);
              localStorage.setItem('fairshare_profile_recovery:' + parsed.id, JSON.stringify(parsed));
            }
            set({ profile: null });
          }
        } catch (e) {
          localStorage.removeItem(LOCAL_PROFILE_KEY);
          console.error('Lỗi parse local profile:', e);
        }
      }

            const activeProfile = get().profile;

      if (
        !localProfile &&
        !profileDirty &&
        activeProfile?.id === authUser.id
      ) {
        localProfile = activeProfile;
      }

      if (!localProfile && !profileDirty && authUser.id) {
        try {
          const recoveryRaw = localStorage.getItem(
            'fairshare_profile_recovery:' + authUser.id
          );

          if (recoveryRaw) {
            const recovered = JSON.parse(
              recoveryRaw
            ) as UserProfile;

            if (
              recovered?.id === authUser.id &&
              valid() &&
              mutation === profileSaveGeneration
            ) {
              localProfile = stripBase64ProfileImages(
                recovered
              );

              set({ profile: localProfile });
            }
          }
        } catch {
          // Keep the recovery record untouched.
          // Cloud hydration may still succeed.
        }
      }

      // 2. Tải từ Supabase nếu có kết nối
      if (authUser && isSupabaseConfigured && supabase) {
        const response = await profileRequest(supabase
          .from('profiles')
          .select('id, display_name, username, avatar_url, bank_name, account_number, account_holder, phone_number, russia_bank, russia_account_holder, russia_qr_url, custom_qr_url, member_groups, updated_at')
          .eq('id', authUser.id)
          .maybeSingle());
        if (!valid()) return;
        if (mutation !== profileSaveGeneration || profileDirty || dirtyAtStart) {
          if (mutation === profileSaveGeneration && profileDirty) set({ error: 'Cloud profile conflicts with unsaved local values; local values retained.', isLoading: false });
          return;
        }
        if (!response) return;
        const { data, error } = response;

        if (error) {
          console.warn('Lỗi khi tải profile từ Supabase:', error.message);
          const existingProfile = get().profile || localProfile;
          if (valid()) {
            set({ error: error.message, isLoading: false, ...(existingProfile ? { profile: existingProfile } : {}) });
          }
          return;
        }

        if (data) {
          // Username was requested during email signup but could not be claimed before
          // verification: claim it once upon the first authenticated profile fetch.
          // No lookup of other profiles and no repeat writes on regular sign-ins.
          const desiredUsername = authUser.user_metadata?.fairshare_username;
          if (!data.username && typeof desiredUsername === 'string' &&
              /^[a-z][a-z0-9_]{2,23}$/.test(desiredUsername) &&
              !usernameClaimAttempted.has(authUser.id)) {
            usernameClaimAttempted.add(authUser.id);
            const claim = await profileRequest(supabase.rpc('fairshare_set_username', { p_username: desiredUsername }));
            if (!valid()) return;
            if (claim && !claim.error && typeof claim.data === 'string') {
              data.username = claim.data;
            }
            // Username can be taken between signup and verification.
            // Profile editor lets the user choose another one without losing signup.
          }
          // TUYỆT ĐỐI KHÔNG FALLBACK russia_account_holder sang account_holder (VietQR)
          const profile: UserProfile = stripBase64ProfileImages({
            id: data.id,
            display_name: data.display_name ?? '',
            username: data.username ?? null,
            bank_name: data.bank_name ?? '',
            account_number: data.account_number ?? '',
            account_holder: data.account_holder ?? '',
            russia_account_holder:
              data.russia_account_holder !== undefined && data.russia_account_holder !== null
                ? data.russia_account_holder
                : '',
            phone_number: data.phone_number ?? '',
            russia_bank: data.russia_bank ?? '',
            custom_qr_url: data.custom_qr_url ?? '',
            russia_qr_url: data.russia_qr_url ?? '',
            avatar_url: data.avatar_url ?? '',
            updated_at: data.updated_at,
          });
          if (Array.isArray(data.member_groups)) {
            hydrateGroups(data.member_groups, groupsRevision);
          }

          set({ profile, isLoading: false });
          localStorage.setItem(LOCAL_PROFILE_KEY, JSON.stringify(profile));
          return;
        }
      }

      if (!valid() || mutation !== profileSaveGeneration || profileDirty) return;

      // 3. Nếu Supabase chưa có data, giữ nguyên localProfile
      if (localProfile) {
        set({ profile: localProfile, isLoading: false });
        return;
      }

      // 4. Fallback mặc định khi tài khoản mới tinh
      if (authUser) {
        const defaultProfile: UserProfile = {
          id: authUser.id,
          display_name: authUser.user_metadata?.display_name || authUser.email?.split('@')[0] || 'Người dùng',
          bank_name: '',
          account_number: '',
          account_holder: '',
          phone_number: '',
          russia_bank: '',
          custom_qr_url: '',
          russia_account_holder: '',
          russia_qr_url: '',
          avatar_url: '',
        };
        set({ profile: defaultProfile, isLoading: false });
        return;
      }

      set({ isLoading: false });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Không thể tải hồ sơ cá nhân';
      if (valid() && mutation === profileSaveGeneration) set({ error: msg, isLoading: false });
    } finally {
      if (valid()) { lastFetchProfileTime = Date.now(); isFetchingProfile = false; }
    }
  },

  saveProfile: async (data: Omit<UserProfile, 'id'>) => {
    const generation = ++profileSaveGeneration;
    const session = profileSession;
    profileDirty = true;
    const authUser = useAuthStore.getState().user;
    const isCurrent = () => generation === profileSaveGeneration && session === profileSession && useAuthStore.getState().user?.id === authUser?.id;
    set({ isLoading: true, error: null, saveMode: null });

    try {
      const targetId = authUser?.id || get().profile?.id || 'local_user_me';
      lastLocalMutationTime = Date.now();
      const updatedProfile: UserProfile = {
        id: targetId,
        username: get().profile?.username ?? null,
        ...data,
        updated_at: new Date().toISOString(),
      };

      // 1. Lưu ngay vào LocalStorage và State
      localStorage.setItem(LOCAL_PROFILE_KEY, JSON.stringify(updatedProfile));
      set({ profile: updatedProfile });

      // 2. Đồng bộ tức thì vào mảng Member của Hóa đơn hiện tại
      useBillStore.getState().syncProfileToMember();

      // 3. Đẩy lên Supabase
      if (authUser && isSupabaseConfigured && supabase) {
        const payload: Record<string, any> = {
          id: targetId,
          display_name: data.display_name,
          bank_name: data.bank_name,
          account_number: data.account_number,
          account_holder: data.account_holder,
          phone_number: data.phone_number,
          russia_bank: data.russia_bank,
          custom_qr_url: data.custom_qr_url,
          avatar_url: data.avatar_url,
          updated_at: new Date().toISOString(),
        };

        // Gán chính xác trường Nga nếu có
        if (data.russia_account_holder !== undefined) {
          payload.russia_account_holder = data.russia_account_holder;
        }
        if (data.russia_qr_url !== undefined) {
          payload.russia_qr_url = data.russia_qr_url;
        }

        const response = await profileRequest(supabase.from('profiles').upsert(payload));
        if (!isCurrent() || !response) return false;
        const { error } = response;
        if (error) {
          if (isCurrent()) set({ error: error.message, isLoading: false });
          return false;
        }
      }

      if (!isCurrent()) return false;
      profileDirty = false;
      set({ isLoading: false, saveMode: authUser && isSupabaseConfigured && supabase ? 'cloud' : 'local' });
      return true;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Không thể lưu hồ sơ';
      if (isCurrent()) set({ error: msg, isLoading: false });
      return false;
    }
  },

  clearProfile: () => {
    const activeProfile = get().profile;
    let persistedProfile: UserProfile | null = null;
    try {
      const raw = localStorage.getItem(LOCAL_PROFILE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as UserProfile;
        if (parsed?.id) persistedProfile = stripBase64ProfileImages(parsed);
      }
    } catch {
      // Keep the original storage record until a valid recovery copy exists.
    }
    const profiles = [activeProfile, persistedProfile].filter((profile): profile is UserProfile => Boolean(profile?.id));
    let persistedPreserved = !persistedProfile;
    for (const profile of profiles) {
      try {
        localStorage.setItem('fairshare_profile_recovery:' + profile.id, JSON.stringify(profile));
        if (persistedProfile?.id === profile.id) persistedPreserved = true;
      }
      catch { console.warn('Profile recovery storage unavailable; retaining in memory.'); }
      profileRecovery.set(profile.id, profile);
    }
    const preserved = profiles.length > 0;
    const canRemoveOriginal = persistedPreserved;
    profileSession++; profileSaveGeneration++; profileFetchGeneration++;
    for (const cancel of pendingProfile) cancel();
    profileDirty = false; lastFetchProfileTime = 0; isFetchingProfile = false;
    if (preserved && canRemoveOriginal) {
      try { localStorage.removeItem(LOCAL_PROFILE_KEY); }
      catch { /* Session guards still invalidate every pending response. */ }
    }
    set({ profile: null, error: null, isLoading: false, saveMode: null });
  },
}));
