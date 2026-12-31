import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { isRunningInAndroidApk } from '../utils/androidBridge';

interface PWAInstallButtonProps {
  variant?: 'header' | 'card';
  onOpenApkTab?: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'header',
  onOpenApkTab,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || isRunningInAndroidApk()) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={
          variant === 'card'
            ? 'tap-target w-full flex items-center justify-center gap-2 rounded-xl bg-amber-400 hover:bg-amber-300 px-4 py-2.5 text-sm font-bold text-slate-950 transition cursor-pointer whitespace-nowrap shrink-0'
            : 'tap-target flex items-center gap-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 px-3 py-1.5 text-xs font-bold text-slate-950 transition cursor-pointer whitespace-nowrap shrink-0'
        }
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>{variant === 'card' ? 'Android WebAPK ஆக நிறுவு (Install App)' : 'Install App'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            variant === 'card'
              ? 'tap-target w-full flex items-center justify-center gap-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 px-4 py-2.5 text-sm font-bold text-white transition cursor-pointer whitespace-nowrap shrink-0'
              : 'tap-target flex items-center gap-1.5 rounded-xl bg-white/15 hover:bg-white/25 px-3 py-1.5 text-xs font-semibold text-white transition cursor-pointer whitespace-nowrap shrink-0'
          }
        >
          <Smartphone className="w-4 h-4 shrink-0" />
          <span>Install on iOS</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl border border-slate-200 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-bold text-slate-900">iPhone / iPad-ல் நிறுவுவது எப்படி</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close guide"
                  className="tap-target flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="text-sm text-slate-600 space-y-2 list-decimal list-inside">
                <li>
                  Safari கீழ் பட்டியில் உள்ள <strong>Share</strong> பொத்தானைத் தட்டவும்.
                </li>
                <li>
                  கீழே நகர்த்தி <strong>Add to Home Screen</strong> என்பதைத் தேர்ந்தெடுக்கவும்.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="tap-target w-full rounded-xl bg-indigo-700 hover:bg-indigo-800 py-2.5 text-sm font-semibold text-white transition cursor-pointer"
              >
                சரி, புரிந்தது
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  if (!onOpenApkTab) {
    return null;
  }

  if (variant === 'card') {
    return (
      <button
        type="button"
        onClick={onOpenApkTab}
        className="tap-target w-full flex items-center justify-center gap-2 rounded-xl bg-amber-400 hover:bg-amber-300 px-4 py-2.5 text-sm font-bold text-slate-950 transition cursor-pointer whitespace-nowrap shrink-0"
      >
        <Smartphone className="w-4 h-4 shrink-0" />
        <span>Chrome Menu (⋮) &gt; Install App / Add to Home Screen</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onOpenApkTab}
      className="tap-target flex items-center gap-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 px-3 py-1.5 text-xs font-bold text-slate-950 transition cursor-pointer whitespace-nowrap shrink-0"
    >
      <Download className="w-4 h-4 shrink-0" />
      <span>APK / App</span>
    </button>
  );
};
