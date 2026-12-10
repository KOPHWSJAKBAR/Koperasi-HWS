import React, { useState, useEffect } from 'react';
import {
  promptInstallDirectly,
  directDownload,
  installAndDownload,
  isAppInstalled,
  hasDeferredPrompt,
  DownloadPackageType,
} from '../lib/pwaInstall';
import { LogoHws } from '../lib/logo';
import {
  Smartphone,
  Download,
  CheckCircle2,
  X,
  Laptop,
  Apple,
  ExternalLink,
  ShieldCheck,
  Zap,
  Database,
  FileCode,
  HardDrive,
  RefreshCw,
} from 'lucide-react';

interface InstallAppModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const InstallAppModal: React.FC<InstallAppModalProps> = ({ isOpen, onClose }) => {
  const [installed, setInstalled] = useState(false);
  const [canPrompt, setCanPrompt] = useState(false);
  const [iosGuideOpen, setIosGuideOpen] = useState(false);
  const [androidGuideOpen, setAndroidGuideOpen] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [selectedDeviceTab, setSelectedDeviceTab] = useState<'all' | 'android' | 'ios' | 'pc'>('all');
  const [notificationMsg, setNotificationMsg] = useState<{
    text: string;
    type: 'success' | 'info' | 'warn';
  } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const rawOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const currentAppUrl =
    !rawOrigin || /localhost|127\.0\.0\.1|0\.0\.0\.0/i.test(rawOrigin)
      ? 'https://ais-pre-ceuwz66sqfjoknexm5gbdu-284535189588.asia-southeast1.run.app'
      : rawOrigin.replace('://ais-dev-', '://ais-pre-');

  const handleCopyLink = () => {
    try {
      if (navigator.clipboard) {
        navigator.clipboard.writeText(currentAppUrl);
      }
    } catch {}
    setCopiedLink(true);
    setNotificationMsg({
      text: '✓ Link resmi aplikasi berhasil disalin! Buka pada HP Android, iOS, atau PC untuk langsung terhubung realtime.',
      type: 'success',
    });
    setTimeout(() => setCopiedLink(false), 3000);
  };

