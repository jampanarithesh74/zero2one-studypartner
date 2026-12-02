import { useState, useEffect, FormEvent } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { onAuthStateChanged, signOut, User } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { motion, AnimatePresence } from "motion/react";
import {
  ArrowLeft,
  Radio,
  LogOut,
  Loader2,
  ShieldAlert,
  AlertCircle,
  Send,
  Trash2,
  Flag,
  Maximize2,
  Copy,
  Check,
  Cloud,
  Zap,
  Users,
  CheckCircle2,
  ExternalLink,
  MessageSquarePlus,
} from "lucide-react";
import { auth, db, ALLOWED_ADMIN_EMAILS } from "../../lib/firebase";
import { LiveWallCloud, LiveWallState } from "../../types/liveWall";
import {
  broadcastLiveWallQuestion,
  clearLiveWallClouds,
  endLiveWallEvent,
  getDefaultLiveWallState,
  subscribeLiveWallClouds,
  subscribeLiveWallState,
} from "../../services/liveWallService";
import { LiveWallCanvas } from "./live-wall/LiveWallCanvas";
import { EventJoinQRCode } from "./EventJoinQRCode";

interface EventDocData {
  id: string;
  title?: string;
  name?: string;
  eventCode?: string;
  code?: string;
  ownerId?: string;
  status?: string;
  roomType?: string;
}

export function EventsHostLiveWallControlPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const navigate = useNavigate();

  // Auth State
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isLoadingAuth, setIsLoadingAuth] = useState<boolean>(true);
  const [isAdminUser, setIsAdminUser] = useState<boolean>(false);
  const [isSigningOut, setIsSigningOut] = useState<boolean>(false);

  // Event Doc State
  const [eventData, setEventData] = useState<EventDocData | null>(null);
  const [isLoadingEvent, setIsLoadingEvent] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string>("");

  // Live Wall Real-Time State
  const [wallState, setWallState] = useState<LiveWallState>(() =>
    getDefaultLiveWallState(eventId || "")
  );
  const [clouds, setClouds] = useState<LiveWallCloud[]>([]);

  // Control Inputs & Action State
  const [questionInput, setQuestionInput] = useState<string>("");
  const [isBroadcasting, setIsBroadcasting] = useState<boolean>(false);
  const [isClearing, setIsClearing] = useState<boolean>(false);
  const [isEnding, setIsEnding] = useState<boolean>(false);
  const [showEndModal, setShowEndModal] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Copy Feedback
  const [copiedCode, setCopiedCode] = useState<boolean>(false);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);

  // 1. Auth Listener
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

  // 2. Load Event Metadata & Check Ownership
  useEffect(() => {
    if (!currentUser || !eventId) return;
    let isMounted = true;

    async function loadEvent() {
      setIsLoadingEvent(true);
      setLoadError("");
      try {
        const snap = await getDoc(doc(db, "events", eventId!));
        if (!isMounted) return;

        if (!snap.exists()) {
          setLoadError("Event not found.");
          setIsLoadingEvent(false);
          return;
        }

        const data = { id: snap.id, ...snap.data() } as EventDocData;
        if (data.ownerId && data.ownerId !== currentUser.uid && !isAdminUser) {
          setLoadError("Access Denied: You do not have permission to control this Live Wall.");
          setIsLoadingEvent(false);
          return;
        }

        setEventData(data);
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

  // 4. Subscribe to Active Wall Clouds
  useEffect(() => {
    if (!eventId || isLoadingAuth || loadError) return;
    return subscribeLiveWallClouds(eventId, wallState.wallKey, (nextClouds) => {
      setClouds(nextClouds);
    });
  }, [eventId, wallState.wallKey, isLoadingAuth, loadError]);

  const showNotice = (type: "success" | "error", text: string) => {
    setFeedback({ type, text });
    setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  // Broadcast Question
  const handleBroadcastQuestion = async (e: FormEvent) => {
    e.preventDefault();
    if (!eventId || !currentUser || isBroadcasting) return;

    const clean = questionInput.replace(/\s+/g, " ").trim();
    if (!clean) {
      showNotice("error", "Please enter a question to broadcast to the Live Wall.");
      return;
    }

    setIsBroadcasting(true);
    try {
      await broadcastLiveWallQuestion(
        eventId,
        eventData?.ownerId || currentUser.uid,
        clean,
        wallState.questionNumber
      );
      setQuestionInput("");
      showNotice("success", "Question broadcast live! Wall and participant inputs refreshed.");
    } catch (err: any) {
      showNotice("error", err?.message || "Failed to broadcast question.");
    } finally {
      setIsBroadcasting(false);
    }
  };

  // Clear Clouds Only
  const handleClearWall = async () => {
    if (!eventId || !currentUser || isClearing) return;
    setIsClearing(true);
    try {
      await clearLiveWallClouds(
        eventId,
        eventData?.ownerId || currentUser.uid,
        wallState,
        clouds.map((c) => c.id)
      );
      showNotice("success", "Live Wall cleared for fresh responses.");
    } catch (err: any) {
      showNotice("error", err?.message || "Failed to clear Live Wall.");
    } finally {
      setIsClearing(false);
    }
  };

  // End Live Wall Session
  const handleConfirmEndEvent = async () => {
    if (!eventId || !currentUser || isEnding) return;
    setIsEnding(true);
    try {
      await endLiveWallEvent(eventId, eventData?.ownerId || currentUser.uid, wallState);
      setEventData((prev) => (prev ? { ...prev, status: "completed" } : prev));
      setShowEndModal(false);
      showNotice("success", "Live Wall event ended across all screens and participant devices.");
    } catch (err: any) {
      showNotice("error", err?.message || "Failed to end event.");
    } finally {
      setIsEnding(false);
    }
  };

  // Copy Helpers
  const eventCode = (eventData?.eventCode || eventData?.code || "").toUpperCase();
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const joinUrl = eventCode ? `${origin}/events/join?code=${encodeURIComponent(eventCode)}` : "";

  const handleCopyCode = async () => {
    if (!eventCode) return;
    try {
      await navigator.clipboard.writeText(eventCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleCopyLink = async () => {
    if (!joinUrl) return;
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleSignOut = async () => {
    setIsSigningOut(true);
    try {
      await signOut(auth);
      navigate("/events/host", { replace: true });
    } catch {
      navigate("/events/host", { replace: true });
    } finally {
      setIsSigningOut(false);
    }
  };

  if (isLoadingAuth || isLoadingEvent) {
    return (
      <div className="min-h-screen bg-[#070709] text-white flex flex-col items-center justify-center p-6 space-y-3">
        <Loader2 size={32} className="text-orange-500 animate-spin" />
        <p className="text-xs font-bold uppercase tracking-widest text-neutral-400">
          Loading Live Wall Control Room...
        </p>
      </div>
    );
  }

  if (loadError || !eventData) {
    return (
      <div className="min-h-screen bg-[#070709] text-white flex flex-col items-center justify-center p-6 space-y-5 text-center">
        <div className="w-14 h-14 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-400 flex items-center justify-center">
          {loadError.includes("Access Denied") ? <ShieldAlert size={28} /> : <AlertCircle size={28} />}
        </div>
        <div className="space-y-1 max-w-md">
          <h1 className="text-xl font-black uppercase">Control Room Unavailable</h1>
          <p className="text-xs text-neutral-400">{loadError || "Event could not be loaded."}</p>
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

  const eventTitle = eventData.title || eventData.name || "Live Wall Event";
  const isEnded = wallState.status === "ended" || eventData.status === "completed";
  const sortedClouds = [...clouds].sort((a, b) => b.count - a.count);
  const maxCount = sortedClouds[0]?.count || 0;
  const totalResponses = clouds.reduce((sum, c) => sum + c.count, 0);

  return (
    <div className="min-h-screen bg-[#070709] text-neutral-100 font-sans flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-40 bg-[#09090d]/90 backdrop-blur-md border-b border-neutral-850 px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => navigate("/events/host/dashboard")}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-neutral-900 hover:bg-neutral-850 text-neutral-300 hover:text-white border border-neutral-800 text-xs font-semibold transition-all cursor-pointer shrink-0"
          >
            <ArrowLeft size={14} />
            <span className="hidden sm:inline">Dashboard</span>
          </button>

          <div className="min-w-0">
            <div className="text-[10px] font-mono font-bold uppercase tracking-widest text-orange-400">
              Live Wall Control Room
            </div>
            <h1 className="text-sm font-bold text-white truncate max-w-[180px] sm:max-w-md">
              {eventTitle}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {eventCode && (
            <button
              type="button"
              onClick={handleCopyCode}
              className="hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-neutral-900 border border-neutral-800 hover:border-neutral-700 text-xs font-mono text-neutral-300 cursor-pointer"
              title="Copy Join Code"
            >
              <span className="text-neutral-500">CODE:</span>
              <span className="font-bold text-orange-400">{eventCode}</span>
              {copiedCode ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
            </button>
          )}

          {/* Device 1 Launcher */}
          <button
            type="button"
            onClick={() => navigate(`/events/host/events/${eventId}/live-wall/display`)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-neutral-200 text-slate-900 text-xs font-extrabold uppercase tracking-wider transition-all cursor-pointer shadow-sm"
          >
            <Maximize2 size={13} />
            <span className="hidden sm:inline">Launch Fullscreen Live Wall</span>
            <span className="sm:hidden">Projector</span>
          </button>

          <button
            type="button"
            onClick={handleSignOut}
            disabled={isSigningOut}
            className="p-2 rounded-xl bg-neutral-900 hover:bg-red-500/10 hover:text-red-400 border border-neutral-800 text-neutral-400 transition-colors cursor-pointer"
            title="Sign Out"
          >
            {isSigningOut ? <Loader2 size={14} className="animate-spin" /> : <LogOut size={14} />}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Feedback Alert */}
        <AnimatePresence>
          {feedback && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className={`p-3.5 rounded-2xl border text-xs font-semibold flex items-center gap-2.5 ${
                feedback.type === "error"
                  ? "bg-red-500/10 border-red-500/30 text-red-300"
                  : "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
              }`}
            >
              {feedback.type === "error" ? (
                <AlertCircle size={16} className="shrink-0" />
              ) : (
                <CheckCircle2 size={16} className="shrink-0" />
              )}
              <span>{feedback.text}</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Top Dual-Device Banner / Metrics */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT: Question Broadcaster & Session Actions (7 cols) */}
          <div className="lg:col-span-7 space-y-6">
            {/* Broadcast Question Panel */}
            <section className="bg-[#0e0e12] border border-neutral-800/90 rounded-3xl p-5 sm:p-7 shadow-xl space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-widest text-orange-400 flex items-center gap-1.5">
                    <Radio size={12} />
                    <span>Device 2 • Host Question Controller</span>
                  </div>
                  <h2 className="text-lg font-black text-white uppercase tracking-tight">
                    Ask / Push Question
                  </h2>
                </div>

                <span
                  className={`text-[10px] font-extrabold uppercase px-2.5 py-1 rounded-md border ${
                    isEnded
                      ? "bg-neutral-800 text-neutral-400 border-neutral-700"
                      : wallState.status === "active"
                      ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/30"
                      : "bg-amber-500/10 text-amber-400 border-amber-500/30"
                  }`}
                >
                  {isEnded ? "ENDED" : wallState.status === "active" ? "LIVE ACTIVE" : "WAITING"}
                </span>
              </div>

              {/* Active Question Readout */}
              <div className="p-4 rounded-2xl bg-[#14141a] border border-neutral-800 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-semibold text-neutral-400">
                  <span>
                    Currently on Wall
                    {wallState.questionNumber > 0 ? ` (#${wallState.questionNumber})` : ""}
                  </span>
                  <span className="font-mono tabular-nums text-neutral-300">
                    {clouds.length} unique &bull; {totalResponses} total
                  </span>
                </div>
                <p className="text-sm sm:text-base font-bold text-white">
                  {wallState.currentQuestion || "Waiting for host to ask a question..."}
                </p>
              </div>

              {/* Question Form */}
              <form onSubmit={handleBroadcastQuestion} className="space-y-3">
                <label
                  htmlFor="livewall-question-input"
                  className="block text-xs font-bold text-neutral-300 uppercase tracking-wider"
                >
                  New Question Prompt
                </label>
                <textarea
                  id="livewall-question-input"
                  rows={2}
                  maxLength={300}
                  value={questionInput}
                  onChange={(e) => setQuestionInput(e.target.value)}
                  disabled={isBroadcasting || isEnded}
                  placeholder={
                    isEnded
                      ? "Event has ended."
                      : "e.g. What is one technology you want to master this semester?"
                  }
                  className="w-full rounded-2xl bg-[#14141a] border border-neutral-700/80 focus:border-orange-500 px-4 py-3 text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-orange-500/20 resize-none disabled:opacity-50"
                />

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 pt-1">
                  <button
                    type="submit"
                    disabled={isBroadcasting || isEnded || !questionInput.trim()}
                    className="flex-1 py-3 px-5 rounded-xl bg-orange-500 hover:bg-orange-600 active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed text-white font-black text-xs uppercase tracking-wider transition-all cursor-pointer flex items-center justify-center gap-2 shadow-lg shadow-orange-500/20"
                  >
                    {isBroadcasting ? (
                      <>
                        <Loader2 size={15} className="animate-spin" />
                        <span>Broadcasting...</span>
                      </>
                    ) : (
                      <>
                        <Send size={14} />
                        <span>Broadcast Question</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleClearWall}
                    disabled={isClearing || isEnded || clouds.length === 0}
                    className="py-3 px-4 rounded-xl bg-neutral-900 hover:bg-neutral-800 disabled:opacity-45 disabled:cursor-not-allowed text-neutral-200 border border-neutral-700 font-bold text-xs uppercase tracking-wider transition-all cursor-pointer flex items-center justify-center gap-1.5"
                    title="Clear current clouds between rounds"
                  >
                    {isClearing ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                    <span>Clear Wall</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowEndModal(true)}
                    disabled={isEnding || isEnded}
                    className="py-3 px-4 rounded-xl bg-red-500/10 hover:bg-red-500/20 disabled:opacity-45 disabled:cursor-not-allowed text-red-400 border border-red-500/30 font-bold text-xs uppercase tracking-wider transition-all cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    <Flag size={14} />
                    <span>End Event</span>
                  </button>
                </div>

                <p className="text-[11px] text-neutral-500">
                  Broadcasting a new question updates Device 1 (Projector) immediately, clears prior clouds, and resets participant inputs for the new question.
                </p>
              </form>
            </section>

            {/* Live Projector Preview */}
            <section className="bg-[#0e0e12] border border-neutral-800/90 rounded-3xl p-5 shadow-xl space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Cloud size={16} className="text-sky-400" />
                  <h3 className="text-xs font-black uppercase tracking-wider text-white">
                    Live Wall Preview
                  </h3>
                </div>

                <div className="flex items-center gap-2">
                  <Link
                    to={`/events/host/events/${eventId}/live-wall/display`}
                    className="text-xs font-semibold text-neutral-400 hover:text-white flex items-center gap-1"
                  >
                    <span>Open Projector View</span>
                    <ExternalLink size={12} />
                  </Link>
                </div>
              </div>

              <div className="w-full h-[340px] rounded-2xl overflow-hidden border border-neutral-800 bg-white">
                <LiveWallCanvas
                  state={wallState}
                  clouds={clouds}
                  eventCode={eventCode}
                  eventTitle={eventTitle}
                  compact
                />
              </div>
            </section>
          </div>

          {/* RIGHT: Live Aggregated Answers & Join Sharing (5 cols) */}
          <div className="lg:col-span-5 space-y-6">
            {/* Aggregated Answers Leaderboard */}
            <section className="bg-[#0e0e12] border border-neutral-800/90 rounded-3xl p-5 sm:p-6 shadow-xl space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-neutral-850">
                <div className="flex items-center gap-2">
                  <MessageSquarePlus size={16} className="text-orange-400" />
                  <h3 className="text-xs font-black uppercase tracking-wider text-white">
                    Aggregated Responses
                  </h3>
                </div>
                <span className="font-mono text-xs font-bold text-neutral-400 tabular-nums">
                  {sortedClouds.length} clouds
                </span>
              </div>

              {sortedClouds.length === 0 ? (
                <div className="py-10 text-center space-y-2 rounded-2xl bg-neutral-900/40 border border-dashed border-neutral-800">
                  <Cloud size={22} className="text-neutral-600 mx-auto" />
                  <p className="text-xs text-neutral-400">
                    No responses submitted for this question yet.
                  </p>
                </div>
              ) : (
                <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                  {sortedClouds.map((cloud) => {
                    const isLeader = maxCount >= 2 && cloud.count === maxCount;
                    return (
                      <div
                        key={cloud.id}
                        className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 ${
                          isLeader
                            ? "bg-amber-500/10 border-amber-500/35"
                            : "bg-[#14141a] border-neutral-800"
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {isLeader && <Zap size={14} className="text-amber-400 shrink-0 fill-current" />}
                          <span className="text-sm font-semibold text-white truncate">
                            {cloud.displayText}
                          </span>
                        </div>
                        <span
                          className={`font-mono text-xs font-bold px-2 py-0.5 rounded-md tabular-nums shrink-0 ${
                            isLeader
                              ? "bg-amber-500/20 text-amber-300"
                              : "bg-neutral-800 text-neutral-300"
                          }`}
                        >
                          &times;{cloud.count}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Join Code & QR Card for Participants */}
            <section className="bg-[#0e0e12] border border-neutral-800/90 rounded-3xl p-5 sm:p-6 shadow-xl space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Users size={16} className="text-emerald-400" />
                  <h3 className="text-xs font-black uppercase tracking-wider text-white">
                    Participant Access
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="text-xs font-semibold text-orange-400 hover:text-orange-300 flex items-center gap-1 cursor-pointer"
                >
                  {copiedLink ? <Check size={13} /> : <Copy size={13} />}
                  <span>{copiedLink ? "Link Copied" : "Copy Join Link"}</span>
                </button>
              </div>

              <EventJoinQRCode
                eventCode={eventCode}
                eventId={eventId}
                eventName={eventTitle}
                size={150}
                showDetails={false}
                className="!p-4 !bg-[#14141a]"
              />

              <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-neutral-900 border border-neutral-800 text-xs">
                <span className="text-neutral-400 font-semibold">Participant Room</span>
                <Link
                  to={`/events/${eventId}/live-wall-room`}
                  className="font-mono text-orange-400 hover:text-orange-300 flex items-center gap-1"
                >
                  <span>Open Mobile View</span>
                  <ExternalLink size={12} />
                </Link>
              </div>
            </section>
          </div>
        </div>
      </main>

      {/* End Event Confirmation Modal */}
      <AnimatePresence>
        {showEndModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-md bg-[#0f0f14] border border-neutral-800 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-5 text-center"
            >
              <div className="w-12 h-12 rounded-2xl bg-red-500/10 border border-red-500/30 text-red-400 flex items-center justify-center mx-auto">
                <Flag size={22} />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-lg font-black text-white uppercase tracking-tight">
                  End Live Wall Session?
                </h3>
                <p className="text-xs text-neutral-400 leading-relaxed">
                  This will end the live session for the projector display and all connected participants.
                </p>
              </div>
              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setShowEndModal(false)}
                  disabled={isEnding}
                  className="w-1/2 py-2.5 rounded-xl bg-neutral-900 hover:bg-neutral-800 text-neutral-300 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmEndEvent}
                  disabled={isEnding}
                  className="w-1/2 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isEnding ? (
                    <>
                      <Loader2 size={13} className="animate-spin" />
                      <span>Ending...</span>
                    </>
                  ) : (
                    <span>Confirm End</span>
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
