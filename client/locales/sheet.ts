// Matches Paseo's AdaptiveModalSheet (`isMobile || !isWeb`, compact < 600pt),
// where @gorhom/bottom-sheet dismisses before notifying onOpenChange(false).
export const SHEET_BREAKPOINT = 600;

export function usesBottomSheet(os: string, width: number): boolean {
  return os !== "web" || width < SHEET_BREAKPOINT;
}
