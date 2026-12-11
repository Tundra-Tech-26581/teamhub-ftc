import { describe, expect, it } from 'vitest';
import {
  isJumboEmoji,
  itemsToText,
  mentionsToText,
  plainChat,
  renderChat,
  textToItems,
  textToMentions,
} from './ui/format';

describe('chat formatting', () => {
  it('handles Discord and Google Chat style formatting', () => {
    expect(renderChat('**bold** *it* _it2_ __under__ ~~gone~~ ~gc~ `x*y*`')).toBe(
      '<p><strong>bold</strong> <em>it</em> <em>it2</em> <u>under</u> <s>gone</s> <s>gc</s> <code>x*y*</code></p>',
    );
  });
  it('leaves snake_case, maths and lone symbols alone', () => {
    expect(renderChat('set motor_left_power to 2 * 3 * 4, cost ~5')).toBe(
      '<p>set motor_left_power to 2 * 3 * 4, cost ~5</p>',
    );
  });
  it('keeps code blocks exactly, without formatting', () => {
    expect(renderChat('look:\n```java\nint **x** = 1;\n  <b>\n```\ndone')).toBe(
      '<p>look:</p><pre tabindex="0"><code>int **x** = 1;\n  &lt;b&gt;</code></pre><p>done</p>',
    );
  });
  it('quotes, lists and line breaks', () => {
    expect(renderChat('> one\n> two\nafter\n- a\n- b\n1. c')).toBe(
      '<blockquote>one<br>two</blockquote><p>after</p><ul><li>a</li><li>b</li></ul><ol><li>c</li></ol>',
    );
    expect(renderChat('line 1\nline 2')).toBe('<p>line 1<br>line 2</p>');
  });
  it('links are safe and only http(s)', () => {
    expect(renderChat('see https://ftc-docs.firstinspires.org/x?a=1&b=2.')).toBe(
      '<p>see <a href="https://ftc-docs.firstinspires.org/x?a=1&amp;b=2" target="_blank" rel="noreferrer noopener">https://ftc-docs.firstinspires.org/x?a=1&amp;b=2</a>.</p>',
    );
    expect(renderChat('[**docs**](https://example.org)')).toBe(
      '<p><a href="https://example.org" target="_blank" rel="noreferrer noopener"><strong>docs</strong></a></p>',
    );
    expect(renderChat('[x](javascript:alert(1))')).not.toContain('href="javascript');
  });
  it('escapes HTML everywhere, including inside formatting and spoilers', () => {
    const out = renderChat(
      '<img src=x onerror=alert(1)> **<script>** ||<b>secret</b>|| `<i>` "q" \u0001 0 \u0001',
    );
    expect(out).not.toMatch(/<(img|script|b|i)[\s>]/);
    expect(out).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(out).toContain('data-spoiler');
    expect(out).not.toContain('\u0001');
  });
  it('spots emoji-only messages', () => {
    expect(isJumboEmoji('🎉')).toBe(true);
    expect(isJumboEmoji('🤖 👍❤️')).toBe(true);
    expect(isJumboEmoji('👨‍👩‍👧')).toBe(true);
    expect(isJumboEmoji('nice 🎉')).toBe(false);
    expect(isJumboEmoji('123')).toBe(false);
    expect(isJumboEmoji('🎉🎉🎉🎉🎉🎉🎉')).toBe(false);
  });
  it('plain previews drop formatting', () => {
    expect(plainChat('**Bold** and ||secret|| and ```code```')).toBe('Bold and [spoiler] and [code]');
  });

  it('mentions: typed names become tokens, tokens show as names, and nothing leaks HTML', () => {
    const A = '11111111-1111-4111-8111-111111111111';
    const B = '22222222-2222-4222-8222-222222222222';
    const people = [
      { id: A, name: 'Sam' },
      { id: B, name: 'Sam Rivera' },
    ];
    const stored = textToMentions('hi @Sam Rivera and @sam, email sam@example.com', people);
    expect(stored).toBe(`hi <@${B}> and <@${A}>, email sam@example.com`);
    const names = new Map([
      [A, 'Sam'],
      [B, '<b>Sam Rivera</b>'],
    ]);
    const html = renderChat(stored, { nameOf: (id) => names.get(id), me: A });
    expect(html).toContain('>@&lt;b&gt;Sam Rivera&lt;/b&gt;</span>');
    expect(html).toContain(`data-mention="${A}"`);
    expect(html).toMatch(/bg-warning-soft[^>]*data-mention="1111/);
    expect(renderChat('<@not-an-id> `<@' + A + '>`')).toBe(
      `<p>&lt;@not-an-id&gt; <code>&lt;@${A}&gt;</code></p>`,
    );
    expect(mentionsToText(stored, (id) => names.get(id))).toBe(
      'hi @<b>Sam Rivera</b> and @Sam, email sam@example.com',
    );
    expect(plainChat(stored, 120, (id) => (names.get(id) === undefined ? null : 'X'))).toBe(
      'hi @X and @X, email sam@example.com',
    );
    expect(renderChat('@everyone meet at 5, not someone@everyone.org')).toBe(
      '<p><span class="rounded px-0.5 font-medium bg-warning-soft text-fg">@everyone</span> meet at 5, not someone@everyone.org</p>',
    );
  });

  it('shared hub items: picked titles become tokens and render as placeholders, safely', () => {
    const picked = new Map([
      ['Battery 3', 'batteries:battery:abc-123'],
      ['Battery', 'batteries:battery:zzz'],
    ]);
    const stored = textToItems('charge #Battery 3 please, not #Battery3 or a#Battery 3', picked);
    expect(stored).toBe('charge <#batteries:battery:abc-123> please, not #Battery3 or a#Battery 3');
    expect(renderChat(stored)).toBe(
      '<p>charge <span class="inline-block max-w-full align-middle" data-ref="batteries:battery:abc-123"></span> please, not #Battery3 or a#Battery 3</p>',
    );
    expect(renderChat('<#bad ref"><script>x</script>')).not.toContain('data-ref');
    expect(plainChat(stored)).toBe('charge [hub item] please, not #Battery3 or a#Battery 3');
    const back = new Map<string, string>();
    expect(itemsToText(stored, (r) => (r === 'batteries:battery:abc-123' ? 'Battery 3' : null), back)).toBe(
      'charge #Battery 3 please, not #Battery3 or a#Battery 3',
    );
    expect(back.get('Battery 3')).toBe('batteries:battery:abc-123');
  });
});
