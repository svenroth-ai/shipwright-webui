/*
 * readViewerText.ts — the text a file viewer shows. A Shipwright 2.0 document is
 * answered at once from the last good read; while the server reads it again, the
 * viewer asks again and shows what that read gave: the new text, or why it failed.
 */
import { fetchFileText, fileUrl } from "./externalApi";
import { fetchTextFile, type TextFile } from "./fetchTextFile";
import { fetchSessionFileText } from "./sessionFileApi";

export const SW_REFRESH_POLL_MS = 2_000;

export async function readViewerText(
  projectId: string,
  sessionTaskId: string | undefined,
  path: string,
  show: (file: TextFile) => void,
  cancelled: () => boolean,
): Promise<void> {
  if (sessionTaskId) return show(await fetchSessionFileText(sessionTaskId, path));
  let file = await fetchFileText(projectId, path);
  show(file);
  while (file.refreshing) {
    await new Promise((resolve) => setTimeout(resolve, SW_REFRESH_POLL_MS));
    if (cancelled()) return;
    file = await fetchTextFile(`${fileUrl(projectId, path)}&after=refresh`);
    show(file);
  }
}
