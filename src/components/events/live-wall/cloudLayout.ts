import { LiveWallCloud } from "../../../types/liveWall";

export interface PlacedCloud {
  cloud: LiveWallCloud;
  /** Center X in pixels inside the stage container */
  cx: number;
  /** Center Y in pixels inside the stage container */
  cy: number;
  /** Visual width in pixels (including scale) */
  width: number;
  /** Visual height in pixels (including scale) */
  height: number;
  /** Scale multiplier based on frequency */
  scale: number;
  /** Extra space reserved below cloud when lightning bolt is active */
  extraBottom: number;
}

export interface StageBounds {
  width: number;
  height: number;
  topReserve: number;
  qrReserveWidth: number;
  qrReserveHeight: number;
}

export function computeCloudScale(count: number): number {
  const safeCount = Math.max(1, count);
  return Math.min(1.48, 1 + Math.log2(safeCount) * 0.155);
}

/**
 * Estimates visual bounding box dimensions of a fluffy cloud from its display text and frequency scale.
 */
export function estimateCloudDimensions(
  displayText: string,
  count: number,
  isThunderLeader: boolean
): { width: number; height: number; scale: number; extraBottom: number } {
  const scale = computeCloudScale(count);
  const text = displayText.trim() || "Answer";
  const words = text.split(/\s+/);

  // Simulate balanced line wrapping around max ~16-18 chars
  let lines = 1;
  let maxLineLen = 0;
  let currentLineLen = 0;

  for (const w of words) {
    if (w.length > 16) {
      if (currentLineLen > 0) {
        maxLineLen = Math.max(maxLineLen, currentLineLen);
        lines++;
        currentLineLen = 0;
      }
      const chunks = Math.ceil(w.length / 16);
      lines += chunks - 1;
      maxLineLen = Math.max(maxLineLen, Math.min(16, w.length));
      currentLineLen = w.length % 16 || 16;
    } else if (currentLineLen === 0) {
      currentLineLen = w.length;
    } else if (currentLineLen + 1 + w.length <= 17) {
      currentLineLen += 1 + w.length;
    } else {
      maxLineLen = Math.max(maxLineLen, currentLineLen);
      lines++;
      currentLineLen = w.length;
    }
  }
  maxLineLen = Math.max(maxLineLen, currentLineLen);

  // Add padding for fluffy SVG cumulus lobes + count pill
  const baseWidth = Math.max(138, Math.min(276, maxLineLen * 10.6 + 76));
  const baseHeight = Math.max(88, Math.min(164, lines * 22 + 64));

  return {
    width: Math.round(baseWidth * scale),
    height: Math.round(baseHeight * scale),
    scale,
    extraBottom: isThunderLeader ? Math.round(52 * Math.min(1.25, scale)) : 0,
  };
}

interface BoxRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function toRect(
  cx: number,
  cy: number,
  w: number,
  h: number,
  extraBottom: number,
  pad: number
): BoxRect {
  return {
    left: cx - w / 2 - pad,
    right: cx + w / 2 + pad,
    top: cy - h / 2 - pad,
    bottom: cy + h / 2 + extraBottom + pad,
  };
}

function rectsOverlapArea(a: BoxRect, b: BoxRect): number {
  const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  if (overlapX <= 0) return 0;
  const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  if (overlapY <= 0) return 0;
  return overlapX * overlapY;
}

function clampPosition(
  cx: number,
  cy: number,
  w: number,
  h: number,
  extraBottom: number,
  bounds: StageBounds
): { cx: number; cy: number } {
  const margin = 20;
  const minX = margin + w / 2;
  const maxX = Math.max(minX, bounds.width - margin - w / 2);
  const minY = bounds.topReserve + h / 2 + 12;
  const maxY = Math.max(minY, bounds.height - margin - h / 2 - extraBottom);

  return {
    cx: Math.max(minX, Math.min(maxX, cx)),
    cy: Math.max(minY, Math.min(maxY, cy)),
  };
}

