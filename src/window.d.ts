// Global Window augmentation for no-focus mode bridges.
// These functions are assigned in useKeyboardNav and useClipPositions and
// invoked directly from Rust via win.eval() (see src-tauri).
declare global {
  interface Window {
    __beetrootCtrlHeld?: (held: boolean) => void;
    __beetrootNav?: (direction: string) => void;
    /** Enter settles the paste guard. Delete reports whether staging succeeded. */
    __beetrootAction?: (action: string) => void | Promise<void | boolean>;
  }
}

export {};
