import { Composition, Folder, Still, staticFile, type CalculateMetadataFunction } from "remotion";
import { Documentary, Thumbnail } from "./Composition";
import type { DocumentaryProps, Manifest } from "./model";

const loadManifest: CalculateMetadataFunction<DocumentaryProps> = async ({ props, abortSignal }) => {
  if (props.manifest) return { props, fps: props.manifest.fps, durationInFrames: props.manifest.durationFrames };
  const response = await fetch(staticFile("generated/active.json"), { signal: abortSignal, cache: "no-store" });
  if (response.status === 404) return {};
  if (!response.ok) throw new Error("Could not load project. HTTP " + response.status);
  const manifest = (await response.json()) as Manifest;
  return { props: { manifest, review: true }, fps: manifest.fps, durationInFrames: manifest.durationFrames };
};

const loadThumbnail: CalculateMetadataFunction<DocumentaryProps> = async (options) => {
  const { props } = await loadManifest(options);
  return { props };
};

export const RemotionRoot: React.FC = () => (
  <>
    <Folder name="Documentary">
      <Composition id="Documentary-YouTube" component={Documentary} width={1920} height={1080} fps={30}
        durationInFrames={1800} calculateMetadata={loadManifest} defaultProps={{ manifest: null, review: true }} />
      <Composition id="Documentary-Shorts" component={Documentary} width={1080} height={1920} fps={30}
        durationInFrames={1800} calculateMetadata={loadManifest} defaultProps={{ manifest: null, review: true }} />
    </Folder>
    <Folder name="Thumbnails">
      <Still id="Thumbnail-YouTube" component={Thumbnail} width={1280} height={720}
        calculateMetadata={loadThumbnail} defaultProps={{ manifest: null, review: true }} />
      <Still id="Thumbnail-Shorts" component={Thumbnail} width={1080} height={1920}
        calculateMetadata={loadThumbnail} defaultProps={{ manifest: null, review: true }} />
    </Folder>
  </>
);
