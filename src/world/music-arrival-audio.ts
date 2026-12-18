import { worldAssetUrl } from '../content/world/assets';
import type { SoundPreferences } from '../services/sound-settings';
import { MUSIC_LAYOUT_V2 } from './music-pavilion-rules-v002';
import type { WorldPoint } from './types';

export interface MusicSpatialAudio {
  source: readonly number[]; outerRadius: number; innerRadius: number;
  departureFade?: { maxX:number; startZ:number; endZ:number };
  /** Raise smooth distance gain to make distant notes softer without shortening range. */
  falloffExponent?: number;
  /** Minimum share of the gentler distance curve for music heard from far away. */
  distantGainFloor?(point:WorldPoint):number;
  /** Optional region-specific departure mask, using the same local coordinates. */
  gainMultiplier?(point:WorldPoint):number;
}
export const MIN_AUDIBLE_MUSIC_GAIN = .0025;
/** Counts the Web Audio playback clock only across observed audible intervals. */
export function createAudibleMusicClock() {
  let previousTime:number|null=null,previouslyAudible=false,seconds=0;
  return {
    sample(time:number,audible:boolean) {
      if(!Number.isFinite(time))return seconds;
      if(previousTime!==null&&previouslyAudible&&audible&&time>=previousTime)seconds+=time-previousTime;
      previousTime=time;previouslyAudible=audible;return seconds;
    },
    get seconds(){return seconds;},
  };
}
export function musicSpatialGain(p:WorldPoint,spatial:MusicSpatialAudio){
  const distance=Math.hypot(p.x-spatial.source[0],p.z-spatial.source[2]);
  const t=Math.max(0,Math.min(1,(spatial.outerRadius-distance)/(spatial.outerRadius-spatial.innerRadius)));
  const fade=spatial.departureFade;
  const departure=fade&&p.x<fade.maxX?Math.max(0,Math.min(1,(p.z-fade.startZ)/(fade.endZ-fade.startZ))):1;
  const smoothGain=t*t*(3-2*t);
  const distanceGain=Math.max(Math.pow(smoothGain,Math.max(.1,spatial.falloffExponent??1)),
    smoothGain*(spatial.distantGainFloor?.(p)??0));
  const multiplier=Math.max(0,Math.min(1,spatial.gainMultiplier?.(p)??1));
  return distanceGain*departure*departure*(3-2*departure)*multiplier;
}

