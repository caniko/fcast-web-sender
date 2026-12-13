export const ACTIVE_TAB_PERMISSION = "activeTab" as const;

export function permissionExplanation(): string {
  return "Opening this popup checks the current tab for audio and video. Only cast to a receiver you trust.";
}
