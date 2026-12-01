import type { ComponentType, SVGProps } from "react";
import { AriaPortrait } from "./AriaPortrait";
import { KestrelPortrait } from "./KestrelPortrait";
import { NovaPortrait } from "./NovaPortrait";
import { SablePortrait } from "./SablePortrait";
import { WrenPortrait } from "./WrenPortrait";
import { SynthiaPortrait } from "./SynthiaPortrait";
import { SYNTHIA_ID } from "../../characters/synthia";

/**
 * Registry of bespoke local character artwork, keyed by character id.
 * CharacterPortrait looks a character up here first; anyone not yet
 * illustrated (e.g. a freshly created character) falls back to the
 * generic tinted silhouette so the UI never breaks, dropping a new
 * entry in here is all a future illustrated character needs.
 */
export const CHARACTER_PORTRAIT_ART: Record<string, ComponentType<SVGProps<SVGSVGElement>>> = {
  aria: AriaPortrait,
  kestrel: KestrelPortrait,
  nova: NovaPortrait,
  sable: SablePortrait,
  wren: WrenPortrait,
  [SYNTHIA_ID]: SynthiaPortrait,
};
