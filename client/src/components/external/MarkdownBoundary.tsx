/*
 * MarkdownBoundary — around ONE text's Markdown. Deeply nested input ("- " a thousand times, inside a few KB)
 * makes the renderer throw, or draws a tree so deep that the browser's tab crashes while laying it out. Such a
 * text is shown plain: without that, the route's error screen (or a dead tab) takes the place of the whole page,
 * for good, because the text stays in the conversation. A boundary adds no element while all is well.
 */
import { Component, type ReactNode } from "react";

/** Far beyond what anyone writes (a list in a list in a list is 6), far below where a browser gives up. */
export const MAX_MARKDOWN_DEPTH = 100;

interface TreeNode { children?: TreeNode[] }

/** A rehype plugin: stops a too deeply nested tree before anything is drawn. Walks without recursion. */
export function rehypeDepthLimit() {
  return (tree: TreeNode): void => {
    const open: Array<[TreeNode, number]> = [[tree, 0]];
    for (let next = open.pop(); next; next = open.pop()) {
      const [node, depth] = next;
      if (depth > MAX_MARKDOWN_DEPTH) throw new RangeError("Markdown nested too deeply to draw");
      for (const child of node.children ?? []) open.push([child, depth + 1]);
    }
  };
}

interface Props {
  text: string;
  children: ReactNode;
}

interface State {
  text: string;
  failed: boolean;
}

export class MarkdownBoundary extends Component<Props, State> {
  state: State = { text: this.props.text, failed: false };

  static getDerivedStateFromProps(props: Props, state: State): State | null {
    return props.text === state.text ? null : { text: props.text, failed: false }; // another text is tried afresh
  }

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  render(): ReactNode {
    return this.state.failed ? <p className="chat-text whitespace-pre-wrap [overflow-wrap:anywhere]">{this.props.text}</p> : this.props.children;
  }
}