  useEffect(() => {
    if (!isOpen) {
      setNotificationMsg(null);
      return;
    }
    setInstalled(isAppInstalled());
    setCanPrompt(hasDeferredPrompt());

    const handleReady = () => setCanPrompt(true);
    const handleInstalled = () => {
      setInstalled(true);
      setNotificationMsg({
        text: '✓ Koperasi HWS berhasil terpasang di perangkat Anda!',
        type: 'success',
      });
    };

    window.addEventListener('app:pwa_ready', handleReady);
    window.addEventListener('app:pwa_installed', handleInstalled);
    return () => {
      window.removeEventListener('app:pwa_ready', handleReady);
      window.removeEventListener('app:pwa_installed', handleInstalled);
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleDirectInstallClick = async () => {
    setIsProcessing(true);
    try {
      const res = await promptInstallDirectly();
      if (res.status === 'installed') {
        setInstalled(true);
        setNotificationMsg({ text: res.message, type: 'success' });
      } else if (res.status === 'already_installed') {
        setInstalled(true);
        setNotificationMsg({ text: res.message, type: 'info' });
      } else if (res.status === 'ios_guide') {
        setIosGuideOpen(true);
        setNotificationMsg({ text: res.message, type: 'info' });
      } else if (res.status === 'manual_android' || res.status === 'manual_pc') {
        setNotificationMsg({ text: res.message, type: 'info' });
      }
    } finally {
      setIsProcessing(false);
    }
  };

  // Tombol Pasang Device: Langsung download dari database dan otomatis install ke device yang dipilih
  const handleInstallDevice = async (type: DownloadPackageType) => {
    setIsProcessing(true);
    try {
      const res = await installAndDownload(type);
      if (res.status === 'installed' || res.status === 'already_installed') {
        setInstalled(true);
        setNotificationMsg({ text: res.message, type: 'success' });
      } else if (res.status === 'ios_guide') {
        setIosGuideOpen(true);
        setNotificationMsg({ text: res.message, type: 'info' });
      } else {
        setNotificationMsg({ text: res.message, type: 'success' });
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDownload = (type: DownloadPackageType) => {
    directDownload(type);
    let label = '';
    if (type === 'apk' || type === 'app') label = 'Launcher Resmi Android (Koperasi-HWS-Android.html)';
    else if (type === 'exe') label = 'PC Windows (.EXE)';
    else if (type === 'ios') label = 'iOS WebClip Profile';
    else if (type === 'database') label = 'Database Koperasi (koperasi_db.json)';
    else if (type === 'bat') label = 'Script Installer Windows (.BAT)';
    else if (type === 'google-services') label = 'Konfigurasi Firebase (google-services.json)';
    else label = 'Shortcut Desktop';

    setNotificationMsg({
      text: `✓ Berkas ${label} langsung terunduh ke perangkat Anda.`,
      type: 'success',
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#041d17]/55 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white/92 backdrop-blur-2xl text-[#07261e] border border-white w-full max-w-lg rounded-3xl shadow-2xl my-6 relative animate-in fade-in zoom-in-95 duration-150 flex flex-col max-h-[92vh] overflow-hidden">
        {/* Header */}
        <div className="p-4 sm:p-5 hws-navy-pattern-header border-b border-white/15 flex items-center justify-between text-white shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-white p-1 shrink-0 shadow flex items-center justify-center overflow-hidden">
              <LogoHws className="w-9 h-9" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-white">
                Pasang & Unduh Aplikasi Koperasi HWS
              </h3>
              <p className="text-[11px] text-white/75">
                Instalasi instan & unduh installer resmi terhubung database online
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1">
          {/* Tab Pilih Device */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-2 text-xs font-bold border-b border-slate-200">
            <button
              type="button"
              onClick={() => setSelectedDeviceTab('all')}
              className={`py-1.5 px-3 rounded-xl transition-all whitespace-nowrap cursor-pointer ${
                selectedDeviceTab === 'all'
                  ? 'hws-navy-pattern-header text-white font-black shadow'
                  : 'bg-white/90 border border-[#082d23]/15 text-slate-700 hover:text-[#07261e]'
              }`}
            >
              Semua Device
            </button>
            <button
              type="button"
              onClick={() => setSelectedDeviceTab('android')}
              className={`py-1.5 px-3 rounded-xl transition-all whitespace-nowrap cursor-pointer flex items-center gap-1 ${
                selectedDeviceTab === 'android'
                  ? 'hws-navy-pattern-header text-white font-black shadow'
                  : 'bg-white/90 border border-[#082d23]/15 text-slate-700 hover:text-[#07261e]'
              }`}
            >
              <span>🤖 Android</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedDeviceTab('pc')}
              className={`py-1.5 px-3 rounded-xl transition-all whitespace-nowrap cursor-pointer flex items-center gap-1 ${
                selectedDeviceTab === 'pc'
                  ? 'hws-navy-pattern-header text-white font-black shadow'
                  : 'bg-white/90 border border-[#082d23]/15 text-slate-700 hover:text-[#07261e]'
              }`}
            >
              <span>💻 PC Windows</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedDeviceTab('ios')}
              className={`py-1.5 px-3 rounded-xl transition-all whitespace-nowrap cursor-pointer flex items-center gap-1 ${
                selectedDeviceTab === 'ios'
                  ? 'hws-navy-pattern-header text-white font-black shadow'
                  : 'bg-white/90 border border-[#082d23]/15 text-slate-700 hover:text-[#07261e]'
              }`}
            >
              <span>🍏 Apple iOS</span>
            </button>
          </div>

          {/* Status Notification */}
          {notificationMsg && (
            <div
              className={`p-3 rounded-2xl text-xs flex items-start gap-2 border ${
                notificationMsg.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-sky-50 border-sky-200 text-sky-800'
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{notificationMsg.text}</span>
            </div>
          )}

          {/* UTAMA: TOMBOL PASANG CEPAT KE PERANGKAT AKTIF */}
          {(selectedDeviceTab === 'all' || selectedDeviceTab === 'android' || selectedDeviceTab === 'pc') && (
            <div className="p-4 hws-navy-pattern-header rounded-2xl space-y-2.5 shadow-lg text-white">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="p-1.5 bg-amber-400 text-[#07261e] rounded-lg">
                    <Zap className="w-4 h-4 fill-[#07261e]" />
                  </span>
                  <div>
                    <div className="text-xs font-black text-white">
                      Instal Langsung ke Perangkat Ini
                    </div>
                    <div className="text-[10px] text-white/80">
                      {installed
                        ? 'Aplikasi telah terpasang di perangkat Anda'
                        : 'Terhubung langsung ke server & Cloud Firestore Koperasi HWS'}
                    </div>
                  </div>
                </div>
                {installed && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/25 text-emerald-200 text-[10px] font-bold border border-emerald-300/40">
                    Terpasang ✓
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={handleDirectInstallClick}
                disabled={isProcessing}
                className="w-full py-3 bg-white hover:bg-amber-50 active:scale-[0.99] text-[#07261e] font-black text-xs sm:text-sm rounded-xl shadow-md flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
              >
                <Smartphone className="w-4 h-4 text-[#07261e]" />
                <span>
                  {isProcessing
                    ? 'Sedang Memproses Pemasangan...'
                    : installed
                    ? '✓ Buka / Perbarui Aplikasi Terpasang'
                    : '⚡ Pasang Sekarang (Otomatis ke Layar Utama)'}
                </span>
              </button>
            </div>
          )}

          {/* PILIHAN MENU DOWNLOAD SESUAI PERANGKAT YANG DIPILIH */}
          <div className="space-y-3 pt-1">
            <div className="text-[11px] font-bold text-slate-600 uppercase tracking-wider flex items-center justify-between">
              <span>
                {selectedDeviceTab === 'all'
                  ? 'Pilih Perangkat & Menu Download:'
                  : `Menu Unduhan & Pemasangan (${selectedDeviceTab.toUpperCase()}):`}
              </span>
              <span className="text-[10px] text-emerald-700 font-mono font-bold">Database Online</span>
            </div>

            {/* 1. Android Card */}
            {(selectedDeviceTab === 'all' || selectedDeviceTab === 'android') && (
              <div className="p-3.5 hws-glass-subcard hover:bg-white rounded-2xl space-y-2.5 transition-colors">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center text-xl shrink-0 font-bold border border-emerald-200">
                      🤖
                    </div>
                    <div>
                      <div className="text-xs font-extrabold text-[#07261e] flex items-center gap-1.5 flex-wrap">
                        <span>Android (Smartphone & Tablet)</span>
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold">
                          PWA Resmi & Launcher Online
                        </span>
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 font-bold">
                          Demo Off (Produksi)
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-600 mt-0.5">
                        Tersinkronisasi otomatis dengan aplikasi versi web & cloud Firestore
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center flex-wrap">
                    <button
                      type="button"
                      onClick={() => handleInstallDevice('apk')}
                      disabled={isProcessing}
                      className="px-3 py-2 hws-navy-pattern-header hover:brightness-110 text-white text-xs font-black rounded-xl shadow-md flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
                      title="Pasang langsung aplikasi Koperasi HWS ke layar utama Android"
                    >
                      <Zap className="w-3.5 h-3.5 text-amber-300" />
                      <span>Pasang Cepat</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownload('app')}
                      className="px-2.5 py-2 bg-white/90 hover:bg-white text-emerald-700 border border-emerald-200 text-xs font-bold rounded-xl flex items-center gap-1 transition-colors cursor-pointer shadow-sm"
                      title="Unduh Launcher Android resmi yang langsung membuka URL Koperasi HWS"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Launcher Android</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAndroidGuideOpen(!androidGuideOpen)}
                      className="px-2.5 py-2 bg-white/90 hover:bg-white text-emerald-700 border border-emerald-200 text-xs font-bold rounded-xl flex items-center gap-1 transition-colors cursor-pointer shadow-sm"
                      title="Petunjuk pemasangan di Android"
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                      <span>Cara Pasang</span>
                    </button>
                  </div>
                </div>

                {androidGuideOpen && (
                  <div className="p-3 bg-emerald-50/70 rounded-xl border border-emerald-200 text-[11px] text-slate-700 space-y-2">
                    <div className="font-bold text-emerald-800 flex items-center gap-1.5">
                      <span>📱</span>
                      <span>Petunjuk Pemasangan Resmi di Android (Terhubung Cloud Firestore):</span>
                    </div>
                    <div className="space-y-1.5 pl-1 text-slate-700">
                      <div className="flex items-start gap-1.5">
                        <span className="font-bold text-amber-700 shrink-0">1.</span>
                        <span>Buka link resmi Koperasi HWS di browser <b>Google Chrome</b> pada HP Android Anda, atau buka berkas <b>Koperasi-HWS-Android.html</b> yang terunduh.</span>
                      </div>
                      <div className="flex items-start gap-1.5">
                        <span className="font-bold text-amber-700 shrink-0">2.</span>
                        <span>Ketuk tombol <b>"Pasang Cepat"</b> atau menu titik tiga Chrome (⋮) lalu pilih <b>"Instal Aplikasi"</b> / <b>"Tambahkan ke Layar Utama"</b>.</span>
                      </div>
                      <div className="flex items-start gap-1.5">
                        <span className="font-bold text-emerald-700 shrink-0">3.</span>
                        <span>Ikon resmi <b>Koperasi HWS</b> langsung terpasang di layar utama HP Anda dan pendaftaran anggota baru otomatis masuk ke database Cloud Firestore.</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 2. Apple iOS Card */}
            {(selectedDeviceTab === 'all' || selectedDeviceTab === 'ios') && (
              <div className="p-3.5 hws-glass-subcard hover:bg-white rounded-2xl space-y-2.5 transition-colors">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center text-xl shrink-0 font-bold border border-sky-200">
                      🍏
                    </div>
                    <div>
                      <div className="text-xs font-extrabold text-[#07261e] flex items-center gap-1.5">
                        <span>Apple iOS (iPhone & iPad)</span>
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 border border-sky-200 font-bold">
                          iOS 14+
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-600 mt-0.5">
                        Profil WebClip resmi Apple & PWA Layar Utama Safari
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                    <button
                      type="button"
                      onClick={() => handleInstallDevice('ios')}
                      disabled={isProcessing}
                      className="px-3.5 py-2 hws-navy-pattern-header hover:brightness-110 text-white text-xs font-black rounded-xl shadow-md flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
                      title="Tombol Pasang: profil iOS terdownload dari database & siap pasang"
                    >
                      <Zap className="w-3.5 h-3.5 text-amber-300" />
                      <span>Pasang ke iOS</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIosGuideOpen(!iosGuideOpen)}
                      className="px-2.5 py-2 bg-white/90 hover:bg-white text-sky-700 border border-sky-200 text-xs font-bold rounded-xl flex items-center gap-1 shrink-0 transition-colors cursor-pointer shadow-sm"
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                      <span>Petunjuk</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownload('ios')}
                      className="p-2 bg-white/90 hover:bg-white text-sky-700 border border-sky-200 text-xs font-bold rounded-xl transition-colors cursor-pointer shadow-sm"
                      title="Unduh Profil .mobileconfig dari database"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {iosGuideOpen && (
                  <div className="p-3 bg-sky-50/70 rounded-xl border border-sky-200 text-[11px] text-slate-700 space-y-1.5">
                    <div className="font-bold text-sky-800 flex items-center gap-1">
                      <span>📱</span> Cara Pasang di iPhone/iPad:
                    </div>
                    <div className="space-y-1 pl-1 text-slate-700">
                      <div>1. Buka halaman ini melalui browser <b>Safari</b>.</div>
                      <div>2. Ketuk tombol <b>Bagikan (Share 📤)</b> di bilah bawah Safari.</div>
                      <div>3. Pilih <b>"Tambah ke Layar Utama" (Add to Home Screen)</b>.</div>
                      <div>4. Ikon resmi Koperasi HWS akan langsung terpasang di layar utama iPhone Anda!</div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 3. PC Windows Desktop Card */}
            {(selectedDeviceTab === 'all' || selectedDeviceTab === 'pc') && (
              <div className="p-3.5 hws-glass-subcard hover:bg-white rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center text-xl shrink-0 font-bold border border-amber-200">
                    💻
                  </div>
                  <div>
                    <div className="text-xs font-extrabold text-[#07261e] flex items-center gap-1.5">
                      <span>PC Desktop (Windows & Mac)</span>
                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 font-bold">
                        Setup .EXE & Desktop App
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-600 mt-0.5">
                      Tombol pasang langsung terdownload dari database & otomatis install ke PC
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                  <button
                    type="button"
                    onClick={() => handleInstallDevice('exe')}
                    disabled={isProcessing}
                    className="px-3.5 py-2 hws-navy-pattern-header hover:brightness-110 text-white text-xs font-black rounded-xl shadow-md flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
                    title="Tombol Pasang: langsung download database dan otomatis install ke PC"
                  >
                    <Zap className="w-3.5 h-3.5 text-amber-300" />
                    <span>Pasang ke PC</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownload('exe')}
                    className="px-2.5 py-2 bg-white/90 hover:bg-white text-amber-700 border border-amber-200 text-xs font-bold rounded-xl flex items-center gap-1 transition-colors cursor-pointer shadow-sm"
                    title="Unduh Berkas .EXE Manual dari database"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>.EXE</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownload('bat')}
                    className="px-2 py-2 bg-white/90 hover:bg-white text-amber-700 border border-amber-200 text-xs font-bold rounded-xl flex items-center gap-1 transition-colors cursor-pointer shadow-sm"
                    title="Unduh Script Batch Installer Windows (.BAT)"
                  >
                    <span>.BAT</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Link Resmi Realtime Online Perangkat Baru (Android, iOS, PC, Web) */}
          <div className="p-3.5 hws-glass-subcard rounded-2xl space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-[#07261e]">
              <span className="flex items-center gap-1.5 text-[#0a3b2e]">
                <ExternalLink className="w-4 h-4 text-amber-600" />
                <span>Link Resmi Realtime Online:</span>
              </span>
              <span className="text-[10px] text-emerald-700 font-mono font-bold">Tersinkronisasi ⚡</span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={currentAppUrl}
                className="w-full bg-white/90 border border-[#082d23]/20 rounded-xl px-3 py-2 text-xs font-mono text-[#07261e] select-all focus:outline-none"
              />
              <button
                type="button"
                onClick={handleCopyLink}
                className={`px-3 py-2 rounded-xl text-xs font-bold shrink-0 transition-all cursor-pointer flex items-center gap-1.5 ${
                  copiedLink
                    ? 'bg-emerald-600 text-white font-black'
                    : 'hws-navy-pattern-header hover:brightness-110 text-white font-bold'
                }`}
              >
                {copiedLink ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Tersalin!</span>
                  </>
                ) : (
                  <>
                    <span>Salin Link</span>
                  </>
                )}
              </button>
            </div>
            <p className="text-[10px] text-slate-600 leading-relaxed">
              Buka link ini pada perangkat baru mana pun (HP Android, iPhone/iPad, Laptop/PC). Aplikasi langsung terhubung ke database online realtime tanpa meniban data anggota lama.
            </p>
          </div>

          {/* Security & Cloud integration note */}
          <div className="pt-3 border-t border-slate-200 text-[10px] text-slate-600 text-center flex items-center justify-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            <span>
              Terintegrasi realtime online dengan AI Studio & database cloud Koperasi HWS.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
