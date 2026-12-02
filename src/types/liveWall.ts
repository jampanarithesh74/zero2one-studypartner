export type LiveWallStatus = "waiting" | "active" | "ended";

export interface LiveWallState {
  eventId: string;
  ownerId: string;
  status: LiveWallStatus;
  currentQuestion: string;
  currentQuestionId: string;
  wallKey: string;
  questionNumber: number;
  updatedAt?: any;
  endedAt?: any;
}

export interface LiveWallCloud {
  id: string;
  eventId: string;
  questionId: string;
  wallKey: string;
  normalizedText: string;
  displayText: string;
  count: number;
  xPct: number;
  yPct: number;
  seed: number;
  createdAt?: any;
  updatedAt?: any;
}
