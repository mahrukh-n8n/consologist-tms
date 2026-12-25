import { MAX_PDF_CONCURRENT_RUNS } from "./catalog";

type AdmissionState = { active: number };

const globalForAdmission = globalThis as unknown as {
  __tmsPdfAdmission?: AdmissionState;
};

function state(): AdmissionState {
  if (!globalForAdmission.__tmsPdfAdmission) {
    globalForAdmission.__tmsPdfAdmission = { active: 0 };
  }
  return globalForAdmission.__tmsPdfAdmission;
}

/**
 * Bounded in-process admission for PDF operations.
 * Work is CPU/RAM intensive per request; reject excess work with a clear retry message.
 */
export async function withPdfAdmission<T>(work: () => Promise<T>): Promise<T> {
  const current = state();
  if (current.active >= MAX_PDF_CONCURRENT_RUNS) {
    throw new Error(
      "PDF tools are busy with other documents. Try again in a moment.",
    );
  }
  current.active += 1;
  try {
    return await work();
  } finally {
    current.active = Math.max(0, current.active - 1);
  }
}

export function resetPdfAdmissionForTests(): void {
  state().active = 0;
}
