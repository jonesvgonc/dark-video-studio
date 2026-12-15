import type {ReactNode} from "react";

/* eslint-disable @remotion/warn-native-media-tag -- This is an HTML5 preview control in the browser UI, not Remotion composition media. */
export function AudioPreview({src}:{src:string}):ReactNode{
  return <audio controls preload="metadata" src={src}>{t("audio.browserDoesNotOfferAudio")}</audio>;
}
import {t} from "./i18n";
