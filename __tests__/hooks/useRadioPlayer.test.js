import { act, renderHook } from '@testing-library/react-native';
import { Audio } from 'expo-av';
import useRadioPlayer, { PROGRESS_INTERVAL_MS, REDUCED_PROGRESS_INTERVAL_MS } from '../../src/core/hooks/useRadioPlayer';

jest.mock('expo-av', () => ({
  __esModule: true,
  Audio: {
    setAudioModeAsync: jest.fn(() => Promise.resolve()),
    Sound: { createAsync: jest.fn() },
  },
}));

const URL_A = 'https://livetiming.formula1.com/static/2026/prueba/TeamRadio/A.mp3';
const URL_B = 'https://livetiming.formula1.com/static/2026/prueba/TeamRadio/B.mp3';

const fakeSound = () => ({
  playAsync: jest.fn(() => Promise.resolve({ isLoaded: true })),
  pauseAsync: jest.fn(() => Promise.resolve({ isLoaded: true })),
  unloadAsync: jest.fn(() => Promise.resolve({ isLoaded: false })),
  setOnPlaybackStatusUpdate: jest.fn(),
});
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });

beforeEach(() => {
  Audio.Sound.createAsync.mockReset();
  Audio.Sound.createAsync.mockImplementation(async () => ({ sound: fakeSound(), status: { isLoaded: true } }));
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('ensureAudioMode', () => {
  test('sets the audio mode once per app run so clips play with the silent switch on', async () => {
    let ensureAudioMode;
    let isolatedAudio;
    jest.isolateModules(() => {
      ({ ensureAudioMode } = require('../../src/core/hooks/useRadioPlayer'));
      ({ Audio: isolatedAudio } = require('expo-av'));
    });

    await Promise.all([ensureAudioMode(), ensureAudioMode()]);
    await ensureAudioMode();

    expect(isolatedAudio.setAudioModeAsync).toHaveBeenCalledTimes(1);
    expect(isolatedAudio.setAudioModeAsync).toHaveBeenCalledWith({ playsInSilentModeIOS: true });
  });

  test('a failure to set the audio mode is logged and does not reject', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    let ensureAudioMode;
    jest.isolateModules(() => {
      ({ ensureAudioMode } = require('../../src/core/hooks/useRadioPlayer'));
      require('expo-av').Audio.setAudioModeAsync.mockRejectedValueOnce(new Error('Audio session unavailable'));
    });

    await expect(ensureAudioMode()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith('[useRadioPlayer] Could not set the audio mode', expect.any(Error));
  });
});

describe('useRadioPlayer', () => {
  test('updates progress less often when the user prefers reduced motion', async () => {
    const { result, rerender } = renderHook(props => useRadioPlayer(props), { initialProps: { reduceMotion: false } });
    await act(async () => { await result.current.reproducir(URL_A); });
    expect(Audio.Sound.createAsync).toHaveBeenLastCalledWith(
      { uri: URL_A }, { shouldPlay: false, progressUpdateIntervalMillis: PROGRESS_INTERVAL_MS }, expect.any(Function),
    );

    rerender({ reduceMotion: true });
    await act(async () => { await result.current.reproducir(URL_B); });
    expect(Audio.Sound.createAsync).toHaveBeenLastCalledWith(
      { uri: URL_B }, { shouldPlay: false, progressUpdateIntervalMillis: REDUCED_PROGRESS_INTERVAL_MS }, expect.any(Function),
    );
  });

  test('a clip that finishes loading after another one was started is unloaded and never played', async () => {
    const first = deferred();
    const firstSound = fakeSound();
    Audio.Sound.createAsync.mockImplementationOnce(() => first.promise);
    const { result } = renderHook(() => useRadioPlayer());

    act(() => { result.current.reproducir(URL_A); });
    await flush();
    expect(result.current.estadoDe(URL_A).estado).toBe('cargando');

    await act(async () => { await result.current.reproducir(URL_B); });
    expect(result.current.estadoDe(URL_B).estado).toBe('reproduciendo');
    expect(result.current.estadoDe(URL_A).estado).toBe('inactivo');

    await act(async () => { first.resolve({ sound: firstSound, status: { isLoaded: true } }); });
    await flush();
    expect(firstSound.unloadAsync).toHaveBeenCalledTimes(1);
    expect(firstSound.playAsync).not.toHaveBeenCalled();
    expect(result.current.estadoDe(URL_B).estado).toBe('reproduciendo');
  });

  test('leaving while a clip loads unloads it as soon as it arrives', async () => {
    const errors = jest.spyOn(console, 'error').mockImplementation(() => {});
    const pending = deferred();
    const sound = fakeSound();
    Audio.Sound.createAsync.mockImplementationOnce(() => pending.promise);
    const { result, unmount } = renderHook(() => useRadioPlayer());

    act(() => { result.current.reproducir(URL_A); });
    await flush();
    unmount();
    await act(async () => { pending.resolve({ sound, status: { isLoaded: true } }); });
    await flush();

    expect(sound.unloadAsync).toHaveBeenCalledTimes(1);
    expect(sound.playAsync).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
  });

  test('listens to navigation blur and stops listening on unmount', async () => {
    const unsubscribe = jest.fn();
    let onBlur;
    const navigation = { addListener: jest.fn((event, callback) => { onBlur = callback; return unsubscribe; }) };
    const sound = fakeSound();
    Audio.Sound.createAsync.mockResolvedValueOnce({ sound, status: { isLoaded: true } });
    const { result, unmount } = renderHook(() => useRadioPlayer({ navigation }));
    expect(navigation.addListener).toHaveBeenCalledWith('blur', expect.any(Function));

    await act(async () => { await result.current.reproducir(URL_A); });
    act(() => { onBlur(); });
    await flush();
    expect(sound.unloadAsync).toHaveBeenCalledTimes(1);
    expect(result.current.estadoDe(URL_A).estado).toBe('inactivo');

    unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});
