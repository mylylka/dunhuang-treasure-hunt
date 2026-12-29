import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { worldAssetUrl } from '../content/world/assets';
import { GALLERY_LABELS, type GalleryInteraction } from '../content/world/first-gallery-v001';
import { galleryNarratedLine, type FirstGalleryNarrationId } from '../content/world/first-gallery-narration';
import { MOGAO_EXHIBIT_SCROLL } from '../content/world/mogao-exhibit-v001';
import { WORLD_REWARDS } from '../content/world/mogao-rewards-v001';
import { completeGalleryCaisson, getGalleryEaselArtwork, isCaissonOnlyMode, isFirstGalleryCeremonyReady, loadFirstGallery, markGalleryColoringFeedbackSeen, selectGalleryArtwork, subscribeFirstGallery, type FirstGalleryArtwork, type FirstGalleryMuralPart } from '../services/first-gallery';
import { FIRST_GALLERY_EASEL_LEVEL } from '../services/first-gallery-entry';
import { getAssetUrl } from '../content';
import { renderColoringArtwork } from '../games/coloring/render';
import { ColoringResult } from './ColoringResult';
import { FirstGalleryCaisson } from './FirstGalleryCaisson';
import type { ContentCatalog } from '../types';
import type { WorldCheckpoint, WorldRuntime, WorldSnapshot } from '../world/types';
import '../styles/first-gallery.css';

const FIRST_GALLERY_CLEAR_MESSAGE = '第一馆通关！游戏世界已开启。';

export interface GalleryRequest { id: GalleryInteraction; object?: FirstGalleryMuralPart; serial: number }
interface Props {
  runtime: WorldRuntime | null; snapshot: WorldSnapshot; catalog: ContentCatalog; ready: boolean; blocked: boolean; reducedMotion: boolean;
  request: GalleryRequest | null;
  onInteract(id: GalleryInteraction): void;
  onColor(checkpoint: WorldCheckpoint, artworkId?: string): boolean;
  onOccupied(value: boolean): void;
  onTutorialInteraction?(): void;
  onTutorialCaisson?(): void;
  portalPending?: boolean;
  onPortalPresented?(): void;
  onPortalRead(): void;
  onPortalEnter(): void;
}
function GalleryDialog({ title, children, blocked, onClose, variant, dismissOnTap = false, testId,
  descriptionId, actionLabel, secondaryAction, reducedMotion }: {
  title: string; children: ReactNode; blocked: boolean; onClose(): void; variant?: 'portal' | 'scroll-reward';
  dismissOnTap?: boolean; testId?: string; descriptionId?: string; actionLabel?: string;
  secondaryAction?: { label: string; onSelect(): void }; reducedMotion?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (blocked) ref.current?.close(); else if (!ref.current?.open) ref.current?.showModal(); }, [blocked]);
  function dismiss() {
    ref.current?.close();
    onClose();
  }
  return <dialog ref={ref} className={`first-gallery-dialog${variant ? ` gallery-${variant}-dialog` : ''}${dismissOnTap ? ' gallery-tap-dismiss' : ''}`}
    aria-label={title} aria-describedby={descriptionId} data-testid={testId} data-reduced-motion={reducedMotion || undefined}
    onCancel={event => { event.preventDefault(); if (actionLabel) dismiss(); else onClose(); }}
    onClick={dismissOnTap ? onClose : undefined} onKeyDown={dismissOnTap ? event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onClose(); }
    } : undefined}>
    <header><h2 className={dismissOnTap ? 'gallery-text-cue' : undefined}>{title}</h2>{!variant && <button aria-label="关闭，继续探索" onClick={onClose}>×</button>}</header>
    {children}
    {actionLabel && <div className="gallery-scroll-reward-actions">
      <button type="button" className="gallery-primary" onClick={dismiss}>{actionLabel}</button>
      {secondaryAction && <button type="button" onClick={() => {
        dismiss();
        secondaryAction.onSelect();
      }}>{secondaryAction.label}</button>}
    </div>}
  </dialog>;
}

