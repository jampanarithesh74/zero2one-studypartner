import {
  doc,
  collection,
  query,
  where,
  limit,
  onSnapshot,
  setDoc,
  updateDoc,
  getDoc,
  deleteDoc,
  increment,
  serverTimestamp,
  Unsubscribe,
} from "firebase/firestore";
import { auth, db } from "../lib/firebase";
import { LiveWallCloud, LiveWallState } from "../types/liveWall";

export enum LiveWallOperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

function reportLiveWallFirestoreError(
  error: unknown,
  operationType: LiveWallOperationType,
  path: string | null
): never {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
    },
    operationType,
    path,
  };
  console.error("Firestore LiveWall Error:", JSON.stringify(errInfo));
  throw new Error(
    error instanceof Error ? error.message : "Live Wall database operation failed."
  );
}

function makeOpaqueId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

/**
 * Compute deterministic 64-bit hex digest (two 32-bit FNV-1a passes)
 * so concurrent submissions of the same normalized answer resolve to the exact same doc ID.
 */
function fnv1a64Hex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5 ^ 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + ((i + 1) * 31);
    h2 = Math.imul(h2, 0x01000193);
  }
  const p1 = (h1 >>> 0).toString(16).padStart(8, "0");
  const p2 = (h2 >>> 0).toString(16).padStart(8, "0");
  return `${p1}${p2}`;
}

/**
 * Normalize participant input:
 * - Trims leading/trailing whitespace
 * - Collapses multiple spaces into single spaces
 * - Produces lowercase `normalizedText` for case-insensitive grouping ("React" & "react")
 * - Preserves clean `displayText` capped at 80 characters
 */
export function normalizeLiveWallAnswer(rawInput: string): {
  normalizedText: string;
  displayText: string;
  slug: string;
} {
  const collapsed = rawInput.replace(/\s+/g, " ").trim().slice(0, 80);
  const normalizedText = collapsed.toLowerCase();
  const safeSlug = normalizedText.replace(/[^a-z0-9]/g, "").slice(0, 14) || "ans";
  const digest = fnv1a64Hex(normalizedText);

  return {
    normalizedText,
    displayText: collapsed,
    slug: `${safeSlug}_${digest}`,
  };
}

/**
 * Deterministic initial scatter coordinates & animation seed for a newly spawned cloud.
 */
function computeInitialScatter(normalizedText: string): {
  xPct: number;
  yPct: number;
  seed: number;
} {
  let h = 2166136261;
  for (let i = 0; i < normalizedText.length; i++) {
    h ^= normalizedText.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const u1 = ((h >>> 0) % 1000) / 1000;
  const u2 = (((h >>> 10) ^ (h >>> 3)) % 1000) / 1000;
  const seed = (h >>> 0) % 1000;

  return {
    xPct: Math.round((12 + u1 * 74) * 10) / 10,
    yPct: Math.round((24 + u2 * 58) * 10) / 10,
    seed,
  };
}

export function getDefaultLiveWallState(eventId: string, ownerId = ""): LiveWallState {
  return {
    eventId,
    ownerId,
    status: "waiting",
    currentQuestion: "",
    currentQuestionId: "",
    wallKey: "",
    questionNumber: 0,
  };
}

/**
 * Subscribe to the single lightweight Live Wall state document (`events/{eventId}/liveWall/state`).
 * Used by Projector, Control Room, and all Participant views (1 doc read per question push).
 */
export function subscribeLiveWallState(
  eventId: string,
  onData: (state: LiveWallState) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!eventId) return () => {};

  const statePath = `events/${eventId}/liveWall/state`;
  const stateRef = doc(db, "events", eventId, "liveWall", "state");

  return onSnapshot(
    stateRef,
    (snap) => {
      if (!snap.exists()) {
        onData(getDefaultLiveWallState(eventId));
        return;
      }
      const d = snap.data() as Record<string, any>;
      onData({
        eventId: d.eventId || eventId,
        ownerId: d.ownerId || "",
        status: d.status === "active" || d.status === "ended" ? d.status : "waiting",
        currentQuestion: typeof d.currentQuestion === "string" ? d.currentQuestion : "",
        currentQuestionId: typeof d.currentQuestionId === "string" ? d.currentQuestionId : "",
        wallKey: typeof d.wallKey === "string" ? d.wallKey : "",
        questionNumber: typeof d.questionNumber === "number" ? d.questionNumber : 0,
        updatedAt: d.updatedAt,
        endedAt: d.endedAt,
      });
    },
    (error) => {
      const info = {
        error: error.message,
        operationType: LiveWallOperationType.GET,
        path: statePath,
        authInfo: { userId: auth.currentUser?.uid ?? null },
      };
      console.error("Firestore LiveWall State Listener Error:", JSON.stringify(info));
      onError?.(error);
    }
  );
}

