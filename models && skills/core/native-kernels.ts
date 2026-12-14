/**
 * Puts the Rust kernels (native/, built and loaded by open-model/native-addon.ts)
 * under the framework's own hot loops. Node-only on purpose: onebrain.ts is
 * imported by browser code and must not load an addon itself, so it exposes a
 * hook (setHyperNativeKernels) and this file fills it.
 *
 * Called once by NeuroclawLLM (models && skills/llm.js) when the app starts.
 * NEUROCLAW_NATIVE=off, no rustc, or a failed build: nothing is installed and
 * the TypeScript loops run exactly as before.
 */
import { setHyperNativeKernels, type HyperNativeKernels } from "./onebrain.js";
import { loadNativeAddon, nativeAddonError } from "./open-model/native-addon.js";

/** Install the Rust kernels. Returns what runs settle()'s hot loops now. */
export function installNativeKernels(): { native: boolean; why: string } {
  const addon = loadNativeAddon() as (ReturnType<typeof loadNativeAddon> & Partial<HyperNativeKernels>) | null;
  if (!addon) return { native: false, why: nativeAddonError() };
  if (typeof addon.hyperRows !== "function" || typeof addon.numericUpdate !== "function") {
    return { native: false, why: "the built addon is older than its sources and has no mesh kernels" };
  }
  setHyperNativeKernels(addon as unknown as HyperNativeKernels);
  return { native: true, why: "" };
}
