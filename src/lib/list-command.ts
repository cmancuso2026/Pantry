/**
 * Reads a Slack message to the Pantry bot as a shopping-list command. Plain rules,
 * no AI: every item comes word for word from the message.
 *   "add chicken, rice, and beans to the shopping list" → add [Chicken, Rice, Beans]
 *   "milk and eggs"                                     → add [Milk, Eggs]
 *   "remove eggs" / "got eggs"                          → remove [Eggs]
 *   "list" / "what's on the list?"                      → show
 */
export type ListCommand =
  | { kind: "add"; items: string[] }
  | { kind: "remove"; items: string[] }
  | { kind: "show" }
  | { kind: "help" };

const MAX_ITEMS = 50;
const MAX_LEN = 120;

const LIST_WORDS = String.raw`(?:the |my |our )?(?:shopping |grocery |groceries )?list`;
const SHOW = new RegExp(String.raw`^(?:list|show|show(?: me)? ${LIST_WORDS}|${LIST_WORDS}|what(?:'|’)?s on ${LIST_WORDS}|what(?: is|s)? on ${LIST_WORDS})$`, "i");
const REMOVE = /^(?:remove|delete|take off|take|drop|cross off|got|bought)\s+(.+)$/i;
const ADD = /^(?:please\s+)?(?:add|put|get|buy|we need|i need|need)\s+(.+)$/i;
const TAIL_ADD = new RegExp(String.raw`\s+(?:to|on(?:to)?|onto)\s+${LIST_WORDS}$`, "i");
const TAIL_REMOVE = new RegExp(String.raw`\s+(?:from|off(?: of)?)\s+${LIST_WORDS}$`, "i");

/** Splits "chicken, rice, and beans" / "milk and eggs" / one item per line into names. */
export function splitItems(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of text.split(/[,;\n]+|\s+(?:and|&|\+)\s+/i)) {
    const name = part
      .trim()
      .replace(/^(?:and|&)\s+/i, "")
      .replace(/^[-*•]\s*/, "")
      .replace(/^(?:some|a|an|more|the)\s+/i, "")
      .replace(/[.!?]+$/, "")
      .trim()
      .slice(0, MAX_LEN);
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name.charAt(0).toUpperCase() + name.slice(1));
    if (out.length >= MAX_ITEMS) break;
  }
  return out;
}

export function parseListCommand(message: string): ListCommand {
  // Drop @-mentions and Slack's link markup (<mailto:…|x>), then trailing punctuation.
  const text = message
    .replace(/<@[A-Z0-9]+>/g, "")
    .replace(/<[^>|]*\|([^>]*)>/g, "$1")
    .replace(/<([^>]*)>/g, "$1")
    .replace(/[\s.!?]+$/, "")
    .trim();
  if (!text || /^(?:help|\?|hi|hello|hey|add|remove|delete|put|need|get|buy)$/i.test(text)) return { kind: "help" };
  if (SHOW.test(text)) return { kind: "show" };
  const rm = text.match(REMOVE);
  if (rm) {
    const items = splitItems(rm[1]!.replace(TAIL_REMOVE, ""));
    return items.length ? { kind: "remove", items } : { kind: "help" };
  }
  const add = text.match(ADD);
  const items = splitItems((add ? add[1]! : text).replace(TAIL_ADD, ""));
  return items.length ? { kind: "add", items } : { kind: "help" };
}
