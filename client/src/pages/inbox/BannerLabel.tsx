/* A banner's action label: the full wording, or the short one on a phone (the button keeps the full accessible name). */
export function BannerLabel({ full, short }: { full: string; short: string }) {
  return (
    <>
      <span className="inbox-banner-full">{full}</span>
      <span className="inbox-banner-short" aria-hidden="true">
        {short}
      </span>
    </>
  );
}
