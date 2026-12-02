import { useState, useEffect, FormEvent } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { doc, getDoc } from "firebase/firestore";
import { motion, AnimatePresence } from "motion/react";
import {
  ArrowLeft,
  Cloud,
  Send,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Clock,
  Flag,
  Plus,
} from "lucide-react";
import { db } from "../../lib/firebase";
import { LiveWallState } from "../../types/liveWall";
import {
  getDefaultLiveWallState,
  subscribeLiveWallState,
  submitLiveWallAnswer,
} from "../../services/liveWallService";

export function LiveWallParticipantPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const navigate = useNavigate();

  const [eventTitle, setEventTitle] = useState<string>("Live Wall");
  const [eventCode, setEventCode] = useState<string>("");
  const [eventStatus, setEventStatus] = useState<string>("active");
  const [isLoadingEvent, setIsLoadingEvent] = useState<boolean>(true);
  const [eventError, setEventError] = useState<string>("");

  const [wallState, setWallState] = useState<LiveWallState>(() =>
    getDefaultLiveWallState(eventId || "")
  );

  // Input & submission state per active wallKey
  const [answerInput, setAnswerInput] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string>("");
  const [submittedTextForWall, setSubmittedTextForWall] = useState<string | null>(null);
  const [allowAnother, setAllowAnother] = useState<boolean>(false);

  // 1. Load Event Metadata (single point read)
  useEffect(() => {
    if (!eventId) {
      navigate("/events/join", { replace: true });
      return;
    }

    let isMounted = true;
    async function loadEvent() {
      setIsLoadingEvent(true);
      setEventError("");
      try {
        const snap = await getDoc(doc(db, "events", eventId!));
        if (!isMounted) return;

        if (!snap.exists()) {
          setEventError("We could not find this Live Wall event.");
          setIsLoadingEvent(false);
          return;
        }

        const d = snap.data() as Record<string, any>;
        setEventTitle(d.title || d.name || "Live Wall");
        setEventCode((d.eventCode || d.code || "").toUpperCase());
        setEventStatus((d.status || "published").toLowerCase());
        setIsLoadingEvent(false);
      } catch {
        if (isMounted) {
          setEventError("Unable to load event. Please check your connection.");
          setIsLoadingEvent(false);
        }
      }
    }

    loadEvent();
    return () => {
      isMounted = false;
    };
  }, [eventId, navigate]);

  // 2. Real-time Subscription to single `liveWall/state` doc
  useEffect(() => {
    if (!eventId || eventError) return;
    return subscribeLiveWallState(eventId, (nextState) => {
      setWallState(nextState);
    });
  }, [eventId, eventError]);

  // 3. Reset input & restore per-wall submission state whenever admin broadcasts a new question or clears wall
  useEffect(() => {
    setAnswerInput("");
    setSubmitError("");
    setAllowAnother(false);

    if (!eventId || !wallState.wallKey) {
      setSubmittedTextForWall(null);
      return;
    }

    try {
      const saved = localStorage.getItem(`z2o_livewall_sub_${eventId}_${wallState.wallKey}`);
      setSubmittedTextForWall(saved || null);
    } catch {
      setSubmittedTextForWall(null);
    }
  }, [eventId, wallState.wallKey, wallState.currentQuestionId]);

  const handleSubmitAnswer = async (e: FormEvent) => {
    e.preventDefault();
    if (!eventId || isSubmitting) return;

    const clean = answerInput.replace(/\s+/g, " ").trim();
    if (!clean) {
      setSubmitError("Please type a short word or phrase before submitting.");
      return;
    }

    setIsSubmitting(true);
    setSubmitError("");

    try {
      const res = await submitLiveWallAnswer(
        eventId,
        wallState.currentQuestionId,
        wallState.wallKey,
        clean
      );

      setSubmittedTextForWall(res.displayText);
      setAllowAnother(false);
      setAnswerInput("");

      try {
        localStorage.setItem(
          `z2o_livewall_sub_${eventId}_${wallState.wallKey}`,
          res.displayText
        );
      } catch {
        // Ignore storage quota errors
      }
    } catch (err: any) {
      setSubmitError(err?.message || "Failed to send answer. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoadingEvent) {
    return (
      <div className="min-h-screen bg-[#070709] text-white flex flex-col items-center justify-center p-6 space-y-3">
        <Loader2 size={32} className="text-orange-500 animate-spin" />
        <p className="text-xs font-bold uppercase tracking-widest text-neutral-400">
          Connecting to Live Wall...
        </p>
      </div>
    );
  }

  if (eventError) {
    return (
      <div className="min-h-screen bg-[#070709] text-white flex flex-col items-center justify-center p-6 space-y-5 text-center">
        <div className="w-14 h-14 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-400 flex items-center justify-center">
          <AlertCircle size={28} />
        </div>
        <div className="space-y-1 max-w-sm">
          <h1 className="text-lg font-black uppercase">Unable to Join</h1>
          <p className="text-xs text-neutral-400">{eventError}</p>
        </div>
        <button
          type="button"
          onClick={() => navigate("/events/join")}
          className="px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold uppercase tracking-wider cursor-pointer"
        >
          Back to Join Page
        </button>
      </div>
    );
  }

  const isEnded = wallState.status === "ended" || eventStatus === "completed";
  const hasActiveQuestion =
    !isEnded &&
    wallState.status === "active" &&
    Boolean(wallState.currentQuestion.trim()) &&
    Boolean(wallState.wallKey);

  return (
    <div className="min-h-screen bg-[#070709] text-white flex flex-col justify-between font-sans selection:bg-orange-500/30">
      {/* Header */}
      <header className="w-full border-b border-neutral-900 bg-[#09090c]/85 backdrop-blur-md sticky top-0 z-40">
        <div className="max-w-lg mx-auto px-4 h-14 flex items-center justify-between">
          <button
            type="button"
            onClick={() => navigate("/events")}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-neutral-900 hover:bg-neutral-850 text-neutral-300 border border-neutral-800 text-xs font-semibold cursor-pointer"
          >
            <ArrowLeft size={14} />
            <span>Events</span>
          </button>

          <div className="flex items-center gap-2">
            <span className="text-sm font-black tracking-tight text-white uppercase">
              ZERO<span className="text-orange-500">2</span>ONE
            </span>
            {eventCode && (
              <span className="font-mono text-[11px] font-bold text-orange-400 bg-orange-500/10 border border-orange-500/20 px-2 py-0.5 rounded-md">
                {eventCode}
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 flex flex-col items-center justify-center px-4 py-8">
        <div className="w-full max-w-md mx-auto">
          <AnimatePresence mode="wait">
            {/* STATE 1: EVENT ENDED */}
            {isEnded && (
              <motion.div
                key="ended"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                className="bg-[#0e0e12] border border-neutral-800/90 rounded-3xl p-7 sm:p-9 text-center space-y-5 shadow-2xl"
              >
                <div className="w-14 h-14 rounded-2xl bg-neutral-850 border border-neutral-700 text-neutral-300 flex items-center justify-center mx-auto">
                  <Flag size={26} />
                </div>
                <div className="space-y-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-neutral-500">
                    {eventTitle}
                  </p>
                  <h1 className="text-xl sm:text-2xl font-black uppercase tracking-tight text-white">
                    Live Wall Ended
                  </h1>
                  <p className="text-xs sm:text-sm text-neutral-400 leading-relaxed">
                    The host has concluded this Live Wall session. Thank you for sharing your thoughts.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate("/events")}
                  className="w-full py-3 rounded-xl bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-xs font-bold uppercase tracking-wider text-neutral-200 cursor-pointer"
                >
                  Back to Events Hub
                </button>
              </motion.div>
            )}

            {/* STATE 2: WAITING FOR HOST QUESTION */}
            {!isEnded && !hasActiveQuestion && (
              <motion.div
                key="waiting"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                className="bg-[#0e0e12] border border-neutral-800/90 rounded-3xl p-7 sm:p-9 text-center space-y-5 shadow-2xl"
              >
                <div className="w-14 h-14 rounded-2xl bg-sky-500/10 border border-sky-500/20 text-sky-400 flex items-center justify-center mx-auto">
                  <Clock size={26} />
                </div>
                <div className="space-y-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-orange-400">
                    {eventTitle}
                  </p>
                  <h1 className="text-xl sm:text-2xl font-black uppercase tracking-tight text-white">
                    Connected to Live Wall
                  </h1>
                  <p className="text-sm text-neutral-300 font-medium pt-1">
                    Waiting for host to ask a question...
                  </p>
                  <p className="text-xs text-neutral-500 leading-relaxed">
                    Keep this screen open. The input box will appear automatically as soon as the host broadcasts a prompt.
                  </p>
                </div>
              </motion.div>
            )}

            {/* STATE 3: ACTIVE QUESTION INPUT */}
            {hasActiveQuestion && (
              <motion.div
                key={`q-${wallState.currentQuestionId}-${wallState.wallKey}`}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                className="bg-[#0e0e12] border border-neutral-800/90 rounded-3xl p-6 sm:p-8 space-y-6 shadow-2xl"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-widest text-orange-400">
                    <span className="flex items-center gap-1.5">
                      <Cloud size={13} />
                      <span>
                        Question {wallState.questionNumber > 0 ? `#${wallState.questionNumber}` : ""}
                      </span>
                    </span>
                    <span className="text-neutral-500 font-mono truncate max-w-[150px]">
                      {eventTitle}
                    </span>
                  </div>

                  <h1 className="text-xl sm:text-2xl font-extrabold text-white leading-snug">
                    {wallState.currentQuestion}
                  </h1>
                </div>

                {submittedTextForWall && !allowAnother ? (
                  <div className="p-5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-center space-y-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto">
                      <CheckCircle2 size={20} />
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                        Sent to the Live Wall
                      </p>
                      <p className="text-base font-bold text-white break-words">
                        &ldquo;{submittedTextForWall}&rdquo;
                      </p>
                      <p className="text-[11px] text-neutral-400 pt-1">
                        Watch the projector wall! Your input resets automatically on the next question.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAllowAnother(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-xs font-semibold text-neutral-200 cursor-pointer"
                    >
                      <Plus size={13} />
                      <span>Submit another response</span>
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleSubmitAnswer} className="space-y-4">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label
                          htmlFor="participant-livewall-input"
                          className="text-xs font-bold uppercase tracking-wider text-neutral-300"
                        >
                          Your Answer
                        </label>
                        <span className="text-[10px] font-mono text-neutral-500 tabular-nums">
                          {answerInput.length}/80
                        </span>
                      </div>
                      <input
                        id="participant-livewall-input"
                        type="text"
                        value={answerInput}
                        onChange={(e) => {
                          setAnswerInput(e.target.value);
                          if (submitError) setSubmitError("");
                        }}
                        placeholder="Type a short word or phrase..."
                        maxLength={80}
                        autoComplete="off"
                        autoFocus
                        disabled={isSubmitting}
                        className="w-full rounded-2xl bg-[#14141a] border border-neutral-700/80 focus:border-orange-500 px-4 py-3.5 text-base font-medium text-white placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-orange-500/20 disabled:opacity-50"
                      />
                    </div>

                    {submitError && (
                      <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-red-400 text-xs font-semibold flex items-center gap-2">
                        <AlertCircle size={15} className="shrink-0" />
                        <span>{submitError}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={isSubmitting || !answerInput.trim()}
                      className="w-full py-3.5 rounded-2xl bg-orange-500 hover:bg-orange-600 active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed text-white font-black text-sm uppercase tracking-wider transition-all cursor-pointer flex items-center justify-center gap-2 shadow-lg shadow-orange-500/20"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 size={16} className="animate-spin" />
                          <span>Submitting...</span>
                        </>
                      ) : (
                        <>
                          <Send size={16} />
                          <span>Submit</span>
                        </>
                      )}
                    </button>
                  </form>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </main>

      <footer className="w-full border-t border-neutral-900 py-5 text-center text-[11px] text-neutral-500">
        ZERO2ONE Live Wall &bull; Real-Time Audience Response
      </footer>
    </div>
  );
}
