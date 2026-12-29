import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSoundPlayer, soundUrl } from '../../src/services/sound';
import type { SoundCue } from '../../src/types';

const durations: Record<SoundCue, number> = {
  button: .165, rotate: .245, success: .445, error: .285, fill: .295, hint: .485, complete: 1.135,
  'hidden-timeout': 1.02, 'hidden-celebrate': 1.275,
  'gallery-unlock': 1.75, 'first-gallery-clear': 8.91, 'mural-part': 4.91, 'mural-renew': 3.92, 'guide-stardust': 2,
};
const buffer = (cue: SoundCue) => ({ duration: durations[cue] }) as AudioBuffer;
async function settle() { for (let i = 0; i < 8; i++) await Promise.resolve(); }

function harness(loader?: (context: AudioContext, cue: SoundCue) => Promise<AudioBuffer>) {
  let time = 0, hidden = false;
  const sources: { buffer: AudioBuffer | null; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; onended: (() => void) | null }[] = [];
  const gains: { value: number; cancelScheduledValues: ReturnType<typeof vi.fn>; setValueAtTime: ReturnType<typeof vi.fn>; linearRampToValueAtTime: ReturnType<typeof vi.fn> }[] = [];
  const context = {
    state: 'suspended', currentTime: 0, destination: {},
    resume: vi.fn(async () => { context.state = 'running'; }), close: vi.fn(async () => { context.state = 'closed'; }),
    createBufferSource: vi.fn(() => {
      const source = { buffer: null, connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn(), onended: null };
      sources.push(source); return source;
    }),
    createGain: vi.fn(() => {
      const gain = { value: 1, cancelScheduledValues: vi.fn(), setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() };
      gains.push(gain); return { gain, connect: vi.fn(), disconnect: vi.fn() };
    }),
  };
  const createContext = vi.fn(() => context as unknown as AudioContext);
  const loadBuffer = vi.fn(loader ?? (async (_context: AudioContext, cue: SoundCue) => buffer(cue)));
  const player = createSoundPlayer({ createContext, loadBuffer, now: () => time, isHidden: () => hidden });
  return { player, context, createContext, loadBuffer, sources, gains,
    advance: (milliseconds: number) => { time += milliseconds; context.currentTime = time / 1000; },
    hide: () => { hidden = true; } };
}

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('共用温润木石音效播放器', () => {
  it('构造与未解锁播放均不创建音频；显式手势才初始化', async () => {
    const h = harness(); h.player.play('button'); await settle();
    expect(h.createContext).not.toHaveBeenCalled();
    await h.player.unlock();
    expect(h.createContext).toHaveBeenCalledTimes(1);
    expect(h.context.resume).toHaveBeenCalledTimes(1);
    expect(h.loadBuffer).not.toHaveBeenCalled();
    h.player.play('button'); await settle();
    expect(h.sources).toHaveLength(1);
    expect(h.sources[0].buffer?.duration).toBe(.165);
    expect(h.gains[0].linearRampToValueAtTime).toHaveBeenCalledWith(.4, .003);
  });
  it('重复短音有限频，替换音在旧音淡出后才开始，资源只解码一次', async () => {
    const h = harness(); await h.player.unlock();
    h.player.play('button'); await settle();
    h.advance(30); h.player.play('button'); await settle();
    expect(h.sources).toHaveLength(1);
    h.advance(51); h.player.play('button'); await settle();
    expect(h.sources).toHaveLength(2); expect(h.loadBuffer).toHaveBeenCalledTimes(1);
    const stopAt = h.sources[0].stop.mock.calls[0][0];
    const startAt = h.sources[1].start.mock.calls[0][0];
    expect(stopAt).toBeCloseTo(.093); expect(startAt).toBe(stopAt);
  });
  it('完成音替换成功音，按钮不截断完成音，停止仍能立即取消', async () => {
    const h = harness(); await h.player.unlock();
    h.player.play('success'); await settle();
    h.player.play('complete'); await settle();
    h.player.play('button'); await settle();
    expect(h.sources.map(source => source.buffer?.duration)).toEqual([.445, 1.135]);
    h.player.stop();
    expect(h.sources[1].stop).toHaveBeenCalled();
  });
  it('壁画音效保持尾音，新一段演出可接替，普通按钮不会打断', async () => {
    const h = harness(); await h.player.unlock();
    h.player.play('mural-part'); await settle();
    h.advance(3_500); h.player.play('button'); await settle();
    expect(h.sources).toHaveLength(1);
    expect(h.sources[0].stop).not.toHaveBeenCalled();
    h.player.play('mural-renew'); await settle();
    expect(h.sources.map(source => source.buffer?.duration)).toEqual([4.91, 3.92]);
    expect(h.sources[1].start.mock.calls[0][0]).toBe(h.sources[0].stop.mock.calls[0][0]);
  });
  it('场馆音效随讲解压低并恢复音量，压低期间仍响应音量设置', async () => {
    const h = harness(); await h.player.unlock();
    h.player.setGalleryCuesDucked(true);
    h.player.play('mural-renew'); await settle();
    const ramp = h.gains[0].linearRampToValueAtTime;
    expect(ramp.mock.lastCall?.[0]).toBeCloseTo(.4 * .22);
    h.player.setPreferences({ enabled: true, volume: .7 });
    expect(ramp.mock.lastCall?.[0]).toBeCloseTo(.7 * .22);
    h.player.setGalleryCuesDucked(false);
    expect(ramp.mock.lastCall?.[0]).toBeCloseTo(.7);
    h.player.setGalleryCuesDucked(true);
    expect(ramp.mock.lastCall?.[0]).toBeCloseTo(.7 * .22);
    expect(h.sources[0].start).toHaveBeenCalledTimes(1);
    expect(h.sources[0].stop).not.toHaveBeenCalled();
  });
  it('原开场音效保持原音量，预载到达音效不播放，点播时才随讲解压低', async () => {
    const h = harness(); await h.player.unlock();
    h.player.setGalleryCuesDucked(true);
    h.player.play('gallery-unlock'); await settle();
    expect(h.gains[0].linearRampToValueAtTime.mock.lastCall?.[0]).toBeCloseTo(.4);
    await h.player.prepare('first-gallery-clear');
    expect(h.sources.map(source => source.buffer?.duration)).toEqual([1.75]);
    h.advance(8_000); h.sources[0].onended?.();
    h.player.play('first-gallery-clear'); await settle();
    expect(h.sources.map(source => source.buffer?.duration)).toEqual([1.75, 8.91]);
    expect(h.gains[1].linearRampToValueAtTime.mock.lastCall?.[0]).toBeCloseTo(.4 * .22);
  });
  it('离开场馆会取消在加载的音效，解码较晚也不会补播', async () => {
    let resolve!: (value: AudioBuffer) => void;
    const h = harness(() => new Promise<AudioBuffer>(done => { resolve = done; }));
    await h.player.unlock(); h.player.play('first-gallery-clear'); await settle();
    h.player.stopCue('first-gallery-clear');
    resolve(buffer('first-gallery-clear')); await settle();
    expect(h.sources).toHaveLength(0);
  });
  it('停止后立刻播放仍等待旧音淡出，不跨停止动作叠音', async () => {
    const h = harness(); await h.player.unlock();
    h.player.play('button'); await settle();
    h.advance(90); h.player.stop(); h.player.play('fill'); await settle();
    expect(h.sources).toHaveLength(2);
    expect(h.sources[1].start.mock.calls[0][0]).toBe(h.sources[0].stop.mock.calls[0][0]);
  });
  it('异步加载中的高优先完成音不会被普通按钮取代', async () => {
    let resolve!: (value: AudioBuffer) => void;
    const h = harness(async () => new Promise<AudioBuffer>(done => { resolve = done; }));
    await h.player.unlock(); h.player.play('complete'); await settle(); h.player.play('button');
    resolve(buffer('complete')); await settle();
    expect(h.loadBuffer).toHaveBeenCalledTimes(1);
    expect(h.sources[0].buffer?.duration).toBe(1.135);
  });
  it.each(['stop', 'mute', 'hidden', 'expired'] as const)('加载后遇到%s不补发过期音效', async action => {
    let resolve!: (value: AudioBuffer) => void;
    const h = harness(async () => new Promise<AudioBuffer>(done => { resolve = done; }));
    await h.player.unlock(); h.player.play('fill'); await settle();
    if (action === 'stop') h.player.stop();
    if (action === 'mute') h.player.setPreferences({ enabled: false, volume: .4 });
    if (action === 'hidden') h.hide();
    if (action === 'expired') h.advance(651);
    resolve(buffer('fill')); await settle();
    expect(h.sources).toHaveLength(0);
  });
  it('较晚的动作取消先前缓慢解码，不能倒序发声', async () => {
    const resolvers = new Map<SoundCue, (value: AudioBuffer) => void>();
    const h = harness(async (_context, cue) => new Promise<AudioBuffer>(done => { resolvers.set(cue, done); }));
    await h.player.unlock(); h.player.play('button'); await settle();
    h.player.play('rotate'); await settle();
    resolvers.get('rotate')!(buffer('rotate')); await settle();
    resolvers.get('button')!(buffer('button')); await settle();
    expect(h.sources.map(source => source.buffer?.duration)).toEqual([.245]);
  });
  it('加载失败不抛错或永久缓存失败，下一次操作可重试', async () => {
    let calls = 0;
    const h = harness(async (_context, cue) => { if (++calls === 1) throw new Error('offline'); return buffer(cue); });
    await h.player.unlock(); h.player.play('error'); await settle();
    expect(h.sources).toHaveLength(0);
    h.advance(200); h.player.play('error'); await settle();
    expect(h.sources).toHaveLength(1);
  });
  it('关闭音效或音量为0时不创建上下文；卸载释放上下文', async () => {
    const h = harness(); h.player.setPreferences({ enabled: false, volume: .4 });
    await h.player.unlock(); expect(h.createContext).not.toHaveBeenCalled();
    h.player.setPreferences({ enabled: true, volume: 0 }); await h.player.unlock(); expect(h.createContext).not.toHaveBeenCalled();
    h.player.setPreferences({ enabled: true, volume: .2 }); await h.player.unlock(); h.player.play('fill'); await settle();
    h.player.setPreferences({ enabled: true, volume: .7 }); expect(h.gains[0].linearRampToValueAtTime).toHaveBeenLastCalledWith(.7, .012);
    h.player.dispose(); await settle();
    expect(h.context.close).toHaveBeenCalledTimes(1); h.player.play('complete'); await settle(); expect(h.sources).toHaveLength(1);
  });
  it('没有WebAudio或手势受限时仍可继续游戏', async () => {
    const absent = createSoundPlayer({ createContext: () => null, isHidden: () => false });
    await expect(absent.unlock()).resolves.toBeUndefined(); expect(() => absent.play('button')).not.toThrow();
    const h = harness(); h.context.resume.mockRejectedValueOnce(new Error('blocked'));
    await expect(h.player.unlock()).resolves.toBeUndefined(); h.player.play('button'); await settle(); expect(h.sources).toHaveLength(0);
  });
  it('显形音效预解码后同步启动，未就绪时不会补播', async () => {
    let finishLoading!: (value: AudioBuffer) => void;
    const h = harness(() => new Promise(resolve => { finishLoading = resolve; }));
    await h.player.unlock();
    const loading = h.player.prepare('guide-stardust');
    expect(h.player.playPrepared('guide-stardust')).toBe(false);
    await settle();
    finishLoading(buffer('guide-stardust'));
    await loading;
    expect(h.sources).toHaveLength(0);
    expect(h.player.playPrepared('guide-stardust')).toBe(true);
    expect(h.sources[0].start).toHaveBeenCalledTimes(1);
    h.player.stopCue('guide-stardust');
    expect(h.sources[0].stop).toHaveBeenCalledTimes(1);
  });
  it('较早的恢复请求未完成时，下一次主动手势仍能恢复并播放当前反馈', async () => {
    const h = harness();
    h.context.resume.mockImplementationOnce(() => new Promise<void>(() => {}));
    void h.player.unlock(); h.player.play('button'); await settle();
    expect(h.sources).toHaveLength(0);
    // A mobile browser may leave the first request pending outside an accepted gesture.
    void h.player.unlock(); await settle();
    expect(h.context.resume).toHaveBeenCalledTimes(2);
    expect(h.sources.map(source => source.buffer?.duration)).toEqual([.165]);
  });
  it('旧恢复请求较晚失败，不会撤销后续手势已经恢复的音效', async () => {
    const h = harness(); let rejectFirst!: (reason: Error) => void;
    h.context.resume.mockImplementationOnce(() => new Promise<void>((_resolve, reject) => { rejectFirst = reject; }));
    void h.player.unlock(); void h.player.unlock(); await settle();
    rejectFirst(new Error('previous gesture was blocked')); await settle();
    h.player.play('fill'); await settle();
    expect(h.context.resume).toHaveBeenCalledTimes(2);
    expect(h.sources.map(source => source.buffer?.duration)).toEqual([.295]);
  });
  it('中断期间停止会取消旧反馈，新的主动手势恢复后只播放新动作', async () => {
    const h = harness(); await h.player.unlock();
    h.context.state = 'interrupted';
    h.context.resume.mockImplementationOnce(() => new Promise<void>(() => {}));
    void h.player.unlock(); h.player.play('success'); await settle();
    h.player.stop();
    void h.player.unlock(); h.player.play('button'); await settle();
    expect(h.sources.map(source => source.buffer?.duration)).toEqual([.165]);
  });
  it('上下文已关闭时不抛错，也不请求无用的音频', async () => {
    const h = harness(); await h.player.unlock(); h.context.state = 'closed';
    expect(() => h.player.play('complete')).not.toThrow(); await settle();
    expect(h.loadBuffer).not.toHaveBeenCalled(); expect(h.sources).toHaveLength(0);
  });
  it('部署在子路径时以页面基址定位音频', () => {
    vi.stubEnv('BASE_URL', './');
    vi.stubGlobal('document', { baseURI: 'https://example.test/games/dunhuang/index.html?review=audio' });
    expect(soundUrl('complete')).toBe('https://example.test/games/dunhuang/assets/shared/audio/warm-v001/warm-complete.wav');
    expect(soundUrl('hidden-timeout')).toBe('https://example.test/games/dunhuang/assets/shared/audio/hidden-object/v002/timeout.wav');
    expect(soundUrl('hidden-celebrate')).toBe('https://example.test/games/dunhuang/assets/shared/audio/hidden-object/v001/celebrate.wav');
    expect(soundUrl('gallery-unlock')).toBe('https://example.test/games/dunhuang/assets/world/first-gallery/v001/portal-unlock.wav');
    expect(soundUrl('first-gallery-clear')).toBe('https://example.test/games/dunhuang/assets/world/gallery-sfx/v001/gallery-unlock.mp3');
    expect(soundUrl('mural-part')).toBe('https://example.test/games/dunhuang/assets/world/gallery-sfx/v001/mural-part.mp3');
    expect(soundUrl('mural-renew')).toBe('https://example.test/games/dunhuang/assets/world/gallery-sfx/v001/mural-renew.mp3');
  });
});
