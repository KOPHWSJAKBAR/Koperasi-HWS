import type { MemberNotificationPreferences, MemberUser } from '../types';

export type NotificationCategoryKey = keyof Omit<MemberNotificationPreferences, 'updatedAt'>;

export const DEFAULT_MEMBER_NOTIFICATION_PREFS: MemberNotificationPreferences = {
  transaksiPenting: true,
  chatAdmin: true,
  suratMasuk: true,
  infoUmum: true,
};

export function getMemberNotificationPrefsStorageKey(memberId: string): string {
  return `hws_member_notif_prefs_${memberId}`;
}

export function normalizeMemberNotificationPreferences(
  raw?: Partial<MemberNotificationPreferences> | null
): MemberNotificationPreferences {
  return {
    transaksiPenting: raw?.transaksiPenting !== false,
    chatAdmin: raw?.chatAdmin !== false,
    suratMasuk: raw?.suratMasuk !== false,
    infoUmum: raw?.infoUmum !== false,
    updatedAt: raw?.updatedAt,
  };
}

export function getMemberNotificationPreferences(
  memberId?: string | null,
  member?: MemberUser | null
): MemberNotificationPreferences {
  if (member?.notificationPreferences) {
    return normalizeMemberNotificationPreferences(member.notificationPreferences);
  }
  if (memberId && typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(getMemberNotificationPrefsStorageKey(memberId));
      if (raw) {
        return normalizeMemberNotificationPreferences(JSON.parse(raw));
      }
    } catch {}
  }
  return { ...DEFAULT_MEMBER_NOTIFICATION_PREFS };
}

export function saveMemberNotificationPreferencesLocal(
  memberId: string,
  prefs: MemberNotificationPreferences
): MemberNotificationPreferences {
  const normalized = normalizeMemberNotificationPreferences({
    ...prefs,
    updatedAt: prefs.updatedAt || new Date().toISOString(),
  });
  if (memberId && typeof window !== 'undefined') {
    try {
      localStorage.setItem(
        getMemberNotificationPrefsStorageKey(memberId),
        JSON.stringify(normalized)
      );
      window.dispatchEvent(
        new CustomEvent('hws:member_notif_prefs_updated', {
          detail: { memberId, preferences: normalized },
        })
      );
    } catch {}
  }
  return normalized;
}

export function getNotificationCategoryForType(type?: string | null): NotificationCategoryKey {
  const cleanType = String(type || '').trim().toLowerCase();
  if (
    cleanType === 'setoran_verified' ||
    cleanType === 'mutasi_baru' ||
    cleanType === 'setoran_baru' ||
    cleanType === 'deposit' ||
    cleanType === 'transaction' ||
    cleanType === 'approval' ||
    cleanType === 'success'
  ) {
    return 'transaksiPenting';
  }
  if (cleanType === 'chat') {
    return 'chatAdmin';
  }
  if (cleanType === 'surat_baru' || cleanType === 'surat') {
    return 'suratMasuk';
  }
  return 'infoUmum';
}

export function isNotificationAllowedForMember(
  type: string | undefined | null,
  memberId?: string | null,
  prefsOverride?: MemberNotificationPreferences | null
): boolean {
  const prefs = prefsOverride
    ? normalizeMemberNotificationPreferences(prefsOverride)
    : getMemberNotificationPreferences(memberId);
  const category = getNotificationCategoryForType(type);
  return prefs[category] !== false;
}
