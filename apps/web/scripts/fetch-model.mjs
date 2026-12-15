// Copies the ONNX runtime and downloads the MiniLM sentence model into
// public/, so the browser loads them from this site and never from a
// third-party CDN. Runs before dev and build; files already present are kept.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const require = createRequire(import.meta.url);

const MODEL = "Xenova/all-MiniLM-L6-v2";
const REVISION = "main";
const FILES = ["config.json", "tokenizer.json", "tokenizer_config.json", "special_tokens_map.json", "onnx/model_quantized.onnx"];

const modelDir = path.join(root, "public", "models", MODEL);
const ortDir = path.join(root, "public", "ort");

const copyRuntime = () => {
  const dist = path.dirname(require.resolve("@huggingface/transformers"));
  fs.mkdirSync(ortDir, { recursive: true });
  for (const name of fs.readdirSync(dist)) {
    if (!/^ort-wasm.*\.(wasm|mjs)$/.test(name)) continue;
    const target = path.join(ortDir, name);
    const source = path.join(dist, name);
    if (fs.existsSync(target) && fs.statSync(target).size === fs.statSync(source).size) continue;
    fs.copyFileSync(source, target);
    console.log(`[model] copied ${name}`);
  }
};

const download = async (file) => {
  const target = path.join(modelDir, file);
  if (fs.existsSync(target) && fs.statSync(target).size > 0) return;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const url = `https://huggingface.co/${MODEL}/resolve/${REVISION}/${file}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  fs.writeFileSync(`${target}.tmp`, bytes);
  fs.renameSync(`${target}.tmp`, target);
  const digest = createHash("sha256").update(bytes).digest("hex").slice(0, 12);
  console.log(`[model] downloaded ${file} (${(bytes.length / 1e6).toFixed(1)} MB, sha256 ${digest}…)`);
};

copyRuntime();
try {
  for (const file of FILES) await download(file);
} catch (error) {
  // Smart search is optional: a failed download leaves the app working with
  // the built-in word matcher, and the next run tries again.
  console.warn(`[model] could not download the search model: ${error instanceof Error ? error.message : error}`);
}
