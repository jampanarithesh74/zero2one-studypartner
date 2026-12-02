import { useEffect, useRef, useState, useCallback } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { onAuthStateChanged, signOut, User } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import {
  ArrowLeft,
  Maximize2,
  Minimize2,
  Loader2,
  ShieldAlert,
  AlertCircle,
} from "lucide-react";
import { auth, db, ALLOWED_ADMIN_EMAILS } from "../../../lib/firebase";
import { LiveWallCloud, LiveWallState } from "../../../types/liveWall";
import {
  getDefaultLiveWallState,
  subscribeLiveWallClouds,
  subscribeLiveWallState,
} from "../../../services/liveWallService";
import { LiveWallCanvas } from "./LiveWallCanvas";

interface LiveWallProjectorPageProps {
  embeddedEventId?: string;
}

export function LiveWallProjectorPage({ embeddedEventId }: LiveWallProjectorPageProps) {
  const params = useParams<{ eventId: string }>();
  const eventId = embeddedEventId || params.eventId || "";
  const navigate = useNavigate();

  const stageRootRef = useRef<HTMLDivElement>(null);

  // Host Auth State
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isLoadingAuth, setIsLoadingAuth] = useState<boolean>(true);
  const [isAdminUser, setIsAdminUser] = useState<boolean>(false);

  // Event Doc State
  const [eventTitle, setEventTitle] = useState<string>("Live Wall");
  const [eventCode, setEventCode] = useState<string>("");
  const [isLoadingEvent, setIsLoadingEvent] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string>("");

  // Live Wall Real-Time State
  const [wallState, setWallState] = useState<LiveWallState>(() =>
    getDefaultLiveWallState(eventId)
  );
  const [clouds, setClouds] = useState<LiveWallCloud[]>([]);

  // Fullscreen / Zero-Chrome Presentation Mode State
  const [isBrowserFullscreen, setIsBrowserFullscreen] = useState<boolean>(false);
  const [isPresentationMode, setIsPresentationMode] = useState<boolean>(false);

  // 1. Verify Admin/Host Auth
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      if (!user) {
        navigate("/events/host", { replace: true });
        return;
      }

      const email = user.email || "";
      const isAdmin = ALLOWED_ADMIN_EMAILS.includes(email);
      const isValidDomain = email.endsWith("@anurag.edu.in") || isAdmin;

      if (!isValidDomain) {
        signOut(auth).then(() => {
          navigate("/events/host", { replace: true });
        });
        return;
      }

      setCurrentUser(user);
      setIsAdminUser(isAdmin);
      setIsLoadingAuth(false);
    });

    return () => unsub();
  }, [navigate]);

  // 2. Load Event Metadata & Verify Host Ownership
  useEffect(() => {
    if (!currentUser || !eventId) return;
    let isMounted = true;

    async function loadEvent() {
      setIsLoadingEvent(true);
      setLoadError("");
      try {
        const snap = await getDoc(doc(db, "events", eventId));
        if (!isMounted) return;

        if (!snap.exists()) {
          setLoadError("Event not found.");
          setIsLoadingEvent(false);
          return;
        }

        const d = snap.data() as Record<string, any>;
        if (d.ownerId && d.ownerId !== currentUser.uid && !isAdminUser) {
          setLoadError("You do not have permission to project this Live Wall.");
          setIsLoadingEvent(false);
          return;
        }

        setEventTitle(d.title || d.name || "Live Wall");
        setEventCode((d.eventCode || d.code || "").toUpperCase());
        setIsLoadingEvent(false);
      } catch (err: any) {
        if (isMounted) {
          setLoadError(err?.message || "Failed to load Live Wall event.");
          setIsLoadingEvent(false);
        }
      }
    }

    loadEvent();
    return () => {
      isMounted = false;
    };
  }, [currentUser, eventId, isAdminUser]);

  // 3. Subscribe to Live Wall State (`events/{eventId}/liveWall/state`)
  useEffect(() => {
    if (!eventId || isLoadingAuth || loadError) return;
    return subscribeLiveWallState(eventId, (nextState) => {
      setWallState(nextState);
    });
  }, [eventId, isLoadingAuth, loadError]);

  // 4. Subscribe to Active Wall Clouds (`events/{eventId}/liveWallClouds` where `wallKey == active`)
  useEffect(() => {
    if (!eventId || isLoadingAuth || loadError) return;
    return subscribeLiveWallClouds(eventId, wallState.wallKey, (nextClouds) => {
      setClouds(nextClouds);
    });
  }, [eventId, wallState.wallKey, isLoadingAuth, loadError]);

  // 5. Track Fullscreen API State & ESC Key
  useEffect(() => {
    const handleFsChange = () => {
      const activeFs = Boolean(document.fullscreenElement);
      setIsBrowserFullscreen(activeFs);
      if (!activeFs) {
        setIsPresentationMode(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.fullscreenElement) {
        setIsPresentationMode(false);
      }
    };

    document.addEventListener("fullscreenchange", handleFsChange);
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("fullscreenchange", handleFsChange);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  // Launch Fullscreen Live Wall
  const handleLaunchFullscreen = useCallback(async () => {
    setIsPresentationMode(true);
    const targetEl = stageRootRef.current || document.documentElement;
    try {
      if (!document.fullscreenElement && targetEl?.requestFullscreen) {
        await targetEl.requestFullscreen();
      }
    } catch {
      // Fallback presentation mode still hides all chrome seamlessly inside iframes/restricted contexts
    }
  }, []);

  const handleExitFullscreen = useCallback(async () => {
    setIsPresentationMode(false);
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore exit error
    }
  }, []);

  if (isLoadingAuth || isLoadingEvent) {
    return (
      <div className="min-h-screen bg-white text-slate-900 flex flex-col items-center justify-center p-6 space-y-3">
        <Loader2 size={32} className="text-slate-800 animate-spin" />
        <p className="text-xs font-bold uppercase tracking-widest text-slate-500">
          Connecting Projector Live Wall...
        </p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="min-h-screen bg-[#070709] text-white flex flex-col items-center justify-center p-6 space-y-5 text-center">
        <div className="w-14 h-14 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-400 flex items-center justify-center">
          {loadError.includes("permission") ? <ShieldAlert size={28} /> : <AlertCircle size={28} />}
        </div>
        <div className="space-y-1 max-w-md">
          <h1 className="text-xl font-black uppercase">Projector Unavailable</h1>
          <p className="text-xs text-neutral-400">{loadError}</p>
        </div>
        <button
          type="button"
          onClick={() => navigate("/events/host/dashboard")}
          className="px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold uppercase tracking-wider cursor-pointer"
        >
          Back to Dashboard
        </button>
      </div>
    );
  }

  const isCleanFullscreen = isBrowserFullscreen || isPresentationMode;

  return (
    <div
      ref={stageRootRef}
      className={
        isCleanFullscreen
          ? "fixed inset-0 z-[9999] w-screen h-screen bg-white overflow-hidden"
          : "min-h-screen h-screen bg-white flex flex-col overflow-hidden"
      }
    >
      {/* Hidden completely in Fullscreen Live Wall mode */}
      {!isCleanFullscreen && (
        <div className="w-full border-b border-slate-200 bg-slate-50 px-4 sm:px-6 h-14 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate(`/events/host/events/${eventId}/live-wall`)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-semibold transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft size={14} />
              <span>Control Room</span>
            </button>

            <div className="min-w-0 flex items-center gap-2">
              <span className="text-sm font-bold text-slate-900 truncate">
                {eventTitle}
              </span>
              {eventCode && (
                <span className="hidden sm:inline-block font-mono text-xs font-bold text-slate-600 bg-white border border-slate-200 px-2 py-0.5 rounded-md">
                  {eventCode}
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={handleLaunchFullscreen}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold uppercase tracking-wider transition-all cursor-pointer shadow-sm shrink-0"
          >
            <Maximize2 size={14} />
            <span>Launch Fullscreen Live Wall</span>
          </button>
        </div>
      )}

      {/* Main Live Wall Canvas */}
      <div className="flex-1 relative min-h-0 bg-white">
        <LiveWallCanvas
          state={wallState}
          clouds={clouds}
          eventCode={eventCode}
          eventTitle={eventTitle}
        />

        {/* Ultra-subtle hover-only exit helper if entered fallback presentation mode without native fullscreen */}
        {isPresentationMode && !isBrowserFullscreen && (
          <button
            type="button"
            onClick={handleExitFullscreen}
            className="fixed top-3 right-3 z-50 opacity-0 hover:opacity-100 focus:opacity-100 transition-opacity px-2.5 py-1 rounded-lg bg-slate-900/80 text-white text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
          >
            <Minimize2 size={11} />
            <span>Exit (Esc)</span>
          </button>
        )}
      </div>
    </div>
  );
}
