import { copyFileSync, realpathSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import type { Asset, Motif, Rights, Scene } from "../model.ts";
import { illustration } from "./art.ts";
import type { Brief, StockItem } from "./editorial.ts";
import { ffmpeg, fingerprint, hashFile, probe, produceFile, produceFileAsync, publicDir, run } from "./io.ts";
import type { Charge, Store } from "./store.ts";

type Receipt = { rights: Rights; charge: Charge };
type Adapter = { revision: string };
export type TtsProvider = Adapter & {
  synthesize: (request: { text: string; language: string; voice: string; rate?: number }, output: string) => Receipt;
};
export type ImageProvider = Adapter & {
  generate: (request: { visual: Motif; direction: string }, output: string) => Receipt;
};
export type StockProvider = Adapter & {
  acquire: (request: { entry: StockItem; file: string }, output: string) => Receipt;
};

export const zeroCost: Charge = { currency: "USD", micros: 0 };

export function original(basis: string): Rights {
  return { kind: "original", owner: "Dark Video Studio project", basis };
}

const speechReceipt = (voice: string): Receipt => ({
  rights: original("Original narration synthesized locally using " + voice),
  charge: zeroCost,
});

const ttsProviders: Record<string, TtsProvider> = {
  "windows-sapi": {
    revision: "1",
    synthesize: ({ text, voice, rate = 1 }, output) => {
      if (process.platform !== "win32") throw new Error("Select espeak when running outside Windows");
      run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `
        $ErrorActionPreference = 'Stop'
        $speech = New-Object -ComObject SAPI.SpVoice
        $selected = $null
        foreach ($token in $speech.GetVoices()) {
          if ($token.GetDescription().StartsWith($env:DVS_SAPI_VOICE,[StringComparison]::OrdinalIgnoreCase)) {
            $selected = $token
            break
          }
        }
        if ($null -eq $selected) {
          throw "Windows Desktop voice unavailable. Install it or select espeak."
        }
        $speech.Voice = $selected
        $speech.Rate = [int]$env:DVS_SAPI_RATE
        $audio = New-Object -ComObject SAPI.SpFileStream
        $audio.Open($env:DVS_SAPI_OUTPUT, 3, $false)
        try {
          $speech.AudioOutputStream = $audio
          $text = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:DVS_SAPI_TEXT))
          $speech.Speak($text, 16) | Out-Null
        } finally {
          $audio.Close()
        }
      `], false, {
        ...process.env,
        DVS_SAPI_VOICE: voice,
        DVS_SAPI_RATE: String(Math.round((rate - 1) * 12)),
        DVS_SAPI_OUTPUT: output,
        DVS_SAPI_TEXT: Buffer.from(text).toString("base64"),
      });
      return speechReceipt(voice);
    },
  },
  espeak: {
    revision: "1",
    synthesize: ({ text, voice, rate = 1 }, output) => {
      run("espeak-ng", ["-v", voice, "-s", String(Math.round(155 * rate)), "-w", output, "--", text]);
      return speechReceipt(voice);
    },
  },
};

const imageProviders: Record<string, ImageProvider> = {
  illustration: {
    revision: "1",
    generate: ({ visual }, output) => {
      writeFileSync(output, illustration(visual));
      return { rights: original("Original vector illustration created for this project"), charge: zeroCost };
    },
  },
};

const stockProviders: Record<string, StockProvider> = {
  "local-catalog": {
    revision: "1",
    acquire: ({ entry, file }, output) => {
      if (hashFile(file) !== entry.sha256) {
        throw new Error("Stock file no longer matches the reviewed hash for " + entry.id);
      }
      if (!probe(file).streams.some((stream) => stream.codec_type === "video")) {
        throw new Error("No video stream in stock item " + entry.id);
      }
      ffmpeg(["-i", file, "-map", "0:v:0", "-an", "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", output]);
      if (hashFile(file) !== entry.sha256) throw new Error("Stock changed during import for " + entry.id);
      return { rights: entry.rights, charge: zeroCost };
    },
  },
};