export function GalleryUnlockNotice({ title, children, blocked, onClose, testId, dismissOnTap = false }: {
  title: string; children?: ReactNode; blocked: boolean; onClose(): void; testId?: string; dismissOnTap?: boolean;
}) {
  return <GalleryDialog title={title} blocked={blocked} variant="portal" dismissOnTap={dismissOnTap} onClose={onClose} testId={testId}>
    {children}
    {!dismissOnTap && <div className="gallery-actions">
      <button type="button" className="gallery-primary" onClick={onClose}>继续探索</button>
    </div>}
  </GalleryDialog>;
}

function FirstGalleryScrollReward({ blocked, reducedMotion, onClose, onOpen }: {
  blocked: boolean; reducedMotion: boolean; onClose(): void; onOpen(): void;
}) {
  const descriptionId = useId();
  return <GalleryDialog title={`获得《${WORLD_REWARDS['first-gallery'].title}》`} descriptionId={descriptionId}
    variant="scroll-reward" blocked={blocked} reducedMotion={reducedMotion} onClose={onClose}
    actionLabel="收下画卷" secondaryAction={{ label: '打开画卷', onSelect: onOpen }} testId="gallery-portal-notice">
    <div className="gallery-scroll-reward-art" aria-hidden="true">
      <img src={worldAssetUrl(MOGAO_EXHIBIT_SCROLL)} alt="" width={256} height={253} draggable={false} />
    </div>
    <p id={descriptionId}>{FIRST_GALLERY_CLEAR_MESSAGE}</p>
  </GalleryDialog>;
}

