import { useSyncExternalStore } from "react";

const noChanges = () => () => {};

/**
 * False until the page's code has loaded. Anything used before that would be
 * ignored without a word, so keep it disabled.
 */
export function useIsReady() {
  return useSyncExternalStore(
    noChanges,
    () => true,
    () => false,
  );
}
