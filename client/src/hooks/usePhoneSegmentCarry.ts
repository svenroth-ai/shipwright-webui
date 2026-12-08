/*
 * usePhoneSegmentCarry — what the Viewer shows stays in front when the Mission
 * sidebar changes between its phone form and its column form (turned device).
 */
import { useLayoutEffect, useRef } from "react";

import type { RightSegment } from "../components/external/compactPane";

interface PhoneHost {
  segment: RightSegment;
  onSegmentChange: (segment: RightSegment) => void;
}

interface Wide {
  /** The column sidebar has a document in front. */
  viewerOpen: boolean;
  /** Bring the column sidebar's Viewer up (segment and collapse). */
  reveal: () => void;
}

export function usePhoneSegmentCarry(phone: PhoneHost | undefined, wide: Wide): void {
  const wasPhone = useRef(phone !== undefined);
  const lastPhoneSegment = useRef<RightSegment | undefined>(phone?.segment);
  const isPhone = phone !== undefined;
  useLayoutEffect(() => {
    if (wasPhone.current === isPhone) {
      if (phone) lastPhoneSegment.current = phone.segment;
      return;
    }
    wasPhone.current = isPhone;
    if (phone) {
      phone.onSegmentChange(wide.viewerOpen ? "viewer" : "info");
      lastPhoneSegment.current = wide.viewerOpen ? "viewer" : "info";
    } else if (lastPhoneSegment.current === "viewer") {
      wide.reveal();
    }
  });
}