/**
 * Spatial Grid + Scale-Aware Bounding-Box Collision Resolver.
 * - Preserves existing cloud coordinates so answers never teleport randomly when a new answer arrives.
 * - Finds scattered non-overlapping grid cells for newly spawned clouds.
 * - Respects the top question header and bottom-right QR/join code zone.
 * - Performs gentle bounded separation if a growing storm cloud touches a neighbor.
 */
export function resolveCloudPlacements(
  clouds: LiveWallCloud[],
  previousMap: Map<string, { cx: number; cy: number }>,
  bounds: StageBounds,
  leaderIds: Set<string>
): { placed: PlacedCloud[]; nextMap: Map<string, { cx: number; cy: number }> } {
  const width = Math.max(640, bounds.width);
  const height = Math.max(420, bounds.height);
  const effectiveBounds: StageBounds = { ...bounds, width, height };

  const CLOUD_PADDING = 18; // Includes space for +-5px float animation
  const qrRect: BoxRect = {
    left: width - bounds.qrReserveWidth - 16,
    right: width,
    top: height - bounds.qrReserveHeight - 16,
    bottom: height,
  };

  const placedList: PlacedCloud[] = [];
  const nextMap = new Map<string, { cx: number; cy: number }>();

  // Step 1: Restore existing pinned clouds first (so existing clouds remain stable)
  const newClouds: LiveWallCloud[] = [];
  for (const cloud of clouds) {
    const dims = estimateCloudDimensions(
      cloud.displayText,
      cloud.count,
      leaderIds.has(cloud.id)
    );
    const prev = previousMap.get(cloud.id);
    if (prev) {
      const clamped = clampPosition(
        prev.cx,
        prev.cy,
        dims.width,
        dims.height,
        dims.extraBottom,
        effectiveBounds
      );
      placedList.push({
        cloud,
        cx: clamped.cx,
        cy: clamped.cy,
        ...dims,
      });
      nextMap.set(cloud.id, clamped);
    } else {
      newClouds.push(cloud);
    }
  }

  // Step 2: Place new clouds onto non-overlapping spatial grid slots
  const stepX = 44;
  const stepY = 40;

  for (const cloud of newClouds) {
    const dims = estimateCloudDimensions(
      cloud.displayText,
      cloud.count,
      leaderIds.has(cloud.id)
    );

    const margin = 20;
    const minX = margin + dims.width / 2;
    const maxX = Math.max(minX, width - margin - dims.width / 2);
    const minY = bounds.topReserve + dims.height / 2 + 12;
    const maxY = Math.max(minY, height - margin - dims.height / 2 - dims.extraBottom);

    // Preferred scattered anchor from cloud's xPct/yPct
    const preferredX = minX + ((cloud.xPct - 10) / 80) * Math.max(1, maxX - minX);
    const preferredY = minY + ((cloud.yPct - 20) / 68) * Math.max(1, maxY - minY);

    // Build spatial grid candidates
    const candidates: Array<{ cx: number; cy: number; score: number }> = [];
    for (let y = minY; y <= maxY; y += stepY) {
      for (let x = minX; x <= maxX; x += stepX) {
        // Deterministic per-cloud jitter so clouds look organically scattered rather than rigid rows
        const jitterX = (((cloud.seed * 37 + Math.round(y)) % 21) - 10) * 0.9;
        const jitterY = (((cloud.seed * 53 + Math.round(x)) % 19) - 9) * 0.9;
        const clamped = clampPosition(
          x + jitterX,
          y + jitterY,
          dims.width,
          dims.height,
          dims.extraBottom,
          effectiveBounds
        );
        const dx = clamped.cx - preferredX;
        const dy = clamped.cy - preferredY;
        candidates.push({
          cx: clamped.cx,
          cy: clamped.cy,
          score: dx * dx + dy * dy,
        });
      }
    }

    // Ensure at least the clamped preferred anchor is in candidates
    if (candidates.length === 0) {
      const clamped = clampPosition(
        preferredX,
        preferredY,
        dims.width,
        dims.height,
        dims.extraBottom,
        effectiveBounds
      );
      candidates.push({ cx: clamped.cx, cy: clamped.cy, score: 0 });
    }

    candidates.sort((a, b) => a.score - b.score);

    let chosen = { cx: candidates[0].cx, cy: candidates[0].cy };
    let minOverlap = Infinity;

    for (const cand of candidates) {
      const candRect = toRect(
        cand.cx,
        cand.cy,
        dims.width,
        dims.height,
        dims.extraBottom,
        CLOUD_PADDING
      );

      let overlap = rectsOverlapArea(candRect, qrRect);
      if (overlap > 0 && minOverlap === 0) continue;

      for (const existing of placedList) {
        const exRect = toRect(
          existing.cx,
          existing.cy,
          existing.width,
          existing.height,
          existing.extraBottom,
          CLOUD_PADDING
        );
        overlap += rectsOverlapArea(candRect, exRect);
        if (overlap >= minOverlap) break;
      }

      if (overlap === 0) {
        chosen = { cx: cand.cx, cy: cand.cy };
        minOverlap = 0;
        break;
      }

      if (overlap < minOverlap) {
        minOverlap = overlap;
        chosen = { cx: cand.cx, cy: cand.cy };
      }
    }

    const item: PlacedCloud = {
      cloud,
      cx: chosen.cx,
      cy: chosen.cy,
      ...dims,
    };
    placedList.push(item);
    nextMap.set(cloud.id, chosen);
  }

  // Step 3: Gentle bounded scale-growth relaxation pass (handles clouds growing larger as counts rise)
  const RELAX_PASSES = 14;
  for (let pass = 0; pass < RELAX_PASSES; pass++) {
    let anyMoved = false;

    for (let i = 0; i < placedList.length; i++) {
      const a = placedList[i];
      const rectA = toRect(a.cx, a.cy, a.width, a.height, a.extraBottom, 14);

      // Keep clear of bottom-right QR corner
      if (rectsOverlapArea(rectA, qrRect) > 0) {
        a.cx -= 18;
        a.cy -= 14;
        const clamped = clampPosition(a.cx, a.cy, a.width, a.height, a.extraBottom, effectiveBounds);
        a.cx = clamped.cx;
        a.cy = clamped.cy;
        anyMoved = true;
      }

      for (let j = i + 1; j < placedList.length; j++) {
        const b = placedList[j];
        const rectB = toRect(b.cx, b.cy, b.width, b.height, b.extraBottom, 14);

        const overlapX = Math.min(rectA.right, rectB.right) - Math.max(rectA.left, rectB.left);
        const overlapY = Math.min(rectA.bottom, rectB.bottom) - Math.max(rectA.top, rectB.top);

        if (overlapX > 0 && overlapY > 0) {
          anyMoved = true;
          const dx = b.cx - a.cx;
          const dy = b.cy - a.cy;

          if (overlapX < overlapY) {
            const push = overlapX / 2 + 2;
            const dir = dx >= 0 ? 1 : -1;
            a.cx -= dir * push;
            b.cx += dir * push;
          } else {
            const push = overlapY / 2 + 2;
            const dir = dy >= 0 ? 1 : -1;
            a.cy -= dir * push;
            b.cy += dir * push;
          }

          const clampedA = clampPosition(a.cx, a.cy, a.width, a.height, a.extraBottom, effectiveBounds);
          a.cx = clampedA.cx;
          a.cy = clampedA.cy;

          const clampedB = clampPosition(b.cx, b.cy, b.width, b.height, b.extraBottom, effectiveBounds);
          b.cx = clampedB.cx;
          b.cy = clampedB.cy;
        }
      }
    }

    if (!anyMoved) break;
  }

  for (const item of placedList) {
    nextMap.set(item.cloud.id, { cx: item.cx, cy: item.cy });
  }

  return { placed: placedList, nextMap };
}
