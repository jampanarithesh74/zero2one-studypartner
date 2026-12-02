import { useEffect, useMemo, useRef, useState, CSSProperties, FC } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { Cloud, Zap, CheckCircle2 } from "lucide-react";
import { LiveWallCloud, LiveWallState } from "../../../types/liveWall";
import { PlacedCloud, resolveCloudPlacements } from "./cloudLayout";

interface LiveWallCanvasProps {
  state: LiveWallState;
  clouds: LiveWallCloud[];
  eventCode: string;
  eventTitle?: string;
  compact?: boolean;
  className?: string;
}

interface CloudTierStyle {
  fill: string;
  stroke: string;
  textColor: string;
  badgeBg: string;
  badgeText: string;
  shadowColor: string;
  hasThunder: boolean;
}

function getCloudTierStyle(
  count: number,
  maxCount: number,
  isThunderLeader: boolean
): CloudTierStyle {
  const ratio = maxCount > 0 ? count / maxCount : 0;

  // Tier 4: Dark Storm Cloud (#1E293B) with white contrasting text + thunder when leader
  if (isThunderLeader || (count >= 2 && (count >= 4 || count === maxCount))) {
    return {
      fill: "#1E293B",
      stroke: "#0F172A",
      textColor: "#FFFFFF",
      badgeBg: "rgba(255, 255, 255, 0.14)",
      badgeText: "#FEF08A",
      shadowColor: "rgba(15, 23, 42, 0.24)",
      hasThunder: isThunderLeader,
    };
  }

  // Tier 3: Deep Slate Storm Cloud (#475569)
  if (count >= 3 && ratio >= 0.45) {
    return {
      fill: "#475569",
      stroke: "#334155",
      textColor: "#F8FAFC",
      badgeBg: "rgba(255, 255, 255, 0.16)",
      badgeText: "#F8FAFC",
      shadowColor: "rgba(51, 65, 85, 0.18)",
      hasThunder: false,
    };
  }

  // Tier 2: Medium Gray Cloud (#94A3B8)
  if (count >= 2) {
    return {
      fill: "#94A3B8",
      stroke: "#64748B",
      textColor: "#0F172A",
      badgeBg: "rgba(15, 23, 42, 0.1)",
      badgeText: "#0F172A",
      shadowColor: "rgba(100, 116, 139, 0.16)",
      hasThunder: false,
    };
  }

  // Tier 1: Bright White / Soft Slate Cloud (#F8FAFC)
  return {
    fill: "#F8FAFC",
    stroke: "#CBD5E1",
    textColor: "#0F172A",
    badgeBg: "rgba(15, 23, 42, 0.08)",
    badgeText: "#334155",
    shadowColor: "rgba(148, 163, 184, 0.2)",
    hasThunder: false,
  };
}

interface FluffyCloudItemProps {
  placed: PlacedCloud;
  maxCount: number;
  isThunderLeader: boolean;
  compact?: boolean;
}

