/**
 * Chat message formatting, close to Discord and Google Chat:
 *   **bold**  *italic* or _italic_  __underline__  ~~strike~~ or ~strike~  `code`  ```code block```
 *   ||spoiler||  > quote  - list  1. list  [text](https://link)  bare https:// links
 * Everything is HTML-escaped FIRST, then only these tags are added, so a message can never inject markup.
 * Kept in this tab (not packages/ui) so TeamHub updates don't conflict with it.
 */
const esc = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

// Placeholders use control characters that can't survive escaping or be typed into a message.
const HOLD = '\u0001';
const hold = (store: string[], html: string) => `${HOLD}${store.push(html) - 1}${HOLD}`;
const restore = (s: string, store: string[]) =>
  s.replace(new RegExp(`${HOLD}(\\d+)${HOLD}`, 'g'), (_m, i) => store[Number(i)]);

const SPOILER =
  'th-chat-spoiler cursor-pointer rounded bg-fg px-0.5 text-transparent [&_*]:text-transparent data-[shown]:bg-bg-subtle data-[shown]:text-inherit data-[shown]:[&_*]:text-inherit';

export interface RenderOptions {
  /** Display name for a mentioned person id, or null if unknown. */
  nameOf?: (id: string) => string | null | undefined;
  /** The signed-in person, so their own mentions stand out. */
  me?: string;
}

/** A shared TeamHub item: <#module:type:id>, shown as a live chip that checks the reader's permissions. */
export const ITEM = /<#([a-z][a-z0-9-]{0,30}:[a-z][a-z0-9_-]{0,30}:[A-Za-z0-9_-]{1,64})>/g;

export const MENTION = /<@([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})>/g;
const EVERYONE = /(^|[^\w@.])@everyone(?![\w])/g;
const MENTION_PILL = 'rounded px-0.5 font-medium';

function inline(src: string, store: string[], opts: RenderOptions): string {
  let s = src;
  // Inline code first, so formatting characters inside it are left alone.
  s = s.replace(/`([^`\n]+)`/g, (_m, code) => hold(store, `<code>${esc(code)}</code>`));
  // Shared hub items become empty placeholders that the chat view fills with a live chip.
  s = s.replace(ITEM, (_m, ref: string) =>
    hold(store, `<span class="inline-block max-w-full align-middle" data-ref="${esc(ref)}"></span>`),
  );
  // Mentions: <@id> shows as @Name; the signed-in person's own mentions are highlighted more.
  s = s.replace(MENTION, (_m, id: string) => {
    const name = opts.nameOf?.(id) ?? 'someone';
    const mine = id === opts.me;
    return hold(
      store,
      `<span class="${MENTION_PILL} ${mine ? 'bg-warning-soft text-fg' : 'bg-accent-soft text-accent'}" data-mention="${id}">@${esc(name)}</span>`,
    );
  });
  s = s.replace(
    EVERYONE,
    (_m, pre: string) =>
      `${pre}${hold(store, `<span class="${MENTION_PILL} bg-warning-soft text-fg">@everyone</span>`)}`,
  );
  // Links before escaping touches them: [text](url) and bare URLs.
  s = s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, text, url) =>
    hold(
      store,
      `<a href="${esc(url)}" target="_blank" rel="noreferrer noopener">${formatText(esc(text))}</a>`,
    ),
  );
  s = s.replace(
    /(^|[\s(])(https?:\/\/[^\s<>()"']+[^\s<>()"'.,;:!?])/g,
    (_m, pre, url) =>
      `${pre}${hold(store, `<a href="${esc(url)}" target="_blank" rel="noreferrer noopener">${esc(url)}</a>`)}`,
  );
  return formatText(esc(s));
}

/** Bold, italic, underline, strike and spoilers on already-escaped text. */
function formatText(s: string): string {
  return s
    .replace(
      /\|\|(?!\s)([^|]+?)\|\|/g,
      `<span class="${SPOILER}" data-spoiler role="button" tabindex="0" aria-label="Spoiler: select to show">$1</span>`,
    )
    .replace(/\*\*(?!\s)([^*]+?)\*\*/g, '<strong>$1</strong>')
    .replace(/__(?!\s)([^_]+?)__/g, '<u>$1</u>')
    .replace(/~~(?!\s)([^~]+?)~~/g, '<s>$1</s>')
    .replace(/(^|[^~\w])~(?![\s~])([^~\n]+?)~(?![~\w])/g, '$1<s>$2</s>')
    .replace(/(^|[^*\w])\*(?![\s*])([^*\n]+?)\*(?![*\w])/g, '$1<em>$2</em>')
    .replace(/(^|[^_\w])_(?![\s_])([^_\n]+?)_(?![_\w])/g, '$1<em>$2</em>');
}

export function renderChat(src: string, opts: RenderOptions = {}): string {
  const store: string[] = [];
  // Code blocks keep their text exactly, line breaks included.
  let text = (src ?? '')
    .replace(/(?![\t\n\r])\p{Cc}/gu, '')
    .replace(/\r\n/g, '\n')
    .replace(
      /```(?:[a-zA-Z0-9+#-]{1,20}\n)?\n?([\s\S]*?)\n?```/g,
      (_m, code) => `\n${hold(store, `<pre tabindex="0"><code>${esc(code)}</code></pre>`)}\n`,
    );
  text = text.replace(/^\n+|\n+$/g, '');

  const html: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  let para: string[] = [];
  let quote: string[] = [];
  const flushPara = () => {
    if (para.length) html.push(`<p>${para.map((l) => inline(l, store, opts)).join('<br>')}</p>`);
    para = [];
  };
  const flushQuote = () => {
    if (quote.length)
      html.push(`<blockquote>${quote.map((l) => inline(l, store, opts)).join('<br>')}</blockquote>`);
    quote = [];
  };
  const closeList = () => {
    if (list) html.push(`</${list}>`);
    list = null;
  };
  const flushAll = () => (flushPara(), flushQuote(), closeList());

  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    let m: RegExpExecArray | null;
    if (
      new RegExp(`^${HOLD}\\d+${HOLD}$`).test(line.trim()) &&
      store[Number(line.trim().slice(1, -1))]?.startsWith('<pre')
    ) {
      flushAll();
      html.push(line.trim());
    } else if (!line.trim()) {
      flushAll();
    } else if ((m = /^>\s?(.*)$/.exec(line))) {
      flushPara();
      closeList();
      quote.push(m[1]);
    } else if ((m = /^\s*[-*•]\s+(.*)$/.exec(line))) {
      flushPara();
      flushQuote();
      if (list !== 'ul') {
        closeList();
        html.push('<ul>');
        list = 'ul';
      }
      html.push(`<li>${inline(m[1], store, opts)}</li>`);
    } else if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(line))) {
      flushPara();
      flushQuote();
      if (list !== 'ol') {
        closeList();
        html.push('<ol>');
        list = 'ol';
      }
      html.push(`<li>${inline(m[1], store, opts)}</li>`);
    } else {
      flushQuote();
      closeList();
      para.push(line);
    }
  }
  flushAll();
  return restore(restore(html.join(''), store), store);
}

