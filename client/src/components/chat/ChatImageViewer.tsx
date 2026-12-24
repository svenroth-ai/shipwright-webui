/*
 * ChatImageViewer - an image of a message that opens large (FR-01.86).
 *
 * The small picture is a button; selecting it shows the image over the page, fitted to the screen without being
 * cut. It closes with its close control, the Escape key or a touch beside the image, and the focus is on the small
 * picture again (the dialog does that). No motion: it is there or not.
 */
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useState } from "react";

interface Props {
  url: string;
  onError: () => void;
  /** What the picture is called (a sent file's name); without one it is a picture the user attached. */
  label?: string;
  /** The name of the button: its own for each of Claude's pictures. */
  openLabel?: string;
  /** Asked for only when it comes near the view (Claude's pictures: there can be many far above). */
  lazy?: boolean;
}

export function ChatImageViewer({ url, onError, label, openLabel, lazy }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button type="button" className="chat-thumb-open" aria-label={openLabel ?? "Open image"} data-testid="chat-image-open">
          <img className="chat-thumb" {...(lazy ? { loading: "lazy" as const, decoding: "async" as const, width: 96, height: 96 } : {})} src={url} alt={label ?? "attached image"} onError={onError} />
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="chat-image-overlay" />
        {/* A touch beside the image lands on the content itself, which fills the screen. */}
        <Dialog.Content className="chat-image-view" aria-describedby={undefined} data-testid="chat-image-view" onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <Dialog.Title className="sr-only">{label ?? "Attached image"}</Dialog.Title>
          <img className="chat-image-large" src={url} alt={label ?? "attached image"} data-testid="chat-image-large" />
          <Dialog.Close className="chat-image-close" aria-label="Close image" data-testid="chat-image-close"><X size={18} aria-hidden="true" /></Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
