/** Browser-side calls to the learning API. */

export class ApiRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

async function post<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "same-origin",
  });
  const json = (await response.json().catch(() => null)) as
    (T & { error?: undefined }) | { error: { code: string; message: string } } | null;
  if (!response.ok || !json || ("error" in json && json.error)) {
    const err =
      json && "error" in json && json.error
        ? json.error
        : { code: "network", message: "Request failed" };
    throw new ApiRequestError(response.status, err.code, err.message);
  }
  return json as T;
}

export interface AttemptResponse {
  attemptId: string;
  duplicate: boolean;
  result: string;
  score: number | null;
  mode: string;
  evaluation: unknown;
  xpAwarded: number;
  progress: ProgressDelta | null;
  /** False for preview practice of content not reached yet: graded, earns nothing (D-085). */
  counted: boolean;
}

export interface ProgressDelta {
  xpAwarded: number;
  dailyGoalReached: boolean;
  streak: number;
  achievements: { key: string; name: string }[];
}

export const learningApi = {
  /** `resumeSessionId`: continue a session saved on this device (D-110); `resumed` says if it did. */
  startSession: (lessonId: string, resumeSessionId?: string) =>
    post<{ sessionId: string; resumed?: boolean }>("/api/sessions", {
      lessonId,
      ...(resumeSessionId ? { resumeSessionId } : {}),
    }),
  startReview: () => post<{ sessionId: string }>("/api/sessions", { type: "REVIEW" }),
  completeSession: (sessionId: string) =>
    post<{
      completed: boolean;
      lessonId: string | null;
      nextLessonId: string | null;
      progress: ProgressDelta | null;
    }>(`/api/sessions/${sessionId}/complete`),
  submitAttempt: (payload: Record<string, unknown>) =>
    post<AttemptResponse>("/api/attempts", payload),
};

/** Retries transient failures (network / 5xx / 429) with backoff; client errors are not retried. */
export function isNetworkFailure(error: unknown) {
  return (
    !(error instanceof ApiRequestError) ||
    error.status === 0 ||
    error.status >= 500 ||
    error.status === 429
  );
}

export async function withRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      const retriable =
        !(error instanceof ApiRequestError) ||
        error.status >= 500 ||
        error.status === 429 ||
        error.status === 0;
      if (!retriable) throw error;
      await new Promise((r) => setTimeout(r, 400 * 2 ** i));
    }
  }
  throw lastError;
}

/** Disputes one of your handwriting results (M13, D-081). Changes no grade or progress. */
export function submitDispute(body: { clientEventId: string; reason: string; consent: true }) {
  return post<{ id: string; status: string }>("/api/disputes", body);
}