function adapter<T extends Adapter>(providers: Record<string, T>, name: string): T {
  if (!Object.hasOwn(providers, name)) throw new Error("Unknown provider " + name);
  return providers[name];
}

function cacheTarget(project: string, kind: Asset["kind"], provider: string, input: unknown, extension: string) {
  const id = fingerprint([kind, provider, input, extension]);
  const path = "generated/" + project + "/media/" + id + "." + extension;
  const file = join(publicDir, path);
  function record(receipt: Receipt) {
    const sha256 = hashFile(file);
    const asset: Asset = { id, kind, provider, path, sha256, rights: receipt.rights };
    return { value: { file, sha256, asset }, provider, charge: receipt.charge };
  }
  return { id, file, record };
}

export function cachedAsset(
  store: Store, project: string, kind: Asset["kind"], provider: string,
  input: unknown, extension: string, generate: (output: string) => Receipt,
) {
  const target = cacheTarget(project, kind, provider, input, extension);
  return store.cachedAsset(target.id, () => target.record(produceFile(target.file, generate)));
}

export function cachedAssetAsync(
  store: Store, project: string, kind: Asset["kind"], provider: string,
  input: unknown, extension: string, generate: (output: string) => Promise<Receipt>,
) {
  const target = cacheTarget(project, kind, provider, input, extension);
  return store.cachedAssetAsync(target.id, async () => target.record(await produceFileAsync(target.file, generate)));
}

export function cachedAssetAsyncDetailed(
  store: Store, project: string, kind: Asset["kind"], provider: string,
  input: unknown, extension: string, generate: (output: string) => Promise<Receipt>,
) {
  const target = cacheTarget(project, kind, provider, input, extension);
  return store.cachedAssetAsyncDetailed(target.id, async () => target.record(await produceFileAsync(target.file, generate)));
}

export function acquireMedia(store: Store, brief: Brief, directory: string, scenes: Scene[]) {
  const assets = new Map<string, Asset>();
  const cuts = scenes.map((scene) => {
    let asset: Asset;
    if (scene.stockId) {
      const entry = brief.stock.find(({ id }) => id === scene.stockId);
      if (!entry) throw new Error("Missing approved stock entry for " + scene.id);
      const base = realpathSync(directory);
      const file = realpathSync(resolve(base, entry.file));
      const subpath = relative(base, file);
      if (!subpath || subpath.startsWith(".." + sep) || subpath === ".." || isAbsolute(subpath)) {
        throw new Error("Stock must be stored below the brief directory");
      }
      if (hashFile(file) !== entry.sha256) throw new Error("Unreviewed stock modification: " + entry.id);
      const provider = adapter(stockProviders, brief.providers.stock);
      asset = cachedAsset(store, brief.id, "footage", brief.providers.stock, [provider.revision, entry], "mp4",
        (output) => provider.acquire({ entry, file }, output)).asset;
    } else {
      const provider = adapter(imageProviders, brief.providers.image);
      const request = { visual: scene.visual, direction: scene.direction };
      asset = cachedAsset(store, brief.id, "image", brief.providers.image, [provider.revision, request], "svg",
        (output) => provider.generate(request, output)).asset;
    }
    assets.set(asset.id, asset);
    return { ...scene, visualAssetId: asset.id };
  });
  return { scenes: cuts, assets: [...assets.values()] };
}

export function synthesize(store: Store, brief: Brief, text: string) {
  const { tts, voice } = brief.providers;
  const provider = adapter(ttsProviders, tts);
  const request = { text, voice, language: brief.language };
  return cachedAsset(store, brief.id, "narration", tts, [provider.revision, request], "wav",
    (output) => provider.synthesize(request, output));
}

export function localSpeech(name: string) {
  return adapter(ttsProviders, name);
}

export function copyCached(from: string, to: string) {
  produceFile(to, (output) => copyFileSync(from, output));
}
