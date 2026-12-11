import { BUILD_LABEL } from "../generated/buildInfo";

export { BUILD_LABEL };

export function logInfo(tag: string, ...args: unknown[]): void {
  console.log(`[${BUILD_LABEL}] [${tag}]`, ...args);
}

export function logWarn(tag: string, ...args: unknown[]): void {
  console.warn(`[${BUILD_LABEL}] [${tag}]`, ...args);
}

export function logError(tag: string, ...args: unknown[]): void {
  console.error(`[${BUILD_LABEL}] [${tag}]`, ...args);
}

export function formatErrorWithBuild(message: string): string {
  return `${message} (${BUILD_LABEL})`;
}
