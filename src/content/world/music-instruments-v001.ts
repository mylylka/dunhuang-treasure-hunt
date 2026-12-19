const ASSET_ROOT = 'music-instrument-display/v001';

export const MUSIC_INSTRUMENT_GROUPS = {
  strings: '弦乐',
  winds: '吹奏',
  percussion: '鼓乐',
} as const;

type MusicInstrumentGroup = keyof typeof MUSIC_INSTRUMENT_GROUPS;

type InstrumentSource = {
  id: string;
  group: MusicInstrumentGroup;
  name: string;
  introduction: string;
  tone: string;
  sourceImage: string;
  sourceAudio: string;
  note?: string;
};

const instruments = [
  { id: 'pipa', group: 'strings', name: '琵琶', introduction: '梨形琴身连接长颈，演奏时一手按弦，一手拨弦。', tone: '清亮、密集的拨弦', sourceImage: '琵琶壁画.jpeg', sourceAudio: '01_琵琶.wav' },
  { id: 'ruan', group: 'strings', name: '阮', introduction: '圆形琴身是阮的辨认特征，琴弦沿长颈展开。', tone: '圆润、沉稳的拨弦', sourceImage: '阮壁画.jpeg', sourceAudio: '02_阮.wav' },
  { id: 'zheng', group: 'strings', name: '筝', introduction: '琴身横放，每根弦都有筝码支撑。拨弦后按压弦的另一侧，可以改变音高。', tone: '流动的弹奏与滑音', sourceImage: '古筝壁画.jpeg', sourceAudio: '03_筝.wav' },
  { id: 'konghou', group: 'strings', name: '竖箜篌', introduction: '琴架竖起，长短不一的弦在框内排列，由手指拨响。', tone: '现代复原的柔和弦音', sourceImage: '箜篌壁画.jpeg', sourceAudio: '04_竖箜篌（现代复原）.wav', note: '试听录音采用现代复原的竖箜篌。' },
  { id: 'xun', group: 'winds', name: '埙', introduction: '埙的器身中空，常以陶土制成。气流掠过吹孔，手指开合音孔改变音高。', tone: '低沉、空旷的陶土吹奏声', sourceImage: '埙壁画.png', sourceAudio: '08_埙.wav' },
  { id: 'sheng', group: 'winds', name: '笙', introduction: '多根长短不一的管子插在笙斗上，合奏时一件笙也能同时发出几个音。', tone: '簧片共鸣与和声', sourceImage: '笙壁画.png', sourceAudio: '06_笙.wav' },
  { id: 'dizi', group: 'winds', name: '横笛', introduction: '演奏者把笛身横持，在侧面的吹孔送气，用手指开合其余音孔。', tone: '明亮、轻快的笛声', sourceImage: '横笛壁画.jpeg', sourceAudio: '05_横笛.wav' },
  { id: 'bili', group: 'winds', name: '筚篥', introduction: '筚篥是竖吹的管乐器，吹口的双簧振动发声，手指按孔改变音高。', tone: '响亮、有鼻音的双簧声', sourceImage: '筚篥壁画.png', sourceAudio: '07_筚篥.wav', note: '试听录音由同为双簧乐器的高音管代听。' },
  { id: 'conch', group: 'winds', name: '海螺（法螺）', introduction: '海螺壳可以吹奏。在敦煌壁画的乐队里，也能见到法螺。', tone: '吹起来像一声洪亮的号角，能听到明显的嗡鸣和共鸣。', sourceImage: '海螺壁画.jpeg', sourceAudio: '海螺.mp3' },
  { id: 'paiban', group: 'percussion', name: '拍板', introduction: '演奏者让成组的木板互相碰击，用短促的声音标记节拍。', tone: '木板相击，声音短促清脆。', sourceImage: '拍板壁画.jpeg', sourceAudio: '拍板.mp3' },
  { id: 'jiegu', group: 'percussion', name: '羯鼓', introduction: '鼓身两端蒙皮，演奏时以鼓槌击打鼓面。', tone: '鼓点响亮紧实，连击时急促有力。', sourceImage: '羯鼓壁画.jpeg', sourceAudio: '羯鼓.mp3' },
  { id: 'cymbals', group: 'percussion', name: '钹', introduction: '两片圆形金属钹成对使用，互相碰击后留下颤动的余音。', tone: '明亮的金属撞击声', sourceImage: '钹壁画.jpeg', sourceAudio: '钹.mp3' },
] as const satisfies readonly InstrumentSource[];

export type MusicInstrumentId = (typeof instruments)[number]['id'];

export interface MusicInstrument extends InstrumentSource {
  id: MusicInstrumentId;
  imagePath: string;
  audioPath: string;
  audioSource: string;
}

export const MUSIC_INSTRUMENTS: readonly MusicInstrument[] = instruments.map(instrument => {
  const mp3 = instrument.sourceAudio.endsWith('.mp3');
  return {
    ...instrument,
    imagePath: `${ASSET_ROOT}/images/${instrument.id}.webp`,
    audioPath: `${ASSET_ROOT}/audio/${instrument.id}.${mp3 ? 'mp3' : 'wav'}`,
    audioSource: mp3 ? '供稿音频' : 'CCMusic 中国音乐数据库',
  };
});

const instrumentsById = new Map(MUSIC_INSTRUMENTS.map(instrument => [instrument.id, instrument]));
export const getMusicInstrument = (id: MusicInstrumentId) => instrumentsById.get(id);
