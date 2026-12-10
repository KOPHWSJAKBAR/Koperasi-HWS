import React, { useState, useEffect, useRef } from 'react';
import { AppState, AdminUser, MemberUser, UserThemePreference } from '../types';
import {
  THEME_PRESETS,
  DEFAULT_THEME_PREFERENCE,
  normalizeHex,
  hexToRgbString,
  getContrastTextColor,
  isDarkColor,
  saveUserThemeLocal,
  getUserThemeLocal,
  resolveEffectiveTheme,
  applyDashboardThemeToDocument,
} from '../lib/themePresets';
import { processThemeBackgroundImageFile } from '../lib/imageUpload';
import { uploadToCloudStorage } from '../lib/cloudStorage';
import {
  Palette,
  Upload,
  Trash2,
  RotateCcw,
  Check,
  Image as ImageIcon,
  Sliders,
  Sparkles,
  CheckCircle2,
  X,
} from 'lucide-react';

interface ThemeSettingsPanelProps {
  state: AppState;
  updateState: (updater: (prev: AppState) => AppState) => Promise<void>;
  currentAdmin?: AdminUser;
  currentMember?: MemberUser;
  onCloseMobile?: () => void;
}

export const ThemeSettingsPanel: React.FC<ThemeSettingsPanelProps> = ({
  updateState,
  currentAdmin,
  currentMember,
  onCloseMobile,
}) => {
  const userType: 'admin' | 'member' = currentAdmin ? 'admin' : 'member';
  const userId = currentAdmin?.id || currentMember?.id || '';
  const userName = currentAdmin?.nama || currentMember?.nama || 'Pengguna';

  const savedServerPref = currentAdmin?.themePreference || currentMember?.themePreference || null;
  const savedLocalPref = getUserThemeLocal(userType, userId);
  const initialPref =
    resolveEffectiveTheme(savedServerPref, savedLocalPref) || DEFAULT_THEME_PREFERENCE;

  const [draft, setDraft] = useState<UserThemePreference>(() => ({
    ...DEFAULT_THEME_PREFERENCE,
    ...initialPref,
    backgroundOpacity:
      typeof initialPref.backgroundOpacity === 'number' ? initialPref.backgroundOpacity : 35,
  }));
  const [isUploadingBg, setIsUploadingBg] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const savedPrefRef = useRef<UserThemePreference>(initialPref);

  // Sync when switching user accounts
  useEffect(() => {
    const resolved =
      resolveEffectiveTheme(
        currentAdmin?.themePreference || currentMember?.themePreference || null,
        getUserThemeLocal(userType, userId)
      ) || DEFAULT_THEME_PREFERENCE;
    savedPrefRef.current = resolved;
    setDraft({
      ...DEFAULT_THEME_PREFERENCE,
      ...resolved,
      backgroundOpacity:
        typeof resolved.backgroundOpacity === 'number' ? resolved.backgroundOpacity : 35,
    });
  }, [userType, userId, currentAdmin?.themePreference, currentMember?.themePreference]);

  // Live preview immediately on the logged-in dashboard as user interacts; restore saved theme on unmount if unsaved
  useEffect(() => {
    applyDashboardThemeToDocument(draft);
  }, [draft]);

  useEffect(() => {
    return () => {
      applyDashboardThemeToDocument(savedPrefRef.current);
    };
  }, []);

  const persistThemePreference = async (
    nextPref: UserThemePreference,
    successMessage = 'Tema warna dashboard Anda berhasil disimpan.'
  ) => {
    if (!userId) return;
    setIsSaving(true);
    setFeedback(null);

    const stamped: UserThemePreference = {
      ...nextPref,
      color60: normalizeHex(nextPref.color60, DEFAULT_THEME_PREFERENCE.color60),
      color30: normalizeHex(nextPref.color30, DEFAULT_THEME_PREFERENCE.color30),
      color10: normalizeHex(nextPref.color10, DEFAULT_THEME_PREFERENCE.color10),
      backgroundOpacity: Math.max(
        0,
        Math.min(100, Number(nextPref.backgroundOpacity ?? 35))
      ),
      updatedAt: new Date().toISOString(),
    };

    try {
      savedPrefRef.current = stamped;
      saveUserThemeLocal(userType, userId, stamped);
      applyDashboardThemeToDocument(stamped);

      await updateState((prev) => {
        if (userType === 'admin') {
          return {
            ...prev,
            admins: (prev.admins || []).map((a) =>
              a.id === userId ? { ...a, themePreference: stamped } : a
            ),
          };
        }
        return {
          ...prev,
          members: (prev.members || []).map((m) =>
            m.id === userId
              ? { ...m, themePreference: stamped, updatedAt: new Date().toISOString() }
              : m
          ),
        };
      });

      fetch('/api/theme/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userType,
          userId,
          themePreference: stamped,
        }),
      }).catch(() => {});

      setFeedback({ type: 'success', text: successMessage });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Tema tersimpan di perangkat ini, namun sinkronisasi server tertunda.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleSelectPreset = (presetId: string) => {
    if (presetId === 'default') {
      const next: UserThemePreference = {
        ...draft,
        presetId: 'default',
        color60: DEFAULT_THEME_PREFERENCE.color60,
        color30: DEFAULT_THEME_PREFERENCE.color30,
        color10: DEFAULT_THEME_PREFERENCE.color10,
      };
      setDraft(next);
      persistThemePreference(next, 'Tema Default Koperasi HWS diterapkan untuk akun Anda.');
      return;
    }

    const found = THEME_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    const next: UserThemePreference = {
      ...draft,
      presetId: found.id,
      color60: found.color60,
      color30: found.color30,
      color10: found.color10,
    };
    setDraft(next);
    persistThemePreference(next, `Tema "${found.name}" diterapkan untuk dashboard Anda.`);
  };

  const handleCustomColorChange = (slot: 'color60' | 'color30' | 'color10', value: string) => {
    setDraft((prev) => ({
      ...prev,
      presetId: 'custom',
      [slot]: value.toUpperCase(),
    }));
  };

  const handleUploadBgPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setIsUploadingBg(true);
    setFeedback(null);
    try {
      const compressedDataUrl = await processThemeBackgroundImageFile(file);
      let finalUrl = compressedDataUrl;

      // Upload to server local archive first for ultra-light URL, fallback to Firebase Storage
      try {
        const res = await fetch('/api/theme/upload-bg', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userType,
            userId,
            imageDataUrl: compressedDataUrl,
          }),
        });
        if (res.ok) {
          const data = await res.json();
          if (data?.url) {
            finalUrl = data.url;
          }
        }
      } catch {}

      if (finalUrl === compressedDataUrl) {
        try {
          const cloudUrl = await uploadToCloudStorage(compressedDataUrl, {
            folder: 'theme_backgrounds',
            customFileName: `theme_${userType}_${userId}_${Date.now()}.jpg`,
          });
          if (cloudUrl) finalUrl = cloudUrl;
        } catch {}
      }

      const next: UserThemePreference = {
        ...draft,
        presetId: draft.presetId === 'default' ? 'custom' : draft.presetId,
        backgroundImageUrl: finalUrl,
        backgroundOpacity:
          typeof draft.backgroundOpacity === 'number' ? draft.backgroundOpacity : 35,
      };
      setDraft(next);
      await persistThemePreference(next, 'Foto background dashboard berhasil diupload dan diterapkan.');
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Gagal mengunggah foto background.',
      });
    } finally {
      setIsUploadingBg(false);
    }
  };

  const handleRemoveBgPhoto = async () => {
    const next: UserThemePreference = {
      ...draft,
      backgroundImageUrl: '',
    };
    setDraft(next);
    await persistThemePreference(next, 'Foto background berhasil dihapus.');
  };

  const handleResetDefault = async () => {
    const next: UserThemePreference = {
      ...DEFAULT_THEME_PREFERENCE,
      updatedAt: new Date().toISOString(),
    };
    setDraft(next);
    await persistThemePreference(next, 'Tema dikembalikan ke Default Koperasi HWS.');
  };

  const activePreset = THEME_PRESETS.find((p) => p.id === draft.presetId);
  const previewIsDark = isDarkColor(normalizeHex(draft.color30, '#FFFFFF'));
  const previewAccentFg = getContrastTextColor(normalizeHex(draft.color10, '#072A21'));
  const bgOpacityPct = Math.max(0, Math.min(100, Number(draft.backgroundOpacity ?? 35)));

  return (
    <div className="bg-white/95 backdrop-blur-2xl border border-white text-[#07261e] w-full rounded-3xl lg:rounded-2xl lg:border-[#082d23]/12 shadow-2xl lg:shadow-sm overflow-hidden">
      {/* Mobile Header */}
      <div className="px-5 py-3.5 hws-navy-pattern-header border-b border-white/15 flex justify-between items-center text-white lg:hidden">
        <div className="flex items-center gap-2">
          <Palette className="w-4 h-4 text-amber-300" />
          <h3 className="text-sm font-extrabold">Pengaturan Warna & Tema</h3>
        </div>
        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            className="w-7 h-7 rounded-lg bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="p-4 sm:p-5 space-y-4">
        {/* Info Banner */}
        <div className="p-3 rounded-2xl hws-glass-subcard flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-800 border border-amber-200 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="font-extrabold text-[#07261e]">
                Tema Pribadi: {userName} ({userType === 'admin' ? currentAdmin?.role.replace('_', ' ').toUpperCase() : 'ANGGOTA'})
              </div>
              <div className="text-[11px] text-slate-600 leading-tight mt-0.5">
                Perubahan warna hanya berlaku pada dashboard akun Anda setelah login (tidak mengubah halaman login atau akun pengguna lain).
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleResetDefault}
            disabled={isSaving}
            className="px-3 py-1.5 rounded-xl bg-white/90 hover:bg-white border border-[#082d23]/15 text-[#07261e] text-[11px] font-bold flex items-center gap-1.5 shrink-0 cursor-pointer self-end sm:self-center shadow-xs"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Default</span>
          </button>
        </div>

        {/* Feedback Alert */}
        {feedback && (
          <div
            className={`p-2.5 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                : 'bg-rose-50 border-rose-300 text-rose-800'
            }`}
          >
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{feedback.text}</span>
            </span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Compact Live Preview + Active Palette Proportions (60% / 30% / 10%) */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-stretch">
          <div
            className="md:col-span-5 rounded-2xl border border-[#082d23]/15 overflow-hidden relative min-h-[120px] flex flex-col shadow-sm"
            style={{ backgroundColor: normalizeHex(draft.color60) }}
          >
            {draft.backgroundImageUrl && (
              <div
                className="absolute inset-0 bg-cover bg-center pointer-events-none"
                style={{
                  backgroundImage: `url("${draft.backgroundImageUrl}")`,
                  opacity: bgOpacityPct / 100,
                }}
              />
            )}
            <div
              className="relative z-10 px-3 py-2 flex items-center justify-between text-[10px] font-black shadow-xs"
              style={{
                backgroundColor: normalizeHex(draft.color10),
                color: previewAccentFg,
              }}
            >
              <span>KOPERASI HWS</span>
              <span className="px-1.5 py-0.5 rounded bg-black/15 text-[8.5px]">Preview 10%</span>
            </div>
            <div className="relative z-10 p-2.5 flex-1 flex items-center justify-center">
              <div
                className="w-full rounded-xl p-2.5 border shadow-sm backdrop-blur-md"
                style={{
                  backgroundColor: normalizeHex(draft.color30),
                  color: previewIsDark ? '#F3F4F6' : '#0F172A',
                  borderColor: previewIsDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.1)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-extrabold">
                      {activePreset
                        ? `${activePreset.number}. ${activePreset.name}`
                        : draft.presetId === 'custom'
                        ? 'Tema Custom Pilihan Anda'
                        : 'Tema Default Koperasi HWS'}
                    </div>
                    <div className="text-[9px] opacity-75">
                      {activePreset?.mood || 'Atur komposisi 60% • 30% • 10%'}
                    </div>
                  </div>
                  <span
                    className="px-2 py-1 rounded-lg text-[9px] font-black shrink-0"
                    style={{
                      backgroundColor: normalizeHex(draft.color10),
                      color: previewAccentFg,
                    }}
                  >
                    Tombol 10%
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Selected Palette Breakdown */}
          <div className="md:col-span-7 hws-glass-subcard rounded-2xl p-3 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600">
                Komposisi Warna Aktif (60% / 30% / 10%)
              </span>
              {activePreset && (
                <span className="text-[10px] font-bold text-amber-700 truncate">
                  {activePreset.mood}
                </span>
              )}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {[
                {
                  pct: '60%',
                  label: activePreset?.name60 || 'Latar Utama',
                  hex: normalizeHex(draft.color60),
                  usage: activePreset?.usage60 || 'Latar belakang layar',
                },
                {
                  pct: '30%',
                  label: activePreset?.name30 || 'Kartu & Panel',
                  hex: normalizeHex(draft.color30),
                  usage: activePreset?.usage30 || 'Kartu konten & modal',
                },
                {
                  pct: '10%',
                  label: activePreset?.name10 || 'Aksen Utama',
                  hex: normalizeHex(draft.color10),
                  usage: activePreset?.usage10 || 'Tombol & header aktif',
                },
              ].map((item) => (
                <div
                  key={item.pct}
                  className="p-2 rounded-xl border border-[#082d23]/10 bg-white/75 space-y-1 min-w-0"
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className="w-3.5 h-3.5 rounded border border-black/15 shrink-0"
                      style={{ backgroundColor: item.hex }}
                    />
                    <span className="text-[10px] font-black text-[#07261e]">{item.pct}</span>
                    <span className="text-[9px] font-mono text-slate-500 truncate">{item.hex}</span>
                  </div>
                  <div className="text-[10px] font-bold text-[#07261e] truncate">{item.label}</div>
                  <div className="text-[8.5px] text-slate-500 font-mono truncate">
                    {hexToRgbString(item.hex)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* 20 PRESET + DEFAULT + CUSTOM (KOTAK KECIL) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-[#07261e] flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5 text-amber-600" />
              Pilihan Tema Warna (20 Preset + Default + Custom)
            </span>
            <span className="text-[10px] text-slate-500 font-semibold">
              Klik kotak kecil untuk menerapkan tema
            </span>
          </div>

          <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-11 gap-1.5">
            {/* Default Tile */}
            <button
              type="button"
              onClick={() => handleSelectPreset('default')}
              title="Tema Default Koperasi HWS (Hijau Navy & Dominan Putih)"
              className={`relative p-1.5 rounded-lg border text-left transition-all cursor-pointer flex flex-col gap-1 ${
                draft.presetId === 'default'
                  ? 'border-amber-500 ring-2 ring-amber-400/60 bg-amber-50/90 shadow-sm'
                  : 'border-[#082d23]/15 bg-white/80 hover:bg-white'
              }`}
            >
              <div className="h-4 w-full rounded overflow-hidden flex border border-black/10">
                <span className="w-[60%] h-full bg-[#F4F8F6]" />
                <span className="w-[30%] h-full bg-white" />
                <span className="w-[10%] h-full bg-[#072A21]" />
              </div>
              <div className="flex items-center justify-between gap-0.5">
                <span className="text-[8.5px] font-extrabold text-[#07261e] truncate">Default</span>
                {draft.presetId === 'default' && (
                  <Check className="w-2.5 h-2.5 text-amber-700 shrink-0" />
                )}
              </div>
            </button>

            {/* 20 Color Presets (Compact Small Cards) */}
            {THEME_PRESETS.map((preset) => {
              const isSelected = draft.presetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectPreset(preset.id)}
                  title={`${preset.number}. ${preset.name} (${preset.mood}) — 60% ${preset.color60} | 30% ${preset.color30} | 10% ${preset.color10}`}
                  className={`relative p-1.5 rounded-lg border text-left transition-all cursor-pointer flex flex-col gap-1 ${
                    isSelected
                      ? 'border-amber-500 ring-2 ring-amber-400/60 bg-amber-50/90 shadow-sm scale-[1.02]'
                      : 'border-[#082d23]/15 bg-white/80 hover:bg-white hover:border-[#082d23]/30'
                  }`}
                >
                  <div className="h-4 w-full rounded overflow-hidden flex border border-black/10">
                    <span className="w-[60%] h-full" style={{ backgroundColor: preset.color60 }} />
                    <span className="w-[30%] h-full" style={{ backgroundColor: preset.color30 }} />
                    <span className="w-[10%] h-full" style={{ backgroundColor: preset.color10 }} />
                  </div>
                  <div className="flex items-center justify-between gap-0.5">
                    <span className="text-[8.5px] font-extrabold text-[#07261e] truncate">
                      {preset.number}. {preset.shortName}
                    </span>
                    {isSelected && <Check className="w-2.5 h-2.5 text-amber-700 shrink-0" />}
                  </div>
                </button>
              );
            })}

            {/* Custom Tile */}
            <button
              type="button"
              onClick={() => setDraft((prev) => ({ ...prev, presetId: 'custom' }))}
              title="Tema Custom: Atur Warna 60%, 30%, 10% & Foto Background"
              className={`relative p-1.5 rounded-lg border text-left transition-all cursor-pointer flex flex-col gap-1 ${
                draft.presetId === 'custom'
                  ? 'border-amber-500 ring-2 ring-amber-400/60 bg-amber-50/90 shadow-sm'
                  : 'border-dashed border-[#082d23]/30 bg-white/75 hover:bg-white'
              }`}
            >
              <div
                className="h-4 w-full rounded overflow-hidden flex border border-black/10"
                style={{
                  background: `linear-gradient(90deg, ${normalizeHex(draft.color60)} 0% 60%, ${normalizeHex(draft.color30)} 60% 90%, ${normalizeHex(draft.color10)} 90% 100%)`,
                }}
              />
              <div className="flex items-center justify-between gap-0.5">
                <span className="text-[8.5px] font-extrabold text-[#07261e] truncate">Custom</span>
                {draft.presetId === 'custom' && (
                  <Check className="w-2.5 h-2.5 text-amber-700 shrink-0" />
                )}
              </div>
            </button>
          </div>
        </div>

        {/* CUSTOM THEME CONTROLS (60% / 30% / 10% + BACKGROUND PHOTO + OPACITY) */}
        <div className="hws-glass-subcard rounded-2xl p-3.5 space-y-3.5 border border-[#082d23]/12">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-[#07261e] flex items-center gap-1.5">
              <Sliders className="w-3.5 h-3.5 text-amber-600" />
              Tema Custom (Warna 60% • 30% • 10% & Background Foto)
            </span>
            <span className="text-[10px] font-bold text-slate-500">Ubah sesuai keinginan</span>
          </div>

          {/* 1. Custom 60% / 30% / 10% Color Pickers */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {[
              {
                key: 'color60' as const,
                title: 'Warna 60% (Latar Utama)',
                value: draft.color60,
              },
              {
                key: 'color30' as const,
                title: 'Warna 30% (Kartu & Panel)',
                value: draft.color30,
              },
              {
                key: 'color10' as const,
                title: 'Warna 10% (Tombol & Header)',
                value: draft.color10,
              },
            ].map((slot) => (
              <div
                key={slot.key}
                className="p-2.5 rounded-xl bg-white/80 border border-[#082d23]/12 space-y-1.5"
              >
                <label className="text-[10.5px] font-bold text-[#07261e] block">
                  {slot.title}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={normalizeHex(slot.value)}
                    onChange={(e) => handleCustomColorChange(slot.key, e.target.value)}
                    className="w-9 h-8 rounded-lg border border-black/15 cursor-pointer bg-transparent p-0.5 shrink-0"
                  />
                  <input
                    type="text"
                    value={slot.value}
                    onChange={(e) => handleCustomColorChange(slot.key, e.target.value)}
                    maxLength={7}
                    className="w-full px-2 py-1.5 rounded-lg border border-[#082d23]/15 bg-white text-xs font-mono font-bold text-[#07261e] uppercase"
                    placeholder="#FFFFFF"
                  />
                </div>
                <div className="text-[9px] font-mono text-slate-500">
                  {hexToRgbString(normalizeHex(slot.value))}
                </div>
              </div>
            ))}
          </div>

          {/* 2. Background Foto Upload & 3. Transparansi Slider */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-[#082d23]/10">
            <div className="space-y-2">
              <div className="text-[11px] font-bold text-[#07261e] flex items-center gap-1.5">
                <ImageIcon className="w-3.5 h-3.5 text-sky-700" />
                <span>Background Foto Dashboard</span>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleUploadBgPhoto}
                className="hidden"
              />
              <div className="flex items-center gap-2.5">
                {draft.backgroundImageUrl ? (
                  <div className="w-14 h-11 rounded-xl border border-[#082d23]/20 overflow-hidden shrink-0 bg-slate-200">
                    <img
                      src={draft.backgroundImageUrl}
                      alt="Background Tema"
                      className="w-full h-full object-cover"
                    />
                  </div>
                ) : (
                  <div className="w-14 h-11 rounded-xl border border-dashed border-[#082d23]/25 flex items-center justify-center text-slate-400 shrink-0">
                    <ImageIcon className="w-4 h-4" />
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isUploadingBg}
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3 py-1.5 rounded-xl bg-white hover:bg-emerald-50 border border-[#082d23]/20 text-[#07261e] text-[11px] font-extrabold flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>
                      {isUploadingBg
                        ? 'Mengunggah...'
                        : draft.backgroundImageUrl
                        ? 'Ganti Foto'
                        : 'Upload Foto'}
                    </span>
                  </button>
                  {draft.backgroundImageUrl && (
                    <button
                      type="button"
                      onClick={handleRemoveBgPhoto}
                      disabled={isSaving}
                      className="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Hapus Foto</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* 3. Slider Transparansi Foto Background */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold text-[#07261e]">Transparansi Foto Background</span>
                <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 border border-amber-200 font-mono font-black text-[10px]">
                  {bgOpacityPct}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={bgOpacityPct}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    backgroundOpacity: Number(e.target.value),
                  }))
                }
                className="w-full accent-amber-600 cursor-pointer"
              />
              <div className="flex justify-between text-[9.5px] text-slate-500 font-medium">
                <span>0% (Samar / Transparan)</span>
                <span>50%</span>
                <span>100% (Jelas Penuh)</span>
              </div>
            </div>
          </div>

          {/* Save Button */}
          <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-t border-[#082d23]/10">
            <span className="text-[10.5px] text-slate-600">
              Simpan perubahan agar warna & transparansi tetap tersimpan setiap kali Anda login.
            </span>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => persistThemePreference(draft)}
              className="px-4 py-2 hws-navy-pattern-header hover:brightness-110 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 shadow-md cursor-pointer shrink-0 disabled:opacity-50"
            >
              <Check className="w-4 h-4" />
              <span>{isSaving ? 'Menyimpan...' : 'Simpan Pengaturan Tema'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
