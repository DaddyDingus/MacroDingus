import TrackingModeCard from "../components/TrackingModeCard";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Check, Palette, Ruler, CalendarDays, CookingPot, ChevronDown, ChevronRight, AlertTriangle, LogOut, User, Users, Activity, Sparkles, Download, Upload, Database, RefreshCw, ShieldCheck, Share2, Globe2, Smartphone, Footprints, KeyRound } from "lucide-react";
import { useAuthStatus, useLogout } from "../api/auth";
import { useCoachStatus, useSaveProfile } from "../api/coach";
import { useTheme, THEME_CATALOG } from "../lib/theme";
import { useEnergyUnit, energyUnitLabel, type EnergyUnit } from "../lib/energyUnit";
import { useWeightUnit, type WeightUnit } from "../lib/weightUnit";
import { nameInitial } from "../lib/nameInitial";
import { useMacroView, type MacroView } from "../lib/macroView";
import { staggerStyle } from "../lib/stagger";
import ClearAccountDataSheet from "../components/ClearAccountDataSheet";
import ChangeCheckInDaySheet from "../components/ChangeCheckInDaySheet";
import RenameAccountSheet from "../components/RenameAccountSheet";
import EditBodyProfileSheet from "../components/EditBodyProfileSheet";
import AiSettingsSheet from "../components/AiSettingsSheet";
import CookwareSheet from "../components/CookwareSheet";
import RestoreAccountDataSheet from "../components/RestoreAccountDataSheet";
import { useExportAccountData, useRunServerBackup, useServerBackupStatus } from "../api/account";
import { localDateString } from "../lib/date";
import { ANDROID_UPDATE_CHECK_EVENT } from "../components/AndroidUpdatePrompt";

const ENERGY_UNITS: EnergyUnit[] = ["kcal", "kj"];
const WEIGHT_UNITS: WeightUnit[] = ["kg", "lb"];
const MACRO_VIEWS: MacroView[] = ["remaining", "consumed"];
const MACRO_VIEW_LABELS: Record<MacroView, string> = { remaining: "Remaining", consumed: "Consumed" };
const DAY_LABELS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function SectionHeader({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <div className="px-4 py-2.5 border-b border-line flex items-center gap-2">
      {icon}
      <span className="text-sm font-medium">{label}</span>
    </div>
  );
}

