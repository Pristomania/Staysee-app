/**
 * Whether a failure of Cloud.ru for the voice is the host's trouble, so that the reserve on Yandex is asked (04.12.2026).
 * A refusal of the text itself («Speech synthesis failed» for some sentences, found 28.11.2026) is not: the service cuts such a part in halves
 * and Cloud.ru reads them, so the voice of the reading stays the same and the host is not left alone for a minute for everyone.
 */
import { isHostFailure } from "../yandexRoute.ts";
import { CloudruVoiceError } from "./cloudruVoice.ts";

/** A bad recording or a bad request (4xx) is not the host's trouble either. */
export function hostTrouble(error: unknown): boolean {
  if (error instanceof CloudruVoiceError) {
    if (error.textRefused) return false;
    return isHostFailure(error.status === undefined ? { networkError: true } : { status: error.status });
  }
  return true;
}