const FluffyCloudItem: FC<FluffyCloudItemProps> = ({
  placed,
  maxCount,
  isThunderLeader,
  compact,
}) => {
  const { cloud, cx, cy, width, height, scale } = placed;
  const style = getCloudTierStyle(cloud.count, maxCount, isThunderLeader);

  const floatDuration = `${6 + (cloud.seed % 5)}s`;
  const floatDelay = `${-((cloud.seed % 9) * 0.65).toFixed(2)}s`;

  const displayScaleFactor = compact ? 0.72 : 1;
  const effectiveW = Math.round(width * displayScaleFactor);
  const effectiveH = Math.round(height * displayScaleFactor);

  const fontSizePx = compact
    ? Math.round(12 * Math.min(1.22, scale))
    : Math.round(15 * Math.min(1.28, scale));

  return (
    <div
      style={{
        left: `${cx}px`,
        top: `${cy}px`,
        width: `${effectiveW}px`,
        height: `${effectiveH}px`,
        transform: "translate(-50%, -50%)",
        zIndex: style.hasThunder ? 30 : Math.min(25, 10 + cloud.count),
        transition:
          "left 420ms cubic-bezier(0.22, 1, 0.36, 1), top 420ms cubic-bezier(0.22, 1, 0.36, 1), width 360ms ease-out, height 360ms ease-out",
      }}
      className="absolute select-none pointer-events-none"
    >
      <div
        className="w-full h-full relative animate-livewall-float flex items-center justify-center"
        style={
          {
            "--cloud-float-duration": floatDuration,
            "--cloud-float-delay": floatDelay,
          } as CSSProperties
        }
      >
        {/* Electric glow halo behind thunder storm clouds */}
        {style.hasThunder && (
          <div
            aria-hidden="true"
            className="animate-livewall-glow absolute -inset-3 rounded-full pointer-events-none"
            style={{
              background:
                "radial-gradient(circle at 50% 60%, rgba(250, 204, 21, 0.35), rgba(30, 41, 59, 0.08) 58%, transparent 74%)",
            }}
          />
        )}

        {/* Stylized Fluffy Cumulus SVG Cloud */}
        <svg
          viewBox="0 0 260 155"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="absolute inset-0 w-full h-full overflow-visible"
          style={{
            filter: `drop-shadow(0 10px 18px ${style.shadowColor})`,
          }}
        >
          <path
            d="M 52 128 C 24 128 10 110 10 89 C 10 70 25 55 46 53 C 51 28 74 12 101 12 C 120 12 137 21 147 34 C 156 26 168 21 182 21 C 207 21 226 39 229 63 C 243 68 252 81 252 96 C 252 115 236 128 213 128 Z"
            fill={style.fill}
            stroke={style.stroke}
            strokeWidth="2.5"
            strokeLinejoin="round"
            style={{
              transition: "fill 450ms ease, stroke 450ms ease",
            }}
          />
        </svg>

        {/* Cloud Content */}
        <div
          className="relative z-10 flex flex-col items-center justify-center text-center px-5 pt-2 pb-1 max-w-full"
          style={{ color: style.textColor }}
        >
          <span
            className="font-bold tracking-tight leading-tight break-words line-clamp-2"
            style={{ fontSize: `${fontSizePx}px` }}
          >
            {cloud.displayText}
          </span>

          {cloud.count > 1 && (
            <span
              className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums leading-none"
              style={{
                backgroundColor: style.badgeBg,
                color: style.badgeText,
              }}
            >
              {style.hasThunder && <Zap size={10} className="fill-current" />}
              <span>&times;{cloud.count}</span>
            </span>
          )}
        </div>

        {/* Dramatic Lightning Bolt Below Dominant Storm Cloud */}
        {style.hasThunder && (
          <svg
            viewBox="0 0 64 56"
            aria-hidden="true"
            className="animate-livewall-thunder absolute left-1/2 -translate-x-1/2 pointer-events-none"
            style={{
              top: "84%",
              width: compact ? "38px" : "52px",
              height: compact ? "34px" : "46px",
              filter: "drop-shadow(0 0 10px rgba(245, 158, 11, 0.75))",
            }}
          >
            {/* Main forked lightning bolt */}
            <polygon
              points="35,2 14,29 27,29 21,54 49,22 34,22"
              fill="#F59E0B"
              stroke="#B45309"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            <polygon
              points="34,5 19,27 30,27 25,47 44,24 32,24"
              fill="#FEF08A"
            />
            {/* Secondary electric spark */}
            <polyline
              points="46,12 56,22 50,24 58,34"
              fill="none"
              stroke="#FBBF24"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </div>
    </div>
  );
};

export function LiveWallCanvas({
  state,
  clouds,
  eventCode,
  eventTitle,
  compact = false,
  className = "",
}: LiveWallCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const placedPositionsRef = useRef<Map<string, { cx: number; cy: number }>>(new Map());
  const lastWallKeyRef = useRef<string>("");

  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 1280,
    height: 760,
  });

  // Measure container size responsively
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize({ width: rect.width, height: rect.height });
      }
    };

    updateSize();

    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(updateSize);
      observer.observe(el);
      return () => observer.disconnect();
    }

    window.addEventListener("resize", updateSize);
    return () => window.removeEventListener("resize", updateSize);
  }, []);

  // Determine top frequency & thunder leaders
  const { maxCount, leaderIds, totalSubmissions } = useMemo(() => {
    let max = 0;
    let total = 0;
    for (const c of clouds) {
      if (c.count > max) max = c.count;
      total += c.count;
    }

    const leaders = new Set<string>();
    if (max >= 2) {
      const topClouds = clouds
        .filter((c) => c.count === max)
        .sort((a, b) => b.seed - a.seed)
        .slice(0, 2);
      topClouds.forEach((c) => leaders.add(c.id));
    }

    return { maxCount: max, leaderIds: leaders, totalSubmissions: total };
  }, [clouds]);

  // Reset cached coordinates whenever admin pushes a new question or clears the wall
  if (lastWallKeyRef.current !== state.wallKey) {
    placedPositionsRef.current = new Map();
    lastWallKeyRef.current = state.wallKey;
  }

  // Compute collision-free placements
  const placedClouds = useMemo(() => {
    const topReserve = compact ? 76 : stageSize.width < 768 ? 148 : 134;
    const qrReserveWidth = compact ? 120 : 230;
    const qrReserveHeight = compact ? 72 : 124;

    const { placed, nextMap } = resolveCloudPlacements(
      clouds,
      placedPositionsRef.current,
      {
        width: stageSize.width,
        height: stageSize.height,
        topReserve,
        qrReserveWidth,
        qrReserveHeight,
      },
      leaderIds
    );

    placedPositionsRef.current = nextMap;
    return placed;
  }, [clouds, stageSize.width, stageSize.height, leaderIds, compact]);

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const cleanCode = (eventCode || "").trim().toUpperCase();
  const joinUrl = cleanCode ? `${origin}/events/join?code=${encodeURIComponent(cleanCode)}` : "";
  const isEnded = state.status === "ended";
  const hasQuestion = Boolean(state.currentQuestion && state.currentQuestion.trim());

  const topLeadersList = useMemo(
    () => [...clouds].sort((a, b) => b.count - a.count).slice(0, 5),
    [clouds]
  );

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full bg-white text-slate-900 overflow-hidden select-none ${className}`}
    >
      {/* Top Question Header Band */}
      <header
        className={`relative z-40 w-full flex flex-col items-center text-center border-b border-slate-100 bg-white/95 backdrop-blur-sm ${
          compact ? "px-4 py-3" : "px-6 sm:px-12 pt-5 pb-4"
        }`}
      >
        <div className="flex items-center justify-center gap-2 text-slate-500 font-semibold uppercase tracking-widest mb-1.5">
          <span className={compact ? "text-[9px]" : "text-[11px]"}>
            {eventTitle ? `${eventTitle} • ` : ""}Live Wall
            {state.questionNumber > 0 ? ` • Question #${state.questionNumber}` : ""}
          </span>
          {totalSubmissions > 0 && (
            <span
              className={`font-mono font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded-md tabular-nums ${
                compact ? "text-[9px]" : "text-[11px]"
              }`}
            >
              {totalSubmissions} {totalSubmissions === 1 ? "response" : "responses"}
            </span>
          )}
        </div>

        <h1
          className={`font-extrabold tracking-tight text-slate-900 max-w-4xl leading-tight ${
            compact ? "text-sm sm:text-base line-clamp-1" : "text-2xl sm:text-4xl lg:text-[42px]"
          }`}
          style={{ textWrap: "balance" }}
        >
          {hasQuestion ? state.currentQuestion : "Waiting for host to ask a question..."}
        </h1>
      </header>

      {/* Main Pure White Cloud Canvas */}
      <div className="absolute inset-0">
        {placedClouds.map((placed) => (
          <FluffyCloudItem
            key={placed.cloud.id}
            placed={placed}
            maxCount={maxCount}
            isThunderLeader={leaderIds.has(placed.cloud.id)}
            compact={compact}
          />
        ))}
      </div>

      {/* Empty Question / Idle Helper State */}
      {!isEnded && clouds.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none px-6 pt-20">
          <div className="text-center max-w-md space-y-2.5">
            <div className="w-12 h-12 rounded-2xl bg-slate-50 border border-slate-200 text-slate-400 flex items-center justify-center mx-auto">
              <Cloud size={24} />
            </div>
            <p className={`font-semibold text-slate-500 ${compact ? "text-xs" : "text-base"}`}>
              {hasQuestion
                ? "Answers will float onto the wall in real time as participants submit."
                : "Participant submissions will appear here once the host broadcasts a question."}
            </p>
          </div>
        </div>
      )}

      {/* Session Ended Summary Banner */}
      {isEnded && (
        <div className="absolute inset-0 z-40 bg-white/85 backdrop-blur-sm flex items-center justify-center p-6 pt-24">
          <div className="max-w-lg w-full bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 shadow-xl text-center space-y-5">
            <div className="w-12 h-12 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center mx-auto">
              <CheckCircle2 size={24} />
            </div>
            <div className="space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-widest text-slate-500">
                Session Concluded
              </p>
              <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900">
                Thank You for Participating
              </h2>
            </div>

            {topLeadersList.length > 0 && (
              <div className="text-left space-y-2 pt-2 border-t border-slate-100">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Final Top Responses
                </p>
                <div className="space-y-1.5">
                  {topLeadersList.map((item, idx) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-sm"
                    >
                      <span className="font-semibold text-slate-800 truncate pr-3">
                        {idx + 1}. {item.displayText}
                      </span>
                      <span className="font-mono font-bold text-slate-700 tabular-nums shrink-0">
                        &times;{item.count}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Subtle Bottom-Right Join Code & QR Corner */}
      {!compact && cleanCode && !isEnded && (
        <aside
          aria-label="Join Event Info"
          className="absolute bottom-4 right-4 z-40 bg-white/95 backdrop-blur-sm border border-slate-200 rounded-2xl p-2.5 shadow-sm flex items-center gap-3"
        >
          {joinUrl && (
            <div className="p-1 bg-white rounded-lg border border-slate-100 shrink-0">
              <QRCodeCanvas
                value={joinUrl}
                size={68}
                level="M"
                marginSize={0}
                bgColor="#FFFFFF"
                fgColor="#0F172A"
              />
            </div>
          )}
          <div className="pr-1.5 space-y-0.5 text-left">
            <div className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
              Join Code
            </div>
            <div className="font-mono text-base font-extrabold tracking-wider text-slate-900">
              {cleanCode}
            </div>
            <div className="text-[10px] font-medium text-slate-500">
              /events/join
            </div>
          </div>
        </aside>
      )}
    </div>
  );
}