/** Region-owned long audio. It never uses or crowds the shared UI effects pool. */
export function createMusicArrivalAudio(initial: SoundPreferences, spatial:MusicSpatialAudio = MUSIC_LAYOUT_V2.audio,
    deferUntilNear = false, assetPath = 'music-pavilion/v002/arrival-plucks.wav') {
  let disposed=false,unlocked=false,blocked=false,status:'loading'|'ready'|'error'='loading';
  let preferences=initial,point:WorldPoint|null=null,yaw=0,gainValue=0,duckingGain=1,enabled=true;
  let context:AudioContext|null=null,source:AudioBufferSourceNode|null=null,started=false;
  let gain:GainNode|null=null,pan:StereoPannerNode|null=null,recording:MediaStreamAudioDestinationNode|null=null;
  let bytes:ArrayBuffer|null=null,decoding=false;
  let appliedGain:number|undefined,appliedPan:number|undefined;
  const abort=new AbortController();
  let requested = false;
  const audibleClock=createAudibleMusicClock();
  const playing=()=>!disposed&&started&&status==='ready'&&context?.state==='running'&&enabled&&!blocked&&!document.hidden&&preferences.enabled&&preferences.volume>0&&gainValue>0;
  const audible=()=>!!playing()&&Math.min(gainValue,gain?.gain.value??0)>=MIN_AUDIBLE_MUSIC_GAIN;
  function sampleAudibleClock(){if(context)audibleClock.sample(context.currentTime,audible());}
  async function load(priority: RequestPriority = 'auto'){
    requested = true;
    status='loading';
    try{
      const response=await fetch(worldAssetUrl(assetPath),{signal:abort.signal,priority});
      if(!response.ok)throw new Error('music-unavailable');
      const data=await response.arrayBuffer();if(disposed)return;bytes=data;status='ready';
      if(unlocked)await decode();
    }catch{if(!disposed)status='error';}
  }
  async function decode(){
    if(disposed||!unlocked||!context||!bytes||decoding)return;
    const current=context;
    const compressed=bytes;
    bytes=null;
    decoding=true;
    try {
      const decoded=await current.decodeAudioData(compressed);
      if(disposed||current!==context)return;
      // Wire the decoded track while it is still silent. Crossing into range
      // should only start the existing source and change its gain.
      source=prepareSource(current,decoded);
      apply();
    } catch { if(!disposed)status='error'; }
    finally { decoding=false; }
  }
  function prepareOutput(current:AudioContext) {
    if(gain&&pan)return {gain,pan};
    gain=current.createGain();gain.gain.value=0;pan=current.createStereoPanner();
    gain.connect(pan);pan.connect(current.destination);
    return {gain,pan};
  }
  function prepareSource(current:AudioContext, decoded:AudioBuffer) {
    const output=prepareOutput(current);
    const next=current.createBufferSource();
    next.buffer=decoded;next.loop=true;
    next.connect(output.gain);
    return next;
  }
  const soundEnabled = () => preferences.enabled && preferences.volume > 0;
  function prepare(priority: RequestPriority = 'low') {
    if (!disposed && !requested && soundEnabled()) void load(priority);
  }
  function apply(){
    sampleAudibleClock();
    const silent=!point||!enabled||blocked||document.hidden||!soundEnabled();
    gainValue=point&&!silent?musicSpatialGain(point,spatial)*preferences.volume*duckingGain:0;
    if(!context)return;
    if(source && !started && gainValue>0 && status==='ready'){
      try { source.start(); started=true; }
      catch { status='error'; }
    }
    if(gain && gainValue!==appliedGain){
      gain.gain.cancelScheduledValues(context.currentTime);
      gain.gain.setTargetAtTime(gainValue,context.currentTime,silent ? .008 : .12);
      appliedGain=gainValue;
    }
    if(pan&&point&&gainValue>0){const dx=spatial.source[0]-point.x,dz=spatial.source[2]-point.z;
      const balance=Math.max(-.65,Math.min(.65,(dx*Math.cos(yaw)-dz*Math.sin(yaw))/Math.max(1,Math.hypot(dx,dz))));
      if(balance!==appliedPan){pan.pan.setTargetAtTime(balance,context.currentTime,.2);appliedPan=balance;}
    }
    if(silent&&context.state==='running')void context.suspend().catch(()=>{});
    else if(!silent&&unlocked&&context.state==='suspended')void context.resume().catch(()=>{});
    sampleAudibleClock();
  }
  function unlock(event:Event){
    if(disposed||unlocked||!(event instanceof PointerEvent||event instanceof KeyboardEvent))return;
    if(event instanceof KeyboardEvent&&(event.metaKey||event.ctrlKey||event.altKey))return;
    try{context??=new AudioContext();unlocked=true;void context.resume().then(()=>decode()).catch(()=>{unlocked=false;});}
    catch{status='error';}
  }
  window.addEventListener('pointerdown',unlock);window.addEventListener('keydown',unlock);
  if (!deferUntilNear) void load();
  return {
    prepare,
    update(next:WorldPoint,cameraYaw:number,allowLoad=true){
      point=next;yaw=cameraYaw;
      if (!requested && allowLoad && musicSpatialGain(next, spatial) > 0) prepare('auto');
      apply();
    },
    setEnabled(value:boolean){if(value!==enabled){enabled=value;apply();}},
    setBlocked(value:boolean){blocked=value;apply();},
    setDucked(value:boolean,level=.22){
      const next=value?level:1;
      if(next!==duckingGain){duckingGain=next;apply();}
    },
    setPreferences(value:SoundPreferences){preferences=value;apply();},
    retry(){if(status==='error' && !disposed){bytes=null;source?.disconnect();source=null;started=false;void load();}},
    loading:()=>gainValue>0&&requested&&(status==='loading'||decoding),
    inspect:()=>{sampleAudibleClock();return {status,unlocked,gain:gainValue,playing:!!playing(),audible:audible(),audibleTime:audibleClock.seconds,currentTime:context?.currentTime??0};},
    // Preview capture reads the real mix after attenuation; it cannot mutate audio.
    recordingStream(){
      if(disposed||!context||!unlocked)return null;
      if(!recording){
        const output=prepareOutput(context);
        recording=context.createMediaStreamDestination();
        output.pan.connect(recording);
      }
      return recording.stream;
    },
    dispose(){if(disposed)return;disposed=true;abort.abort();window.removeEventListener('pointerdown',unlock);window.removeEventListener('keydown',unlock);
      if(started)source?.stop();source?.disconnect();gain?.disconnect();pan?.disconnect();recording?.disconnect();void context?.close().catch(()=>{});
      source=null;bytes=null;context=null;},
  };
}