export default function MoreScreen() {
  const navigate = useNavigate();
  const authStatus = useAuthStatus();
  const logout = useLogout();
  const coachStatus = useCoachStatus();
  const saveProfile = useSaveProfile();
  const exportAccount = useExportAccountData();
  const backupStatus = useServerBackupStatus();
  const runBackup = useRunServerBackup();
  const { theme, setTheme } = useTheme();
  const { unit: energyUnit, setUnit: setEnergyUnit } = useEnergyUnit();
  const { unit: weightUnit, setUnit: setWeightUnit } = useWeightUnit();
  const { view: macroView, setView: setMacroView } = useMacroView();
  const [showClearData, setShowClearData] = useState(false);
  const [showCheckInDaySheet, setShowCheckInDaySheet] = useState(false);
  const [showRenameSheet, setShowRenameSheet] = useState(false);
  const [showBodyProfileSheet, setShowBodyProfileSheet] = useState(false);
  const [showAiSettingsSheet, setShowAiSettingsSheet] = useState(false);
  const [showCookwareSheet, setShowCookwareSheet] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [sharedLink, setSharedLink] = useState<"pwa" | "apk" | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const shareTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (shareTimer.current) clearTimeout(shareTimer.current); }, []);
  const restoreInputRef = useRef<HTMLInputElement>(null);

  let block = 0;
  const name = authStatus.data?.user?.name ?? "";
  const isAdmin = authStatus.data?.user?.role === "admin";
  const initial = nameInitial(name);
  const profile = coachStatus.data?.profile ?? null;
  const selectedTheme = THEME_CATALOG.find((t) => t.id === theme)!;
  const lastBackupLabel = backupStatus.data?.lastBackupAt
    ? new Date(backupStatus.data.lastBackupAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })
    : backupStatus.isLoading ? "Checking…" : "Not created yet";

  function downloadAccountExport() {
    exportAccount.mutate(undefined, {
      onSuccess: (data) => {
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `macrodaddy-export-${localDateString()}.json`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
      },
    });
  }

  async function shareApp(kind: "pwa" | "apk") {
    const canonicalOrigin = "https://macrodaddy.tail984e80.ts.net";
    const url = kind === "apk" ? `${canonicalOrigin}/api/android/apk` : `${canonicalOrigin}/`;
    const title = kind === "apk" ? "MacroDaddy for Android" : "MacroDaddy";
    setShareError(null);
    if (navigator.share) {
      try {
        await navigator.share({ title, text: kind === "apk" ? "Download the MacroDaddy Android app" : "Open MacroDaddy", url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      if (shareTimer.current) clearTimeout(shareTimer.current);
      setSharedLink(kind);
      shareTimer.current = setTimeout(() => setSharedLink(null), 2_000);
    } catch {
      setShareError("Couldn't share or copy the link. Please try again.");
    }
  }

  return (
    <div data-rubber-band-surface className="min-h-dvh pb-24">
      <header className="px-4 pt-5 pb-3">
        <p className="text-[11px] text-muted">Preferences &amp; Account</p>
        <h1 className="text-2xl font-semibold tracking-tight mt-0.5">More</h1>
      </header>

      <main className="px-4 space-y-4 max-w-md mx-auto">
        {shareError && <p role="alert" className="text-xs text-protein">{shareError}</p>}
        {/* Profile header — same "gradient + radial glow" treatment as
            WizardIllustration, tinted with the app's own accent instead of a
            wizard-specific color, so this reads as an on-brand extension of
            that idiom rather than a new one. */}
        <div
          className="tile-enter relative rounded-2xl overflow-hidden border border-line bg-gradient-to-br from-[#2A1B33] via-[#171319] to-[#111418]"
          style={staggerStyle(block++, 60, 5)}
        >
          <div
            className="absolute inset-0 opacity-40"
            style={{ background: "radial-gradient(circle at 80% 15%, rgba(216,150,255,0.3), transparent 60%)" }}
          />
          <div className="relative px-4 py-4 flex flex-wrap items-center gap-3">
            <span className="shrink-0 w-12 h-12 rounded-full bg-accent/15 border border-accent/40 flex items-center justify-center text-accent text-lg font-semibold">
              {initial}
            </span>
            <div className="min-w-[4rem] flex-1">
              <p className="text-base font-semibold [overflow-wrap:anywhere]">{name || "—"}</p>
              <p className="text-xs text-muted mt-0.5 flex flex-wrap items-center gap-1.5">
                {isAdmin && <ShieldCheck size={12} className="text-accent" />}
                {isAdmin ? "Administrator account" : "Member account"}
              </p>
            </div>
            <button
              onClick={() => logout.mutate()}
              className="min-h-[44px] shrink-0 flex items-center gap-1.5 text-xs text-muted px-3 py-1.5 rounded-full border border-line active:bg-surface-raised"
            >
              <LogOut size={13} strokeWidth={2} />
              Log out
            </button>
          </div>
        </div>

        <TrackingModeCard />

        <section className="tile-enter border border-line bg-surface rounded-2xl overflow-hidden" style={staggerStyle(block++, 60, 5)}>
          <button
            type="button"
            onClick={() => setAppearanceOpen((open) => !open)}
            aria-expanded={appearanceOpen}
            aria-controls="appearance-options"
            /* Border is always 1px and only changes *color* on toggle — a
               border that appears and disappears changes the header's height
               by a pixel, which the collapse animation then has to fight
               (same reasoning as CollapsibleCard's own header). */
            className={`w-full px-4 py-2.5 flex flex-wrap items-center gap-2 text-left active:bg-surface-raised border-b transition-colors duration-150 ${appearanceOpen ? "border-line" : "border-transparent"}`}
          >
            <span className="flex items-center gap-2 flex-1 basis-[8rem] min-w-0 max-w-full">
              <Palette size={15} strokeWidth={2} className="text-muted shrink-0" />
              <span className="text-sm font-medium min-w-0 [overflow-wrap:anywhere]">Appearance</span>
            </span>
            <span className="flex items-center gap-2 min-w-0 max-w-full">
              <span className="w-4 h-4 rounded-full border border-line shrink-0" style={{ backgroundColor: selectedTheme.swatch }} />
              <span className="text-xs text-muted truncate max-w-32">{selectedTheme.label}</span>
              <ChevronDown
                size={16}
                strokeWidth={2.5}
                className={`text-muted shrink-0 transition-transform duration-200 ${appearanceOpen ? "rotate-180" : ""}`}
              />
            </span>
          </button>
          {/* Animated open/close, same grid-template-rows 0fr->1fr collapse
              every other expandable surface in the app uses (CollapsibleCard,
              MonthSection) — this list used to be a bare `{open && ...}` and
              simply snapped. The inner wrapper must keep overflow-hidden or
              the rows spill out of the zero-height track while collapsed. */}
          <div
            id="appearance-options"
            aria-hidden={!appearanceOpen}
            ref={(node) => { if (node) node.inert = !appearanceOpen; }}
            className="grid transition-[grid-template-rows] duration-200 ease-out"
            style={{ gridTemplateRows: appearanceOpen ? "1fr" : "0fr" }}
          >
            <div className="overflow-hidden">
              {THEME_CATALOG.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setTheme(t.id)}
                  aria-pressed={theme === t.id}
                  className="w-full flex items-center gap-3 px-4 py-2.5 border-b border-line/60 last:border-b-0 text-left active:bg-surface-raised"
                >
                  <span
                    className="shrink-0 w-7 h-7 rounded-full border border-line"
                    style={{ backgroundColor: t.swatch }}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm">{t.label}</span>
                    <span className="block text-xs text-muted">{t.description}</span>
                  </span>
                  {/* The check slot is always present, only its icon is
                      conditional: adding a 18px icon plus its gap on
                      selection narrows the text column, and the longest
                      description wrapped to a second line the moment you
                      picked that theme — the row visibly grew as you chose
                      it. Reserving the space keeps every row's height fixed
                      whether selected or not. */}
                  <span className="shrink-0 w-[18px] flex items-center justify-center">
                    {theme === t.id && <Check size={18} className="text-accent" />}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="tile-enter border border-line bg-surface rounded-2xl overflow-hidden" style={staggerStyle(block++, 60, 5)}>
          <SectionHeader icon={<Ruler size={15} strokeWidth={2} className="text-muted" />} label="Units" />
          <div className="px-4 py-2.5 flex flex-wrap gap-2 items-center justify-between border-b border-line/60">
            <span className="text-sm">Energy unit</span>
            <div className="flex flex-wrap max-w-full rounded-full border border-line overflow-hidden text-xs">
              {ENERGY_UNITS.map((u) => (
                <button
                  key={u}
                  onClick={() => setEnergyUnit(u)}
                  aria-pressed={energyUnit === u}
                  className={`min-h-[44px] min-w-[44px] px-2.5 py-1 active:opacity-60 ${energyUnit === u ? "bg-accent" : "text-muted"}`}
                  style={energyUnit === u ? { color: "#0B1210" } : undefined}
                >
                  {energyUnitLabel(u)}
                </button>
              ))}
            </div>
          </div>
          <div className="px-4 py-2.5 flex flex-wrap gap-2 items-center justify-between border-b border-line/60">
            <span className="text-sm">Weight unit</span>
            <div className="flex flex-wrap max-w-full rounded-full border border-line overflow-hidden text-xs">
              {WEIGHT_UNITS.map((u) => (
                <button
                  key={u}
                  onClick={() => setWeightUnit(u)}
                  aria-pressed={weightUnit === u}
                  className={`min-h-[44px] min-w-[44px] px-2.5 py-1 active:opacity-60 ${weightUnit === u ? "bg-accent" : "text-muted"}`}
                  style={weightUnit === u ? { color: "#0B1210" } : undefined}
                >
                  {u}
                </button>
              ))}
            </div>
          </div>
          <div className="px-4 py-2.5 flex flex-wrap gap-2 items-center justify-between">
            <span className="min-w-0 flex-1 pr-3">
              <span className="block text-sm">Default macro view</span>
              <span className="block text-xs text-muted">Left page of every swipeable macro bar</span>
            </span>
            <div className="flex flex-wrap max-w-full rounded-full border border-line overflow-hidden text-xs shrink-0">
              {MACRO_VIEWS.map((v) => (
                <button
                  key={v}
                  onClick={() => setMacroView(v)}
                  aria-pressed={macroView === v}
                  className={`min-h-[44px] min-w-[44px] px-2.5 py-1 active:opacity-60 ${macroView === v ? "bg-accent" : "text-muted"}`}
                  style={macroView === v ? { color: "#0B1210" } : undefined}
                >
                  {MACRO_VIEW_LABELS[v]}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="tile-enter border border-line bg-surface rounded-2xl overflow-hidden" style={staggerStyle(block++, 60, 5)}>
          <SectionHeader icon={<User size={15} strokeWidth={2} className="text-muted" />} label="Account" />
          {/* No "Change password" row: sign-in is Authentik-only (auth.ts
              rejects /api/auth/login outright while OIDC_ISSUER is set), so
              changing the local password hash could never affect logging in.
              Passwords are managed in Authentik — see Household below. */}
          <button
            onClick={() => setShowRenameSheet(true)}
            className="w-full flex flex-wrap gap-2 items-center justify-between px-4 py-2.5 text-left active:bg-surface-raised"
          >
            <span className="text-sm">Rename account</span>
            <span className="min-w-0 flex items-center gap-1 text-sm text-muted [overflow-wrap:anywhere]">
              {name}
              <ChevronRight size={16} strokeWidth={2.5} className="text-muted shrink-0" />
            </span>
          </button>
        </section>

        {isAdmin && (
          <section className="tile-enter border border-accent/25 bg-surface rounded-2xl overflow-hidden" style={staggerStyle(block++, 60, 5)}>
            <SectionHeader icon={<Users size={15} strokeWidth={2} className="text-accent" />} label="Household" />
            <button
              onClick={() => navigate("/more/accounts")}
              className="w-full flex items-center justify-between px-4 py-2.5 border-b border-line/60 text-left active:bg-surface-raised"
            >
              <span className="min-w-0 flex-1 pr-3">
                <span className="block text-sm">Manage accounts</span>
                <span className="block text-xs text-muted">Review activity, block or delete</span>
              </span>
              <ChevronRight size={16} strokeWidth={2.5} className="text-muted shrink-0" />
            </button>
            <div className="px-4 py-3 border-b border-line/60">
              <p className="text-xs text-muted leading-relaxed">
                Add a person in Authentik, then send either link. Their first sign-in creates a separate MacroDaddy account.
              </p>
            </div>
            {([
              { kind: "pwa" as const, label: "Progressive web app", detail: "Open or install in a browser", icon: Globe2 },
              { kind: "apk" as const, label: "Android app", detail: "Download the latest APK", icon: Smartphone },
            ]).map(({ kind, label, detail, icon: Icon }) => (
              <div key={kind} className="px-4 py-2.5 flex flex-wrap items-center gap-3 border-b border-line/60 last:border-b-0">
                <span className="w-9 h-9 shrink-0 rounded-xl bg-accent/10 text-accent flex items-center justify-center">
                  <Icon size={17} strokeWidth={2} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm">{label}</span>
                  <span className="block text-xs text-muted">{detail}</span>
                </span>
                <button
                  type="button"
                  onClick={() => void shareApp(kind)}
                  className="min-h-10 shrink-0 flex items-center gap-1.5 text-xs font-medium text-accent px-3 rounded-full border border-accent/25 bg-accent/5 active:scale-95 transition-[transform,background-color,border-color,color,opacity] duration-200"
                >
                  {sharedLink === kind ? <Check size={13} /> : <Share2 size={13} />}
                  {sharedLink === kind ? "Copied" : "Share"}
                </button>
              </div>
            ))}
          </section>
        )}

        {profile && (
          <section className="tile-enter border border-line bg-surface rounded-2xl overflow-hidden" style={staggerStyle(block++, 60, 5)}>
            <SectionHeader icon={<CalendarDays size={15} strokeWidth={2} className="text-muted" />} label="Coaching" />
            <button
              onClick={() => setShowCheckInDaySheet(true)}
              className="w-full flex items-center justify-between px-4 py-2.5 border-b border-line/60 text-left active:bg-surface-raised"
            >
              <span className="text-sm">Check-in day</span>
              <span className="flex items-center gap-1 text-sm text-muted">
                {profile.checkInDayOfWeek != null ? DAY_LABELS[profile.checkInDayOfWeek] : "Not set"}
                <ChevronRight size={16} strokeWidth={2.5} className="text-muted shrink-0" />
              </span>
            </button>
            <button
              onClick={() => setShowBodyProfileSheet(true)}
              className="w-full flex flex-wrap gap-2 items-center justify-between px-4 py-2.5 text-left active:bg-surface-raised"
            >
              <span className="flex items-center gap-2 text-sm">
                <Activity size={14} strokeWidth={2} className="text-muted" />
                Body &amp; lifestyle profile
              </span>
              <ChevronRight size={16} strokeWidth={2.5} className="text-muted shrink-0" />
            </button>
          </section>
        )}

        <section className="tile-enter border border-line bg-surface rounded-2xl overflow-hidden" style={staggerStyle(block++, 60, 5)}>
          <button
            onClick={() => navigate("/more/health-connect")}
            className="w-full flex items-center gap-3 px-4 py-2.5 text-left active:bg-surface-raised"
          >
            <Footprints size={15} strokeWidth={2} className="text-muted shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">Health Connect</span>
              <span className="block text-xs text-muted">Sync informational step counts</span>
            </span>
            <ChevronRight size={16} strokeWidth={2.5} className="text-muted shrink-0" />
          </button>
          <button
            onClick={() => navigate("/more/integrations")}
            className="w-full flex items-center gap-3 px-4 py-2.5 text-left border-t border-line/60 active:bg-surface-raised"
          >
            <KeyRound size={15} strokeWidth={2} className="text-muted shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">Integrations</span>
              <span className="block text-xs text-muted">Let DaddysRecipes log a cooked serving</span>
            </span>
            <ChevronRight size={16} strokeWidth={2.5} className="text-muted shrink-0" />
          </button>
        </section>

        <section className="tile-enter border border-line bg-surface rounded-2xl overflow-hidden" style={staggerStyle(block++, 60, 5)}>
          <button
            onClick={() => setShowCookwareSheet(true)}
            className="w-full flex items-center gap-3 px-4 py-2.5 text-left active:bg-surface-raised"
          >
            <CookingPot size={15} strokeWidth={2} className="text-muted shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">Pots &amp; dishes</span>
              <span className="block text-xs text-muted">Save empty weights for recipes</span>
            </span>
            <ChevronRight size={16} strokeWidth={2.5} className="text-muted shrink-0" />
          </button>
        </section>

        <section className="tile-enter border border-line bg-surface rounded-2xl overflow-hidden" style={staggerStyle(block++, 60, 5)}>
          <button
            onClick={() => setShowAiSettingsSheet(true)}
            className="w-full flex items-center gap-3 px-4 py-2.5 text-left active:bg-surface-raised"
          >
            <Sparkles size={15} strokeWidth={2} className="text-muted shrink-0" />
            <span className="text-sm font-medium flex-1 min-w-0">AI features</span>
            <ChevronRight size={16} strokeWidth={2.5} className="text-muted shrink-0" />
          </button>
        </section>

        <section className="tile-enter border border-line bg-surface rounded-2xl overflow-hidden" style={staggerStyle(block++, 60, 5)}>
          <SectionHeader icon={<Database size={15} strokeWidth={2} className="text-muted" />} label="Data & backups" />
          <div className="px-4 py-3 border-b border-line/60">
            <p className="text-sm">Stored on this server</p>
            <p className="text-xs text-muted mt-1 leading-relaxed">
              Your browser keeps a temporary cache for quick reopening. The server database and progress photos are
              backed up automatically every 24 hours.
            </p>
          </div>
          <div className="px-4 py-2.5 border-b border-line/60 flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-sm">Server backup</p>
              <p className="text-xs text-muted truncate">Last: {lastBackupLabel}</p>
            </div>
            <button
              type="button"
              onClick={() => runBackup.mutate()}
              disabled={runBackup.isPending}
              className="min-h-[44px] shrink-0 flex items-center gap-1.5 text-xs text-muted px-3 py-1.5 rounded-full border border-line active:bg-surface-raised disabled:opacity-50"
            >
              <RefreshCw size={13} className={runBackup.isPending ? "animate-spin" : ""} />
              {runBackup.isPending ? "Backing up…" : "Back up now"}
            </button>
          </div>
          <button
            onClick={downloadAccountExport}
            disabled={exportAccount.isPending}
            className="w-full flex items-center justify-between px-4 py-2.5 border-b border-line/60 text-left active:bg-surface-raised disabled:opacity-50"
          >
            <span className="flex items-center gap-2 text-sm">
              <Download size={14} strokeWidth={2} className="text-muted" />
              {exportAccount.isPending ? "Preparing export…" : "Download data export"}
            </span>
            <ChevronRight size={16} strokeWidth={2.5} className="text-muted shrink-0" />
          </button>
          <button
            onClick={() => restoreInputRef.current?.click()}
            className="w-full flex flex-wrap gap-2 items-center justify-between px-4 py-2.5 text-left active:bg-surface-raised"
          >
            <span className="flex items-center gap-2 text-sm">
              <Upload size={14} strokeWidth={2} className="text-muted" />
              Restore data export
            </span>
            <ChevronRight size={16} strokeWidth={2.5} className="text-muted shrink-0" />
          </button>
          <input
            ref={restoreInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) setRestoreFile(file);
              event.target.value = "";
            }}
          />
          {(exportAccount.isError || runBackup.isError || backupStatus.isError) && (
            <p className="px-4 pb-2.5 text-xs text-protein">That backup action did not finish. Try again.</p>
          )}
        </section>

        {window.MacroTrackAndroid?.getVersionName && (
          <section className="tile-enter border border-line bg-surface rounded-2xl overflow-hidden" style={staggerStyle(block++, 60, 5)}>
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event(ANDROID_UPDATE_CHECK_EVENT))}
              className="w-full flex flex-wrap gap-2 items-center justify-between px-4 py-2.5 text-left active:bg-surface-raised"
            >
              <span className="flex items-center gap-2 text-sm">
                <Download size={14} strokeWidth={2} className="text-muted" />
                Check for app update
              </span>
              <span className="text-xs text-muted">
                <span className="android-update-waiting mr-2 font-semibold text-accent">Update waiting</span>
                v{window.MacroTrackAndroid.getVersionName()}
              </span>
            </button>
          </section>
        )}

        <section className="tile-enter border border-line bg-surface rounded-2xl overflow-hidden" style={staggerStyle(block++, 60, 5)}>
          <button
            onClick={() => setShowClearData(true)}
            className="w-full flex items-center gap-3 px-4 py-2.5 text-left active:bg-surface-raised"
          >
            <span
              className="shrink-0 w-7 h-7 rounded-full flex items-center justify-center"
              style={{ background: "rgba(217,89,38,0.12)" }}
            >
              <AlertTriangle size={14} strokeWidth={2} style={{ color: "#D95926" }} />
            </span>
            <span className="text-sm flex-1 min-w-0" style={{ color: "#D95926" }}>
              Clear Account Data
            </span>
            <ChevronRight size={16} strokeWidth={2.5} className="shrink-0" style={{ color: "#D95926" }} />
          </button>
        </section>
      </main>

      {showClearData && <ClearAccountDataSheet onClose={() => setShowClearData(false)} />}
      {showCheckInDaySheet && profile && (
        <ChangeCheckInDaySheet
          value={profile.checkInDayOfWeek}
          onSelect={(dayOfWeek) => saveProfile.mutate({ ...profile, checkInDayOfWeek: dayOfWeek })}
          onClose={() => setShowCheckInDaySheet(false)}
        />
      )}
      {showRenameSheet && <RenameAccountSheet currentName={name} onClose={() => setShowRenameSheet(false)} />}
      {showBodyProfileSheet && profile && (
        <EditBodyProfileSheet profile={profile} onClose={() => setShowBodyProfileSheet(false)} />
      )}
      {showAiSettingsSheet && <AiSettingsSheet onClose={() => setShowAiSettingsSheet(false)} />}
      {showCookwareSheet && <CookwareSheet onClose={() => setShowCookwareSheet(false)} />}
      {restoreFile && <RestoreAccountDataSheet file={restoreFile} onClose={() => setRestoreFile(null)} />}
    </div>
  );
}