/** Mentions as `@Name` for the message box (editing), from stored `<@id>` tokens. */
export function mentionsToText(src: string, nameOf: (id: string) => string | null | undefined): string {
  return (src ?? '').replace(MENTION, (m, id: string) => {
    const name = nameOf(id);
    return name ? `@${name}` : m;
  });
}

/**
 * `@Name` typed in the message box becomes a `<@id>` token. Longer names are matched first, so "@Sam Rivera" wins over
 * "@Sam". A name only matches as a whole word.
 */
export function textToMentions(src: string, people: { id: string; name: string }[]): string {
  let out = src;
  for (const p of [...people].sort((a, b) => b.name.length - a.name.length)) {
    if (!p.name.trim()) continue;
    const escName = p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(
      new RegExp(`(^|[^\\w@])@${escName}(?![\\w])`, 'gi'),
      (_m, pre: string) => `${pre}<@${p.id}>`,
    );
  }
  return out;
}

/** `#Title` typed in the message box becomes a `<#ref>` token, for the items picked while writing it. */
export function textToItems(src: string, items: Map<string, string>): string {
  let out = src;
  for (const [title, ref] of [...items].sort((a, b) => b[0].length - a[0].length)) {
    const escTitle = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(
      new RegExp(`(^|[^\\w#])#${escTitle}(?![\\w])`, 'g'),
      (_m, pre: string) => `${pre}<#${ref}>`,
    );
  }
  return out;
}

/** Item tokens as `#Title` for editing, using titles already loaded; unknown items stay as tokens. */
export function itemsToText(
  src: string,
  titleOf: (ref: string) => string | null | undefined,
  picked: Map<string, string>,
): string {
  return (src ?? '').replace(ITEM, (m, ref: string) => {
    const title = titleOf(ref);
    if (!title) return m;
    picked.set(title, ref);
    return `#${title}`;
  });
}

/** True for a short message that is only emoji, which is shown bigger (like Discord and Google Chat). */
export function isJumboEmoji(src: string): boolean {
  const t = (src ?? '').trim();
  if (!t || t.length > 40) return false;
  if (!/^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|‍|️|\s)+$/u.test(t) || /[0-9#*]/.test(t))
    return false;
  return (
    [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(t.replace(/\s+/g, ''))].length <= 6
  );
}

/** Text for previews (replies, notifications): formatting characters removed. */
export function plainChat(src: string, max = 120, nameOf?: RenderOptions['nameOf']): string {
  const t = (src ?? '')
    .replace(MENTION, (_m, id: string) => `@${nameOf?.(id) ?? 'someone'}`)
    .replace(ITEM, '[hub item]')
    .replace(/```[\s\S]*?```/g, '[code]')
    .replace(/\|\|[^|]+\|\|/g, '[spoiler]')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/(\*\*|__|~~|[*_~`>])/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}
