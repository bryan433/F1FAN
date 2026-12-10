// Stubs for the secondary requests screens make after their main data: driver photos,
// headlines and circuit outlines. Suites that count calendar/standings HTTP requests use them
// so those counts keep measuring the main traffic only. Each service has its own suite.
//
// Usage (inside a jest.mock factory, which may only reach modules through require):
//   jest.mock('../../src/core/services/NewsService', () => require('../fixtures/secondaryServices').newsServiceMock());

const pending = () => new Promise(() => {});

/** Headlines never arrive: the news block stays in its loading state. */
function newsServiceMock() {
  return {
    __esModule: true,
    getLatestNews: jest.fn(pending),
    NEWS_SOURCE_LABEL: 'Motorsport.com',
    default: { getLatestNews: jest.fn(pending), NEWS_SOURCE_LABEL: 'Motorsport.com' },
  };
}

/** No photos: rows show initials. */
function headshotServiceMock() {
  const empty = () => Promise.resolve({ byCode: {}, byNumber: {}, byLastName: {} });
  return {
    __esModule: true,
    getDriverHeadshots: jest.fn(empty),
    findHeadshot: jest.fn(() => null),
    findDriverMedia: jest.fn(() => null),
    getFallbackDriverMedia: jest.fn(() => Promise.resolve(null)),
    default: {
      getDriverHeadshots: jest.fn(empty),
      findHeadshot: jest.fn(() => null),
      findDriverMedia: jest.fn(() => null),
      getFallbackDriverMedia: jest.fn(() => Promise.resolve(null)),
    },
  };
}

/** The outline never arrives: DetalleGP keeps "Mapa y telemetría no disponibles…". */
function trackOutlineServiceMock() {
  return {
    __esModule: true,
    getTrackOutlineForRace: jest.fn(pending),
    default: { getTrackOutlineForRace: jest.fn(pending) },
  };
}

module.exports = { newsServiceMock, headshotServiceMock, trackOutlineServiceMock };
