import { getCountryIso2, getNationalityIso2, getFlagImageUrl } from '../../src/core/utils/countryFlags';

describe('getCountryIso2', () => {
  test('covers F1 host countries as Jolpica and OpenF1 name them', () => {
    expect([
      'UK', 'United Kingdom', 'USA', 'United States', 'UAE', 'United Arab Emirates', 'Saudi Arabia', 'Monaco',
      'Azerbaijan', 'Qatar', 'Singapore', 'Netherlands', 'Bahrain', 'Australia', 'China', 'Japan', 'Italy',
      'Spain', 'Canada', 'Austria', 'Hungary', 'Belgium', 'Mexico', 'Brazil', 'Portugal', 'Turkey',
      'Russia', 'France', 'Germany', 'Malaysia', 'Korea', 'India', 'South Africa', 'Argentina',
    ].map(getCountryIso2)).toEqual([
      'gb', 'gb', 'us', 'us', 'ae', 'ae', 'sa', 'mc', 'az', 'qa', 'sg', 'nl', 'bh', 'au', 'cn', 'jp', 'it',
      'es', 'ca', 'at', 'hu', 'be', 'mx', 'br', 'pt', 'tr', 'ru', 'fr', 'de', 'my', 'kr', 'in', 'za', 'ar',
    ]);
  });

  test('accepts Spanish names regardless of accents, case and punctuation', () => {
    expect(getCountryIso2('Reino Unido')).toBe('gb');
    expect(getCountryIso2('EE. UU.')).toBe('us');
    expect(getCountryIso2('Emiratos Árabes Unidos')).toBe('ae');
    expect(getCountryIso2('arabia saudita')).toBe('sa');
    expect(getCountryIso2('MÉXICO')).toBe('mx');
    expect(getCountryIso2('Países Bajos')).toBe('nl');
    expect(getCountryIso2('Japón')).toBe('jp');
    expect(getCountryIso2('Azerbaiyán')).toBe('az');
  });

  test('returns null for unknown or missing names instead of guessing', () => {
    expect(getCountryIso2('Atlantis')).toBeNull();
    expect(getCountryIso2('')).toBeNull();
    expect(getCountryIso2(null)).toBeNull();
  });
});

describe('getNationalityIso2', () => {
  test('maps driver nationalities used by Jolpica', () => {
    const expected = {
      Dutch: 'nl', British: 'gb', Monegasque: 'mc', Spanish: 'es', Mexican: 'mx', Australian: 'au', Thai: 'th',
      Canadian: 'ca', German: 'de', French: 'fr', Danish: 'dk', Finnish: 'fi', Japanese: 'jp', Chinese: 'cn',
      Italian: 'it', 'New Zealander': 'nz', Argentine: 'ar', Brazilian: 'br', American: 'us',
    };
    Object.entries(expected).forEach(([nationality, iso]) => {
      expect(getNationalityIso2(nationality)).toBe(iso);
    });
  });

  test('handles Spanish forms, compound values and unknown nationalities', () => {
    expect(getNationalityIso2('neerlandés')).toBe('nl');
    expect(getNationalityIso2('Monegasco')).toBe('mc');
    expect(getNationalityIso2('American-Italian')).toBe('us');
    expect(getNationalityIso2('Martian')).toBeNull();
    expect(getNationalityIso2(undefined)).toBeNull();
  });
});

describe('getFlagImageUrl', () => {
  test('builds a flagcdn PNG URL with the default width', () => {
    expect(getFlagImageUrl('gb')).toBe('https://flagcdn.com/w80/gb.png');
    expect(getFlagImageUrl('NL', 40)).toBe('https://flagcdn.com/w40/nl.png');
  });

  test('snaps unsupported widths up to the next size flagcdn serves', () => {
    expect(getFlagImageUrl('mc', 100)).toBe('https://flagcdn.com/w160/mc.png');
    expect(getFlagImageUrl('mc', 99999)).toBe('https://flagcdn.com/w2560/mc.png');
  });

  test('returns null for invalid codes', () => {
    [null, '', 'gbr', 'g1', '../x', undefined].forEach(code => expect(getFlagImageUrl(code)).toBeNull());
  });
});
