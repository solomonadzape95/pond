/// <reference lib="webworker" />
import { env, pipeline, type FeatureExtractionPipeline } from "@huggingface/transformers";

/**
 * Runs MiniLM-L6-v2 (8-bit) off the main thread. Model and runtime files are
 * served by this site from /models and /ort; nothing is fetched from a third
 * party, and the text never leaves this worker.
 */
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = "/models/";
env.useBrowserCache = true;
if (env.backends.onnx.wasm) {
  env.backends.onnx.wasm.wasmPaths = "/ort/";
  // Threads need cross-origin isolation, which this app does not enable.
  env.backends.onnx.wasm.numThreads = 1;
}

type Request =
  | { type: "load" }
  | { type: "embed"; id: number; texts: string[] };

let extractor: Promise<FeatureExtractionPipeline> | null = null;

const post = (message: unknown) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(message);

const load = () => {
  extractor ??= pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2", {
    dtype: "q8",
    device: "wasm",
    progress_callback: (event: { status?: string; loaded?: number; total?: number; file?: string }) => {
      if (event.status === "progress" && event.total) {
        post({ type: "progress", file: event.file, loaded: event.loaded ?? 0, total: event.total });
      }
    },
  }).catch((error: unknown) => {
    extractor = null;
    throw error;
  }) as Promise<FeatureExtractionPipeline>;
  return extractor;
};

self.addEventListener("message", (event: MessageEvent<Request>) => {
  const request = event.data;
  if (request.type === "load") {
    load()
      .then(() => post({ type: "ready" }))
      .catch((error: unknown) => post({ type: "error", message: error instanceof Error ? error.message : String(error) }));
    return;
  }
  if (request.type === "embed") {
    load()
      .then(async (run) => {
        const output = await run(request.texts, { pooling: "mean", normalize: true });
        post({ type: "vectors", id: request.id, vectors: output.tolist() as number[][] });
      })
      .catch((error: unknown) =>
        post({ type: "vectors", id: request.id, error: error instanceof Error ? error.message : String(error) }),
      );
  }
});