function ArtworkThumb({ record, catalog, onChoose }: { record: FirstGalleryArtwork; catalog: ContentCatalog; onChoose(): void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState(false);
  const level = catalog.levels.find(item => item.id === record.levelId && item.gameType === 'coloring');
  const compatible = level?.gameType === 'coloring' && level.artworkVersion === record.artworkVersion;
  useEffect(() => {
    if (!compatible || level?.gameType !== 'coloring') return;
    const abort = new AbortController();
    renderColoringArtwork({ lineImageUrl: getAssetUrl(catalog, level.lineAssetId), regionMapImageUrl: getAssetUrl(catalog, level.regionMapAssetId), colors: record.colors, materials: record.materials, signal: abort.signal }).then(canvas => {
      if (!abort.signal.aborted && ref.current) { const ctx = ref.current.getContext('2d')!; ctx.drawImage(canvas, 0, 0, ref.current.width, ref.current.height); }
    }).catch(() => { if (!abort.signal.aborted) setError(true); });
    return () => abort.abort();
  }, [record, compatible, level, catalog]);
  return <button className="gallery-artwork" onClick={onChoose} disabled={!compatible || error}>
    <canvas ref={ref} width={120} height={170} aria-label={level?.title ?? '收藏画作'} /><strong>{level?.title ?? record.levelId}</strong>
    <small>{!compatible ? '线稿版本已更新，原作已保留' : error ? '预览暂未加载' : new Date(record.submittedAt).toLocaleDateString('zh-CN')}</small>
  </button>;
}

export function FirstGalleryOverlay(props: Props) {
  const { runtime, snapshot, catalog, ready, blocked, reducedMotion } = props;
  const compact = isCaissonOnlyMode();
  const [loaded, setLoaded] = useState(loadFirstGallery);
  const data = loaded.data, unlocked = isFirstGalleryCeremonyReady(data, compact);
  const canManageArtworks = data.coloringCompleted;
  const [panel, setPanel] = useState<'easel' | 'library' | 'artwork' | 'caisson' | 'scroll' | null>(null);
  const [caissonOrigin, setCaissonOrigin] = useState<readonly { x: number; y: number }[] | null>(null);
  const [selected, setSelected] = useState<FirstGalleryArtwork | null>(null);
  const [notice, setNotice] = useState('');
  const [libraryLimit, setLibraryLimit] = useState(6);
  const [displayResult, setDisplayResult] = useState<{ id: string | null; ready: boolean } | null>(null);
  const [feedbackSaveFailed, setFeedbackSaveFailed] = useState(false);
  const lastRequest = useRef(-1), feedbackInFlight = useRef<WorldRuntime | null>(null), portalPresented = useRef(false);
  const portalNavigation = useRef(0);
  const nearby = snapshot.gallery?.nearby;
  const easelReady = nearby === 'easel' && snapshot.gallery?.easelReady;
  const displayedArtwork = getGalleryEaselArtwork(data);
  const artworkId = displayedArtwork?.artworkId ?? null;
  const displayReady = displayResult?.id === artworkId && displayResult.ready;
  const displayFailed = displayResult?.id === artworkId && !displayResult.ready;
  const mural = snapshot.gallery?.mural;
  const muralActive = mural?.active === true;
  const muralInvited = mural?.phase === 'invite';
  const muralSummary = mural?.phase === 'summary';
  const muralWide = muralSummary || mural?.phase === 'education';
  const muralVisible = muralInvited || muralActive;
  const muralRestored = data.muralParts.length === 3;
  const muralPreparation = nearby === 'mural' ? snapshot.gallery?.muralPreparation : undefined;
  const portal = snapshot.gallery?.portal;
  const portalWalking = portal === 'walking';
  const portalPlaying = portalWalking || portal === 'turning' || portal === 'revealing' || portal === 'question';
  const portalArrived = portal === 'arrived';
  const portalNotice = portalArrived || portal === 'skipped';
  const occupied = panel !== null || portalNotice;
  const caissonAssist = snapshot.gallery?.caissonAssist;
  const caissonView = panel === 'caisson' || caissonAssist;
  const caissonReady = nearby === 'caisson' && snapshot.gallery?.caissonOffer;
  const cue = snapshot.gallery?.line;
  useEffect(() => subscribeFirstGallery(() => {
    const next = loadFirstGallery();
    setLoaded(next);
    if (!next.data.coloringCompleted) {
      setPanel(current => current === 'library' || current === 'artwork' ? 'easel' : current);
      setSelected(null);
    }
  }), []);
  useEffect(() => () => cancelAnimationFrame(portalNavigation.current), []);
  useEffect(() => { props.onOccupied(occupied || muralActive || portalPlaying); }, [occupied, muralActive, portalPlaying, props.onOccupied]);
  useEffect(() => { runtime?.setGalleryInteractionBlocked?.(occupied); }, [occupied, runtime]);
  useEffect(() => () => {
    if (feedbackInFlight.current === runtime) feedbackInFlight.current = null;
    runtime?.setGalleryInteractionBlocked?.(false);
  }, [runtime]);
  useEffect(() => {
    if (!runtime || !ready) return;
    setDisplayResult(null);
    const record = displayedArtwork;
    const level = catalog.levels.find(item => item.id === (record?.levelId ?? FIRST_GALLERY_EASEL_LEVEL));
    if (level?.gameType !== 'coloring' || (record && record.artworkVersion !== level.artworkVersion)) {
      setDisplayResult({ id: record?.artworkId ?? null, ready: false });
      setNotice('这幅收藏的线稿版本已更新，原画仍保留在作品库。');
      return;
    }
    const abort = new AbortController();
    renderColoringArtwork({ lineImageUrl: getAssetUrl(catalog, level.lineAssetId), regionMapImageUrl: getAssetUrl(catalog, level.regionMapAssetId), colors: record?.colors ?? {}, materials: record?.materials ?? {}, signal: abort.signal }).then(canvas => {
      if (abort.signal.aborted) return;
      runtime.setGalleryArtwork?.(canvas);
      setDisplayResult({ id: record?.artworkId ?? null, ready: true });
    }).catch(() => {
      if (abort.signal.aborted) return;
      setDisplayResult({ id: record?.artworkId ?? null, ready: false });
      setNotice('画架图像暂未加载。作品已保存，重新进入第一馆可重试。');
    });
    return () => abort.abort();
    // Artwork IDs identify immutable submissions. Other task saves can reload
    // the same record without requiring a new texture.
  }, [ready, runtime, artworkId, catalog]);
  useEffect(() => {
    if (!runtime?.showGalleryCue || !displayReady || blocked || occupied || muralVisible || portalPlaying || nearby !== 'easel' || snapshot.moving ||
      !data.coloringCompleted || data.firstSuccessSeen || feedbackSaveFailed || feedbackInFlight.current === runtime) return;
    feedbackInFlight.current = runtime;
    runtime.showGalleryCue([
      galleryNarratedLine('easel-hung', 'easel'), galleryNarratedLine('easel-color-note', 'easel'),
    ], true, finished => {
      if (feedbackInFlight.current !== runtime) return;
      feedbackInFlight.current = null;
      if (!finished) return;
      const result = markGalleryColoringFeedbackSeen();
      if (!result.ok) { setFeedbackSaveFailed(true); setNotice(result.message); }
    });
  }, [displayReady, blocked, occupied, muralVisible, portalPlaying, nearby, snapshot.moving, data.coloringCompleted, data.firstSuccessSeen, feedbackSaveFailed, runtime]);
  useEffect(() => {
    if (!props.portalPending || !ready || blocked || occupied || muralVisible || caissonView || !snapshot.gallery?.portalReady) return;
    const awaitingArtwork = nearby === 'easel' && !data.firstSuccessSeen && !displayFailed && !feedbackSaveFailed;
    if (!awaitingArtwork) runtime?.startGalleryPortal?.();
  }, [props.portalPending, ready, blocked, occupied, muralVisible, caissonView, snapshot.gallery?.portalReady, nearby, data.firstSuccessSeen, displayFailed, feedbackSaveFailed, runtime]);
  useEffect(() => {
    if (!ready || blocked || (portal !== 'arrived' && portal !== 'skipped') || portalPresented.current) return;
    portalPresented.current = true;
    props.onPortalPresented?.();
  }, [ready, blocked, portal, props.onPortalPresented]);
  function close() {
    setPanel(null);
    setCaissonOrigin(null);
    setNotice('');
    if (caissonView || caissonReady) runtime?.observeGalleryCaisson?.(false);
  }
  function beginColoring(artworkId?: string) {
    if (props.onColor(runtime?.snapshot().checkpoint ?? snapshot.checkpoint, artworkId)) close();
  }
  function magnifyCaisson() {
    const quad = runtime?.galleryCaissonQuad?.();
    if (!quad) return;
    setCaissonOrigin(quad);
    setPanel('caisson');
  }
  function playCaissonNarration(id: FirstGalleryNarrationId, onFinish: () => void) {
    if (runtime?.playGalleryCaissonNarration) runtime.playGalleryCaissonNarration(id, onFinish);
    else onFinish();
  }
  function skipCue() { return runtime?.skipGalleryCue?.() ?? false; }
  useEffect(() => {
    const request = props.request;
    if (!request || request.serial === lastRequest.current || blocked) return;
    lastRequest.current = request.serial;
    if (muralVisible || portalPlaying || portalNotice || (request.id === 'easel' && !easelReady)) return;
    setNotice('');
    if (request.id === 'easel') setPanel('easel');
    else if (request.id === 'mural') { if (muralRestored) runtime?.requestGalleryMural?.(); }
    else if (request.id === 'caisson') {
      if (caissonReady) magnifyCaisson();
      else runtime?.observeGalleryCaisson?.(true);
    } else if (unlocked) {
      cancelAnimationFrame(portalNavigation.current);
      // Finish the canvas tap before mounting any buttons under the finger.
      portalNavigation.current = requestAnimationFrame(() => {
        portalNavigation.current = requestAnimationFrame(props.onPortalEnter);
      });
    }
    else setPanel('scroll');
  }, [props.request, blocked, muralVisible, muralRestored, portalPlaying, portalNotice, unlocked, caissonReady, easelReady, props.onPortalEnter, runtime]);
  useEffect(() => {
    if (blocked || !caissonView) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.repeat) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      close();
    };
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, [caissonView, blocked, runtime]);
  const muralText = mural?.text;
  const chooseArtwork = selected && catalog.levels.find(item => item.id === selected.levelId);
  const interactionHelp = props.onTutorialInteraction && <p className="gallery-tutorial-interaction" role="status" data-testid="gallery-tutorial-interaction">
    <span className="world-desktop-help">{snapshot.mouseLookActive ? '按一下鼠标右键或 Tab 唤出光标，再用左键点选。' : '用鼠标左键点选下方按钮。'}</span>
    <span className="world-touch-help">轻点下方按钮，开始探索。</span>
  </p>;
  return <div className="first-gallery-overlay" data-testid="first-gallery-overlay" data-caisson-view={caissonView || undefined}>
    {!muralVisible && !portalPlaying && !occupied && !blocked && cue && <aside className={`gallery-subtitle${cue.narration === 'easel-color-note' ? ' gallery-subtitle-wide' : ''}${cue.narration ? '' : ' gallery-text-cue'}`} role="status" onClick={skipCue}><p>{cue.text}</p></aside>}
    {!muralVisible && !occupied && !blocked && snapshot.gallery?.gate && <p className="gallery-gate gallery-text-cue" role="status">{snapshot.gallery.gate}</p>}
    {!muralVisible && !portalPlaying && !occupied && ready && !blocked && !snapshot.gallery?.cue && nearby && !muralPreparation && (nearby !== 'mural' || muralRestored) &&
      (nearby !== 'easel' || easelReady) &&
      (nearby !== 'caisson' || (!caissonAssist && !caissonReady)) &&
      <>
        {nearby === 'caisson' && props.onTutorialCaisson && <p className="gallery-tutorial-caisson" role="status" data-testid="gallery-tutorial-caisson">
          <span className="world-desktop-help">{snapshot.mouseLookActive ? '向上移动鼠标，找找藻井。也可按 Tab 唤出光标，再点「抬头看看」。' : '向上拖动视角，或点「抬头看看」，找找藻井。'}</span>
          <span className="world-touch-help">在屏幕右侧向上滑，或点「抬头看看」，找找天花板中央的藻井。</span>
        </p>}
        <button className="gallery-interact gallery-text-cue" data-testid="gallery-interact" onClick={() => {
          if (nearby === 'caisson') props.onTutorialCaisson?.();
          props.onInteract(nearby);
        }}>{nearby === 'caisson' ? '抬头看看' : nearby === 'easel' && displayedArtwork ? '欣赏或更换画作' : nearby === 'mural' ? '重看壁画' : nearby === 'scroll' && unlocked ? '进入游戏世界' : GALLERY_LABELS[nearby]}</button>
      </>}
    {!muralVisible && !portalPlaying && !occupied && ready && !blocked && snapshot.gallery?.easelInvitation &&
      <section className="gallery-mural-hud gallery-mural-invite" data-testid="gallery-easel-invite" aria-label="画架设色邀请">
        <p className="gallery-text-cue">要看看这个画架吗？</p>
        {interactionHelp}
        <div className="gallery-mural-actions">
          <button type="button" className="gallery-primary" onClick={() => { props.onTutorialInteraction?.(); runtime?.respondToGalleryEasel?.('look'); }}>看看画架</button>
          <button type="button" onClick={() => { props.onTutorialInteraction?.(); runtime?.respondToGalleryEasel?.('explore'); }}>自由探索</button>
        </div>
      </section>}
    {!blocked && !occupied && muralPreparation && <p className="gallery-gate gallery-text-cue" role="status">{muralPreparation === 'loading' ? '壁画正在准备…' : '壁画暂时未能载入，可以继续探索。'}</p>}
    {portal === 'question' && !blocked && <aside className="gallery-mural-hud gallery-portal-question" data-testid="gallery-portal-question"><p className="gallery-skippable gallery-text-cue" role="status" onClick={skipCue}>发生了什么？</p></aside>}
    {portalWalking && !blocked && <aside className="gallery-mural-hud" data-testid="gallery-portal-guide">
      <button onClick={() => runtime?.skipGalleryPortal?.()}>跳过带路</button>
    </aside>}
    {portalArrived && <FirstGalleryScrollReward blocked={blocked} reducedMotion={reducedMotion}
      onClose={() => runtime?.dismissGalleryPortal?.()} onOpen={props.onPortalRead} />}
    {portal === 'skipped' && <GalleryUnlockNotice title={FIRST_GALLERY_CLEAR_MESSAGE} blocked={blocked} dismissOnTap testId="gallery-portal-notice" onClose={() => runtime?.dismissGalleryPortal?.()}>
      <p className="gallery-text-cue">院子西侧的画卷已亮起，走到桌前点击画卷即可进入游戏世界。</p>
    </GalleryUnlockNotice>}
    {muralInvited && !blocked && !occupied && <section className="gallery-mural-hud gallery-mural-invite" data-testid="gallery-mural-invite" aria-label="壁画邀请">
      <p className="gallery-text-cue" role="status">{muralText ?? (muralRestored ? '要再看看这面壁画吗？' : '前面有一面壁画，要过去看看吗？')}</p>
      {interactionHelp}
      <div className="gallery-mural-actions">
        <button className="gallery-primary" onClick={() => { props.onTutorialInteraction?.(); runtime?.startGalleryMural?.(); }}>{muralRestored ? '再看一遍' : '玩壁画'}</button>
        <button onClick={() => { props.onTutorialInteraction?.(); runtime?.declineGalleryMural?.(); }}>自由探索</button>
      </div>
    </section>}
    {!muralInvited && muralActive && !blocked && !occupied && <aside className={`gallery-mural-hud${muralWide ? ' gallery-mural-summary' : ''}`} data-testid="gallery-mural-guide" data-phase={mural?.phase} aria-label="壁画带看">
      {muralText && <p role="status" className={mural?.narration ? 'gallery-skippable' : muralWide ? undefined : 'gallery-text-cue'} onClick={mural?.narration ? skipCue : undefined}>{muralText}</p>}
    </aside>}
    {loaded.warning && !muralActive && <p className="gallery-warning gallery-text-cue" role="status">{loaded.warning}</p>}
    {notice && !muralVisible && !occupied && <p className="gallery-warning gallery-text-cue" role="alert">{notice}<button onClick={() => setNotice('')}>知道了</button></p>}
    {panel === 'caisson' && caissonOrigin && <FirstGalleryCaisson origin={caissonOrigin} completed={data.caissonCompleted}
      reducedMotion={reducedMotion} blocked={blocked} onClose={close} onComplete={() => completeGalleryCaisson().ok}
      onNarrate={playCaissonNarration} onSkipNarration={skipCue} />}
    {!panel && (caissonReady || caissonAssist) && !blocked && <section className="gallery-link-actions" role="group" aria-label="藻井寻秘">
      {caissonReady && <button className="gallery-primary" onClick={magnifyCaisson}>放大看看</button>}
      <button onClick={close}>继续漫游</button>
    </section>}
    {panel && panel !== 'caisson' && <GalleryDialog title={panel === 'scroll' ? '纹样游戏画卷' : panel === 'library' ? '我的填色作品库' : panel === 'artwork' ? '欣赏画作' : '画架设色'} blocked={blocked} onClose={close}>
      {panel === 'easel' && <><p className="gallery-text-cue">{displayedArtwork ? '这幅画是你的创作。可以静静欣赏，也可以换一幅。' : '画稿和颜料都准备好了，试着给它添上颜色吧。'}</p><div className="gallery-actions">
        {displayedArtwork && <button onClick={() => { setSelected(displayedArtwork); setPanel('artwork'); }}>欣赏当前作品</button>}
        {canManageArtworks && <button onClick={() => setPanel('library')}>从作品库更换画作</button>}
        <button onClick={() => beginColoring()}>{data.coloringCompleted ? '再画一幅' : '开始设色'}</button>
      </div></>}
      {panel === 'library' && <>{Object.keys(data.artworks).length ? <div className="gallery-artworks">{Object.values(data.artworks).sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)).slice(0, libraryLimit).map(record => <ArtworkThumb key={record.artworkId} record={record} catalog={catalog} onChoose={() => { setSelected(record); setPanel('artwork'); }} />)}</div> : <p>还没有收藏。完成一幅填色作品后，它就会出现在这里。</p>}{Object.keys(data.artworks).length > libraryLimit && <button onClick={() => setLibraryLimit(limit => limit + 6)}>查看更多作品</button>}</>}
      {panel === 'artwork' && selected && chooseArtwork?.gameType === 'coloring' &&
        <ColoringResult catalog={catalog} level={chooseArtwork} colors={selected.colors} materials={selected.materials} actions={<>
          {canManageArtworks && selected.artworkId !== artworkId && <button type="button" className="gallery-primary" onClick={() => {
            const result = selectGalleryArtwork(selected.artworkId);
            if (!result.ok) setNotice(result.message);
            else { close(); runtime?.showGalleryCue?.([{ text: '这幅画挂好了。', target: 'easel' }]); }
          }}>挂到画架上</button>}
          {data.coloringCompleted && selected.levelId === FIRST_GALLERY_EASEL_LEVEL && <button type="button" onClick={() => beginColoring(selected.artworkId)}>再配一版</button>}
        </>} />}
      {panel === 'scroll' && <p className="gallery-text-cue">完成馆内任务，会有惊喜发生！</p>}
      {notice && <p role="alert" className="gallery-notice gallery-text-cue">{notice}</p>}
    </GalleryDialog>}
  </div>;
}
