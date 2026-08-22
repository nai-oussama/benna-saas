/**
 * The one email shape this product sends: a short explanation and a
 * single button. Verification and password reset are both exactly that,
 * so they share a renderer rather than each carrying its own markup.
 *
 * Written as inline-styled HTML with a plain-text twin, because email
 * clients are not browsers: Gmail strips <style> blocks, Outlook renders
 * through Word, and a meaningful share of recipients read text/plain
 * only. Every message therefore ships both parts, and the button is
 * always repeated as a copyable URL underneath — a link that only exists
 * as an <a> is unreachable for anyone whose client blocks it.
 */

export interface ActionEmailContent {
  /** Also used as the <title>; the subject is passed separately. */
  heading: string;
  /** Paragraphs above the button, in order. Plain text, no markup. */
  body: string[];
  buttonLabel: string;
  buttonUrl: string;
  /** Small print under the button — expiry, "ignore this if it wasn't
   * you", who asked for it. */
  footnote: string[];
}

export interface RenderedEmail {
  html: string;
  text: string;
}

const BRAND_NAME = 'Benna';

// Matches the product's primary. Hardcoded rather than read from a
// restaurant's themeColor: these emails come from the platform (sign-up,
// password reset), not from any one tenant.
const BRAND_COLOR = '#c2410c';

/**
 * Every interpolated value below is user-controlled (a staff member's
 * name, their restaurant's name), so all of it goes through this first.
 * An unescaped name containing markup would otherwise let whoever typed
 * it inject HTML into an email the platform sends in its own voice.
 */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderActionEmail(content: ActionEmailContent): RenderedEmail {
  const paragraphs = content.body
    .map(
      (line) =>
        `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#3f3f46;">${escapeHtml(line)}</p>`,
    )
    .join('');

  const footnotes = content.footnote
    .map(
      (line) =>
        `<p style="margin:0 0 8px;font-size:13px;line-height:1.6;color:#71717a;">${escapeHtml(line)}</p>`,
    )
    .join('');

  const url = escapeHtml(content.buttonUrl);

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${escapeHtml(content.heading)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#f4f4f5;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(content.body[0] ?? '')}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f5;padding:32px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background-color:#ffffff;border-radius:14px;border:1px solid #e4e4e7;">
            <tr>
              <td style="padding:28px 32px 8px;">
                <p style="margin:0 0 20px;font-size:15px;font-weight:600;color:${BRAND_COLOR};letter-spacing:-0.01em;">${BRAND_NAME}</p>
                <h1 style="margin:0 0 16px;font-size:20px;line-height:1.35;font-weight:600;color:#18181b;">${escapeHtml(content.heading)}</h1>
                ${paragraphs}
              </td>
            </tr>
            <tr>
              <td style="padding:4px 32px 24px;">
                <a href="${url}" style="display:inline-block;background-color:${BRAND_COLOR};color:#ffffff;font-size:15px;font-weight:600;text-decoration:none;padding:12px 22px;border-radius:9px;">${escapeHtml(content.buttonLabel)}</a>
                <p style="margin:20px 0 0;font-size:13px;line-height:1.6;color:#71717a;">
                  If the button doesn't work, paste this into your browser:<br />
                  <a href="${url}" style="color:${BRAND_COLOR};word-break:break-all;">${url}</a>
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 32px 26px;border-top:1px solid #e4e4e7;">
                ${footnotes}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = [
    `${BRAND_NAME} — ${content.heading}`,
    '',
    ...content.body,
    '',
    `${content.buttonLabel}: ${content.buttonUrl}`,
    '',
    ...content.footnote,
  ].join('\n');

  return { html, text };
}
