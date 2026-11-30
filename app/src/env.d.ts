declare const __APP_VERSION__: string;
declare const __DEV__: boolean;

declare module "*.css";

/** webOS Luna bridge (present only on the TV). */
declare class PalmServiceBridge {
  onservicecallback: ((message: string) => void) | null;
  call(uri: string, params: string): void;
  cancel(): void;
}

interface Window {
  PalmServiceBridge?: typeof PalmServiceBridge;
  webOS?: { platformBack?: () => void; fetchAppId?: () => string; platform?: Record<string, unknown> };
  webOSSystem?: { version?: string; platformVersion?: string };
  launchParams?: string;
  webkitSpeechRecognition?: unknown;
}
