import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { UpdateRestaurantDto } from '../../restaurants/dto/update-restaurant.dto';

function errorsForLogo(logoUrl: unknown): string[] {
  const instance = plainToInstance(UpdateRestaurantDto, { logoUrl });

  return validateSync(instance)
    .filter((error) => error.property === 'logoUrl')
    .flatMap((error) => Object.values(error.constraints ?? {}));
}

const accepted = (value: unknown) => errorsForLogo(value).length === 0;

describe('IsImageUrl', () => {
  describe('public hosts must use TLS', () => {
    it.each([
      'https://cdn.example.test/logo.png',
      'https://example.test:8443/a/b/logo.jpg',
      'HTTPS://example.test/logo.png',
    ])('accepts %p', (value) => {
      expect(accepted(value)).toBe(true);
    });

    /**
     * These strings are stored and then served to every customer who
     * opens the menu. Over plain http they are rewritable by any network
     * in between, and an HTTPS page blocks them as mixed content — so a
     * restaurant would simply lose its images.
     */
    it.each([
      'http://cdn.example.test/logo.png',
      'http://203.0.113.10/logo.png',
      'http://example.test:8080/logo.png',
    ])('rejects %p', (value) => {
      expect(accepted(value)).toBe(false);
      expect(errorsForLogo(value).join(' ')).toMatch(/https/i);
    });
  });

  /**
   * Development genuinely cannot use TLS here: an upload made on this
   * machine returns a 127.0.0.1 URL, and one made from a phone on the
   * office wifi returns the LAN address. Nobody holds a certificate for
   * 192.168.1.50.
   */
  describe('local and private hosts may still use http', () => {
    it.each([
      'http://localhost:3000/uploads/a.png',
      'http://127.0.0.1:53219/uploads/a.png',
      'http://192.168.1.50:3000/uploads/a.png',
      'http://10.0.0.7:3000/uploads/a.png',
      'http://172.16.4.2:3000/uploads/a.png',
      'http://172.31.255.1:3000/uploads/a.png',
      'http://[::1]:3000/uploads/a.png',
    ])('accepts %p', (value) => {
      expect(accepted(value)).toBe(true);
    });

    // 172.15 and 172.32 sit just outside RFC 1918 — public addresses
    // that must not inherit the private-range exemption.
    it.each(['http://172.15.0.1/a.png', 'http://172.32.0.1/a.png'])(
      'rejects %p, which is outside the private range',
      (value) => {
        expect(accepted(value)).toBe(false);
      },
    );
  });

  describe('shape', () => {
    /**
     * Without an explicit scheme the browser resolves the value relative
     * to the current page — and a value with no protocol has no protocol
     * to hold to the TLS rule, which would make that rule bypassable by
     * simply omitting it.
     */
    it.each(['example.test/logo.png', '//example.test/logo.png'])(
      'rejects %p for having no protocol',
      (value) => {
        expect(accepted(value)).toBe(false);
      },
    );

    it.each([
      'javascript:alert(1)',
      'data:image/png;base64,AAAA',
      'ftp://example.test/logo.png',
      'file:///etc/passwd',
    ])('rejects the %p scheme', (value) => {
      expect(accepted(value)).toBe(false);
    });

    it.each([['not a url'], [''], [42], [{ url: 'https://x.test' }]])(
      'rejects %p',
      (value) => {
        expect(accepted(value)).toBe(false);
      },
    );

    /**
     * `@IsOptional()` skips both `undefined` and `null`, which is the
     * existing and intended behaviour: omitting the field leaves the
     * logo alone, and sending null clears it. Neither is a URL this
     * validator has an opinion about.
     */
    it.each([[undefined], [null]])('leaves %p to @IsOptional()', (value) => {
      expect(errorsForLogo(value)).toEqual([]);
    });
  });
});
