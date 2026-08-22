import {
  isURL,
  registerDecorator,
  ValidationArguments,
  ValidationOptions,
} from 'class-validator';

/**
 * Hosts that may still be reached over plain `http:`.
 *
 * Loopback and the private/link-local ranges, and nothing else. These
 * are the addresses a development install actually serves on — an upload
 * made from this machine comes back on `127.0.0.1`, and one made from a
 * phone on the office wifi comes back on the LAN address the API is
 * bound to (see UploadsService and the CORS_ORIGIN comment about the
 * same dual-access setup). Requiring TLS there would mean requiring a
 * certificate for `192.168.1.50`, which nobody has.
 *
 * Everything reachable from the public internet must be `https:`.
 */
function isPrivateHost(hostname: string): boolean {
  // `new URL()` keeps IPv6 hosts in brackets; strip them before matching.
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');

  if (host === 'localhost' || host.endsWith('.localhost')) {
    return true;
  }

  // IPv6 loopback, and the IPv4-mapped form of it.
  if (host === '::1' || host === '::ffff:127.0.0.1') {
    return true;
  }

  const octets = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);

  if (!octets) {
    return false;
  }

  const [first, second] = [Number(octets[1]), Number(octets[2])];

  return (
    first === 127 || // loopback
    first === 10 || // RFC 1918
    (first === 172 && second >= 16 && second <= 31) || // RFC 1918
    (first === 192 && second === 168) || // RFC 1918
    (first === 169 && second === 254) // link-local
  );
}

/**
 * The validator for every image URL the app stores — logos, cover photos
 * and menu-item pictures — whether it was pasted in by hand or produced
 * by UploadsService.
 *
 * Three rules, each earning its place:
 *
 * **A protocol is required.** `isURL`'s default accepts `evil.example`
 * with no scheme at all. Such a value lands in an `<img src>` where the
 * browser resolves it *relative to the current page*, and it would also
 * sail straight past the TLS rule below by having no protocol to check.
 * Requiring one is what makes that rule mean anything.
 *
 * **`https:` for anything public.** These strings are stored and then
 * served to every customer who opens a menu, so a plain-`http:` logo is
 * content on a bank-linked page that any network between the diner and
 * that host can rewrite — and on an HTTPS site the browser blocks it as
 * mixed content anyway, leaving a restaurant with silently missing
 * images. `http:` is therefore confined to the private hosts above,
 * which is exactly where development lives and where TLS is not
 * obtainable.
 *
 * **`require_tld: false`.** class-validator's default rejects
 * `http://localhost:3000/uploads/x.png`, which is precisely the URL an
 * upload returns on a dev machine — the default would make uploading a
 * logo work and then saving it fail.
 */
export function IsImageUrl(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string): void {
    registerDecorator({
      name: 'isImageUrl',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(value: unknown): boolean {
          if (typeof value !== 'string') {
            return false;
          }

          if (
            !isURL(value, {
              require_tld: false,
              require_protocol: true,
              protocols: ['http', 'https'],
            })
          ) {
            return false;
          }

          // Parsed rather than string-matched: `https:` can be spelled
          // with any casing, and the host has to be read out properly
          // to be judged. isURL above has already established this
          // parses.
          let parsed: URL;
          try {
            parsed = new URL(value);
          } catch {
            return false;
          }

          return (
            parsed.protocol === 'https:' ||
            (parsed.protocol === 'http:' && isPrivateHost(parsed.hostname))
          );
        },
        defaultMessage(args: ValidationArguments): string {
          return `${args.property} must be an https:// URL (http:// is allowed only for localhost and private addresses)`;
        },
      },
    });
  };
}
