/* swChat.ts — what the chat pane reads differently for a Shipwright 2.0 change (swChatItems.ts says which items). */
import { createContext } from "react";

import type { SwOperatorMessage, SwWaitingMessage } from "../../lib/swChatApi";

export const SW_WAITING_TEXT = "Waiting for the next step";
/** No run will take it until the change goes on. */
export const SW_HELD_TEXT = "Stopped. Handed over when the change continues";
export const SW_EARLIER_MESSAGES = "Earlier messages of yours may no longer be shown.";
/** What the waiting line under a message says. */
export const QueuedTextContext = createContext("Waiting for Claude to finish");
/** The operator messages of the change the chat stands in. */
export const SwMessagesContext = createContext<SwOperatorMessage[] | undefined>(undefined);
/** The messages the core says wait, when it was read, and whether the change stands stopped. */
export const SwWaitingContext = createContext<{ list?: SwWaitingMessage[]; at?: number; stopped?: boolean; idle?: boolean }>({});
