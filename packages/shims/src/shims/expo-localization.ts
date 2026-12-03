function parseLanguage(raw: any) {
  const tag = String(raw || 'en-US').replace(/_/g, '-');
  const [languageCode, region] = tag.split('-');
  return {
    languageTag: tag,
    languageCode: languageCode ?? 'en',
    languageScriptCode: null,
    regionCode: region ?? null,
    languageRegionCode: region ?? null,
    currencyCode: null,
    currencySymbol: null,
    decimalSeparator: '.',
    digitGroupingSeparator: ',',
    textDirection: 'ltr',
    measurementSystem: 'metric',
    temperatureUnit: 'celsius',
  };
}

function currentLocale() {
  const language = typeof wx !== 'undefined' ? wx.getAppBaseInfo?.().language : undefined;
  return parseLanguage(language);
}

export function getLocales() {
  return [currentLocale()];
}
export function useLocales() {
  return getLocales();
}
function uses24() {
  try {
    return !new Intl.DateTimeFormat(undefined, { hour: 'numeric' })
      .formatToParts(0)
      .some((part: any) => part.type === 'dayPeriod');
  } catch {
    return true;
  }
}
export function getCalendars() {
  let timeZone: any = null;
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? null;
  } catch {
    /* noop */
  }
  return [{ calendar: 'gregory', uses24hourClock: uses24(), firstWeekday: 1, timeZone }];
}
export function useCalendars() {
  return getCalendars();
}
export const isRTL = false;
export const locale = currentLocale().languageTag;
export const locales = [locale];
export const timezone = getCalendars()[0].timeZone;

export default {
  getLocales,
  useLocales,
  getCalendars,
  useCalendars,
  isRTL,
  get locale() {
    return currentLocale().languageTag;
  },
  get locales() {
    return [currentLocale().languageTag];
  },
  get timezone() {
    return getCalendars()[0].timeZone;
  },
};