/**
 * Subscribe strictly to the aggregated answer clouds for the active `wallKey`.
 * Bounded to max 80 unique answer clouds so 100+ participants never trigger raw ungrouped stream lag.
 */
export function subscribeLiveWallClouds(
  eventId: string,
  wallKey: string,
  onData: (clouds: LiveWallCloud[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!eventId || !wallKey) {
    onData([]);
    return () => {};
  }

  const colPath = `events/${eventId}/liveWallClouds`;
  const cloudsCol = collection(db, "events", eventId, "liveWallClouds");
  const q = query(cloudsCol, where("wallKey", "==", wallKey), limit(80));

  return onSnapshot(
    q,
    (snap) => {
      const items: LiveWallCloud[] = [];
      snap.forEach((docSnap) => {
        const d = docSnap.data() as Record<string, any>;
        items.push({
          id: docSnap.id,
          eventId: d.eventId || eventId,
          questionId: d.questionId || "",
          wallKey: d.wallKey || wallKey,
          normalizedText: d.normalizedText || "",
          displayText: d.displayText || d.normalizedText || "",
          count: typeof d.count === "number" && d.count > 0 ? d.count : 1,
          xPct: typeof d.xPct === "number" ? d.xPct : 50,
          yPct: typeof d.yPct === "number" ? d.yPct : 50,
          seed: typeof d.seed === "number" ? d.seed : 0,
          createdAt: d.createdAt,
          updatedAt: d.updatedAt,
        });
      });

      // Deterministic sort: oldest created first so earlier clouds maintain stable placement
      items.sort((a, b) => {
        const tA = a.createdAt?.toMillis?.() ?? 0;
        const tB = b.createdAt?.toMillis?.() ?? 0;
        if (tA !== tB) return tA - tB;
        return a.id.localeCompare(b.id);
      });

      onData(items);
    },
    (error) => {
      const info = {
        error: error.message,
        operationType: LiveWallOperationType.LIST,
        path: colPath,
        authInfo: { userId: auth.currentUser?.uid ?? null },
      };
      console.error("Firestore LiveWall Clouds Listener Error:", JSON.stringify(info));
      onError?.(error);
    }
  );
}

/**
 * Admin Action: Broadcast a new active question to the Live Wall and reset wallKey
 * so the projector clears old clouds and all participant inputs prepare for the new question.
 */
export async function broadcastLiveWallQuestion(
  eventId: string,
  ownerId: string,
  questionText: string,
  previousQuestionNumber: number
): Promise<{ questionId: string; wallKey: string }> {
  const cleanQuestion = questionText.replace(/\s+/g, " ").trim().slice(0, 300);
  if (!cleanQuestion) {
    throw new Error("Please enter a question before broadcasting.");
  }

  const questionId = makeOpaqueId("q");
  const wallKey = makeOpaqueId("w");
  const statePath = `events/${eventId}/liveWall/state`;

  try {
    await setDoc(doc(db, "events", eventId, "liveWall", "state"), {
      eventId,
      ownerId,
      status: "active",
      currentQuestion: cleanQuestion,
      currentQuestionId: questionId,
      wallKey,
      questionNumber: (previousQuestionNumber || 0) + 1,
      updatedAt: serverTimestamp(),
    });

    // Ensure root event doc reflects active live status for joining/routing
    try {
      await updateDoc(doc(db, "events", eventId), {
        status: "active",
        acceptingParticipants: true,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-fatal if caller already published/activated
    }

    return { questionId, wallKey };
  } catch (err) {
    reportLiveWallFirestoreError(err, LiveWallOperationType.WRITE, statePath);
  }
}

/**
 * Admin Action: Clear all clouds from the Live Wall immediately by rotating `wallKey`
 * (O(1) single write, zero lag) and opportunistically pruning visible prior docs in the background.
 */
export async function clearLiveWallClouds(
  eventId: string,
  ownerId: string,
  currentState: LiveWallState,
  visibleCloudIds: string[] = []
): Promise<string> {
  const newWallKey = makeOpaqueId("w");
  const statePath = `events/${eventId}/liveWall/state`;

  try {
    await setDoc(doc(db, "events", eventId, "liveWall", "state"), {
      eventId,
      ownerId: currentState.ownerId || ownerId,
      status: currentState.status === "ended" ? "ended" : currentState.currentQuestion ? "active" : "waiting",
      currentQuestion: currentState.currentQuestion || "",
      currentQuestionId: currentState.currentQuestionId || "",
      wallKey: newWallKey,
      questionNumber: currentState.questionNumber || 0,
      updatedAt: serverTimestamp(),
    });

    // Best-effort background cleanup of stale cloud docs (non-blocking)
    if (visibleCloudIds.length > 0) {
      Promise.allSettled(
        visibleCloudIds.slice(0, 80).map((cid) =>
          deleteDoc(doc(db, "events", eventId, "liveWallClouds", cid))
        )
      ).catch(() => {});
    }

    return newWallKey;
  } catch (err) {
    reportLiveWallFirestoreError(err, LiveWallOperationType.WRITE, statePath);
  }
}

/**
 * Admin Action: End the Live Wall event for all connected projector and participant devices.
 */
export async function endLiveWallEvent(
  eventId: string,
  ownerId: string,
  currentState: LiveWallState
): Promise<void> {
  const statePath = `events/${eventId}/liveWall/state`;

  try {
    await setDoc(doc(db, "events", eventId, "liveWall", "state"), {
      eventId,
      ownerId: currentState.ownerId || ownerId,
      status: "ended",
      currentQuestion: currentState.currentQuestion || "",
      currentQuestionId: currentState.currentQuestionId || "",
      wallKey: currentState.wallKey || "",
      questionNumber: currentState.questionNumber || 0,
      endedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await updateDoc(doc(db, "events", eventId), {
      status: "completed",
      acceptingParticipants: false,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    reportLiveWallFirestoreError(err, LiveWallOperationType.WRITE, statePath);
  }
}

/**
 * Participant Action: Submit a short word/phrase answer.
 * Aggregates case-insensitively on a single doc (`events/{eventId}/liveWallClouds/{wallKey}_{slug}`)
 * using atomic `increment(1)` so 100+ concurrent participants update smoothly with zero lag.
 */
export async function submitLiveWallAnswer(
  eventId: string,
  questionId: string,
  wallKey: string,
  rawAnswer: string
): Promise<{ cloudId: string; displayText: string; normalizedText: string }> {
  if (!eventId || !questionId || !wallKey) {
    throw new Error("No active question to submit an answer for.");
  }

  const { normalizedText, displayText, slug } = normalizeLiveWallAnswer(rawAnswer);
  if (!normalizedText) {
    throw new Error("Please enter a valid word or short phrase.");
  }

  const cloudId = `${wallKey}_${slug}`.slice(0, 120);
  const cloudPath = `events/${eventId}/liveWallClouds/${cloudId}`;
  const cloudRef = doc(db, "events", eventId, "liveWallClouds", cloudId);

  try {
    const existingSnap = await getDoc(cloudRef);
    if (existingSnap.exists()) {
      await updateDoc(cloudRef, {
        count: increment(1),
        updatedAt: serverTimestamp(),
      });
      const existingDisplay = existingSnap.data()?.displayText || displayText;
      return { cloudId, displayText: existingDisplay, normalizedText };
    }

    const { xPct, yPct, seed } = computeInitialScatter(normalizedText);

    try {
      await setDoc(cloudRef, {
        id: cloudId,
        eventId,
        questionId,
        wallKey,
        normalizedText,
        displayText,
        count: 1,
        xPct,
        yPct,
        seed,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return { cloudId, displayText, normalizedText };
    } catch (raceErr: any) {
      // Handle exact-millisecond race where another participant created the same cloud doc first
      if (raceErr?.code === "permission-denied" || raceErr?.code === "already-exists") {
        await updateDoc(cloudRef, {
          count: increment(1),
          updatedAt: serverTimestamp(),
        });
        return { cloudId, displayText, normalizedText };
      }
      throw raceErr;
    }
  } catch (err) {
    reportLiveWallFirestoreError(err, LiveWallOperationType.WRITE, cloudPath);
  }
}
