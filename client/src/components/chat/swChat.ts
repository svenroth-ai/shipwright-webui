/* swChat.ts — what the chat pane reads differently for a Shipwright 2.0 change (swChatItems.ts says which items). */
import { createContext } from "react";

import type { SwOperatorMessage, SwWaitingMessage } from "../../lib/swChatApi";

export const SW_WAITING_TEXT = "Waiting for the next step";
export const SW_EARLIER_MESSAGES = "Earlier messages of yours may no longer be shown.";
export const SW_MODEL_LINE = "The change's settings decide the model of a step.";
/** What the waiting line under a message says. */
export const QueuedTextContext = createContext("Waiting for Claude to finish");
/** The operator messages of the change the chat stands in. */
export const SwMessagesContext = createContext<SwOperatorMessage[] | undefined>(undefined);
/** The messages the core says wait, and when it was read. */
export const SwWaitingContext = createContext<{ list?: SwWaitingMessage[]; at?: number }>({});
