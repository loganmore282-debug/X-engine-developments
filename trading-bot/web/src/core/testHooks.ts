// Test-only switches. The browser tests set `window.__TB_TEST` before the page starts (page.addInitScript); a real visitor never has it.
// Everything here can only make the app stricter or show an error screen on the visitor's OWN device; none of it gives access to anything.
//   crash: 'bot'          the named page throws once rendered (proves the error screen shows "Try again")
//   idleMs / warnMs       shorter idle sign-out timing (never longer than the real 60 minutes / 2 minutes)
export interface TestHooks { crash?: string; idleMs?: number; warnMs?: number }
export const testHooks = (): TestHooks => ((typeof window !== 'undefined' && (window as unknown as { __TB_TEST?: TestHooks }).__TB_TEST) || {});
export function CrashProbe({ name }: { name: string }): null { if (testHooks().crash === name) throw new Error('test crash'); return null; }
